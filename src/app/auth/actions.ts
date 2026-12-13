'use server';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { authOrigin, authError, passwordLogin, normalizeEmail, safeNext, validateCredentials, isUcdavisEmail } from '@/lib/auth-policy';
export type FormState = { message: string; ok?: boolean };
const unavailable = { message: '邮箱认证暂不可用，请稍后再试。' };
export async function register(_state: FormState, form: FormData): Promise<FormState> {
  const email = normalizeEmail(form.get('email'));
  const password = String(form.get('password') || '');
  const validation = validateCredentials(email, password, true);
  if (validation) return { message: validation };
  const client = await createClient();
  if (!client) return unavailable;
  let result;
  try { result = await client.auth.signUp({ email, password, options: { emailRedirectTo: `${authOrigin()}/auth/confirm` } }); }
  catch { return { message: authError() }; }
  if (result.error) {
    if (['user_already_exists', 'email_exists'].includes(result.error.code || '')) redirect('/verify-email?sent=1');
    return { message: authError(result.error.code) };
  }
  if (result.data.session) {
    await client.auth.signOut({ scope: 'local' });
    return { message: '邮箱确认设置尚未生效，请联系运营人员。' };
  }
  // Same response for existing addresses; no account enumeration.
  redirect('/verify-email?sent=1');
}
export async function login(_state: FormState, form: FormData): Promise<FormState> {
  const email = normalizeEmail(form.get('email'));
  const password = String(form.get('password') || '');
  const validation = validateCredentials(email, password, false);
  if (validation) return { message: validation };
  const client = await createClient();
  if (!client) return unavailable;
  const message = await passwordLogin(client.auth,email,password);
  if(message)return {message};
  revalidatePath('/', 'layout');
  redirect(safeNext(form.get('next')));
}
export async function resend(_state: FormState, form: FormData): Promise<FormState> {
  const email = normalizeEmail(form.get('email'));
  if (!isUcdavisEmail(email)) return { message: '请输入有效的 UC Davis 邮箱。' };
  const client = await createClient();
  if (!client) return unavailable;
  try {
    const { error } = await client.auth.resend({ type: 'signup', email, options: { emailRedirectTo: `${authOrigin()}/auth/confirm` } });
    if (error) return { message: authError(error.code) };
  } catch { return { message: authError() }; }
  return { ok: true, message: '如果该邮箱需要验证，验证邮件将会发送。请检查邮箱及垃圾邮件文件夹。' };
}
export async function logout() {
  const client = await createClient();
  if (client) {
    let failed = false;
    try { const { error } = await client.auth.signOut({ scope: 'local' }); failed = !!error; }
    catch { failed = true; }
    if (failed) redirect('/login?error=logout');
  }
  revalidatePath('/', 'layout');
  redirect('/login');
}
