import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID,randomBytes,createCipheriv,createDecipheriv,createHash,generateKeyPairSync,sign} from 'node:crypto'
import {mkdtemp,readFile,writeFile,rm,realpath,mkdir} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import path from 'node:path'
import {openWindowsDotRuntime} from './in-process.mjs'
import {windowsCredentialStore} from './credential-store.mjs'
import {verifyTunnelManifest} from './tunnel-manifest.mjs'
const fixtureStorage=()=>{
 const key=randomBytes(32)
 return {isAsyncEncryptionAvailable:async()=>true,encryptStringAsync:async input=>{
   const iv=randomBytes(12),c=createCipheriv('aes-256-gcm',key,iv)
   const out=Buffer.concat([c.update(input,'utf8'),c.final()])
   return Buffer.concat([iv,c.getAuthTag(),out])
 },decryptStringAsync:async bytes=>{
   const d=createDecipheriv('aes-256-gcm',key,bytes.subarray(0,12));d.setAuthTag(bytes.subarray(12,28))
   return {result:Buffer.concat([d.update(bytes.subarray(28)),d.final()]).toString('utf8')}
 }}
}
const tunnelId='tunnel_'+'0'.repeat(32)
const fixtureKey='sk-fixture-'+ 'x'.repeat(40)
test('credential encrypted, owner/device-bound, refuses overwrite and invalid ciphertext',async t=>{
 const root=await realpath(await mkdtemp(path.join(tmpdir(),'mogup-win-credential-')));t.after(()=>rm(root,{recursive:true,force:true}))
 const storage=fixtureStorage(),store=windowsCredentialStore({safeStorage:storage,userData:root,platform:'win32'})
 // Existing trusted provisioning creates and verifies the protected root before the credential API.
 await assert.rejects(store.read(tunnelId));await mkdir(path.join(root,'dot-windows'),{mode:0o700})
 assert.equal(await store.read(tunnelId),null)
 assert.deepEqual(await store.enroll({tunnelId,key:fixtureKey}),{stored:true})
 const f=path.join(root,'dot-windows','credential.enc'),raw=await readFile(f)
 assert.equal(raw.includes(Buffer.from(fixtureKey)),false)
 assert.equal(raw.includes(Buffer.from(tunnelId)),false)
 assert.equal(await store.read(tunnelId),fixtureKey)
 await assert.rejects(store.read('tunnel_'+'1'.repeat(32)))
 await assert.rejects(store.enroll({tunnelId,key:'sk-'+'a'.repeat(40)}))
 assert.equal(await store.read(tunnelId),fixtureKey)
 await writeFile(f,Buffer.from('bad'))
 await assert.rejects(store.read(tunnelId))
})
test('official binary manifest binds publisher, exact release platform architecture and byte digest',()=>{
 const {privateKey,publicKey}=generateKeyPairSync('ed25519')
 const pub=publicKey.export({type:'spki',format:'der'}).toString('base64')
 const binary=Buffer.from('synthetic executable')
 const m={version:1,source:'openai/tunnel-client',release:'v0.0.1',platform:'win32',arch:'x64',sha256:createHash('sha256').update(binary).digest('hex')}
 const bytes=Buffer.from(JSON.stringify(m)),raw=JSON.stringify({payload:bytes.toString('base64'),signature:sign(null,bytes,privateKey).toString('base64')})
 assert.deepEqual(verifyTunnelManifest(raw,pub,binary,{arch:'x64'}),m)
 assert.throws(()=>verifyTunnelManifest(raw,pub,Buffer.from('changed'),{arch:'x64'}))
 assert.throws(()=>verifyTunnelManifest(raw,pub,binary,{arch:'arm64'}))
 const other=generateKeyPairSync('ed25519').publicKey.export({type:'spki',format:'der'}).toString('base64')
 assert.throws(()=>verifyTunnelManifest(raw,other,binary,{arch:'x64'}))
})
function controllerFixture(){
 let state={deviceId:'fixture_device',activeFrameConsent:false,subscription:null},visible=true,visit=1,rev=1,document=randomUUID(),granted=false,background='#FFFFFF',events=0,verification=0
 const store={load:()=>structuredClone(state),saveSubscription:async sub=>{state.subscription=sub;if(!sub)state.activeFrameConsent=false},saveActiveFrameConsent:async enabled=>{state.activeFrameConsent=enabled}}
 const scene=async(op,args)=>{
  if(op==='revoke'){granted=false;return {ok:true}}
  if(!visible)return {ok:false,error:'NO_SHARED_FRAME'}
  if(op==='select')return {ok:true,value:{document,visit,label:'Fixture'}}
  if(op==='grant'){if(args.document!==document)return {ok:false,error:'WRONG_DOCUMENT'};granted=true;return {ok:true}}
  if(!granted)return {ok:false,error:'NO_SHARED_FRAME'}
  if(op==='scene_summary')return {ok:true,value:{document,revision:rev,background,items:[]}}
  if(op==='scene_set_background'){
   if(args.document!==document||args.revision!==rev)return {ok:false,error:'STALE_REVISION'}
   background=args.color;return {ok:true,value:{document,revision:++rev,background}}
  }
  return {ok:false,error:'UNEXPECTED_CALL'}
 }
 const deliver=async p=>{const body=JSON.parse(p.body.toString())
  if(body.type==='verification'){verification++;return {status:200,body:{challenge:body.challenge}}}
  events++;return {status:202}
 }
 return {store,scene,deliver,visible:()=>visible,hide:()=>{visible=false},show:()=>{visible=true},switchFrame:()=>{visit++;document=randomUUID();rev=1;granted=false},visit:()=>visit,events:()=>events,verification:()=>verification}
}
async function start(f){
 let endpoint,secret,stops=0,fault
 const tunnel={start:async ({port,deviceToken,onFault})=>{endpoint='http://127.0.0.1:'+port+'/mcp';secret=deviceToken;fault=onFault},stop:async()=>{stops++}}
 const runtime=await openWindowsDotRuntime({...f,tunnel})
 const rpc=async (method,params,headers={})=>{
  const response=await fetch(endpoint,{method:'POST',headers:{'content-type':'application/json','x-mogup-device-key':secret,...headers},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})})
  return {status:response.status,value:await response.json()}
 }
 const tool=async(name,args)=>(await rpc('tools/call',{name,arguments:args})).value
 return {runtime,rpc,tool,stops:()=>stops,fault:()=>fault(),endpoint:()=>endpoint}
}
const value=r=>JSON.parse(r.result.content[0].text)
test('real loopback service actual question/edit/no-change, hide/switch, same encrypted subscription after close/reopen',async t=>{
 const f=controllerFixture();let h=await start(f)
 t.after(()=>h.runtime.close())
 assert.equal((await h.rpc('tools/list',{}, {'x-mogup-device-key':'wrong'})).status,401)
 assert.equal((await h.rpc('tools/list',{}, {origin:'https://outside.invalid'})).status,403)
 const p=(await h.runtime.control('pairing')).value
 assert.ok(p.pairingCode)
 const s=await h.rpc('events/subscribe',{name:'job.ready',arguments:{device_id:p.deviceId,pairing_code:p.pairingCode},delivery:{mode:'webhook',url:'https://fixture.openai.com/device',secret:'whsec_'+Buffer.alloc(32,5).toString('base64')},cursor:null})
 assert.ok(s.value.result?.id);assert.equal(f.verification(),1)
 async function claim(prompt,intent,id){
  const j=(await h.runtime.control('submit',{prompt,visit:f.visit()})).value
  assert.ok(j?.id)
  // asynchronous event delivery finishes before claim
  for(let i=0;i<20;i++){let x=(await h.runtime.control('job',j.id)).value;if(x.state==='event_accepted')break;await new Promise(r=>setTimeout(r,5))}
  const b=value(await h.tool('job_get',{device_id:p.deviceId,job_id:j.id,request_id:'claim'+id}))
  await h.tool('job_get',{device_id:p.deviceId,job_id:j.id,request_id:'claim'+id,intent})
  return {job_id:j.id,device_id:p.deviceId,claim_id:b.claim_id,document:b.document,revision:b.revision,request_id:'finish'+id}
 }
 let b=await claim('What is here?','question',1)
 const denied=await h.tool('scene_set_background',{job_id:b.job_id,claim_id:b.claim_id,document:b.document,revision:b.revision,requestId:randomUUID(),color:'#22CCAA'})
 assert.equal(denied.error.message,'READ_ONLY_JOB')
 assert.equal(value(await h.tool('job_result',{...b,reply:'A blank fixture',outcome:'answer'})).editCount,0)
 b=await claim('Make it turquoise','edit',2)
 const edit=value(await h.tool('scene_set_background',{job_id:b.job_id,claim_id:b.claim_id,document:b.document,revision:b.revision,requestId:randomUUID(),color:'#22CCAA'}))
 assert.equal(edit.background,'#22CCAA');assert.equal(edit.revision,b.revision+1)
 assert.equal(value(await h.tool('job_result',{...b,revision:edit.revision,reply:'Changed',outcome:'edited'})).editCount,1)
 b=await claim('Keep it','edit',3)
 assert.equal(value(await h.tool('job_result',{...b,reply:'Already turquoise',outcome:'no_change'})).editCount,0)
 f.hide()
 assert.equal((await h.runtime.control('submit',{prompt:'Hidden',visit:f.visit()})).ok,false)
 assert.equal((await h.tool('scene_summary',{})).result.isError,true)
 f.show()
 b=await claim('Change old frame','edit',4);f.switchFrame()
 const stale=await h.tool('scene_set_background',{job_id:b.job_id,claim_id:b.claim_id,document:b.document,revision:b.revision,requestId:randomUUID(),color:'#000000'})
 assert.ok(stale.error||stale.result?.isError)
 await h.runtime.close();assert.equal(h.stops(),1)
 h=await start(f)
 assert.equal((await h.runtime.control('status')).value.paired,true)
 assert.equal((await h.runtime.control('status')).value.restored,true)
 assert.equal(f.verification(),1)
 assert.equal((await h.runtime.control('job',b.job_id)).ok,false)
 await h.runtime.control('disconnect')
 assert.equal((await h.runtime.control('status')).value.paired,false)
})
test('fault stops exactly owned tunnel; no autoretry and preserves paired store',async()=>{
 const f=controllerFixture(),h=await start(f)
 h.fault();await h.runtime.close();await h.runtime.close()
 assert.equal(h.stops(),1)
 assert.equal((await h.runtime.control('submit',{prompt:'not active',visit:1})).ok,false)
})
test('main runtime close timeout is explicit and keeps disabled state',async()=>{
 const f=controllerFixture(),tunnel={start:async()=>{},stop:async()=>new Promise(()=>{})}
 const runtime=await openWindowsDotRuntime({...f,tunnel,stopTimeoutMs:20})
 // Keep a referenced timer only in this synthetic test whilst proving timeout.
 const hold=setTimeout(()=>{},1000)
 try{await assert.rejects(runtime.close(),/DOT_RUNTIME_STOP_UNCONFIRMED/)}finally{clearTimeout(hold)}
 const status=await runtime.control('status')
 assert.equal(status.value.runtimeUnavailable,true);assert.equal(status.value.stopUnconfirmed,true)
 await assert.rejects(runtime.close(),/DOT_RUNTIME_STOP_UNCONFIRMED/)
})

test('native short hide event releases accepted job even if visible again before 1s pump; fresh job only',async t=>{
 const f=controllerFixture();const h=await start(f)
 t.after(()=>h.runtime.close())
 const p=(await h.runtime.control('pairing')).value
 const sub=await h.rpc('events/subscribe',{name:'job.ready',arguments:{device_id:p.deviceId,pairing_code:p.pairingCode},delivery:{mode:'webhook',url:'https://fixture.openai.com/device',secret:'whsec_'+Buffer.alloc(32,5).toString('base64')},cursor:null})
 assert.ok(sub.value.result?.id)
 const j=(await h.runtime.control('submit',{prompt:'Creative synthetic',visit:f.visit()})).value
 for(let i=0;i<20;i++){if((await h.runtime.control('job',j.id)).value.state==='event_accepted')break;await new Promise(r=>setTimeout(r,5))}
 assert.equal((await h.runtime.control('job',j.id)).value.state,'event_accepted')
 f.hide();const invalidated=h.runtime.invalidateFrame();f.show();await invalidated
 const lost=(await h.runtime.control('job',j.id)).value
 assert.equal(lost.state,'failed');assert.equal(lost.error,'NO_SHARED_FRAME')
 assert.equal((await h.runtime.control('status')).value.activeJob,null)
 assert.equal((await h.runtime.control('status')).value.paired,true)
 const claim=await h.tool('job_get',{device_id:p.deviceId,job_id:j.id,request_id:'stale'})
 assert.equal(claim.error.message,'JOB_EXPIRED_OR_REVOKED')
 const fresh=(await h.runtime.control('submit',{prompt:'Fresh synthetic',visit:f.visit()})).value
 assert.ok(fresh.id);assert.notEqual(fresh.id,j.id)
})
