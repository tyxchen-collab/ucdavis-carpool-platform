import Link from 'next/link';
import { ownerLabel, type TripView } from '@/lib/trip-browsing';
export default function RealTripCard({trip}:{trip:TripView}) {
  return <article className="trip-card real-trip"><div className="row"><span className="tag">{ownerLabel(trip)}</span><span className="muted">已发布</span></div><div className="route"><div><i className="dot"/>{trip.origin}</div><div><i className="dot filled"/>{trip.destination}</div></div><p>{trip.departure_date} · {trip.departure_time}（加州时间）</p><p className="muted">时间弹性 ±{trip.time_flexibility_minutes} 分钟</p><p>已有 {trip.existing_traveler_count} 位出行 · 计划另外寻找 {trip.additional_companions_requested} 位同行</p><div className="card-bottom"><span className="muted">加入和私聊尚未开放</span><Link href={`/trips/${trip.id}`} className="text-link" aria-label={`查看${trip.origin}至${trip.destination}的行程`}>查看行程 ↗</Link></div></article>;
}
