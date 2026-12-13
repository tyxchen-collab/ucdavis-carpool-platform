'use client';
import {useEffect} from 'react';
import {sweepConversationOutbox} from '@/lib/conversation-outbox';
export default function ConversationOutboxMaintenance(){
 useEffect(()=>{let alive=true,running=false;
  const sweep=async()=>{if(running||!navigator.locks)return;running=true;try{
   const keys:string[]=[];for(let i=0;i<window.localStorage.length;i++){const key=window.localStorage.key(i);if(key&&/^davis-conversation-v1:[a-f0-9]{64}:[a-f0-9-]{36}$/i.test(key))keys.push(key);}
   for(const key of keys){if(!alive)break;const [,principal,roomId]=key.split(':');
    await navigator.locks.request('davis-conversation:'+principal+':'+roomId,{ifAvailable:true},async lock=>{
     if(alive&&lock&&sweepConversationOutbox(window.localStorage,Date.now(),key)>0)window.dispatchEvent(new Event('davis-conversation-outbox-expired'));
    });
   }
  }catch{/* Storage/lock failure never triggers network activity or an alternate storage path. */}finally{running=false;}};
  void sweep();const timer=setInterval(()=>void sweep(),60000);const onResume=()=>void sweep();window.addEventListener('pageshow',onResume);window.addEventListener('storage',onResume);document.addEventListener('visibilitychange',onResume);
  return()=>{alive=false;clearInterval(timer);window.removeEventListener('pageshow',onResume);window.removeEventListener('storage',onResume);document.removeEventListener('visibilitychange',onResume);};
 },[]);return null;
}
