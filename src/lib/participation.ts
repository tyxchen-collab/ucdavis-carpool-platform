import { Temporal } from '@js-temporal/polyfill';
import { isEligibleUser, type AuthUser } from './auth-policy.ts';

export type ParticipationStatus = 'pending' | 'approved' | 'rejected' | 'withdrawn';
export type ParticipationAction = 'request' | 'withdraw' | 'approve' | 'reject';
export type RequestReceipt = {
  application_id: string; party_size: number; status: ParticipationStatus;
  created_at: string; updated_at: string;
};
export type MyRequest = RequestReceipt & { trip_id: string };
export type CapacitySummary = {
  trip_id: string; recruitment_limit: number; approved_people: number; remaining_capacity: number;
};
export type HistoryScope = { kind: 'mine' } | { kind: 'owner'; tripId: string };
export type HistoryPosition = { createdAt: string; id: string };
export type HistoryQuery = { after: HistoryPosition | null; limit: number };
export type HistoryPage<T> = { items: T[]; nextCursor: string | null };
export type RpcFailure = { kind: 'rpc'; code: string } | { kind: 'transport' | 'invalid-response' };
export type RpcReply<T> = { data: T; error: null } | { data: null; error: RpcFailure };
export type ParticipationFailure = {
  status: 'disabled' | 'invalid' | 'permission' | 'conflict' | 'uncertain' | 'error'; message: string;
};
export type ParticipationResult<T> = ParticipationFailure | { status: 'ok'; message: string; data: T };
export type ParticipationActionState = ParticipationResult<RequestReceipt> | { status: 'idle'; message: string };
export type MutationInput = { action: 'request'; tripId: string; partySize: number }
  | { action: 'withdraw' | 'approve' | 'reject'; tripId: string; requestId: string };
export interface ParticipationStore {
  request(tripId: string, partySize: number): Promise<RpcReply<RequestReceipt>>;
  withdraw(tripId: string, requestId: string): Promise<RpcReply<RequestReceipt>>;
  decide(tripId: string, requestId: string, decision: 'approved' | 'rejected'): Promise<RpcReply<RequestReceipt>>;
  capacity(tripId: string): Promise<RpcReply<CapacitySummary>>;
  mine(query: HistoryQuery): Promise<RpcReply<MyRequest[]>>;
  owner(tripId: string, query: HistoryQuery): Promise<RpcReply<RequestReceipt[]>>;
}
export type ParticipationDependencies = {
  enabled: boolean; getUser(): Promise<AuthUser | null>; store: ParticipationStore; now?: () => number;
};

// Called with process.env only on the server. This module never reads environment
// variables or credentials itself; clients cannot change the server's decision.
export const participationEnabled = (env: Record<string, string | undefined>) => env.DAVIS_PARTICIPATION_READY === 'true';
export const participationDisabled = (): ParticipationFailure => ({ status: 'disabled', message: '同行申请功能尚未开放。' });
const invalid = (): ParticipationFailure => ({ status: 'invalid', message: '申请信息或分页链接无效，请重新查看后再试。' });
const permission = (): ParticipationFailure => ({ status: 'permission', message: '请先登录并验证有效的 UC Davis 邮箱。' });
const unavailable = (): ParticipationFailure => ({ status: 'error', message: '暂时无法读取申请信息，请稍后重新查看。' });
export const uncertainParticipation = (): ParticipationFailure => ({ status: 'uncertain', message: '操作结果暂时无法确认，请先刷新查看最新申请状态；系统不会自动重试。' });

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
    && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
}
function keys(value: Record<string, unknown>, expected: string[]) {
  return Object.keys(value).sort().join(',') === [...expected].sort().join(',');
}
export function participationUuid(value: unknown): string | null {
  return typeof value === 'string' && value.length === 36 && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value) ? value.toLowerCase() : null;
}
export function parsePartySize(value: unknown): number | null {
  if (typeof value === 'string' && /^[1-6]$/.test(value)) return Number(value);
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 6 ? value : null;
}
// Preserve PostgreSQL's microseconds and original offset; never round via Date.
export function participationTimestamp(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 40 || !/^(?!0000)\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,6})?(?:Z|[+-](?:0\d|1[0-5]):[0-5]\d)$/.test(value)) return false;
  try { Temporal.Instant.from(value); return true; } catch { return false; }
}
export function parseMutation(action: unknown, input: unknown): MutationInput | null {
  if (typeof action !== 'string' || !['request','withdraw','approve','reject'].includes(action) || !record(input)) return null;
  const tripId = participationUuid(input.tripId);
  if (!tripId) return null;
  if (action === 'request') {
    const partySize = parsePartySize(input.partySize);
    return partySize !== null && keys(input,['tripId','partySize']) ? {action,tripId,partySize} : null;
  }
  const requestId = participationUuid(input.requestId);
  return requestId && keys(input,['tripId','requestId']) ? {action: action as 'withdraw' | 'approve' | 'reject',tripId,requestId} : null;
}
export function readParticipationForm(action: ParticipationAction, form: FormData): Record<string, string> | null {
  if (!(form instanceof FormData)) return null;
  const fields = action === 'request' ? ['tripId','partySize'] : ['tripId','requestId'];
  // React's progressive form transport can include $ACTION_ metadata. It never
  // supplies domain fields or authorization; ignore only that reserved namespace.
  for (const name of form.keys()) if (!fields.includes(name) && !name.startsWith('$ACTION_')) return null;
  const result: Record<string,string> = {};
  for (const name of fields) {
    const values = form.getAll(name);
    if (values.length !== 1 || typeof values[0] !== 'string') return null;
    result[name] = values[0];
  }
  return result;
}
export function parseReceipt(value: unknown): RequestReceipt | null {
  if (!record(value) || !keys(value,['application_id','party_size','status','created_at','updated_at'])) return null;
  const id = participationUuid(value.application_id);
  if (!id || typeof value.party_size !== 'number' || parsePartySize(value.party_size) === null
    || !['pending','approved','rejected','withdrawn'].includes(value.status as string)
    || !participationTimestamp(value.created_at) || !participationTimestamp(value.updated_at)) return null;
  return { application_id:id,party_size:value.party_size,status:value.status as ParticipationStatus,created_at:value.created_at,updated_at:value.updated_at };
}
export function parseMyRequest(value: unknown): MyRequest | null {
  if (!record(value) || !keys(value,['application_id','party_size','status','created_at','updated_at','trip_id'])) return null;
  const {trip_id,...rest} = value;
  const tripId = participationUuid(trip_id), receipt = parseReceipt(rest);
  return tripId && receipt ? {...receipt,trip_id:tripId} : null;
}
export function parseCapacity(value: unknown, tripId: string): CapacitySummary | null {
  if (!record(value) || !keys(value,['trip_id','recruitment_limit','approved_people','remaining_capacity']) || participationUuid(value.trip_id) !== tripId) return null;
  const {recruitment_limit:limit,approved_people:used,remaining_capacity:remaining} = value;
  if (typeof limit !== 'number' || parsePartySize(limit) === null || typeof used !== 'number' || !Number.isInteger(used)
    || used < 0 || used > limit || typeof remaining !== 'number' || remaining !== limit-used) return null;
  return { trip_id:tripId,recruitment_limit:limit,approved_people:used,remaining_capacity:remaining };
}
function scopeValue(scope: unknown): HistoryScope | null {
  if (!record(scope)) return null;
  if (scope.kind === 'mine' && keys(scope,['kind'])) return {kind:'mine'};
  const tripId = participationUuid(scope.tripId);
  return scope.kind === 'owner' && tripId && keys(scope,['kind','tripId']) ? {kind:'owner',tripId} : null;
}
export function encodeParticipationCursor(scope: HistoryScope, position: HistoryPosition): string {
  const context = scopeValue(scope), id = participationUuid(position.id);
  if (!context || !id || !participationTimestamp(position.createdAt)) throw Error('Invalid participation cursor');
  return Buffer.from(JSON.stringify({v:1,...context,createdAt:position.createdAt,id})).toString('base64url');
}
export function parseHistoryQuery(scope: HistoryScope, input: unknown): HistoryQuery | null {
  const context = scopeValue(scope);
  if (!context || !record(input) || Object.keys(input).some(k => !['cursor','limit'].includes(k))) return null;
  let limit: number;
  if (!Object.hasOwn(input,'limit')) limit = 20;
  else if (typeof input.limit === 'number' && Number.isInteger(input.limit)) limit = input.limit;
  else if (typeof input.limit === 'string' && /^[1-9]\d{0,2}$/.test(input.limit)) limit = Number(input.limit);
  else return null;
  if (limit < 1 || limit > 100) return null;
  if (!Object.hasOwn(input,'cursor')) return {after:null,limit};
  try {
    const text = input.cursor;
    if (typeof text !== 'string' || !text || text.length > 2048 || !/^[A-Za-z0-9_-]+$/.test(text)) return null;
    const bytes = Buffer.from(text,'base64url');
    if (bytes.toString('base64url') !== text) return null;
    const value: unknown = JSON.parse(bytes.toString('utf8'));
    if (!record(value) || value.v !== 1 || !keys(value,[...Object.keys(context),'v','createdAt','id'])
      || value.kind !== context.kind || (context.kind === 'owner' && value.tripId !== context.tripId)
      || !participationTimestamp(value.createdAt)) return null;
    const id = participationUuid(value.id);
    return id ? {after:{createdAt:value.createdAt,id},limit} : null;
  } catch { return null; }
}
function comparePosition(a: HistoryPosition, b: HistoryPosition): number {
  const instant = Temporal.Instant.compare(a.createdAt,b.createdAt);
  return instant || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}
export function parseHistoryRows<T extends RequestReceipt>(value: unknown, query: HistoryQuery, parse: (row: unknown) => T | null): T[] | null {
  if (!Array.isArray(value) || value.length > query.limit) return null;
  const rows: T[] = [], seen = new Set<string>();
  let previous = query.after;
  for (const item of value) {
    const row = parse(item);
    if (!row || seen.has(row.application_id)) return null;
    const position = {createdAt:row.created_at,id:row.application_id};
    if (previous && comparePosition(position,previous) >= 0) return null;
    rows.push(row); seen.add(row.application_id); previous = position;
  }
  return rows;
}
export function validHistoryQuery(query: HistoryQuery): boolean {
  return record(query) && keys(query,['after','limit']) && typeof query.limit === 'number' && Number.isInteger(query.limit)
    && query.limit >= 1 && query.limit <= 100 && (query.after === null || (record(query.after)
      && keys(query.after,['createdAt','id']) && participationTimestamp(query.after.createdAt) && participationUuid(query.after.id) === query.after.id));
}
const knownCodes = new Set(['42501','23514','23505','22023','22P02','40001','40P01','55P03','57014','PGRST301','PGRST302','PGRST303','PGRST202']);
export function rpcFailure(error: unknown): RpcFailure {
  // SDK errors may be Error subclasses. Read only the allowlisted code; never
  // forward their message/details/hint/stack (or coerce arbitrary code values).
  try {
    const code = error && typeof error === 'object' && !Array.isArray(error) ? (error as {code?: unknown}).code : undefined;
    if (typeof code === 'string' && knownCodes.has(code)) return {kind:'rpc',code};
  } catch { /* A malformed getter is an unknown transport outcome. */ }
  return {kind:'transport'};
}
export function participationError(error: RpcFailure, mutation: boolean): ParticipationFailure {
  if (error.kind !== 'rpc' || error.code === '57014') return mutation ? uncertainParticipation() : unavailable();
  if (['42501','PGRST301','PGRST302','PGRST303'].includes(error.code)) return {status:'permission',message:'当前无法访问此行程或申请，请确认登录及邮箱验证状态。'};
  if (['22023','22P02'].includes(error.code)) return invalid();
  if (['23514','23505','40001','40P01','55P03'].includes(error.code)) return {status:'conflict',message:'行程或申请状态已变化，或名额不足，请刷新后再试。'};
  return {status:'error',message:'申请服务暂时不可用，请稍后重新查看。'};
}
async function authorize(deps: ParticipationDependencies): Promise<ParticipationFailure | null> {
  try {
    const user = await deps.getUser();
    return isEligibleUser(user, deps.now?.()) && participationUuid(user?.id) ? null : permission();
  } catch { return {status:'error',message:'暂时无法核验登录状态，请稍后重试。'}; }
}
export async function mutateParticipation(action: unknown, input: unknown, deps: ParticipationDependencies): Promise<ParticipationResult<RequestReceipt>> {
  if (deps.enabled !== true) return participationDisabled();
  const parsed = parseMutation(action,input);
  if (!parsed) return invalid();
  const denied = await authorize(deps);
  if (denied) return denied;
  try {
    const reply = parsed.action === 'request' ? await deps.store.request(parsed.tripId,parsed.partySize)
      : parsed.action === 'withdraw' ? await deps.store.withdraw(parsed.tripId,parsed.requestId)
      : await deps.store.decide(parsed.tripId,parsed.requestId,parsed.action === 'approve' ? 'approved' : 'rejected');
    if (reply.error) return participationError(reply.error,true);
    const receipt = parseReceipt(reply.data);
    if (!receipt || (parsed.action === 'request'
      ? receipt.party_size !== parsed.partySize || !['pending','approved'].includes(receipt.status)
      : receipt.application_id !== parsed.requestId || receipt.status !== ({withdraw:'withdrawn',approve:'approved',reject:'rejected'} as const)[parsed.action])) return uncertainParticipation();
    return {status:'ok',message:({pending:'申请记录已确认，等待发起人审核。',approved:'申请记录已确认：已同意。',rejected:'申请记录已确认：未通过。',withdrawn:'整组申请已撤回。'})[receipt.status],data:receipt};
  } catch { return uncertainParticipation(); }
}
async function readParticipation<T>(deps: ParticipationDependencies, call: () => Promise<RpcReply<T>>): Promise<ParticipationResult<T>> {
  if (deps.enabled !== true) return participationDisabled();
  const denied = await authorize(deps);
  if (denied) return denied;
  try {
    const result = await call();
    return result.error ? participationError(result.error,false) : {status:'ok',message:'',data:result.data};
  } catch { return unavailable(); }
}
export async function loadParticipationCapacity(tripId: unknown, deps: ParticipationDependencies): Promise<ParticipationResult<CapacitySummary>> {
  if (deps.enabled !== true) return participationDisabled();
  const id = participationUuid(tripId);
  if (!id) return invalid();
  return readParticipation(deps,async () => {
    const result = await deps.store.capacity(id);
    if (result.error) return result;
    const data = parseCapacity(result.data,id);
    return data ? {data,error:null} : {data:null,error:{kind:'invalid-response'}};
  });
}
export async function loadParticipationHistory(scope: HistoryScope, input: unknown, deps: ParticipationDependencies): Promise<ParticipationResult<HistoryPage<RequestReceipt | MyRequest>>> {
  if (deps.enabled !== true) return participationDisabled();
  const context = scopeValue(scope), query = parseHistoryQuery(scope,input);
  if (!context || !query) return invalid();
  return readParticipation(deps,async () => {
    const result = context.kind === 'mine' ? await deps.store.mine(query) : await deps.store.owner(context.tripId,query);
    if (result.error) return result;
    const items = parseHistoryRows<RequestReceipt | MyRequest>(result.data,query,context.kind === 'mine' ? parseMyRequest : parseReceipt);
    if (!items) return {data:null,error:{kind:'invalid-response'}};
    const last = items[items.length-1];
    // A full page permits continuing; it does not prove that another row exists.
    const nextCursor = items.length === query.limit && last ? encodeParticipationCursor(context,{createdAt:last.created_at,id:last.application_id}) : null;
    return {data:{items,nextCursor},error:null};
  });
}
// Per-form/component guard for later UI work, never a global server lock or an
// authorization/idempotency substitute. Database uniqueness covers other tabs.
export function createParticipationGate() {
  const active = new Set<string>();
  return {
    enter(tripId: string) { const id = participationUuid(tripId); if (!id || active.has(id)) return false; active.add(id); return true; },
    leave(tripId: string) { const id = participationUuid(tripId); if (id) active.delete(id); },
  };
}
