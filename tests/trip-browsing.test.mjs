import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createClient} from '@supabase/supabase-js';
import {parseBrowseQuery,encodeCursor,browseHref,literalContains,departureInstant,visibleTrip,tripView,ownerLabel,listRealTrips,getRealTrip,validTripUuid,PAGE_SIZE,BATCH_SIZE,MAX_BATCHES} from '../src/lib/trip-browsing.ts';
import {createBrowseStore,BROWSE_COLUMNS} from '../src/lib/trip-browse-store.ts';
import {safeNext} from '../src/lib/auth-policy.ts';
globalThis.fetch=()=>{throw Error('Offline browsing tests forbid network requests');};
const now=Date.parse('2027-01-01T00:00:00Z');
const uuid=n=>`00000000-0000-4000-8000-${n.toString(16).padStart(12,'0')}`;
const user={id:uuid(999),email:'offline@ucdavis.edu',email_confirmed_at:'2026-11-20T00:00:00Z'};
const row=(n=1,patch={})=>({id:uuid(n),owner_id:user.id,origin:'Davis',destination:'SFO Airport',departure_date:'2027-05-20',departure_time:'10:00:00',status:'active',time_flexibility_minutes:30,existing_traveler_count:1,additional_companions_requested:2,luggage_type:'none',luggage_quantity:0,notes:'',...patch});
const query=(params={})=>{const parsed=parseBrowseQuery(params);assert.ok(parsed.ok);return parsed.value;};
const key=r=>[r.departure_date,r.departure_time.slice(0,5),r.id].join('|');
function memory(rows){const calls=[];return {calls,async batch(filters,after,earliestDate,limit){calls.push({filters,after,earliestDate,limit});return rows.filter(r=>r.status==='active'&&r.departure_date>=earliestDate&&(!filters.date||r.departure_date===filters.date)&&r.origin.toLowerCase().includes(filters.from.toLowerCase())&&r.destination.toLowerCase().includes(filters.to.toLowerCase())&&(!after||key(r)>[after.date,after.time,after.id].join('|'))).sort((a,b)=>key(a).localeCompare(key(b))).slice(0,limit);},async detail(id){calls.push({id});return rows.find(r=>r.id===id)||null;}};}
const encoded=data=>Buffer.from(JSON.stringify(data)).toString('base64url');

test('browse filters normalize text, accept real calendar dates and bound lengths',()=>{
 assert.deepEqual(query({from:' Davis   Campus ',to:' SFO ',date:'2028-02-29'}).filters,{from:'Davis Campus',to:'SFO',date:'2028-02-29'});
 assert.ok(parseBrowseQuery({from:'字'.repeat(120)}).ok);
 for(const params of [{from:'字'.repeat(121)},{to:'x\0'},{date:'2027-02-29'},{date:'0000-01-01'},{date:'2027-1-01'},{date:'10000-01-01'}])assert.equal(parseBrowseQuery(params).ok,false);
});
test('ambiguous query parameters and unsupported controls fail closed',()=>{
 for(const params of [{from:['Davis','SF']},{date:['2027-01-01']},{cursor:[]},{owner_id:user.id},{status:'cancelled'},{time:'10:00'},{from:undefined}])assert.equal(parseBrowseQuery(params).ok,false);
});
test('cursor roundtrip binds version, exact normalized filters and tuple',()=>{
 const q=query({from:'Davis',to:'SFO'}),position={date:'2027-05-20',time:'10:00',id:uuid(12)};
 const cursor=encodeCursor(position,q.filters);assert.deepEqual(query({from:' Davis ',to:'SFO',cursor}).after,position);
 assert.equal(parseBrowseQuery({from:'Sacramento',to:'SFO',cursor}).ok,false);
 assert.equal(parseBrowseQuery({from:'Davis',to:'SFO',date:'2027-05-20',cursor}).ok,false);
});
test('malformed cursors, injected tuples and control characters are rejected',()=>{
 const base={v:1,filters:JSON.stringify(['','','']),date:'2027-05-20',time:'10:00',id:uuid(1)};
 for(const data of [null,[],{...base,v:2},{...base,id:'x),status.eq.cancelled'},{...base,id:uuid(1)+'\n'},{...base,date:'2027-02-30'},{...base,time:'24:00'},{...base,time:'10:00\n'},{...base,time:'10:00:00'},{...base,extra:true}])assert.equal(parseBrowseQuery({cursor:encoded(data)}).ok,false);
 for(const cursor of ['', '!!!', 'e30=', 'a'.repeat(4097)])assert.equal(parseBrowseQuery({cursor}).ok,false);
});
test('pagination links preserve all active filters without accepting a redirect',()=>{
 const filters={from:'Davis & 校园',to:'SFO / Airport',date:'2027-05-20'};
 const href=browseHref(filters,'cursor-token');const u=new URL(href,'http://127.0.0.1:3000');assert.equal(u.pathname,'/trips');for(const [k,v]of Object.entries(filters))assert.equal(u.searchParams.get(k),v);assert.equal(u.searchParams.get('cursor'),'cursor-token');assert.equal(browseHref({from:'',to:'',date:''}),'/trips');
});
test('literal substring pattern treats wildcard and regex punctuation as text',()=>{
 for(const text of ['davis','100%_','a*b','[x](a)|.*','\\','***=','a,b"'])assert.equal(literalContains(text),'***='+text);
});
test('California wall time resolves winter and summer to correct instants',()=>{
 assert.equal(departureInstant(row(1,{departure_date:'2027-01-15'})),Date.parse('2027-01-15T18:00:00Z'));
 assert.equal(departureInstant(row()),Date.parse('2027-05-20T17:00:00Z'));
 assert.equal(tripView(row(),user.id).departure_time,'10:00');
});
test('DST gaps and folds and invalid database time precision are excluded',()=>{
 for(const patch of [{departure_date:'2027-03-14',departure_time:'02:30:00'},{departure_date:'2027-11-07',departure_time:'01:30:00'},{departure_date:'2027-02-30'},{departure_time:'24:00:00'},{departure_time:'10:00:01'},{departure_time:'10:00:00\n'}])assert.equal(departureInstant(row(1,patch)),null);
 assert.notEqual(departureInstant(row(1,{departure_date:'2027-11-07',departure_time:'02:30:00'})),null);
});
test('future boundary is strictly greater, including owner trips',()=>{
 const instant=departureInstant(row());assert.ok(visibleTrip(row(),instant-1));assert.equal(visibleTrip(row(),instant),false);assert.equal(visibleTrip(row(),instant+1),false);
 for(const status of ['cancelled','completed'])assert.equal(visibleTrip(row(1,{status}),now),false);
});
test('UI model exposes only required fields and boolean ownership, never private extras',()=>{
 const view=tripView(row(1,{email:'private@example.invalid',profile:{bio:'secret'},participants:[user.id],created_at:'private'}),user.id);
 for(const field of ['owner_id','email','profile','participants','created_at','status'])assert.equal(Object.hasOwn(view,field),false);
 assert.equal(ownerLabel(view),'我的行程');assert.equal(ownerLabel(tripView(row(1,{owner_id:uuid(998)}),user.id)),'同行发起人');assert.equal(view.additional_companions_requested,2);
});
test('ineligible users never issue listing or detail queries',async()=>{
 for(const invalid of [null,{...user,email_confirmed_at:undefined},{...user,email:'x@example.invalid'},{...user,is_anonymous:true},{...user,banned_until:'2099-01-01'}]){const s=memory([row()]);assert.equal((await listRealTrips(s,invalid,query(),now)).status,'permission');assert.equal((await getRealTrip(s,invalid,uuid(1),now)).status,'permission');assert.equal(s.calls.length,0);}
});
test('listing filters substrings and exact dates without location-alias matching',async()=>{
 const s=memory([row(1),row(2,{origin:'DAVIS Campus'}),row(3,{origin:'戴维斯'}),row(4,{departure_date:'2027-05-21'}),row(5,{destination:'旧金山国际机场'})]);
 const result=await listRealTrips(s,user,query({from:'dav',to:'sfo',date:'2027-05-20'}),now);assert.equal(result.status,'ok');assert.deepEqual(result.trips.map(t=>t.id),[uuid(1),uuid(2)]);
});
test('listing excludes owner and other-owner cancelled, completed and departed rows',async()=>{
 const s=memory([row(1),row(2,{status:'cancelled'}),row(3,{status:'completed'}),row(4,{departure_date:'2026-12-31',departure_time:'15:59:00'}),row(5,{owner_id:uuid(998),departure_date:'2020-01-01'})]);
 const result=await listRealTrips(s,user,query(),now);assert.deepEqual(result.trips.map(t=>t.id),[uuid(1)]);assert.equal(s.calls[0].earliestDate,'2026-12-31');
});
test('keyset pages use date, time and UUID ties without missing lookahead rows',async()=>{
 const rows=Array.from({length:45},(_,i)=>row(i+1)).reverse(),s=memory(rows);let q=query({from:'Davis'}),seen=[];
 for(let page=0;page<3;page++){const result=await listRealTrips(s,user,q,now);assert.equal(result.status,'ok');assert.equal(result.trips.length,page<2?PAGE_SIZE:5);seen.push(...result.trips.map(t=>t.id));if(result.next)q=query({from:'Davis',cursor:result.next});else assert.equal(page,2);}
 assert.deepEqual(seen,Array.from({length:45},(_,i)=>uuid(i+1)));assert.equal(new Set(seen).size,45);
});
test('pagination respects departures before UUID ordering',async()=>{
 const rows=[row(1,{departure_time:'11:00:00'}),row(2,{departure_date:'2027-05-21'}),row(3,{departure_time:'09:00:00'})];
 const result=await listRealTrips(memory(rows),user,query(),now);assert.deepEqual(result.trips.map(t=>t.id),[uuid(3),uuid(1),uuid(2)]);
});
test('bounded batches fill the page after excluding ambiguous local times',async()=>{
 const bad=Array.from({length:40},(_,i)=>row(i+1,{departure_date:'2027-11-07',departure_time:'01:30:00'}));const good=Array.from({length:25},(_,i)=>row(i+100,{departure_date:'2027-11-07',departure_time:'02:30:00'}));const s=memory([...bad,...good]);
 const result=await listRealTrips(s,user,query(),now);assert.equal(result.trips.length,20);assert.equal(s.calls.length,2);assert.equal(result.scanLimited,false);const next=await listRealTrips(s,user,query({cursor:result.next}),now);assert.equal(next.trips.length,5);
});
test('scan budget returns an advancing continuation even if the page is empty',async()=>{
 const bad=Array.from({length:MAX_BATCHES*BATCH_SIZE},(_,i)=>row(i+1,{departure_date:'2027-11-07',departure_time:'01:30:00'}));const s=memory([...bad,row(9999,{departure_date:'2027-11-07',departure_time:'02:30:00'})]);
 const result=await listRealTrips(s,user,query(),now);assert.equal(s.calls.length,MAX_BATCHES);assert.equal(result.trips.length,0);assert.equal(result.scanLimited,true);assert.ok(result.next);const next=await listRealTrips(s,user,query({cursor:result.next}),now);assert.deepEqual(next.trips.map(t=>t.id),[uuid(9999)]);
});
test('empty results have no cursor; database failures suppress provider details',async()=>{
 assert.deepEqual(await listRealTrips(memory([]),user,query(),now),{status:'ok',trips:[],next:null,scanLimited:false});
 const s={batch:async()=>{throw Error('secret database details');},detail:async()=>{throw Error('secret');}};
 const result=await listRealTrips(s,user,query(),now);assert.equal(result.status,'error');assert.ok(!JSON.stringify(result).includes('secret'));assert.deepEqual(await getRealTrip(s,user,uuid(1),now),{status:'error'});
});
test('details return one neutral unavailable result for absent, inaccessible or closed trips',async()=>{
 for(const rows of [[],[row(1,{status:'cancelled'})],[row(1,{status:'completed'})],[row(1,{departure_date:'2020-01-01'})],[row(1,{departure_date:'2027-11-07',departure_time:'01:30:00'})]])assert.deepEqual(await getRealTrip(memory(rows),user,uuid(1),now),{status:'unavailable'});
 const inaccessible={...memory([]),detail:async()=>null};assert.deepEqual(await getRealTrip(inaccessible,user,uuid(1),now),{status:'unavailable'});
});
test('detail UUID validation happens before querying, and result ID must match',async()=>{
 const s=memory([row()]);for(const id of ['1','test-foo',uuid(1)+'\n','https://evil.invalid']){assert.equal(validTripUuid(id),false);assert.deepEqual(await getRealTrip(s,user,id,now),{status:'unavailable'});}assert.equal(s.calls.length,0);
 const dishonest={...s,detail:async()=>row(2)};assert.deepEqual(await getRealTrip(dishonest,user,uuid(1),now),{status:'unavailable'});
 assert.equal((await getRealTrip(s,user,uuid(1).toUpperCase(),now)).status,'ok');
});
test('browse route return allowlist rejects queries, fragments and encodings',()=>{
 for(const path of ['/trips',`/trips/${uuid(1)}`,'/trips/new','/dashboard','/profile'])assert.equal(safeNext(path),path);
 for(const path of [`/trips/${uuid(1)}\n`,`/trips/${uuid(1)}?next=https://evil.invalid`,'/trips?from=Davis','/trips#x','/demo/trips','//evil.invalid','/trips/%2f%2fevil','/trips/1'])assert.equal(safeNext(path),'/dashboard');
});
function sdk(fetcher){return createBrowseStore(createClient('http://127.0.0.1:54321','offline-public-key',{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},global:{fetch:fetcher}}));}
test('actual SDK listing GET selects only trip columns and serializes literal filters and tuple ordering',async()=>{
 let requested,method;const s=sdk(async(url,options)=>{requested=new URL(url);method=options.method;return new Response('[]',{headers:{'Content-Type':'application/json'}});});
 const filters={from:'A*_%\\(x),"',to:'SFO',date:'2027-05-20'},after={date:'2027-05-20',time:'10:00',id:uuid(1)};await s.batch(filters,after,'2026-12-31',40);
 assert.equal(method,'GET');assert.equal(requested.pathname,'/rest/v1/trips');assert.equal(requested.searchParams.get('select'),BROWSE_COLUMNS);assert.equal(requested.searchParams.get('status'),'eq.active');assert.equal(requested.searchParams.get('origin'),'imatch.'+literalContains(filters.from));assert.equal(requested.searchParams.get('destination'),'imatch.***=SFO');assert.deepEqual(requested.searchParams.getAll('departure_date'),['gte.2026-12-31','eq.2027-05-20']);assert.equal(requested.searchParams.get('order'),'departure_date.asc,departure_time.asc,id.asc');assert.equal(requested.searchParams.get('limit'),'40');assert.equal(requested.searchParams.get('or'),`(departure_date.gt.${after.date},and(departure_date.eq.${after.date},departure_time.gt.${after.time}),and(departure_date.eq.${after.date},departure_time.eq.${after.time},id.gt.${after.id}))`);
 for(const forbidden of ['profiles','auth.users','trip_participants','created_at','updated_at','*'])assert.ok(!BROWSE_COLUMNS.includes(forbidden));
});
test('actual SDK detail GET scopes exact UUID and active status without joins',async()=>{
 let requested;const s=sdk(async url=>{requested=new URL(url);return new Response('null',{headers:{'Content-Type':'application/json'}});});await s.detail(uuid(1));assert.equal(requested.searchParams.get('id'),'eq.'+uuid(1));assert.equal(requested.searchParams.get('status'),'eq.active');assert.equal(requested.searchParams.get('select'),BROWSE_COLUMNS);
});
test('actual SDK query failures are bounded and do not automatically retry',async()=>{
 let calls=0;const s=sdk(async()=>{calls++;return new Response('{"message":"private provider details"}',{status:503,headers:{'Content-Type':'application/json'}});});await assert.rejects(()=>s.batch({from:'',to:'',date:''},null,'2027-01-01',40),/Browse unavailable/);assert.equal(calls,1);await assert.rejects(()=>s.detail(uuid(1)),/Detail unavailable/);assert.equal(calls,2);
});