'use client';
import ConfirmedOperation from './ConfirmedOperation';
import {cancelOwnedTrip} from '@/app/dashboard/trips/cancellation-actions';
export default function CancelTrip({principal,tripId,status}:{principal:string;tripId:string;status:string}){return <ConfirmedOperation key={principal+tripId} principal={principal} initiallyComplete={status!=='active'} scope={'cancel-'+tripId} label="取消整个行程" consequences="取消后，所有同行申请都无法继续执行，群聊立即关闭。此操作不能撤销，请自行通知已同意的同行成员。" run={(_id,readOnly)=>cancelOwnedTrip(principal,tripId,!readOnly,readOnly)}/>;}
