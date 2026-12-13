import React,{useEffect,useState} from 'react';
import {createRoot} from 'react-dom/client';
import Home from '../../src/app/page';
import Browse from '../../src/app/trips/page';
import Details from '../../src/app/trips/[id]/page';
import TripPreviewForm from '../../src/components/TripPreviewForm';
import TripConversation from '../../src/components/TripConversation';
import {createSyntheticConversation,roomId} from '../fixtures/conversation';
import Loading from '../../src/app/dashboard/loading';
import {PassengerPanel,OwnerRequests,ApplicationHistory} from '../../src/components/ParticipationSections';
import {id,state,row,trips} from './boundaries';

const params=new URLSearchParams(location.search);
const screen=params.get('screen')||'home',scenario=params.get('scenario')||'request';
state.screen=screen;state.scenario=scenario;state.outcome=params.get('outcome')||'success';
state.rows=['pending','approved','rejected','withdrawn'].includes(scenario)?[row(scenario)]:screen==='owner'&&scenario!=='empty'?[row()]:screen==='history'&&scenario!=='empty'?[row('pending'),row('approved',1),row('withdrawn',2),row('rejected',3)]:[];
if(scenario==='pagination')state.rows=Array.from({length:20},(_,n)=>row('pending',n+1));
state.rows.sort((a,b)=>b.created_at.localeCompare(a.created_at)||b.application_id.localeCompare(a.application_id));
const screens=[['home','首页'],['browse','行程浏览'],['publication','发布表单'],['details','行程详情'],['passenger','乘客申请'],['owner','发起人管理'],['history','申请历史'],['conversation','行程群聊']];
const scenarios=[['request','尚未申请'],['pending','等待审核'],['approved','已同意'],['rejected','未通过'],['withdrawn','已撤回'],['full','满员'],['conflict','名额不足'],['closed','已关闭'],['departed','已出发'],['unavailable','详情不可用'],['incomplete','历史不完整'],['pagination','分页'],['empty','空记录'],['error','读取失败'],['loading','加载中'],['disabled','功能未开放'],['unauthorized','无授权'],['active','会话有消息'],['revoked','会话访问撤销']];
function FixtureApp(){
 const [view,setView]=useState<React.ReactNode>(null),[error,setError]=useState('');
 useEffect(()=>{
  let active=true;
  async function refresh(){
   try{
    if(scenario==='loading'){setView(<Loading/>);return;}
    const token=new URLSearchParams(location.search).get('participation');
    const trip={...trips[0],status:scenario==='closed'?'cancelled':'active',departure_date:scenario==='departed'?'2020-01-01':trips[0].departure_date};
    const result=screen==='conversation'?<section className="shell page"><p className="notice">合成会话：发送、核实和举报仅操作内存；不会保存真实数据。尚未实现后台授权、保留期限和管理员处理。</p><TripConversation principal="synthetic-conversation-member" roomId={roomId} service={createSyntheticConversation(scenario,state.outcome).service}/></section>:screen==='home'?await Home():screen==='publication'?<TripPreviewForm previewOnly/>:
     screen==='browse'?await Browse({searchParams:Promise.resolve(Object.fromEntries([...params].filter(([key])=>['from','to','date','after'].includes(key))))}):
     screen==='details'?await Details({params:Promise.resolve({id}),searchParams:Promise.resolve({})}):
     screen==='owner'?await OwnerRequests({tripId:id,cursor:params.get('cursor')||undefined,trip,presentationToken:token}):
     screen==='history'?await ApplicationHistory({cursor:params.get('applications')||undefined,presentationToken:token}):
     await PassengerPanel({tripId:id,isOwn:false,presentationToken:token});
    if(active)setView(result);
   }catch{if(active)setError('合成场景暂时不可查看，请返回其他预览。');}
  }
  state.refresh=refresh;void refresh();return()=>{active=false;};
 },[]);
 return <><aside className="preview-banner" aria-label="预览环境">合成数据预览 · 不连接 Supabase · 实际参与功能仍关闭</aside>
 <header><nav className="shell nav" aria-label="主导航"><a className="brand" href="/preview?screen=home">↗ Davis Carpool <span className="beta">PREVIEW</span></a><div className="navlinks"><a href="/preview?screen=browse">寻找同行</a><a href="/preview?screen=history">我的申请</a><a className="button small" href="/preview?screen=publication">创建预览 ＋</a></div></nav></header>
 <details className="shell preview-tools"><summary>切换合成场景（仅测试）</summary><nav aria-label="预览页面">{screens.map(([value,label])=><a key={value} href={`/preview?screen=${value}&scenario=${scenario}`}>{label}</a>)}</nav><form action="/preview"><input type="hidden" name="screen" value={screen}/><label>模拟状态<select name="scenario" defaultValue={scenario}>{scenarios.map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label><label>模拟提交结果<select name="outcome" defaultValue={state.outcome}><option value="success">成功</option><option value="uncertain">结果未知</option><option value="conflict">状态冲突</option></select></label><button>查看场景</button></form></details>
 <main>{error?<div role="alert" className="shell notice">{error}</div>:scenario==='loading'?view:['passenger','owner','history'].includes(screen)?<section className="shell page narrow"><a href="/preview?screen=browse" className="text-link">← 查看同行行程</a><h1 className="page-title">{screen==='owner'?'同行申请管理':screen==='history'?'我的同行申请':'Davis → 旧金山机场 SFO'}</h1><p className="muted">2027 年 1 月 8 日 · 09:30（加州时间） · 合成场景</p>{view}</section>:view}</main>
 <footer className="shell"><strong>Davis Carpool</strong><p>学生自发协调 · 合成数据，不提供运输服务或处理支付</p></footer></>;
}
// Do not allow forms from the actual application to escape the isolated origin.
document.addEventListener('submit',event=>{
 const form=event.target as HTMLFormElement;
 if(form.classList.contains('real-search')){event.preventDefault();const q=new URLSearchParams(new FormData(form) as any);q.set('screen','browse');location.href='/preview?'+q;}
});
createRoot(document.getElementById('root')!).render(<FixtureApp/>);
