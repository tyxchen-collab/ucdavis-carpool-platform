import test from 'node:test';
import assert from 'node:assert/strict';
import {createParticipationController,recoverParticipation} from '../src/lib/participation-controller.ts';
import {parseRecovery,readParticipationRecovery} from '../src/lib/participation-reconciliation.ts';
import {participationGuidance} from '../src/lib/participation-ui.ts';
const A='a'.repeat(64),B='b'.repeat(64),trip='11111111-1111-1111-1111-111111111111',other='22222222-2222-2222-2222-222222222222',request='33333333-3333-3333-3333-333333333333';
const op={action:'request',tripId:trip,partySize:2};
const opts={principal:A,operation:op,enabled:true,ready:true};
const conflict={status:'conflict',message:'名额已变化'},success={status:'ok',message:'已确认',data:{}};
const receipt={application_id:request,party_size:2,status:'pending',created_at:'2026-01-01T00:00:00.123456Z',updated_at:'2026-01-01T00:00:00Z'};
const user={id:other,email:'test@ucdavis.edu',email_confirmed_at:'2026-01-01T00:00:00Z'};
function deferred(){let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};}
const reply=(input,principal=A,row=receipt)=>({status:'ok',principal,...input,request:row});
const deps=(rows=[])=>({enabled:true,getUser:async()=>user,store:{mine:async()=>({data:rows,error:null})}});
async function frozen(operation=op,result=conflict){const c=createParticipationController();await c.perform({...opts,operation},async()=>result);return c;}

test('pending blocks same-trip refresh, duplicate clicks and new render consumers',async()=>{
 const c=createParticipationController(),d=deferred();let calls=0;const submit=()=>{calls++;return d.promise;};
 const running=c.perform(opts,submit);assert.equal(c.entry(A,trip).phase,'pending');assert.equal(c.beginRead(A,trip),null);
 const unmount=c.subscribe(()=>{});unmount();const remount=c.subscribe(()=>{});
 assert.equal(await c.perform(opts,submit),null);assert.equal(calls,1);
 d.resolve(success);await running;remount();assert.equal(c.entry(A,trip).phase,'success');
 assert.equal(await c.perform(opts,submit),null);
});
test('account transition isolates pending operations, outcomes and reads in retained memory',async()=>{
 const c=createParticipationController(),d=deferred();const running=c.perform(opts,()=>d.promise);
 assert.deepEqual(c.getSnapshot(B),[]);assert.equal(c.beginRead(B,trip),null);
 await c.perform({...opts,principal:B},async()=>conflict);
 assert.equal(c.entry(A,trip).phase,'pending');assert.equal(c.entry(B,trip).phase,'conflict');
 d.resolve(success);await running;assert.equal(c.entry(B,trip).outcome.message,conflict.message);
 const input=c.beginRead(A,trip);assert.equal(c.acceptRead(B,input,reply(input,A)),false);
 assert.equal(c.acceptRead(A,input,reply(input,B)),false);assert.equal(c.entry(A,trip).phase,'reconciling');
 assert.equal(c.acceptRead(A,input,reply(input,A)),true);assert.equal(c.entry(B,trip).phase,'conflict');
});
test('same-principal remount retains unresolved operations and cleans subscriptions',async()=>{
 const c=await frozen();let notifications=0;const off=c.subscribe(()=>notifications++);off();
 const input=c.beginRead(A,trip);assert.equal(notifications,0);assert.equal(c.getSnapshot(A)[0].generation,input.generation);
 assert.equal(await c.perform(opts,async()=>success),null);
});
test('competing approvals, rejection and withdrawal on one trip serialize',async()=>{
 const c=createParticipationController(),d=deferred();let calls=0;
 const approve={action:'approve',tripId:trip,requestId:request};
 const running=c.perform({...opts,operation:approve},()=>{calls++;return d.promise;});
 for(const action of ['approve','reject','withdraw'])assert.equal(await c.perform({...opts,operation:{action,tripId:trip,requestId:other}},async()=>{calls++;return success;}),null);
 assert.equal(calls,1);d.resolve(success);await running;
});
test('unrelated trip operations remain usable when an originating view disappears',async()=>{
 const c=await frozen();assert.equal((await c.perform({...opts,operation:{...op,tripId:other}},async()=>success)).status,'ok');
 assert.equal(c.entry(A,trip).phase,'conflict');assert.equal(c.entry(A,other).phase,'success');
});
test('whole-party withdrawal requires explicit confirmation',async()=>{
 const c=createParticipationController();let calls=0;const operation={action:'withdraw',tripId:trip,requestId:request};
 const submit=async()=>{calls++;return success;};
 assert.equal(await c.perform({...opts,operation,requiresConfirmation:true},submit),null);
 assert.equal(await c.perform({...opts,operation,requiresConfirmation:true,confirmed:false},submit),null);
 assert.equal(calls,0);await c.perform({...opts,operation,requiresConfirmation:true,confirmed:true},submit);assert.equal(calls,1);
});
test('transport exceptions remain uncertain and do not retry',async()=>{
 const c=createParticipationController();let calls=0;
 await c.perform(opts,async()=>{calls++;throw Error('private detail');});
 assert.equal(c.entry(A,trip).phase,'uncertain');assert.doesNotMatch(c.entry(A,trip).outcome.message,/private detail/);
 assert.equal(await c.perform(opts,async()=>{calls++;return success;}),null);assert.equal(calls,1);
});
test('success, conflict and uncertainty all need token-bound authoritative recovery',async()=>{
 for(const result of [success,conflict,{status:'uncertain',message:'unknown'}]){
  const c=await frozen(op,result),input=c.beginRead(A,trip);
  assert.equal(await c.perform(opts,async()=>success),null);
  assert.equal(c.acceptRead(A,input,{...reply(input),generation:crypto.randomUUID()}),false);
  assert.equal(c.acceptRead(A,input,reply(input)),true);assert.equal(c.entry(A,trip).phase,'presenting');
  assert.equal(c.applyPresentation(A,input,{ready:true,tripId:trip,rows:[receipt]}),true);assert.deepEqual(c.getSnapshot(A),[]);
 }
});
test('expired and superseded read generations cannot acknowledge the current attempt',async()=>{
 const c=await frozen();const first=c.beginRead(A,trip);c.failRead(A,first);const second=c.beginRead(A,trip);
 assert.notEqual(first.generation,second.generation);assert.equal(c.acceptRead(A,first,reply(first)),false);
 assert.equal(c.acceptRead(A,second,reply(first)),false);assert.equal(c.failRead(A,first),false);
 assert.equal(c.entry(A,trip).generation,second.generation);assert.equal(c.acceptRead(A,second,reply(second)),true);
});
test('failed and incomplete replies preserve locks for explicit manual recovery',async()=>{
 for(const status of ['error','incomplete','permission','disabled']){
  const c=await frozen();assert.equal(await recoverParticipation(c,A,trip,async()=>({status,message:'not verified'})),false);
  assert.equal(c.entry(A,trip).phase,'conflict');assert.equal(await c.perform(opts,async()=>success),null);
 }
});
test('late deferred response after transport timeout cannot unlock a newer read',async()=>{
 const c=await frozen(),d=deferred();let first;
 assert.equal(await recoverParticipation(c,A,trip,async input=>{first=input;return d.promise;},1),false);
 const current=c.beginRead(A,trip);d.resolve(reply(first));await new Promise(resolve=>setImmediate(resolve));
 assert.equal(c.entry(A,trip).generation,current.generation);assert.equal(c.acceptRead(A,current,reply(current)),true);
});
test('read recovery survives consumer unmount; its lifetime is not a React effect',async()=>{
 const c=await frozen(),d=deferred();let input;
 const running=recoverParticipation(c,A,trip,async value=>{input=value;return d.promise;});
 const off=c.subscribe(()=>{});off();d.resolve(reply(input));assert.equal(await running,true);assert.equal(c.entry(A,trip).phase,'presenting');
 assert.equal(c.applyPresentation(A,input,{ready:true,tripId:trip,rows:[receipt]}),true);assert.deepEqual(c.getSnapshot(A),[]);
});
test('recovery response must bind exact operation and request, not merely trip or revision',async()=>{
 const operation={action:'withdraw',tripId:trip,requestId:request},c=await frozen(operation),input=c.beginRead(A,trip);
 for(const value of [reply(input,A,null),reply(input,A,{...receipt,application_id:other}),{...reply(input),operation:{...operation,action:'reject'}},{...reply(input),revision:'new'}])assert.equal(c.acceptRead(A,input,value),false);
 assert.equal(c.acceptRead(A,input,reply(input)),true);
});
test('closed/departed trip is recoverable through fresh own history without public details',async()=>{
 for(const status of ['cancelled','departed']){
  const operation={action:'withdraw',tripId:trip,requestId:request},c=await frozen(operation);let reads=0;
  const d=deps([{...receipt,trip_id:trip,status:'withdrawn'}]);d.store.mine=async()=>{reads++;return {data:[{...receipt,trip_id:trip,status:'withdrawn'}],error:null};};
  const ok=await recoverParticipation(c,A,trip,async(input,principal)=>readParticipationRecovery(input,principal,d));
  assert.equal(ok,true,status);assert.equal(reads,1);assert.equal(c.entry(A,trip).phase,'presenting');
  const entry=c.entry(A,trip);assert.equal(c.applyPresentation(A,{generation:entry.generation,operation:entry.operation},{ready:true,rows:[{...receipt,trip_id:trip,status:'withdrawn'}]}),true);assert.deepEqual(c.getSnapshot(A),[]);
 }
});
test('dashboard recovery can read the original application beyond the visible page',async()=>{
 const c=await frozen(),d=deps();let calls=0;
 d.store.mine=async query=>{calls++;if(query.after)return {data:[{...receipt,trip_id:trip,created_at:'2025-01-01T00:00:00Z'}],error:null};return {data:Array.from({length:50},(_,n)=>({...receipt,trip_id:other,application_id:'44444444-4444-4444-4444-'+(100-n).toString(16).padStart(12,'0')})),error:null};};
 assert.equal(await recoverParticipation(c,A,trip,(input,principal)=>readParticipationRecovery(input,principal,d)),true);assert.equal(calls,2);
});
test('bounded incomplete history cannot unlock an uncertain initial request',async()=>{
 const c=await frozen(op,{status:'uncertain',message:'unknown'}),d=deps();let calls=0;
 d.store.mine=async query=>{calls++;const offset=query.after?parseInt(query.after.id.slice(-8),16):1000;return {data:Array.from({length:50},(_,n)=>({...receipt,trip_id:other,application_id:'44444444-4444-4444-4444-'+(offset-n-1).toString(16).padStart(12,'0')})),error:null};};
 assert.equal(await recoverParticipation(c,A,trip,(input,principal)=>readParticipationRecovery(input,principal,d)),false);
 assert.equal(calls,3);assert.equal(c.entry(A,trip).phase,'uncertain');
});
test('only complete absence can reconcile an initial request; absent withdrawal stays locked',async()=>{
 const c=await frozen();assert.equal(await recoverParticipation(c,A,trip,(input,principal)=>readParticipationRecovery(input,principal,deps([]))),true);
 const w=await frozen({action:'withdraw',tripId:trip,requestId:request});assert.equal(await recoverParticipation(w,A,trip,(input,principal)=>readParticipationRecovery(input,principal,deps([]))),false);
});
test('owner decisions recover via authorized owner history, not passenger history',async()=>{
 const c=await frozen({action:'approve',tripId:trip,requestId:request}),d=deps();let ownerCalls=0;
 d.store.mine=async()=>{throw Error('wrong history');};d.store.owner=async id=>{assert.equal(id,trip);ownerCalls++;return {data:[{...receipt,status:'approved'}],error:null};};
 assert.equal(await recoverParticipation(c,A,trip,(input,principal)=>readParticipationRecovery(input,principal,d)),true);assert.equal(ownerCalls,1);
});
test('authorization failure during recovery cannot release a retained operation',async()=>{
 const c=await frozen(),d=deps();d.getUser=async()=>null;
 assert.equal(await recoverParticipation(c,A,trip,(input,principal)=>readParticipationRecovery(input,principal,d)),false);assert.ok(c.entry(A,trip));
});
test('feature OFF prevents mutation callback and recovery RPC access',async()=>{
 const c=createParticipationController();let calls=0;
 assert.equal(await c.perform({...opts,enabled:false},async()=>{calls++;return success;}),null);assert.equal(calls,0);
 const d=deps();d.enabled=false;d.store.mine=async()=>{throw Error('must not query');};
 const result=await readParticipationRecovery({generation:crypto.randomUUID(),operation:op},A,d);assert.equal(result.status,'disabled');
});
test('unverified view and malformed namespace cannot submit; permission completion releases only its own scope',async()=>{
 const c=createParticipationController();assert.equal(await c.perform({...opts,ready:false},async()=>success),null);
 assert.equal(await c.perform({...opts,principal:'raw-user-id'},async()=>success),null);
 assert.equal(await c.perform({...opts,principal:A+'\n'},async()=>success),null);
 await c.perform(opts,async()=>({status:'permission',message:'请登录'}));assert.deepEqual(c.getSnapshot(A),[]);
});
test('invalid action result is uncertain rather than a stale pending lock or success',async()=>{
 const c=createParticipationController();await c.perform(opts,async()=>undefined);assert.equal(c.entry(A,trip).phase,'uncertain');
});
test('recovery input validation rejects identity claims and arbitrary actions',()=>{
 const input={generation:crypto.randomUUID(),operation:op};assert.ok(parseRecovery(input));
 for(const value of [{...input,principal:A},{...input,generation:'r2'},{...input,operation:{...op,ownerId:request}},{...input,operation:{...op,action:'cancel'}}])assert.equal(parseRecovery(value),null);
});
test('dashboard guidance preserves OFF wording and accurate ON guidance',()=>{
 assert.equal(participationGuidance(false),'加入、审批和私聊尚未开放。');assert.match(participationGuidance(true),/我的申请/);assert.match(participationGuidance(true),/管理同行申请/);
});
