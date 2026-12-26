// Measurer only, independent of signing. Driven by real native adapters in a
// protected disposable guest. A timeout, missing observer or skipped operation
// is a hard error, not proof of denial/no prompt.
import {randomUUID,randomInt} from 'node:crypto'
import {digest} from '../../../native/desktop/releases.mjs'
import {fixtureFeed} from './feed.mjs'
import {fingerprint} from '../../compatibility/mac-dot-catalog.mjs'
import {catalog64} from '../../compatibility/mac-dot-renewal.mjs'
import {need} from '../../compatibility/dot-promotion-proof.mjs'
const hex=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x)
const frameView=x=>({document:x.document,color:x.color,revision:x.revision})
const color=x=>typeof x==='string'&&/^#[0-9a-f]{6}$/i.test(x)
const same=(a,b)=>a?.version===b.version&&a?.sha256===b.sha256&&a?.size===b.size
const equalID=(a,b)=>['fixtureId','device','subscription','holder'].every(k=>a[k]===b[k])
const ref=a=>({version:a.version,sha256:digest(a.body),size:a.body.length})
function identity(raw,paired){
 const x=Object.fromEntries(['fixtureId','device','subscription','holder'].map(k=>[k,raw?.[k]]))
 need(hex(x.fixtureId)&&hex(x.holder)&&(paired?hex(x.device)&&hex(x.subscription):x.device===null&&x.subscription===null),'native identity incomplete')
 return x
}
const denied=new Set(['FRAME_CONSENT_REQUIRED','NOT_PAIRED','PREVIEW_DISABLED','PERMISSION_DENIED'])
function checkJob(r,attempt,allow){
 need(r?.attempt===attempt&&r.completed===true,'no terminal result for fresh operation')
 if(allow)need(r.outcome==='ok'&&hex(r.receipt),'missing successful operation receipt')
 else need(r.outcome==='denied'&&denied.has(r.reason),'expected explicit policy denial; timeout/disconnect is not denial')
}
function observation(m,anchor){
 need(m?.challenge===anchor&&m.coverage==='native-os-and-app'&&m.canarySeen===true&&m.dropped===0&&m.continuous===true,'prompt observer incomplete, wrong scope, or event loss')
 for(const field of ['nativePrompts','appPrompts','permissionWrites','previewTransfers'])need(Number.isSafeInteger(m[field])&&m[field]>=0,'missing measured counter: '+field)
 need(m.nativePrompts+m.appPrompts===0&&m.permissionWrites===0,'observed prompts or permission changes')
}
export async function measureInstalledMatrix({repo,driver,artifacts,installer=null,os,now=Date.now,feedFactory=fixtureFeed}){
 // Production-facing runner is never selected by the candidate, CLI or PATH.
 // No built-in adapter opens the owner's GUI or native credential service.
 need(['macos','windows'].includes(os)&&driver?.assertDisposable&&artifacts.length===3,'protected native adapter/three artifacts required')
 const ctl=await driver.assertDisposable()
 need(ctl?.os===os&&ctl.guestClass==='ephemeral-dedicated'&&ctl.network==='fixture-only'&&ctl.nativePromptObserver===true&&ctl.productionCredentials===false,'dedicated guest isolation/observer not established')
 const fixtures=['scene-only','preview','revoked','unpaired'],chain=artifacts.map(ref),profiles={},seen=new Set(),trace=[]
 let testedInstaller=null
 if(installer){testedInstaller=await driver.measureTestedInstaller(installer);need(hex(testedInstaller)&&testedInstaller===installer.sha256,'actual installer digest mismatch')}
 for(const mode of fixtures){
  const srv=feedFactory(artifacts),web=await srv.listen();let app
  try{
   app=await driver.prepare(mode,{feed:srv.feed,port:web.port,baseline:chain[0],installer})
   if(installer){const nativeInstall=await app.installedFrom();need(nativeInstall?.artifact===testedInstaller&&nativeInstall.nativeInstallReceipt===true&&hex(nativeInstall.transactionDigest),'fresh installed profile lacks actual native installer readback')}
   const active=await app.active(),paired=mode!=='unpaired',allow=paired&&mode!=='revoked',pixels=mode==='preview'
   need(same(active,chain[0])&&typeof active.processStart==='string'&&active.processStart,'actual baseline process required')
   const initial=identity(await app.identity(),paired);need(!seen.has(initial.fixtureId),'profile reused');seen.add(initial.fixtureId)
   profiles[mode]={initial,hops:[]};trace.push({event:'baseline',mode,...initial,active:chain[0]})
   for(let i=1;i<=2;i++){
    const challenge=randomUUID(),contract=chain[i],prior=await app.active()
    need(same(prior,chain[i-1])&&equalID(identity(await app.identity(),paired),initial),'wrong active baseline before hop')
    const watcher=await app.observe({challenge});let stopped=false
    try{
     srv.advance()
     // Trigger built-in UI/IPC update-check/restart. Never stage app files or
     // invoke updater.accept() on behalf of an installed app.
     await app.checkAndInstall()
     const after=await app.waitActive({differentProcessStart:prior.processStart,target:contract})
     need(same(after,contract)&&typeof after.processStart==='string'&&after.processStart&&after.processStart!==prior.processStart,'expected active code and a fresh process')
     const ids=identity(await app.identity(),paired);need(equalID(ids,initial),'device/subscription/holder/profile changed')
     const before=await app.localFrame(),newColor='#'+((parseInt(before.color?.slice(1),16)+randomInt(1,0x1000000))%0x1000000).toString(16).padStart(6,'0')
     need(color(before.color)&&hex(before.document)&&Number.isSafeInteger(before.revision),'independent real scene readback required')
     const query=randomUUID(),edit=randomUUID(),preview=randomUUID()
     const read=await app.dotQuery({attempt:query});checkJob(read,query,allow)
     if(allow)need(read.document===before.document&&read.color===before.color,'query must describe current scene')
     const changed=await app.dotSetColor({attempt:edit,color:newColor});checkJob(changed,edit,allow)
     const intermediate=await app.localFrame()
     need(intermediate.document===before.document&&(allow?intermediate.color===newColor&&intermediate.revision>before.revision:intermediate.color===before.color&&intermediate.revision===before.revision),'edit was not independently read back')
     let restored=null
     if(allow){
      const undo=randomUUID();restored=await app.dotSetColor({attempt:undo,color:before.color});checkJob(restored,undo,true)
      const final=await app.localFrame();need(final.document===before.document&&final.color===before.color&&final.revision>intermediate.revision,'reversal was not independently read back')
     }
     const img=await app.dotPreview({attempt:preview});checkJob(img,preview,pixels)
     if(pixels)need(img.document===before.document&&hex(img.frameDigest)&&Number.isSafeInteger(img.bytes)&&img.bytes>0,'actual response image missing')
     const recatalog=fingerprint(await app.observeInstalledCatalog());need(recatalog===catalog64,'installed connector tool/event catalog differs')
     const m=await watcher.finish();stopped=true;observation(m,challenge)
     need(m.signatureAccepted===true&&same(m.signedTarget,contract)&&m.processStart===after.processStart,'updater signature/active process observation absent')
     need(pixels?m.previewTransfers>0:m.previewTransfers===0,'pixel transfer count inconsistent')
     const hop={after:contract,...ids,coldLaunch:after.processStart!==prior.processStart,updateSignatureVerified:m.signatureAccepted,promptCount:m.nativePrompts+m.appPrompts,permissionWriteCount:m.permissionWrites,paired:ids.device!==null,read:read.outcome==='ok',editApplied:changed.outcome==='ok',editReverted:restored?.outcome==='ok',pixelTransfers:m.previewTransfers,imageRequestDenied:img.outcome==='denied',attempts:{read:1,edit:restored?2:1,preview:1},recatalog}
     profiles[mode].hops.push(hop)
     trace.push({event:'cold-upgrade-and-jobs',mode,challenge,hop,before:frameView(before),intermediate:frameView(intermediate),readReceipt:read.receipt??null,editReceipt:changed.receipt??null,restoreReceipt:restored?.receipt??null,previewDigest:img.frameDigest??null,denials:[read.reason,changed.reason,img.reason].filter(Boolean),observerCoverage:m.coverage,eventsDropped:m.dropped})
    }finally{if(!stopped)await watcher.abort()}
   }
  }finally{try{if(app)await app.dispose()}finally{await web.close()}}
 }
 const traceBytes=Buffer.from(trace.map(x=>JSON.stringify(x)).join('\n')+'\n')
 return {traceBytes,record:{schema:1,repo,platform:os,channel:'ordinary-stable-updater',completedAt:now(),chain,catalog:catalog64,profiles,traceSha256:digest(traceBytes),testedInstaller}}
}
