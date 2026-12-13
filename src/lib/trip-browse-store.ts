import type { SupabaseClient } from '@supabase/supabase-js';
import { literalContains, type BrowseStore, type BrowseRow } from './trip-browsing.ts';
// No profile, Auth, or participant joins, and no created_at/updated_at projection.
export const BROWSE_COLUMNS = 'id,owner_id,origin,destination,departure_date,departure_time,time_flexibility_minutes,existing_traveler_count,additional_companions_requested,luggage_type,luggage_quantity,notes,status';
export function createBrowseStore(client: SupabaseClient): BrowseStore {
  return {
    async batch(filters,after,earliestDate,limit) {
      let query = client.from('trips').select(BROWSE_COLUMNS).eq('status','active').gte('departure_date',earliestDate);
      if (filters.from) query = query.filter('origin','imatch',literalContains(filters.from));
      if (filters.to) query = query.filter('destination','imatch',literalContains(filters.to));
      if (filters.date) query = query.eq('departure_date',filters.date);
      // Only validated calendar/time/UUID cursor fields enter this PostgREST logic.
      if (after) query = query.or(`departure_date.gt.${after.date},and(departure_date.eq.${after.date},departure_time.gt.${after.time}),and(departure_date.eq.${after.date},departure_time.eq.${after.time},id.gt.${after.id})`);
      const {data,error} = await query.order('departure_date').order('departure_time').order('id').limit(limit).abortSignal(AbortSignal.timeout(15000)).retry(false);
      if (error) throw Error('Browse unavailable');
      return (data || []) as BrowseRow[];
    },
    async detail(id) {
      const {data,error} = await client.from('trips').select(BROWSE_COLUMNS).eq('id',id).eq('status','active').abortSignal(AbortSignal.timeout(15000)).maybeSingle().retry(false);
      if (error) throw Error('Detail unavailable');
      return data as BrowseRow|null;
    },
  };
}
