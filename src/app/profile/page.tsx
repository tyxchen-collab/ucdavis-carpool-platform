import { requireUser } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import ProfileForm from '@/components/ProfileForm';
export default async function Profile() {
  const user=await requireUser('/profile');
  const client=await createClient();
  let profile: {nickname:string;bio:string}|null=null;
  let failed=false;
  try {
    const result=await client!.from('profiles').select('nickname,bio').eq('id',user.id).maybeSingle();
    failed=!!result.error;profile=result.data;
  }catch{failed=true;}
  return <section className="shell page narrow auth-page"><div className="eyebrow">YOUR OWN SPACE</div><h1 className="page-title">{profile?'个人资料':'完善个人资料'}</h1><p className="muted">称呼和简介仅你自己可见，不会向其他用户公开。</p>{failed?<p role="alert" className="error">暂时无法读取个人资料，请稍后刷新。</p>:<ProfileForm nickname={profile?.nickname||''} bio={profile?.bio||''}/>}</section>;
}
