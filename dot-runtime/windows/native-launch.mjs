// Trusted Windows main only. Script bytes must be from the signed editor ASAR.
// No key in command line, inherited environment, stdout, log or script file.
import {spawn,execFileSync} from 'node:child_process'
import {readFile,realpath,lstat} from 'node:fs/promises'
import path from 'node:path'
import {createInterface} from 'node:readline'
import {gunzipSync} from 'node:zlib'
const delay=ms=>new Promise(r=>{const timer=setTimeout(r,ms);timer.unref?.()})
export async function verifiedSystemPowerShell(systemRoot=process.env.SystemRoot){
 // Standard Windows-volume only for this private MVP. No user-controlled
 // SystemRoot/PATH interpreter choice or fallback.
 if(typeof systemRoot!=='string'||systemRoot.toLowerCase()!=='c:\\windows')throw Error('DOT_WINDOWS_SYSTEM_ROOT_UNSUPPORTED')
 const powershell='C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe'
 const meta=await lstat(powershell)
 if(!meta.isFile()||meta.isSymbolicLink()||path.relative(await realpath(powershell),powershell)!=='')throw Error('DOT_WINDOWS_GUARD_UNAVAILABLE')
 // Before creating the secret-handling process, validate the protected
 // system executable's Microsoft Authenticode signature without any secret.
 const authScript='$s=Get-AuthenticodeSignature -LiteralPath "C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe";if($s.Status -eq "Valid" -and $s.SignerCertificate.Subject -match "O=Microsoft Corporation"){[Console]::WriteLine("SYSTEM_SIGNATURE_OK")}else{exit 1}'
 const auth=execFileSync(powershell,['-NoLogo','-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(authScript,'utf16le').toString('base64')],{encoding:'utf8',windowsHide:true,stdio:['ignore','pipe','ignore'],timeout:15000,env:{SystemRoot:'C:\\Windows',WINDIR:'C:\\Windows',PATH:'C:\\Windows\\System32',PSModulePath:'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\Modules'},cwd:'C:\\Windows\\System32'})
 if(auth.trim()!=='SYSTEM_SIGNATURE_OK')throw Error('DOT_WINDOWS_SYSTEM_SIGNATURE_REQUIRED')
 return powershell
}
export async function launchWindowsVerified({exe,expectedSHA,profileSHA,profileDir,key,deviceToken,operation},{platform=process.platform,systemRoot=process.env.SystemRoot}={}){
 if(platform!=='win32'||!path.isAbsolute(exe)||!path.isAbsolute(profileDir)||typeof systemRoot!=='string'||!path.isAbsolute(systemRoot)||
 !/^[a-f0-9]{64}$/.test(expectedSHA)||!/^[a-f0-9]{64}$/.test(profileSHA)||!['doctor','run'].includes(operation)||!/^sk-[A-Za-z0-9_-]{24,509}$/.test(key)||!/^[A-Za-z0-9_-]{32,128}$/.test(deviceToken))throw Error('DOT_WINDOWS_GUARD_INPUT')
 const powershell=await verifiedSystemPowerShell(systemRoot)
 let script
 try{script=await readFile(new URL('./native-launch.ps1',import.meta.url),'utf8')}catch(e){if(e.code!=='ENOENT')throw e;script=gunzipSync(await readFile(new URL('./native-launch.ps1.gz',import.meta.url)),{maxOutputLength:65536}).toString('utf8')}
 const encoded=Buffer.from(script,'utf16le').toString('base64')
 const env=Object.fromEntries(['SystemRoot','WINDIR','TEMP','TMP','USERPROFILE','LOCALAPPDATA','APPDATA','SystemDrive'].filter(k=>typeof process.env[k]==='string').map(k=>[k,process.env[k]]))
 env.PSModulePath='C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\Modules'
 const child=spawn(powershell,['-NoLogo','-NoProfile','-NonInteractive','-EncodedCommand',encoded],{windowsHide:true,stdio:['pipe','pipe','ignore'],env,cwd:'C:\\Windows\\System32'})
 const lines=createInterface({input:child.stdout})
 let ready=false,settled=false,outcome,resolveReady,rejectReady,resolveExit,rejectExit,portCheck=null
 const readyPromise=new Promise((r,j)=>{resolveReady=r;rejectReady=j});readyPromise.catch(()=>{})
 const exitPromise=new Promise((r,j)=>{resolveExit=r;rejectExit=j});exitPromise.catch(()=>{})
 lines.on('line',line=>{
  if(line==='GUARD_READY'){ready=true;resolveReady()}
  else if(/^CHILD_EXIT -?\d{1,10}$/.test(line))outcome=Number(line.slice(11))
  else if(/^PORT_(OWNED|DENIED) [0-9]{1,5}$/.test(line)&&portCheck){const n=Number(line.split(' ')[1]);if(n===portCheck.port){const check=portCheck;portCheck=null;check.resolve(line.startsWith('PORT_OWNED'))}}
  else if(line==='GUARD_FAILED'&&!ready)rejectReady(Error('DOT_WINDOWS_GUARD_FAILED'))
 })
 child.once('close',code=>{settled=true;if(portCheck){portCheck.resolve(false);portCheck=null}if(!ready)rejectReady(Error('DOT_WINDOWS_GUARD_FAILED'));if(code===0&&Number.isSafeInteger(outcome))resolveExit(outcome);else rejectExit(Error('DOT_WINDOWS_GUARD_FAILED'))})
 child.once('error',()=>{settled=true;rejectReady(Error('DOT_WINDOWS_GUARD_FAILED'));rejectExit(Error('DOT_WINDOWS_GUARD_FAILED'))})
 child.stdin.on('error',()=>{})
 child.stdin.write(JSON.stringify({exe,expectedSHA,profileSHA,profileDir,key,deviceToken,operation})+'\n')
 async function ownsListener(port){
  if(!ready||settled||portCheck||!Number.isInteger(port)||port<1||port>65535)return false
  let resolve;const promise=new Promise(r=>resolve=r);const check={port,resolve};portCheck=check
  child.stdin.write('CHECK_PORT '+port+'\n')
  const answer=await Promise.race([promise,delay(2000).then(()=>false)])
  if(portCheck===check)portCheck=null
  return answer
 }
 async function stop(){
  if(settled)return
  // EOF/STOP causes the guard to close its job. Forced guard termination
  // also closes the Job Object handle and kills just that child group.
  child.stdin.end('STOP\n')
  await Promise.race([exitPromise.catch(()=>{}),delay(5000)])
  if(!settled){child.kill();await Promise.race([exitPromise.catch(()=>{}),delay(3000)])}
  if(!settled)throw Error('DOT_WINDOWS_GUARD_STOP_FAILED')
 }
 try{await Promise.race([readyPromise,delay(12000).then(()=>{throw Error('DOT_WINDOWS_GUARD_TIMEOUT')})])}catch{await stop().catch(()=>{});throw Error('DOT_WINDOWS_GUARD_FAILED')}
 return {ownsListener,wait:(ms)=>ms>0?Promise.race([exitPromise,delay(ms).then(()=>{throw Error('DOT_WINDOWS_CHILD_TIMEOUT')})]):exitPromise,stop}
}
