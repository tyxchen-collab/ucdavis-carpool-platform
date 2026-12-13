import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  participationEnabled, participationUuid, parsePartySize, parseMutation, readParticipationForm,
  participationTimestamp, parseReceipt, parseMyRequest, parseCapacity, encodeParticipationCursor,
  parseHistoryQuery, parseHistoryRows, validHistoryQuery, mutateParticipation, loadParticipationHistory,
  loadParticipationCapacity, createParticipationGate, rpcFailure, participationError,
} from '../src/lib/participation.ts';

globalThis.fetch=()=>{throw Error('Offline test forbids network');};
const trip='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',request='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const user={id:'11111111-1111-4111-8111-111111111111',email:'synthetic@ucdavis.edu',email_confirmed_at:'2026-11-20T00:00:00Z'};
const receipt=(patch={})=>({application_id:request,party_size:2,status:'pending',created_at:'2026-11-21T10:00:00.123456+00:00',updated_at:'2026-11-21T10:00:00.123456+00:00',...patch});
const scope={kind:'mine'};
function setup(who=user,enabled=true) {
  const calls=[],auth=[];
  const ok=data=>({data,error:null});
  const store={
    request:async(...args)=>{calls.push(['request',...args]);return ok(receipt());},
    withdraw:async(...args)=>{calls.push(['withdraw',...args]);return ok(receipt({status:'withdrawn'}));},
    decide:async(...args)=>{calls.push(['decide',...args]);return ok(receipt({status:args[2]}));},
    capacity:async(...args)=>{calls.push(['capacity',...args]);return ok({trip_id:trip,recruitment_limit:3,approved_people:2,remaining_capacity:1});},
    mine:async(...args)=>{calls.push(['mine',...args]);return ok([{...receipt(),trip_id:trip}]);},
    owner:async(...args)=>{calls.push(['owner',...args]);return ok([receipt()]);},
  };
  return {calls,auth,store,deps:{enabled,getUser:async()=>{auth.push(1);return who;},store,now:()=>Date.parse('2026-11-21T12:00:00Z')}};
}
const input=action=>action==='request'?{tripId:trip,partySize:'2'}:{tripId:trip,requestId:request};

test('participation flag accepts exact true only; config example is off',()=>{
  for(const value of [undefined,'','false','TRUE','True','1',' true','true ',true,1])assert.equal(participationEnabled({DAVIS_PARTICIPATION_READY:value}),false);
  assert.equal(participationEnabled({}),false);assert.equal(participationEnabled({DAVIS_PARTICIPATION_READY:'true'}),true);
  const example=readFileSync(new URL('../.env.example',import.meta.url),'utf8');assert.match(example,/^DAVIS_PARTICIPATION_READY=false$/m);assert.doesNotMatch(example,/NEXT_PUBLIC_DAVIS_PARTICIPATION_READY=/);
});
test('UUID and party parsing rejects coercion, whitespace and fractional values',()=>{
  assert.equal(participationUuid(trip.toUpperCase()),trip);
  for(const value of [null,true,1,{},trip+'\n',' '+trip,'bad'])assert.equal(participationUuid(value),null);
  for(const value of [1,6,'1','6'])assert.equal(parsePartySize(value),Number(value));
  for(const value of [null,true,{},0,7,1.5,NaN,Infinity,'0','7','01','1.0','1e0',' 1','1\n','+1'])assert.equal(parsePartySize(value),null);
});
test('mutation inputs whitelist actions/fields and never accept identity claims',()=>{
  for(const action of ['request','withdraw','approve','reject'])assert.equal(parseMutation(action,input(action)).action,action);
  for(const action of [null,{},Object.create(null),'cancel','approved','constructor'])assert.equal(parseMutation(action,input('request')),null);
  for(const field of ['owner_id','user_id','status','decision','rpc','next','created_at'])assert.equal(parseMutation('request',{...input('request'),[field]:user.id}),null);
  assert.equal(parseMutation('approve',{tripId:trip,requestId:request,partySize:2}),null);
});
test('FormData rejects duplicate, File and protected inputs; ignores only React transport metadata',()=>{
  const f=new FormData();f.set('tripId',trip);f.set('partySize','2');f.set('$ACTION_REF_0','opaque');assert.deepEqual(readParticipationForm('request',f),input('request'));
  f.append('tripId',trip);assert.equal(readParticipationForm('request',f),null);f.delete('tripId');f.set('tripId',new File(['x'],'x'));assert.equal(readParticipationForm('request',f),null);
  f.set('tripId',trip);f.set('user_id',user.id);assert.equal(readParticipationForm('request',f),null);
});
test('disabled mutations and reads reject before auth or RPC work',async()=>{
  const s=setup(user,false);
  for(const action of ['request','withdraw','approve','reject'])assert.equal((await mutateParticipation(action,input(action),s.deps)).status,'disabled');
  assert.equal((await loadParticipationCapacity(trip,s.deps)).status,'disabled');
  for(const context of [scope,{kind:'owner',tripId:trip}])assert.equal((await loadParticipationHistory(context,{},s.deps)).status,'disabled');
  assert.equal(s.auth.length,0);assert.equal(s.calls.length,0);
});
test('invalid input never authenticates or calls RPC',async()=>{
  const s=setup();assert.equal((await mutateParticipation('request',{tripId:trip,partySize:0},s.deps)).status,'invalid');
  assert.equal((await loadParticipationHistory({kind:'owner',tripId:'bad'},{},s.deps)).status,'invalid');assert.equal(s.auth.length,0);assert.equal(s.calls.length,0);
});
test('current verified UC Davis identity is required on mutations and history',async()=>{
  for(const who of [null,{...user,id:'bad'},{...user,email:'x@example.invalid'},{...user,email:'x@sub.ucdavis.edu'},{...user,email_confirmed_at:undefined},{...user,is_anonymous:true},{...user,banned_until:'2099-01-01'},{...user,banned_until:'invalid'}]){
    const s=setup(who);for(const action of ['request','withdraw','approve','reject'])assert.equal((await mutateParticipation(action,input(action),s.deps)).status,'permission');
    assert.equal((await loadParticipationHistory(scope,{},s.deps)).status,'permission');assert.equal((await loadParticipationCapacity(trip,s.deps)).status,'permission');assert.equal(s.calls.length,0);
  }
  const s=setup();s.deps.getUser=async()=>{throw Error('secret auth outage');};const result=await mutateParticipation('request',input('request'),s.deps);assert.equal(result.status,'error');assert.doesNotMatch(JSON.stringify(result),/secret/);assert.equal(s.calls.length,0);
});
test('fresh auth is checked per invocation; caller does not supply a user ID',async()=>{
  const s=setup();assert.equal((await mutateParticipation('request',input('request'),s.deps)).status,'ok');s.deps.getUser=async()=>null;
  assert.equal((await mutateParticipation('withdraw',input('withdraw'),s.deps)).status,'permission');assert.deepEqual(s.calls,[['request',trip,2]]);
});
test('four actions map to fixed operations and validate returned identity/status',async()=>{
  const s=setup();for(const action of ['request','withdraw','approve','reject'])assert.equal((await mutateParticipation(action,input(action),s.deps)).status,'ok');
  assert.deepEqual(s.calls,[['request',trip,2],['withdraw',trip,request],['decide',trip,request,'approved'],['decide',trip,request,'rejected']]);
  for(const action of ['withdraw','approve','reject']){const bad=setup();bad.store[action==='withdraw'?'withdraw':'decide']=async()=>({data:receipt({application_id:trip,status:'approved'}),error:null});assert.equal((await mutateParticipation(action,input(action),bad.deps)).status,'uncertain');}
});
test('malformed or mismatched mutation response is never success and never retried',async()=>{
  for(const data of [null,[],receipt({email:'secret@example.invalid'}),receipt({party_size:3}),receipt({status:'withdrawn'}),receipt({created_at:'bad'})]){
    const s=setup();let calls=0;s.store.request=async()=>{calls++;return {data,error:null};};const result=await mutateParticipation('request',input('request'),s.deps);assert.equal(result.status,'uncertain');assert.equal(calls,1);assert.doesNotMatch(JSON.stringify(result),/secret@example/);
  }
});
test('RPC error mapping is private; auth, capacity, invalid input and conflicts differ from unknown outcome',async()=>{
  const expected={42501:'permission',23514:'conflict',23505:'conflict',22023:'invalid','22P02':'invalid',40001:'conflict','40P01':'conflict','55P03':'conflict',57014:'uncertain',PGRST301:'permission',PGRST202:'error'};
  for(const [code,status] of Object.entries(expected)){
    const s=setup();s.store.request=async()=>({data:null,error:rpcFailure({code,message:'secret database SQL detail',hint:'private'})});const result=await mutateParticipation('request',input('request'),s.deps);assert.equal(result.status,status);assert.doesNotMatch(JSON.stringify(result),/secret|private|SQL/);
  }
  assert.equal(participationError(rpcFailure({code:'unknown_secret'}),true).status,'uncertain');
  assert.deepEqual(rpcFailure(Object.assign(new Error('private SQL'),{code:'42501'})),{kind:'rpc',code:'42501'});
  assert.deepEqual(rpcFailure({get code(){throw Error('private');}}),{kind:'transport'});
});
test('timeouts/transport failures preserve explicit mutation uncertainty; read failure is not empty data',async()=>{
  for(const failure of [new DOMException('private','TimeoutError'),new Error('private')]){
    const s=setup();let calls=0;s.store.request=async()=>{calls++;throw failure;};assert.equal((await mutateParticipation('request',input('request'),s.deps)).status,'uncertain');assert.equal(calls,1);
  }
  const s=setup();s.store.mine=async()=>({data:null,error:{kind:'transport'}});assert.equal((await loadParticipationHistory(scope,{},s.deps)).status,'error');
});
test('receipts/capacity reject private fields, wrong types and impossible capacity',()=>{
  assert.ok(parseReceipt(receipt()));assert.ok(parseMyRequest({...receipt(),trip_id:trip}));
  for(const value of [receipt({user_id:user.id}),receipt({party_size:'2'}),receipt({status:'unknown'}),receipt({updated_at:null})])assert.equal(parseReceipt(value),null);
  assert.equal(parseMyRequest({...receipt(),trip_id:trip,profile:{secret:true}}),null);
  const capacity={trip_id:trip,recruitment_limit:3,approved_people:2,remaining_capacity:1};assert.ok(parseCapacity(capacity,trip));
  for(const patch of [{trip_id:request},{approved_people:4},{remaining_capacity:2},{recruitment_limit:'3'},{user_id:user.id}])assert.equal(parseCapacity({...capacity,...patch},trip),null);
});
test('cursor timestamps preserve six digits, validate calendars and refuse excess precision',()=>{
  for(const timestamp of ['2026-11-21T10:00:00.123456+00:00','2026-11-21T02:00:00.000001-08:00','2026-11-21T10:00:00Z'])assert.ok(participationTimestamp(timestamp));
  for(const timestamp of ['2026-02-30T10:00:00Z','0000-01-01T00:00:00Z','2026-11-21T10:00:00.1234567Z','2026-11-21T10:00:60Z','2026-11-21T10:00:00','2026-11-21T10:00:00Z\n','2026-11-21T10:00:00+16:00','2026-11-21T10:00:00+00:60'])assert.equal(participationTimestamp(timestamp),false);
  const position={createdAt:receipt().created_at,id:request};const cursor=encodeParticipationCursor(scope,position);assert.deepEqual(parseHistoryQuery(scope,{cursor,limit:'20'}),{after:position,limit:20});
});
test('passenger/owner cursors are independent and cannot cross trip scope',()=>{
  const position={createdAt:receipt().created_at,id:request},owner={kind:'owner',tripId:trip};const mine=encodeParticipationCursor(scope,position),owned=encodeParticipationCursor(owner,position);
  assert.equal(parseHistoryQuery(owner,{cursor:mine}),null);assert.equal(parseHistoryQuery(scope,{cursor:owned}),null);assert.equal(parseHistoryQuery({kind:'owner',tripId:request},{cursor:owned}),null);
  for(const limit of [0,101,'01','1.0',true,null,undefined])assert.equal(parseHistoryQuery(scope,{limit}),null);
  for(const cursor of [null,undefined,[],{},'',mine+'=',mine+'\n','*'.repeat(10),'a'.repeat(2049)])assert.equal(parseHistoryQuery(scope,{cursor}),null);
  assert.equal(parseHistoryQuery(scope,{before:position}),null);assert.equal(validHistoryQuery({after:{createdAt:'bad',id:request},limit:20}),false);
});
test('history order is exclusive and compares microseconds before UUID ties',()=>{
  const query={after:null,limit:20},a=receipt({created_at:'2026-11-21T10:00:00.123456Z'}),b=receipt({application_id:trip,created_at:'2026-11-21T10:00:00.123455Z'});
  assert.ok(parseHistoryRows([a,b],query,parseReceipt));assert.equal(parseHistoryRows([b,a],query,parseReceipt),null);assert.equal(parseHistoryRows([a,a],query,parseReceipt),null);
  assert.equal(parseHistoryRows([a],{after:{createdAt:a.created_at,id:a.application_id},limit:20},parseReceipt),null);
  assert.equal(parseHistoryRows([a,b],{after:null,limit:1},parseReceipt),null);
});
test('read workflows use safe projections and continuation without claiming complete history',async()=>{
  const s=setup();let result=await loadParticipationHistory(scope,{limit:1},s.deps);assert.equal(result.status,'ok');assert.ok(result.data.nextCursor);assert.equal(result.data.items[0].trip_id,trip);
  result=await loadParticipationHistory({kind:'owner',tripId:trip},{limit:1},s.deps);assert.equal(result.status,'ok');assert.equal(Object.hasOwn(result.data.items[0],'trip_id'),false);
  assert.equal((await loadParticipationCapacity(trip,s.deps)).status,'ok');
  s.store.owner=async()=>({data:[receipt({user_id:user.id})],error:null});assert.equal((await loadParticipationHistory({kind:'owner',tripId:trip},{},s.deps)).status,'error');
});
test('duplicate explicit calls preserve RPC identity; no synthetic client intent or local success fabrication',async()=>{
  const s=setup();const results=await Promise.all([mutateParticipation('request',input('request'),s.deps),mutateParticipation('request',input('request'),s.deps)]);
  assert.ok(results.every(r=>r.status==='ok'&&r.data.application_id===request));assert.deepEqual(s.calls,[['request',trip,2],['request',trip,2]]);
  s.store.request=async()=>({data:null,error:{kind:'rpc',code:'23505'}});assert.equal((await mutateParticipation('request',input('request'),s.deps)).status,'conflict');
});
test('closed-trip receipt/withdrawal/rejection semantics are delegated to the RPC without a browse gate',async()=>{
  const s=setup();s.store.request=async(...args)=>{s.calls.push(['request',...args]);return {data:receipt({status:'approved'}),error:null};};
  assert.equal((await mutateParticipation('request',input('request'),s.deps)).status,'ok');
  assert.equal((await mutateParticipation('withdraw',input('withdraw'),s.deps)).status,'ok');
  assert.equal((await mutateParticipation('reject',input('reject'),s.deps)).status,'ok');
  assert.ok(s.calls.every(c=>['request','withdraw','decide'].includes(c[0])));
  s.store.decide=async()=>({data:null,error:{kind:'rpc',code:'42501'}});
  assert.equal((await mutateParticipation('approve',input('approve'),s.deps)).status,'permission');
});
test('per-instance overlapping trip guard excludes competing actions but is not global',()=>{
  const a=createParticipationGate(),b=createParticipationGate();assert.ok(a.enter(trip));assert.equal(a.enter(trip.toUpperCase()),false);assert.ok(b.enter(trip));assert.equal(a.enter('bad'),false);a.leave(trip);assert.ok(a.enter(trip));
});
test('Server Actions have independent server-only OFF gate, session client and fixed exports (static boundary)',()=>{
  const source=readFileSync(new URL('../src/app/participation/actions.ts',import.meta.url),'utf8');assert.ok(source.startsWith("'use server';"));
  assert.ok(source.indexOf('if (!participationEnabled(process.env))')<source.indexOf('await createClient()'));
  for(const [name,action] of [['requestParticipation','request'],['withdrawParticipation','withdraw'],['approveParticipation','approve'],['rejectParticipation','reject']])assert.match(source,new RegExp(`export async function ${name}[^\\n]+execute\\('${action}',form,expectedPrincipal\\)`));
  assert.match(source,/client\.auth\.getUser\(\)/);assert.doesNotMatch(source,/\.from\(|service_role|sb_secret_|NEXT_PUBLIC_DAVIS_PARTICIPATION_READY/);
});
