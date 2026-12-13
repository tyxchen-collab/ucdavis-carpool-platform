import { conversationEnabled } from '@/lib/conversation-store';
import { participationEnabled } from '@/lib/participation';
import { PassengerPanel } from '@/components/ParticipationSections';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireUser } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { createBrowseStore } from '@/lib/trip-browse-store';
import { getRealTrip, ownerLabel, validTripUuid } from '@/lib/trip-browsing';
import { luggageTypes } from '@/lib/trip-input';
export const dynamic = 'force-dynamic';
export default async function TripDetails({params,searchParams}:{params:Promise<{id:string}>;searchParams:Promise<Record<string,string|string[]|undefined>>}) {
  const {id} = await params;
  const user = await requireUser(validTripUuid(id) ? `/trips/${id.toLowerCase()}` : '/trips');
  if (!validTripUuid(id)) notFound();
  let result: Awaited<ReturnType<typeof getRealTrip>>;
  try { const client = await createClient(); result = client ? await getRealTrip(createBrowseStore(client),user,id) : {status:'permission'}; }
  catch { result = {status:'error'}; }
  if (result.status === 'unavailable') notFound();
  if (result.status !== 'ok') return <section className="shell page narrow"><div className="notice error" role="alert">暂时无法加载行程，请稍后重试。</div><Link href="/trips" className="text-link">返回行程列表</Link></section>;
  const trip = result.trip;
  return <section className="shell page narrow"><Link href="/trips" className="text-link">← 返回行程列表</Link><article className="detail panel real-trip"><span className="tag">{ownerLabel(trip)}</span><h1 className="page-title">{trip.origin}<span className="detail-arrow">↓</span>{trip.destination}</h1><div className="detail-stats"><div><span>出发日期（加州时间）</span><strong>{trip.departure_date}</strong></div><div><span>出发时间（加州时间）</span><strong>{trip.departure_time}</strong></div><div><span>时间弹性</span><strong>±{trip.time_flexibility_minutes} 分钟</strong></div></div><p>已有 {trip.existing_traveler_count} 位出行（含发起人）</p><p>计划另外寻找 {trip.additional_companions_requested} 位同行</p><p>行李：{luggageTypes[trip.luggage_type]} · 共 {trip.luggage_quantity} 件</p>{conversationEnabled(process.env)&&<p><Link className="button secondary" href={`/trips/${trip.id}/conversation`}>查看行程群聊</Link></p>}<h2>行程说明</h2><p className="trip-notes">{trip.notes || '未填写行程说明'}</p>{participationEnabled(process.env) ? <PassengerPanel presentationToken={(await searchParams).participation} tripId={trip.id} isOwn={trip.isOwn}/> : <><div className="notice">本页仅展示行程信息，不读取私人资料或参与记录。加入行程和私聊尚未开放，平台不提供运输或支付服务。</div><button disabled className="button">加入行程 · 尚未开放</button></>}</article></section>;
}
