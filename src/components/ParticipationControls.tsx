"use client";
import { createContext,useContext,useRef,useState,useId,useSyncExternalStore,useTransition,useEffect,type ReactNode } from 'react';
import { useRouter,usePathname,useSearchParams } from 'next/navigation';
import { requestParticipation,withdrawParticipation,approveParticipation,rejectParticipation } from '@/app/participation/actions';
import { reconcileParticipation } from '@/app/participation/recovery';
import { parseMutation,type RequestReceipt,type ParticipationAction } from '@/lib/participation';
import { participationController as controller,participationServerSnapshot,recoverParticipation,type ParticipationEntry } from '@/lib/participation-controller';

import { presentationHref,type RecoveryInput } from '@/lib/participation-reconciliation';
type View={principal:string;tripId?:string;enabled:boolean;ready:boolean};
const ViewContext=createContext<View|null>(null);
function useSnapshot(principal:string){return useSyncExternalStore(controller.subscribe,()=>controller.getSnapshot(principal),participationServerSnapshot);}
function Recovery({principal,entry}:{principal:string;entry:ParticipationEntry}) {
  const router=useRouter(),path=usePathname(),search=useSearchParams(),busy=entry.phase==='pending'||entry.phase==='reconciling';
  const visiblePrincipal=useRef<string|undefined>(principal);visiblePrincipal.current=principal;
  useEffect(()=>{visiblePrincipal.current=principal;return()=>{visiblePrincipal.current=undefined;};},[principal]);
  return <div className="notice"><p aria-atomic="true" role={entry.phase==='conflict'||entry.phase==='uncertain'?'alert':'status'}>{entry.phase==='uncertain'?(entry.operation.action==='request'?'申请可能已提交，请先核实状态。':'操作可能已完成，请先核实申请状态。'):entry.outcome.message}</p><p>只读核实不会重复提交；行程关闭后也可在“我的申请”中查看。</p><button type="button" className="button" disabled={busy} onClick={async()=>{
    if(await recoverParticipation(controller,principal,entry.operation.tripId,reconcileParticipation)){if(visiblePrincipal.current!==principal)return;const current=controller.entry(principal,entry.operation.tripId);if(current?.generation)router.replace(presentationHref(path,search.toString(),{generation:current.generation,operation:current.operation}));}
  }}>{entry.phase==='reconciling'?'正在核实…':entry.phase==='presenting'?'重新读取并应用页面状态':'只读核实原申请'}</button></div>;
}
export function ParticipationGroup({children,principal,tripId,ready,enabled=false,presentation,rows:renderedRows=[],absenceConfirmed=false}:{children:ReactNode;principal:string;tripId?:string;ready:boolean;enabled?:boolean;presentation?:RecoveryInput|null;rows?:readonly (RequestReceipt&{trip_id?:string})[];absenceConfirmed?:boolean}) {
  const rows=useSnapshot(principal);
  useEffect(()=>{
    // Runs only after the token-bearing server view and its matching receipt commit.
    // An unsuccessful/stale/incomplete view cannot clear the presentation guard.
    if(enabled&&presentation)controller.applyPresentation(principal,presentation,{ready,tripId,rows:renderedRows,absenceConfirmed});
  },[principal,tripId,ready,enabled,presentation,renderedRows,absenceConfirmed]);
  if(!enabled)return null;
  const relevant=tripId?rows.filter(row=>row.operation.tripId===tripId):rows;
  return <ViewContext.Provider value={{principal,tripId,enabled,ready}}>
    {/* Outside dialogs, and available on dashboard even when public details vanish. */}
    {relevant.map(entry=><Recovery key={entry.operation.tripId} principal={principal} entry={entry}/>)}
    {children}<RefreshParticipation/>
  </ViewContext.Provider>;
}
export function RefreshParticipation() {
  const context=useContext(ViewContext),rows=useSnapshot(context?.principal||''),router=useRouter();
  const [reading,start]=useTransition();
  const pending=rows.some(row=>row.phase==='pending'||row.phase==='reconciling');
  // Rendering/reloading never acknowledges an operation; only token-bound reads do.
  return <button type="button" className="button secondary" disabled={reading||pending} onClick={()=>start(()=>router.refresh())}>{reading?'正在更新…':'刷新页面'}</button>;
}
export function ParticipationControl({action,tripId,requestId,approved=false,disabled=false,maxParty=6}:{action:ParticipationAction;tripId:string;requestId?:string;approved?:boolean;disabled?:boolean;maxParty?:number}) {
  const context=useContext(ViewContext),rows=useSnapshot(context?.principal||''),dialog=useRef<HTMLDialogElement>(null),opener=useRef<HTMLButtonElement>(null),id=useId();
  const currentPrincipal=useRef(context?.principal);currentPrincipal.current=context?.principal;
  const [confirmed,setConfirmed]=useState(false),[message,setMessage]=useState('');
  const router=useRouter(),path=usePathname(),search=useSearchParams();
  useEffect(()=>{currentPrincipal.current=context?.principal;setMessage('');setConfirmed(false);if(dialog.current?.open)dialog.current.close();return()=>{currentPrincipal.current=undefined;};},[context?.principal]);
  const entry=rows.find(row=>row.operation.tripId===tripId),pending=entry?.phase==='pending';
  const blocked=disabled||!context?.enabled||!context.ready||!!entry;
  const label=action==='request'?'申请加入':action==='withdraw'?'撤回整组申请':action==='approve'?'同意申请':'拒绝申请';
  const form=<form aria-label={label} aria-busy={pending} aria-describedby={message?id+'error':undefined} onSubmit={async event=>{
    event.preventDefault();if(blocked||!context)return;
    const principal=context.principal;
    const data=new FormData(event.currentTarget);
    const operation=parseMutation(action,action==='request'?{tripId,partySize:data.get('partySize')}:{tripId,requestId});
    if(!operation){setMessage('申请信息无效，请检查人数后再试。');return;}
    setMessage('');
    const result=await controller.perform({principal:context.principal,operation,enabled:context.enabled,ready:context.ready,requiresConfirmation:approved,confirmed},()=>{
      const fn={request:requestParticipation,withdraw:withdrawParticipation,approve:approveParticipation,reject:rejectParticipation}[action];
      return fn({status:'idle',message:''},data,context.principal);
    });
    if(currentPrincipal.current!==principal)return;
    if(result){dialog.current?.close();setConfirmed(false);if(!['ok','conflict','uncertain'].includes(result.status))setMessage(result.message);}
    if(result?.status==='ok'&&await recoverParticipation(controller,context.principal,tripId,reconcileParticipation)){if(currentPrincipal.current!==principal)return;const current=controller.entry(context.principal,tripId);if(current?.generation)router.replace(presentationHref(path,search.toString(),{generation:current.generation,operation:current.operation}));}
  }}>
    <input type="hidden" name="tripId" value={tripId}/>{requestId&&<input type="hidden" name="requestId" value={requestId}/>}
    {action==='request'&&<label htmlFor={id}>申请人数（包括自己）<select id={id} name="partySize" defaultValue="1" disabled={blocked}>{[1,2,3,4,5,6].map(n=><option key={n} value={n} disabled={n>maxParty}>{n} 人</option>)}</select></label>}
    {approved&&<label><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)} disabled={pending}/>我确认撤回整组同行人员；本版本不可重新申请。</label>}
    <button className={action==='withdraw'?'button secondary withdrawal-submit':'button'} disabled={blocked||(approved&&!confirmed)}>{pending?'正在提交，请勿重复操作…':label}</button>
  </form>;
  const notice=message&&<p id={id+'error'} role="alert" aria-atomic="true">{message}</p>;
  if(!approved)return <>{notice}{form}</>;
  return <>{notice}<button ref={opener} className="button secondary" disabled={blocked} onClick={()=>{setConfirmed(false);dialog.current?.showModal();dialog.current?.querySelector<HTMLButtonElement>('[data-dialog-cancel]')?.focus();}}>撤回已同意的整组申请</button><dialog className="withdrawal-dialog" ref={dialog} aria-labelledby={id+'title'} aria-describedby={id+'description'} onKeyDown={event=>{
    if(event.key!=='Tab')return;
    const controls=[...event.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled),input:not([type="hidden"]):not(:disabled)')].filter(node=>node.tabIndex>=0);
    const first=controls[0],last=controls.at(-1);
    if(!first){event.preventDefault();return;}
    if(event.shiftKey&&document.activeElement===first){event.preventDefault();last?.focus();}
    else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}
  }} onClose={()=>{setConfirmed(false);opener.current?.focus();}} onCancel={e=>{if(pending)e.preventDefault();}}><h3 id={id+'title'}>确认撤回全部同行人员？</h3><p id={id+'description'}>将撤回你和全部同行人员的申请，并释放整组名额。本版本不支持重新申请。</p>{form}<button data-dialog-cancel className="button secondary" type="button" disabled={pending} onClick={()=>dialog.current?.close()}>返回</button></dialog></>;
}
