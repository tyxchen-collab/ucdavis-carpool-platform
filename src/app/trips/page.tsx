import Link from 'next/link';
import { requireUser } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { createBrowseStore } from '@/lib/trip-browse-store';
import { browseHref, listRealTrips, parseBrowseQuery, type BrowseResult } from '@/lib/trip-browsing';
import RealTripSearchForm from '@/components/RealTripSearchForm';
import RealTripCard from '@/components/RealTripCard';
export const dynamic = 'force-dynamic';
export default async function Trips({searchParams}:{searchParams:Promise<Record<string,string|string[]|undefined>>}) {
  const user = await requireUser('/trips');
  const parsed = parseBrowseQuery(await searchParams);
  let result: BrowseResult|null = null;
  if (parsed.ok) {
    try {
      const client = await createClient();
      result = client ? await listRealTrips(createBrowseStore(client),user,parsed.value) : {status:'permission',message:'请先登录并验证 UC Davis 邮箱。'};
    } catch { result = {status:'error',message:'暂时无法加载行程，请稍后重试。'}; }
  }
  return <section className="shell page"><div className="eyebrow">GOING THE SAME WAY</div><h1 className="page-title">寻找你的同路人</h1><p className="muted">以下为已发布、尚未出发的行程。地点按文字包含筛选，不进行别名匹配。所有日期和时间均为加州时间。</p><div className="notice">信息由用户填写，请自行核实集合地点、行李空间与出行安排。</div><RealTripSearchForm filters={parsed.ok ? parsed.value.filters : undefined}/><p><Link className="text-link" href="/trips">清除筛选</Link></p>
    {!parsed.ok && <div className="notice error" role="alert">{parsed.message}</div>}
    {result && result.status !== 'ok' && <div className="notice error" role="alert">{result.message} <Link href={parsed.ok ? browseHref(parsed.value.filters) : '/trips'} className="text-link">重新查看</Link></div>}
    {result?.status === 'ok' && <><div className="section-heading"><h2>已发布行程</h2><span className="muted">按出发日期、时间排序</span></div>{result.trips.length ? <div className="cards">{result.trips.map(trip=><RealTripCard key={trip.id} trip={trip}/>)}</div> : <div className="panel empty"><h2>{result.scanLimited ? '本批次暂无可展示行程' : '暂时没有符合条件的行程'}</h2><p>{result.scanLimited ? '仍有数据待筛选，请继续查看。' : '试试调整地点或日期，也可以发布自己的计划。'}</p></div>}
      {result.scanLimited && result.trips.length>0 && <p className="muted">本次已达到筛选数量上限，可继续查看后续行程。</p>}
      <nav className="browse-pagination" aria-label="行程分页">{parsed.ok && parsed.value.after && <Link href={browseHref(parsed.value.filters)} className="text-link">返回筛选第一页</Link>}{parsed.ok && result.next && <Link href={browseHref(parsed.value.filters,result.next)} className="button">继续查看 →</Link>}</nav></>}
    <p><Link className="text-link" href="/trips/new">发起同行计划 ＋</Link></p></section>;
}