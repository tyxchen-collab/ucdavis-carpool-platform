import Link from 'next/link';
import AuthForm from '@/components/AuthForm';
export default function Register() {
  return <section className="shell page narrow auth-page"><div className="eyebrow">FIND YOUR PEOPLE</div><h1 className="page-title">从校园邮箱开始</h1><p className="muted">仅支持 @ucdavis.edu 邮箱。验证后即可使用个人资料与受保护页面。</p><AuthForm mode="register"/><p>已有账号？<Link className="text-link" href="/login">前往登录 →</Link></p><p className="muted">这是学生自发项目，与 UC Davis 官方账号系统无关。</p></section>;
}
