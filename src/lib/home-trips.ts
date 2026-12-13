import type {SupabaseClient} from '@supabase/supabase-js';
import {isEligibleUser} from './auth-policy.ts';
import {createBrowseStore} from './trip-browse-store.ts';
import {listRealTrips,type TripView} from './trip-browsing.ts';
export type HomeTrips={status:'ok';trips:TripView[]}|{status:'disabled'|'unauthenticated'|'unavailable'};
// Same session-bound admission and RLS as browsing; no public fallback/cache.
export async function loadHomeTrips(factory:()=>Promise<SupabaseClient|null>):Promise<HomeTrips>{
 try{const client=await factory();if(!client)return {status:'disabled'};
  const {data,error}=await client.auth.getUser();
  if(error)return {status:([401,403].includes(error.status??0)||error.name==='AuthSessionMissingError')?'unauthenticated':'unavailable'};
  if(!isEligibleUser(data.user))return {status:'unauthenticated'};
  const result=await listRealTrips(createBrowseStore(client),data.user,{filters:{from:'',to:'',date:''},after:null});
  return result.status==='ok'?{status:'ok',trips:result.trips.slice(0,3)}:{status:'unavailable'};
 }catch{return {status:'unavailable'};}
}
