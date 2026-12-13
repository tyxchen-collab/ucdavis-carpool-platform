// Synthetic-only transport/session/navigation replacements. Never a production import.
import React from 'react';
import {readParticipationRecovery} from '../../src/lib/participation-reconciliation';
import {mutateParticipation} from '../../src/lib/participation';
export const id='11111111-1111-1111-1111-111111111111';
export const requestId='33333333-3333-3333-3333-333333333333';
const userId='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const ownerId='bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
export const principal='a'.repeat(64);
export const user={id:userId,email:'synthetic@ucdavis.edu',email_confirmed_at:'2026-01-01T00:00:00Z'};
export const trips=[
 {id,owner_id:ownerId,origin:'Davis · UC Davis 校园',destination:'旧金山国际机场 SFO',departure_date:'2027-01-08',departure_time:'09:30:00',status:'active',time_flexibility_minutes:30,existing_traveler_count:1,additional_companions_requested:4,luggage_type:'checked',luggage_quantity:1,notes:'寒假返程，希望找同学一起预约正规网约车。预计带一个大行李箱，集合地点可商量。请先确认航班时间与行李空间。'},
 {id:'22222222-2222-2222-2222-222222222222',owner_id:ownerId,origin:'Davis · 市中心',destination:'萨克拉门托国际机场 SMF',departure_date:'2027-01-09',departure_time:'13:00:00',status:'active',time_flexibility_minutes:60,existing_traveler_count:2,additional_companions_requested:2,luggage_type:'carryOn',luggage_quantity:2,notes:'下午航班，想提前到机场。一起协调叫车，费用由同行人员自行商量。'},
 {id:'44444444-4444-4444-4444-444444444444',owner_id:ownerId,origin:'Davis · The Green',destination:'旧金山 · Union Square',departure_date:'2027-01-10',departure_time:'10:00:00',status:'active',time_flexibility_minutes:15,existing_traveler_count:1,additional_companions_requested:3,luggage_type:'none',luggage_quantity:0,notes:'周末单程进城，欢迎同路同学。'}
];
export const row=(status='pending',n=0)=>({application_id:n?`55555555-5555-5555-5555-${(100-n).toString(16).padStart(12,'0')}`:requestId,trip_id:id,party_size:2,status,created_at:'2026-11-24T16:30:00.123456Z',updated_at:'2026-11-24T17:00:00Z'});
export const state:{rows:any[];scenario:string;screen:string;refresh:()=>void;calls:number;outcome:string}={rows:[],scenario:'request',screen:'passenger',refresh:()=>{},calls:0,outcome:'success'};
const delay=()=>new Promise(r=>setTimeout(r,250));
const error=()=>({data:null,error:{kind:'rpc',code:'42501'}});
const approvedPeople=()=>state.scenario==='full'?4:state.scenario==='conflict'?3:state.rows.filter(r=>r.status==='approved').reduce((n,r)=>n+r.party_size,0);
const receiptOnly=({trip_id,...receipt}:any)=>receipt;
const store={
 capacity:async()=>state.scenario==='error'?error():({data:{trip_id:id,recruitment_limit:4,approved_people:approvedPeople(),remaining_capacity:Math.max(0,4-approvedPeople())},error:null}),
 mine:async(query:any)=>({data:state.scenario==='incomplete'?Array.from({length:50},(_,n)=>({...row('pending',n+1),trip_id:trips[1].id,application_id:`66666666-6666-6666-6666-${((query.after?parseInt(query.after.id.slice(-12),16):1000)-n-1).toString(16).padStart(12,'0')}`})):state.rows.filter(r=>!query.after||r.application_id<query.after.id).slice(0,query.limit),error:null}),
 owner:async()=>({data:state.rows.map(receiptOnly),error:null}),
 request:async(_trip:string,size:number)=>{state.rows=[{...row(),party_size:size}];return {data:receiptOnly(state.rows[0]),error:null};},
 withdraw:async()=>{state.rows=[{...row('withdrawn'),party_size:state.rows[0]?.party_size||2}];return {data:receiptOnly(state.rows[0]),error:null};},
 decide:async(_trip:string,_request:string,decision:string)=>{state.rows=[row(decision)];return {data:receiptOnly(state.rows[0]),error:null};}
};
const deps=()=>({enabled:true,getUser:async()=>user,store} as any);
export async function participationContext(){
 if(state.scenario==='unauthorized')return null;
 const query:any={select(){return this;},in(){return this;},abortSignal(){return this;},retry(){return Promise.resolve({data:state.scenario==='unavailable'?[]:trips,error:null});}};
 return {principal,client:{from:()=>query},deps:deps()};
}
export const tripHeadColumns='id,origin,destination,departure_date,departure_time,status';
const mutate=(action:string)=>async(_old:any,form:FormData,expectedPrincipal:string)=>{
 state.calls++;await delay();
 if(expectedPrincipal!==principal)return {status:'permission',message:'模拟会话已变化，请重新查看。'};
 if(state.outcome==='uncertain')return {status:'uncertain',message:'连接中断，结果尚未确认。请先只读核实，不要重复提交。'};
 if(state.outcome==='conflict')return {status:'conflict',message:'名额或申请状态已变化，请先只读核实。'};
 return mutateParticipation(action,action==='request'?{tripId:form.get('tripId'),partySize:form.get('partySize')}:{tripId:form.get('tripId'),requestId:form.get('requestId')},deps());
};
export const requestParticipation=mutate('request'),withdrawParticipation=mutate('withdraw'),approveParticipation=mutate('approve'),rejectParticipation=mutate('reject');
export async function reconcileParticipation(input:any,expectedPrincipal:string){await delay();if(expectedPrincipal!==principal)return {status:'permission',message:'模拟会话不可用'};return readParticipationRecovery(input,principal,deps());}
export const requireUser=async()=>user;
export const createClient=async()=>{
 if(state.scenario==='disabled')return null;
 const q:any=new Proxy({}, {get:(_t,k)=>k==='then'?(resolve:any)=>resolve({data:state.scenario==='empty'?[]:trips,error:state.scenario==='error'?{code:'offline'}:null}):()=>q});
 return {synthetic:true,from:()=>q,auth:{getUser:async()=>({data:{user:state.scenario==='unauthorized'?null:user},error:state.scenario==='unauthorized'?{status:403}:null})}};
};
export const createBrowseStore=()=>({batch:async()=>state.scenario==='empty'?[]:trips,detail:async(tripId:string)=>trips.find(t=>t.id===tripId)||null});
export const publishTrip=async()=>({status:'permission',message:'合成预览不会发布或保存行程。实际发布功能需要独立的真实会话验收。'});
export const useRouter=()=>router;
export const usePathname=()=>'/dashboard';
export const useSearchParams=()=>new URLSearchParams(location.search);
const router={refresh(){state.refresh();},replace(href:string){const target=new URL(href,location.origin);const q=new URLSearchParams(location.search);const token=target.searchParams.get('participation');if(token)q.set('participation',token);history.replaceState(null,'','/preview?'+q);state.refresh();}};
export function notFound(){throw Error('合成行程不可查看');}
export default function Link({href,children,...props}:any){
 const screen=String(href).includes('/requests')?'owner':String(href).startsWith('/dashboard')?'history':String(href).includes('/new')?'publication':/\/trips\/[^?]+/.test(String(href))?'details':'browse';
 const q=new URLSearchParams({screen,scenario:screen===state.screen?state.scenario:'request'});
 const original=new URL(String(href),location.origin);for(const [k,v] of original.searchParams)q.set(k,v);
 return <a {...props} href={'/preview?'+q}>{children}</a>;
}

// Keep server-only conversation store/actions out of this client-only preview.
// The dedicated conversation screen uses its existing synthetic service directly.
export const conversationEnabled=()=>false;
export async function conversationHistory(){return {status:'unavailable'};}
export async function conversationSend(){return {status:'revoked',reason:'ineligible'};}
export async function conversationVerify(){return {status:'revoked',reason:'ineligible'};}
export async function conversationReport(){return {status:'revoked',reason:'ineligible'};}
