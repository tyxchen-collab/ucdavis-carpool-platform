import test from 'node:test';
import assert from 'node:assert/strict';
import {createParticipationController,recoverParticipation} from '../src/lib/participation-controller.ts';
import {parsePresentation,presentationHref} from '../src/lib/participation-reconciliation.ts';
const A='a'.repeat(64),B='b'.repeat(64),trip='11111111-1111-1111-1111-111111111111',other='22222222-2222-2222-2222-222222222222',id='33333333-3333-3333-3333-333333333333';
const operation={action:'withdraw',tripId:trip,requestId:id};
const row={application_id:id,party_size:2,status:'withdrawn',created_at:'2026-01-01T00:00:00Z',updated_at:'2026-01-01T01:00:00Z'};
const options={principal:A,operation,enabled:true,ready:true};
const success={status:'ok',message:'已确认',data:row};
const snapshot={ready:true,tripId:trip,rows:[row]};
function deferred(){let resolve;const promise=new Promise(r=>{resolve=r;});return {promise,resolve};}
async function recovered(){const c=createParticipationController();await c.perform(options,async()=>success);let input;await recoverParticipation(c,A,trip,async value=>{input=value;return {status:'ok',principal:A,...value,request:row};});return {c,input};}
test('successful reconciliation retains the mutation guard throughout delayed page refresh',async()=>{
 const {c,input}=await recovered(),page=deferred();let calls=0;
 const applied=page.promise.then(data=>c.applyPresentation(A,input,data));
 assert.equal(c.entry(A,trip).phase,'presenting');assert.equal(await c.perform(options,async()=>{calls++;return success;}),null);assert.equal(calls,0);
 page.resolve(snapshot);assert.equal(await applied,true);assert.equal(c.entry(A,trip),undefined);
});
test('failed and incomplete page refreshes do not enable affected controls',async()=>{
 const {c,input}=await recovered();for(const data of [{...snapshot,ready:false},{...snapshot,rows:[]},{...snapshot,tripId:other}])assert.equal(c.applyPresentation(A,input,data),false);
 assert.equal(c.entry(A,trip).phase,'presenting');assert.equal(await c.perform(options,async()=>success),null);
 assert.ok(c.entry(A,trip).outcome.message);
});
test('stale or mismatching page receipts cannot acknowledge fresh recovered state',async()=>{
 const {c,input}=await recovered();for(const patch of [{status:'approved'},{party_size:1},{updated_at:'2026-01-01T00:00:00Z'},{application_id:other}])assert.equal(c.applyPresentation(A,input,{...snapshot,rows:[{...row,...patch}]}),false);
 assert.equal(c.entry(A,trip).phase,'presenting');assert.equal(c.applyPresentation(A,input,snapshot),true);
});
test('page completion must match current generation, principal and operation',async()=>{
 const {c,input}=await recovered();assert.equal(c.applyPresentation(B,input,snapshot),false);
 assert.equal(c.applyPresentation(A,{...input,generation:crypto.randomUUID()},snapshot),false);
 assert.equal(c.applyPresentation(A,{...input,operation:{...operation,action:'reject'}},snapshot),false);
 assert.ok(c.entry(A,trip));assert.equal(c.applyPresentation(A,input,snapshot),true);assert.deepEqual(c.getSnapshot(B),[]);
});
test('equivalent consumer remount leaves presentation guard intact until its view applies',async()=>{
 const {c,input}=await recovered();const off=c.subscribe(()=>{});off();const remount=c.subscribe(()=>{});
 assert.equal(c.entry(A,trip).phase,'presenting');assert.equal(await c.perform(options,async()=>success),null);
 assert.equal(c.applyPresentation(A,input,snapshot),true);remount();
});
test('unrelated trip remains available and same-trip competing decisions stay blocked',async()=>{
 const {c,input}=await recovered();assert.equal(await c.perform({...options,operation:{action:'approve',tripId:trip,requestId:other}},async()=>success),null);
 assert.equal((await c.perform({...options,operation:{action:'approve',tripId:other,requestId:id}},async()=>success)).status,'ok');
 c.applyPresentation(A,input,snapshot);assert.ok(c.entry(A,other));
});
test('read-only recovery can supersede a stalled presentation without a mutation retry',async()=>{
 const {c,input}=await recovered();let reads=0;await recoverParticipation(c,A,trip,async next=>{reads++;return {status:'ok',principal:A,...next,request:row};});
 const current=c.entry(A,trip);assert.equal(reads,1);assert.notEqual(current.generation,input.generation);
 assert.equal(c.applyPresentation(A,input,snapshot),false);assert.equal(c.applyPresentation(A,{generation:current.generation,operation:current.operation},snapshot),true);
});
test('applied state permits only one next submission while the next action is pending',async()=>{
 const {c,input}=await recovered();c.applyPresentation(A,input,snapshot);let calls=0;const pending=deferred();
 const first=c.perform(options,()=>{calls++;return pending.promise;});assert.equal(await c.perform(options,async()=>{calls++;return success;}),null);
 assert.equal(calls,1);pending.resolve(success);await first;
});
test('absence requires a complete authoritative absence presentation rather than a partial page',async()=>{
 const c=createParticipationController(),op={action:'request',tripId:trip,partySize:2};await c.perform({...options,operation:op},async()=>({status:'uncertain',message:'unknown'}));
 let input;await recoverParticipation(c,A,trip,async value=>{input=value;return {status:'ok',principal:A,...value,request:null};});
 assert.equal(c.applyPresentation(A,input,{ready:true,rows:[]}),false);
 assert.equal(c.applyPresentation(A,input,{ready:true,rows:[{...row,trip_id:trip}],absenceConfirmed:true}),false);
 assert.equal(c.applyPresentation(A,input,{ready:true,tripId:trip,rows:[],absenceConfirmed:true}),true);
});
test('presentation links preserve filters and scope tokens to internal routes only',()=>{
 const input={generation:crypto.randomUUID(),operation};const href=presentationHref('/dashboard','applications=cursor&published=receipt',input);
 const url=new URL(href,'http://127.0.0.1:3000');assert.equal(url.pathname,'/dashboard');assert.equal(url.searchParams.get('applications'),'cursor');assert.equal(url.searchParams.get('published'),'receipt');assert.deepEqual(parsePresentation(url.searchParams.get('participation')),input);
 assert.equal(new URL(presentationHref(`/trips/${trip}`,'',input),'http://127.0.0.1:3000').pathname,`/trips/${trip}`);
 assert.equal(parsePresentation(['bad']),null);assert.equal(parsePresentation('malformed'),null);
 const owner={...input,operation:{...operation,action:'approve'}};assert.equal(new URL(presentationHref('https://evil.test','',owner),'http://127.0.0.1:3000').pathname,`/dashboard/trips/${trip}/requests`);
});
