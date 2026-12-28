import {privateIPC} from '../server/dot-ipc.mjs'
import {createSceneHost} from './scene-mcp-host.mjs'
// Runtime retains its own immutable account binding, secure store, callback and subscription.
// A new editor attachment never creates a subscription, and no account material crosses IPC.
export function productionSession({canEdit,handleControl,onDetach=()=>{}}){
 let active=null,epoch=0
 const host=createSceneHost(async(op,arg)=>{
   const s=active;if(!s?.rpc.connected())return {ok:false,error:'NO_SHARED_FRAME'}
   const result=await s.rpc.call(op,arg);return active===s?result:{ok:false,error:'NO_SHARED_FRAME'}
 },{allowAutomatic:()=>!!active&&canEdit(),accessAllowed:()=>!!active&&canEdit()})
 function attach(child){
   if(active)throw Error('EDITOR_ALREADY_ATTACHED')
   const visit=++epoch
   const s={visit,rpc:null}
   s.rpc=privateIPC(child,{role:'runtime',handle:async(op,arg)=>{
     if(active!==s)return {ok:false,error:'DOT_DISCONNECTED'}
     const result=await handleControl(op,arg)
     return active===s?result:{ok:false,error:'DOT_DISCONNECTED'}
   },onClose:()=>{
     if(active!==s)return
     active=null;++epoch;void host.revoke();onDetach()
   }})
   active=s
   return s.rpc
 }
 return {host,attach,connected:()=>!!active?.rpc.connected()}
}
