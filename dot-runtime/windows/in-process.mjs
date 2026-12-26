// Windows-only main-process controller. No renderer-facing credentials or
// external editor bridge. Explicit main-owned dependencies, not arbitrary IPC.
import {randomBytes} from 'node:crypto'
import {createSceneHost} from '../scene-mcp-host.mjs'
import {createDotService} from '../dot-v3-service.mjs'
import {createPrivateHTTP} from '../dot-v3-http.mjs'
import {disableActiveFramePolicy} from '../dot-v4-policy.mjs'
const unavailable=()=>({ok:false,error:'DOT_RUNTIME_UNAVAILABLE'})
const result=value=>({ok:true,value})
const limit=(p,ms)=>Promise.race([p,new Promise((_,reject)=>{const t=setTimeout(()=>reject(Error('DOT_STOP_TIMEOUT')),ms);t.unref?.()})])

export async function openWindowsDotRuntime({scene,visible,store,deliver,tunnel,makeHTTP=createPrivateHTTP,signal=null,stopTimeoutMs=15000}) {
 if(signal?.aborted)throw Error('DOT_RUNTIME_CLOSED')
 if(typeof scene!=='function'||typeof visible!=='function'||!store?.load||typeof deliver!=='function'||typeof tunnel?.start!=='function'||typeof tunnel?.stop!=='function')throw Error('DOT_MAIN_RUNTIME_REQUIRED')
 const deviceToken=randomBytes(32).toString('base64url')
 let dot,remote,started=false,closed=false,paused=false,policyFault=false,stopUnconfirmed=false,epoch=0,timer,maintaining=false,closePromise
 const consent=()=>!paused&&!policyFault&&store.load().activeFrameConsent===true
 const permitted=()=>started&&!closed&&visible()&&!!dot?.localStatus().paired&&consent()
 const host=createSceneHost(scene,{allowAutomatic:permitted,accessAllowed:permitted})
 dot=createDotService({host,deliver,deviceToken,store,leaseMs:86400000,maxLeaseMs:604800000})
 function status(){
  return {...dot.localStatus(),runtimeUnavailable:!started||closed,activeFrameConsent:consent(),storageUnavailable:false,policyFault,stopUnconfirmed,share:host.access()}
 }
 async function disable(){
  ++epoch;paused=true
  try{await disableActiveFramePolicy(store,()=>host.revoke())}catch(e){policyFault=true;throw e}
 }
 async function setConsent(enabled){
  if(!enabled){await disable();return}
  if(consent())return
  const version=++epoch
  await store.saveActiveFrameConsent(true)
  if(closed||version!==epoch)return
  paused=false;policyFault=false
 }
 async function invalidateFrame(){
  dot.invalidateFrame();await host.revoke()
 }
 async function pump(){
  if(maintaining||closed||!started)return
  maintaining=true
  try{
   await dot.maintenance()
   const id=dot.localStatus().activeJob
   if(!id)return
   if(!visible()){await invalidateFrame();return}
   await dot.deliverPending(id).catch(()=>{})
  }finally{maintaining=false}
 }
 async function close(){
  if(closePromise)return closePromise
  closed=true;started=false;paused=true;++epoch;clearInterval(timer)
  dot.closeSession()
  signal?.removeEventListener('abort',aborted)
  closePromise=(async()=>{
   const outcomes=await Promise.allSettled([host.revoke(),limit(Promise.resolve().then(()=>tunnel.stop()),stopTimeoutMs),remote?.close()])
   if(outcomes.some(x=>x.status==='rejected')){stopUnconfirmed=true;throw Error('DOT_RUNTIME_STOP_UNCONFIRMED')}
  })()
  return closePromise
 }
 const aborted=()=>{void close().catch(()=>{})}
 signal?.addEventListener('abort',aborted,{once:true})
 async function control(op,arg){
  if(op==='status')return result(status())
  if(closed||!started)return unavailable()
  try{
   switch(op){
    // These are invoked only after main's existing native one-time consent.
    case 'pairing':await dot.recover();await setConsent(true);if(!visible()||!consent())return {ok:false,error:'NO_SHARED_FRAME'};dot.pair();return result(status())
    case 'consent':if(typeof arg!=='boolean')return {ok:false,error:'INVALID_POLICY'};await setConsent(arg);return result(status())
    case 'submit':
      if(!permitted()||!Number.isSafeInteger(arg?.visit)||arg.visit<0)return {ok:false,error:'DOT_ACTIVE_FRAME_NOT_ALLOWED'}
      const job=await dot.submit(arg);void pump();return result(job)
    case 'job':return result(dot.localJob(arg))
    case 'cancel':return result(dot.cancel(arg))
    case 'disconnect':
      try{await disable()}finally{await dot.revoke();await host.revoke()}
      return result(status())
    default:return {ok:false,error:'INVALID_ACTION'}
   }
  }catch(e){
   // Only known protocol error categories, never unexpected transport/OS text.
   const reason=typeof e?.message==='string'&&/^[A-Z0-9_]{1,80}$/.test(e.message)?e.message:'DOT_RUNTIME_FAILED'
   return {ok:false,error:reason}
  }
 }
 try{
  remote=await makeHTTP(dot)
  if(closed){await remote.close();throw Error('DOT_RUNTIME_CLOSED')}
  // The transport owns its pre-verified binary and its encrypted key. The
  // controller sends an ephemeral device token only to that trusted boundary.
  await tunnel.start({port:remote.port,deviceToken,onFault:()=>{void close().catch(()=>{})}})
  if(closed)throw Error('DOT_RUNTIME_CLOSED')
  started=true;timer=setInterval(()=>void pump(),1000);timer.unref?.()
  return {control,close,host,invalidateFrame}
 }catch(e){try{await close()}catch{throw Error('DOT_RUNTIME_STOP_UNCONFIRMED')};throw Error('DOT_RUNTIME_UNAVAILABLE')}
}
