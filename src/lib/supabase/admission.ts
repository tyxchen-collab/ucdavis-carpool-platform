import {AuthError,type SupabaseClient} from '@supabase/supabase-js';
import {isEligibleUser} from '../auth-policy.ts';
// Do not cache admission across requests or trust JWT/email/client principal claims.
// Business RPC/RLS checks independently enforce the same gate in the database.
export function enforceAdmission(client:SupabaseClient){
  const getUser=client.auth.getUser.bind(client.auth);
  client.auth.getUser=async(jwt?:string)=>{
    const denied=()=>({data:{user:null},error:new AuthError('当前账号无法访问试点。',403,'pilot_admission_denied')});
    if(jwt!==undefined)return denied();
    const result=await getUser();if(result.error||!isEligibleUser(result.data.user))return result;
    try{const {data,error}=await client.rpc('pilot_admission_status').abortSignal(AbortSignal.timeout(10000)).retry(false);if(error||data!==true)return denied();}
    catch{return denied();}
    return result;
  };
  return client;
}
