'use server';
import { createClient } from '@/lib/supabase/server';
import { isEligibleUser } from '@/lib/auth-policy';
import { participationPrincipal } from '@/lib/participation-principal';
import { conversationEnabled, createConversationStore } from '@/lib/conversation-store';
import type { ConversationService } from '@/lib/conversation';

async function context(principal:string) {
  if(!conversationEnabled(process.env))return null;
  try {
    const client=await createClient();if(!client)return null;
    const {data,error}=await client.auth.getUser();
    if(error||!isEligibleUser(data.user)||!data.user||participationPrincipal(data.user.id)!==principal)return null;
    return createConversationStore(client);
  }catch{return null;}
}
const denied = {status:'revoked',reason:'ineligible'} as const;
export async function conversationHistory(principal:string,input:Parameters<ConversationService['history']>[0]) {const service=await context(principal);return service?service.history(input):denied;}
export async function conversationSend(principal:string,input:Parameters<ConversationService['send']>[0]) {const service=await context(principal);return service?service.send(input):denied;}
export async function conversationVerify(principal:string,input:Parameters<ConversationService['verify']>[0]) {const service=await context(principal);return service?service.verify(input):denied;}
export async function conversationReport(principal:string,input:Parameters<ConversationService['report']>[0]) {const service=await context(principal);return service?service.report(input):denied;}
