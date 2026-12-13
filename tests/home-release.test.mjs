import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync,existsSync} from 'node:fs';
import {loadHomeTrips} from '../src/lib/home-trips.ts';
const user={id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',email:'synthetic@ucdavis.edu',email_confirmed_at:'2026-01-01T00:00:00Z'};
const row={id:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',owner_id:user.id,origin:'Davis',destination:'SFO',departure_date:'2099-01-01',departure_time:'09:30:00',status:'active',time_flexibility_minutes:30,existing_traveler_count:1,additional_companions_requested:2,luggage_type:'none',luggage_quantity:0,notes:''};
function client(rows=[],auth={data:{user},error:null}){let reads=0;const q=new Proxy({}, {get:(_t,k)=>k==='then'?(resolve)=>resolve({data:rows,error:null}):()=>q});return {auth:{getUser:async()=>auth},from(){reads++;return q;},reads:()=>reads};}
test('flags OFF never create a data client or synthetic fallback',async()=>{assert.deepEqual(await loadHomeTrips(async()=>null),{status:'disabled'});});
test('missing session cannot read trips',async()=>{const c=client([],{data:{user:null},error:null});assert.equal((await loadHomeTrips(async()=>c)).status,'unauthenticated');assert.equal(c.reads(),0);});
test('removed admission error cannot read trips with otherwise eligible identity',async()=>{const c=client([],{data:{user},error:Object.assign(Error('denied'),{status:403})});assert.equal((await loadHomeTrips(async()=>c)).status,'unauthenticated');assert.equal(c.reads(),0);});
test('unverified campus user cannot read trips',async()=>{const c=client([],{data:{user:{...user,email_confirmed_at:undefined}},error:null});assert.equal((await loadHomeTrips(async()=>c)).status,'unauthenticated');assert.equal(c.reads(),0);});
test('genuine adapter empty result stays empty',async()=>{assert.deepEqual(await loadHomeTrips(async()=>client()),{status:'ok',trips:[]});});
test('populated adapter results use explicit privacy projection and three-card ceiling',async()=>{const c=client(Array.from({length:4},(_,i)=>({...row,id:('bbbbbbbb-bbbb-4bbb-8bbb-'+String(i).padStart(12,'0')),email:'private'})));const r=await loadHomeTrips(async()=>c);assert.equal(r.status,'ok');assert.equal(r.trips.length,3);for(const t of r.trips){assert.equal('owner_id'in t,false);assert.equal('email'in t,false);}});
test('service failure is unavailable, never fake content',async()=>{assert.equal((await loadHomeTrips(async()=>{throw Error('offline');})).status,'unavailable');});
test('production home and publication have no synthetic data imports or demo links',()=>{for(const p of ['src/app/page.tsx','src/app/layout.tsx','src/components/TripPreviewForm.tsx','src/app/trips/page.tsx']){const s=readFileSync(p,'utf8');assert.doesNotMatch(s,/from ['"](?:@\/lib\/trips|.*fixtures).*trips['"]|\/demo\/trips|mini-avatars/);}assert.doesNotMatch(readFileSync('src/lib/trips.ts','utf8'),/export const trips/);assert.equal(existsSync('src/app/demo/trips/page.tsx'),false);});

test('Auth transport failures are unavailable rather than a false signed-out state',async()=>{const c=client([],{data:{user:null},error:Object.assign(Error('transport'),{status:0})});assert.equal((await loadHomeTrips(async()=>c)).status,'unavailable');assert.equal(c.reads(),0);});

test('public runtime matches its manifest and has a complete import closure without test/demo modules',async()=>{
 const {createRequire}=await import('node:module'),parser=createRequire(import.meta.url)('next/dist/compiled/babel/parser');
 const path=await import('node:path'),{createHash}=await import('node:crypto');
 const inventory=JSON.parse(readFileSync('docs/PUBLIC_SOURCE_MANIFEST.json','utf8'));
 const files=new Set(inventory.runtime.map(x=>x.path));
 const walk=folder=>readdirSync(folder,{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(folder+'/'+e.name):[folder+'/'+e.name]);
 assert.deepEqual([...files].sort(),walk('src').sort());
 assert.equal(files.size,inventory.runtime.length);
 for(const x of [...inventory.runtime,...inventory.migrations])assert.equal(createHash('sha256').update(readFileSync(x.path)).digest('hex'),x.sha256,x.path);
 const migrations=readdirSync('supabase/migrations').filter(n=>n.endsWith('.sql')).sort().map(n=>'supabase/migrations/'+n);
 assert.equal(migrations.length,11);assert.deepEqual(inventory.migrations.map(x=>x.path),migrations);
 for(const f of files){assert.ok(existsSync(f),f);assert.doesNotMatch(f,/^(tests|docs\/reports|docs\/review)\/|\.env/);
 if(!f.startsWith('src/')||! /\.tsx?$/.test(f))continue;
 const ast=parser.parse(readFileSync(f,'utf8'),{sourceType:'module',plugins:['typescript','jsx']});
 function visit(n){if(['ImportDeclaration','ExportNamedDeclaration','ExportAllDeclaration'].includes(n.type)&&n.source){
 const name=n.source.value;if(name.startsWith('@/')||name.startsWith('.')){
 const base=(name.startsWith('@/')?'src/'+name.slice(2):path.join(path.dirname(f),name)).replaceAll('\\','/');
 const resolved=[base,base+'.ts',base+'.tsx',base+'/index.ts',base+'/index.tsx'].find(x=>existsSync(x));assert.ok(resolved,'Unresolved '+name+' from '+f);assert.ok(files.has(resolved),'Release omits '+resolved+' from '+f);
 }}for(const value of Object.values(n)){if(Array.isArray(value)){for(const child of value)if(child&&typeof child==='object'&&'type'in child)visit(child);}else if(value&&typeof value==='object'&&'type'in value)visit(value);}}visit(ast);
 }
});
