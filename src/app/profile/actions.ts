'use server';
import { revalidatePath } from 'next/cache';
import { requireUser } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { validateProfile } from '@/lib/auth-policy';
import type { FormState } from '@/app/auth/actions';
export async function saveProfile(_state: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser('/profile');
  const nickname = String(form.get('nickname') || '').trim();
  const bio = String(form.get('bio') || '').trim();
  const validation = validateProfile(nickname,bio);
  if (validation) return {message:validation};
  const client = await createClient();
  if (!client) return {message:'本地认证尚未启用。'};
  try {
    const existing = await client.from('profiles').select('id').eq('id',user.id).maybeSingle();
    if (existing.error) return {message:'暂时无法读取个人资料，请稍后重试。'};
    // Do not upsert id: column grants allow nickname/bio updates only.
    const result = existing.data
      ? await client.from('profiles').update({nickname,bio}).eq('id',user.id).select('id').single()
      : await client.from('profiles').insert({id:user.id,nickname,bio}).select('id').single();
    if (result.error) return {message:result.error.code === '23505' ? '资料已在另一个页面创建，请刷新后重试。' : '保存失败，请稍后重试。'};
  } catch { return {message:'本地服务暂时不可用，请稍后重试。'}; }
  revalidatePath('/profile');
  return {ok:true,message:'个人资料已保存，仅你自己可见。'};
}
