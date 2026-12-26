import {randomUUID} from 'node:crypto'
import {privateIPC} from './dot-ipc.mjs'
// Normal app main process only. No Electron renderer can attach to a runtime.
export function attachDotEditor({win,ipcMain,origin,channel=process,verifiedParent=false,manager=null,localRuntimeFactory=null,dialog=null,delegationStore=null,connectionDisclosure=null,retryMs=2000,helper=null}){
 const web=win.webContents,pending=new Map();let rpc=null,localRuntime=null,closed=false,connecting=null,closePromise=null
 const lifetime=new AbortController()
 const valid=()=>!closed&&!web.isDestroyed()&&web.getURL()===origin+'/'
 const sender=e=>valid()&&e.sender===web&&e.senderFrame===web.mainFrame
 const visible=()=>valid()&&win.isVisible()&&!win.isMinimized()
 let previewEpoch=0,frameEpoch=0,disclosureFault=false
 // A previous editor could authorize structure/edits but not pixels. Missing is
 // not revocation and is never consent to a new scope. Unknown/fault => denied.
 function decision(){
  try{if(disclosureFault||!connectionDisclosure)return false
   return connectionDisclosure.readIfPresent?connectionDisclosure.readIfPresent():connectionDisclosure.read()===true
  }catch{return false}
 }
 const previewOn=()=>decision()===true
 const sceneTrusted=s=>s?.paired===true&&s.activeFrameConsent===true&&!s.runtimeUnavailable&&!s.storageUnavailable&&!s.storageFault&&!s.policyFault
 const pixelOp=op=>op==='scene_render'||!!connectionDisclosure&&['scene_image_exchange','scene_generate_image'].includes(op)
 function scene(op,args){
  const pe=previewEpoch,fe=frameEpoch
  if(pixelOp(op)&&!previewOn())return Promise.resolve({ok:false,error:'PERMISSION_DENIED'})
  if(!visible()&&op!=='revoke')return Promise.resolve({ok:false,error:'NO_SHARED_FRAME'})
  if(!valid())return Promise.resolve({ok:false,error:'NO_SHARED_FRAME'})
  return new Promise(resolve=>{
   const id=randomUUID()
   const timer=setTimeout(()=>{pending.delete(id);resolve({ok:false,error:'EDITOR_TIMEOUT'})},12000)
   pending.set(id,result=>{clearTimeout(timer);resolve(op!=='revoke'&&(fe!==frameEpoch||!visible())?{ok:false,error:'NO_SHARED_FRAME'}:pixelOp(op)&&(pe!==previewEpoch||!previewOn())?{ok:false,error:'PERMISSION_DENIED'}:result)})
   try{web.send('mogup-scene:request',{id,op,args})}catch{pending.get(id)?.({ok:false,error:'UNAVAILABLE'});pending.delete(id)}
  })
 }
 function receive(e,msg){if(!sender(e)||!msg?.id)return;const done=pending.get(msg.id);if(!done)return;pending.delete(msg.id);done(msg.result)}
 function drain(){for(const done of pending.values())done({ok:false,error:'NO_SHARED_FRAME'});pending.clear()}
 function invalidateFrame(){
  ++frameEpoch;drain()
  if(localRuntime?.invalidateFrame)void localRuntime.invalidateFrame().catch(()=>{})
  else void scene('revoke',{})
 }
 function rendererInvalidated(e){if(sender(e))invalidateFrame()}
 function navigation(_e,_url,inPlace,main){if(main&&!inPlace)invalidateFrame()}
 // The helper is a separate process on macOS: it restarts, and the computer sleeps. Look for it
 // again with a growing pause, through the same signature check. A refused check waits for the person.
 let retryTimer=null,retryWait=retryMs,refused=false
 function retry(){
  if(!manager||closed||refused||retryTimer)return
  retryTimer=setTimeout(()=>{retryTimer=null;void connect()},retryWait);retryTimer.unref?.()
  retryWait=Math.min(60000,retryWait*2)
 }
 function wake(){
  if(!manager||closed||refused||rpc?.connected())return
  clearTimeout(retryTimer);retryTimer=null;retryWait=retryMs;void connect()
 }
 function disconnected(){invalidateFrame();retry()}
 // Why there is no connection, in one word for the settings window. No paths, keys or raw errors.
 const link=()=>refused?'refused':connecting?'connecting':manager||localRuntimeFactory?'waiting':'missing'
 const offline=()=>({paired:false,runtimeUnavailable:true,link:link(),helper:helper?.reason()??null,canRestart:!!localRuntimeFactory||helper?.canRestart()===true})
 // The person pressed Restart helper. Windows opens its helper inside the editor; macOS starts the owner's launch agent.
 async function restart(){
  if(localRuntimeFactory||!helper)return connect({byPerson:true})
  try{await helper.restart()}catch(e){return {ok:false,error:e.message}}
  refused=false;clearTimeout(retryTimer);retryTimer=null;retryWait=retryMs;retry()
  return {ok:true}
 }
 function attachTrusted(c){rpc=privateIPC(c,{role:'editor',handle:scene,onClose:disconnected})}
 if(verifiedParent===true&&channel.connected&&typeof channel.send==='function')attachTrusted(channel)
 async function connect({byPerson=false}={}){
   if(byPerson)refused=false
   if(closed||(!manager&&!localRuntimeFactory))return {ok:false,error:'DOT_RUNTIME_UNAVAILABLE'}
   if(connecting)return connecting
   connecting=(async()=>{try{
     if(rpc?.connected())return {ok:true}
     if(localRuntime){
      const status=await localRuntime.control('status')
      if(status?.ok&&!status.value?.runtimeUnavailable)return {ok:true}
      const stale=localRuntime;await stale.close();if(localRuntime===stale)localRuntime=null
     }
     if(closed)return {ok:false,error:'DOT_DISCONNECTED'}
     if(localRuntimeFactory){
      // Factory supplied only by trusted ordinary main, never renderer IPC.
      const runtime=await localRuntimeFactory({scene,visible,signal:lifetime.signal,recover:byPerson});if(closed){await runtime.close();return {ok:false,error:'DOT_DISCONNECTED'}}localRuntime=runtime
     }else{
      const h=manager.connect();let c
      try{c=await h.peer}catch(e){refused=e?.message==='DOT_PEER_IDENTITY_DENIED'||h.child?.exitCode===6;throw e}
      if(closed){c.disconnect();return {ok:false,error:'DOT_DISCONNECTED'}}attachTrusted(c);retryWait=retryMs
     }
     return {ok:true}
    }catch{retry();return {ok:false,error:refused?'DOT_PEER_IDENTITY_DENIED':'DOT_TRUSTED_RUNTIME_UNAVAILABLE'}}})()
   try{return await connecting}finally{connecting=null}
 }
 if(manager||localRuntimeFactory)void connect() // status polling never starts a connection
 ipcMain.on('mogup-scene:result',receive)
 ipcMain.on('mogup-scene:invalidated',rendererInvalidated)
 win.on('hide',invalidateFrame);win.on('minimize',invalidateFrame)
 web.on('render-process-gone',invalidateFrame);web.on('did-start-navigation',navigation)
 ipcMain.handle('mogup-dot:action',async(e,op,arg)=>{
   if(!sender(e))return {ok:false,error:'FORBIDDEN'}
   if(op==='delegation'||op==='saveDelegation'){
     if(!visible()||!delegationStore)return {ok:false,error:'DOT_PREFERENCES_UNAVAILABLE'}
     try{return {ok:true,value:op==='delegation'?delegationStore.read():delegationStore.save(arg)}}
     catch{return {ok:false,error:'DOT_PREFERENCES_UNAVAILABLE'}}
   }
   if(op==='shareImage'||op==='previewPreference'||op==='savePreviewPreference')return {ok:false,error:'INVALID_ACTION'}
   if(op==='reconnect')return connect({byPerson:true})
   if(op==='restart')return restart()
   if(!localRuntime&&!rpc?.connected())return op==='status'?{ok:true,value:offline()}:{ok:false,error:'DOT_RUNTIME_UNAVAILABLE'}
   if((op==='pairing'||op==='consent'&&arg===true)&&dialog){const {response}=await dialog.showMessageBox(win,{type:'question',title:'Dot',message:'Allow your personal Dot to work with the open frame?',detail:'At your request Dot can see and change the open frame, including visible logos and the image on the canvas. There is no continuous screen capture and no access to hidden objects, other projects or files.',buttons:['Cancel','Allow'],defaultId:0,cancelId:0});if(response!==1)return {ok:false,error:'CANCELLED'}}
   if(op==='submit'&&!visible())return {ok:false,error:'NO_SHARED_FRAME'}
   const dispatch=(operation,a)=>localRuntime?localRuntime.control(operation,a):rpc.call(operation,a)
   if((op==='consent'&&arg===false)||op==='disconnect'){
     ++previewEpoch;disclosureFault=true
     let saved=true;try{connectionDisclosure?.save(false)}catch{saved=false}
     const result=await dispatch(op,arg);if(!saved)return {ok:false,error:'DOT_PREFERENCES_UNAVAILABLE'};return result
   }
   if(op==='pairing'||op==='consent'&&arg===true){
     const result=await dispatch(op,arg)
     if(result?.ok&&connectionDisclosure&&dialog){
       try{connectionDisclosure.save(true);disclosureFault=false}catch{disclosureFault=true;return {ok:false,error:'DOT_PREFERENCES_UNAVAILABLE'}}
     }
     return result
   }
   if(op==='status'){
     const result=await dispatch(op,arg)
     if(result?.ok&&result.value?.paired&&connectionDisclosure){
       const stored=decision(),active=sceneTrusted(result.value)&&stored!==false
       return {ok:true,value:{...result.value,activeFrameConsent:active,previewAllowed:active&&stored===true,connectionDisclosureRequired:stored!==true}}
     }
     if(result?.ok&&result.value?.runtimeUnavailable)return {ok:true,value:{...result.value,canRestart:!!localRuntimeFactory}}
     return result
   }
   if(op==='submit'&&arg?.referenceImages!==undefined&&!delegationStore)return {ok:false,error:'DOT_RUNTIME_UPDATE_REQUIRED'}
   if(op==='submit'&&delegationStore){
     const activeRuntime=localRuntime,activePeer=rpc,submitEpoch=frameEpoch
     const first=decision(),epoch=previewEpoch
     // Capture at explicit Send, never after an asynchronous UI preference change.
     let choice;try{choice=delegationStore.read()}catch{return {ok:false,error:'DOT_PREFERENCES_UNAVAILABLE'}}
     const state=await dispatch('status')
     if(!visible()||submitEpoch!==frameEpoch||localRuntime!==activeRuntime||rpc!==activePeer)return {ok:false,error:'NO_SHARED_FRAME'}
     if(state?.value?.delegationPreferenceVersion!==1)return {ok:false,error:'DOT_RUNTIME_UPDATE_REQUIRED'}
     if(arg?.referenceImages!==undefined&&state?.value?.referenceImagesVersion!==1)return {ok:false,error:'DOT_RUNTIME_UPDATE_REQUIRED'}
     const latest=decision()
     if(connectionDisclosure&&(!sceneTrusted(state?.value)||first===false||latest===false||epoch!==previewEpoch))return {ok:false,error:'DOT_CONNECTION_CONSENT_REQUIRED'}
     const allowPixels=first===true&&latest===true
     if(!allowPixels&&(arg?.referenceImages!==undefined||connectionDisclosure&&(arg?.imageRequestId||arg?.imageBackend)))return {ok:false,error:'DOT_PREVIEW_CONSENT_REQUIRED'}
     if(arg?.referenceImages!==undefined){
       const refs=arg.referenceImages
       if(!Array.isArray(refs)||refs.length<1||refs.length>6||refs.some(v=>typeof v!=='string'||v.length<1||v.length>1500000)||refs.reduce((n,v)=>n+v.length,0)>2800000)return {ok:false,error:'INVALID_REFERENCE_IMAGE'}
     }
     arg={...arg,delegationPreference:choice,previewAllowed:allowPixels} // main-owned value wins
   }
   return dispatch(op,arg)
 })
 function close(){
  if(closed)return closePromise||Promise.resolve()
  closed=true;clearTimeout(retryTimer);lifetime.abort();drain();rpc?.close();manager?.close()
  ipcMain.off('mogup-scene:invalidated',rendererInvalidated);win.off('hide',invalidateFrame);win.off('minimize',invalidateFrame);web.off('render-process-gone',invalidateFrame);web.off('did-start-navigation',navigation)
  ipcMain.off('mogup-scene:result',receive);ipcMain.removeHandler('mogup-dot:action')
  closePromise=(async()=>{if(connecting)await connecting;if(localRuntime)await localRuntime.close()})()
  closePromise.catch(()=>{})
  return closePromise
 }
 win.once('closed',()=>{void close().catch(()=>{})})
 return {close,wake,attached:()=>!!localRuntime||!!rpc?.connected()}
}
