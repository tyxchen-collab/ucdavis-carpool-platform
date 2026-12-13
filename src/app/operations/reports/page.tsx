import Link from 'next/link';
import {notFound} from 'next/navigation';
import {requireUser} from '@/lib/auth';
import {createClient} from '@/lib/supabase/server';
import {participationPrincipal} from '@/lib/participation-principal';
import {moderationEnabled,parseReviewPage} from '@/lib/release-safety';
import {conversationUuid,conversationTimestamp} from '@/lib/conversation';
import ReportReview from '@/components/ReportReview';
export const dynamic='force-dynamic';
export default async function Reports({searchParams}:{searchParams:Promise<Record<string,string|string[]|undefined>>}){
 if(!moderationEnabled(process.env))notFound();const user=await requireUser('/operations/reports'),client=await createClient();if(!client)notFound();
 const q=await searchParams;const id=q.beforeId,time=q.beforeTime;if((id!==undefined||time!==undefined)&&(!conversationUuid(id)||!conversationTimestamp(time)))notFound();
 const result=await client.rpc('moderation_report_queue',{p_before_created_at:time??null,p_before_id:id??null,p_limit:20}).abortSignal(AbortSignal.timeout(12000)).retry(false);if(result.error)notFound();const page=parseReviewPage(result.data);if(!page)throw Error('审核列表暂不可用');
 return <section className="shell page narrow"><h1>举报审核</h1><p>仅限明确获授权的审核人员。仅显示被举报内容，不展示成员身份或其他聊天记录。</p>{!page.items.length&&<p role="status">暂无举报。</p>}{page.items.map(r=><ReportReview key={r.reportId} principal={participationPrincipal(user.id)} review={r}/>)}{page.nextCursor&&<Link className="button secondary" href={'/operations/reports?beforeId='+page.nextCursor.id+'&beforeTime='+encodeURIComponent(page.nextCursor.createdAt)}>查看更早举报</Link>}</section>;
}
