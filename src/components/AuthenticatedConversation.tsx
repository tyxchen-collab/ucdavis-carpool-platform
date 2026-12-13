'use client';
import { useMemo } from 'react';
import TripConversation from './TripConversation';
import { conversationHistory,conversationSend,conversationVerify,conversationReport } from '@/app/conversation/actions';
import type { ConversationService } from '@/lib/conversation';
export default function AuthenticatedConversation({principal,roomId}:{principal:string;roomId:string}) {
  const service=useMemo<ConversationService>(()=>({history:input=>conversationHistory(principal,input),send:input=>conversationSend(principal,input),verify:input=>conversationVerify(principal,input),report:input=>conversationReport(principal,input)}),[principal]);
  return <TripConversation principal={principal} roomId={roomId} service={service} durable/>;
}
