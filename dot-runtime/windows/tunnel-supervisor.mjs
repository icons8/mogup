import fs from 'node:fs/promises'
import path from 'node:path'
import {uptime} from 'node:os'
import {randomUUID,createHash} from 'node:crypto'
import {verifyTunnelManifest} from './tunnel-manifest.mjs'
const validID=x=>typeof x==='string'&&/^tunnel_(?:[a-z0-9]{4}_)?[a-z0-9]{32}$/.test(x)
const delay=ms=>new Promise(r=>setTimeout(r,ms))
const quote=JSON.stringify
const processAlive=pid=>{try{process.kill(pid,0);return true}catch(e){return e.code!=='ESRCH'}}
export function windowsTunnelProfile({tunnelId,port,healthFile,proxy=null}){
 if(!validID(tunnelId)||!Number.isInteger(port)||port<1||port>65535||!path.isAbsolute(healthFile)||/[\r\n\0]/.test(healthFile))throw Error('DOT_TUNNEL_PROFILE_INVALID')
 let proxyLine=[];if(proxy!==null){const u=new URL(proxy);if(u.protocol!=='http:'||!['127.0.0.1','[::1]'].includes(u.hostname)||!u.port||u.username||u.password||u.pathname!=='/'||u.search||u.hash)throw Error('DOT_TUNNEL_PROFILE_INVALID');proxyLine=['  http_proxy: '+quote(u.href)]}
 return ['config_version: 1','control_plane:','  base_url: "https://api.openai.com"','  tunnel_id: '+quote(tunnelId),
 '  api_key: "env:CONTROL_PLANE_API_KEY"',...proxyLine,'health:','  listen_addr: "127.0.0.1:0"','  url_file: '+quote(healthFile),
 'admin_ui:','  open_browser: false','log:','  level: info','  format: json','mcp:','  server_urls:','    - channel: main',
 '      url: "http://127.0.0.1:'+port+'/mcp"','  extra_headers:','    X-Mogup-Device-Key: "env:MOGUP_V3_DEVICE_TOKEN"',
 '  discovery_extra_headers:','    X-Mogup-Device-Key: "env:MOGUP_V3_DEVICE_TOKEN"','  oauth_discovery: disabled',''].join('\n')
}
export async function freshSuccessfulPoll(response,began,now){
 let n=0,chunks=[]
 for await(const chunk of response.body){n+=chunk.length;if(n>1_048_576)return false;chunks.push(Buffer.from(chunk))}
 const lines=Buffer.concat(chunks).toString('utf8').split('\n')
 return lines.some(line=>{
  const m=/^commands_poll_last_successful_timestamp_seconds(?:\{[^\r\n]*\})? ([0-9.eE+\-]+)$/.exec(line)
  if(!m)return false
  const t=Number(m[1])*1000
  return Number.isFinite(t)&&t>0&&t>=began-1000&&t<=now+1000
 })
}
export function createWindowsTunnelSupervisor({root,exe,manifest,publisherPublicKey,tunnelId,credential,launchVerified,verifyProtected,proxy=null,request=fetch,now=Date.now,sleep=delay,arch=process.arch,recover=false,bootedAt=()=>Date.now()-uptime()*1000,alive=processAlive}){
 if(!path.isAbsolute(root)||!path.isAbsolute(exe)||path.basename(exe).toLowerCase()!=='tunnel-client.exe'||
 !validID(tunnelId)||typeof credential?.read!=='function'||typeof launchVerified!=='function'||typeof verifyProtected!=='function')throw Error('DOT_TUNNEL_CONFIGURATION_REQUIRED')
 const latch=path.join(root,'startup.lock')
 let begun=false,stopping=false,failed=false,markerOwned=false,markerStat=null,owned=null,runDir=null,runStat=null,startupPromise=null,stopPromise=null,ownedStop=null,stopFault=false
 function stopChild(){
  if(stopFault)return Promise.reject(Error('DOT_TUNNEL_STOP_UNCONFIRMED'))
  if(ownedStop)return ownedStop
  const p=owned;if(!p)return Promise.resolve()
  ownedStop=(async()=>{
   try{await p.stop();if(owned===p)owned=null}
   catch{failed=true;stopFault=true;throw Error('DOT_TUNNEL_STOP_UNCONFIRMED')}
   finally{ownedStop=null}
  })()
  return ownedStop
 }
 function start(args){
  if(begun||stopping)return Promise.reject(Error('DOT_TUNNEL_ALREADY_STARTED'))
  begun=true;startupPromise=doStart(args);return startupPromise
 }
 function assertStarting(){if(stopping)throw Error('DOT_TUNNEL_STOPPING')}
 async function claimChild(promise){
  const child=await promise
  owned=child
  if(stopping){await stopChild();throw Error('DOT_TUNNEL_STOPPING')}
  return child
 }
 // Only on the person's explicit restart, and only when the previous tunnel cannot still run:
 // its stop was confirmed, Windows has restarted since, or the editor that owned its job is gone.
 async function releaseLatch(){
  let st;try{st=await fs.lstat(latch)}catch(e){if(e.code==='ENOENT')return;throw e}
  if(!st.isFile()||st.isSymbolicLink()||st.size>64)throw Error('DOT_TUNNEL_LATCH_INVALID')
  const text=(await fs.readFile(latch,'utf8')).trim(),pid=Number(/^starting (\d{1,10})$/.exec(text)?.[1])
  if(text!=='stopped'&&st.mtimeMs>=bootedAt()-5000){
   if(!pid||pid===process.pid||alive(pid))throw Error('DOT_TUNNEL_STILL_OWNED')
   await sleep(10000) // the native guard closes its job when its parent disappears
  }
  const current=await fs.lstat(latch)
  if(current.ino!==st.ino||current.dev!==st.dev||current.mtimeMs!==st.mtimeMs)throw Error('DOT_TUNNEL_STILL_OWNED')
  await fs.unlink(latch)
 }
 async function doStart({port,deviceToken,onFault,requireSuccessfulPoll=false,onStage=()=>{}}){
  let stage='PROTECTED_ROOT'
  const mark=async s=>{stage=s;await onStage(s)}
  try{
   await mark('PROTECTED_ROOT');await verifyProtected({root,exe})
   const rootReal=await fs.realpath(root)
   const st=await fs.lstat(root);if(!st.isDirectory()||st.isSymbolicLink()||path.relative(root,rootReal)!=='')throw Error('DOT_TUNNEL_DIRECTORY_UNSAFE')
   const exest=await fs.lstat(exe)
   if(!exest.isFile()||exest.isSymbolicLink()||exest.size<1||exest.size>150_000_000)throw Error('DOT_TUNNEL_BINARY_UNSAFE')
   // No credential access before exact detached manifest verification.
   await mark('BINARY_MANIFEST');const binary=await fs.readFile(exe)
   const m=verifyTunnelManifest(manifest,publisherPublicKey,binary,{arch})
   await mark('LATCH_CREATE');if(recover)await releaseLatch()
   const handle=await fs.open(latch,'wx',0o600)
   try{await handle.writeFile('starting '+process.pid+'\n');await handle.sync();markerStat=await handle.stat()}finally{await handle.close()}
   markerOwned=true
   await mark('CREDENTIAL_READ');assertStarting();const key=await credential.read(tunnelId);assertStarting()
   if(typeof key!=='string'||!/^sk-[A-Za-z0-9_-]{24,509}$/.test(key)||typeof deviceToken!=='string'||!/^[A-Za-z0-9_-]{32,128}$/.test(deviceToken))throw Error('DOT_TUNNEL_CREDENTIAL_REQUIRED')
   await mark('PROFILE_WRITE');runDir=path.join(root,'run-'+randomUUID());await fs.mkdir(runDir,{mode:0o700});runStat=await fs.lstat(runDir)
   const health=path.join(runDir,'health.url'),profile=path.join(runDir,'mogup-dot-private.yaml')
   const profileBytes=Buffer.from(windowsTunnelProfile({tunnelId,port,healthFile:health,proxy}))
   await fs.writeFile(profile,profileBytes,{flag:'wx',mode:0o600})
   const opts={exe,expectedSHA:m.sha256,profileSHA:createHash('sha256').update(profileBytes).digest('hex'),profileDir:runDir,key,deviceToken}
   // launchVerified must keep a non-write/delete shared handle on the exact
   // executable throughout execution, use a Windows Job Object on failure,
   // and deliver secrets via stdin/environment only. No plain spawn fallback.
   await mark('DOCTOR_LAUNCH');assertStarting();const doctor=await claimChild(launchVerified({...opts,operation:'doctor'}))
   await mark('DOCTOR_WAIT');const code=await doctor.wait(30000)
   await stopChild()
   if(code!==0||stopping)throw Error('DOT_TUNNEL_DOCTOR_FAILED')
   await mark('RUN_LAUNCH');assertStarting();const child=await claimChild(launchVerified({...opts,operation:'run'}))
   void child.wait(0).then(()=>{if(!stopping){failed=true;onFault?.()}},()=>{if(!stopping){failed=true;onFault?.()}})
   await mark('RUN_READINESS');const began=now(),end=began+(requireSuccessfulPoll?90000:40000)
   let ready=false
   while(!stopping&&!failed&&now()<end){
    try{
     const stat=await fs.lstat(health)
     if(!stat.isFile()||stat.isSymbolicLink()||stat.size>256)throw Error('DOT_TUNNEL_HEALTH_INVALID')
     const raw=(await fs.readFile(health,'utf8')).trim(),u=new URL(raw)
     if(u.protocol!=='http:'||u.hostname!=='127.0.0.1'||!u.port||u.username||u.password||u.search||u.hash||u.pathname!=='/')throw Error('DOT_TUNNEL_HEALTH_INVALID')
     if(typeof child.ownsListener!=='function'||!await child.ownsListener(Number(u.port)))throw Error('DOT_TUNNEL_HEALTH_OWNER_INVALID')
     const response=await request(u.origin+'/readyz',{method:'GET',redirect:'error',signal:AbortSignal.timeout(1500),cache:'no-store'})
     if(response.status===200&&await child.ownsListener(Number(u.port))){
      if(requireSuccessfulPoll){
       const metrics=await request(u.origin+'/metrics',{method:'GET',redirect:'error',signal:AbortSignal.timeout(1500),cache:'no-store'})
       if(metrics.status!==200||!await freshSuccessfulPoll(metrics,began,now())||!await child.ownsListener(Number(u.port)))throw Error('DOT_TUNNEL_POLL_UNVERIFIED')
      }
      ready=true;break
     }
    }catch{}
    await sleep(250)
   }
   if(!ready||stopping||failed)throw Error('DOT_TUNNEL_NOT_READY')
   await mark(requireSuccessfulPoll?'POLL_VERIFIED':'LOCAL_READY')
  }catch{if(!stopping)failed=true;await stopChild().catch(()=>{failed=true;stopFault=true});await cleanup();throw Error(stopFault?'DOT_TUNNEL_STOP_UNCONFIRMED':'DOT_TUNNEL_FAILED_'+stage)}
 }
 async function cleanup(){
  if(owned||stopFault)return // leave exact owned state and latch for recovery
  if(runDir&&runStat){
   try{const st=await fs.lstat(runDir);if(st.isDirectory()&&!st.isSymbolicLink()&&st.ino===runStat.ino&&st.dev===runStat.dev){
    for(const name of ['health.url','mogup-dot-private.yaml']){const f=path.join(runDir,name);try{const m=await fs.lstat(f);if(m.isFile()&&!m.isSymbolicLink())await fs.unlink(f)}catch{}}
    await fs.rmdir(runDir)
   }}catch{}
  }
  if(markerOwned&&markerStat){
   try{const st=await fs.lstat(latch);if(st.isFile()&&!st.isSymbolicLink()&&st.ino===markerStat.ino&&st.dev===markerStat.dev){
    // After a fault the latch stays, so nothing restarts by itself, but it records the confirmed stop.
    if(failed)await fs.writeFile(latch,'stopped\n',{flag:'r+'}).then(()=>fs.truncate(latch,8));else await fs.unlink(latch)
   }}catch{}
  }
 }
 function stop(){
  if(stopPromise)return stopPromise
  stopping=true
  stopPromise=(async()=>{
   try{await stopChild()}catch{failed=true;stopFault=true}
   // Any awaited launch resolves to a child which claimChild must stop
   // before startup settles. Never return while a late child can escape.
   if(startupPromise)await startupPromise.catch(()=>{})
   await stopChild().catch(()=>{failed=true;stopFault=true})
   await cleanup()
   if(owned||stopFault)throw Error('DOT_TUNNEL_STOP_UNCONFIRMED')
  })()
  return stopPromise
 }
 return {start,stop}
}
