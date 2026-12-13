import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireUser } from '@/lib/auth';
import { participationPrincipal } from '@/lib/participation-principal';
import { conversationEnabled } from '@/lib/conversation-store';
import { conversationUuid } from '@/lib/conversation';
import AuthenticatedConversation from '@/components/AuthenticatedConversation';
export const dynamic='force-dynamic';
export const fetchCache='force-no-store';
export default async function ConversationPage({params}:{params:Promise<{id:string}>}) {
  if(!conversationEnabled(process.env))notFound();
  const {id}=await params;if(!conversationUuid(id))notFound();
  const user=await requireUser(`/trips/${id}/conversation`);
  return <section className="shell page narrow"><Link href="/dashboard" className="text-link">← 返回我的同行空间</Link><AuthenticatedConversation principal={participationPrincipal(user.id)} roomId={id}/></section>;
}
