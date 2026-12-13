import type { Filters } from '@/lib/trip-browsing';
export default function RealTripSearchForm({filters={from:'',to:'',date:''}}:{filters?:Filters}) {
  return <form action="/trips" className="search real-search"><label><span>○ 出发地</span><input name="from" defaultValue={filters.from} maxLength={120} placeholder="例如：Davis"/></label><label><span>◎ 目的地</span><input name="to" defaultValue={filters.to} maxLength={120} placeholder="例如：SFO"/></label><label><span>▦ 出发日期（加州时间）</span><input name="date" type="date" defaultValue={filters.date} min="0001-01-01" max="9999-12-31"/></label><button className="button">筛选行程 ↗</button></form>;
}
