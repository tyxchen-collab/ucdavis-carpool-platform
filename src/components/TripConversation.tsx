'use client';
import { useEffect,useId,useLayoutEffect,useRef,useState,useSyncExternalStore } from 'react';
import { conversationJournal } from '@/lib/conversation-outbox';
import { createConversationController } from '@/lib/conversation-controller';
import { conversationTime,validMessageBody,type ConversationService,type MessageReport } from '@/lib/conversation';

// Principal scopes local recovery only. Server Actions and RPCs independently authorize.
export default function TripConversation(props:{principal:string;roomId:string;service:ConversationService;durable?:boolean}){
  return <ConversationRoom key={props.principal+':'+props.roomId} {...props}/>;
}
function ConversationRoom({roomId,service,principal,durable}:{roomId:string;service:ConversationService;principal:string;durable?:boolean}){
  const fieldId=useId();
  const [controller]=useState(()=>createConversationController(roomId,service,durable?{journal:{load:()=>conversationJournal(window.localStorage,principal,roomId).load(),save:input=>conversationJournal(window.localStorage,principal,roomId).save(input),clear:id=>conversationJournal(window.localStorage,principal,roomId).clear(id),block:(reason,id)=>conversationJournal(window.localStorage,principal,roomId).block!(reason,id)},exclusive:async task=>{if(!navigator.locks)throw Error('LOCK_UNAVAILABLE');await navigator.locks.request('davis-conversation:'+principal+':'+roomId,{ifAvailable:true},async lock=>{if(!lock)throw Error('LOCK_UNAVAILABLE');await task();});}}:{}));
  const state=useSyncExternalStore(controller.subscribe,controller.getSnapshot,controller.getSnapshot);
  const [reportId,setReportId]=useState<string|null>(null),[reason,setReason]=useState<MessageReport['reason']>('harassment');
  const list=useRef<HTMLDivElement>(null),reportSelect=useRef<HTMLSelectElement>(null),reportTrigger=useRef<HTMLButtonElement|null>(null),composer=useRef<HTMLTextAreaElement>(null),recoveryButton=useRef<HTMLButtonElement>(null),restoreComposer=useRef(false);
  const olderAnchor=useRef<{height:number;top:number}|null>(null),initialPosition=useRef(true),nearBottom=useRef(true);
  useEffect(()=>{controller.activate();void controller.restore().then(()=>controller.read());return controller.dispose;},[controller]);
  useEffect(()=>{if(reportId)reportSelect.current?.focus();else if(reportTrigger.current&&!state.access){const trigger=reportTrigger.current;const target=trigger.disabled?trigger.closest<HTMLElement>('article'):trigger;target?.focus();}},[reportId,state.access]);
  useEffect(()=>{if(state.access)setReportId(null);},[state.access]);
  useLayoutEffect(()=>{
    const node=list.current;if(!node)return;
    if(olderAnchor.current){if(state.read==='idle'){node.scrollTop=olderAnchor.current.top+node.scrollHeight-olderAnchor.current.height;olderAnchor.current=null;}return;}
    if(state.messages.length&&(initialPosition.current||nearBottom.current)){node.scrollTop=node.scrollHeight;initialPosition.current=false;}
  },[state.messages,state.read]);
  useEffect(()=>{
    if(!restoreComposer.current||state.access)return;
    if(state.send==='uncertain'&&document.activeElement===document.body)recoveryButton.current?.focus();
    if(state.send==='idle'){if(document.activeElement===document.body)composer.current?.focus();restoreComposer.current=false;}
  },[state.send,state.notice,state.access]);
  const closeReport=()=>{setReportId(null);};
  useEffect(()=>{if(!durable)return;const expired=()=>{void Promise.resolve().then(()=>conversationJournal(window.localStorage,principal,roomId).load()).then(v=>{if(!v)controller.expireRecovery();}).catch(()=>controller.expireRecovery());};window.addEventListener('davis-conversation-outbox-expired',expired);return()=>window.removeEventListener('davis-conversation-outbox-expired',expired);},[controller,durable,principal,roomId]);
  const busy=state.send!=='idle',label=state.access?.reason==='withdrawn'?'整组申请已撤回，无法继续访问会话。':state.access?.reason==='cancelled'?'行程已取消，会话已关闭。':state.access?.reason==='expired'?'已超过出发后 24 小时，会话已关闭。':'会话暂不可用，或你已不具备访问资格。';
  return <section className="conversation panel" aria-label="行程群聊">
    <header className="conversation-header"><span className="eyebrow">TRIP CONVERSATION</span><h1>{state.summary?.tripTitle||'行程会话'}</h1>{state.summary&&<><p><time dateTime={state.summary.departureAt}>{conversationTime(state.summary.departureAt)}</time> 出发 · 加州时间</p><p className="muted">你是{state.summary.role==='organizer'?'发起人':state.summary.speakerLabel} · 出发后 24 小时关闭</p></>}</header>
    {state.access?<div role="alert" className="notice"><h2>会话访问已关闭</h2><p>{label}</p><p>消息和草稿已从当前界面清除，请返回申请记录查看最新资格。</p><p role="status">{state.notice}</p></div>:<>
      <div className="conversation-toolbar"><button type="button" className="button secondary" disabled={state.read!=='idle'} onClick={()=>void controller.read('initial')}>重新核实可见消息</button><button className="button secondary" type="button" disabled={state.read!=='idle'} onClick={()=>void controller.read(state.summary?'newer':'initial')}>{state.read==='refresh'?'正在刷新…':state.newerCursor?'继续读取新消息':'刷新消息'}</button>{state.olderCursor&&<button className="button secondary" type="button" disabled={state.read!=='idle'} onClick={()=>{if(list.current)olderAnchor.current={height:list.current.scrollHeight,top:list.current.scrollTop};void controller.read('older');}}>查看更早消息</button>}</div>
      <div ref={list} className="conversation-messages" aria-label="消息记录" aria-busy={state.read!=='idle'} tabIndex={0} onScroll={e=>{const n=e.currentTarget;nearBottom.current=n.scrollHeight-n.scrollTop-n.clientHeight<40;}}>
        {!state.summary&&state.read==='loading'?<p role="status">正在读取会话…</p>:!state.messages.length&&state.summary?<p className="conversation-empty">{state.send==='uncertain'||state.send==='verifying'?'发送结果待核实，请使用下方只读核实。':'还没有消息。可以先确认集合地点和行李安排。'}</p>:null}
        {state.messages.map(message=><article tabIndex={-1} className={`conversation-message ${message.mine?'outgoing':'incoming'}`} key={message.id} aria-label={`${message.mine?'我':message.speakerLabel}的消息`}><div className="message-meta"><strong>{message.role==='organizer'?(message.mine?'我 · 发起人':'发起人'):message.mine?'我':message.speakerLabel}</strong><time dateTime={message.createdAt}>{conversationTime(message.createdAt)}</time></div><p className="message-body">{message.body}</p>{!message.mine&&<button type="button" className="text-link" disabled={state.reporting||state.reported.includes(message.id)} onClick={e=>{reportTrigger.current=e.currentTarget;setReason('harassment');setReportId(message.id);}}>举报这条消息</button>}</article>)}
      </div>
      {reportId&&<form className="conversation-report notice" aria-label="举报消息" onSubmit={async e=>{e.preventDefault();await controller.report(reportId,reason);closeReport();}}><h2>举报这条消息</h2><p>仅用于举报骚扰、垃圾信息或隐私泄露。不要在说明中分享私人联系方式。</p><label>举报原因<select ref={reportSelect} value={reason} disabled={state.reporting} onChange={e=>setReason(e.target.value as MessageReport['reason'])}><option value="harassment">骚扰或不当内容</option><option value="spam">垃圾信息</option><option value="privacy">泄露隐私</option><option value="other">其他问题</option></select></label><div className="conversation-toolbar"><button className="button" disabled={state.reporting}>提交举报</button><button className="button secondary" type="button" disabled={state.reporting} onClick={closeReport}>取消举报</button></div></form>}
      <p role="status" aria-live="polite" aria-atomic="true" className="conversation-notice">{state.notice}</p>
      {(state.send==='uncertain'||state.send==='verifying')&&<div className="notice"><p>{state.submission?'请先核实本次发送结果；系统不会自动重发。':'恢复标记不可用不代表发送失败。请查看消息历史或联系管理员，勿重发。'}</p>{state.submission?<button ref={recoveryButton} type="button" className="button" disabled={state.send==='verifying'} onClick={()=>void controller.verify()}>只读核实发送结果</button>:<button type="button" className="button" onClick={()=>void controller.read('initial')}>只读刷新消息历史</button>}</div>}
      <form className="conversation-composer" aria-label="发送消息" aria-busy={state.send==='sending'} onSubmit={async e=>{e.preventDefault();restoreComposer.current=true;await controller.send();}}><label htmlFor={fieldId}>给同行成员留言<textarea ref={composer} id={fieldId} rows={3} value={state.draft} disabled={busy||!state.summary} aria-describedby={fieldId+'-limit'} onChange={e=>controller.setDraft(e.target.value)}/></label><div className="conversation-toolbar"><span id={fieldId+'-limit'} className="muted">{Array.from(state.draft).length}/1,000 字符 · 纯文字</span><button className="button" disabled={busy||!state.summary||!validMessageBody(state.draft)}>{state.send==='sending'?'正在发送…':'发送消息'}</button></div></form>
      <p className="muted conversation-privacy">仅发起人和当前已同意的申请人可访问；同行人员不会自动加入。新成员可查看已有消息。请勿发送证件、支付信息或私人联系方式。</p>
    </>}
  </section>;
}
