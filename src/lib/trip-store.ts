import type { SupabaseClient } from '@supabase/supabase-js';
import { TRIP_COLUMNS, type PublishedTrip, type TripStore } from './trip-publishing.ts';
export function createTripStore(client: SupabaseClient): TripStore {
  return {
    findOwned: async (id, ownerId) => {
      const { data, error } = await client.from('trips').select(TRIP_COLUMNS).eq('id',id).eq('owner_id',ownerId).abortSignal(AbortSignal.timeout(15000)).maybeSingle().retry(false);
      return { data: data as PublishedTrip | null, error };
    },
    insert: async input => {
      const { data, error } = await client.from('trips').insert(input).select(TRIP_COLUMNS).abortSignal(AbortSignal.timeout(15000)).single().retry(false);
      return { data: data as PublishedTrip | null, error };
    },
  };
}
