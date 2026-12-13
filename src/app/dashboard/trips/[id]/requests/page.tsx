import Link from 'next/link';
import CancelTrip from '@/components/CancelTrip';
import { notFound } from 'next/navigation';
import { requireUser } from '@/lib/auth';
import { participationEnabled,participationUuid } from '@/lib/participation';
import { participationContext } from '@/lib/participation-page';
import { OwnerRequests } from '@/components/ParticipationSections';
export const dynamic='force-dynamic';
export default async function Requests({params,searchParams}:{params:Promise<{id:string}>;searchParams:Promise<Record<string,string|string[]|undefined>>}) {
 const {id}=await params;
 const user=await requireUser(participationUuid(id)?`/dashboard/trips/${id.toLowerCase()}/requests`:'/dashboard');
 if(!participationEnabled(process.env))return <section className="shell page narrow"><h1>同行申请功能尚未开放</h1><Link href="/dashboard">返回我的空间</Link></section>;
 const valid=participationUuid(id);if(!valid)notFound();
 const context=await participationContext();if(!context)notFound();
 const {data,error}=await context.client.from('trips').select('id,origin,destination,departure_date,departure_time,status,owner_id').eq('id',valid).eq('owner_id',user.id).abortSignal(AbortSignal.timeout(15000)).retry(false).maybeSingle();
 if(error)throw new Error('暂时无法加载申请管理');
 if(!data||data.owner_id!==user.id)notFound();
 const query=await searchParams;
 return <section className="shell page narrow"><Link href="/dashboard">← 我的空间</Link><h1>同行申请管理</h1><h2>{data.origin} → {data.destination}</h2><p>{data.departure_date} · {data.departure_time.slice(0,5)}（加州时间）</p><CancelTrip principal={context.principal} tripId={valid} status={data.status}/><OwnerRequests presentationToken={query.participation} tripId={valid} cursor={query.cursor} trip={{status:data.status,departure_date:data.departure_date,departure_time:data.departure_time}}/></section>;
}
