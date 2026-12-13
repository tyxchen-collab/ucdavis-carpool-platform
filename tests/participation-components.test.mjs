import test,{beforeEach,afterEach} from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {readFileSync,existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {transformSync} from 'next/dist/build/swc/index.js';
import {JSDOM} from 'jsdom';
import React,{act} from 'react';
import {createRoot} from 'react-dom/client';
import * as f from './fixtures/participation.mjs';

// No application route, real action, client or session provider is loaded here.
globalThis.fetch=()=>{throw Error('Rendered tests forbid real network');};
globalThis.IS_REACT_ACT_ENVIRONMENT=true;
const dom=new JSDOM('<!doctype html><html><body></body></html>',{url:'http://offline.invalid'});
for(const key of ['window','document','HTMLElement','HTMLDialogElement','FormData','Event','MouseEvent'])
 Object.defineProperty(globalThis,key,{value:dom.window[key],configurable:true});
// jsdom has no top layer: test the application's explicit dialog lifecycle only.
dom.window.HTMLDialogElement.prototype.showModal=function(){this.open=true;this.querySelector('[autofocus]')?.focus();};
dom.window.HTMLDialogElement.prototype.close=function(){this.open=false;this.dispatchEvent(new dom.window.Event('close'));};
// React was imported before jsdom; satisfy its legacy focus-event fallback.
dom.window.HTMLElement.prototype.attachEvent=function(){};
dom.window.HTMLElement.prototype.detachEvent=function(){};
const state={};globalThis.__participationMounted=state;
const source=text=>'data:text/javascript,'+encodeURIComponent(text);
const base=new URL('../src/',import.meta.url);
const hook=registerHooks({
 resolve(specifier,context,next){
  if(specifier==='next/navigation')return {url:source(`export const useRouter=()=>globalThis.__participationMounted.router;export const usePathname=()=>'/dashboard';export const useSearchParams=()=>new URLSearchParams();export function notFound(){throw Error('MOCK_NOT_FOUND');}`),shortCircuit:true};
  if(specifier==='@/app/dashboard/trips/cancellation-actions')return {url:source(`export async function cancelOwnedTrip(){throw Error('Cancellation must remain mocked');}`),shortCircuit:true};
  if(specifier==='@/app/trips/new/actions')return {url:source(`export async function publishTrip(){throw Error('Publication must remain mocked');}`),shortCircuit:true};
  if(specifier==='@/lib/auth')return {url:source(`export async function requireUser(){return globalThis.__participationMounted.user;}`),shortCircuit:true};
  if(specifier==='next/link')return {url:source(`import React from ${JSON.stringify(import.meta.resolve('react'))};export default function Link({children,...props}){return React.createElement('a',props,children);}`),shortCircuit:true};
  if(specifier==='@/app/participation/actions')return {url:source(`const call=action=>(...args)=>globalThis.__participationMounted.mutate(action,...args);export const requestParticipation=call('request'),withdrawParticipation=call('withdraw'),approveParticipation=call('approve'),rejectParticipation=call('reject');`),shortCircuit:true};
  if(specifier==='@/app/participation/recovery')return {url:source(`export const reconcileParticipation=(...args)=>globalThis.__participationMounted.reconcile(...args);`),shortCircuit:true};
  if(specifier==='@/lib/participation-page')return {url:source(`export const tripHeadColumns='id,origin,destination,departure_date,departure_time,status';export async function participationContext(){const s=globalThis.__participationMounted;s.contextReads++;return s.context;}`),shortCircuit:true};
  if(specifier.startsWith('@/')){
   const url=new URL(specifier.slice(2),base);
   for(const extension of ['.ts','.tsx'])if(existsSync(fileURLToPath(url)+extension))return {url:url.href+extension,shortCircuit:true};
  }
  if(specifier.startsWith('.')&&context.parentURL?.endsWith('.tsx')){
   const url=new URL(specifier,context.parentURL);
   for(const extension of ['.tsx','.ts'])if(existsSync(fileURLToPath(url)+extension))return {url:url.href+extension,shortCircuit:true};
  }
  return next(specifier,context);
 },
 load(url,context,next){
  if(url.startsWith('file:')&&url.endsWith('.tsx'))return {format:'module',source:transformSync(readFileSync(new URL(url),'utf8'),{filename:fileURLToPath(url),jsc:{parser:{syntax:'typescript',tsx:true},transform:{react:{runtime:'automatic'}},target:'es2022'},module:{type:'es6'}}).code,shortCircuit:true};
  return next(url,context);
 }
});
const {PassengerPanel,OwnerRequests,ApplicationHistory}=await import('../src/components/ParticipationSections.tsx');
const {ParticipationGroup,ParticipationControl}=await import('../src/components/ParticipationControls.tsx');
const {default:OwnerPage}=await import('../src/app/dashboard/trips/[id]/requests/page.tsx');
const {participationController:controller}=await import('../src/lib/participation-controller.ts');
const {participationEnabled}=await import('../src/lib/participation.ts');
const {default:TripPreviewForm}=await import('../src/components/TripPreviewForm.tsx');
const {default:LoadingSkeleton}=await import('../src/components/LoadingSkeleton.tsx');
hook.deregister();
dom.window.HTMLElement.prototype.scrollIntoView=function(){state.scrolled=this;};
let root,container,sequence=0;
const h=React.createElement;
const text=()=>container.textContent;
const buttons=()=>[...container.querySelectorAll('button')];
const button=label=>buttons().find(b=>b.textContent===label);
async function click(node){assert.ok(node,'control exists');await act(async()=>node.click());}
async function submit(form){await act(async()=>form.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));}
async function mount(element){await act(async()=>root.render(element));}
function group(action='request',props={}){return h(ParticipationGroup,{principal:state.principal,tripId:f.trip,enabled:true,ready:true,...props},h(ParticipationControl,{action,tripId:f.trip,...(action==='request'?{}:{requestId:f.request}),...props.control}));}
function context(){
 const query={select(){return this;},in(){return this;},abortSignal(){return this;},retry(){return Promise.resolve({data:state.heads,error:state.headError});}};
 return {principal:state.principal,client:{from(name){assert.equal(name,'trips');return query;}},deps:{enabled:true,getUser:async()=>f.user,store:{capacity:async()=>({data:state.capacity,error:state.capacityError}),mine:async q=>{state.historyQueries.push(q);return {data:state.readMine?state.readMine(q):state.rows,error:state.historyError};},owner:async()=>({data:state.rows,error:state.historyError})}}};
}
beforeEach(()=>{
 state.principal=(++sequence).toString(16).padStart(64,'0');state.calls=[];state.historyQueries=[];
 state.user=f.user;state.contextReads=0;
 state.capacity={...f.capacity};state.rows=[];state.readMine=null;state.heads=[];state.headError=null;state.capacityError=null;state.historyError=null;
 state.router={refresh(){state.refreshes++;},replace(href){state.links.push(href);}};state.refreshes=0;state.links=[];
 state.mutate=async(action,previous,data,principal)=>{state.calls.push({action,party:data.get('partySize'),principal});return {status:'uncertain',message:'结果尚未确认，请先核实，勿重复提交。'};};
 state.reconcile=async()=>({status:'error',message:'暂时无法核实'});
 state.context=context();container=document.createElement('div');document.body.append(container);root=createRoot(container);
});
afterEach(async()=>{await act(async()=>root.unmount());container.remove();});

test('passenger submits selected party size once; pending refresh and duplicate clicks are blocked',async()=>{
 const wait=f.deferred();state.mutate=(...args)=>{state.calls.push(args);return wait.promise;};
 await mount(await PassengerPanel({tripId:f.trip,isOwn:false}));
 const select=container.querySelector('select');assert.equal(select.options.length,6);select.value='3';
 await submit(container.querySelector('form'));await submit(container.querySelector('form'));
 assert.equal(state.calls.length,1);assert.equal(state.calls[0][2].get('partySize'),'3');
 assert.ok(button('刷新页面').disabled);assert.match(text(),/正在提交/);
 await act(async()=>wait.resolve({status:'uncertain',message:'结果尚未确认'}));
 assert.ok(button('只读核实原申请'));assert.ok(button('申请加入').disabled);
});

test('capacity is rendered and full trips disable joining',async()=>{
 state.capacity={...f.capacity,approved_people:6,remaining_capacity:0};
 await mount(await PassengerPanel({tripId:f.trip,isOwn:false}));
 assert.match(text(),/已同意 6 人/);assert.match(text(),/还可接纳 0 人/);assert.ok(button('申请加入').disabled);
});

for(const status of ['pending','approved','rejected','withdrawn'])test(`rendered passenger ${status} state`,async()=>{
 state.rows=[f.mine(status)];await mount(await PassengerPanel({tripId:f.trip,isOwn:false}));
 assert.match(text(),new RegExp({pending:'等待审核',approved:'已同意',rejected:'未通过',withdrawn:'已撤回'}[status]));
 assert.equal(!!button('申请加入'),false);
 if(['rejected','withdrawn'].includes(status)){assert.match(text(),/不支持重新申请/);assert.equal(container.querySelectorAll('form').length,0);}
});

test('pending withdrawal dispatches the existing withdrawal action',async()=>{
 state.rows=[f.mine()];await mount(await PassengerPanel({tripId:f.trip,isOwn:false}));
 await click(button('撤回整组申请'));assert.equal(state.calls[0].action,'withdraw');
});

test('approved whole-party withdrawal requires checkbox confirmation and restores focus on cancel',async()=>{
 state.rows=[f.mine('approved')];await mount(await PassengerPanel({tripId:f.trip,isOwn:false}));
 const opener=button('撤回已同意的整组申请');await click(opener);
 const dialog=container.querySelector('dialog');assert.ok(dialog.open);assert.ok(button('撤回整组申请').disabled);
 await submit(dialog.querySelector('form'));assert.equal(state.calls.length,0);
 assert.ok(document.activeElement===button('返回'),'initial focus is on the safe cancel control');
 await click(button('返回'));assert.equal(dialog.open,false);assert.ok(document.activeElement===opener,'cancel restores focus to the opener');
 await click(opener);await click(dialog.querySelector('input[type=checkbox]'));await click(button('撤回整组申请'));
 assert.equal(state.calls.length,1);assert.equal(dialog.open,false);
 assert.ok(button('只读核实原申请'));assert.equal(button('只读核实原申请').closest('dialog'),null);
});

test('readable California application timestamps use semantic time elements',async()=>{
 state.rows=[f.mine()];await mount(await PassengerPanel({tripId:f.trip,isOwn:false}));
 const time=container.querySelector('time');assert.ok(time);assert.equal(time.dateTime,f.mine().created_at);
 assert.match(time.textContent,/2026/);assert.match(time.textContent,/加州时间/);assert.doesNotMatch(time.textContent,/T10:00:00/);
});

test('incomplete paginated history never exposes a new request form',async()=>{
 state.readMine=q=>{const offset=q.after?parseInt(q.after.id.slice(-12),16):1000;return Array.from({length:50},(_,i)=>f.mine('pending',{trip_id:f.otherTrip,application_id:`44444444-4444-4444-4444-${(offset-i-1).toString(16).padStart(12,'0')}`}));};
 // A full page preserves a cursor on each of the bounded reads.
 await mount(await PassengerPanel({tripId:f.trip,isOwn:false}));
 assert.match(text(),/不能确认是否已申请/);assert.equal(container.querySelector('form'),null);assert.ok(button('刷新页面'));
});

test('unavailable capacity and expired session produce no mutation controls',async()=>{
 state.capacityError={kind:'rpc',code:'42501'};await mount(await PassengerPanel({tripId:f.trip,isOwn:false}));
 assert.ok(container.querySelector('[role=alert]'));assert.equal(container.querySelector('form'),null);
 state.context=null;await mount(await PassengerPanel({tripId:f.trip,isOwn:false}));assert.equal(text(),'');
});

test('owner approval excludes competing rejection while pending',async()=>{
 state.rows=[f.receipt()];const wait=f.deferred();state.mutate=(...args)=>{state.calls.push(args);return wait.promise;};
 await mount(await OwnerRequests({tripId:f.trip,trip:f.futureTrip}));const reject=button('拒绝申请');await click(button('同意申请'));assert.ok(reject.disabled);await click(reject);
 assert.equal(state.calls.length,1);assert.match(text(),/正在提交/);
 await act(async()=>wait.resolve({status:'conflict',message:'名额已变化，请先核实。'}));
 assert.ok(container.querySelector('[role=alert]'));assert.ok(button('只读核实原申请'));
});

test('owner can reject and oversized parties receive a clear capacity explanation',async()=>{
 state.rows=[f.receipt('pending',{party_size:6})];await mount(await OwnerRequests({tripId:f.trip,trip:f.futureTrip}));
 assert.ok(button('同意申请').disabled);assert.match(text(),/整组.*6.*剩余.*4|剩余.*4.*整组.*6/);
 await click(button('拒绝申请'));assert.equal(state.calls[0].action,'reject');
});

for(const trip of [{...f.futureTrip,status:'cancelled'},{...f.futureTrip,departure_date:'2020-01-01'}])test(`closed/departed owner ${trip.status} ${trip.departure_date}`,async()=>{
 state.rows=[f.receipt()];await mount(await OwnerRequests({tripId:f.trip,trip}));
 assert.ok(button('同意申请').disabled);assert.equal(button('拒绝申请').disabled,false);assert.match(text(),/不能同意新申请/);
});

test('owner read failure or absent authorized context exposes no applicant content',async()=>{
 state.rows=[f.receipt()];state.historyError={kind:'rpc',code:'42501'};
 await mount(await OwnerRequests({tripId:f.trip,trip:f.futureTrip}));assert.equal(container.querySelector('form'),null);
 assert.doesNotMatch(container.innerHTML,new RegExp(f.request));
 state.context=null;await mount(await OwnerRequests({tripId:f.trip,trip:f.futureTrip}));assert.equal(text(),'');
});

test('dashboard retains closed/missing trip history and hides approved withdrawal after departure',async()=>{
 state.rows=[f.mine('approved')];state.heads=[{...f.futureTrip,status:'cancelled',departure_date:'2020-01-01'}];
 await mount(await ApplicationHistory({cursor:undefined}));assert.match(text(),/Davis → SFO/);assert.match(text(),/已同意/);
 assert.equal(button('撤回已同意的整组申请'),undefined);
 state.heads=[];await mount(await ApplicationHistory({cursor:undefined}));assert.match(text(),/行程信息暂不可查看/);assert.match(text(),/已同意/);
});

test('dashboard pagination preserves independent owner cursor without claiming confirmed extra rows',async()=>{
 state.rows=Array.from({length:20},(_,i)=>f.mine('pending',{application_id:`55555555-5555-5555-5555-${(20-i).toString(16).padStart(12,'0')}`}));
 await mount(await ApplicationHistory({cursor:undefined,ownedAfter:f.otherTrip}));
 assert.match(text(),/可能还有后续记录/);
 const link=[...container.querySelectorAll('a')].find(a=>a.textContent==='下一页申请');assert.ok(link.href.includes('ownedAfter='));
 state.headError={};await mount(await ApplicationHistory({cursor:undefined}));assert.match(container.querySelector('[role=alert]').textContent,/行程说明/);
});

test('principal switch isolates pending operations; remount preserves the original guard',async()=>{
 const initial=state.principal,wait=f.deferred();state.mutate=()=>wait.promise;
 await mount(group());await submit(container.querySelector('form'));
 state.principal=f.otherPrincipal;await mount(group());assert.equal(button('申请加入').disabled,false);
 await act(async()=>wait.resolve({status:'uncertain',message:'原账号结果未知'}));assert.doesNotMatch(text(),/申请可能已提交/);
 state.principal=initial;await mount(null);await mount(group());assert.ok(button('申请加入').disabled);assert.match(text(),/申请可能已提交/);
});

test('successful read keeps controls locked until matching post-render presentation; stale response cannot unlock',async()=>{
 state.mutate=async()=>({status:'ok',message:'已确认',data:f.receipt()});
 const wait=f.deferred();state.reconcile=(input,principal)=>wait.promise.then(()=>({status:'ok',principal,...input,request:f.receipt()}));
 await mount(group());await submit(container.querySelector('form'));assert.ok(button('申请加入').disabled);
 await act(async()=>wait.resolve());assert.ok(button('申请加入').disabled);assert.equal(state.links.length,1);
 const token=JSON.parse(new URL(state.links[0],'http://offline.invalid').searchParams.get('participation'));
 await mount(group('request',{presentation:token,rows:[f.mine('approved')]}));assert.ok(button('申请加入').disabled);
 await mount(group('request',{presentation:token,rows:[f.mine()]}));assert.equal(button('申请加入').disabled,false);
});

test('failed reconciliation keeps a visible read-only retry; unrelated trips remain usable',async()=>{
 await mount(group());await submit(container.querySelector('form'));await click(button('只读核实原申请'));
 assert.ok(button('申请加入').disabled);assert.match(text(),/申请可能已提交/);
 await mount(h(ParticipationGroup,{enabled:true,principal:state.principal,tripId:f.otherTrip,ready:true},h(ParticipationControl,{action:'request',tripId:f.otherTrip})));
 assert.equal(button('申请加入').disabled,false);
});

test('feature-off rendered group and absent server context hide all participation controls',async()=>{
 await mount(h(ParticipationGroup,{principal:state.principal,enabled:false,ready:true},h(ParticipationControl,{action:'request',tripId:f.trip})));
 assert.equal(text(),'');state.context=null;
 await mount(await ApplicationHistory({cursor:undefined}));assert.equal(text(),'');assert.equal(state.calls.length,0);
});

test('action errors are announced and a subsequent valid submit can proceed',async()=>{
 state.mutate=async()=>({status:'permission',message:'登录已过期，请重新登录后再试。'});
 await mount(group());await submit(container.querySelector('form'));
 assert.match(container.querySelector('[role=alert]').textContent,/重新登录/);assert.equal(button('申请加入').disabled,false);
});

test('invalid party size is announced without dispatching a mutation',async()=>{
 await mount(group());container.querySelector('select').value='';await submit(container.querySelector('form'));
 assert.equal(state.calls.length,0);assert.match(container.querySelector('[role=alert]').textContent,/检查人数/);
});

test('late successful response for old principal cannot navigate or announce in the new principal view',async()=>{
 const wait=f.deferred();state.mutate=()=>wait.promise;
 await mount(group());await submit(container.querySelector('form'));state.principal=f.otherPrincipal;await mount(group());
 await act(async()=>wait.resolve({status:'ok',message:'原账号提交成功',data:f.receipt()}));
 assert.equal(state.links.length,0);assert.doesNotMatch(text(),/原账号提交成功/);assert.equal(button('申请加入').disabled,false);
});

test('out-of-order reconciliation cannot acknowledge a newer rendered operation',async()=>{
 const old=f.deferred(),fresh=f.deferred();let count=0;
 state.reconcile=(input,principal)=>(++count===1?old.promise:fresh.promise).then(()=>({status:'ok',principal,...input,request:f.receipt()}));
 await mount(group());await submit(container.querySelector('form'));await click(button('只读核实原申请'));
 const first=controller.entry(state.principal,f.trip);
 // Simulate the controller's bounded-read expiry; no mutation is retried.
 await act(async()=>controller.failRead(state.principal,{generation:first.generation,operation:first.operation}));
 await click(button('只读核实原申请'));await act(async()=>fresh.resolve());
 const generation=controller.entry(state.principal,f.trip).generation;
 await act(async()=>old.resolve());assert.equal(controller.entry(state.principal,f.trip).generation,generation);
 assert.equal(controller.entry(state.principal,f.trip).phase,'presenting');assert.ok(button('申请加入').disabled);
});

test('owner decision cards omit applicant emails, user IDs and request UUID text',async()=>{
 state.rows=[f.receipt()];await mount(await OwnerRequests({tripId:f.trip,trip:f.futureTrip}));
 assert.doesNotMatch(text(),/@|aaaaaaaa-aaaa|33333333-3333/);assert.match(text(),/本页申请 1/);
});

test('approved dialog Escape is cancelled while a withdrawal is pending',async()=>{
 state.rows=[f.mine('approved')];const wait=f.deferred();state.mutate=()=>wait.promise;
 await mount(await PassengerPanel({tripId:f.trip,isOwn:false}));await click(button('撤回已同意的整组申请'));
 const dialog=container.querySelector('dialog');await click(dialog.querySelector('input[type=checkbox]'));await click(button('撤回整组申请'));
 const event=new Event('cancel',{bubbles:false,cancelable:true});await act(async()=>dialog.dispatchEvent(event));
 assert.ok(event.defaultPrevented);assert.ok(button('返回').disabled);
 await act(async()=>wait.resolve({status:'uncertain',message:'撤回结果待核实'}));assert.equal(dialog.open,false);
 assert.match(text(),/操作可能已完成/);assert.ok(button('只读核实原申请'));
});

test('withdrawal dialog Tab and Shift-Tab wrap between enabled controls',async()=>{
 state.rows=[f.mine('approved')];await mount(await PassengerPanel({tripId:f.trip,isOwn:false}));
 await click(button('撤回已同意的整组申请'));
 const dialog=container.querySelector('dialog'),checkbox=dialog.querySelector('input[type=checkbox]');
 const forward=new dom.window.KeyboardEvent('keydown',{key:'Tab',bubbles:true,cancelable:true});
 await act(async()=>button('返回').dispatchEvent(forward));assert.ok(forward.defaultPrevented);assert.ok(document.activeElement===checkbox);
 const backward=new dom.window.KeyboardEvent('keydown',{key:'Tab',shiftKey:true,bubbles:true,cancelable:true});
 await act(async()=>checkbox.dispatchEvent(backward));assert.ok(backward.defaultPrevented);assert.ok(document.activeElement===button('返回'));
});

test('real owner page with production feature OFF does not read requests or render controls',async()=>{
 assert.equal(participationEnabled(process.env),false,'test process must not enable production participation');
 await mount(await OwnerPage({params:Promise.resolve({id:f.trip}),searchParams:Promise.resolve({})}));
 assert.match(text(),/功能尚未开放/);assert.equal(container.querySelector('form'),null);assert.equal(state.contextReads,0);assert.equal(state.calls.length,0);
});

test('pending form announces busy state and labelled selection with explicit recovery status',async()=>{
 const wait=f.deferred();state.mutate=()=>wait.promise;await mount(group());
 const select=container.querySelector('select'),label=container.querySelector('label');assert.equal(label.htmlFor,select.id);
 await submit(container.querySelector('form'));assert.equal(container.querySelector('form').getAttribute('aria-busy'),'true');
 assert.ok(container.querySelector('[role=status]'));
 await act(async()=>wait.resolve({status:'uncertain',message:'请先核实结果'}));assert.match(container.querySelector('[role=alert]').textContent,/请先核实状态/);
});

test('reconciliation resolving after the original component unmount cannot navigate the new principal',async()=>{
 const wait=f.deferred();state.mutate=async()=>({status:'ok',message:'已确认',data:f.receipt()});
 state.reconcile=(input,principal)=>wait.promise.then(()=>({status:'ok',principal,...input,request:f.receipt()}));
 await mount(group());await submit(container.querySelector('form'));await mount(null);
 state.principal=f.otherPrincipal;await mount(group());await act(async()=>wait.resolve());
 assert.equal(state.links.length,0);assert.equal(button('申请加入').disabled,false);
});

test('read-only recovery resolving after account switch cannot navigate the new principal',async()=>{
 const wait=f.deferred();state.reconcile=(input,principal)=>wait.promise.then(()=>({status:'ok',principal,...input,request:f.receipt()}));
 await mount(group());await submit(container.querySelector('form'));await click(button('只读核实原申请'));
 state.principal=f.otherPrincipal;await mount(group());await act(async()=>wait.resolve());
 assert.equal(state.links.length,0);assert.equal(button('申请加入').disabled,false);
});

test('owner and dashboard empty states offer safe navigation without mutation controls',async()=>{
 await mount(await OwnerRequests({tripId:f.trip,trip:f.futureTrip}));assert.match(text(),/本页暂无申请/);assert.equal(container.querySelector('form'),null);assert.ok(button('刷新页面'));
 await mount(await ApplicationHistory({cursor:undefined}));assert.match(text(),/本页暂无申请/);assert.equal(container.querySelector('form'),null);
 assert.ok([...container.querySelectorAll('a')].some(a=>a.getAttribute('href')==='/dashboard'));
});

test('pending dashboard request can be withdrawn even when its closed-trip details are unavailable',async()=>{
 state.rows=[f.mine()];state.heads=[];await mount(await ApplicationHistory({cursor:undefined}));
 assert.match(text(),/行程信息暂不可查看/);await click(button('撤回整组申请'));assert.equal(state.calls[0].action,'withdraw');
});

test('publication focuses preview, preserves draft on return, and requires a fresh confirmed snapshot',async()=>{
 await mount(h(TripPreviewForm,{previewOnly:true}));
 const form=container.querySelector('form');
 for(const [id,value] of Object.entries({from:'Davis',to:'SFO',date:'2099-01-01',time:'10:00',name:'同学'}))container.querySelector('#'+id).value=value;
 container.querySelector('#ack').checked=true;
 await submit(form);
 const preview=container.querySelector('[aria-label="行程预览"]');assert.ok(preview);assert.ok(document.activeElement===preview);assert.ok(state.scrolled===preview);assert.ok(form.hidden);
 assert.match(text(),/不会保存真实数据/);assert.ok(container.querySelector('[name="publishAck"]').required);
 await click(button('返回编辑'));
 assert.equal(form.hidden,false);assert.equal(container.querySelector('#to').value,'SFO');assert.ok(document.activeElement===container.querySelector('#from'));assert.equal(container.querySelector('[name="publishAck"]'),null);
 await submit(form);assert.ok(container.querySelector('[aria-label="行程预览"]'));
});
test('status is prominent; refresh and withdrawal remain secondary while recovery is primary',async()=>{
 state.rows=[f.mine()];await mount(await PassengerPanel({tripId:f.trip,isOwn:false}));
 assert.ok(container.querySelector('.application-state--pending'));assert.ok(button('撤回整组申请').classList.contains('secondary'));
 await click(button('撤回整组申请'));assert.ok(!button('只读核实原申请').classList.contains('secondary'));assert.ok(button('刷新页面').classList.contains('secondary'));
});
test('loading skeleton announces busy state and keeps placeholder shapes decorative',async()=>{
 await mount(h(LoadingSkeleton,{label:'正在加载行程…'}));
 assert.equal(container.querySelector('[role="status"]').getAttribute('aria-busy'),'true');assert.match(text(),/正在加载行程/);assert.equal(container.querySelectorAll('[aria-hidden="true"] .skeleton-line').length,9);
});
