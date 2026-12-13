import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {transformSync} from 'next/dist/build/swc/index.js';
import {JSDOM} from 'jsdom';
import React,{act} from 'react';
import {createRoot} from 'react-dom/client';
const hook=registerHooks({resolve(s,c,n){return s==='@/lib/conversation-outbox'?{url:new URL('../src/lib/conversation-outbox.ts',import.meta.url).href,shortCircuit:true}:n(s,c);},load(url,c,n){if(url.endsWith('ConversationOutboxMaintenance.tsx'))return {format:'module',source:transformSync(readFileSync(new URL(url),'utf8'),{filename:fileURLToPath(url),jsc:{parser:{syntax:'typescript',tsx:true},transform:{react:{runtime:'automatic'}}},module:{type:'es6'}}).code,shortCircuit:true};return n(url,c);}});
const {default:Maintenance}=await import('../src/components/ConversationOutboxMaintenance.tsx');hook.deregister();
test('actual mounted maintenance acquires per-room locks, purges expired records and clears timer',async()=>{
 const dom=new JSDOM('<div id="root"></div>',{url:'http://127.0.0.1'}),saved={};
 for(const k of ['window','document','navigator','IS_REACT_ACT_ENVIRONMENT','setInterval','clearInterval','fetch','Event'])saved[k]=Object.getOwnPropertyDescriptor(globalThis,k);
 const locks=[],events=[];let interval,cleared=false;
 try{
 Object.defineProperty(globalThis,'window',{value:dom.window,configurable:true});Object.defineProperty(globalThis,'document',{value:dom.window.document,configurable:true});Object.defineProperty(globalThis,'navigator',{value:{locks:{request:async(name,options,fn)=>{locks.push([name,options.ifAvailable]);return fn({name});}}},configurable:true});
 globalThis.Event=dom.window.Event;globalThis.IS_REACT_ACT_ENVIRONMENT=true;globalThis.fetch=()=>{throw Error('No network');};globalThis.setInterval=(fn,ms)=>{assert.equal(ms,60000);interval=fn;return 123;};globalThis.clearInterval=id=>{assert.equal(id,123);cleared=true;};
 const principal='a'.repeat(64),room='33333333-3333-4333-8333-333333333333',key=`davis-conversation-v1:${principal}:${room}`;
 dom.window.localStorage.setItem(key,JSON.stringify({savedAt:new Date(0).toISOString()}));dom.window.localStorage.setItem('unrelated','preserve');dom.window.addEventListener('davis-conversation-outbox-expired',()=>events.push('expired'));
 const root=createRoot(dom.window.document.getElementById('root'));await act(async()=>{root.render(React.createElement(Maintenance));await new Promise(r=>setImmediate(r));});
 assert.equal(dom.window.localStorage.getItem(key),null);assert.equal(dom.window.localStorage.getItem('unrelated'),'preserve');assert.deepEqual(locks,[[`davis-conversation:${principal}:${room}`,true]]);assert.equal(events.length,1);assert.equal(typeof interval,'function');await act(async()=>root.unmount());assert.equal(cleared,true);
 }finally{for(const [key,desc]of Object.entries(saved)){if(desc)Object.defineProperty(globalThis,key,desc);else delete globalThis[key];}dom.window.close();}
});
