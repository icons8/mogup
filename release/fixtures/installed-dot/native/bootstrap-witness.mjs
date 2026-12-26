// This file belongs ONLY to the sealed disposable bootstrap, not the editor.
// It does not sign, assert OS identity, read secrets or authorize operations.
import {createConnection} from 'node:net'
import {randomUUID} from 'node:crypto'
import {userInfo} from 'node:os'
import {fileURLToPath} from 'node:url'
import {resolve,sep} from 'node:path'
const endpoints={darwin:'/var/run/mogup-fixture-guest/loader-v1.sock',win32:'\\\\.\\pipe\\mogup-qa-loader-v1'}
const uid=/^[0-9a-f-]{36}$/
function roundTrip(conn,req){
 return new Promise(resolve=>{
  let text='',done=false
  const clean=()=>{clearTimeout(t);conn.off('data',got);conn.off('error',failed);conn.off('close',failed)}
  const finish=x=>{if(done)return;done=true;clean();resolve(x)}
  const failed=()=>finish(null)
  const got=b=>{text+=b.toString('utf8');if(text.length>4096){finish(null);return}if(!text.endsWith('\n'))return;try{const r=JSON.parse(text);finish(r.id===req.id&&r.ok===true?r:null)}catch{finish(null)}}
  const t=setTimeout(failed,1500);t.unref();conn.on('data',got);conn.once('error',failed);conn.once('close',failed)
  try{conn.write(JSON.stringify(req)+'\n')}catch{failed()}
 })
}
// Never throw into ordinary fallback/acceptance logic. Missing evidence holds
// the TEST; it must not silently alter the actual updater semantics being tested.
export async function observeImportBegin(entry,version){
 let c
 try{
  if(!endpoints[process.platform]||process.type!=='browser'||userInfo().username.toLowerCase()!=='mogup_fixture'||!/^\d+\.\d+\.\d+$/.test(version))return null
  const path=fileURLToPath(entry),spool=process.platform==='darwin'?'/private/var/spool/mogup-protected-qa':'C:\\ProgramData\\MogupProtectedQA'
  const roots=[spool,...(process.platform==='darwin'?['/var/spool/mogup-protected-qa']:[])]
  if(!roots.some(r=>path.startsWith(resolve(r,'profiles')+sep))||!path.endsWith(sep+'editor-v1'+sep+version+'.asar'+sep+'main.mjs'))return null
  c=createConnection(endpoints[process.platform]);c.unref();c.on('error',()=>{})
  const launchNonce=randomUUID(),r=await roundTrip(c,{id:randomUUID(),op:'before-import',pid:process.pid,launchNonce,entry:path,version})
  if(!r||!uid.test(r.challenge)){c.destroy();return null}
  return {c,launchNonce,challenge:r.challenge}
 }catch{c?.destroy();return null}
}
export async function observeImportAccepted(w){
 if(!w)return
 try{await roundTrip(w.c,{id:randomUUID(),op:'after-start-and-accept',pid:process.pid,launchNonce:w.launchNonce,challenge:w.challenge})}catch{}
 finally{w.c.destroy()}
}
