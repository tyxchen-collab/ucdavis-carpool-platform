import Link from 'next/link';
import AuthForm from '@/components/AuthForm';
import { safeNext } from '@/lib/auth-policy';
export default async function Login({ searchParams }: { searchParams: Promise<Record<string,string|string[]|undefined>> }) {
  const params = await searchParams;
  return <section className="shell page narrow auth-page"><div className="eyebrow">WELCOME BACK</div><h1 className="page-title">欢迎回来</h1><p className="muted">使用已验证的 UC Davis 邮箱登录。</p>{params.error === 'logout' && <p className="error" role="alert">退出暂未完成，请稍后重试。</p>}<AuthForm mode="login" next={safeNext(params.next)}/><p>还没有账号？<Link className="text-link" href="/register">注册账号 →</Link></p><Link className="text-link" href="/verify-email">重新发送验证邮件</Link></section>;
}
