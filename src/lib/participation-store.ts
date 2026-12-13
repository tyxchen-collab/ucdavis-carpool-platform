import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  participationUuid, parsePartySize, parseReceipt, parseMyRequest, parseCapacity,
  parseHistoryRows, validHistoryQuery, rpcFailure,
  type HistoryQuery, type ParticipationStore, type RpcReply,
} from './participation.ts';

export const PARTICIPATION_TIMEOUT_MS = 15000;
type PageArgs = { p_before_created_at: string | null; p_before_id: string | null; p_limit: number };
type RpcArgs = {
  request_trip_participation: { p_trip_id: string; p_party_size: number };
  decide_trip_request: { p_trip_id: string; p_request_id: string; p_decision: 'approved' | 'rejected' };
  withdraw_trip_request: { p_trip_id: string; p_request_id: string };
  trip_capacity_summary: { p_trip_id: string };
  owner_trip_requests: PageArgs & { p_trip_id: string };
  my_trip_requests: PageArgs;
};
const invalidInput = <T>(): RpcReply<T> => ({data:null,error:{kind:'rpc',code:'22023'}});
const pageArgs = (query: HistoryQuery): PageArgs => ({
  p_before_created_at: query.after?.createdAt ?? null,
  p_before_id: query.after?.id ?? null,
  p_limit: query.limit,
});

// The caller supplies the existing cookie/session client, never an admin client.
// No table operations, arbitrary RPC names, Auth/profile joins, or automatic retries.
export function createParticipationStore(client: SupabaseClient): ParticipationStore {
  async function call<N extends keyof RpcArgs,T>(name: N, args: RpcArgs[N], decode: (data: unknown) => T | null): Promise<RpcReply<T>> {
    try {
      const {data,error} = await client.rpc(name,args)
        .abortSignal(AbortSignal.timeout(PARTICIPATION_TIMEOUT_MS)).retry(false);
      if (error) return {data:null,error:rpcFailure(error)};
      const parsed = decode(data);
      return parsed === null ? {data:null,error:{kind:'invalid-response'}} : {data:parsed,error:null};
    } catch (error) { return {data:null,error:rpcFailure(error)}; }
  }
  return {
    request(tripId,partySize) {
      const id = participationUuid(tripId);
      if (!id || typeof partySize !== 'number' || parsePartySize(partySize) === null) return Promise.resolve(invalidInput());
      return call('request_trip_participation',{p_trip_id:id,p_party_size:partySize},parseReceipt);
    },
    withdraw(tripId,requestId) {
      const id = participationUuid(tripId), request = participationUuid(requestId);
      if (!id || !request) return Promise.resolve(invalidInput());
      return call('withdraw_trip_request',{p_trip_id:id,p_request_id:request},parseReceipt);
    },
    decide(tripId,requestId,decision) {
      const id = participationUuid(tripId), request = participationUuid(requestId);
      if (!id || !request || !['approved','rejected'].includes(decision)) return Promise.resolve(invalidInput());
      return call('decide_trip_request',{p_trip_id:id,p_request_id:request,p_decision:decision},parseReceipt);
    },
    capacity(tripId) {
      const id = participationUuid(tripId);
      if (!id) return Promise.resolve(invalidInput());
      return call('trip_capacity_summary',{p_trip_id:id},value => parseCapacity(value,id));
    },
    mine(query) {
      if (!validHistoryQuery(query)) return Promise.resolve(invalidInput());
      return call('my_trip_requests',pageArgs(query),value => parseHistoryRows(value,query,parseMyRequest));
    },
    owner(tripId,query) {
      const id = participationUuid(tripId);
      if (!id || !validHistoryQuery(query)) return Promise.resolve(invalidInput());
      return call('owner_trip_requests',{p_trip_id:id,...pageArgs(query)},value => parseHistoryRows(value,query,parseReceipt));
    },
  };
}
