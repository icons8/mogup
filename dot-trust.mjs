// Detached signed local allowance. All production policy paths are local;
// never accept a trust root, parent pin, device ID or credential from renderer.
import {createPublicKey,verify,createHash} from 'node:crypto'
import {createRequire} from 'node:module'
import {join,dirname,resolve,basename} from 'node:path'
import {fileURLToPath} from 'node:url'
const fs=createRequire(import.meta.url)(process.versions.electron?'original-fs':'node:fs')
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x)
const pin=x=>typeof x==='string'&&/^cdhash H"[a-f0-9]{40}"$/.test(x)
const absolute=x=>typeof x==='string'&&x.startsWith('/')&&x.length<1024&&resolve(x)===x
const exact=(x,keys)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k))
const deny=()=>{throw Error('DOT_TRUST_NOT_VERIFIED')}
const validVersion=v=>typeof v==='string'&&/^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/.test(v)
export function verifyAllowance(raw,publicRoot){
 if(typeof raw!=='string'||Buffer.byteLength(raw)>16000||typeof publicRoot!=='string')deny()
 let outer,p
 try{
  outer=JSON.parse(raw)
  if(!exact(outer,['payload','signature'])||typeof outer.payload!=='string'||typeof outer.signature!=='string')deny()
  const bytes=Buffer.from(outer.payload,'base64'),signature=Buffer.from(outer.signature,'base64')
  if(bytes.length>10000||signature.length!==64||bytes.toString('base64')!==outer.payload||signature.toString('base64')!==outer.signature)deny()
  const key=createPublicKey({key:Buffer.from(publicRoot,'base64'),format:'der',type:'spki'})
  if(key.asymmetricKeyType!=='ed25519'||!verify(null,bytes,key,signature))deny()
  p=JSON.parse(bytes)
  // Canonical generator must use this exact JSON representation; no duplicate keys.
  if(JSON.stringify(p)!==bytes.toString('utf8'))deny()
 }catch{deny()}
 if(!exact(p,['version','expires','runtime','editor','relay','socketDir','expectedDeviceDigest'])||![1,2].includes(p.version)||!hex(p.expectedDeviceDigest)||!Number.isSafeInteger(p.expires)||p.expires<=Date.now()||!absolute(p.socketDir)||Buffer.byteLength(join(p.socketDir,'bridge.sock'))>=100)deny()
 for(const role of ['runtime','editor']){
  const b=p[role]
  const keys=['bundle','asarSHA','requirement','verifierSHA',...(p.version===2&&role==='editor'?['activeAsarSHA','activeVersion']:[])]
  if(!exact(b,keys)||!absolute(b.bundle)||!b.bundle.endsWith('.app')||!hex(b.asarSHA)||!pin(b.requirement)||!hex(b.verifierSHA))deny()
 }
 if(p.runtime.bundle===p.editor.bundle||p.runtime.requirement===p.editor.requirement)deny()
 if(p.version===2&&(!hex(p.editor.activeAsarSHA)||!validVersion(p.editor.activeVersion)||p.editor.verifierSHA!==p.runtime.verifierSHA))deny()
 if(!exact(p.relay,['path','sha','requirement'])||!absolute(p.relay.path)||!hex(p.relay.sha)||!pin(p.relay.requirement))deny()
 return Object.freeze(p)
}
export function readLocalAllowance(file,publicRoot){
 const stat=fs.lstatSync(file)
 if(!stat.isFile()||stat.isSymbolicLink()||stat.uid!==process.getuid()||(stat.mode&0o077)!==0||stat.size>16000)deny()
 const fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW)
 try{const now=fs.fstatSync(fd);if(now.dev!==stat.dev||now.ino!==stat.ino||now.size>16000)deny();return verifyAllowance(fs.readFileSync(fd,'utf8'),publicRoot)}finally{fs.closeSync(fd)}
}
export function rawSHA(file){return createHash('sha256').update(fs.readFileSync(file)).digest('hex')}
// For existing signed bootstrap, derive the actual active editor from its own
// imported module URL (never renderer/user argv), and independently check signed
// version metadata against the publisher public key supplied by that bootstrap.
export function verifyActiveEditor({moduleURL,updateDir,publisherRoot,expected}){
 if(typeof moduleURL!=='string'||!absolute(updateDir)||typeof publisherRoot!=='string'||!expected)deny()
 let file;try{file=fileURLToPath(moduleURL)}catch{deny()}
 const m=/^(.*\/((?:0|[1-9]\d{0,5})\.(?:0|[1-9]\d{0,5})\.(?:0|[1-9]\d{0,5}))\.asar)\/main\.mjs$/.exec(file)
 if(!m||dirname(m[1])!==updateDir||m[2]!==expected.activeVersion||fs.realpathSync(updateDir)!==updateDir)deny()
 const raw=m[1],metaFile=join(updateDir,m[2]+'.json')
 const rawStat=fs.lstatSync(raw),metaStat=fs.lstatSync(metaFile)
 if(!rawStat.isFile()||rawStat.isSymbolicLink()||!metaStat.isFile()||metaStat.isSymbolicLink()||rawStat.size>24_000_000||metaStat.size>4096)deny()
 const meta=JSON.parse(fs.readFileSync(metaFile,'utf8'))
 if(!exact(meta,['version','size','sha256','signature'])||meta.version!==expected.activeVersion||meta.size!==rawStat.size||meta.sha256!==expected.activeAsarSHA||rawSHA(raw)!==meta.sha256)deny()
 try{
   const key=createPublicKey({key:Buffer.from(publisherRoot,'base64'),format:'der',type:'spki'})
   if(key.asymmetricKeyType!=='ed25519'||!verify(null,Buffer.from(['mogup-v1',meta.version,meta.size,meta.sha256].join(':')),key,Buffer.from(meta.signature,'base64')))deny()
 }catch{deny()}
 return true
}
export function verifyRolePayload(policy,role,resourcesPath,update=null){
 if(!['runtime','editor'].includes(role)||typeof resourcesPath!=='string')deny()
 const p=policy[role],bundle=fs.realpathSync.native(dirname(dirname(resourcesPath)))
 if(bundle!==p.bundle||fs.realpathSync.native(p.bundle)!==p.bundle||rawSHA(join(resourcesPath,'app.asar'))!==p.asarSHA)deny()
 let verifier=join(resourcesPath,'dot-verify-peer'),verifierBundle=bundle
 if(policy.version===2&&role==='editor'){
  if(!update||!verifyActiveEditor({...update,expected:p}))deny()
  // Older bootstrap need not contain a newly introduced helper. Use verifier
  // resource from separately installed, exact publisher-authorized runtime bundle.
  const rb=policy.runtime.bundle
  if(fs.realpathSync.native(rb)!==rb||rawSHA(join(rb,'Contents','Resources','app.asar'))!==policy.runtime.asarSHA)deny()
  verifier=join(rb,'Contents','Resources','dot-verify-peer');verifierBundle=rb
 }
 if(rawSHA(verifier)!==p.verifierSHA)deny()
 if(rawSHA(policy.relay.path)!==policy.relay.sha)deny()
 const dir=fs.lstatSync(policy.socketDir);if(!dir.isDirectory()||dir.uid!==process.getuid()||(dir.mode&0o777)!==0o700||fs.realpathSync(policy.socketDir)!==policy.socketDir)deny()
 return {verifier,verifierBundle,relay:policy.relay.path,relayRequirement:policy.relay.requirement,socket:join(policy.socketDir,'bridge.sock'),ownRequirement:p.requirement,bundle}
}
