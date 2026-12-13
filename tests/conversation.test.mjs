import test,{beforeEach,afterEach} from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {readFileSync,existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {transformSync} from 'next/dist/build/swc/index.js';
import {JSDOM} from 'jsdom';
import React,{act,StrictMode} from 'react';
globalThis.fetch=()=>{throw Error('No network in conversation tests');};
globalThis.IS_REACT_ACT_ENVIRONMENT=true;
const dom=new JSDOM('<!doctype html><body></body>',{url:'http://offline.invalid'});
for(const key of ['window','document','HTMLElement','HTMLTextAreaElement','FormData','Event','MouseEvent'])Object.defineProperty(globalThis,key,{value:dom.window[key],configurable:true});
const {createRoot}=await import('react-dom/client');
dom.window.HTMLElement.prototype.attachEvent=function(){};dom.window.HTMLElement.prototype.detachEvent=function(){};
const hook=registerHooks({resolve(spec,context,next){
 let url;if(spec.startsWith('@/'))url=new URL('../src/'+spec.slice(2),import.meta.url);else if(spec.startsWith('.')&&context.parentURL?.startsWith('file:'))url=new URL(spec,context.parentURL);
 if(url)for(const ext of ['.ts','.tsx'])if(existsSync(fileURLToPath(url)+ext))return {url:url.href+ext,shortCircuit:true};
 return next(spec,context);
},load(url,context,next){if(url.endsWith('.tsx'))return {format:'module',source:transformSync(readFileSync(new URL(url),'utf8'),{filename:fileURLToPath(url),jsc:{parser:{syntax:'typescript',tsx:true},transform:{react:{runtime:'automatic'}},target:'es2022'},module:{type:'es6'}}).code,shortCircuit:true};return next(url,context);}});
const {default:TripConversation}=await import('../src/components/TripConversation.tsx');
const {createConversationController}=await import('../src/lib/conversation-controller.ts');
const {conversationJournal,outboxRetentionMs}=await import('../src/lib/conversation-outbox.ts');
const {parsePage,parseMessage,validMessageBody,parseSubmissionReceipt,conversationTrimCodePoints}=await import('../src/lib/conversation.ts');
const {createSyntheticConversation,roomId,summary,message}=await import('./fixtures/conversation.ts');
hook.deregister();
const deferred=()=>{let resolve;return {promise:new Promise(r=>resolve=r),resolve};};
let container,root;
beforeEach(()=>{container=document.createElement('div');document.body.append(container);root=createRoot(container);});
afterEach(async()=>{await act(async()=>root.unmount());container.remove();});
const h=React.createElement;
const button=label=>[...container.querySelectorAll('button')].find(b=>b.textContent===label);
async function click(node){assert.ok(node,'button exists');await act(async()=>node.click());}
async function mount(service,principal='account-A',room=roomId){await act(async()=>root.render(h(TripConversation,{service,principal,roomId:room})));}
async function draft(value){const node=container.querySelector('textarea');await act(async()=>{Object.getOwnPropertyDescriptor(dom.window.HTMLTextAreaElement.prototype,'value').set.call(node,value);node.dispatchEvent(new dom.window.Event('input',{bubbles:true}));node.dispatchEvent(new dom.window.Event('change',{bubbles:true}));});}
async function enter(value){await draft(value);assert.equal(container.querySelector('textarea').value,value);}

test('contract accepts approved summary and ordered 30-message page',async()=>{const f=createSyntheticConversation();const r=await f.service.history({roomId,direction:'initial',cursor:null,limit:30});assert.equal(parsePage(r.data,roomId).items.length,30);});
test('body limits count Unicode characters; empty, controls and oversized text rejected',()=>{assert.ok(validMessageBody('🙂'.repeat(1000)));for(const v of ['', '  ', 'a'.repeat(1001),'x\0y',null,7])assert.equal(validMessageBody(v),false);});
test('message shape excludes private identifiers and wrong rooms',()=>{assert.equal(parseMessage({...message(1),senderId:'private'},roomId),null);assert.equal(parseMessage(message(1),'other'),null);});
test('page rejects malformed, unordered, duplicate and unanchored cursor data',async()=>{const r=(await createSyntheticConversation().service.history({roomId,direction:'initial',cursor:null,limit:30})).data;for(const bad of [{...r,items:[r.items[1],r.items[0]]},{...r,items:[r.items[0],r.items[0]]},{...r,olderCursor:{createdAt:r.items[0].createdAt,id:message(999).id}},{...r,summary:{...summary,accessExpiresAt:summary.departureAt}},{...r,newerCursor:undefined},{...r,privateEmail:'secret'}])assert.equal(parsePage(bad,roomId),null);});
test('receipt is bound to exact submission, room, body and outgoing ownership',()=>{const input={roomId,submissionId:message(90).id,body:'hello'},receipt={roomId,submissionId:input.submissionId,message:{...message(2),body:'hello'}};assert.ok(parseSubmissionReceipt(receipt,input));for(const bad of [{...receipt,submissionId:message(91).id},{...receipt,message:{...receipt.message,mine:false}},{...receipt,message:{...receipt.message,body:'changed'}}])assert.equal(parseSubmissionReceipt(bad,input),null);});

test('controller duplicate clicks dispatch once with a unique submission ID',async()=>{const f=createSyntheticConversation(),wait=deferred();const original=f.service.send;let calls=0;f.service.send=input=>{calls++;return wait.promise.then(()=>original(input));};const c=createConversationController(roomId,f.service);await c.read();c.setDraft('集合地点在哪里？');const sending=c.send();await c.send();await new Promise(r=>setImmediate(r));assert.equal(calls,1);wait.resolve();await sending;assert.equal(c.getSnapshot().send,'idle');assert.equal(c.getSnapshot().draft,'');assert.equal(new Set(c.getSnapshot().messages.map(m=>m.id)).size,c.getSnapshot().messages.length);});
test('uncertain send remains locked; found verification adds one authoritative message without resend',async()=>{const f=createSyntheticConversation('active','uncertain'),c=createConversationController(roomId,f.service);await c.read();c.setDraft('我会准时到');await c.send();const id=c.getSnapshot().submission.submissionId;await c.send();assert.equal(c.getSnapshot().send,'uncertain');await c.read('newer');assert.equal(c.getSnapshot().send,'uncertain');await c.verify();assert.equal(c.getSnapshot().send,'idle');assert.equal(f.calls.filter(x=>x.kind==='send').length,1);assert.equal(f.calls.find(x=>x.kind==='verify').input.submissionId,id);assert.equal(c.getSnapshot().messages.filter(m=>m.body==='我会准时到').length,1);});
test('failed or mismatched verification cannot unlock; definitive absence preserves draft',async()=>{const f=createSyntheticConversation('empty','uncertain'),c=createConversationController(roomId,f.service);await c.read();c.setDraft('保留此草稿');await c.send();f.service.verify=async()=>({status:'absent',roomId,submissionId:message(999).id});await c.verify();assert.equal(c.getSnapshot().send,'uncertain');f.service.verify=async()=>{throw Error('sensitive transport error');};await c.verify();assert.equal(c.getSnapshot().send,'uncertain');const id=c.getSnapshot().submission.submissionId;f.service.verify=async()=>({status:'absent',roomId,submissionId:id});await c.verify();assert.equal(c.getSnapshot().draft,'保留此草稿');assert.equal(c.getSnapshot().send,'idle');});
test('timeout is uncertain and a late send receipt never unlocks or resends',async()=>{const f=createSyntheticConversation(),wait=deferred();f.service.send=()=>wait.promise;const c=createConversationController(roomId,f.service,{timeoutMs:5});await c.read();c.setDraft('timeout');await c.send();assert.equal(c.getSnapshot().send,'uncertain');wait.resolve({status:'rejected',reason:'invalid'});await Promise.resolve();assert.equal(c.getSnapshot().send,'uncertain');});
test('out-of-order reads cannot replace latest authorized state',async()=>{const f=createSyntheticConversation(),older=deferred(),newer=deferred();let n=0;f.service.history=()=>++n===1?older.promise:newer.promise;const c=createConversationController(roomId,f.service);const a=c.read(),b=c.read();const data={summary,items:[message(2)],olderCursor:null,newerCursor:null};newer.resolve({status:'ok',data});await b;older.resolve({status:'ok',data:{...data,items:[message(1)]}});await a;assert.equal(c.getSnapshot().messages[0].id,message(2).id);});
test('older/newer pagination is bounded, stable, deduplicated and preserves draft',async()=>{const f=createSyntheticConversation(),c=createConversationController(roomId,f.service);await c.read();c.setDraft('draft');await c.read('older');assert.equal(c.getSnapshot().messages.length,35);f.append(message(40));await c.read('newer');await c.read('newer');assert.equal(c.getSnapshot().messages.length,36);assert.equal(c.getSnapshot().draft,'draft');assert.equal(c.getSnapshot().messages.at(-1).id,message(40).id);assert.ok(f.calls.every(x=>x.kind!=='history'||x.input.limit===30));});
test('newer pagination exposes a continuation until all new messages are read',async()=>{const f=createSyntheticConversation('empty'),c=createConversationController(roomId,f.service);await c.read();for(let n=1;n<=65;n++)f.append(message(n));await c.read('newer');assert.equal(c.getSnapshot().messages.length,30);assert.ok(c.getSnapshot().newerCursor);await c.read('newer');assert.equal(c.getSnapshot().messages.length,60);await c.read('newer');assert.equal(c.getSnapshot().messages.length,65);assert.equal(c.getSnapshot().newerCursor,null);});
test('invalid read results and service errors never expose raw exceptions or unlock sends',async()=>{const f=createSyntheticConversation(),c=createConversationController(roomId,f.service);f.service.history=async()=>{throw Error('secret');};await c.read();assert.match(c.getSnapshot().notice,/读取失败/);assert.equal(c.getSnapshot().summary,null);f.service.history=async()=>({status:'ok',data:{}});await c.read();assert.equal(c.getSnapshot().messages.length,0);assert.doesNotMatch(JSON.stringify(c.getSnapshot()),/secret/);});
for(const reason of ['withdrawn','cancelled','expired','ineligible'])test(`authorization loss ${reason} clears data/draft and ignores in-flight send`,async()=>{const f=createSyntheticConversation(),wait=deferred(),c=createConversationController(roomId,f.service);await c.read();c.setDraft('private draft');f.service.send=()=>wait.promise;const sending=c.send();f.revoke(reason);await c.read('newer');assert.equal(c.getSnapshot().messages.length,0);assert.equal(c.getSnapshot().draft,'');wait.resolve({status:'uncertain'});await sending;assert.equal(c.getSnapshot().send,'idle');assert.equal(c.getSnapshot().access.reason,reason);});
test('dispose discards old in-flight response and local sensitive state',async()=>{const f=createSyntheticConversation(),wait=deferred();f.service.history=()=>wait.promise;const c=createConversationController(roomId,f.service);const pending=c.read();c.dispose();wait.resolve({status:'ok',data:{summary,items:[message(1)],olderCursor:null,newerCursor:null}});await pending;assert.equal(c.getSnapshot().messages.length,0);});

test('mounted active conversation has labels, plain text, timestamps and no private sender identities',async()=>{const f=createSyntheticConversation();f.append({...message(90),body:'<img src=x onerror=alert(1)>',mine:false});await mount(f.service);assert.match(container.textContent,/发起人/);assert.match(container.textContent,/<img src=x/);assert.equal(container.querySelector('img'),null);assert.equal(container.querySelectorAll('time[datetime]').length,31);assert.doesNotMatch(container.textContent,/@ucdavis|44444444/);});
test('mounted empty room, draft refresh and composer focus remain stable',async()=>{const f=createSyntheticConversation('empty');await mount(f.service);assert.match(container.textContent,/还没有消息/);await enter('集合见');const textarea=container.querySelector('textarea');textarea.focus();await act(async()=>{await f.service.history({roomId,direction:'initial',cursor:null,limit:30});});assert.ok(document.activeElement===textarea);await click(button('刷新消息'));assert.equal(textarea.value,'集合见');await click(button('发送消息'));assert.match(container.textContent,/集合见/);assert.equal(textarea.value,'');});
test('mounted sending disables duplicate sends and preserves uncertainty recovery',async()=>{const f=createSyntheticConversation('empty','uncertain'),wait=deferred(),send=f.service.send;f.service.send=async input=>{await wait.promise;return send(input);};await mount(f.service);await enter('请确认集合地点');await click(button('发送消息'));assert.ok(button('正在发送…').disabled);await click(button('正在发送…'));await act(async()=>wait.resolve());assert.ok(button('发送消息').disabled);assert.ok(container.querySelector('textarea').disabled);await click(button('只读核实发送结果'));assert.match(container.textContent,/消息已发送/);assert.equal(f.calls.filter(x=>x.kind==='send').length,1);});
test('mounted reporting requires a reason and restores focus without exposing message IDs',async()=>{const f=createSyntheticConversation();await mount(f.service);const trigger=button('举报这条消息');await click(trigger);assert.equal(container.querySelector('select'),document.activeElement);await act(async()=>{const select=container.querySelector('select');select.value='privacy';select.dispatchEvent(new Event('change',{bubbles:true}));});await click(button('提交举报'));assert.equal(f.calls.find(x=>x.kind==='report').input.reason,'privacy');assert.match(container.textContent,/举报已提交/);assert.ok(document.activeElement===trigger.closest('article'));assert.doesNotMatch(container.textContent,/55555555/);});
test('mounted report cancellation restores focus and dispatches nothing',async()=>{const f=createSyntheticConversation();await mount(f.service);const trigger=button('举报这条消息');await click(trigger);await click(button('取消举报'));assert.ok(document.activeElement===trigger);assert.equal(f.calls.filter(x=>x.kind==='report').length,0);});
test('mounted access revocation clears messages, draft and composer',async()=>{const f=createSyntheticConversation();await mount(f.service);await enter('private draft');f.revoke();await click(button('刷新消息'));assert.match(container.textContent,/整组申请已撤回/);assert.equal(container.querySelector('textarea'),null);assert.equal(container.querySelectorAll('.conversation-message').length,0);});
test('mounted principal switch clears draft/messages before delayed new read and rejects old responses',async()=>{const a=createSyntheticConversation(),b=createSyntheticConversation('empty'),wait=deferred();await mount(a.service);await enter('A draft');b.service.history=()=>wait.promise;await mount(b.service,'account-B');assert.equal(container.querySelector('textarea').value,'');assert.equal(container.querySelectorAll('.conversation-message').length,0);await act(async()=>wait.resolve({status:'ok',data:{summary,items:[],olderCursor:null,newerCursor:null}}));assert.match(container.textContent,/还没有消息/);});
test('mounted room switch isolates data and ignores a late send receipt',async()=>{const a=createSyntheticConversation(),wait=deferred();a.service.send=()=>wait.promise;await mount(a.service);await enter('old room');await click(button('发送消息'));const other='66666666-6666-4666-8666-666666666666';const b={...a.service,history:async()=>({status:'revoked',reason:'unavailable'})};await mount(b,'account-A',other);await act(async()=>wait.resolve({status:'uncertain'}));assert.match(container.textContent,/会话访问已关闭/);assert.doesNotMatch(container.textContent,/old room|消息可能/);});
test('mounted older page preserves current scroll anchor instead of jumping to latest',async()=>{const f=createSyntheticConversation();await mount(f.service);const list=container.querySelector('.conversation-messages');Object.defineProperty(list,'scrollHeight',{get:()=>container.querySelectorAll('.conversation-message').length*100,configurable:true});list.scrollTop=120;await click(button('查看更早消息'));assert.equal(container.querySelectorAll('.conversation-message').length,35);assert.equal(list.scrollTop,620);assert.equal(button('查看更早消息'),undefined);});
test('StrictMode import/effect lifecycle remains usable without mutation on mount',async()=>{const f=createSyntheticConversation('empty');await act(async()=>root.render(h(StrictMode,null,h(TripConversation,{principal:'strict',roomId,service:f.service}))));assert.match(container.textContent,/还没有消息/);await enter('hello');await click(button('发送消息'));assert.equal(f.calls.filter(x=>x.kind==='send').length,1);});
test('loading and failed read are accessible and never enable composer',async()=>{const f=createSyntheticConversation(),wait=deferred();f.service.history=()=>wait.promise;await mount(f.service);assert.equal(container.querySelector('[aria-label="消息记录"]').getAttribute('aria-busy'),'true');assert.ok(container.querySelector('textarea').disabled);await act(async()=>wait.resolve({status:'error'}));assert.match(container.textContent,/读取失败/);assert.ok(button('发送消息').disabled);});
test('conversation rendering remains service-agnostic and contains no realtime or privileged client',()=>{const component=readFileSync(new URL('../src/components/TripConversation.tsx',import.meta.url),'utf8');const controller=readFileSync(new URL('../src/lib/conversation-controller.ts',import.meta.url),'utf8');assert.doesNotMatch(component+controller,/supabase|service_role|dangerouslySetInnerHTML|\.subscribe\(['"]|fetch\(/);assert.equal(existsSync(new URL('../src/app/dashboard/trips/[id]/conversation/page.tsx',import.meta.url)),false);});

test('a send during catch-up cannot skip unread newer history',async()=>{const f=createSyntheticConversation('empty'),c=createConversationController(roomId,f.service);await c.read();for(let n=1;n<=65;n++)f.append(message(n));await c.read('newer');c.setDraft('new send while catching up');await c.send();await c.read('newer');await c.read('newer');assert.equal(c.getSnapshot().messages.length,66);for(let n=1;n<=65;n++)assert.ok(c.getSnapshot().messages.some(m=>m.id===message(n).id));});
for(const status of ['pending','rejected','companion','withdrawn','cancelled','expired'])test(`synthetic boundary denies ${status} on reads and sends`,async()=>{const f=createSyntheticConversation(status);assert.equal((await f.service.history({roomId,direction:'initial',cursor:null,limit:30})).status,'revoked');assert.equal((await f.service.send({roomId,submissionId:message(99).id,body:'test'})).status,'revoked');});
test('synthetic organizer receives a room-scoped organizer summary',async()=>{await mount(createSyntheticConversation('organizer').service);assert.match(container.textContent,/你是发起人/);});
test('new approval can read non-hidden existing history; reports never mutate the message body',async()=>{const f=createSyntheticConversation();const initial=await f.service.history({roomId,direction:'initial',cursor:null,limit:30});assert.equal(initial.data.items.length,30);await f.service.report({roomId,messageId:initial.data.items[0].id,reason:'privacy'});const later=await f.service.history({roomId,direction:'initial',cursor:null,limit:30});assert.deepEqual(later.data.items,initial.data.items);});
test('mounted failed reconciliation preserves disabled composer and a visible read-only recovery',async()=>{const f=createSyntheticConversation('empty','uncertain');await mount(f.service);await enter('keep');await click(button('发送消息'));f.service.verify=async()=>({status:'error'});await click(button('只读核实发送结果'));assert.ok(button('发送消息').disabled);assert.ok(!button('只读核实发送结果').disabled);assert.equal(container.querySelector('textarea').value,'keep');});
test('late read-only verification from old principal cannot append into a new principal room',async()=>{const f=createSyntheticConversation('empty','uncertain'),wait=deferred();await mount(f.service);await enter('A private');await click(button('发送消息'));f.service.verify=()=>wait.promise;await click(button('只读核实发送结果'));const submission=f.calls.find(c=>c.kind==='send').input;await mount(createSyntheticConversation('empty').service,'B');await act(async()=>wait.resolve({status:'found',receipt:{roomId,submissionId:submission.submissionId,message:{...message(100),body:submission.body,mine:true}}}));assert.doesNotMatch(container.textContent,/A private/);assert.equal(container.querySelector('textarea').value,'');});
test('rate limiting preserves the draft without retrying mutations',async()=>{const f=createSyntheticConversation('empty','rate-limit'),c=createConversationController(roomId,f.service);await c.read();c.setDraft('draft');await c.send();assert.equal(c.getSnapshot().draft,'draft');assert.equal(c.getSnapshot().send,'idle');assert.match(c.getSnapshot().notice,/太频繁/);assert.equal(f.calls.filter(x=>x.kind==='send').length,1);});

test('repeat reports of a completed or uncertain report are excluded',async()=>{const f=createSyntheticConversation(),c=createConversationController(roomId,f.service);await c.read();const id=c.getSnapshot().messages[1].id;await c.report(id,'privacy');await c.report(id,'privacy');assert.equal(f.calls.filter(x=>x.kind==='report').length,1);});

test('successful keyboard submission restores composer focus when pending disabled it',async()=>{const f=createSyntheticConversation('empty'),wait=deferred(),send=f.service.send;f.service.send=async input=>{await wait.promise;return send(input);};await mount(f.service);await enter('keyboard');const form=container.querySelector('[aria-label="发送消息"]');await act(async()=>form.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));document.body.focus();await act(async()=>wait.resolve());assert.ok(document.activeElement===container.querySelector('textarea'));});

test('explicit message whitespace semantics match shared SQL conformance vectors',()=>{
 const cases=JSON.parse(readFileSync(new URL('./fixtures/conversation-body-cases.json',import.meta.url),'utf8'));
 for(const c of cases)assert.equal(validMessageBody(c.body),c.accepted,c.name);
 for(const cp of conversationTrimCodePoints)assert.equal(String.fromCodePoint(cp).trim(),'');
 assert.equal(new Set(conversationTrimCodePoints).size,25);
});

test('mounted seven-day expired recovery stays locked through explicit read-only history loading',async()=>{
 const principal='a'.repeat(64),key='davis-conversation-v1:'+principal+':'+roomId;
 window.localStorage.setItem(key,JSON.stringify({version:2,roomId,submissionId:message(99).id,bodyHash:'b'.repeat(64),savedAt:new Date(Date.now()-outboxRetentionMs).toISOString()}));
 try{
  assert.equal(outboxRetentionMs,7*86400000);
  await assert.rejects(conversationJournal(window.localStorage,principal,roomId).load(),/OUTBOX_EXPIRED/);
  const f=createSyntheticConversation('empty');
  await act(async()=>root.render(h(TripConversation,{service:f.service,principal,roomId,durable:true})));
  assert.match(container.textContent,/恢复标记不可用不代表发送失败/);
  assert.match(container.textContent,/不代表发送失败/);
  assert.match(container.textContent,/勿重发/);
  assert.equal(button('只读核实发送结果'),undefined);
  assert.equal(container.querySelector('textarea').disabled,true);
  assert.equal(button('发送消息').disabled,true);
  const reads=f.calls.filter(x=>x.kind==='history').length;
  await click(button('只读刷新消息历史'));
  assert.ok(f.calls.filter(x=>x.kind==='history').length>reads);
  assert.match(container.textContent,/恢复标记不可用不代表发送失败/);
  assert.equal(container.querySelector('textarea').disabled,true);
  assert.equal(button('发送消息').disabled,true);
  assert.equal(f.calls.filter(x=>x.kind==='send'||x.kind==='verify').length,0);
 }finally{window.localStorage.removeItem(key);}
});

test('mounted marker just before seven days retains read-only receipt verification without resend',async()=>{
 const principal='a'.repeat(64),key='davis-conversation-v1:'+principal+':'+roomId;
 window.localStorage.setItem(key,JSON.stringify({version:2,roomId,submissionId:message(99).id,bodyHash:'b'.repeat(64),savedAt:new Date(Date.now()-outboxRetentionMs+60000).toISOString()}));
 try{
  const f=createSyntheticConversation('empty');
  await act(async()=>root.render(h(TripConversation,{service:f.service,principal,roomId,durable:true})));
  assert.ok(button('只读核实发送结果'));
  assert.equal(button('只读刷新消息历史'),undefined);
  assert.equal(container.querySelector('textarea').disabled,true);
  assert.equal(button('发送消息').disabled,true);
  assert.equal(f.calls.filter(x=>x.kind==='send').length,0);
 }finally{window.localStorage.removeItem(key);}
});
