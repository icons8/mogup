// Windows current-user DPAPI via the bound storage adapter in trusted main only.
// No renderer method, plaintext file, clipboard integration or system key search.
import fs from 'node:fs/promises'
import {constants} from 'node:fs'
import path from 'node:path'
import {randomUUID} from 'node:crypto'
const marker=Buffer.from('MOGUP-WINDOWS-DOT-CREDENTIAL-1\n')
const validTunnel=s=>typeof s==='string'&&/^tunnel_(?:[a-z0-9]{4}_)?[a-z0-9]{32}$/.test(s)
const validKey=s=>typeof s==='string'&&/^sk-[A-Za-z0-9_-]{24,509}$/.test(s)
const refuse=()=>{throw Error('DOT_WINDOWS_CREDENTIAL_UNAVAILABLE')}
const shape=x=>x&&Object.keys(x).length===2&&validTunnel(x.tunnelId)&&validKey(x.key)
const inside=(parent,child)=>{const rel=path.relative(parent,child);return rel&&!rel.startsWith('..'+path.sep)&&rel!=='..'&&!path.isAbsolute(rel)}

export function windowsCredentialStore({safeStorage,userData,verifiedRoot=null,verifiedIdentity=null,platform=process.platform}){
 if(platform!=='win32'||!path.isAbsolute(userData)||!safeStorage)refuse()
 const logical=path.join(userData,'dot-windows'),dir=verifiedRoot??logical,file=path.join(dir,'credential.enc')
 if(!path.isAbsolute(dir)||path.basename(dir).toLowerCase()!=='dot-windows')refuse()
 async function verifyDirectory(create){
  try{const parent=await fs.realpath(userData)
  if(path.relative(parent,userData)!=='')refuse()
  if(create&&verifiedRoot===null){try{await fs.mkdir(dir,{mode:0o700})}catch(e){if(e.code!=='EEXIST')throw e}}
  const meta=await fs.lstat(dir);if(!meta.isDirectory()||meta.isSymbolicLink())refuse()
  const actual=await fs.realpath(dir)
  if(path.relative(actual,dir)!=='')refuse()
  if(verifiedRoot!==null){
   // The trusted provisioner verifies native ACL/reparse checks on both
   // paths. Independently require the logical fixed child and configured
   // canonical path to remain the SAME directory, not a supplied alias.
   const a=await fs.lstat(logical,{bigint:true}),b=await fs.lstat(dir,{bigint:true})
   if(!verifiedIdentity||!a.isDirectory()||a.isSymbolicLink()||!b.isDirectory()||b.isSymbolicLink()||a.ino===0n||a.ino!==b.ino||a.dev!==b.dev||b.ino!==verifiedIdentity.ino||b.dev!==verifiedIdentity.dev||path.relative(await fs.realpath(logical),dir)!=='')refuse()
  }else if(!inside(parent,actual))refuse()
  }catch{throw Error('DOT_WINDOWS_STORAGE_PATH_FAILED')}
  if(!(await safeStorage.isAsyncEncryptionAvailable?.()))throw Error('DOT_WINDOWS_DPAPI_UNAVAILABLE')
 }
 async function read(expectedTunnel){
  if(!validTunnel(expectedTunnel))refuse()
  try{
   await verifyDirectory(false)
   const meta=await fs.lstat(file)
   if(!meta.isFile()||meta.isSymbolicLink()||meta.size<=marker.length||meta.size>16384)refuse()
   const fd=await fs.open(file,constants.O_RDONLY|(constants.O_NOFOLLOW||0))
   let bytes
   try{const st=await fd.stat();if(st.ino!==meta.ino||st.dev!==meta.dev||st.size!==meta.size)refuse();bytes=await fd.readFile()}finally{await fd.close()}
   if(!bytes.subarray(0,marker.length).equals(marker))refuse()
   const decoded=await safeStorage.decryptStringAsync(bytes.subarray(marker.length))
   if(decoded?.isTemporarilyUnavailable||typeof decoded?.result!=='string')refuse()
   const data=JSON.parse(decoded.result)
   if(!shape(data)||data.tunnelId!==expectedTunnel)refuse()
   return data.key
  }catch(e){if(e.code==='ENOENT')return null;refuse()}
 }
 async function enroll({tunnelId,key}){
  if(!shape({tunnelId,key}))refuse()
  await verifyDirectory(true)
  const temp=path.join(dir,'.credential-'+randomUUID()+'.tmp')
  let fd
  try{
   // Explicit enrollment only. No automatic overwrite/rotation or fallback.
   const sealed=await safeStorage.encryptStringAsync(JSON.stringify({tunnelId,key}))
   if(!Buffer.isBuffer(sealed)||sealed.length<1||sealed.length>16384-marker.length)refuse()
   fd=await fs.open(temp,constants.O_CREAT|constants.O_EXCL|constants.O_WRONLY,0o600)
   await fd.writeFile(Buffer.concat([marker,sealed]));await fd.sync();await fd.close();fd=null
   await fs.link(temp,file)
   return {stored:true}
  }catch{refuse()}finally{if(fd)await fd.close().catch(()=>{});await fs.unlink(temp).catch(()=>{})}
 }
 return Object.freeze({read,enroll,probe:async()=>{await verifyDirectory(false);return true}})
}
