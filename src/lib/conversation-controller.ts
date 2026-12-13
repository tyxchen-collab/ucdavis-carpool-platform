import { conversationBodyHash, type PendingSubmission, type ConversationJournal } from './conversation-outbox.ts';
import { accessFailure,compareMessages,conversationUuid,parsePage,parseSubmissionReceipt,position,validMessageBody,type ConversationMessage,type ConversationService,type ConversationSummary,type MessagePosition,type MessageReport,type MessageSubmission,type AccessFailure } from './conversation.ts';

export type ConversationState={summary:ConversationSummary|null;messages:ConversationMessage[];olderCursor:MessagePosition|null;newerCursor:MessagePosition|null;latestReadCursor:MessagePosition|null;draft:string;read:'idle'|'loading'|'older'|'refresh';send:'idle'|'sending'|'uncertain'|'verifying';submission:PendingSubmission|null;access:AccessFailure|null;notice:string;reporting:boolean;reported:string[]};
export function createConversationController(roomId:string,service:ConversationService,options:{timeoutMs?:number;uuid?:()=>string;journal?:ConversationJournal;exclusive?:(task:()=>Promise<void>)=>Promise<void>}={}){
  let state:ConversationState={summary:null,messages:[],olderCursor:null,newerCursor:null,latestReadCursor:null,draft:'',read:'idle',send:'idle',submission:null,access:null,notice:'',reporting:false,reported:[]};
  const listeners=new Set<()=>void>();let alive=true,readGeneration=0,lifecycle=0;
  const publish=(patch:Partial<ConversationState>)=>{if(!alive)return;state={...state,...patch};listeners.forEach(f=>f());};
  const revoke=(access:AccessFailure)=>{lifecycle++;const pending=state.submission;if(pending&&options.journal?.block)void Promise.resolve(options.journal.block(access.reason,pending.submissionId)).catch(()=>{});readGeneration++;publish({access,summary:null,messages:[],draft:'',submission:null,send:'idle',read:'idle',notice:pending?'上次发送仍待核实，已保留无正文的恢复标记，不会重发。':'会话访问已关闭。',reporting:false});};
  const bounded=async<T>(operation:()=>Promise<T>):Promise<T>=>{let timer:ReturnType<typeof setTimeout>|undefined;try{return await Promise.race([Promise.resolve().then(operation),new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(Error('TIMEOUT')),options.timeoutMs??15000);})]);}finally{clearTimeout(timer);}};
  function merge(rows:ConversationMessage[]){const map=new Map(state.messages.map(m=>[m.id,m]));for(const m of rows)map.set(m.id,m);return [...map.values()].sort((a,b)=>compareMessages(position(a),position(b)));}
  async function read(direction:'initial'|'older'|'newer'='initial'){
    if(!alive||state.access||!conversationUuid(roomId)||direction==='older'&&!state.olderCursor)return;
    const generation=++readGeneration,cursor=direction==='older'?state.olderCursor:direction==='newer'?state.newerCursor||state.latestReadCursor:null;
    publish({read:direction==='older'?'older':direction==='newer'?'refresh':'loading',notice:''});
    try{
      const result=await bounded(()=>service.history({roomId,direction,cursor,limit:30}));
      if(!alive||state.access)return;
      if(accessFailure(result)){revoke(result);return;}
      if(generation!==readGeneration)return;
      const page=result.status==='ok'?parsePage(result.data,roomId):null;
      if(!page){publish({read:'idle',notice:'消息暂时读取失败，请手动刷新。'});return;}
      if(cursor&&page.items.some(m=>direction==='older'?compareMessages(position(m),cursor)>=0:compareMessages(position(m),cursor)<=0)){publish({read:'idle',notice:'分页结果无效，请手动刷新。'});return;}
      publish({summary:page.summary,messages:direction==='initial'?[...page.items].sort((a,b)=>compareMessages(position(a),position(b))):merge(page.items),olderCursor:direction==='newer'?state.olderCursor:page.olderCursor,newerCursor:direction==='older'?state.newerCursor:page.newerCursor,latestReadCursor:direction==='older'?state.latestReadCursor:page.items.length?position(page.items.at(-1)!):state.latestReadCursor,read:'idle',notice:direction==='newer'?'消息已刷新。':''});
    }catch{if(generation===readGeneration)publish({read:'idle',notice:'消息暂时读取失败，请手动刷新。'});}
  }
  const accepted=async(message:ConversationMessage,input:PendingSubmission)=>{try{await options.journal?.clear(input.submissionId);}catch{publish({send:'uncertain',notice:'消息已收到，但本地核实记录尚未清除，请继续只读核实。'});return;}if(!alive||state.access||state.submission!==input)return;readGeneration++;publish({messages:merge([message]),draft:'',send:'idle',submission:null,read:'idle',notice:'消息已发送。'});};
  async function sendOnce(reservedBody?:string){
    const scope=lifecycle;const body=reservedBody??state.draft;const expectedPhase=reservedBody===undefined?'idle':'sending';
    if(!alive||state.access||!state.summary||state.send!==expectedPhase||!validMessageBody(body)){if(alive&&!state.access&&state.send==='idle')publish({notice:'请输入 1–1,000 个字符的消息。'});return;}
    try{const pending=await options.journal?.load();if(!alive||scope!==lifecycle||state.access)return;if(pending){publish({submission:pending,send:'uncertain',notice:'有一条发送记录待核实；不会重新发送。'});return;}}catch{publish({send:'uncertain',notice:'本地发送记录无法读取。请勿重发，请恢复浏览器存储后重新进入会话。'});return;}
    if(!alive||scope!==lifecycle||state.access)return;
    const input={roomId,submissionId:(options.uuid??(()=>crypto.randomUUID()))(),body};
    if(!conversationUuid(input.submissionId)){publish({send:'idle'});return;}
    try{await options.journal?.save(input);}catch{publish({send:'idle',notice:'无法安全保存发送记录，消息未发送。'});return;}
    if(!alive||scope!==lifecycle||state.access)return;
    publish({send:'sending',submission:input,notice:'正在发送…'});
    try{
      const result=await bounded(()=>service.send(input));if(!alive||state.access||state.submission!==input)return;
      if(accessFailure(result)){revoke(result);return;}
      const receipt=result.status==='ok'?parseSubmissionReceipt(result.receipt,input):null;
      if(receipt){await accepted(receipt.message,input);return;}
      if(result.status==='rejected'&&['rate-limit','invalid'].includes(result.reason)){try{await options.journal?.clear(input.submissionId);}catch{publish({send:'uncertain',notice:'本地记录尚未清除，请继续只读核实。'});return;}publish({send:'idle',submission:null,notice:result.reason==='rate-limit'?'发送太频繁，请稍后再试。':'消息未被接受，请检查内容。'});return;}
    }catch{/* Transport failure has an unknown outcome. Never resend automatically. */}
    if(state.submission===input)publish({send:'uncertain',notice:'消息可能已发送，请先只读核实。'});
  }
  async function verify(){
    const input=state.submission;if(!alive||state.access||state.send!=='uncertain'||!input)return;
    publish({send:'verifying',notice:'正在只读核实…'});
    try{
      const result=await bounded(()=>service.verify({roomId,submissionId:input.submissionId}));if(!alive||state.access||state.submission!==input)return;
      if(accessFailure(result)){revoke(result);return;}
      if(result.status==='found'){
        const expected='body'in input?input:{roomId:input.roomId,submissionId:input.submissionId,body:result.receipt?.message?.body};
        const receipt=parseSubmissionReceipt(result.receipt,expected);
        const matches=receipt&&('body'in input||await conversationBodyHash(receipt.message.body)===input.bodyHash);
        if(!alive||state.access||state.submission!==input)return;
        if(receipt&&matches){await accepted(receipt.message,input);return;}
      }
      if(result.status==='absent'&&Object.keys(result).sort().join(',')==='roomId,status,submissionId'&&result.roomId===roomId&&result.submissionId===input.submissionId){try{await options.journal?.clear(input.submissionId);}catch{publish({send:'uncertain',notice:'本地记录尚未清除，请继续只读核实。'});return;}publish({send:'idle',submission:null,notice:'已确认本次未发送。草稿已保留，可自行重新发送。'});return;}
    }catch{/* Read failure retains the uncertain-send lock. */}
    if(state.submission===input)publish({send:'uncertain',notice:'尚未核实发送结果，请再次只读核实。'});
  }
  async function report(messageId:string,reason:MessageReport['reason']){
    if(!alive||state.access||state.reporting||state.reported.includes(messageId)||!state.messages.some(m=>m.id===messageId)||!['harassment','spam','privacy','other'].includes(reason))return;
    publish({reporting:true,notice:'正在提交举报…'});
    try{const result=await bounded(()=>service.report({roomId,messageId,reason}));if(!alive||state.access)return;if(accessFailure(result)){revoke(result);return;}publish({reporting:false,reported:[...state.reported,messageId],notice:result.status==='ok'&&conversationUuid(result.reportId)?'举报已提交。':result.status==='error'?'举报未提交，请稍后再试。':'举报结果尚未确认，请勿重复提交。'});}catch{publish({reporting:false,reported:[...state.reported,messageId],notice:'举报结果尚未确认，请勿重复提交。'});}
  }
  async function send(){
    if(!alive||state.access||!state.summary||state.send!=='idle'||!validMessageBody(state.draft))return;
    // Reserve synchronously before Web Locks schedules its callback. No edits or
    // duplicate clicks can replace the body that the user explicitly submitted.
    const body=state.draft;publish({send:'sending',notice:'正在发送…'});
    try{if(options.exclusive)await options.exclusive(()=>sendOnce(body));else await sendOnce(body);}
    catch{publish({send:state.submission?'uncertain':'idle',notice:'无法取得安全发送锁，请保留草稿并稍后核实。'});}
  }
  async function restore(){const scope=lifecycle;try{const pending=await options.journal?.load();if(!alive||scope!==lifecycle)return;if(pending)publish({submission:pending,send:'uncertain',draft:'',notice:'上次发送结果待核实，请先只读核实。'});}catch(error){publish({send:'uncertain',submission:null,notice:error instanceof Error&&error.message==='OUTBOX_EXPIRED'?'待核实标记已按7天期限删除；这不代表发送失败。请查看消息历史或联系管理员，勿重发。':'本地发送记录无法读取，请勿重发。'});}}
  return {expireRecovery:()=>{if(state.submission)publish({submission:null,draft:'',send:'uncertain',notice:'待核实标记已按7天期限删除；不代表发送失败，勿重发。'});},restore,activate:()=>{alive=true;},getSnapshot:()=>state,subscribe:(fn:()=>void)=>{listeners.add(fn);return()=>{listeners.delete(fn);};},read,send,verify,report,setDraft:(draft:string)=>{if(!state.access&&state.send==='idle')publish({draft});},dispose:()=>{alive=false;lifecycle++;readGeneration++;listeners.clear();state={...state,draft:'',messages:[],summary:null,submission:null};}};
}
