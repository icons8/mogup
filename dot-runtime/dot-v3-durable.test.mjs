import test from 'node:test'
import assert from 'node:assert/strict'
import {createCipheriv,createDecipheriv,randomBytes} from 'node:crypto'
import {mkdtempSync,readFileSync,writeFileSync,rmSync,mkdirSync,symlinkSync,chmodSync,existsSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {createEncryptedStore,privateOwnerBinding} from './dot-v3-store.mjs'
import {disableActiveFramePolicy} from './dot-v4-policy.mjs'
import {createDotService} from './dot-v3-service.mjs'
const owner=privateOwnerBinding('tunnel_00000000000000000000000000000000'),other=privateOwnerBinding('tunnel_11111111111111111111111111111111')
const key1='whsec_'+Buffer.alloc(32,1).toString('base64'),key2='whsec_'+Buffer.alloc(32,2).toString('base64'),token='test_device_'+randomBytes(32).toString('base64url')
const url='https://fixture.openai.com/callback'
function fixture(){
 const dir=mkdtempSync(join(tmpdir(),'mogup-durable-test-')),secret=randomBytes(32)
 let failEncryption=false,encryptGate=null,rotation=false
 const codec={
   isAsyncEncryptionAvailable:async()=>true,getSelectedStorageBackend:()=> 'keychain',
   encryptStringAsync:async s=>{if(encryptGate)await encryptGate;if(failEncryption)throw Error('OS_STORE_FAIL');const iv=randomBytes(12),c=createCipheriv('aes-256-gcm',secret,iv);return Buffer.concat([iv,c.update(s),c.final(),c.getAuthTag()])},
   decryptStringAsync:async b=>{const c=createDecipheriv('aes-256-gcm',secret,b.subarray(0,12),{authTagLength:16});c.setAuthTag(b.subarray(-16));const result=Buffer.concat([c.update(b.subarray(12,-16)),c.final()]).toString();const shouldReEncrypt=rotation;rotation=false;return {result,shouldReEncrypt}}
 }
 let tick=Date.now(),grant=false,rev=1,verificationGate=null,summaryError=null
 const delivered=[]
 const host={access:()=>grant?{document:'fixtureDoc',write:true,image:false,generation:1}:null,call:async(name,a)=>{
   if(name==='scene_summary'&&summaryError)return {ok:false,error:summaryError}
   if(name==='scene_summary')return grant?{ok:true,value:{document:'fixtureDoc',revision:rev}}:{ok:false,error:'NO_SHARED_FRAME'}
   if(a.document!=='fixtureDoc'||a.revision!==rev||!grant)return {ok:false,error:'CONFLICT'}
   return {ok:true,value:{document:'fixtureDoc',revision:++rev}}
 }}
 const store=(binding=owner)=>createEncryptedStore({safeStorage:codec,dir:join(dir,'device'),ownerBinding:binding,now:()=>tick})
 const build=async()=>createDotService({store:await store(),host,deviceToken:token,now:()=>tick,leaseMs:86400000,maxLeaseMs:604800000,deliver:async p=>{
   const body=JSON.parse(p.body.toString());delivered.push({body,signature:p.headers['webhook-signature']})
   if(body.type==='verification'&&verificationGate)await verificationGate
   return body.type==='verification'?{status:200,body:{challenge:body.challenge}}:{status:202}
 }})
 const rpc=(s,method,params)=>s.dispatch({jsonrpc:'2.0',id:1,method,params},token)
 const parameters=(device,code,key=key1,ttlMs)=>({name:'job.ready',arguments:{device_id:device,pairing_code:code},delivery:{mode:'webhook',url,secret:key},cursor:null,...(ttlMs===undefined?{}:{ttlMs})})
 const pair=async(s,key=key1,ttl)=>{const p=s.pair(),args=parameters(p.deviceId,p.pairingCode,key,ttl);const result=await rpc(s,'events/subscribe',args);assert.ok(result.result.id);return {p,args,result:result.result}}
 return {dir,codec,store,build,rpc,pair,parameters,delivered,rotate:()=>rotation=true,holdEncryption:()=>{let release;encryptGate=new Promise(r=>release=r);return ()=>{encryptGate=null;release()}},holdVerification:()=>{let release;verificationGate=new Promise(r=>release=r);return ()=>{verificationGate=null;release()}},advance:n=>tick+=n,setGrant:v=>grant=v,summaryFail:v=>summaryError=v,fail:()=>failEncryption=true,heal:()=>failEncryption=false,close:()=>rmSync(dir,{recursive:true,force:true})}
}
test('encrypted stable device and subscription across process restart; jobs/frame grants never restore',async()=>{
 const f=fixture()
 try{
   const s=await f.build(),{p,args,result}=await f.pair(s)
   assert.ok(result.refreshBefore)
   f.setGrant(true);const job=await s.submit({prompt:'private fixture prompt'})
   s.closeSession();f.setGrant(false)
   const encrypted=readFileSync(join(f.dir,'device','connection.enc'))
   for(const raw of [p.pairingCode,key1,url,'private fixture prompt',p.deviceId])assert.equal(encrypted.includes(Buffer.from(raw)),false)
   const restored=await f.build(),status=restored.localStatus()
   assert.equal(status.deviceId,p.deviceId);assert.equal(status.paired,true);assert.equal(status.restored,true);assert.equal(status.activeJob,null)
   assert.throws(()=>restored.localJob(job.id),/UNKNOWN_JOB/)
   await assert.rejects(restored.submit({prompt:'after restart'}),/SHARE_FRAME/)
   f.setGrant(true)
   const j=await restored.submit({prompt:'after explicit grant'});await restored.deliverPending(j.id)
   assert.equal(restored.localStatus().restored,false)
   assert.equal(f.delivered.at(-1).body.data.job_id,j.id)
 }finally{f.close()}
})
test('official refresh uses stable identity/key rotation and honors shorter lease; disconnect persists revocation',async()=>{
 const f=fixture()
 try{
   let s=await f.build(),{p,args,result}=await f.pair(s,key1,5000)
   const initial=Date.parse(result.refreshBefore)
   s.closeSession();f.advance(1000);s=await f.build()
   const refreshed=await f.rpc(s,'events/subscribe',{...args,delivery:{...args.delivery,secret:key2},ttlMs:3000})
   assert.equal(refreshed.result.id,result.id);assert.equal(Date.parse(refreshed.result.refreshBefore),initial-1000)
   assert.equal((await f.store()).load().subscription.signingKey,Buffer.alloc(32,2).toString('base64'))
   assert.equal(s.localStatus().restored,false)
   s.closeSession();s=await f.build();f.setGrant(true)
   const job=await s.submit({prompt:'rotation fixture'});await s.deliverPending(job.id)
   assert.equal(f.delivered.at(-1).signature.split(' ').length,2)
   await s.revoke();s.closeSession()
   const next=await f.build()
   assert.equal(next.localStatus().paired,false);assert.equal(next.localStatus().deviceId,p.deviceId)
   const unauth=await f.rpc(next,'events/subscribe',args);assert.equal(unauth.error.message,'PAIR_DEVICE_FIRST')
 }finally{f.close()}
})
test('expired lease cannot revive without new pairing; max lease and null request bounded',async()=>{
 const f=fixture()
 try{
   let s=await f.build(),{p,args,result}=await f.pair(s,key1,1500)
   s.closeSession();f.advance(1501);s=await f.build();assert.equal(s.localStatus().paired,false)
   assert.equal((await f.rpc(s,'events/subscribe',args)).error.message,'PAIR_DEVICE_FIRST')
   const n=await f.pair(s,key2,null);assert.equal(n.p.deviceId,p.deviceId)
   assert.ok(Date.parse(n.result.refreshBefore)>Date.parse(result.refreshBefore))
   const tooLong=await f.rpc(s,'events/subscribe',{...n.args,ttlMs:999999999999})
   assert.ok(Date.parse(tooLong.result.refreshBefore)-Date.parse(n.result.refreshBefore)<=604800000)
 }finally{f.close()}
})
test('cross-owner, corrupt ciphertext, unsafe symlink/plaintext backend fail closed',async()=>{
 const f=fixture()
 try{
   await f.store()
   await assert.rejects(f.store(other),/OWNER_OR_VERSION_MISMATCH/)
   await assert.rejects(createEncryptedStore({safeStorage:{...f.codec,getSelectedStorageBackend:()=> 'basic_text'},dir:join(f.dir,'device'),ownerBinding:owner,platform:'linux'}),/SECURE_STORAGE_UNAVAILABLE/)
   writeFileSync(join(f.dir,'device','connection.enc'),'not encrypted')
   await assert.rejects(f.store(),/STORE_CORRUPT/)
   rmSync(join(f.dir,'device','connection.enc'))
   const outside=join(f.dir,'unrelated');writeFileSync(outside,'data',{mode:0o600})
   symlinkSync(outside,join(f.dir,'device','connection.enc'))
   await assert.rejects(f.store(),/UNSAFE_PATH/)
 }finally{f.close()}
})
test('failed persistence never acknowledges subscription and failed revoke tombstone prevents resurrection',async()=>{
 const f=fixture()
 try{
   let s=await f.build(),p=s.pair()
   f.fail()
   const r=await f.rpc(s,'events/subscribe',f.parameters(p.deviceId,p.pairingCode))
   assert.equal(r.error.message,'DOT_STORAGE_UNAVAILABLE');assert.equal(s.localStatus().paired,false)
   f.heal();s=await f.build();await f.pair(s)
   f.fail();await assert.rejects(s.revoke(),/DOT_STORAGE_UNAVAILABLE/)
   assert.equal(s.localStatus().paired,false)
   f.heal();const next=await f.build();assert.equal(next.localStatus().paired,false)
 }finally{f.close()}
})

test('unsubscribe matching initial pending verification cancels before challenge result and durable restore',async()=>{
 const f=fixture()
 try{
   const s=await f.build(),p=s.pair(),args=f.parameters(p.deviceId,p.pairingCode),release=f.holdVerification()
   const pending=f.rpc(s,'events/subscribe',args)
   // subscribe enters deliver synchronously up to challenge await
   assert.equal(f.delivered.length,1)
   const unsubscribe={...args,delivery:{mode:'webhook',url}}
   const cancelled=await f.rpc(s,'events/unsubscribe',unsubscribe)
   assert.deepEqual(cancelled.result,{})
   release()
   const result=await pending;assert.equal(result.error.message,'PAIRING_REVOKED')
   assert.equal(s.localStatus().paired,false);assert.equal((await f.store()).load().subscription,null)
   s.closeSession();assert.equal((await f.build()).localStatus().paired,false)
 }finally{f.close()}
})
test('wrong pending identity cannot cancel initial verification; matching refresh unsubscribe cancels',async()=>{
 const f=fixture()
 try{
   let s=await f.build(),p=s.pair(),args=f.parameters(p.deviceId,p.pairingCode),release=f.holdVerification()
   const pending=f.rpc(s,'events/subscribe',args)
   const wrong=await f.rpc(s,'events/unsubscribe',{...args,arguments:{device_id:p.deviceId,pairing_code:'wrong'},delivery:{mode:'webhook',url}})
   assert.deepEqual(wrong.result,{})
   release();assert.ok((await pending).result.id)
   release=f.holdVerification();const refresh=f.rpc(s,'events/subscribe',{...args,delivery:{...args.delivery,secret:key2}})
   assert.equal(f.delivered.length,2)
   assert.deepEqual((await f.rpc(s,'events/unsubscribe',{...args,delivery:{mode:'webhook',url}})).result,{})
   release();assert.equal((await refresh).error.message,'PAIRING_REVOKED')
   assert.equal(s.localStatus().paired,false);assert.equal((await f.store()).load().subscription,null)
 }finally{f.close()}
})
test('expired rotation key purged on restart; purge write failure blocks restore until safe renewal',async()=>{
 const f=fixture()
 try{
   let s=await f.build(),{args}=await f.pair(s,key1,600000)
   const refreshed=await f.rpc(s,'events/subscribe',{...args,delivery:{...args.delivery,secret:key2},ttlMs:600000})
   assert.ok(refreshed.result.id)
   assert.ok((await f.store()).load().subscription.previousSigningKey)
   s.closeSession();f.advance(300001)
   f.fail();await assert.rejects(f.build(),/OS_STORE_FAIL/);f.heal()
   s=await f.build();assert.equal(s.localStatus().paired,true)
   const stored=(await f.store()).load().subscription
   assert.equal(stored.previousSigningKey,null);assert.equal(stored.previousUntil,null)
   assert.equal(stored.signingKey,Buffer.alloc(32,2).toString('base64'))
   f.setGrant(true);const job=await s.submit({prompt:'after rotation'});await s.deliverPending(job.id)
   assert.equal(f.delivered.at(-1).signature.split(' ').length,1)
 }finally{f.close()}
})

test('OS provider rotation flushes async re-encryption without new device or pairing',async()=>{
 const f=fixture()
 try{
   const s=await f.build(),{p}=await f.pair(s);s.closeSession()
   const before=readFileSync(join(f.dir,'device','connection.enc'))
   f.rotate();const restored=await f.build()
   assert.equal(restored.localStatus().deviceId,p.deviceId);assert.equal(restored.localStatus().paired,true)
   const after=readFileSync(join(f.dir,'device','connection.enc'))
   assert.notDeepEqual(after,before)
 }finally{f.close()}
})
test('unsubscribe during async store commit creates tombstone before IO; late commit never acknowledged',async()=>{
 const f=fixture()
 try{
   const s=await f.build(),p=s.pair(),args=f.parameters(p.deviceId,p.pairingCode)
   const release=f.holdEncryption()
   const pending=f.rpc(s,'events/subscribe',args)
   // Wait a microtask turn until challenge passed and first durable commit waits.
   await new Promise(resolve=>setImmediate(resolve))
   const cancel=f.rpc(s,'events/unsubscribe',{...args,delivery:{mode:'webhook',url}})
   assert.equal(existsSync(join(f.dir,'device','connection.revoked')),true)
   release()
   assert.equal((await pending).error.message,'PAIRING_REVOKED')
   assert.deepEqual((await cancel).result,{})
   assert.equal((await f.build()).localStatus().paired,false)
 }finally{f.close()}
})

test('legacy sync-format ciphertext opened via async decrypt and migrated once preserving identity',async()=>{
 const f=fixture()
 try{
   const s=await f.build(),{p}=await f.pair(s);s.closeSession()
   const file=join(f.dir,'device','connection.enc'),original=readFileSync(file)
   const marker=Buffer.from('MOGUP-DOT-ASYNC-1\n')
   assert.equal(original.subarray(0,marker.length).equals(marker),true)
   // Fixture mimics legacy ciphertext without format marker. No real OS keychain.
   writeFileSync(file,original.subarray(marker.length))
   const restored=await f.build()
   assert.equal(restored.localStatus().deviceId,p.deviceId);assert.equal(restored.localStatus().paired,true)
   const migrated=readFileSync(file)
   assert.equal(migrated.subarray(0,marker.length).equals(marker),true)
   restored.closeSession();await f.build()
   assert.deepEqual(readFileSync(file),migrated)
 }finally{f.close()}
})

test('explicit always-active-frame consent persists per owner; disabling keeps subscription, disconnect clears it',async()=>{
 const f=fixture()
 try{
   let store=await f.store();assert.equal(store.load().activeFrameConsent,false)
   await store.saveActiveFrameConsent(true)
   let s=await f.build();await f.pair(s);s.closeSession()
   store=await f.store();assert.equal(store.load().activeFrameConsent,true);assert.ok(store.load().subscription)
   await store.saveActiveFrameConsent(false)
   store=await f.store();assert.equal(store.load().activeFrameConsent,false);assert.ok(store.load().subscription)
   await store.saveActiveFrameConsent(true)
   s=await f.build();await s.revoke();s.closeSession()
   store=await f.store();assert.equal(store.load().activeFrameConsent,false);assert.equal(store.load().subscription,null)
 }finally{f.close()}
})
test('failed consent revocation writes tombstone; restart cannot resurrect access',async()=>{
 const f=fixture()
 try{
   let store=await f.store();await store.saveActiveFrameConsent(true)
   const s=await f.build();await f.pair(s);s.closeSession()
   store=await f.store();f.fail();await assert.rejects(store.saveActiveFrameConsent(false),/OS_STORE_FAIL/);f.heal()
   const restarted=await f.store();assert.equal(restarted.load().activeFrameConsent,false);assert.equal(restarted.load().subscription,null)
 }finally{f.close()}
})

test('disable creates durable tombstone before parked renderer revoke; failed save/reopen cannot restore consent',async()=>{
 const f=fixture()
 try{
   let store=await f.store();await store.saveActiveFrameConsent(true)
   const s=await f.build();await f.pair(s);s.closeSession()
   store=await f.store()
   const releaseEncryption=f.holdEncryption()
   let rendererCalled=false,releaseRenderer
   const parked=new Promise(r=>releaseRenderer=r)
   const disabling=disableActiveFramePolicy(store,()=>{rendererCalled=true;return parked})
   assert.equal(rendererCalled,true)
   // The marker must be present even though renderer and OS encryption are parked.
   assert.equal(existsSync(join(f.dir,'device','connection.revoked')),true)
   f.fail();releaseEncryption();await new Promise(resolve=>setImmediate(resolve));f.heal()
   // Simulate reopening while renderer never responds and failed durable save left tombstone.
   const restarted=await f.store();assert.equal(restarted.load().activeFrameConsent,false);assert.equal(restarted.load().subscription,null)
   releaseRenderer();await assert.rejects(disabling,/OS_STORE_FAIL/)
 }finally{f.close()}
})

test('accepted job loses renderer frame transiently: terminal reason now, no stale claim after restoration',async()=>{
 const f=fixture()
 try{
  const s=await f.build(),{p}=await f.pair(s)
  f.setGrant(true)
  const j=await s.submit({prompt:'synthetic creative'});await s.deliverPending(j.id)
  assert.equal(s.localJob(j.id).state,'event_accepted')
  f.summaryFail('NO_SHARED_FRAME')
  const claim={device_id:p.deviceId,job_id:j.id,request_id:'claim1'}
  const got=await f.rpc(s,'tools/call',{name:'job_get',arguments:claim})
  assert.equal(got.error.message,'NO_SHARED_FRAME')
  assert.equal(s.localJob(j.id).state,'failed');assert.equal(s.localJob(j.id).error,'NO_SHARED_FRAME')
  assert.equal(s.localStatus().activeJob,null)
  f.summaryFail(null)
  const stale=await f.rpc(s,'tools/call',{name:'job_get',arguments:claim})
  assert.equal(stale.error.message,'JOB_EXPIRED_OR_REVOKED')
  f.advance(305000);assert.equal(s.localJob(j.id).state,'failed')
  const fresh=await s.submit({prompt:'fresh explicit request'});assert.notEqual(fresh.id,j.id)
  s.invalidateFrame();assert.equal(s.localJob(fresh.id).error,'NO_SHARED_FRAME');assert.equal(s.localStatus().paired,true)
 }finally{f.close()}
})
