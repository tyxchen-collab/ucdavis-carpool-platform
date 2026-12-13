'use client';
import { useActionState } from 'react';
import { saveProfile } from '@/app/profile/actions';
export default function ProfileForm({nickname,bio}:{nickname:string;bio:string}) {
  const [state,submit,pending]=useActionState(saveProfile,{message:''});
  return <form action={submit} className="panel create-form auth-form"><label htmlFor="nickname">你的称呼<input id="nickname" name="nickname" defaultValue={nickname} maxLength={30} required/></label><label htmlFor="bio">个人简介（选填）<textarea id="bio" name="bio" defaultValue={bio} maxLength={300} rows={4}/><span className="muted">请勿填写电话号码、微信或其他私人联系方式。</span></label><button className="button" disabled={pending}>{pending?'正在保存…':'保存资料'}</button>{state.message&&<p role={state.ok?'status':'alert'} className={state.ok?'muted':'error'}>{state.message}</p>}</form>;
}
