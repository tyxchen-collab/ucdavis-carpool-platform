import { participationGuidance } from '@/lib/participation-ui';
import { ApplicationHistory,OwnedParticipationTrips } from '@/components/ParticipationSections';
import { participationEnabled } from '@/lib/participation';
export const dynamic = 'force-dynamic';
import Link from 'next/link';
import { requireUser } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { createTripStore } from '@/lib/trip-store';
import { isPublicationId, luggageTypes } from '@/lib/trip-input';
import { ownedReceipt, type PublishedTrip } from '@/lib/trip-publishing';
export default async function Dashboard({ searchParams }: { searchParams: Promise<Record<string,string|string[]|undefined>> }) {
  const user = await requireUser('/dashboard');
  const params = await searchParams;
  let receipt: PublishedTrip | null = null;
  let receiptError = '';
  if (params.published !== undefined) {
    if (!isPublicationId(params.published)) receiptError = '发布记录链接无效。';
    else {
      try {
        const client = await createClient();
        if (!client) receiptError = '请登录后查看发布记录。';
        else {
          const { data, error } = await createTripStore(client).findOwned(params.published.toLowerCase(),user.id);
          if (error) receiptError = '暂时无法确认发布记录，请稍后刷新；请勿重复新建同一行程。';
          else { receipt = ownedReceipt(data as PublishedTrip | null,user.id); if (!receipt) receiptError = '没有找到属于你的发布记录。'; }
        }
      } catch { receiptError = '暂时无法确认发布记录，请稍后刷新；请勿重复新建同一行程。'; }
    }
  }
  return <section className="shell page narrow"><div className="eyebrow">YOUR NEXT CHAPTER</div><h1 className="page-title">我的同行空间</h1><p className="muted">你的 UC Davis 邮箱已验证。</p>
    {receiptError && <div className="notice error" role="alert">{receiptError}</div>}
    {receipt && <section className="panel preview" role="status"><span className="tag">已核实的发布记录</span><h2>行程已保存</h2><p>当前状态：{({active:'已发布',cancelled:'已取消',completed:'已结束'})[receipt.status]}</p><h3>{receipt.origin} → {receipt.destination}</h3><p>{receipt.departure_date} · {receipt.departure_time.slice(0,5)}（加州时间） · 时间弹性 ±{receipt.time_flexibility_minutes} 分钟</p><p>已有 {receipt.existing_traveler_count} 位出行（含自己） · 计划另外寻找 {receipt.additional_companions_requested} 位同行</p><p>行李：{luggageTypes[receipt.luggage_type]} · 共 {receipt.luggage_quantity} 件</p><p>{receipt.notes||'未填写行程说明'}</p><p className="muted">已接入真实行程发布与浏览；{participationGuidance(participationEnabled(process.env))}</p></section>}
    <div className="panel empty"><h2>下一段旅程，从这里开始</h2><p>你可以完善私人资料，或创建预览后确认发布行程。{participationGuidance(participationEnabled(process.env))}</p><Link href="/profile" className="button">完善个人资料</Link><p><Link href="/trips/new" className="text-link">创建行程预览 →</Link></p><Link href="/trips" className="text-link">浏览真实行程 →</Link></div>
    {participationEnabled(process.env)&&<><ApplicationHistory presentationToken={params.participation} cursor={params.applications} ownedAfter={params.ownedAfter}/><OwnedParticipationTrips userId={user.id} after={params.ownedAfter} applications={params.applications}/></>}
  </section>;
}
