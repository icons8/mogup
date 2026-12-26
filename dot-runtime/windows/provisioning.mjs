// Signed local provisioning for a unique Windows device. Generic editor archive
// contains only code; no tunnel, key, signed policy or publisher secret.
import {createRequire} from 'node:module'
import {fileURLToPath} from 'node:url'
import {execFileSync} from 'node:child_process'
const fs=createRequire(import.meta.url)(process.versions.electron?'original-fs':'node:fs').promises
import {constants} from 'node:fs'
import path from 'node:path'
import {createHash,createPublicKey,verify,randomUUID,randomBytes,timingSafeEqual} from 'node:crypto'
import {windowsDpapiStorage} from './dpapi.mjs'
import {windowsCredentialStore} from './credential-store.mjs'
import {verifyTunnelManifest} from './tunnel-manifest.mjs'
import {verifyWindowsProtectedRoot} from './protected-root.mjs'
import {createWindowsTunnelSupervisor} from './tunnel-supervisor.mjs'
import {launchWindowsVerified,verifiedSystemPowerShell} from './native-launch.mjs'
import {createEncryptedStore,privateOwnerBinding} from '../dot-v3-store.mjs'
import {deliverWebhook,proxyFromProfile} from '../dot-v3-webhook.mjs'
import {createPrivateHTTP} from '../dot-v3-http.mjs'
import {openWindowsDotRuntime} from './in-process.mjs'
const digest=x=>createHash('sha256').update(x).digest('hex')
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x)
const tunnel=x=>typeof x==='string'&&/^tunnel_(?:[a-z0-9]{4}_)?[a-z0-9]{32}$/.test(x)
const version=x=>typeof x==='string'&&/^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/.test(x)
const exact=(x,keys)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k))
const refuse=()=>{throw Error('DOT_WINDOWS_PROVISIONING_REQUIRED')}
export function verifyWindowsProvisioning(raw,pub,{arch=process.arch}={}){
 if(typeof raw!=='string'||Buffer.byteLength(raw)>8192||typeof pub!=='string')refuse()
 try{
  const o=JSON.parse(raw);if(!exact(o,['payload','signature']))refuse()
  const b=Buffer.from(o.payload,'base64'),s=Buffer.from(o.signature,'base64')
  const key=createPublicKey({key:Buffer.from(pub,'base64'),type:'spki',format:'der'})
  if(b.toString('base64')!==o.payload||s.toString('base64')!==o.signature||s.length!==64||key.asymmetricKeyType!=='ed25519'||!verify(null,b,key,s))refuse()
  const p=JSON.parse(b.toString('utf8'))
  if(JSON.stringify(p)!==b.toString('utf8')||!exact(p,['version','kind','platform','arch','installationId','tunnelId','manifestSHA','bootstrapSHA','editors','proxy'])||
     p.version!==1||p.kind!=='mogup-windows-private-device'||p.platform!=='win32'||p.arch!==arch||!['x64','arm64'].includes(arch)||
     typeof p.installationId!=='string'||!/^[a-f0-9-]{36}$/.test(p.installationId)||!tunnel(p.tunnelId)||!hex(p.manifestSHA)||!hex(p.bootstrapSHA)||
     !Array.isArray(p.editors)||p.editors.length<1||p.editors.length>2||new Set(p.editors.map(x=>x.version)).size!==p.editors.length||
     p.editors.some(x=>!exact(x,['version','sha256'])||!version(x.version)||!hex(x.sha256)))refuse()
  // The optional route is the locally approved loopback HTTP proxy only.
  if(p.proxy!==null&&(typeof p.proxy!=='string'||proxyFromProfile('control_plane:\n  http_proxy: '+JSON.stringify(p.proxy))!==p.proxy))refuse()
  return Object.freeze(p)
 }catch{refuse()}
}
async function bounded(file,max){
 const m=await fs.lstat(file);if(!m.isFile()||m.isSymbolicLink()||m.size<1||m.size>max)refuse()
 const fd=await fs.open(file,constants.O_RDONLY|(constants.O_NOFOLLOW||0))
 try{const st=await fd.stat();if(st.ino!==m.ino||st.dev!==m.dev||st.size!==m.size)refuse();return await fd.readFile()}finally{await fd.close()}
}
async function present(file){try{await fs.lstat(file);return true}catch(e){if(e.code==='ENOENT')return false;throw e}}
export async function verifyWindowsActiveEditor({moduleURL,updateDir,publisherRoot,expected}){
 try{
  if(!path.isAbsolute(updateDir)||!expected||!version(expected.activeVersion)||!hex(expected.activeAsarSHA))refuse()
  const file=fileURLToPath(moduleURL),archive=path.dirname(file)
  if(path.basename(file)!=='main.mjs'||path.basename(archive)!==expected.activeVersion+'.asar'||path.relative(path.dirname(archive),updateDir)!==''||path.relative(await fs.realpath(updateDir),updateDir)!=='')refuse()
  const meta=JSON.parse((await bounded(path.join(updateDir,expected.activeVersion+'.json'),4096)).toString('utf8'))
  const bytes=await bounded(archive,24_000_000)
  if(!exact(meta,['version','size','sha256','signature'])||meta.version!==expected.activeVersion||meta.size!==bytes.length||meta.sha256!==expected.activeAsarSHA||digest(bytes)!==meta.sha256)refuse()
  const signature=Buffer.from(meta.signature,'base64'),key=createPublicKey({key:Buffer.from(publisherRoot,'base64'),type:'spki',format:'der'})
  if(signature.length!==64||signature.toString('base64')!==meta.signature||key.asymmetricKeyType!=='ed25519'||!verify(null,Buffer.from(['mogup-v1',meta.version,meta.size,meta.sha256].join(':')),key,signature))refuse()
  return true
 }catch{refuse()}
}
// Windows app-data projection can resolve an inherited logical directory to
// an OS-backed canonical alias. Only accept the same exact NTFS directory and
// signed files after independent native owner/ACL/no-reparse checks on BOTH
// paths. Never accept a caller-selected alternate root or a mere path prefix.
export async function resolveWindowsRuntimeRoot({userData,verifyProtected=verifyWindowsProtectedRoot,io=fs}){
 if(!path.isAbsolute(userData))throw Error('DOT_WINDOWS_STORAGE_PARENT_MISMATCH')
 const parent=await io.realpath(userData)
 if(path.relative(parent,userData)!=='')throw Error('DOT_WINDOWS_STORAGE_PARENT_MISMATCH')
 const logical=path.join(userData,'dot-windows'),files=['device-provisioning.json','tunnel-manifest.json'],names=['tunnel-client.exe',...files]
 const identity=async(file,directory)=>{
  const st=await io.lstat(file,{bigint:true})
  if(st.isSymbolicLink()||!(directory?st.isDirectory():st.isFile())||typeof st.ino!=='bigint'||typeof st.dev!=='bigint'||st.ino===0n)throw Error('DOT_WINDOWS_ROOT_IDENTITY_INVALID')
  return st
 }
 const same=(a,b)=>a.ino===b.ino&&a.dev===b.dev
 const rootBefore=await identity(logical,true),fileBefore=await Promise.all(names.map(n=>identity(path.join(logical,n),false)))
 await verifyProtected({root:logical,exe:path.join(logical,'tunnel-client.exe'),files})
 const canonical=await io.realpath(logical)
 if(!path.isAbsolute(canonical)||path.basename(canonical).toLowerCase()!=='dot-windows'||path.relative(await io.realpath(canonical),canonical)!=='')throw Error('DOT_WINDOWS_ROOT_CANONICAL_INVALID')
 if(!same(rootBefore,await identity(canonical,true)))throw Error('DOT_WINDOWS_ROOT_IDENTITY_MISMATCH')
 for(let k=0;k<names.length;k++)if(!same(fileBefore[k],await identity(path.join(canonical,names[k]),false)))throw Error('DOT_WINDOWS_ROOT_FILE_IDENTITY_MISMATCH')
 if(path.relative(logical,canonical)!=='')await verifyProtected({root:canonical,exe:path.join(canonical,'tunnel-client.exe'),files})
 // Recheck after native checks. Both names still resolve to the pinned
 // directory and identical signed objects, with no links introduced.
 if(path.relative(await io.realpath(logical),canonical)!==''||!same(rootBefore,await identity(logical,true))||!same(rootBefore,await identity(canonical,true)))throw Error('DOT_WINDOWS_ROOT_IDENTITY_CHANGED')
 for(let k=0;k<names.length;k++)if(!same(fileBefore[k],await identity(path.join(logical,names[k]),false))||!same(fileBefore[k],await identity(path.join(canonical,names[k]),false)))throw Error('DOT_WINDOWS_ROOT_FILE_IDENTITY_CHANGED')
 return canonical
}
async function preflight({userData,publisherRoot,moduleURL,updateDir,resourcesPath,activeVersion,arch=process.arch,platform=process.platform,verifyProtected=verifyWindowsProtectedRoot}){
 if(platform!=='win32'||!path.isAbsolute(userData)||!publisherRoot||!version(activeVersion)||typeof verifyProtected!=='function')refuse()
 const root=await resolveWindowsRuntimeRoot({userData,verifyProtected}),exe=path.join(root,'tunnel-client.exe')
 const provisionRaw=(await bounded(path.join(root,'device-provisioning.json'),8192)).toString('utf8')
 const policy=verifyWindowsProvisioning(provisionRaw,publisherRoot,{arch})
 const selected=policy.editors.find(x=>x.version===activeVersion)
 if(!selected||digest(await bounded(path.join(resourcesPath,'app.asar'),100_000_000))!==policy.bootstrapSHA||
   !await verifyWindowsActiveEditor({moduleURL,updateDir,publisherRoot,expected:{activeVersion,activeAsarSHA:selected.sha256}}))refuse()
 const manifest=(await bounded(path.join(root,'tunnel-manifest.json'),4096)).toString('utf8')
 if(digest(manifest)!==policy.manifestSHA)refuse()
 verifyTunnelManifest(manifest,publisherRoot,await bounded(exe,150_000_000),{arch})
 const st=await fs.lstat(root,{bigint:true});if(!st.isDirectory()||st.isSymbolicLink()||st.ino===0n)refuse()
 return {root,exe,policy,manifest,verifiedIdentity:{dev:st.dev,ino:st.ino}}
}
export async function prepareWindowsDeviceStore({root,policy,safeStorage}){
 const dir=path.join(root,'dot-secure-state'),stateFile=path.join(dir,'connection.enc'),marker=path.join(root,'device-binding.json')
 const binding=digest(JSON.stringify([policy.installationId,policy.tunnelId]))
 const exists=await present(marker),stateExists=await present(stateFile)
 if(exists!==stateExists)refuse() // lost state or partial initialization requires authorized repair
 let expected=null
 if(exists){
  const m=JSON.parse((await bounded(marker,4096)).toString('utf8'))
  if(!exact(m,['version','binding','deviceDigest'])||m.version!==1||m.binding!==binding||!hex(m.deviceDigest))refuse()
  expected=m.deviceDigest
 }
 const store=await createEncryptedStore({safeStorage,dir,ownerBinding:privateOwnerBinding(policy.tunnelId)})
 const deviceDigest=digest(store.load().deviceId)
 if(expected!==null&&expected!==deviceDigest)refuse()
 if(!exists){
  const tmp=path.join(root,'.device-binding-'+randomUUID()+'.tmp')
  try{await fs.writeFile(tmp,JSON.stringify({version:1,binding,deviceDigest}),{flag:'wx',mode:0o600});await fs.link(tmp,marker)}finally{await fs.unlink(tmp).catch(()=>{})}
 }
 return store
}
// Main process only. No provisioning or credential creation on normal launch.
export async function openProvisionedWindowsDot(args){
 const {scene,visible,signal,safeStorage,publisherRoot,userData}=args
 if(signal?.aborted)refuse()
 const {root,exe,policy,manifest,verifiedIdentity}=await preflight(args)
 if(signal?.aborted)refuse()
 const storage=windowsDpapiStorage({root,legacy:safeStorage,verifiedIdentity});const credential=windowsCredentialStore({safeStorage:storage,userData,verifiedRoot:root,verifiedIdentity})
 const credentialFile=path.join(root,'credential.enc')
 if(!await present(credentialFile))refuse()
 await (args.verifyProtected??verifyWindowsProtectedRoot)({root,exe,files:['device-provisioning.json','tunnel-manifest.json','credential.enc']})
 const store=await prepareWindowsDeviceStore({root,policy,safeStorage:storage})
 if(signal?.aborted)refuse()
 const supervisor=createWindowsTunnelSupervisor({recover:args.recover===true,root,exe,manifest,publisherPublicKey:publisherRoot,tunnelId:policy.tunnelId,credential,proxy:policy.proxy,
   verifyProtected:({root,exe})=>(args.verifyProtected??verifyWindowsProtectedRoot)({root,exe,files:['device-provisioning.json','tunnel-manifest.json','credential.enc']}),
   launchVerified:launchWindowsVerified})
 return openWindowsDotRuntime({scene,visible,signal,store,deliver:packet=>deliverWebhook(packet,{proxy:policy.proxy}),tunnel:supervisor})
}
// Hidden ordinary signed application enrollment only; no key access in renderer.
// Caller must provide exactly one freshly authorized key through a private pipe.
// A new dedicated tunnel only. No scene, subscription, tool action or device
// state exists during credential verification. An owned fresh successful
// control-plane poll (not /readyz alone) proves Use before permanent DPAPI.
export async function verifyEnrollmentCredential({key,makeSupervisor,makeHTTP=createPrivateHTTP,onStage=()=>{}}){
 if(typeof key!=='string'||!/^sk-[A-Za-z0-9_-]{24,509}$/.test(key))refuse()
 const deviceToken=randomBytes(32).toString('base64url'),secret=Buffer.from(deviceToken)
 const service={auth:provided=>typeof provided==='string'&&Buffer.byteLength(provided)===secret.length&&timingSafeEqual(Buffer.from(provided),secret),
 dispatch:async m=>{
  if(m?.id===undefined)return null
  const reply=result=>({jsonrpc:'2.0',id:m.id,result})
  const info={name:'mogup-enrollment-check',version:'1'}
  switch(m.method){
   case 'server/discover':return reply({resultType:'complete',supportedVersions:['2026-07-28','2025-06-18'],capabilities:{tools:{}},_meta:{'io.modelcontextprotocol/serverInfo':info},ttlMs:0,cacheScope:'private'})
   case 'initialize':return reply({protocolVersion:'2025-06-18',serverInfo:info,capabilities:{tools:{}}})
   case 'tools/list':return reply({tools:[]})
   default:return {jsonrpc:'2.0',id:m.id,error:{code:-32601,message:'Enrollment only'}}
  }
 }}
 await onStage('TUNNEL_CONSTRUCT');const supervisor=makeSupervisor({read:async()=>key})
 await onStage('MCP_LISTEN');const remote=await makeHTTP(service)
 try{await onStage('TUNNEL_START');await supervisor.start({port:remote.port,deviceToken,requireSuccessfulPoll:true,onStage})}
 finally{try{try{await onStage('TUNNEL_STOP')}finally{await supervisor.stop()}await onStage('TUNNEL_STOPPED')}finally{await remote.close();secret.fill(0)}}

}
// The Windows GUI executable has no reliable inherited stdin. Use an
// explicitly staged CurrentUser DPAPI blob, inside the already protected
// signed-device directory, once. Never accept a path or a secret in argv.
async function unprotectEnrollment(bytes){
 const ps=await verifiedSystemPowerShell()
 const script=String.raw`$ErrorActionPreference='Stop'
 try{
 Add-Type -AssemblyName System.Security
 $b=[Convert]::FromBase64String([Console]::In.ReadLine())
 $p=[Security.Cryptography.ProtectedData]::Unprotect($b,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser)
 [Console]::WriteLine([Convert]::ToBase64String($p))
 [Array]::Clear($p,0,$p.Length);[Array]::Clear($b,0,$b.Length)
 }catch{exit 1}`
 let raw
 try{
  raw=execFileSync(ps,['-NoLogo','-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')],{
   input:bytes.toString('base64')+'\n',stdio:['pipe','pipe','ignore'],windowsHide:true,timeout:10000,maxBuffer:4096,
   env:{SystemRoot:'C:\\Windows',WINDIR:'C:\\Windows',PATH:'C:\\Windows\\System32',PSModulePath:'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\Modules'}})
  const out=raw.toString('ascii').trim()
  if(!/^[A-Za-z0-9+/=]+$/.test(out))throw Error()
  const plain=Buffer.from(out,'base64')
  if(plain.length<1||plain.length>2048||plain.toString('base64')!==out){plain.fill(0);throw Error()}
  return plain
 }catch{throw Error('DOT_WINDOWS_DPAPI_UNWRAP_FAILED')}finally{raw?.fill(0)}
}
export async function readProtectedEnrollment({root,exe,policy,verifyProtected,unwrap=unprotectEnrollment}){
 const file=path.join(root,'enrollment.dpapi'),marker=path.join(root,'enrollment.consumed')
 await verifyProtected({root,exe,files:['device-provisioning.json','tunnel-manifest.json','enrollment.dpapi']})
 const st=await fs.lstat(file),bytes=await bounded(file,16384)
 let plain
 // Persistent, exclusive receipt before decrypting. Failed attempts are not
 // automatically replayed, and a second process cannot unwrap the same file.
 const f=await fs.open(marker,'wx',0o600)
 try{await f.writeFile('consumed\n');await f.sync()}finally{await f.close()}
 try{
  plain=await unwrap(bytes)
  const p=JSON.parse(plain.toString('utf8'))
  if(!exact(p,['version','installationId','tunnelId','key'])||p.version!==1||p.installationId!==policy.installationId||p.tunnelId!==policy.tunnelId||typeof p.key!=='string'||!/^sk-[A-Za-z0-9_-]{24,509}$/.test(p.key))throw Error('DOT_WINDOWS_ENROLLMENT_PAYLOAD_INVALID')
  // Only the exact staged encrypted object is removed before exposing key.
  const now=await fs.lstat(file)
  if(!now.isFile()||now.isSymbolicLink()||now.ino!==st.ino||now.dev!==st.dev||now.size!==st.size)throw Error('DOT_WINDOWS_ENROLLMENT_PAYLOAD_INVALID')
  await fs.unlink(file)
  return p.key
 }finally{plain?.fill(0);bytes.fill(0)}
}
export async function prepareWindowsEnrollment(args){
 const {safeStorage,userData,publisherRoot}=args
 const {policy,root,exe,manifest,verifiedIdentity}=await preflight(args)
 const storage=windowsDpapiStorage({root,legacy:safeStorage,verifiedIdentity});const store=windowsCredentialStore({safeStorage:storage,userData,verifiedRoot:root,verifiedIdentity})
 if(await present(path.join(root,'credential.enc')))refuse()
 const verifyProtected=args.verifyProtected??verifyWindowsProtectedRoot
 let used=false
 const enroll=async key=>{
  if(used)refuse();used=true
  const receipt=await fs.open(path.join(root,'enrollment.receipt'),'wx',0o600)
  const note=async stage=>{if(!/^[A-Z0-9_]{1,80}$/.test(stage))throw Error('DOT_WINDOWS_RECEIPT_INVALID');await receipt.writeFile(stage+'\n');await receipt.sync()}
  try{
   await note('VERIFY_BEGIN')
   await verifyEnrollmentCredential({key,onStage:note,makeSupervisor:credential=>createWindowsTunnelSupervisor({
   root,exe,manifest,publisherPublicKey:publisherRoot,tunnelId:policy.tunnelId,credential,proxy:policy.proxy,
   verifyProtected:({root,exe})=>verifyProtected({root,exe,files:['device-provisioning.json','tunnel-manifest.json']}),
   launchVerified:launchWindowsVerified})})
   await note('PERSIST_BEGIN')
   try{await store.enroll({tunnelId:policy.tunnelId,key})}catch{throw Error('DOT_WINDOWS_PERSIST_FAILED')}
   await note('PERSIST_OK')
   return {stored:true}
  }catch(e){await note('FAIL_'+(/^DOT_[A-Z0-9_]{1,70}$/.test(e?.message)?e.message:'UNKNOWN')).catch(()=>{});throw e}
  finally{await receipt.close()}

 }
 enroll.readProtected=()=>readProtectedEnrollment({root,exe,policy,verifyProtected})
 // Diagnostic-only invocation checks the identical signed preflight and
 // encrypted-store readiness, without reading a credential or polling.
 enroll.probe=async()=>{
  await verifyProtected({root,exe,files:['device-provisioning.json','tunnel-manifest.json']})
  try{await store.probe()}catch(e){throw Error(['DOT_WINDOWS_STORAGE_PATH_FAILED','DOT_WINDOWS_DPAPI_UNAVAILABLE','DOT_WINDOWS_DPAPI_FAILED'].includes(e?.message)?e.message:'DOT_WINDOWS_STORAGE_PROBE_FAILED')}
  const remote=await createPrivateHTTP({auth:()=>false,dispatch:()=>null}).catch(()=>{throw Error('DOT_WINDOWS_LOCAL_LISTENER_FAILED')})
  await remote.close()
  return true
 }

 return enroll
}
export async function readEnrollmentKey(stream=process.stdin){
 if(!stream||stream.isTTY)throw Error('DOT_WINDOWS_HIDDEN_INPUT_REQUIRED')
 let timer;const chunks=[];let size=0
 try{
  const deadline=new Promise((_,reject)=>{timer=setTimeout(()=>{stream.destroy?.();reject(Error('DOT_WINDOWS_HIDDEN_INPUT_TIMEOUT'))},30000)})
  const read=(async()=>{
   for await(const x of stream){const b=Buffer.from(x);size+=b.length;if(size>512)throw Error('DOT_WINDOWS_HIDDEN_INPUT_INVALID');chunks.push(b)
    if(b.includes(10))break
   }
   const data=Buffer.concat(chunks),s=data.toString('utf8')
   data.fill(0)
   if(!/^sk-[A-Za-z0-9_-]{24,509}\r?\n?$/.test(s))throw Error('DOT_WINDOWS_HIDDEN_INPUT_INVALID')
   return s.trim()
  })()
  return await Promise.race([read,deadline])
 }finally{clearTimeout(timer);for(const b of chunks)b.fill(0)}
}
