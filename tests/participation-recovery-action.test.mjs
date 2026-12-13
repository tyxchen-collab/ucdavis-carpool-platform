import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {createHash} from 'node:crypto';
// Actual Server Actions and pure read pipeline execute; only external framework,
// auth/client creation and transport boundaries are substituted. Never network.
globalThis.fetch=()=>{throw Error('Offline tests forbid network');};
const userA={id:'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',email:'test@ucdavis.edu',email_confirmed_at:'2026-01-01T00:00:00Z'};
const userB={...userA,id:'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'};
const scope=user=>createHash('sha256').update('davis-participation-v1:'+user.id).digest('hex');
const trip='11111111-1111-1111-1111-111111111111',id='33333333-3333-3333-3333-333333333333';
const row={application_id:id,party_size:2,status:'pending',created_at:'2026-01-01T00:00:00Z',updated_at:'2026-01-01T00:00:00Z'};
const boundary={enabled:false,user:userA,contextCalls:0,rpcCalls:0,mutationCalls:0};globalThis.__participationOffline=boundary;
const domain=new URL('../src/lib/participation.ts',import.meta.url).href;
const data=code=>'data:text/javascript,'+encodeURIComponent(code);
const contextModule=data(`export async function participationContext(){const s=globalThis.__participationOffline;s.contextCalls++;return s.context;}`);
const hook=registerHooks({resolve(specifier,context,next){
 if(specifier==='server-only')return {url:data('export{}'),shortCircuit:true};
 if(specifier==='@/lib/participation')return {url:data(`export * from ${JSON.stringify(domain)};export const participationEnabled=()=>globalThis.__participationOffline.enabled;`),shortCircuit:true};
 if(specifier==='@/lib/participation-page')return {url:contextModule,shortCircuit:true};
 if(specifier==='@/lib/participation-reconciliation')return {url:new URL('../src/lib/participation-reconciliation.ts',import.meta.url).href,shortCircuit:true};
 if(specifier==='@/lib/participation-principal')return {url:new URL('../src/lib/participation-principal.ts',import.meta.url).href,shortCircuit:true};
 if(specifier==='next/cache')return {url:data('export function revalidatePath(){}'),shortCircuit:true};
 if(specifier==='@/lib/supabase/server')return {url:data('export async function createClient(){return {auth:{getUser:async()=>({data:{user:globalThis.__participationOffline.user},error:null})}};}'),shortCircuit:true};
 if(specifier==='@/lib/participation-store')return {url:data('export function createParticipationStore(){return globalThis.__participationOffline.store;}'),shortCircuit:true};
 return next(specifier,context);
}});
const {reconcileParticipation}=await import('../src/app/participation/recovery.ts');
const {requestParticipation}=await import('../src/app/participation/actions.ts');
hook.deregister();
const input=()=>({generation:crypto.randomUUID(),operation:{action:'request',tripId:trip,partySize:2}});
function setup(){boundary.enabled=true;boundary.user=userA;boundary.contextCalls=0;boundary.rpcCalls=0;boundary.mutationCalls=0;
 const store={mine:async()=>{boundary.rpcCalls++;return {data:[{...row,trip_id:trip}],error:null};},request:async()=>{boundary.mutationCalls++;return {data:row,error:null};}};
 boundary.store=store;boundary.context={principal:scope(userA),deps:{enabled:true,getUser:async()=>boundary.user,store}};
}
test('actual recovery action is gated OFF before context/auth/RPC creation',async()=>{
 setup();boundary.enabled=false;const result=await reconcileParticipation(input(),scope(userA));assert.equal(result.status,'disabled');assert.equal(boundary.contextCalls,0);assert.equal(boundary.rpcCalls,0);
});
test('actual recovery action rejects a mismatching server-derived principal before history reads',async()=>{
 setup();const result=await reconcileParticipation(input(),scope(userB));assert.equal(result.status,'permission');assert.equal(boundary.rpcCalls,0);
});
test('actual recovery action echoes each distinct generation and executes fresh authorized reads',async()=>{
 setup();const first=input(),second=input();const a=await reconcileParticipation(first,scope(userA)),b=await reconcileParticipation(second,scope(userA));
 assert.equal(a.status,'ok');assert.equal(b.status,'ok');assert.equal(a.generation,first.generation);assert.equal(b.generation,second.generation);assert.equal(a.principal,scope(userA));assert.equal(boundary.rpcCalls,2);assert.equal(boundary.contextCalls,2);assert.equal(boundary.mutationCalls,0);
});
test('actual mutation action denies stale account scope but uses the current eligible session for matching scope',async()=>{
 setup();boundary.user=userB;const form=new FormData();form.set('tripId',trip);form.set('partySize','2');
 assert.equal((await requestParticipation({status:'idle',message:''},form,scope(userA))).status,'permission');assert.equal(boundary.mutationCalls,0);
 assert.equal((await requestParticipation({status:'idle',message:''},form,scope(userB))).status,'ok');assert.equal(boundary.mutationCalls,1);
});
test('actual recovery action rejects identity claims in its read input',async()=>{
 setup();const result=await reconcileParticipation({...input(),userId:userA.id},scope(userA));assert.equal(result.status,'invalid');assert.equal(boundary.contextCalls,0);
});
