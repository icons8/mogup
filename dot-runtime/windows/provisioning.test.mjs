import test from 'node:test'
import assert from 'node:assert/strict'
import {generateKeyPairSync,createHash,sign,randomBytes,createCipheriv,createDecipheriv} from 'node:crypto'
import {mkdtemp,realpath,writeFile,readFile,unlink,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import path from 'node:path'
import {pathToFileURL} from 'node:url'
import {Readable} from 'node:stream'
import {verifyWindowsProvisioning,verifyWindowsActiveEditor,prepareWindowsDeviceStore,readEnrollmentKey} from './provisioning.mjs'
const hash=x=>createHash('sha256').update(x).digest('hex')
const {privateKey,publicKey}=generateKeyPairSync('ed25519')
const pub=publicKey.export({type:'spki',format:'der'}).toString('base64')
const policy={version:1,kind:'mogup-windows-private-device',platform:'win32',arch:'x64',installationId:'00000000-0000-0000-0000-000000000000',tunnelId:'tunnel_'+'0'.repeat(32),manifestSHA:hash('manifest'),bootstrapSHA:hash('bootstrap'),editors:[{version:'0.2.47',sha256:hash('editor')}],proxy:null}
function envelope(p){const b=Buffer.from(JSON.stringify(p));return JSON.stringify({payload:b.toString('base64'),signature:sign(null,b,privateKey).toString('base64')})}
test('signed per-device provisioning binds platform, distinct configured tunnel and exact one/two editor digests',()=>{
 assert.deepEqual(verifyWindowsProvisioning(envelope(policy),pub,{arch:'x64'}),policy)
 const dual={...policy,editors:[...policy.editors,{version:'0.2.48',sha256:hash('next')}]}
 assert.equal(verifyWindowsProvisioning(envelope(dual),pub,{arch:'x64'}).editors.length,2)
 for(const bad of [{...policy,proxy:'http://outside.invalid:8080/'},{...policy,platform:'darwin'},{...policy,tunnelId:'wrong'},{...policy,editors:[policy.editors[0],policy.editors[0]]},{...policy,key:'synthetic forbidden field'}]){
  assert.throws(()=>verifyWindowsProvisioning(envelope(bad),pub,{arch:'x64'}))
 }
 const routed={...policy,proxy:'http://127.0.0.1:8081/'}
 assert.equal(verifyWindowsProvisioning(envelope(routed),pub,{arch:'x64'}).proxy,routed.proxy)
})
test('active editor is exact signed version and actual imported module location; no tampered cache',async t=>{
 const dir=await realpath(await mkdtemp(path.join(tmpdir(),'mogup-win-editor-')));t.after(()=>rm(dir,{recursive:true,force:true}))
 const body=Buffer.from('editor'),archive=path.join(dir,'0.2.47.asar'),meta={version:'0.2.47',size:body.length,sha256:hash(body)}
 meta.signature=sign(null,Buffer.from(['mogup-v1',meta.version,meta.size,meta.sha256].join(':')),privateKey).toString('base64')
 await writeFile(archive,body);await writeFile(path.join(dir,'0.2.47.json'),JSON.stringify(meta))
 const o={moduleURL:pathToFileURL(path.join(archive,'main.mjs')).href,updateDir:dir,publisherRoot:pub,expected:{activeVersion:'0.2.47',activeAsarSHA:meta.sha256}}
 assert.equal(await verifyWindowsActiveEditor(o),true)
 await assert.rejects(verifyWindowsActiveEditor({...o,moduleURL:pathToFileURL(path.join(dir,'fake.asar','main.mjs')).href}))
 await writeFile(archive,'tampered');await assert.rejects(verifyWindowsActiveEditor(o))
})
const fakeStorage=()=>{
 const k=randomBytes(32)
 return {isAsyncEncryptionAvailable:async()=>true,encryptStringAsync:async s=>{const iv=randomBytes(12),c=createCipheriv('aes-256-gcm',k,iv),b=Buffer.concat([c.update(s,'utf8'),c.final()]);return Buffer.concat([iv,c.getAuthTag(),b])},
 decryptStringAsync:async b=>{const d=createDecipheriv('aes-256-gcm',k,b.subarray(0,12));d.setAuthTag(b.subarray(12,28));return {result:Buffer.concat([d.update(b.subarray(28)),d.final()]).toString('utf8')}}}
}
test('device initialized once, same signed device metadata after editor upgrade, lost state fails closed without replacement',async t=>{
 const root=await realpath(await mkdtemp(path.join(tmpdir(),'mogup-win-bind-')));t.after(()=>rm(root,{recursive:true,force:true}))
 const safeStorage=fakeStorage(),a=await prepareWindowsDeviceStore({root,policy,safeStorage})
 const id=a.load().deviceId
 const upgraded={...policy,editors:[{version:'0.2.48',sha256:hash('next')}],manifestSHA:hash('next manifest')}
 const b=await prepareWindowsDeviceStore({root,policy:upgraded,safeStorage})
 assert.equal(b.load().deviceId,id)
 await assert.rejects(prepareWindowsDeviceStore({root,policy:{...policy,tunnelId:'tunnel_'+'1'.repeat(32)},safeStorage}))
 const f=path.join(root,'dot-secure-state','connection.enc');await unlink(f)
 await assert.rejects(prepareWindowsDeviceStore({root,policy,safeStorage}))
 await assert.rejects(readFile(f))
})
test('hidden stdin accepts only one valid synthetic key, refuses terminal/extra content',async()=>{
 const key='sk-fixture-'+'x'.repeat(40)
 assert.equal(await readEnrollmentKey(Readable.from([Buffer.from(key+'\n')])),key)
 await assert.rejects(readEnrollmentKey(Readable.from([Buffer.from(key+'\nextra')])))
 await assert.rejects(readEnrollmentKey({isTTY:true}))
})

test('enrollment transient verification exposes no scene, no tools and requires clean shutdown',async()=>{
 const {verifyEnrollmentCredential}=await import('./provisioning.mjs')
 const key='sk-fixture-'+'x'.repeat(40),order=[]
 const opts={key,
 makeSupervisor:credential=>({
  start:async({port,deviceToken,requireSuccessfulPoll})=>{assert.equal(await credential.read(),key);assert.equal(port,12345);assert.equal(requireSuccessfulPoll,true);assert.equal(typeof deviceToken,'string');order.push('verified')},
  stop:async()=>{order.push('stopped')}
 }),
 makeHTTP:async service=>{
  assert.deepEqual((await service.dispatch({id:1,method:'tools/list'})).result,{tools:[]})
  assert.equal((await service.dispatch({id:2,method:'tools/call'})).error.code,-32601)
  return {port:12345,close:async()=>order.push('closed')}
 }}
 await verifyEnrollmentCredential(opts);assert.deepEqual(order,['verified','stopped','closed'])
 await assert.rejects(verifyEnrollmentCredential({...opts,makeSupervisor:()=>({start:async()=>{},stop:async()=>{throw Error('failed')}})}))
})

test('owner-protected DPAPI handoff consumes before unwrap, binds device, removes only exact ciphertext, no replay',async t=>{
 const {readProtectedEnrollment}=await import('./provisioning.mjs')
 const dir=await realpath(await mkdtemp(path.join(tmpdir(),'mogup-enrollment-owner-')));t.after(()=>rm(dir,{recursive:true,force:true}))
 const file=path.join(dir,'enrollment.dpapi'),mark=path.join(dir,'enrollment.consumed')
 const payload={version:1,installationId:policy.installationId,tunnelId:policy.tunnelId,key:'sk-fixture-'+'x'.repeat(40)}
 await writeFile(file,'synthetic wrapped')
 const args={root:dir,exe:path.join(dir,'tunnel-client.exe'),policy,verifyProtected:async({files})=>assert.ok(files.includes('enrollment.dpapi')),unwrap:async b=>{
  assert.equal(b.toString(),'synthetic wrapped')
  assert.equal((await readFile(mark,'utf8')).trim(),'consumed')
  return Buffer.from(JSON.stringify(payload))
 }}
 assert.equal(await readProtectedEnrollment(args),payload.key)
 await assert.rejects(readFile(file))
 await writeFile(file,'synthetic wrapped')
 await assert.rejects(readProtectedEnrollment(args)) // previous one-shot persists
 assert.equal(await readFile(file,'utf8'),'synthetic wrapped')
 const dir2=await realpath(await mkdtemp(path.join(tmpdir(),'mogup-enrollment-other-')));t.after(()=>rm(dir2,{recursive:true,force:true}))
 await writeFile(path.join(dir2,'enrollment.dpapi'),'synthetic wrapped')
 await assert.rejects(readProtectedEnrollment({...args,root:dir2,unwrap:async()=>Buffer.from(JSON.stringify({...payload,tunnelId:'tunnel_'+'1'.repeat(32)}))}))
 assert.equal(await readFile(path.join(dir2,'enrollment.consumed'),'utf8'),'consumed\n')
})

test('stage recorder failure cannot prevent native cleanup',async()=>{
 const {verifyEnrollmentCredential}=await import('./provisioning.mjs')
 const key='sk-fixture-'+'x'.repeat(40);let stopped=0,closed=0
 await assert.rejects(verifyEnrollmentCredential({key,onStage:stage=>{if(stage==='TUNNEL_STOP')throw Error('receipt fault')},
  makeSupervisor:()=>({start:async()=>{},stop:async()=>{stopped++}}),
  makeHTTP:async()=>({port:12345,close:async()=>{closed++}})
 }))
 assert.equal(stopped,1);assert.equal(closed,1)
})

test('OS canonical alias is accepted only with identical exact file IDs and native checks on both paths',async()=>{
 const {resolveWindowsRuntimeRoot}=await import('./provisioning.mjs')
 const userData=path.resolve('/fixture/owner/Mogup'),logical=path.join(userData,'dot-windows'),canonical=path.resolve('/fixture/os-mapped/owner/dot-windows')
 const files=['tunnel-client.exe','device-provisioning.json','tunnel-manifest.json']
 const id=(n,directory)=>({ino:BigInt(n),dev:1n,isDirectory:()=>directory,isFile:()=>!directory,isSymbolicLink:()=>false})
 const entries=new Map([[logical,id(1,true)],[canonical,id(1,true)]])
 files.forEach((n,i)=>{entries.set(path.join(logical,n),id(i+2,false));entries.set(path.join(canonical,n),id(i+2,false))})
 const io={realpath:async n=>n===logical?canonical:n,lstat:async n=>{if(!entries.has(n))throw Error('missing');return entries.get(n)}}
 const checked=[],args={userData,io,verifyProtected:async ({root})=>{checked.push(root)}}
 assert.equal(await resolveWindowsRuntimeRoot(args),canonical);assert.deepEqual(checked,[logical,canonical])
 entries.set(canonical,id(9,true));await assert.rejects(resolveWindowsRuntimeRoot(args),/IDENTITY_MISMATCH/)
 entries.set(canonical,id(1,true));entries.set(path.join(canonical,files[0]),id(9,false));await assert.rejects(resolveWindowsRuntimeRoot(args),/FILE_IDENTITY_MISMATCH/)
 entries.set(path.join(canonical,files[0]),id(2,false))
 await assert.rejects(resolveWindowsRuntimeRoot({...args,verifyProtected:async({root})=>{if(root===canonical)throw Error('owner ACL denied')}}),/owner ACL denied/)
 entries.set(canonical,{...id(1,true),isSymbolicLink:()=>true});await assert.rejects(resolveWindowsRuntimeRoot(args),/IDENTITY_INVALID/)
})
