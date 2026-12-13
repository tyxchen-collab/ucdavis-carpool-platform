import 'server-only';
import { createClient } from '@/lib/supabase/server';
import { createParticipationStore } from '@/lib/participation-store';
import { isEligibleUser } from '@/lib/auth-policy';
import { participationPrincipal } from '@/lib/participation-principal';
import { participationEnabled } from '@/lib/participation';
export async function participationContext() {
  if(!participationEnabled(process.env)) return null;
  const client=await createClient();
  if(!client) return null;
  const current=await client.auth.getUser();
  const user=current.error?null:current.data.user;
  if(!isEligibleUser(user)||!user)return null;
  return {client,principal:participationPrincipal(user.id),deps:{enabled:true,store:createParticipationStore(client),getUser:async()=>{const {data,error}=await client.auth.getUser();return error||data.user?.id!==user.id?null:data.user;}}};
}
export const tripHeadColumns='id,origin,destination,departure_date,departure_time,status';
