import { parseMutation, uncertainParticipation, type MutationInput, parseReceipt, type RequestReceipt, type ParticipationActionState } from './participation.ts';
import { matchingRecovery,validPrincipal,type RecoveryInput } from './participation-reconciliation.ts';
export type ParticipationEntry={operation:MutationInput;phase:'pending'|'success'|'conflict'|'uncertain'|'reconciling'|'presenting';outcome:{status:string;message:string};generation:string|null;resume:'success'|'conflict'|'uncertain';recovered:RequestReceipt|null};
const empty:readonly ParticipationEntry[]=[];
export function createParticipationController() {
  // Only unresolved operations are retained, separately per principal and trip.
  // No credentials, storage, component lifetime or public-route dependency.
  const scopes=new Map<string,readonly ParticipationEntry[]>(),listeners=new Set<()=>void>();
  const getSnapshot=(principal:string)=>scopes.get(principal)||empty;
  const subscribe=(fn:()=>void)=>{listeners.add(fn);return ()=>{listeners.delete(fn);};};
  const entry=(principal:string,tripId:string)=>getSnapshot(principal).find(e=>e.operation.tripId===tripId);
  const put=(principal:string,tripId:string,next:ParticipationEntry|null)=>{
    const rows=getSnapshot(principal).filter(e=>e.operation.tripId!==tripId);
    if(next)rows.push(next);
    if(rows.length)scopes.set(principal,rows);else scopes.delete(principal);
    listeners.forEach(fn=>fn());
  };
  async function perform(options:{principal:string;operation:MutationInput;enabled:boolean;ready:boolean;requiresConfirmation?:boolean;confirmed?:boolean},submit:()=>Promise<ParticipationActionState>) {
    const {action,...fields}=options.operation,operation=parseMutation(action,fields);
    if(!validPrincipal(options.principal)||!operation||!options.enabled||!options.ready||entry(options.principal,operation.tripId)||(options.requiresConfirmation&&!options.confirmed))return null;
    const pending:ParticipationEntry={operation,phase:'pending',outcome:{status:'idle',message:'正在提交，请勿重复操作…'},generation:null,resume:'uncertain',recovered:null};
    put(options.principal,operation.tripId,pending);
    let result:ParticipationActionState;
    try{result=await submit();if(!result||typeof result.message!=='string'||!['ok','disabled','invalid','permission','conflict','uncertain','error'].includes(result.status))result=uncertainParticipation();}catch{result=uncertainParticipation();}
    if(entry(options.principal,operation.tripId)!==pending)return null;
    if(['ok','conflict','uncertain'].includes(result.status)){
      const phase=result.status==='ok'?'success':result.status as 'conflict'|'uncertain';
      put(options.principal,operation.tripId,{...pending,phase,resume:phase,outcome:{status:result.status,message:result.message}});
    }else put(options.principal,operation.tripId,null);
    return result;
  }
  function beginRead(principal:string,tripId:string):RecoveryInput|null {
    const current=entry(principal,tripId);
    if(!current||current.phase==='pending'||current.phase==='reconciling')return null;
    const generation=crypto.randomUUID();
    put(principal,tripId,{...current,phase:'reconciling',generation});
    return {generation,operation:current.operation};
  }
  function failRead(principal:string,input:RecoveryInput) {
    const current=entry(principal,input.operation.tripId);
    if(current?.phase!=='reconciling'||current.generation!==input.generation)return false;
    put(principal,input.operation.tripId,{...current,phase:current.resume,generation:null,outcome:{...current.outcome,message:'最新状态尚未核实，请重新读取；不会自动重试提交。'}});return true;
  }
  function acceptRead(principal:string,input:RecoveryInput,response:unknown) {
    const current=entry(principal,input.operation.tripId);
    if(current?.phase!=='reconciling'||current.generation!==input.generation||!matchingRecovery(response,principal,{generation:input.generation,operation:current.operation}))return false;
    const raw=(response as {request:RequestReceipt|null}).request;
    const recovered=raw===null?null:parseReceipt(raw)!;
    put(principal,input.operation.tripId,{...current,phase:'presenting',recovered,outcome:{status:'ok',message:'申请状态已核实，正在等待页面应用最新数据；当前操作仍保持禁用。'}});return true;
  }
  function applyPresentation(principal:string,input:RecoveryInput,snapshot:{ready:boolean;tripId?:string;rows:readonly (RequestReceipt&{trip_id?:string})[];absenceConfirmed?:boolean}) {
    const current=entry(principal,input.operation.tripId);
    if(!current||current.phase!=='presenting'||current.generation!==input.generation||!snapshot.ready||!matchingRecovery({status:'ok',principal,generation:input.generation,operation:input.operation,request:current.recovered},principal,{generation:current.generation,operation:current.operation}))return false;
    if(snapshot.tripId&&snapshot.tripId!==current.operation.tripId)return false;
    if(current.recovered===null){if(!snapshot.absenceConfirmed||snapshot.rows.some(row=>row.trip_id===current.operation.tripId))return false;}
    else {
      const row=snapshot.rows.find(row=>row.application_id===current.recovered!.application_id&&(snapshot.tripId===current.operation.tripId||row.trip_id===current.operation.tripId));
      if(!row)return false;
      const {trip_id:_,...fields}=row;const receipt=parseReceipt(fields);
      if(!receipt||JSON.stringify(receipt)!==JSON.stringify(current.recovered))return false;
    }
    put(principal,input.operation.tripId,null);return true;
  }
  return {getSnapshot,subscribe,entry,perform,beginRead,failRead,acceptRead,applyPresentation};
}
export const participationController=createParticipationController();
export const participationServerSnapshot=()=>empty;
// A token orders client attempts. Freshness comes from the Server Action's fresh
// authenticated RPC reads, not from tokens or changed render revisions.
export async function recoverParticipation(controller:ReturnType<typeof createParticipationController>,principal:string,tripId:string,read:(input:RecoveryInput,principal:string)=>Promise<unknown>,timeoutMs=20000) {
  const input=controller.beginRead(principal,tripId);if(!input)return false;
  let timeout:ReturnType<typeof setTimeout>|undefined;
  try {
    const response=await Promise.race([read(input,principal),new Promise<null>(resolve=>{timeout=setTimeout(()=>{controller.failRead(principal,input);resolve(null);},timeoutMs);})]);
    if(controller.acceptRead(principal,input,response))return true;
    controller.failRead(principal,input);return false;
  }catch{controller.failRead(principal,input);return false;}
  finally{clearTimeout(timeout);}
}
