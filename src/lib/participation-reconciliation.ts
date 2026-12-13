import { parseMutation, participationUuid, parseReceipt, loadParticipationHistory, type MutationInput, type RequestReceipt, type ParticipationDependencies } from './participation.ts';
export type RecoveryInput={generation:string;operation:MutationInput};
export type RecoveryReply={status:'ok';principal:string;generation:string;operation:MutationInput;request:RequestReceipt|null}|{status:'disabled'|'permission'|'invalid'|'incomplete'|'error';message:string};
export const validPrincipal=(value:unknown):value is string=>typeof value==='string'&&value.length===64&&/^[a-f0-9]{64}$/.test(value);
export function parseRecovery(value:unknown):RecoveryInput|null {
  if(!value||typeof value!=='object'||Array.isArray(value))return null;
  const v=value as Record<string,unknown>;
  if(Object.keys(v).sort().join(',')!=='generation,operation'||!participationUuid(v.generation)||!v.operation||typeof v.operation!=='object'||Array.isArray(v.operation))return null;
  const {action,...fields}=v.operation as Record<string,unknown>,operation=parseMutation(action,fields);
  return operation?{generation:participationUuid(v.generation)!,operation}:null;
}
export const sameOperation=(a:MutationInput,b:MutationInput)=>JSON.stringify(a)===JSON.stringify(b);
// Executes fresh authorized history reads, never public trip details or mutations.
// Full-page bounds do not establish absence. Only a complete scan may report that
// an initial request has no row; withdrawal/decision must find the exact request.
export async function readParticipationRecovery(input:RecoveryInput,principal:string,deps:ParticipationDependencies):Promise<RecoveryReply> {
  const {operation:op,generation}=input;
  const scope=op.action==='approve'||op.action==='reject'?{kind:'owner' as const,tripId:op.tripId}:{kind:'mine' as const};
  let cursor:string|undefined;
  for(let page=0;page<3;page++) {
    const result=await loadParticipationHistory(scope,{limit:50,...(cursor?{cursor}:{})},deps);
    if(result.status!=='ok')return {status:result.status==='disabled'?'disabled':result.status==='permission'?'permission':'error',message:result.message};
    const row=result.data.items.find(row=>scope.kind==='owner'?row.application_id===('requestId' in op?op.requestId:null):'trip_id' in row&&row.trip_id===op.tripId);
    if(row){
      if('requestId' in op&&row.application_id!==op.requestId)return {status:'error',message:'申请标识未能核实，请保留当前状态。'};
      const receipt=parseReceipt({application_id:row.application_id,party_size:row.party_size,status:row.status,created_at:row.created_at,updated_at:row.updated_at})!;
      return {status:'ok',principal,generation,operation:op,request:receipt};
    }
    if(!result.data.nextCursor)return op.action==='request'?{status:'ok',principal,generation,operation:op,request:null}:{status:'error',message:'未能找到原申请，操作仍未核实。'};
    cursor=result.data.nextCursor;
  }
  return {status:'incomplete',message:'尚未读完相关历史，不能确认原申请状态；请保留当前状态。'};
}
export function matchingRecovery(value:unknown,principal:string,input:RecoveryInput):boolean {
  if(!value||typeof value!=='object')return false;
  const v=value as Record<string,unknown>;
  if(Object.keys(v).sort().join(',')!=='generation,operation,principal,request,status'||v.status!=='ok'||v.principal!==principal||v.generation!==input.generation)return false;
  const parsed=parseRecovery({generation:v.generation,operation:v.operation});
  if(!parsed||!sameOperation(parsed.operation,input.operation))return false;
  if(v.request===null)return input.operation.action==='request';
  const row=parseReceipt(v.request);
  return !!row&&(!('requestId' in input.operation)||row.application_id===input.operation.requestId);
}

// Presentation tokens correlate a server-rendered view with a completed read.
// They contain no credentials/principal and never grant authorization.
export function parsePresentation(value:unknown):RecoveryInput|null {
  if(typeof value!=='string'||value.length>2048)return null;
  try{return parseRecovery(JSON.parse(value));}catch{return null;}
}
export function presentationHref(path:string,search:string,input:RecoveryInput):string {
  const owner=input.operation.action==='approve'||input.operation.action==='reject';
  const detail=`/trips/${input.operation.tripId}`;
  const target=owner?`/dashboard/trips/${input.operation.tripId}/requests`:path===detail?detail:'/dashboard';
  const params=new URLSearchParams(path===target?search:'');
  params.set('participation',JSON.stringify(input));
  return target+'?'+params.toString();
}
