'use client';
import Link from 'next/link';
export default function ErrorPage({reset}:{reset:()=>void}){return <section className="shell page"><div className="notice error" role="alert">暂时无法加载行程，请稍后重试。</div><button className="button" onClick={reset}>重试</button><p><Link className="text-link" href="/trips">返回行程列表</Link></p></section>;}
