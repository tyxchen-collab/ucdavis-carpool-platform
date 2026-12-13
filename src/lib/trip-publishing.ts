import { isEligibleUser, type AuthUser } from './auth-policy.ts';
import { isPublicationId, validateTripInput, type TripInput, type FieldErrors } from './trip-input.ts';

export type PublishedTrip = TripInput & { id: string; owner_id: string; status: 'active' | 'cancelled' | 'completed' };
export type TripInsert = TripInput & { id: string };
export const TRIP_COLUMNS = 'id,owner_id,origin,destination,departure_date,departure_time,time_flexibility_minutes,existing_traveler_count,additional_companions_requested,luggage_type,luggage_quantity,notes,status';
type StoreResult = { data: PublishedTrip | null; error: { code?: string } | null };
export type TripStore = {
  findOwned(id: string, ownerId: string): Promise<StoreResult>;
  insert(input: TripInsert): Promise<StoreResult>;
};
export type PublishState = { status: 'idle' | 'invalid' | 'permission' | 'error' | 'uncertain'; message: string; errors?: FieldErrors };
export type PublishResult = PublishState | { status: 'published'; id: string };
export const INITIAL_PUBLISH_STATE: PublishState = { status: 'idle', message: '' };
const permission = (): PublishState => ({ status: 'permission', message: '当前账号暂时无法发布，请确认登录及 UC Davis 邮箱验证状态后重试。' });
const conflict = (): PublishState => ({ status: 'error', message: '这次发布与已有记录不一致，请重新生成预览后再发布。' });
const uncertain = (): PublishState => ({ status: 'uncertain', message: '发布结果暂时无法确认。请保留当前预览，稍后点击重试；请勿重复新建同一行程。' });
export function ownedReceipt(row: PublishedTrip | null, ownerId: string): PublishedTrip | null {
  return row && row.owner_id === ownerId && isPublicationId(row.id) && ['active','cancelled','completed'].includes(row.status) ? row : null;
}
export function matchesPublication(row: PublishedTrip | null, id: string, ownerId: string, input: TripInput): boolean {
  if (!ownedReceipt(row, ownerId) || row!.id.toLowerCase() !== id.toLowerCase()) return false;
  // PostgreSQL serializes minute-precision time as HH:mm:00. Never discard nonzero seconds.
  const storedTime = /^([01]\d|2[0-3]):[0-5]\d(?::00(?:\.0+)?)?$/.test(row!.departure_time) ? row!.departure_time.slice(0,5) : null;
  return (Object.keys(input) as (keyof TripInput)[]).every(key => key === 'departure_time' ? storedTime === input[key] : row![key] === input[key]);
}
export function tripInsert(id: string, input: TripInput): TripInsert {
  // Explicit column allowlist. owner_id/status/timestamps remain database defaults;
  // preview names and acknowledgement fields never enter the persisted payload.
  return { id, origin: input.origin, destination: input.destination, departure_date: input.departure_date, departure_time: input.departure_time, time_flexibility_minutes: input.time_flexibility_minutes, existing_traveler_count: input.existing_traveler_count, additional_companions_requested: input.additional_companions_requested, luggage_type: input.luggage_type, luggage_quantity: input.luggage_quantity, notes: input.notes };
}
export async function publishTripIntent(raw: Record<string, unknown>, deps: { getUser(): Promise<AuthUser | null>; store: TripStore; now?: () => number }): Promise<PublishResult> {
  let user: AuthUser | null;
  try { user = await deps.getUser(); } catch { return permission(); }
  if (!isEligibleUser(user)) return permission();
  const ownerId = user!.id;
  if (!isPublicationId(raw.intentId)) return { status: 'invalid', message: '发布预览已失效，请重新生成预览。' };
  const id = raw.intentId.toLowerCase();
  // Validate syntax/DST even on retries, but allow recovery of an existing matching
  // publication after its departure time. Only NEW inserts must still be future.
  const parsed = validateTripInput(raw, { requireFuture: false });
  if (!parsed.ok) return { status: 'invalid', message: '请检查行程中标出的内容。', errors: parsed.errors };
  if (raw.publishAck !== 'on') return { status: 'invalid', message: '请确认发布后其他已验证用户可以查看行程。', errors: { publishAck: '请先勾选发布确认。' } };
  const resolve = async (): Promise<StoreResult> => deps.store.findOwned(id, ownerId);
  let existing: StoreResult;
  try { existing = await resolve(); } catch { return { status: 'error', message: '暂时无法读取发布状态，请保留预览后重试。' }; }
  if (existing.error) return existing.error.code === '42501' ? permission() : { status: 'error', message: '暂时无法读取发布状态，请保留预览后重试。' };
  if (existing.data) return matchesPublication(existing.data, id, ownerId, parsed.value) ? { status: 'published', id } : conflict();
  if (parsed.departureMillis <= (deps.now || Date.now)()) return { status: 'invalid', message: '出发时间已过，请修改后重新生成预览。', errors: { time: '出发时间需晚于当前加州时间。' } };
  let inserted: StoreResult;
  try { inserted = await deps.store.insert(tripInsert(id, parsed.value)); }
  catch { inserted = { data: null, error: { code: 'TRANSPORT_UNKNOWN' } }; }
  if (!inserted.error && inserted.data) return matchesPublication(inserted.data, id, ownerId, parsed.value) ? { status: 'published', id } : conflict();
  // Read-only reconciliation, never a second INSERT. A concurrent insert, timeout,
  // or lost response cannot turn an arbitrary UUID conflict into success.
  let recovered: StoreResult;
  try { recovered = await resolve(); } catch { return uncertain(); }
  if (!recovered.error && recovered.data) return matchesPublication(recovered.data, id, ownerId, parsed.value) ? { status: 'published', id } : conflict();
  if (inserted.error?.code === '23505' && !recovered.error) return conflict();
  if (inserted.error?.code === '42501') return permission();
  if (['23514','22007','22008'].includes(inserted.error?.code || '')) return { status: 'invalid', message: '行程未通过校验，出发时间可能已过，请检查后重新生成预览。' };
  return uncertain();
}
