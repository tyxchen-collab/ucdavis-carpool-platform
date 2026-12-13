"use client";
export default function ErrorPage({reset}:{reset:()=>void}){return <section className="shell page"><p role="alert">暂时无法读取同行空间，请刷新查看；系统不会重试提交。</p><button className="button" onClick={reset}>重新读取</button></section>;}
