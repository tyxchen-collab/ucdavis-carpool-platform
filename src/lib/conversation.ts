export const conversationEnabled = (env: Record<string,string|undefined>) => env.DAVIS_CONVERSATION_READY === 'true' && env.DAVIS_PARTICIPATION_READY === 'true';
import { Temporal } from '@js-temporal/polyfill';

// Shared reviewed RPC wire contracts. No sender IDs or profiles cross this boundary.
export const conversationPageSize = 30 as const;
export type ConversationSummary = { roomId:string; tripTitle:string; departureAt:string; accessExpiresAt:string; speakerLabel:string; role:'organizer'|'member' };
export type MessagePosition = { createdAt:string; id:string };
export type ConversationMessage = { id:string; roomId:string; body:string; createdAt:string; speakerLabel:string; role:'organizer'|'member'; mine:boolean };
export type MessagePage = { summary:ConversationSummary; items:ConversationMessage[]; olderCursor:MessagePosition|null; newerCursor:MessagePosition|null };
export type AccessFailure = { status:'unavailable'|'revoked'; reason:'withdrawn'|'cancelled'|'expired'|'ineligible'|'unavailable' };
export type ReadResult<T> = { status:'ok'; data:T } | AccessFailure | { status:'error' };
export type MessageSubmission = { roomId:string; submissionId:string; body:string };
export type SubmissionReceipt = { roomId:string; submissionId:string; message:ConversationMessage };
export type SendResult = { status:'ok'; receipt:SubmissionReceipt } | AccessFailure | { status:'uncertain' } | { status:'rejected'; reason:'rate-limit'|'invalid' };
export type VerificationResult = { status:'found'; receipt:SubmissionReceipt } | { status:'absent'; roomId:string; submissionId:string } | AccessFailure | { status:'error' };
export type MessageReport = { roomId:string; messageId:string; reason:'harassment'|'spam'|'privacy'|'other' };
export type ReportResult = { status:'ok'; reportId:string } | AccessFailure | { status:'uncertain'|'error' };
export interface ConversationService {
  // Implementations must bind the authenticated principal themselves. UI principal is isolation only.
  history(input:{roomId:string; direction:'initial'|'older'|'newer'; cursor:MessagePosition|null; limit:30}):Promise<ReadResult<MessagePage>>;
  send(input:MessageSubmission):Promise<SendResult>;
  verify(input:{roomId:string; submissionId:string}):Promise<VerificationResult>;
  report(input:MessageReport):Promise<ReportResult>;
}
export const conversationUuid=(value:unknown):value is string=>typeof value==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value);
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const exact=(v:Record<string,unknown>,keys:string[])=>Object.keys(v).sort().join(',')===[...keys].sort().join(',');
const text=(v:unknown,max:number):v is string=>typeof v==='string'&&v.trim().length>0&&Array.from(v).length<=max&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(v);
// Explicit ECMAScript WhiteSpace + LineTerminator set. Keep the migration's
// p32_body_valid array in sync; offline parity tests inspect both actual sources.
export const conversationTrimCodePoints=Object.freeze([
  9,10,11,12,13,32,160,5760,8192,8193,8194,8195,8196,8197,8198,
  8199,8200,8201,8202,8232,8233,8239,8287,12288,65279,
]);
const messageWhitespace=new Set(conversationTrimCodePoints);
export function validMessageBody(v:unknown):v is string {
  if(typeof v!=='string')return false;
  const points=Array.from(v,c=>c.codePointAt(0)!);
  return points.length>=1&&points.length<=1000
    &&points.some(c=>!messageWhitespace.has(c))
    &&points.every(c=>(c>=32||c===9||c===10||c===13)&&c!==127&&!(c>=0xd800&&c<=0xdfff));
}
export function conversationTimestamp(v:unknown):v is string {
  if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?Z$/.test(v))return false;
  try{Temporal.Instant.from(v);return true;}catch{return false;}
}
export function parseMessage(v:unknown,roomId:string):ConversationMessage|null {
  if(!object(v)||!exact(v,['id','roomId','body','createdAt','speakerLabel','role','mine'])||!conversationUuid(v.id)||v.roomId!==roomId||!validMessageBody(v.body)||!conversationTimestamp(v.createdAt)||!text(v.speakerLabel,40)||!['organizer','member'].includes(v.role as string)||typeof v.mine!=='boolean')return null;
  return v as ConversationMessage;
}
export function compareMessages(a:MessagePosition,b:MessagePosition){return Temporal.Instant.compare(a.createdAt,b.createdAt)||a.id.localeCompare(b.id);}
export const position=(m:ConversationMessage):MessagePosition=>({createdAt:m.createdAt,id:m.id});
export function parsePage(v:unknown,roomId:string):MessagePage|null {
  if(!object(v)||!exact(v,['summary','items','olderCursor','newerCursor'])||!object(v.summary)||!exact(v.summary,['roomId','tripTitle','departureAt','accessExpiresAt','speakerLabel','role']))return null;
  const s=v.summary;
  if(s.roomId!==roomId||!text(s.tripTitle,240)||!text(s.speakerLabel,40)||!['organizer','member'].includes(s.role as string)||!conversationTimestamp(s.departureAt)||!conversationTimestamp(s.accessExpiresAt)||Temporal.Instant.compare(s.accessExpiresAt,Temporal.Instant.from(s.departureAt).add({hours:24}))!==0)return null;
  if(!Array.isArray(v.items)||v.items.length>30)return null;
  const items=v.items.map(m=>parseMessage(m,roomId));if(items.some(m=>!m))return null;
  const rows=items as ConversationMessage[];
  if(new Set(rows.map(m=>m.id)).size!==rows.length||rows.some((m,i)=>i>0&&compareMessages(position(rows[i-1]),position(m))>=0))return null;
  if(v.olderCursor!==null){const c=v.olderCursor;if(!object(c)||!exact(c,['createdAt','id'])||!conversationUuid(c.id)||!conversationTimestamp(c.createdAt)||!rows.length||compareMessages(c as MessagePosition,position(rows[0]))!==0)return null;}
  if(v.newerCursor!==null){const c=v.newerCursor;if(!object(c)||!exact(c,['createdAt','id'])||!conversationUuid(c.id)||!conversationTimestamp(c.createdAt)||!rows.length||compareMessages(c as MessagePosition,position(rows.at(-1)!))!==0)return null;}
  return {summary:s as ConversationSummary,items:rows,olderCursor:v.olderCursor as MessagePosition|null,newerCursor:v.newerCursor as MessagePosition|null};
}
export function parseSubmissionReceipt(v:unknown,input:MessageSubmission):SubmissionReceipt|null {
  if(!object(v)||!exact(v,['roomId','submissionId','message'])||v.roomId!==input.roomId||v.submissionId!==input.submissionId)return null;
  const message=parseMessage(v.message,input.roomId);
  return message&&message.mine&&message.body===input.body?{roomId:input.roomId,submissionId:input.submissionId,message}:null;
}
export function accessFailure(v:unknown):v is AccessFailure{return object(v)&&exact(v,['status','reason'])&&['revoked','unavailable'].includes(v.status as string)&&['withdrawn','cancelled','expired','ineligible','unavailable'].includes(v.reason as string);}
export function conversationTime(value:string){return new Intl.DateTimeFormat('zh-CN',{timeZone:'America/Los_Angeles',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(value));}
