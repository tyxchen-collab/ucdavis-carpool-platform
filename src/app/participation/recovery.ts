'use server';
import { participationEnabled } from '@/lib/participation';
import { participationContext } from '@/lib/participation-page';
import { parseRecovery,readParticipationRecovery,type RecoveryReply } from '@/lib/participation-reconciliation';
export async function reconcileParticipation(input:unknown,expectedPrincipal:string):Promise<RecoveryReply> {
  if(!participationEnabled(process.env))return {status:'disabled',message:'同行申请功能尚未开放。'};
  const parsed=parseRecovery(input);
  if(!parsed)return {status:'invalid',message:'恢复信息无效，请保留原申请状态。'};
  try {
    const context=await participationContext();
    // Expected scope is an anti-stale precondition, never authorization.
    if(!context||context.principal!==expectedPrincipal)return {status:'permission',message:'登录身份已变化，请使用原账号核实申请。'};
    return await readParticipationRecovery(parsed,context.principal,context.deps);
  }catch{return {status:'error',message:'暂时无法核实申请，请稍后重新读取；不会重试提交。'};}
}
