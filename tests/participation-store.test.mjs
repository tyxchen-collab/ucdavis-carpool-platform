import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';

globalThis.fetch=()=>{throw Error('Offline tests forbid real network');};
const moduleUrl=new URL('../src/lib/participation-store.ts',import.meta.url).href;
// Unit tests simulate a server module only at this marker import. A separate
// process below verifies that the real marker still rejects ordinary imports.
const hook=registerHooks({resolve(specifier,context,next){
  return specifier==='server-only'&&context.parentURL===moduleUrl
    ? {url:'data:text/javascript,export{}',shortCircuit:true} : next(specifier,context);
}});
const {createParticipationStore,PARTICIPATION_TIMEOUT_MS}=await import(moduleUrl);
hook.deregister();
const trip='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',request='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const stamp='2026-11-21T10:00:00.123456+00:00';
const receipt=(patch={})=>({application_id:request,party_size:2,status:'pending',created_at:stamp,updated_at:stamp,...patch});
const query={after:null,limit:20};
function setup(handler) {
  const calls=[];
  const client=createClient('http://127.0.0.1:54321','offline-public-key',{
    auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},
    global:{fetch:async(url,options)=>{
      const request={url:new URL(url),method:options.method,body:JSON.parse(options.body),signal:options.signal};calls.push(request);
      const value=await handler(request);
      return value instanceof Response?value:new Response(JSON.stringify(value),{status:200,headers:{'Content-Type':'application/json'}});
    }},
  });
  return {store:createParticipationStore(client),calls};
}
const response=({url,body})=>{
  const name=url.pathname.split('/').at(-1);
  if(name==='trip_capacity_summary')return {trip_id:trip,recruitment_limit:3,approved_people:2,remaining_capacity:1};
  if(name==='my_trip_requests')return [{...receipt(),trip_id:trip}];
  if(name==='owner_trip_requests')return [receipt()];
  return receipt({status:name==='withdraw_trip_request'?'withdrawn':body.p_decision||'pending'});
};

test('all six RPCs use exact POST names/argument contracts with paired cursors and no identity claims',async()=>{
  const s=setup(response);
  const results=[await s.store.request(trip,2),await s.store.withdraw(trip,request),await s.store.decide(trip,request,'approved'),await s.store.decide(trip,request,'rejected'),await s.store.capacity(trip),await s.store.mine(query),await s.store.owner(trip,query)];
  assert.ok(results.every(r=>r.error===null));
  assert.deepEqual(s.calls.map(r=>[r.url.pathname,r.body]),[
    ['/rest/v1/rpc/request_trip_participation',{p_trip_id:trip,p_party_size:2}],
    ['/rest/v1/rpc/withdraw_trip_request',{p_trip_id:trip,p_request_id:request}],
    ['/rest/v1/rpc/decide_trip_request',{p_trip_id:trip,p_request_id:request,p_decision:'approved'}],
    ['/rest/v1/rpc/decide_trip_request',{p_trip_id:trip,p_request_id:request,p_decision:'rejected'}],
    ['/rest/v1/rpc/trip_capacity_summary',{p_trip_id:trip}],
    ['/rest/v1/rpc/my_trip_requests',{p_before_created_at:null,p_before_id:null,p_limit:20}],
    ['/rest/v1/rpc/owner_trip_requests',{p_trip_id:trip,p_before_created_at:null,p_before_id:null,p_limit:20}],
  ]);
  assert.ok(s.calls.every(r=>r.method==='POST'&&r.url.origin==='http://127.0.0.1:54321'&&r.signal instanceof AbortSignal));
});
test('adapter parameter names and return contracts match the reviewed migration offline',()=>{
  const sql=readFileSync(new URL('../supabase/migrations/20261121000100_phase_2_4a_participation.sql',import.meta.url),'utf8');
  const contracts={request_trip_participation:['p_trip_id','p_party_size'],withdraw_trip_request:['p_trip_id','p_request_id'],decide_trip_request:['p_trip_id','p_request_id','p_decision'],trip_capacity_summary:['p_trip_id'],owner_trip_requests:['p_trip_id','p_before_created_at','p_before_id','p_limit'],my_trip_requests:['p_before_created_at','p_before_id','p_limit']};
  for(const [name,args] of Object.entries(contracts)){
    const match=sql.match(new RegExp(`create function public\\.${name}\\(([^)]*)\\)\\s*returns (jsonb|table\\([^)]*\\))`));assert.ok(match,name);assert.deepEqual(match[1].split(',').map(arg=>arg.trim().split(/\s+/)[0]),args);
    if(!name.endsWith('_requests'))assert.equal(match[2],'jsonb');
    else assert.equal(match[2],`table(application_id uuid,${name==='my_trip_requests'?'trip_id uuid,':''}party_size smallint,status text,created_at timestamptz,updated_at timestamptz)`);
  }
});
test('SDK mutation/read errors never retry; transport is sanitized and unknown',async()=>{
  for(const operation of [s=>s.request(trip,2),s=>s.withdraw(trip,request),s=>s.decide(trip,request,'approved'),s=>s.capacity(trip),s=>s.mine(query),s=>s.owner(trip,query)]){
    const s=setup(()=>new Response(JSON.stringify({code:'offline_private_code',message:'SQL private detail',hint:'private'}),{status:503,headers:{'Content-Type':'application/json'}}));
    const result=await operation(s.store);assert.deepEqual(result,{data:null,error:{kind:'transport'}});assert.equal(s.calls.length,1);
  }
});
test('known RPC denial remains a safe code without SQL messages',async()=>{
  const s=setup(()=>new Response(JSON.stringify({code:'42501',message:'private applicant',details:'private'}),{status:403,headers:{'Content-Type':'application/json'}}));
  assert.deepEqual(await s.store.decide(trip,request,'approved'),{data:null,error:{kind:'rpc',code:'42501'}});assert.equal(s.calls.length,1);
});
test('adapter rejects malformed response shapes and protected fields on every projection',async()=>{
  for(const [operation,data] of [
    [s=>s.request(trip,2),receipt({user_id:'private'})],
    [s=>s.withdraw(trip,request),[receipt()]],
    [s=>s.capacity(trip),{trip_id:trip,recruitment_limit:2,approved_people:3,remaining_capacity:-1}],
    [s=>s.mine(query),[receipt()]],
    [s=>s.owner(trip,query),[{...receipt(),trip_id:trip}]],
  ]){
    const s=setup(()=>data);assert.deepEqual(await operation(s.store),{data:null,error:{kind:'invalid-response'}});
  }
});
test('invalid IDs, party sizes, decisions and raw query shapes never reach transport',async()=>{
  const s=setup(response);
  for(const operation of [()=>s.store.request('bad',2),()=>s.store.request(trip,'2'),()=>s.store.withdraw(trip,'bad'),()=>s.store.decide(trip,request,'pending'),()=>s.store.capacity('bad'),()=>s.store.mine({after:null,limit:101}),()=>s.store.owner(trip,{after:{id:request,createdAt:'bad'},limit:20})])assert.deepEqual(await operation(),{data:null,error:{kind:'rpc',code:'22023'}});
  assert.equal(s.calls.length,0);
});
test('history adapters preserve microseconds and reject inclusive/unsorted response pages',async()=>{
  const after={createdAt:stamp,id:request};const s=setup(()=>[]);
  assert.equal((await s.store.mine({after,limit:100})).error,null);assert.equal(s.calls[0].body.p_before_created_at,stamp);assert.equal(s.calls[0].body.p_before_id,request);
  const inclusive=setup(()=>[receipt()]);assert.equal((await inclusive.store.owner(trip,{after,limit:20})).error.kind,'invalid-response');
});
test('all RPC calls have bounded timeout; SDK abort is transport uncertainty without retries',async()=>{
  const timeouts=[];const original=AbortSignal.timeout;
  const spy=mock.method(AbortSignal,'timeout',milliseconds=>{timeouts.push(milliseconds);return original(milliseconds);});
  try {
    const s=setup(()=>{throw new DOMException('private timeout','TimeoutError');});
    assert.deepEqual(await s.store.request(trip,2),{data:null,error:{kind:'transport'}});assert.equal(s.calls.length,1);assert.deepEqual(timeouts,[15000]);assert.equal(PARTICIPATION_TIMEOUT_MS,15000);
  } finally {spy.mock.restore();}
});
test('production server-only boundary is intact and adapter contains no table/admin access',()=>{
  execFileSync(process.execPath,['--input-type=module','-e',`import(${JSON.stringify(moduleUrl)}).then(()=>process.exit(9)).catch(e=>process.exit(/Client Component|Server Component/.test(e.message)?0:2))`],{stdio:'pipe'});
  const text=readFileSync(new URL('../src/lib/participation-store.ts',import.meta.url),'utf8');assert.ok(text.startsWith("import 'server-only';"));assert.doesNotMatch(text,/\.from\(|auth\.admin|service_role|sb_secret_|process\.env/);assert.match(text,/\.retry\(false\)/);
});
