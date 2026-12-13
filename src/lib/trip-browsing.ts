import { Temporal } from '@js-temporal/polyfill';
import { isEligibleUser, type AuthUser } from './auth-policy.ts';
import { TRIP_ZONE, type LuggageType } from './trip-input.ts';

export const PAGE_SIZE = 20;
export const BATCH_SIZE = 40;
export const MAX_BATCHES = 5;
export type Filters = { from: string; to: string; date: string };
export type Position = { date: string; time: string; id: string };
export type BrowseQuery = { filters: Filters; after: Position | null };
export type BrowseRow = {
  id: string; owner_id: string; origin: string; destination: string;
  departure_date: string; departure_time: string; status: string;
  time_flexibility_minutes: number; existing_traveler_count: number;
  additional_companions_requested: number; luggage_type: LuggageType;
  luggage_quantity: number; notes: string;
};
export type TripView = Omit<BrowseRow, 'owner_id' | 'status'> & { isOwn: boolean };
export type BrowseStore = {
  batch(filters: Filters, after: Position | null, earliestDate: string, limit: number): Promise<BrowseRow[]>;
  detail(id: string): Promise<BrowseRow | null>;
};
export function validTripUuid(value: unknown): value is string {
  return typeof value === 'string' && value.length === 36 && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}
function validDate(value: string) {
  try { return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number(value.slice(0,4)) >= 1 && Temporal.PlainDate.from(value, { overflow: 'reject' }).toString() === value; }
  catch { return false; }
}
const minuteTime = (value: string) => value === value.trim() && /^([01]\d|2[0-3]):[0-5]\d(?::00(?:\.0+)?)?$/.test(value);
const filterKey = (filters: Filters) => JSON.stringify([filters.from, filters.to, filters.date]);
export function encodeCursor(position: Position, filters: Filters): string {
  return Buffer.from(JSON.stringify({ v: 1, filters: filterKey(filters), ...position })).toString('base64url');
}
export function parseBrowseQuery(params: Record<string, string | string[] | undefined>): { ok: true; value: BrowseQuery } | { ok: false; message: string } {
  for (const key of Object.keys(params)) {
    if (!['from','to','date','cursor'].includes(key) || typeof params[key] !== 'string') return { ok: false, message: '筛选链接无效，请清除筛选后重试。' };
  }
  const from = (params.from as string || '').trim().replace(/\s+/g,' ');
  const to = (params.to as string || '').trim().replace(/\s+/g,' ');
  const date = params.date as string || '';
  if ([from,to].some(text => [...text].length > 120 || /[\u0000-\u001f\u007f]/.test(text))) return { ok: false, message: '地点最多 120 个字，请勿包含控制字符。' };
  if (date && !validDate(date)) return { ok: false, message: '请选择有效的出发日期（加州时间）。' };
  const filters = { from,to,date };
  let after: Position | null = null;
  if (params.cursor !== undefined) {
    try {
      const text = params.cursor as string;
      if (!text || text.length > 4096 || !/^[A-Za-z0-9_-]+$/.test(text)) throw Error();
      const bytes = Buffer.from(text,'base64url');
      if (bytes.toString('base64url') !== text) throw Error();
      const data = JSON.parse(bytes.toString('utf8'));
      if (data.v !== 1 || data.filters !== filterKey(filters) || typeof data.date !== 'string' || !validDate(data.date) || typeof data.time !== 'string' || data.time.length !== 5 || !/^([01]\d|2[0-3]):[0-5]\d$/.test(data.time) || !validTripUuid(data.id) || Object.keys(data).sort().join(',') !== 'date,filters,id,time,v') throw Error();
      after = { date:data.date,time:data.time,id:data.id.toLowerCase() };
    } catch { return { ok: false, message: '分页链接已失效，请从筛选结果第一页重新查看。' }; }
  }
  return { ok:true,value:{filters,after} };
}
// PostgreSQL's ***= director treats the entire remainder as literal text.
// imatch supplies case-insensitivity and substring semantics. Unlike PostgREST
// ilike, it does not translate a user's literal '*' into a wildcard.
export const literalContains = (text: string) => `***=${text}`;
export function departureInstant(row: Pick<BrowseRow,'departure_date'|'departure_time'>): number | null {
  try {
    if (!validDate(row.departure_date) || !minuteTime(row.departure_time)) return null;
    const day = Temporal.PlainDate.from(row.departure_date);
    return Temporal.ZonedDateTime.from({ timeZone:TRIP_ZONE,year:day.year,month:day.month,day:day.day,hour:Number(row.departure_time.slice(0,2)),minute:Number(row.departure_time.slice(3,5)) },{ disambiguation:'reject' }).epochMilliseconds;
  } catch { return null; }
}
export function visibleTrip(row: BrowseRow, now: number): boolean {
  const instant = departureInstant(row);
  return row.status === 'active' && validTripUuid(row.id) && instant !== null && instant > now;
}
export function tripView(row: BrowseRow, ownerId: string): TripView {
  // Explicit output allowlist: never spread database rows into UI props.
  return { id:row.id,origin:row.origin,destination:row.destination,departure_date:row.departure_date,departure_time:row.departure_time.slice(0,5),time_flexibility_minutes:row.time_flexibility_minutes,existing_traveler_count:row.existing_traveler_count,additional_companions_requested:row.additional_companions_requested,luggage_type:row.luggage_type,luggage_quantity:row.luggage_quantity,notes:row.notes,isOwn:row.owner_id === ownerId };
}
export const ownerLabel = (trip: Pick<TripView,'isOwn'>) => trip.isOwn ? '我的行程' : '同行发起人';
export function browseHref(filters: Filters, cursor?: string): string {
  const params = new URLSearchParams();
  for (const [key,value] of Object.entries(filters)) if (value) params.set(key,value);
  if (cursor) params.set('cursor',cursor);
  return `/trips${params.size ? `?${params}` : ''}`;
}
const positionOf = (row: BrowseRow): Position => ({date:row.departure_date,time:row.departure_time.slice(0,5),id:row.id.toLowerCase()});
export type BrowseResult = { status:'ok'; trips:TripView[]; next:string|null; scanLimited:boolean } | { status:'permission'|'error'; message:string };
export async function listRealTrips(store: BrowseStore, user: AuthUser|null, query: BrowseQuery, now = Date.now()): Promise<BrowseResult> {
  if (!isEligibleUser(user)) return {status:'permission',message:'请先登录并验证 UC Davis 邮箱。'};
  const today = Temporal.Instant.fromEpochMilliseconds(now).toZonedDateTimeISO(TRIP_ZONE).toPlainDate().toString();
  const found: BrowseRow[] = [];
  let after = query.after;
  try {
    for (let batch = 0; batch < MAX_BATCHES; batch++) {
      const rows = await store.batch(query.filters,after,today,BATCH_SIZE);
      for (const row of rows) {
        // DB constraints guarantee cursor fields; fail closed if that contract breaks.
        if (!validDate(row.departure_date) || !minuteTime(row.departure_time) || !validTripUuid(row.id)) throw Error();
        after = positionOf(row);
        if (visibleTrip(row,now)) found.push(row);
        if (found.length > PAGE_SIZE) return {status:'ok',trips:found.slice(0,PAGE_SIZE).map(row=>tripView(row,user!.id)),next:encodeCursor(positionOf(found[PAGE_SIZE-1]),query.filters),scanLimited:false};
      }
      if (rows.length < BATCH_SIZE) return {status:'ok',trips:found.map(row=>tripView(row,user!.id)),next:null,scanLimited:false};
    }
    return {status:'ok',trips:found.map(row=>tripView(row,user!.id)),next:after ? encodeCursor(after,query.filters) : null,scanLimited:true};
  } catch { return {status:'error',message:'暂时无法加载行程，请稍后重试。'}; }
}
export async function getRealTrip(store: BrowseStore, user: AuthUser|null, id: string, now = Date.now()): Promise<{status:'ok';trip:TripView}|{status:'unavailable'|'permission'|'error'}> {
  if (!isEligibleUser(user)) return {status:'permission'};
  if (!validTripUuid(id)) return {status:'unavailable'};
  try {
    const row = await store.detail(id.toLowerCase());
    return row && row.id.toLowerCase() === id.toLowerCase() && visibleTrip(row,now) ? {status:'ok',trip:tripView(row,user!.id)} : {status:'unavailable'};
  } catch { return {status:'error'}; }
}
