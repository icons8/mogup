// CurrentUser Windows DPAPI, via the already verified native system helper.
// The Electron Chromium safeStorage backend can be unavailable in the
// ordinary installed profile; no plaintext fallback, key in argv/env, or
// untrusted helper. Fixed owner-only root and bounded anonymous pipes.
import {spawn} from 'node:child_process'
import fs from 'node:fs/promises'
import path from 'node:path'
import {randomBytes,timingSafeEqual} from 'node:crypto'
import {verifiedSystemPowerShell} from './native-launch.mjs'
const format=Buffer.from('MOGUP-WINDOWS-OS-DPAPI-1\n'),MAX=32768
const fail=()=>{throw Error('DOT_WINDOWS_DPAPI_FAILED')}
const script=String.raw`$ErrorActionPreference='Stop'
try{
 Add-Type -AssemblyName System.Security
 $root=[IO.Path]::GetFullPath([Console]::In.ReadLine())
 $p=$root
 while($p){if(([IO.File]::GetAttributes($p) -band [IO.FileAttributes]::ReparsePoint) -ne 0){throw 'reparse'};$parent=[IO.Path]::GetDirectoryName($p);if(-not $parent -or $parent -ieq $p){break};$p=$parent}
 $sid=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value
 $acl=[IO.Directory]::GetAccessControl($root,[Security.AccessControl.AccessControlSections]'Access,Owner')
 if(-not $acl.AreAccessRulesProtected -or $acl.GetOwner([Security.Principal.SecurityIdentifier]).Value -ne $sid){throw 'owner'}
 $userFull=$false
 foreach($rule in $acl.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier])){
  if($rule.AccessControlType -ne 'Allow' -or $rule.IdentityReference.Value -notin @($sid,'S-1-5-18')){throw 'acl'}
  if($rule.IdentityReference.Value -eq $sid -and ($rule.FileSystemRights -band [Security.AccessControl.FileSystemRights]::FullControl) -eq [Security.AccessControl.FileSystemRights]::FullControl){$userFull=$true}
 }
 if(-not $userFull){throw 'user'}
 $op=[Console]::In.ReadLine();$b=[Convert]::FromBase64String([Console]::In.ReadLine())
 if($b.Length -lt 1 -or $b.Length -gt 32768){throw 'size'}
 $entropy=[Text.Encoding]::ASCII.GetBytes('MogupDot-CurrentUser-v1')
 if($op -eq 'protect'){$out=[Security.Cryptography.ProtectedData]::Protect($b,$entropy,[Security.Cryptography.DataProtectionScope]::CurrentUser)}
 elseif($op -eq 'unprotect'){$out=[Security.Cryptography.ProtectedData]::Unprotect($b,$entropy,[Security.Cryptography.DataProtectionScope]::CurrentUser)}
 else{throw 'op'}
 if($out.Length -lt 1 -or $out.Length -gt 32768){throw 'size'}
 [Console]::WriteLine([Convert]::ToBase64String($out))
 [Array]::Clear($b,0,$b.Length);[Array]::Clear($out,0,$out.Length)
}catch{exit 1}`
export function windowsDpapiStorage({root,legacy,verifiedIdentity=null,platform=process.platform,resolveHelper=verifiedSystemPowerShell,run=runDPAPI}){
 if(platform!=='win32'||!path.isAbsolute(root)||path.basename(root)!=='dot-windows'||/[\r\n\0]/.test(root))fail()
 let helper,probe
 const pw=()=>helper??=(Promise.resolve().then(resolveHelper))
 async function crypt(op,bytes){
  if(!Buffer.isBuffer(bytes)||bytes.length<1||bytes.length>MAX)fail()
  const st=await fs.lstat(root,{bigint:true});if(!st.isDirectory()||st.isSymbolicLink()||verifiedIdentity&&(st.ino!==verifiedIdentity.ino||st.dev!==verifiedIdentity.dev)||path.relative(await fs.realpath(root),root)!=='')fail()
  const out=await run(await pw(),root,op,bytes)
  if(!Buffer.isBuffer(out)||out.length<1||out.length>MAX)fail()
  return out
 }
 async function isAsyncEncryptionAvailable(){
  if(!probe)probe=(async()=>{
   const token=randomBytes(32);let enc,plain
   try{enc=await crypt('protect',token);plain=await crypt('unprotect',enc);return plain.length===token.length&&timingSafeEqual(plain,token)}
   finally{token.fill(0);enc?.fill(0);plain?.fill(0)}
  })()
  return probe
 }
 return Object.freeze({
  isAsyncEncryptionAvailable,
  async encryptStringAsync(value){
   if(typeof value!=='string')fail();const b=Buffer.from(value,'utf8')
   try{return Buffer.concat([format,await crypt('protect',b)])}finally{b.fill(0)}
  },
  async decryptStringAsync(bytes){
   if(!Buffer.isBuffer(bytes))fail()
   if(!bytes.subarray(0,format.length).equals(format)){
    // Existing Electron async ciphertext only. No fallback for a failed
    // native DPAPI blob, and no automatic widening or plaintext fallback.
    if(!await legacy?.isAsyncEncryptionAvailable?.())fail()
    const d=await legacy.decryptStringAsync(bytes)
    return {...d,shouldReEncrypt:true}
   }
   const p=await crypt('unprotect',bytes.subarray(format.length))
   try{return {result:p.toString('utf8'),isTemporarilyUnavailable:false,shouldReEncrypt:false}}finally{p.fill(0)}
  }
 })
}
function runDPAPI(ps,root,op,bytes){
 return new Promise((resolve,reject)=>{
  const child=spawn(ps,['-NoLogo','-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')],{
   windowsHide:true,stdio:['pipe','pipe','ignore'],cwd:'C:\\Windows\\System32',
   env:{SystemRoot:'C:\\Windows',WINDIR:'C:\\Windows',PATH:'C:\\Windows\\System32',PSModulePath:'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\Modules'}})
  let chunks=[],size=0,done=false
  const end=(error,out)=>{if(done)return;done=true;clearTimeout(timer);for(const b of chunks)b.fill(0);chunks=[];if(error)reject(Error('DOT_WINDOWS_DPAPI_FAILED'));else resolve(out)}
  const timer=setTimeout(()=>{child.kill();end(true)},15000)
  child.stdin.on('error',()=>{})
  child.stdout.on('data',ch=>{if(done)return;size+=ch.length;if(size>45000){child.kill();end(true)}else chunks.push(Buffer.from(ch))})
  child.once('error',()=>end(true))
  child.once('close',code=>{
   if(done)return
   const raw=Buffer.concat(chunks)
   try{const s=raw.toString('ascii').trim();const b=Buffer.from(s,'base64')
    if(code!==0||!/^[A-Za-z0-9+/=]+$/.test(s)||b.toString('base64')!==s||b.length<1||b.length>MAX){b.fill(0);end(true)}
    else end(false,b)
   }finally{raw.fill(0)}
  })
  child.stdin.end(root+'\n'+op+'\n'+bytes.toString('base64')+'\n')
 })
}
