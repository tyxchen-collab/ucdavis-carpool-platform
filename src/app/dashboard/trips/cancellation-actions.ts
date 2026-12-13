'use server';
import {createClient} from '@/lib/supabase/server';
import {isEligibleUser} from '@/lib/auth-policy';
import {participationPrincipal} from '@/lib/participation-principal';
import {participationEnabled,participationUuid} from '@/lib/participation';
import type {OperationResult} from '@/lib/release-safety';
export async function cancelOwnedTrip(principal:string,tripId:string,confirmed:boolean,readOnly:boolean):Promise<OperationResult>{
 if(!participationEnabled(process.env)||!participationUuid(tripId)||typeof readOnly!=='boolean'||(!readOnly&&confirmed!==true))return {status:'denied'};
 try{const c=await createClient();if(!c)return {status:'denied'};const {data,error}=await c.auth.getUser();if(error||!data.user||!isEligibleUser(data.user)||participationPrincipal(data.user.id)!==principal)return {status:'denied'};
 if(!readOnly){const update=await c.from('trips').update({status:'cancelled'}).eq('id',tripId).eq('owner_id',data.user.id).eq('status','active').select('id,status').abortSignal(AbortSignal.timeout(12000)).retry(false);if(update.error)return {status:'unknown'};if(update.data?.length===1&&update.data[0].id===tripId&&update.data[0].status==='cancelled')return {status:'confirmed'};}
 const result=await c.from('trips').select('id,status').eq('id',tripId).eq('owner_id',data.user.id).abortSignal(AbortSignal.timeout(12000)).retry(false).maybeSingle();
 return !result.error&&result.data?.id===tripId&&result.data.status==='cancelled'?{status:'confirmed'}:{status:'unknown'};
 }catch{return {status:'unknown'};}
}
