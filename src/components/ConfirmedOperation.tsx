'use client';
import {useEffect,useRef,useState} from 'react';
import {useRouter} from 'next/navigation';
import type {OperationResult} from '@/lib/release-safety';
// One explicitly confirmed operation. An unknown result can only be read, never retried.
export default function ConfirmedOperation({principal,scope,label,consequences,run,initiallyComplete=false}:{principal:string;scope:string;label:string;consequences:string;run:(id:string,readOnly:boolean)=>Promise<OperationResult>;initiallyComplete?:boolean}){
 const announcement=useRef<HTMLParagraphElement>(null);
 const router=useRouter(),dialog=useRef<HTMLDialogElement>(null),cancel=useRef<HTMLButtonElement>(null),trigger=useRef<HTMLButtonElement>(null),reserved=useRef(false),alive=useRef(true);
 const [checked,setChecked]=useState(false),[phase,setPhase]=useState<'loading'|'idle'|'busy'|'unknown'|'confirmed'>('loading'),[notice,setNotice]=useState(''),[operation,setOperation]=useState<string|null>(null);
 const key='davis-operation:'+principal+':'+scope;
 useEffect(()=>{alive.current=true;try{const id=localStorage.getItem(key);if(id&&!/^[0-9a-f-]{36}$/.test(id))throw Error();setOperation(id);setPhase(id?'unknown':initiallyComplete?'confirmed':'idle');}catch{setPhase('unknown');setNotice('恢复标记暂不可读，请勿重复操作。');}return()=>{alive.current=false;};},[key,initiallyComplete]);
 function close(outcome=false){dialog.current?.close();setChecked(false);if(outcome)queueMicrotask(()=>{if(alive.current)announcement.current?.focus();});else trigger.current?.focus();}
 async function execute(readOnly:boolean){if(reserved.current||!alive.current||(!readOnly&&(!checked||phase!=='idle'))||(readOnly&&phase!=='unknown'))return;if(!navigator.locks){setNotice('浏览器不支持安全操作锁，操作未发送。');return;}reserved.current=true;if(dialog.current?.open)dialog.current.focus();setPhase('busy');
 try{await navigator.locks.request(key,{ifAvailable:true},async lock=>{if(!alive.current)return;if(!lock)throw Error();let id=operation;
 if(!readOnly){if(localStorage.getItem(key))throw Error();id=crypto.randomUUID();localStorage.setItem(key,id);setOperation(id);}if(!id)throw Error();
 const result=await run(id,readOnly);if(!alive.current)return;
 if(result.status==='confirmed'){if(localStorage.getItem(key)!==id)throw Error();localStorage.removeItem(key);setPhase('confirmed');setNotice('已核实操作完成。');close(true);router.refresh();}
 else{setPhase('unknown');setNotice(result.status==='denied'?'当前账号无法核实。操作不会重试，请保留恢复标记并联系运营人员。':'操作可能已完成。请只读核实，不要重复提交。');close(true);}
 });}catch{if(alive.current){try{setOperation(localStorage.getItem(key));}catch{}setPhase('unknown');setNotice('结果尚未核实，已锁定重复操作。请只读核实。');close(true);}}finally{reserved.current=false;}}
 return <section className="release-operation"><button ref={trigger} type="button" className="button secondary" disabled={phase!=='idle'} onClick={()=>{setChecked(false);dialog.current?.showModal();cancel.current?.focus();}}>{phase==='confirmed'?'已完成':label}</button>
 <p ref={announcement} tabIndex={-1} role="status" aria-live="polite">{notice}</p>{phase==='unknown'&&<button className="button" type="button" disabled={!operation} onClick={()=>void execute(true)}>只读核实操作结果</button>}
 <dialog ref={dialog} tabIndex={-1} aria-busy={phase==='busy'} className="withdraw-dialog" onKeyDown={event=>{
 if(event.key!=='Tab')return;
 const controls=[...event.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled),input:not([type="hidden"]):not(:disabled)')].filter(node=>node.tabIndex>=0);
 const first=controls[0],last=controls.at(-1);
 if(!first){event.preventDefault();event.currentTarget.focus();return;}
 if(event.shiftKey&&document.activeElement===first){event.preventDefault();last?.focus();}
 else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}
 }} aria-labelledby={scope+'-title'} onCancel={e=>{if(phase==='busy')e.preventDefault();else{e.preventDefault();close();}}}><h2 id={scope+'-title'}>{label}</h2><p>{consequences}</p><label className="confirmation-check"><input type="checkbox" checked={checked} disabled={phase==='busy'} onChange={e=>setChecked(e.target.checked)}/>我已了解以上后果，确认继续</label><div className="conversation-toolbar"><button ref={cancel} type="button" className="button secondary" disabled={phase==='busy'} onClick={()=>close()}>暂不操作</button><button className="button" type="button" disabled={!checked||phase==='busy'} onClick={()=>void execute(false)}>{phase==='busy'?'正在处理…':'确认'+label}</button></div></dialog>
 </section>;
}
