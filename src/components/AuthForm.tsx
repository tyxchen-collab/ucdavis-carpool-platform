'use client';
import { useActionState } from 'react';
import { login, register, resend } from '@/app/auth/actions';
export default function AuthForm({ mode, next = '/dashboard' }: { mode: 'login' | 'register' | 'resend'; next?: string }) {
  const action = mode === 'login' ? login : mode === 'register' ? register : resend;
  const [state, submit, pending] = useActionState(action, { message: '' });
  return <form action={submit} className="panel create-form auth-form">
    <input type="hidden" name="next" value={next}/>
    <label htmlFor="email">UC Davis 邮箱<input id="email" name="email" type="email" autoComplete="email" placeholder="你的邮箱@ucdavis.edu" maxLength={254} required/></label>
    {mode !== 'resend' && <label htmlFor="password">密码<input id="password" name="password" type="password" autoComplete={mode === 'register' ? 'new-password' : 'current-password'} minLength={mode === 'register' ? 12 : 1} maxLength={256} required/>{mode === 'register' && <span className="muted">至少 12 个字符；请勿与校园账号使用相同密码。</span>}</label>}
    <button className="button" type="submit" disabled={pending}>{pending ? '请稍候…' : mode === 'login' ? '登录' : mode === 'register' ? '注册并发送验证邮件' : '重新发送验证邮件'}</button>
    {state.message && <p role={state.ok ? 'status' : 'alert'} className={state.ok ? 'muted' : 'error'}>{state.message}</p>}
  </form>;
}
