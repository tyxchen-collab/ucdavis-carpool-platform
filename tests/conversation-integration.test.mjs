import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {localPublicConfig,safeNext,validAuthCode} from '../src/lib/auth-policy.ts';
import {conversationJournal} from '../src/lib/conversation-outbox.ts';
import {createConversationController} from '../src/lib/conversation-controller.ts';

const url=new URL('../src/lib/conversation-store.ts',import.meta.url).href;
const hook=registerHooks({resolve(s,c,n){if(s.endsWith('/lib/conversation'))return {url:new URL('../src/lib/conversation.ts',import.meta.url).href,shortCircuit:true};return s==='server-only'&&c.parentURL===url?{url:'data:text/javascript,export{}',shortCircuit:true}:n(s,c);}});
const {createConversationStore,conversationEnabled,validConversationHistory}=await import(url);const {createSyntheticConversation,roomId,message}=await import('./fixtures/conversation.ts');hook.deregister();
globalThis.fetch=()=>{throw Error('Offline test network forbidden');};
const id=message(99).id;
function fake(value){const calls=[];return {calls,store:createConversationStore({rpc(name,args){calls.push({name,args});return {abortSignal(signal){assert.ok(signal);return {retry(enabled){assert.equal(enabled,false);return value instanceof Error?Promise.reject(value):Promise.resolve({data:value,error:null});}};}};}})};}
const input={roomId,submissionId:id,body:'中文消息'};
test('integration config requires exact process mode, origin and API; default target remains protected-off',()=>{
 const key='e30.'+Buffer.from(JSON.stringify({role:'anon'})).toString('base64url')+'.sig';
 const env={DAVIS_AUTH_READY:'true',DAVIS_INTEGRATION_MODE:'true',DAVIS_APP_ORIGIN:'http://127.0.0.1:3100',NEXT_PUBLIC_SUPABASE_URL:'http://127.0.0.1:55421',NEXT_PUBLIC_SUPABASE_ANON_KEY:key};
 assert.equal(localPublicConfig(env).cookieName,'sb-davis-integration-auth-token');
 for(const patch of [{DAVIS_INTEGRATION_MODE:'false'},{DAVIS_APP_ORIGIN:'http://evil.test'},{NEXT_PUBLIC_SUPABASE_URL:'http://127.0.0.1:54321'}])assert.throws(()=>localPublicConfig({...env,...patch}));
 assert.equal(conversationEnabled({}),false);assert.equal(conversationEnabled({DAVIS_CONVERSATION_READY:'true'}),false);assert.ok(conversationEnabled({DAVIS_CONVERSATION_READY:'true',DAVIS_PARTICIPATION_READY:'true'}));
 assert.equal(safeNext(`/trips/${roomId}/conversation`),`/trips/${roomId}/conversation`);assert.equal(safeNext(`/trips/${roomId}/conversation?next=//evil`),'/dashboard');assert.equal(safeNext(`/trips/${roomId}/conversation\n`),'/dashboard');
});
test('history maps exact keyset RPC arguments with no retries',async()=>{
 const f=createSyntheticConversation('empty');const expected=await f.service.history({roomId,direction:'initial',cursor:null,limit:30});const x=fake(expected);
 assert.equal((await x.store.history({roomId,direction:'initial',cursor:null,limit:30})).status,'ok');
 assert.deepEqual(x.calls,[{name:'trip_conversation_history',args:{p_trip_id:roomId,p_direction:'initial',p_cursor_created_at:null,p_cursor_id:null,p_limit:30}}]);
 assert.equal(validConversationHistory({roomId,direction:'older',cursor:null,limit:30}),false);
});
test('mutations reject invalid fields before RPC',async()=>{const x=fake(null);assert.equal((await x.store.send({...input,userId:id})).status,'rejected');assert.equal((await x.store.send({...input,body:' '})).status,'rejected');assert.equal(x.calls.length,0);});
test('send maps exact receipt and private response fields fail closed',async()=>{
 const f=createSyntheticConversation('empty');const ok=await f.service.send(input);const x=fake(ok);assert.equal((await x.store.send(input)).status,'ok');assert.deepEqual(x.calls[0],{name:'send_trip_message',args:{p_trip_id:roomId,p_submission_id:id,p_body:input.body}});
 const privateData={...ok,receipt:{...ok.receipt,message:{...ok.receipt.message,sender_id:id}}};assert.equal((await fake(privateData).store.send(input)).status,'uncertain');
});
test('transport failures are uncertain, sanitized and dispatched once',async()=>{const x=fake(Error('sensitive password'));assert.deepEqual(await x.store.send(input),{status:'uncertain'});assert.equal(x.calls.length,1);});
test('verification is read only and unknown results never prove absence',async()=>{const x=fake({status:'absent',roomId,submissionId:id});assert.deepEqual(await x.store.verify({roomId,submissionId:id}),{status:'error'});assert.equal(x.calls[0].name,'verify_trip_message_submission');});
test('revocation and report receipts expose no private metadata',async()=>{assert.deepEqual(await fake({status:'revoked',reason:'withdrawn'}).store.history({roomId,direction:'initial',cursor:null,limit:30}),{status:'revoked',reason:'withdrawn'});const x=fake({status:'ok',reportId:id});assert.deepEqual(await x.store.report({roomId,messageId:id,reason:'privacy'}),{status:'ok',reportId:id});assert.equal(x.calls[0].name,'report_trip_message');});
function storage(){const data=new Map();return {getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};}
test('uncertain operation survives reload and only explicit verification releases it',async()=>{
 const s=storage(),journal=conversationJournal(s,'a'.repeat(64),roomId),f=createSyntheticConversation('empty');let sends=0;
 const original=f.service.send;f.service.send=async x=>{sends++;await original(x);return {status:'uncertain'};};
 const first=createConversationController(roomId,f.service,{journal,uuid:()=>id});await first.read();first.setDraft(input.body);await first.send();first.dispose();
 const next=createConversationController(roomId,f.service,{journal});await next.restore();await next.read();assert.equal(next.getSnapshot().send,'uncertain');await next.send();assert.equal(sends,1);await next.verify();assert.equal(next.getSnapshot().send,'idle');assert.equal(next.getSnapshot().messages.length,1);assert.equal(await journal.load(),null);
});
test('principal and room namespaces do not reveal or clear other pending operations',async()=>{const s=storage(),a=conversationJournal(s,'a'.repeat(64),roomId),b=conversationJournal(s,'b'.repeat(64),roomId);await a.save(input);assert.equal(await b.load(),null);await b.clear();assert.equal((await a.load()).submissionId,input.submissionId);});
test('storage failure refuses dispatch and malformed recovery remains locked',async()=>{let sends=0;const f=createSyntheticConversation('empty');f.service.send=async()=>{sends++;return {status:'uncertain'};};const journal={load:()=>null,save:()=>{throw Error('storage');},clear:()=>{}};const c=createConversationController(roomId,f.service,{journal});await c.read();c.setDraft(input.body);await c.send();assert.equal(sends,0);const locked=createConversationController(roomId,f.service,{journal:{...journal,load:()=>{throw Error('corrupt');}}});await locked.restore();await locked.read();assert.equal(locked.getSnapshot().send,'uncertain');});
test('revocation retains content-free recovery marker and clears visible state without retry',async()=>{const s=storage(),j=conversationJournal(s,'a'.repeat(64),roomId);await j.save(input);const f=createSyntheticConversation('withdrawn');const c=createConversationController(roomId,f.service,{journal:j});await c.restore();await c.read();assert.equal(c.getSnapshot().messages.length,0);assert.equal((await j.load()).submissionId,input.submissionId);assert.equal(c.getSnapshot().access.reason,'withdrawn');});

const actionHook=registerHooks({resolve(s,c,n){
 if(s==='server-only')return {url:'data:text/javascript,export{}',shortCircuit:true};
 if(s==='@/lib/supabase/server')return {url:'data:text/javascript,export async function createClient(){return globalThis.__conversationActionClient}',shortCircuit:true};
 if(s.startsWith('@/lib/'))return {url:new URL('../src/lib/'+s.slice(6)+'.ts',import.meta.url).href,shortCircuit:true};
 return n(s,c);
}});
const actions=await import('../src/app/conversation/actions.ts');
const {participationPrincipal}=await import('../src/lib/participation-principal.ts');actionHook.deregister();
async function actionScope(user,task){const oldP=process.env.DAVIS_PARTICIPATION_READY,oldC=process.env.DAVIS_CONVERSATION_READY;process.env.DAVIS_PARTICIPATION_READY='true';process.env.DAVIS_CONVERSATION_READY='true';const f=createSyntheticConversation('empty');const page=await f.service.history({roomId,direction:'initial',cursor:null,limit:30});const x=fake(page);globalThis.__conversationActionClient={auth:{getUser:async()=>({data:{user},error:null})},rpc:(...args)=>({abortSignal:()=>({retry:()=>{x.calls.push(args);return Promise.resolve({data:page,error:null});}})})};try{await task(x);}finally{if(oldP===undefined)delete process.env.DAVIS_PARTICIPATION_READY;else process.env.DAVIS_PARTICIPATION_READY=oldP;if(oldC===undefined)delete process.env.DAVIS_CONVERSATION_READY;else process.env.DAVIS_CONVERSATION_READY=oldC;delete globalThis.__conversationActionClient;}}
const eligible={id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',email:'synthetic@ucdavis.edu',email_confirmed_at:'2026-11-25T00:00:00Z'};
test('Server Actions independently reject all feature-OFF calls before client creation',async()=>{await actionScope(eligible,async x=>{process.env.DAVIS_PARTICIPATION_READY='false';for(const fn of Object.values(actions)){const result=await fn(participationPrincipal(eligible.id),{});assert.equal(result.status,'revoked');}assert.equal(x.calls.length,0);});});
test('Server Action rejects principal switch and expired sessions without RPC dispatch',async()=>{await actionScope(eligible,async x=>{assert.equal((await actions.conversationHistory('b'.repeat(64),{roomId,direction:'initial',cursor:null,limit:30})).status,'revoked');assert.equal(x.calls.length,0);});await actionScope(null,async x=>{assert.equal((await actions.conversationSend(participationPrincipal(eligible.id),input)).status,'revoked');assert.equal(x.calls.length,0);});});
test('Server Action requires current verified eligibility before using the session RPC client',async()=>{await actionScope({...eligible,email_confirmed_at:undefined},async x=>{assert.equal((await actions.conversationHistory(participationPrincipal(eligible.id),{roomId,direction:'initial',cursor:null,limit:30})).status,'revoked');assert.equal(x.calls.length,0);});await actionScope(eligible,async x=>{assert.equal((await actions.conversationHistory(participationPrincipal(eligible.id),{roomId,direction:'initial',cursor:null,limit:30})).status,'ok');assert.equal(x.calls[0][0],'trip_conversation_history');});});

test('PKCE callback accepts only bounded opaque authorization codes',()=>{assert.ok(validAuthCode('a'.repeat(32)));for(const x of ['',null,'../evil','a'.repeat(513),'a'.repeat(20)+'\n'])assert.equal(validAuthCode(x),false);});

test('send reserves the clicked draft before deferred browser-lock acquisition',async()=>{
 const f=createSyntheticConversation('empty');let acquire,work;const ready=new Promise(r=>acquire=r);let sent=[];const original=f.service.send;f.service.send=async input=>{sent.push(input.body);return original(input);};
 const c=createConversationController(roomId,f.service,{exclusive:async task=>{work=task;await ready;await work();}});await c.read();c.setDraft('clicked draft');const pending=c.send();assert.equal(c.getSnapshot().send,'sending');c.setDraft('later edit');await c.send();assert.equal(c.getSnapshot().draft,'clicked draft');acquire();await pending;assert.deepEqual(sent,['clicked draft']);assert.equal(c.getSnapshot().send,'idle');
});
test('failed browser-lock acquisition makes no dispatch and preserves draft',async()=>{const f=createSyntheticConversation('empty');let calls=0;f.service.send=async()=>{calls++;return {status:'uncertain'};};const c=createConversationController(roomId,f.service,{exclusive:async()=>{throw Error('lock unavailable');}});await c.read();c.setDraft('keep');await c.send();assert.equal(calls,0);assert.equal(c.getSnapshot().send,'idle');assert.equal(c.getSnapshot().draft,'keep');});
