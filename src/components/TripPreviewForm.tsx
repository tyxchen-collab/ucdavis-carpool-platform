'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import type { Trip } from '@/lib/trips';
import { luggageTypes, readTripFormData, tripFormValues, validateTripInput, type TripInput, type LuggageType } from '@/lib/trip-input';
import PublishTripControl from '@/components/PublishTripControl';
type TripPreview = Trip & { luggageType: LuggageType; luggageQuantity: number; intentId: string; input: TripInput };
function todayPacific() { return new Intl.DateTimeFormat('en-CA',{timeZone:'America/Los_Angeles',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date()); }
export default function TripPreviewForm({previewOnly=false}:{previewOnly?:boolean}) {
  const previewSection=useRef<HTMLElement>(null), editForm=useRef<HTMLFormElement>(null), returning=useRef(false);
  const [errors,setErrors] = useState<Record<string,string>>({});
  const [preview,setPreview] = useState<TripPreview|null>(null);
  const [publishing,setPublishing] = useState(false);
  const publishingRef = useRef(false);
  const previewRef = useRef<TripPreview|null>(null);
  const onBusy = useCallback((busy: boolean) => { publishingRef.current = busy; setPublishing(busy); }, []);
  function invalidate() { previewRef.current = null; setPreview(null); }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (publishingRef.current) return;
    const parsed = validateTripInput(readTripFormData(new FormData(event.currentTarget)));
    if (!parsed.ok) {
      setErrors(parsed.errors); invalidate();
      setTimeout(() => document.getElementById(Object.keys(parsed.errors)[0])?.focus(),0);
      return;
    }
    setErrors({});
    // A second preview of the unchanged draft retains its UUID; editing/closing
    // clears the snapshot, so the next intent gets a new UUID. Never generate in render.
    const input = parsed.value;
    const intentId = previewRef.current?.intentId || crypto.randomUUID();
    const snapshot: TripPreview = { id:'preview', from:input.origin, to:input.destination, date:input.departure_date, time:input.departure_time,
      seats:input.additional_companions_requested, name:parsed.previewName, note:input.notes, category:'行程预览', status:'active',
      availableSeats:input.additional_companions_requested, flexibility:input.time_flexibility_minutes, traveling:input.existing_traveler_count,
      luggageType:input.luggage_type, luggageQuantity:input.luggage_quantity, input, intentId };
    previewRef.current = snapshot;
    setPreview(snapshot);
  }
  useEffect(()=>{
    const target=preview?previewSection.current:returning.current?editForm.current:null;
    if(!target)return;
    (preview?target:target.querySelector<HTMLElement>('input'))?.focus({preventScroll:true});
    target.scrollIntoView({block:'start',behavior:'auto'});
    returning.current=false;
  },[preview]);
  const error = (key: string) => errors[key] ? <span id={`${key}-error`} className="error">{errors[key]}</span> : null;
  const attrs = (key: string) => ({'aria-invalid':!!errors[key],'aria-describedby':errors[key]?`${key}-error`:undefined});
  return <section className="shell page narrow">
    <div className="eyebrow">MAKE ROOM FOR COMPANY</div><h1 className="page-title">发起一段同行</h1><p className="muted">写下你的计划，让同路的人找到你。</p>
    <div className="notice">{previewOnly?'合成预览不会保存或发布任何行程，仅用于检查界面。':<>生成预览不会保存行程。核对后点击“确认发布”，行程才会保存。下方推荐仍为模拟数据；已发布行程可前往真实行程列表查看。加入和私聊尚未开放。</>}</div>
    <form ref={editForm} hidden={!!preview} className="panel create-form" onSubmit={submit} onChange={invalidate} noValidate>
      <fieldset disabled={publishing} className="trip-fields"><h2>你想去哪里？</h2><div className="form-grid">
        {[['from','出发地','例如：Davis · UC Davis 校园'],['to','目的地','例如：旧金山国际机场 SFO'],['date','出发日期（加州时间）',''],['time','出发时间（加州时间）','']].map(([key,label,placeholder]) => <label key={key} htmlFor={key}>{label}<input id={key} name={key} type={key==='date'?'date':key==='time'?'time':'text'} min={key==='date'?todayPacific():undefined} max={key==='date'?'9999-12-31':undefined} placeholder={placeholder} maxLength={120} required {...attrs(key)}/>{error(key)}</label>)}
        <label htmlFor="flexibility">出发时间弹性<select id="flexibility" name="flexibility" defaultValue="30" required {...attrs('flexibility')}>{[15,30,60].map(n=><option key={n} value={n}>±{n} 分钟</option>)}</select>{error('flexibility')}</label>
        <label htmlFor="traveling">已有出行人数（含自己）<input id="traveling" name="traveling" type="number" min={1} max={6} step={1} defaultValue={1} required {...attrs('traveling')}/>{error('traveling')}</label>
        <label htmlFor="luggageType">行李类型<select id="luggageType" name="luggageType" defaultValue="none" required {...attrs('luggageType')}>{Object.entries(luggageTypes).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select>{error('luggageType')}</label>
        <label htmlFor="luggageQuantity">行李总数量（件）<input id="luggageQuantity" name="luggageQuantity" type="number" min={0} max={12} step={1} defaultValue={0} required {...attrs('luggageQuantity')}/><span className="muted">已有出行人员的行李合计；无行李请填 0。</span>{error('luggageQuantity')}</label>
        <label htmlFor="seats">另外寻找几位同行？<select id="seats" name="seats" defaultValue="2" {...attrs('seats')}>{[1,2,3,4,5,6].map(n=><option key={n} value={n}>{n} 位</option>)}</select>{error('seats')}</label>
        <label htmlFor="name">你的称呼（仅预览）<input id="name" name="name" placeholder="同学怎么称呼你？" maxLength={30} required {...attrs('name')}/><span className="muted">不会保存到行程或修改个人资料。</span>{error('name')}</label>
      </div>
      <label htmlFor="note">行程说明 <span className="muted">（选填）</span><textarea id="note" name="note" rows={4} maxLength={500} placeholder="聊聊行李尺寸、混合行李明细，或其他出行安排。请勿填写私人联系方式。" {...attrs('note')}/>{error('note')}</label>
      <label className="checkbox" htmlFor="ack"><input id="ack" name="ack" type="checkbox" {...attrs('ack')}/>{previewOnly?'我了解这是合成预览，不会保存真实数据；平台不提供运输或支付服务。':'我了解预览不会保存，确认发布后才会保存；平台不提供运输或支付服务。'}</label>{error('ack')}
      <button type="submit" className="button">生成行程预览 ↗</button></fieldset>
    </form>
    {Object.keys(errors).length>0 && <p role="alert" className="error">请检查表单中标出的 {Object.keys(errors).length} 项内容。</p>}
    {preview && <><section ref={previewSection} tabIndex={-1} aria-label="行程预览" className="panel preview"><span className="tag">预览已生成 · 尚未发布</span><h2>{preview.from} → {preview.to}</h2><p>{preview.date} · {preview.time} · 时间弹性 ±{preview.flexibility} 分钟</p><p>已有 {preview.traveling} 位出行（含发起人） · 另外寻找 {preview.seats} 位同行</p><p>行李：{luggageTypes[preview.luggageType]} · 共 {preview.luggageQuantity} 件</p><p>{preview.note||'未填写行程说明'}</p><p className="muted">预览称呼：{preview.name}。称呼仅存在于当前页面。</p><button type="button" className="text-link" disabled={publishing} onClick={()=>{returning.current=true;invalidate();}}>返回编辑</button></section>
      <PublishTripControl previewOnly={previewOnly} key={preview.intentId} values={tripFormValues(preview.input,preview.name,preview.intentId)} onBusy={onBusy}/>
      <section className="preview"><h2>继续寻找同行</h2><p className="muted">预览不代表发布成功。发布后可在行程列表中查看真实同行计划。</p></section></>}
  </section>;
}
