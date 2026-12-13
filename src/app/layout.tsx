import type { Metadata } from 'next';
import Link from 'next/link';
import './globals.css';
import ConversationOutboxMaintenance from '@/components/ConversationOutboxMaintenance';
import { currentUser } from '@/lib/auth';
import { isEligibleUser } from '@/lib/auth-policy';
import { logout } from '@/app/auth/actions';
export const metadata: Metadata = { title: 'Davis Carpool · 同路，一起出发', description: '为 UC Davis 中国留学生打造的拼车信息协调平台。受邀同学的行程与同行协调。' };
export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const user = await currentUser();
  const signedIn = isEligibleUser(user);
  return <html lang="zh-CN"><body><ConversationOutboxMaintenance/><header><nav className="shell nav" aria-label="主导航"><Link href="/" className="brand"><span className="brand-icon">↗</span>Davis Carpool<span className="beta">BETA</span></Link><div className="navlinks"><Link href="/trips">真实行程</Link><Link href="/dashboard">我的行程</Link><Link href="/trips/new" className="button small">发起同行 <span>＋</span></Link>{signedIn ? <><Link href="/profile">个人资料</Link><form action={logout}><button className="text-link">退出</button></form></> : <Link href="/login">登录 / 注册</Link>}</div></nav></header><main>{children}</main><footer className="shell"><nav aria-label="使用政策"><Link href="/privacy">隐私说明</Link> · <Link href="/terms">使用约定</Link></nav><div><strong>Davis Carpool</strong><p>让每一次出发，都有同路的人。</p></div><p>学生自发协调 · 不提供运输服务或处理支付<br/>邀请制学生试点 · 非 UC Davis 官方平台</p></footer></body></html>;
}
