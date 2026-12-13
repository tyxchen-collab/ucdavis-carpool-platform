import { localPublicConfig } from '@/lib/auth-policy';
import Link from 'next/link';
import AuthForm from '@/components/AuthForm';
import { logout } from '@/app/auth/actions';
export default async function VerifyEmail({searchParams}:{searchParams:Promise<Record<string,string|string[]|undefined>>}) {
  const params=await searchParams;const config=localPublicConfig(process.env);
  return <section className="shell page narrow auth-page"><div className="eyebrow">ONE MORE STEP</div><h1 className="page-title">请验证你的邮箱</h1><p className="muted">打开验证邮件中的链接，完成后再继续。尚未验证或邮箱不符合要求的账号无法访问受保护功能。</p>{params.reason === 'expired' && <p role="alert" className="error">验证链接无效或已过期，请重新发送。</p>}{params.sent === '1' && <p role="status">如果该邮箱可以注册，验证邮件将会发送。</p>}{config&&!config.production&&<div className="notice">本地开发：邮件保留在 <a href={config.origin==='http://127.0.0.1:3100'?'http://127.0.0.1:55424':'http://127.0.0.1:54324'} className="text-link" rel="noreferrer">本地测试收件箱</a>，不会发送到真实校园邮箱。浏览器请使用 {config.origin}。</div>}<AuthForm mode="resend"/><p><Link href="/login" className="text-link">返回登录 →</Link></p><form action={logout}><button className="text-link">退出当前账号</button></form></section>;
}
