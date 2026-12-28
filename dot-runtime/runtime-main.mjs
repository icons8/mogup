// Private runtime candidate: preserve V4 owner binding and encrypted subscription.
// No production scene window, no local document import, no credential handoff.
import {app,safeStorage} from 'electron'
import {readFile,mkdir,writeFile,unlink,rename} from 'node:fs/promises'
import {join} from 'node:path'
import {writeFileSync,renameSync,unlinkSync} from 'node:fs'
import {randomUUID} from 'node:crypto'
import {servePeers} from './peer-loop.mjs'
import {createDotService} from './dot-v3-service.mjs'
import {createPrivateHTTP} from './dot-v3-http.mjs'
import {privateOwnerBinding} from './dot-v3-store.mjs'
import {deliverWebhook,proxyFromProfile,callbackReason} from './dot-v3-webhook.mjs'
import {disableActiveFramePolicy} from './dot-v4-policy.mjs'
import {productionSession} from './production-session.mjs'
import {openTrustedManager} from '../server/dot-trusted-manager.mjs'
import {openBrokerClient} from './macos/broker-client.mjs'
import {migrateLegacyRecord,openBrokerRecordStore} from './macos/broker-store.mjs'
import {BROKER_SHA,BROKER_REQUIREMENT} from './macos/broker-seal.mjs'
const migrationMode=process.argv.includes('--mogup-dot-migrate-storage')
const title='Mogup MCP Pilot V3 Private',profile=join(app.getPath('appData'),title)
await mkdir(profile,{recursive:true,mode:0o700})
const startupPath=join(profile,'startup-status.json')
let lastStartupStage=null
function startupStage(stage){
 const previous=lastStartupStage;lastStartupStage=stage
 const tmp=startupPath+'.'+randomUUID()+'.tmp'
 try{writeFileSync(tmp,JSON.stringify({stage,previous,at:new Date().toISOString()}),{flag:'wx',mode:0o600});renameSync(tmp,startupPath)}catch{try{unlinkSync(tmp)}catch{}}
}
startupStage('ENTRY')
app.setName(title);app.setPath('userData',profile);app.setPath('sessionData',profile);app.setAppLogsPath(join(profile,'logs'))
const deviceToken=process.env.MOGUP_V3_DEVICE_TOKEN;delete process.env.MOGUP_V3_DEVICE_TOKEN
const runId=process.env.MOGUP_V3_RUN_ID;delete process.env.MOGUP_V3_RUN_ID
if(migrationMode?(process.argv.includes('--mogup-dot-v3')||deviceToken||runId):(!process.argv.includes('--mogup-dot-v3')||typeof deviceToken!=='string'||deviceToken.length<32))app.exit(2)
if(!app.requestSingleInstanceLock()){startupStage('LOCK_REFUSED');app.exit(2)}
startupStage('LOCK_OK')
let manager,store,dot,remote,link,closing=false,policyPaused=false,policyFault=false,policyEpoch=0
const stop=new AbortController()
let callbackState='ready',callbackReasonCategory=null,callbackHTTP=null
const callbackStatusPath=join(profile,'callback-status.json'),readyPath=join(profile,'http-ready.json')
let statusWrite=Promise.resolve()
function diagnostic(phase,reason=null,httpStatus=null){
 callbackState=phase;callbackReasonCategory=reason;callbackHTTP=httpStatus
 const record={phase,reason,httpStatus,at:new Date().toISOString()}
 statusWrite=statusWrite.then(async()=>{const tmp=callbackStatusPath+'.tmp';await writeFile(tmp,JSON.stringify(record),{mode:0o600});await rename(tmp,callbackStatusPath)}).catch(()=>{})
}
const consent=()=>!policyPaused&&!policyFault&&store?.load().activeFrameConsent===true
const accessAllowed=()=>!!dot&&dot.localStatus().paired&&consent()
const session=productionSession({canEdit:accessAllowed,handleControl,onDetach:()=>{
 const active=dot?.localStatus().activeJob;if(active)dot.cancel(active)
}})
async function disable(){
 policyEpoch++;policyPaused=true
 try{await disableActiveFramePolicy(store,()=>session.host.revoke())}catch(e){policyFault=true;throw e}
}
async function setConsent(enabled){
 if(!store)throw Error('DOT_SECURE_STORAGE_UNAVAILABLE')
 if(!enabled){await disable();return}
 const epoch=++policyEpoch
 if(consent())return
 // Native ordinary editor has explicitly confirmed one-time consent before forwarding here.
 await store.saveActiveFrameConsent(true)
 if(epoch!==policyEpoch)return
 policyPaused=false;policyFault=false
}
const status=()=>({...dot.localStatus(),storageUnavailable:!store,activeFrameConsent:consent(),policyFault,share:session.host.access()})
async function handleControl(op,arg){
 try{
  let value
  switch(op){
   case 'status':value=status();break
   case 'pairing':await dot.recover();await setConsent(true);dot.pair();value=status();break
   case 'consent':if(typeof arg!=='boolean')throw Error('INVALID_POLICY');await setConsent(arg);value=status();break
   case 'submit':if(!accessAllowed()||!Number.isSafeInteger(arg?.visit)||arg.visit<0)throw Error('DOT_ACTIVE_FRAME_NOT_ALLOWED');value=await dot.submit(arg);void pump();break
   case 'job':value=dot.localJob(arg);break
   case 'cancel':value=dot.cancel(arg);break
   case 'disconnect':try{await disable()}finally{await dot.revoke();await session.host.revoke()}value=status();break
   default:throw Error('INVALID_ACTION')
  }
  return {ok:true,value}
 }catch(err){return {ok:false,error:err.message}}
}
async function pump(){if(!dot||closing)return;await dot.maintenance();const id=dot.localStatus().activeJob;if(id)await dot.deliverPending(id).catch(()=>{})}
let timer
async function start(){
 startupStage('MANAGER_BEGIN')
 manager=openTrustedManager('runtime') // fail before cloud readiness if signed policy cannot verify
 startupStage('MANAGER_OK')
 const routeSource=await readFile(join(app.getPath('home'),'.local/share/mogup-tunnel-pilot/profiles/mogup-private-pilot.yaml'),'utf8')
 const proxy=proxyFromProfile(routeSource)
 const ids=[...routeSource.matchAll(/^\s*tunnel_id\s*:\s*["']?(tunnel_(?:[a-z0-9]{4}_)?[a-z0-9]{32})["']?\s*$/gm)]
 if(ids.length!==1)throw Error('INVALID_OWNER_BINDING')
 startupStage('STORE_BEGIN')
 const request=openBrokerClient({sha:BROKER_SHA,requirement:BROKER_REQUIREMENT,verifier:join(process.resourcesPath,'dot-verify-peer')})
 const config={dir:join(profile,'dot-secure-state'),binding:privateOwnerBinding(ids[0][1]),device:manager.expectedDeviceDigest(),request}
 if(migrationMode){
  // No listener/session/network, no REPL, no generic decrypt. Only the owner-approved signed migration runner starts this mode.
  startupStage('BROKER_MIGRATION_BEGIN')
  await migrateLegacyRecord({...config,safeStorage});startupStage('BROKER_MIGRATION_VERIFIED');app.exit(0);return
 }
 store=await openBrokerRecordStore(config)
 startupStage('STORE_OK')
 dot=createDotService({host:session.host,deviceToken,store,leaseMs:86400000,maxLeaseMs:604800000,diagnostic,deliver:async packet=>{
  diagnostic('callback_begin');try{const r=await deliverWebhook(packet,{proxy});diagnostic('callback_http',null,r.status);return r}catch(e){diagnostic('callback_failed',callbackReason(e));throw e}
 }})
 // Without a pairing the helper still starts. It gives no access to the scene, but the owner can link Dot again with a new code.
 startupStage(dot.localStatus().paired?'PAIR_RESTORED':'PAIR_REQUIRED')
 remote=await createPrivateHTTP(dot)
 startupStage('HTTP_BOUND')
 // First local listener verified by signed native manager; no scene is shared yet.
 startupStage('RELAY_BEGIN')
 link=manager.connect();await link.ready
 startupStage('RELAY_LISTENING')
 await writeFile(readyPath,JSON.stringify({port:remote.port,deviceId:dot.localStatus().deviceId,runId}),{mode:0o600})
 startupStage('HTTP_READY')
 timer=setInterval(()=>void pump(),1000);timer.unref()
 // Listens again after the editor closes, the computer sleeps or the relay fails; never after a failed identity check.
 await servePeers({manager,session,first:link,report:diagnostic,signal:stop.signal})
}
let stopping=false
app.on('before-quit',e=>{
 if(stopping)return
 stopping=true;closing=true;stop.abort();e.preventDefault()
 clearInterval(timer);dot?.closeSession();manager?.close()
 Promise.race([Promise.allSettled([remote?.close(),unlink(readyPath),statusWrite]),new Promise(r=>setTimeout(r,3000))]).finally(()=>app.quit())
})
// Do not top-level await app.whenReady(): Electron waits for ESM entry evaluation.
async function launch(){startupStage('WAIT_READY');await app.whenReady();startupStage('APP_READY');app.dock?.hide();await start()}
launch().catch(err=>{const known=['DOT_BROKER_MIGRATION_REQUIRED','DOT_BROKER_AUTHORIZATION_REQUIRED','DOT_BROKER_STATE_DENIED','DOT_BROKER_PEER_DENIED','DOT_BROKER_TIMEOUT','DOT_LEGACY_AUTHORIZATION_REQUIRED'];startupStage(known.includes(err?.message)?err.message:'START_FAILED');if(migrationMode){app.exit(3);return};diagnostic('trusted_runtime_failed');app.quit()})
