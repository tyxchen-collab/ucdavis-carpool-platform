import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { accessFailure, conversationTimestamp, conversationUuid, parseMessage, parsePage, parseSubmissionReceipt, validMessageBody,
  type ConversationService, type MessageSubmission, type SubmissionReceipt } from './conversation.ts';

export { conversationEnabled } from './conversation.ts';
const object = (x:unknown):x is Record<string,unknown> => !!x && typeof x==='object' && !Array.isArray(x);
const exact = (x:Record<string,unknown>, names:string[]) => Object.keys(x).sort().join(',') === names.sort().join(',');
export function validConversationHistory(x:unknown):x is Parameters<ConversationService['history']>[0] {
  if(!object(x)||!exact(x,['roomId','direction','cursor','limit'])||!conversationUuid(x.roomId)||x.limit!==30||!['initial','older','newer'].includes(x.direction as string))return false;
  if(x.cursor===null)return x.direction!=='older';
  return x.direction!=='initial'&&object(x.cursor)&&exact(x.cursor,['createdAt','id'])&&conversationUuid(x.cursor.id)&&conversationTimestamp(x.cursor.createdAt);
}
export function validConversationSubmission(x:unknown):x is MessageSubmission {
  return object(x)&&exact(x,['roomId','submissionId','body'])&&conversationUuid(x.roomId)&&conversationUuid(x.submissionId)&&validMessageBody(x.body);
}
function receipt(x:unknown,roomId:string,submissionId:string):SubmissionReceipt|null {
  if(!object(x)||!object(x.message))return null;
  const message=parseMessage(x.message,roomId);
  return message?parseSubmissionReceipt(x,{roomId,submissionId,body:message.body}):null;
}
// Session client only. No tables, private profiles, admin clients or retries.
export function createConversationStore(client:SupabaseClient):ConversationService {
  async function rpc(name:string,args:Record<string,unknown>):Promise<unknown> {
    const {data,error}=await client.rpc(name,args).abortSignal(AbortSignal.timeout(12000)).retry(false);
    if(error)throw new Error('RPC_UNAVAILABLE');
    return data;
  }
  return {
    async history(input) {
      if(!validConversationHistory(input))return {status:'error'};
      try {
        const data=await rpc('trip_conversation_history',{p_trip_id:input.roomId,p_direction:input.direction,p_cursor_created_at:input.cursor?.createdAt??null,p_cursor_id:input.cursor?.id??null,p_limit:30});
        if(accessFailure(data))return data;
        if(object(data)&&exact(data,['status','data'])&&data.status==='ok'){const page=parsePage(data.data,input.roomId);if(page)return {status:'ok',data:page};}
      }catch{/* Never project provider errors. */}
      return {status:'error'};
    },
    async send(input) {
      if(!validConversationSubmission(input))return {status:'rejected',reason:'invalid'};
      try {
        const data=await rpc('send_trip_message',{p_trip_id:input.roomId,p_submission_id:input.submissionId,p_body:input.body});
        if(accessFailure(data))return data;
        if(object(data)&&exact(data,['status','receipt'])&&data.status==='ok'){const value=parseSubmissionReceipt(data.receipt,input);if(value)return {status:'ok',receipt:value};}
        if(object(data)&&exact(data,['status','reason'])&&data.status==='rejected'&&['rate-limit','invalid'].includes(data.reason as string))return {status:'rejected',reason:data.reason as 'rate-limit'|'invalid'};
      }catch{/* A failed mutation response may follow a commit. */}
      return {status:'uncertain'};
    },
    async verify(input) {
      if(!object(input)||!exact(input,['roomId','submissionId'])||!conversationUuid(input.roomId)||!conversationUuid(input.submissionId))return {status:'error'};
      try {
        const data=await rpc('verify_trip_message_submission',{p_trip_id:input.roomId,p_submission_id:input.submissionId});
        if(accessFailure(data))return data;
        if(object(data)&&exact(data,['status','receipt'])&&data.status==='found'){const value=receipt(data.receipt,input.roomId,input.submissionId);if(value)return {status:'found',receipt:value};}
        // Database deliberately never proves absence. Preserve the lock on an unknown result.
      }catch{/* Read failures cannot acknowledge an uncertain send. */}
      return {status:'error'};
    },
    async report(input) {
      if(!object(input)||!exact(input,['roomId','messageId','reason'])||!conversationUuid(input.roomId)||!conversationUuid(input.messageId)||!['harassment','spam','privacy','other'].includes(input.reason))return {status:'error'};
      try {
        const data=await rpc('report_trip_message',{p_trip_id:input.roomId,p_message_id:input.messageId,p_reason:input.reason});
        if(accessFailure(data))return data;
        if(object(data)&&exact(data,['status','reportId'])&&data.status==='ok'&&conversationUuid(data.reportId))return {status:'ok',reportId:data.reportId};
      }catch{/* Do not automatically repeat reports. */}
      return {status:'uncertain'};
    },
  };
}
