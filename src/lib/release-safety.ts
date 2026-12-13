import {conversationUuid,conversationTimestamp} from './conversation.ts';
export type Review={reportId:string;tripId:string;messageId:string;tripTitle:string;body:string;moderationState:'visible'|'hidden';reason:'harassment'|'spam'|'privacy'|'other';resolution:'open'|'dismissed'|'actioned';createdAt:string};
export type ReviewPage={items:Review[];nextCursor:{createdAt:string;id:string}|null};
const obj=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const exact=(v:Record<string,unknown>,keys:string[])=>Object.keys(v).sort().join(',')===keys.sort().join(',');
export function parseReviewPage(v:unknown):ReviewPage|null {
 if(!obj(v)||!exact(v,['status','items','nextCursor'])||v.status!=='ok'||!Array.isArray(v.items)||v.items.length>20)return null;
 const seen=new Set<string>();for(const r of v.items){if(!obj(r)||!exact(r,['reportId','tripId','messageId','tripTitle','body','moderationState','reason','resolution','createdAt'])||!conversationUuid(r.reportId)||seen.has(r.reportId)||!conversationUuid(r.tripId)||!conversationUuid(r.messageId)||typeof r.tripTitle!=='string'||typeof r.body!=='string'||Array.from(r.body).length>1000||!['visible','hidden'].includes(r.moderationState as string)||!['harassment','spam','privacy','other'].includes(r.reason as string)||!['open','dismissed','actioned'].includes(r.resolution as string)||!conversationTimestamp(r.createdAt))return null;seen.add(r.reportId);}
 if(v.nextCursor!==null&&(!obj(v.nextCursor)||!exact(v.nextCursor,['createdAt','id'])||!conversationUuid(v.nextCursor.id)||!conversationTimestamp(v.nextCursor.createdAt)||v.items.length!==20||v.nextCursor.id!==v.items.at(-1).reportId||v.nextCursor.createdAt!==v.items.at(-1).createdAt))return null;
 return {items:v.items as Review[],nextCursor:v.nextCursor as ReviewPage['nextCursor']};
}
export type OperationResult={status:'confirmed'}|{status:'unknown'}|{status:'denied'};
export const moderationEnabled=(env:Record<string,string|undefined>)=>env.DAVIS_MODERATION_READY==='true'&&env.DAVIS_CONVERSATION_READY==='true'&&env.DAVIS_PARTICIPATION_READY==='true';
export function validModerationReceipt(v:unknown,operationId:string,reportId:string,action:'hide'|'dismiss') {return obj(v)&&exact(v,['status','operationId','reportId','action','resolution','actedAt'])&&v.status==='ok'&&v.operationId===operationId&&v.reportId===reportId&&v.action===action&&v.resolution===(action==='hide'?'actioned':'dismissed')&&conversationTimestamp(v.actedAt);}
