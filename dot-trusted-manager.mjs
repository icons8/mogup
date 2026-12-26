// macOS private candidate only. Immutable public key is compiled in app source;
// signed local allowance is the sole authority; native relay verifies parent and peer.
import {spawn,execFileSync} from 'node:child_process'
import {createInterface} from 'node:readline'
import {verifiedStream} from './dot-stream.mjs'
import {readLocalAllowance,verifyRolePayload} from './dot-trust.mjs'
import {join} from 'node:path'
import {homedir} from 'node:os'
import {PUBLIC_DOT_TRUST_ROOT} from './dot-trust-root.mjs'
export function localPolicyPath(){return join(homedir(),'.local','share','mogup-dot-private','allowance.json')}
export function openTrustedManager(role,{bootstrapPublicRoot=null,moduleURL=null,updateDir=null}={}){
 if(process.platform!=='darwin')throw Error('DOT_TRUST_NOT_CONFIGURED')
 // Private one-build root or the existing verified signed bootstrap's public
 // publisher key, never feed URL/channel, a user-provided root or an API key.
 const publicRoot=PUBLIC_DOT_TRUST_ROOT||(role==='editor'?bootstrapPublicRoot:null)
 if(!publicRoot)throw Error('DOT_TRUST_NOT_CONFIGURED')
 const policy=readLocalAllowance(localPolicyPath(),publicRoot)
 if(!PUBLIC_DOT_TRUST_ROOT&&policy.version!==2)throw Error('DOT_UPDATE_ALLOWANCE_REQUIRED')
 const update=policy.version===2&&role==='editor'?{moduleURL,updateDir,publisherRoot:publicRoot}:null
 const p=verifyRolePayload(policy,role,process.resourcesPath,update)
 // Actual app bundle and sealed resources must verify before using embedded verifier.
 execFileSync('/usr/bin/codesign',['--verify','--deep','--strict',p.bundle],{stdio:'ignore',timeout:6000})
 if(p.verifierBundle!==p.bundle)execFileSync('/usr/bin/codesign',['--verify','--deep','--strict',p.verifierBundle],{stdio:'ignore',timeout:6000})
 execFileSync(p.verifier,[String(process.pid),p.ownRequirement],{stdio:'ignore',timeout:2000,env:{PATH:'/usr/bin:/bin'}})
 let own=null,closed=false
 function connect(){
  if(closed||own)throw Error('DOT_PEER_BUSY')
  const mode=role==='runtime'?'listen':'connect'
  const child=spawn(p.relay,[mode,p.socket],{stdio:['pipe','pipe','pipe'],env:{PATH:'/usr/bin:/bin'}})
  own=child
  const lines=createInterface({input:child.stderr})
  let resolveReady,rejectReady,resolvePeer,rejectPeer,lease=null
  const ready=new Promise((r,j)=>{resolveReady=r;rejectReady=j}),peer=new Promise((r,j)=>{resolvePeer=r;rejectPeer=j})
  ready.catch(()=>{});peer.catch(()=>{})
  const timer=setTimeout(()=>{child.kill();rejectReady(Error('DOT_PEER_TIMEOUT'));rejectPeer(Error('DOT_PEER_TIMEOUT'))},6500)
  timer.unref()
  lines.on('line',line=>{
   if(role==='runtime'&&/^LEASE_BOUND [0-9 ]{5,160}$/.test(line))lease=line.slice(12)
   if(line==='READY'){if(role==='runtime')clearTimeout(timer);resolveReady()}
   if(line==='PEER_VERIFIED'){
    try{
      execFileSync(p.verifier,[String(child.pid),p.relayRequirement],{stdio:'ignore',timeout:2000,env:{PATH:'/usr/bin:/bin'}})
      clearTimeout(timer)
      resolvePeer(verifiedStream(child.stdout,child.stdin,{verified:true}))
    }catch{child.kill();rejectPeer(Error('DOT_PEER_IDENTITY_DENIED'))}
   }
  })
  child.once('exit',()=>{clearTimeout(timer);if(own===child)own=null;rejectReady(Error('DOT_PEER_CLOSED'));rejectPeer(Error('DOT_PEER_CLOSED'))})
  child.once('error',()=>{clearTimeout(timer);if(own===child)own=null;rejectReady(Error('DOT_PEER_START'));rejectPeer(Error('DOT_PEER_START'))})
  return {child,ready,peer,lease:()=>lease}
 }
 // Trusted manager owns only its own launched process and recorded receipt.
 async function recover(handle){
  if(role!=='runtime'||!handle?.lease()||handle.child.exitCode===null&&handle.child.signalCode===null)throw Error('DOT_RECOVERY_DENIED')
  const receipt=handle.lease()
  await new Promise((ok,no)=>{
   const repair=spawn(p.relay,['recover',p.socket],{stdio:['pipe','ignore','ignore'],env:{PATH:'/usr/bin:/bin'}})
   const t=setTimeout(()=>{repair.kill();no(Error('DOT_RECOVERY_TIMEOUT'))},3000);t.unref()
   repair.once('exit',code=>{clearTimeout(t);code===0?ok():no(Error('DOT_RECOVERY_DENIED'))})
   repair.once('error',()=>{clearTimeout(t);no(Error('DOT_RECOVERY_DENIED'))})
   repair.stdin.end(receipt+'\n')
  })
 }
 function close(){closed=true;own?.stdin.end()}
 return {connect,recover,close,expectedDeviceDigest:()=>policy.expectedDeviceDigest}
}
