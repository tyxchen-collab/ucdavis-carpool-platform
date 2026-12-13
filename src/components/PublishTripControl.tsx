'use client';
import { useActionState, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { publishTrip } from '@/app/trips/new/actions';
import { createSubmissionGate } from '@/lib/trip-input';
import type { PublishResult } from '@/lib/trip-publishing';
async function publishOnce(previous: PublishResult, form: FormData): Promise<PublishResult> {
  try { return await publishTrip(previous, form); }
  catch { return { status: 'uncertain', message: '连接中断，发布结果暂时无法确认。请保留当前预览，稍后点击重试；请勿重复新建同一行程。' }; }
}
export default function PublishTripControl({ values, onBusy, previewOnly=false }: { previewOnly?:boolean; values: Record<string,string>; onBusy(busy: boolean): void }) {
  const initial: PublishResult = { status: 'idle', message: '' };
  const [state, action, pending] = useActionState(publishOnce, initial);
  const gate = useRef(createSubmissionGate());
  const router = useRouter();
  useEffect(() => {
    if (state.status === 'published') { onBusy(true); router.replace(`/dashboard?published=${encodeURIComponent(state.id)}`); }
    else if (!pending) { gate.current.leave(); onBusy(false); }
  }, [pending, state, onBusy, router]);
  const saved = state.status === 'published';
  return <form action={action} onSubmit={event => { if (saved || !gate.current.enter()) { event.preventDefault(); return; } onBusy(true); }} className="panel create-form publish-confirmation">
    {Object.entries(values).map(([name,value]) => <input key={name} type="hidden" name={name} value={value}/>)}
    <h2>确认这段同行计划</h2><p className="muted">{previewOnly?'合成数据仅供界面检查。下方确认不会发布行程或保存真实数据。':'发布后，已验证的 UC Davis 用户可查看行程信息。称呼仅用于本次预览，不会保存或修改个人资料。'}</p>
    <label className="checkbox"><input type="checkbox" name="publishAck" required disabled={pending || saved}/>{previewOnly?'我已核对合成计划，并了解此预览不会保存真实数据。':'我确认上述计划，并了解行程信息将被保存。平台不提供运输或支付服务。'}</label>
    <button className="button" type="submit" disabled={pending || saved}>{saved ? '已保存，正在跳转…' : pending ? '正在发布…' : state.status === 'uncertain' || state.status === 'error' ? '重试确认发布' : '确认发布'}</button>
    {state.status !== 'published' && state.message && <div role="alert" className="error"><p>{state.message}</p>{state.errors && <ul>{Object.entries(state.errors).map(([key,message]) => <li key={key}>{message}</li>)}</ul>}</div>}
    {pending && <p role="status" className="muted">{previewOnly?'正在检查合成预览，不会保存数据。':'正在保存，请保留当前页面。'}</p>}
    {state.status === 'published' && <p role="status"><Link className="text-link" href={`/dashboard?published=${encodeURIComponent(state.id)}`}>行程已保存，查看发布记录 →</Link></p>}
  </form>;
}
