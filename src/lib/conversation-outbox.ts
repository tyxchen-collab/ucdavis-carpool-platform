import { conversationUuid, validMessageBody, type MessageSubmission } from './conversation.ts';
export type RecoverySubmission={roomId:string;submissionId:string;bodyHash:string;savedAt:string;expired:boolean};
export type PendingSubmission=MessageSubmission|RecoverySubmission;
export type ConversationJournal={load:()=>PendingSubmission|null|Promise<PendingSubmission|null>;save:(input:MessageSubmission)=>void|Promise<void>;clear:(expectedId?:string)=>void|Promise<void>;block?:(reason:string,expectedId:string)=>void|Promise<void>};
export const outboxRetentionMs=7*24*60*60*1000;
export async function conversationBodyHash(body:string){const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(body));return Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,'0')).join('');}
export function conversationJournal(storage:Pick<Storage,'getItem'|'setItem'|'removeItem'>,principal:string,roomId:string,now:()=>number=Date.now):ConversationJournal {
 if(!/^[a-f0-9]{64}$/.test(principal)||!conversationUuid(roomId))throw Error('OUTBOX_UNAVAILABLE');
 const key=`davis-conversation-v1:${principal}:${roomId}`;
 async function load():Promise<RecoverySubmission|null>{
  const raw=storage.getItem(key);if(raw===null)return null;let v=JSON.parse(raw);
  if(!v||typeof v!=='object'||Array.isArray(v)||v.roomId!==roomId||!conversationUuid(v.submissionId))throw Error('OUTBOX_UNAVAILABLE');
  if(Object.keys(v).sort().join(',')==='body,roomId,submissionId'&&validMessageBody(v.body)){
   // Legacy plaintext has no trustworthy creation time: discard, never extend TTL.
   throw Error('OUTBOX_EXPIRED');
  }
  const keys=Object.keys(v).filter(k=>k!=='blockedReason').sort().join(',');
  if(keys!=='bodyHash,roomId,savedAt,submissionId,version'||v.version!==2||!/^[a-f0-9]{64}$/.test(v.bodyHash)||typeof v.savedAt!=='string'||!Number.isFinite(Date.parse(v.savedAt))||Date.parse(v.savedAt)>now()+2000||('blockedReason'in v&&!['withdrawn','cancelled','expired','ineligible','unavailable'].includes(v.blockedReason)))throw Error('OUTBOX_UNAVAILABLE');
  if(now()-Date.parse(v.savedAt)>=outboxRetentionMs){throw Error('OUTBOX_EXPIRED');}
  return {roomId,submissionId:v.submissionId,bodyHash:v.bodyHash,savedAt:v.savedAt,expired:false};
 }
 return {load,async save(input){if(input.roomId!==roomId||!conversationUuid(input.submissionId)||!validMessageBody(input.body))throw Error('OUTBOX_UNAVAILABLE');const bodyHash=await conversationBodyHash(input.body);storage.setItem(key,JSON.stringify({version:2,roomId,submissionId:input.submissionId,bodyHash,savedAt:new Date(now()).toISOString()}));},
  clear(expectedId){const raw=storage.getItem(key);if(raw!==null&&expectedId&&JSON.parse(raw).submissionId!==expectedId)throw Error('OUTBOX_CHANGED');storage.removeItem(key);},
  async block(reason,expectedId){if(!['withdrawn','cancelled','expired','ineligible','unavailable'].includes(reason))throw Error('OUTBOX_UNAVAILABLE');await load();const raw=storage.getItem(key);if(raw===null)return;const v=JSON.parse(raw);if(v.submissionId!==expectedId)throw Error('OUTBOX_CHANGED');storage.setItem(key,JSON.stringify({...v,blockedReason:reason}));},
 };
}

// Browser callers must hold the same per-room Web Lock as sending.
// Only this application's exact namespace; never send, retry, or touch other storage.
export function sweepConversationOutbox(storage:Pick<Storage,'length'|'key'|'getItem'|'removeItem'>,now=Date.now(),onlyKey?:string){
 let removed=0;const keys:string[]=[];for(let i=0;i<storage.length;i++){const k=storage.key(i);if(k&&(!onlyKey||k===onlyKey)&&/^davis-conversation-v1:[a-f0-9]{64}:[a-f0-9-]{36}$/i.test(k))keys.push(k);}
 for(const key of keys){const raw=storage.getItem(key);if(raw===null)continue;let expired=true;
  try{const v=JSON.parse(raw),at=typeof v?.savedAt==='string'?Date.parse(v.savedAt):NaN;expired=!Number.isFinite(at)||at>now+2000||now-at>=outboxRetentionMs;}catch{/* Malformed/unknown-age records cannot extend retention. */}
  if(expired&&storage.getItem(key)===raw){storage.removeItem(key);removed++;}
 }return removed;
}
