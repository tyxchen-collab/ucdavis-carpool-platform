import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createClient } from '@supabase/supabase-js';
import { validateTripInput, readTripFormData, isPublicationId, createSubmissionGate, tripFormValues } from '../src/lib/trip-input.ts';
import { publishTripIntent, matchesPublication, tripInsert, ownedReceipt } from '../src/lib/trip-publishing.ts';
import { createTripStore } from '../src/lib/trip-store.ts';
globalThis.fetch=()=>{throw new Error('Offline tests forbid live network requests');};
const now=Date.parse('2027-01-01T00:00:00Z');
const owner='11111111-1111-4111-8111-111111111111',other='22222222-2222-4222-8222-222222222222',id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const user={id:owner,email:'student@ucdavis.edu',email_confirmed_at:'2026-11-20T00:00:00Z'};
const raw={from:' Davis ',to:' SFO Airport ',date:'2027-05-20',time:'10:00',flexibility:'30',traveling:'1',seats:'2',luggageType:'none',luggageQuantity:'0',name:'预览同学',note:'  测试说明  ',ack:'on',publishAck:'on',intentId:id};
function parsed(changes={}){const result=validateTripInput({...raw,...changes},{now});assert.equal(result.ok,true);return result;}
function setup(who=user){
 const rows=new Map(),calls={find:0,insert:0,payloads:[],owners:[]};
 const store={
  async findOwned(key,ownerId){calls.find++;calls.owners.push(ownerId);const row=rows.get(key);return {data:row?.owner_id===ownerId?structuredClone(row):null,error:null};},
  async insert(input){calls.insert++;calls.payloads.push(structuredClone(input));if(rows.has(input.id))return {data:null,error:{code:'23505'}};const row={...input,owner_id:who.id,status:'active',departure_time:input.departure_time+':00'};rows.set(input.id,row);return {data:structuredClone(row),error:null};},
 };
 return {rows,calls,store,deps:{getUser:async()=>who,store,now:()=>now}};
}
const publish=(state,changes={})=>publishTripIntent({...raw,...changes},state.deps);
test('form fields map to normalized trip columns; preview name is separate',()=>{
 const result=parsed();assert.equal(result.value.origin,'Davis');assert.equal(result.value.notes,'测试说明');assert.equal(result.previewName,'预览同学');
 assert.equal(result.value.additional_companions_requested,2);assert.equal(result.value.existing_traveler_count,1);
 assert.deepEqual(Object.keys(tripInsert(id,result.value)).sort(),['id',...Object.keys(result.value)].sort());
 for(const key of ['owner_id','status','created_at','updated_at','name','ack','availableSeats'])assert.equal(Object.hasOwn(tripInsert(id,result.value),key),false);
});
test('endpoint normalization and PostgreSQL character bounds',()=>{
 assert.equal(validateTripInput({...raw,from:' Davis  Campus ',to:'davis Campus'},{now}).ok,false);
 for(const patch of [{from:''},{to:'字'.repeat(121)},{note:'字'.repeat(501)},{name:'字'.repeat(31)}])assert.equal(validateTripInput({...raw,...patch},{now}).ok,false);
 assert.equal(parsed({from:'😀'.repeat(120),name:'😀'.repeat(30),note:'😀'.repeat(500)}).value.origin.length,240);
});
test('invalid calendar dates and years are rejected, leap dates supported',()=>{
 for(const date of ['2027-02-29','2028-02-30','0000-01-01','10000-01-01','2027-13-01','2027-1-01','bad'])assert.equal(validateTripInput({...raw,date},{now}).ok,false);
 parsed({date:'2028-02-29'});
});
test('minute precision and strict integer ranges are enforced',()=>{
 for(const time of ['24:00','10:00:00','10:00:01','10:00:00.1','9:00','25:00'])assert.equal(validateTripInput({...raw,time},{now}).ok,false);
 for(const [field,values]of Object.entries({traveling:['','0','7','1.5','1e0','0x1'],seats:['0','7','NaN','Infinity'],flexibility:['0','20','3e1'],luggageQuantity:['','-1','13','1.0']}))for(const value of values)assert.equal(validateTripInput({...raw,[field]:value},{now}).ok,false);
 parsed({traveling:'6',seats:'6'}); // Recruitment is not total vehicle seating.
});
test('all exact luggage codes and consistency constraints',()=>{
 for(const luggageType of ['backpack','carryOn','checked','mixed','other']){parsed({luggageType,luggageQuantity:'1'});assert.equal(validateTripInput({...raw,luggageType,luggageQuantity:'0'},{now}).ok,false);}
 for(const patch of [{luggageType:'carryon',luggageQuantity:'1'},{luggageType:'constructor'},{luggageQuantity:'1'}])assert.equal(validateTripInput({...raw,...patch},{now}).ok,false);
});
test('Los Angeles conversion uses actual winter/summer offsets and rejects past instants',()=>{
 assert.equal(parsed({date:'2027-01-20'}).departureMillis,Date.parse('2027-01-20T18:00:00Z'));
 assert.equal(parsed({date:'2027-07-20'}).departureMillis,Date.parse('2027-07-20T17:00:00Z'));
 const same=parsed().departureMillis;assert.equal(validateTripInput(raw,{now:same}).ok,false);assert.equal(validateTripInput(raw,{now:same-1}).ok,true);
});
test('spring-forward gaps and fall-back repeated times rejected; boundaries remain valid',()=>{
 for(const patch of [{date:'2027-03-14',time:'02:30'},{date:'2027-11-07',time:'01:30'}]){const result=validateTripInput({...raw,...patch},{now});assert.equal(result.ok,false);assert.match(result.errors.time,/夏令时/);}
 for(const patch of [{date:'2027-03-14',time:'01:59'},{date:'2027-03-14',time:'03:00'},{date:'2027-11-07',time:'00:59'},{date:'2027-11-07',time:'02:00'}])parsed(patch);
});
test('FormData allowlist rejects duplicate/File values and ignores ownership/state fields',()=>{
 const form=new FormData();for(const [key,value]of Object.entries(raw))form.set(key,value);form.set('owner_id',other);form.set('status','completed');
 const read=readTripFormData(form);assert.equal(Object.hasOwn(read,'owner_id'),false);assert.equal(Object.hasOwn(read,'status'),false);
 form.append('from','another');assert.equal(validateTripInput(readTripFormData(form),{now}).ok,false);
 form.delete('from');form.set('from',new Blob(['Davis']),'from.txt');assert.equal(validateTripInput(readTripFormData(form),{now}).ok,false);
});
test('UUID scope, round-trip snapshots and overlapping-submit guard',()=>{
 assert.ok(isPublicationId(id));for(const value of ['preview','//evil.test','00000000-0000-0000-0000-000000000000',null])assert.equal(isPublicationId(value),false);
 const value=parsed();assert.deepEqual(parsed(tripFormValues(value.value,value.previewName,id)).value,value.value);
 const gate=createSubmissionGate();assert.ok(gate.enter());assert.equal(gate.enter(),false);gate.leave();assert.ok(gate.enter());
});
test('authenticated publish inserts exactly the allowlist and uses trusted session identity',async()=>{
 const s=setup();const result=await publish(s,{owner_id:other,status:'completed',created_at:'evil'});assert.deepEqual(result,{status:'published',id});assert.equal(s.calls.insert,1);assert.ok(s.calls.owners.every(v=>v===owner));assert.equal(s.rows.get(id).owner_id,owner);
 assert.equal(Object.hasOwn(s.calls.payloads[0],'owner_id'),false);assert.equal(Object.hasOwn(s.calls.payloads[0],'status'),false);assert.equal(Object.hasOwn(s.calls.payloads[0],'name'),false);
});
test('missing, unverified, non-university, anonymous and banned sessions cannot query or insert',async()=>{
 for(const who of [null,{...user,email_confirmed_at:undefined},{...user,email:'outsider@example.invalid'},{...user,is_anonymous:true},{...user,banned_until:'2099-01-01'}]){const s=setup(who);assert.equal((await publish(s)).status,'permission');assert.equal(s.calls.find,0);assert.equal(s.calls.insert,0);}
 const s=setup();s.deps.getUser=async()=>{throw Error('private auth detail');};assert.equal((await publish(s)).status,'permission');assert.equal(s.calls.find,0);
});
test('server independently validates payload and publication acknowledgement before persistence',async()=>{
 for(const changes of [{from:''},{date:'2027-03-14',time:'02:30'},{ack:''},{publishAck:''},{intentId:'arbitrary'},{luggageType:'checked',luggageQuantity:'0'}]){const s=setup();assert.equal((await publish(s,changes)).status,'invalid');assert.equal(s.calls.insert,0);}
});
test('new past departures rejected, but matching already-committed retries remain recoverable',async()=>{
 const s=setup();s.deps.now=()=>Date.parse('2028-01-01');assert.equal((await publish(s)).status,'invalid');assert.equal(s.calls.insert,0);
 const valid=setup();await publish(valid);valid.deps.now=()=>Date.parse('2028-01-01');assert.equal((await publish(valid)).status,'published');assert.equal(valid.calls.insert,1);
});
test('unchanged normalized retries return the same receipt without a second INSERT',async()=>{
 const s=setup();await publish(s);assert.deepEqual(await publish(s,{from:'Davis',note:'测试说明'}),{status:'published',id});assert.equal(s.calls.insert,1);assert.equal(s.rows.size,1);
});
test('every stored payload mismatch rejects an existing UUID, without overwriting',async()=>{
 const edits={from:'Sacramento',to:'SMF',date:'2027-05-21',time:'11:00',flexibility:'60',traveling:'2',seats:'3',luggageType:'other',luggageQuantity:'2',note:'different'};
 for(const [field,value]of Object.entries(edits)){const s=setup();await publish(s);let patch={[field]:value};if(field==='luggageType')patch.luggageQuantity='1';if(field==='luggageQuantity')patch.luggageType='other';assert.equal((await publish(s,patch)).status,'error');assert.equal(s.calls.insert,1);}
});
test('foreign-owner rows and arbitrary UUID conflicts never become publication success',async()=>{
 const s=setup();await publish(s);s.rows.get(id).owner_id=other;const result=await publish(s);assert.equal(result.status,'error');assert.equal(s.rows.size,1);assert.equal(s.rows.get(id).owner_id,other);
 const malicious=setup();malicious.store.findOwned=async()=>({data:{...tripInsert(id,parsed().value),owner_id:other,status:'active'},error:null});assert.equal((await publish(malicious)).status,'error');assert.equal(malicious.calls.insert,0);
});
test('two simultaneous calls converge on one primary-key row and the same receipt',async()=>{
 const s=setup();let firstReads=0;const original=s.store.findOwned;let release;const barrier=new Promise(r=>release=r);
 s.store.findOwned=async(...args)=>{if(++firstReads<=2){const result=await original(...args);if(firstReads===2)release();await barrier;return result;}return original(...args);};
 const results=await Promise.all([publish(s),publish(s)]);assert.ok(results.every(r=>r.status==='published'&&r.id===id));assert.equal(s.rows.size,1);assert.equal(s.calls.insert,2); // One INSERT per explicit call, not automatic retries.
});
test('committed INSERT with lost response is reconciled read-only without another INSERT',async()=>{
 const s=setup();const insert=s.store.insert;s.store.insert=async input=>{await insert(input);throw Error('network details with secret');};assert.deepEqual(await publish(s),{status:'published',id});assert.equal(s.calls.insert,1);assert.equal(s.rows.size,1);
});
test('uncertain uncommitted transport failure is not retried automatically; manual retry keeps UUID',async()=>{
 const s=setup();const insert=s.store.insert;s.store.insert=async()=>{s.calls.insert++;throw Error('unknown transport');};const result=await publish(s);assert.equal(result.status,'uncertain');assert.equal(s.calls.insert,1);assert.equal(s.rows.size,0);
 s.store.insert=insert;assert.deepEqual(await publish(s),{status:'published',id});assert.equal(s.calls.insert,2);assert.equal(s.rows.size,1);
});
test('permission/check failures map to Chinese errors without exposing database details',async()=>{
 for(const [code,status]of [['42501','permission'],['23514','invalid']]){const s=setup();s.store.insert=async()=>{s.calls.insert++;return {data:null,error:{code,message:'secret SQL detail'}};};const result=await publish(s);assert.equal(result.status,status);assert.ok(!JSON.stringify(result).includes('secret'));assert.equal(s.calls.insert,1);}
});
test('failed lookup prevents insertion; failed reconciliation remains inconclusive',async()=>{
 const s=setup();s.store.findOwned=async()=>({data:null,error:{code:'network'}});assert.equal((await publish(s)).status,'error');assert.equal(s.calls.insert,0);
 const s2=setup();let reads=0;s2.store.findOwned=async()=>{if(++reads>1)throw Error('private');return {data:null,error:null};};s2.store.insert=async()=>({data:null,error:{code:'23505'}});assert.equal((await publish(s2)).status,'uncertain');
});
test('receipt guard and payload matching require owner, UUID and exact minute precision',()=>{
 const row={...tripInsert(id,parsed().value),owner_id:owner,status:'active'};assert.equal(ownedReceipt(row,other),null);assert.equal(ownedReceipt({...row,id:'bad'},owner),null);assert.equal(ownedReceipt({...row,status:'bad'},owner),null);
 assert.ok(ownedReceipt({...row,status:'cancelled'},owner));assert.ok(matchesPublication({...row,departure_time:'10:00:00'},id,owner,parsed().value));assert.equal(matchesPublication({...row,departure_time:'10:00:01'},id,owner,parsed().value),false);
});
test('real Supabase store adapter disables POST retries and sends only allowlisted fields (mock transport)',async()=>{
 let calls=0,body;
 const client=createClient('http://127.0.0.1:54321','offline-public-key',{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},global:{fetch:async(_url,options)=>{calls++;body=JSON.parse(options.body);return new Response(JSON.stringify({code:'offline_error',message:'offline'}),{status:503,headers:{'Content-Type':'application/json'}});}}});
 const result=await createTripStore(client).insert(tripInsert(id,parsed().value));assert.ok(result.error);assert.equal(calls,1);assert.equal(body.id,id);for(const key of ['owner_id','status','created_at','name'])assert.equal(Object.hasOwn(body,key),false);
});
test('real store adapter scopes receipt reads to exact owner/id and disables GET retries (mock transport)',async()=>{
 let calls=0,requested;
 const client=createClient('http://127.0.0.1:54321','offline-public-key',{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},global:{fetch:async url=>{calls++;requested=new URL(url);return new Response(JSON.stringify({code:'offline_error',message:'offline'}),{status:503,headers:{'Content-Type':'application/json'}});}}});
 await createTripStore(client).findOwned(id,owner);assert.equal(calls,1);assert.equal(requested.searchParams.get('id'),'eq.'+id);assert.equal(requested.searchParams.get('owner_id'),'eq.'+owner);assert.equal(requested.pathname,'/rest/v1/trips');
});
