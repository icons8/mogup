// Protected disposable lab entry point only. No discovery of real user stores,
// SSH, real tunnel, ordinary Mogup.app path, personal account or generic signing API.
import {isDeepStrictEqual} from 'node:util'
import {createConnection} from 'node:net'
import {randomUUID,createPublicKey,verify} from 'node:crypto'
import {stat,readFile,mkdir,writeFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {verifyProfileSelection,requireActiveImport} from './native/guest-evidence.mjs'
import {measureInstalledMatrix} from './measure.mjs'
import {verifyControl,inspectPackagedCatalog} from '../../../native/desktop/dot-promotion-gate.mjs'
import {digest} from '../../../native/desktop/releases.mjs'
import {publisherConfig} from '../../../native/desktop/publisher-config.mjs'
import {domain,need} from '../../compatibility/dot-promotion-proof.mjs'
import {installedFixturePublicKeys} from '../../compatibility/dot-installed-fixtures.mjs'
const helloDomain=Buffer.from('mogup/isolated-lab-hello/v1\0')
const activeDomain=Buffer.from('mogup/fixture-active-import/v1\0')
const spool={macos:'/var/spool/mogup-protected-qa',windows:'C:\\ProgramData\\MogupProtectedQA'}
const pipe={macos:'/var/run/mogup-fixture-guest/installed-v1.sock',windows:'\\\\.\\pipe\\mogup-qa-installed-v1'}
const apiOps=new Set(['beginRun','prepare','observe','checkAndInstall','waitActive','active','identity','installedFrom','localFrame','dotQuery','dotSetColor','dotPreview','observeInstalledCatalog','finishObservation','abortObservation','dispose','measureTestedInstaller','finalizeMeasuredRun','abortRun'])
function rawCall(endpoint,request,timeout=180000){
 return new Promise((resolve,reject)=>{
  const c=createConnection(endpoint),parts=[];let n=0
  const timer=setTimeout(()=>c.destroy(Error('NATIVE_LAB_TIMEOUT')),timeout)
  c.on('connect',()=>c.write(JSON.stringify(request)+'\n'))
  c.on('data',b=>{n+=b.length;if(n>750000)c.destroy(Error('NATIVE_LAB_RESPONSE_SIZE'));else parts.push(b)})
  c.on('end',()=>{try{const r=JSON.parse(Buffer.concat(parts).toString('utf8'));need(r.id===request.id&&r.ok===true,'native lab refused request');resolve(r.value)}catch(e){reject(e)}})
  c.on('error',reject);c.on('close',()=>clearTimeout(timer))
 })
}
function signedValue(key,envelope,context){
 need(envelope&&typeof envelope.payload==='string'&&typeof envelope.signature==='string','missing trusted lab result')
 const body=Buffer.from(envelope.payload,'base64'),sig=Buffer.from(envelope.signature,'base64')
 need(body.length<150000&&sig.length===64&&verify(null,Buffer.concat([context,body]),key,sig),'invalid protected lab signature')
 return JSON.parse(body)
}
const platform=()=>process.platform==='darwin'?'macos':process.platform==='win32'?'windows':null
async function openGuest(os,chain){
 const pub=installedFixturePublicKeys[os];need(pub,'no attester enrolled: no native service or user machine will be accessed')
 const key=createPublicKey({key:Buffer.from(pub,'base64'),type:'spki',format:'der'}),challenge=randomUUID()
 // Fixed physical endpoint, not candidate-controlled. All commands and answers
 // use a single authenticated lab session (dedicated VM owns namespace/ACL).
 const invoke=(op,args={},session=null)=>rawCall(pipe[os],{id:randomUUID(),session,op,args})
 const intro=signedValue(key,await invoke('hello',{challenge,os}),helloDomain)
 need(intro.challenge===challenge&&intro.os===os&&intro.isolated===true&&/^[0-9a-f]{64}$/.test(intro.approvedBootExecutableSha256)&&typeof intro.session==='string'&&intro.session.length>=24,'not an authenticated isolated lab')
 const remote=(op,args={})=>{need(apiOps.has(op),'unsupported fixture action');return invoke(op,args,intro.session)}
 const {isolation,run,startedAt}=await remote('beginRun',{chain})
 need(typeof run==='string'&&run.length>=24&&Number.isSafeInteger(startedAt)&&Math.abs(Date.now()-startedAt)<60000,'bad native run')
 const rc=(op,a={})=>remote(op,{run,...a})
 const driver={
  assertDisposable:()=>isolation,
  measureTestedInstaller:a=>rc('measureTestedInstaller',{installer:a}),
  async prepare(mode,config){
   const {profile,slot}=await rc('prepare',{mode,...config});need(typeof profile==='string'&&profile.length>=16,'missing managed profile')
   const pc=(op,a={})=>rc(op,{profile,...a})
   const app=Object.fromEntries(['checkAndInstall','waitActive','active','identity','installedFrom','localFrame','dotQuery','dotSetColor','dotPreview','observeInstalledCatalog','dispose'].map(op=>[op,(args={})=>pc(op,args)]))
   for(const op of ['active','waitActive']) app[op]=async(args={})=>{
    const challenge=randomUUID()
    const e=signedValue(key,await pc(op,{...args,challenge}),activeDomain)
    need(e.os===os&&e.run===run&&e.profile===profile&&e.challenge===challenge,'foreign/replayed active import')
    const ref=chain.find(a=>a.version===e.version);need(ref,'unexpected imported version')
    const selected=await verifyProfileSelection({guestRoot:spool[os],slot,ref,pub:config.feed.pub})
    return requireActiveImport({selected,osBefore:e.osBefore,osAfter:e.osAfter,pinnedExecutable:intro.approvedBootExecutableSha256,expectedChallenge:challenge,receipt:e.receipt})
   }
   app.observe=async({challenge})=>{const {subscription}=await pc('observe',{challenge});need(typeof subscription==='string'&&subscription.length>=16,'observer failed to start');return {finish:()=>pc('finishObservation',{subscription}),abort:()=>pc('abortObservation',{subscription})}}
   return app
  }
 }
 return {key,driver,call:rc}
}
export async function installedRun(stage,output,expectedSha=null){
 const os=platform();need(os&&installedFixturePublicKeys[os],'installed runner not enrolled on this OS; HOLD (no user state accessed)')
 const {repository:repo}=publisherConfig(['repository'])
 const cfg=JSON.parse(await readFile(join(stage,'run.json'),'utf8'))
 need(cfg&&['baseline','candidate','control'].every(k=>Object.hasOwn(cfg,k))&&Object.keys(cfg).every(k=>['baseline','candidate','control','installer'].includes(k)),'fixture stage schema')
 need(cfg.installer==null||Object.keys(cfg.installer).length===1&&/^[0-9a-f]{64}$/.test(cfg.installer.sha256),'installer must be an artifact digest only, not a path or command')
 const load=async n=>{const p=join(stage,n+'.asar');const s=await stat(p);need(s.isFile()&&s.size>0&&s.size<=24e6,'bad staged ASAR');return readFile(p)}
 const artifacts=await Promise.all(['baseline','candidate','control'].map(async n=>({version:cfg[n].version,body:await load(n)})))
 const chain=artifacts.map(a=>({version:a.version,sha256:digest(a.body),size:a.body.length}))
 for(const [i,n] of ['baseline','candidate','control'].entries())need(chain[i].sha256===cfg[n].sha256&&chain[i].size===cfg[n].size,'immutable stage mismatch')
 if(expectedSha!==null)need(expectedSha===chain[1].sha256,'immutable staged SHA did not match job')
 await inspectPackagedCatalog(artifacts[1].body)
 await verifyControl(chain[1],artifacts[1].body,chain[2],artifacts[2].body)
 const guest=await openGuest(os,chain);let finished=false
 try{
  const measured=await measureInstalledMatrix({repo,os,artifacts,driver:guest.driver,installer:cfg.installer??null})
  // Dedicated service must verify the public baseline, compare EVERY value to
  // its own immutable native observation ledger and reject missing coverage.
  // This is intentionally NOT a sign-arbitrary-payload interface.
  const env=await guest.call('finalizeMeasuredRun',{record:measured.record,traceSha256:digest(measured.traceBytes)})
  const signed=signedValue(guest.key,env,domain);need(isDeepStrictEqual(signed,measured.record),'attester and independent trace disagree')
  await mkdir(output,{recursive:false,mode:0o700})
  await writeFile(join(output,os+'.trace.jsonl'),measured.traceBytes,{flag:'wx',mode:0o600})
  await writeFile(join(output,os+'.json'),JSON.stringify(env),{flag:'wx',mode:0o600});finished=true
  return {platform:os,kind:'verified-installed-result',candidate:chain[1]}
 }finally{if(!finished)await guest.call('abortRun').catch(()=>{})}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [stage,out,...rest]=process.argv.slice(2)
 try{need(stage&&out&&!rest.length,'usage: fixed-staged-input new-empty-output');console.log(JSON.stringify(await installedRun(resolve(stage),resolve(out))))}
 catch(e){console.error('INSTALLED_UPGRADE_HOLD:',e.message);process.exitCode=1}
}
