import { loadParticipationHistory, type ParticipationDependencies, type MyRequest, type ParticipationStatus } from './participation.ts';
export const statusLabel: Record<ParticipationStatus,string> = {pending:'等待审核',approved:'已同意',rejected:'未通过',withdrawn:'已撤回'};
// Presentation only: RPC timestamps/cursors retain their original precision.
export function participationTime(value:string) {
  const instant=new Date(value);
  if(!Number.isFinite(instant.getTime()))return '时间暂不可用';
  return new Intl.DateTimeFormat('zh-CN',{timeZone:'America/Los_Angeles',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(instant)+'（加州时间）';
}
export async function findOwnApplication(tripId:string,deps:ParticipationDependencies) {
  let cursor:string|undefined;
  for(let page=0;page<3;page++) {
    const result=await loadParticipationHistory({kind:'mine'},{limit:50,...(cursor?{cursor}:{})},deps);
    if(result.status!=='ok') return {kind:'error' as const};
    const found=result.data.items.find(row=>'trip_id' in row && row.trip_id===tripId) as MyRequest|undefined;
    if(found) return {kind:'found' as const,request:found};
    if(!result.data.nextCursor) return {kind:'absent' as const};
    cursor=result.data.nextCursor;
  }
  return {kind:'incomplete' as const};
}
export function canApprove(status:string,future:boolean,party:number,remaining:number) { return status==='active' && future && party<=remaining; }
export function canWithdraw(status:ParticipationStatus,future:boolean|null) { return status==='pending'||(status==='approved'&&future!==false); }

export function participationGuidance(enabled:boolean) {
  return enabled
    ? '你可以查看我的申请，并在我发起的行程中管理同行申请；私聊尚未开放。'
    : '加入、审批和私聊尚未开放。';
}
