import Link from 'next/link';
export default function Unavailable(){return <section className="shell page narrow"><div className="panel empty"><h1 className="page-title">该行程不存在或当前不可查看</h1><p>请返回列表查看其他行程。</p><Link href="/trips" className="button">返回行程列表</Link></div></section>;}
