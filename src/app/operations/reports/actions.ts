'use server';
import {createClient} from '@/lib/supabase/server';
import {isEligibleUser} from '@/lib/auth-policy';
import {participationPrincipal} from '@/lib/participation-principal';
import {moderationEnabled,validModerationReceipt,type OperationResult} from '@/lib/release-safety';
import {conversationUuid} from '@/lib/conversation';
export async function moderateReport(principal:string,reportId:string,action:'hide'|'dismiss',operationId:string,readOnly:boolean):Promise<OperationResult>{
 if(!moderationEnabled(process.env)||!conversationUuid(reportId)||!conversationUuid(operationId)||!['hide','dismiss'].includes(action)||typeof readOnly!=='boolean')return {status:'denied'};
 try{const c=await createClient();if(!c)return {status:'denied'};const {data,error}=await c.auth.getUser();if(error||!data.user||!isEligibleUser(data.user)||participationPrincipal(data.user.id)!==principal)return {status:'denied'};
 const result=await c.rpc(readOnly?'moderation_operation':'resolve_message_report',readOnly?{p_operation_id:operationId}:{p_report_id:reportId,p_action:action,p_operation_id:operationId}).abortSignal(AbortSignal.timeout(12000)).retry(false);
 return !result.error&&validModerationReceipt(result.data,operationId,reportId,action)?{status:'confirmed'}:{status:'unknown'};
 }catch{return {status:'unknown'};}
}
