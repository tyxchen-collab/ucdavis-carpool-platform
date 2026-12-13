// Synthetic service only. Never imported by production routes or adapters.
import { compareMessages,position,type ConversationService,type ConversationMessage,type ConversationSummary,type AccessFailure,type SubmissionReceipt } from '../../src/lib/conversation';
export const roomId='33333333-3333-4333-8333-333333333333';
export const summary:ConversationSummary={roomId,tripTitle:'Davis → 旧金山国际机场 SFO',departureAt:'2027-01-08T17:30:00Z',accessExpiresAt:'2027-01-09T17:30:00Z',speakerLabel:'同行成员 2',role:'member'};
export const message=(n:number):ConversationMessage=>({id:`44444444-4444-4444-8444-${n.toString(16).padStart(12,'0')}`,roomId,createdAt:`2027-01-07T18:${Math.floor(n/60).toString().padStart(2,'0')}:${(n%60).toString().padStart(2,'0')}.000001Z`,speakerLabel:n%2?'发起人':'同行成员 2',role:n%2?'organizer':'member',mine:n%2===0,body:n===35?'我们在 MU 门口集合，提前十分钟到。请确认行李尺寸。':n===34?'好的，我带一个登机箱和背包。':`同行安排 ${n}：集合时间和行李请在群内确认。`});
export function createSyntheticConversation(scenario='active',outcome='success'){
  let rows=scenario==='empty'?[]:Array.from({length:35},(_,n)=>message(n+1));
  const roomSummary={...summary,role:scenario==='organizer'?'organizer' as const:'member' as const,speakerLabel:scenario==='organizer'?'发起人':summary.speakerLabel};
  let denied:AccessFailure|null=['pending','rejected','companion'].includes(scenario)?{status:'revoked',reason:'ineligible'}:['revoked','withdrawn','cancelled','expired','ineligible','unavailable'].includes(scenario)?{status:scenario==='unavailable'?'unavailable':'revoked',reason:scenario==='revoked'?'withdrawn':scenario as AccessFailure['reason']}:null;
  const receipts=new Map<string,SubmissionReceipt>();const calls:{kind:string;input:unknown}[]=[];
  const service:ConversationService={
    async history(input){calls.push({kind:'history',input});if(denied)return denied;if(scenario==='error')return {status:'error'};
      const filtered=input.cursor?rows.filter(m=>input.direction==='older'?compareMessages(position(m),input.cursor!)<0:compareMessages(position(m),input.cursor!)>0):rows;
      const items=input.direction==='newer'?filtered.slice(0,30):filtered.slice(-30);
      return {status:'ok',data:{summary:roomSummary,items,olderCursor:input.direction!=='newer'&&filtered.length>30?position(items[0]):null,newerCursor:input.direction==='newer'&&filtered.length>30?position(items.at(-1)!):null}};
    },
    async send(input){calls.push({kind:'send',input});if(denied)return denied;if(outcome==='rate-limit')return {status:'rejected',reason:'rate-limit'};
      let receipt=receipts.get(input.submissionId);if(!receipt){const sent={...message(100+rows.length),body:input.body,mine:true,speakerLabel:'同行成员 2',role:'member' as const};receipt={roomId,submissionId:input.submissionId,message:sent};rows=[...rows,sent];receipts.set(input.submissionId,receipt);}
      return outcome==='uncertain'?{status:'uncertain'}:{status:'ok',receipt};
    },
    async verify(input){calls.push({kind:'verify',input});if(denied)return denied;const receipt=receipts.get(input.submissionId);return receipt?{status:'found',receipt}:{status:'absent',...input};},
    async report(input){calls.push({kind:'report',input});return denied||{status:'ok',reportId:'55555555-5555-4555-8555-555555555555'};},
  };
  return {service,calls,revoke(reason:AccessFailure['reason']='withdrawn'){denied={status:'revoked',reason};},append(m:ConversationMessage){rows=[...rows,m];}};
}
