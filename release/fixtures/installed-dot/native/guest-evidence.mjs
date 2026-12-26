// Protected disposable guest only. No process discovery, window or Keychain reads.
// File on disk + process presence alone is explicitly NOT evidence of active code.
import {constants} from 'node:fs'
import {lstat,realpath,open} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {authentic,digest} from '../../../../native/desktop/releases.mjs'
import {need} from '../../../compatibility/dot-promotion-proof.mjs'
const ver=/^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/,hex=/^[0-9a-f]{64}$/,id=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
async function packedFile(path,max){
 const before=await lstat(path);need(before.isFile()&&!before.isSymbolicLink()&&before.nlink===1&&before.size>0&&before.size<=max,'fixture file is not a unique bounded regular file')
 const fd=await open(path,constants.O_RDONLY|(constants.O_NOFOLLOW??0))
 try{
  const x=await fd.stat({bigint:true}),bytes=await fd.readFile(),y=await fd.stat({bigint:true}),named=await lstat(path,{bigint:true})
  need(x.isFile()&&x.nlink===1n&&x.size===BigInt(before.size)&&x.size===BigInt(bytes.length)&&
    [y,named].every(z=>z.isFile()&&z.nlink===1n&&z.ino===x.ino&&z.dev===x.dev&&z.size===x.size&&z.ctimeNs===x.ctimeNs&&z.mtimeNs===x.mtimeNs),'fixture file replaced during read')
  return bytes
 }finally{await fd.close()}
}
export async function verifyProfileSelection({guestRoot,slot,ref,pub}){
 need(typeof slot==='string'&&id.test(slot)&&ref&&ver.test(ref.version)&&hex.test(ref.sha256)&&Number.isSafeInteger(ref.size)&&ref.size>0&&ref.size<=24000000,'invalid fixture slot or editor reference')
 const configured=resolve(guestRoot),rootStat=await lstat(configured);need(rootStat.isDirectory()&&!rootStat.isSymbolicLink(),'fixture root alias')
 const base=await realpath(configured) // normalize legitimate OS aliases, e.g. macOS /var → /private/var; never follow profile aliases
 let dir=base
 for(const segment of ['profiles',slot,'user-data','editor-v1']){
  dir=join(dir,segment);const st=await lstat(dir);need(st.isDirectory()&&!st.isSymbolicLink()&&await realpath(dir)===dir,'fixture profile directory alias')
 }
 const archive=join(dir,ref.version+'.asar'),metadata=JSON.parse(await packedFile(join(dir,ref.version+'.json'),16384))
 need(metadata.version===ref.version&&metadata.sha256===ref.sha256&&metadata.size===ref.size&&authentic(metadata,pub),'profile metadata signature or exact target mismatch')
 const body=await packedFile(archive,ref.size);need(body.length===ref.size&&digest(body)===ref.sha256,'profile ASAR differs from signed tested bytes')
 return {archive,entry:join(archive,'main.mjs'),version:metadata.version,sha256:metadata.sha256,size:metadata.size}
}
const sameProcess=(a,b)=>a&&b&&a.pid===b.pid&&a.birth===b.birth&&a.executableSha256===b.executableSha256
export function requireActiveImport({selected,osBefore,osAfter,pinnedExecutable,expectedChallenge,receipt}){
 need(osBefore?.pid>0&&Number.isSafeInteger(osBefore.pid)&&typeof osBefore.birth==='string'&&/^[0-9]{1,24}$/.test(osBefore.birth)&&hex.test(pinnedExecutable)&&osBefore.executableSha256===pinnedExecutable&&sameProcess(osBefore,osAfter),'unknown/replaced native process')
 // Values come from authenticated, protected native/loader collectors, not
 // renderer IPC and not an arbitrary JSON file. This pure validator does not
 // authenticate producers and must not be used alone to sign anything.
 need(id.test(expectedChallenge)&&receipt?.challenge===expectedChallenge&&receipt.peerPid===osBefore.pid&&receipt.peerBirth===osBefore.birth&&
  receipt.phase==='accepted-entry-running'&&receipt.entry===selected.entry&&receipt.peerVerified===true&&receipt.mainObserved===true&&
  receipt.traceLost===0&&receipt.firstSeq>0&&Number.isSafeInteger(receipt.firstSeq)&&Number.isSafeInteger(receipt.lastSeq)&&receipt.lastSeq>receipt.firstSeq&&
  receipt.openedSha256===selected.sha256,'no correlated post-import and native open evidence for this process')
 return {version:selected.version,sha256:selected.sha256,size:selected.size,processStart:osBefore.pid+':'+osBefore.birth}
}
// Standalone probes are only partial capabilities, never a zero-prompt proof.
export function nativeCoverage(os,cap){
 if(os==='macos')return {canProbe:cap?.guiLogin===true&&cap?.axTrustedWithoutPrompt===true&&cap?.appEvents===true&&cap?.securityAgentEvents===true,attestable:false}
 if(os==='windows')return {canProbe:cap?.interactive===true&&cap?.defaultInput===true&&cap?.desktopSwitchHook===true&&cap?.modalHook===true,attestable:false}
 return {canProbe:false,attestable:false}
}
