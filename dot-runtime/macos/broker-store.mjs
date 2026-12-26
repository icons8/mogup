import fs from 'node:fs'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {validatePairedRecord,validateStoredRecord} from './record-validation.mjs'
const sha=x=>createHash('sha256').update(x).digest('hex')
const denied=()=>{throw Error('DOT_BROKER_STATE_DENIED')}
function own(st,dir=false){if(st.uid!==process.getuid()||(st.mode&0o077)||(dir?!st.isDirectory():!st.isFile()||st.nlink!==1))denied()}
function tools(dir){
 own(fs.lstatSync(dir),true);if(fs.realpathSync.native(dir)!==dir)denied()
 const f=n=>join(dir,n)
 const exists=n=>{try{own(fs.lstatSync(f(n)));return true}catch(e){if(e.code==='ENOENT')return false;throw e}}
 const read=(n,max=32768)=>{const fd=fs.openSync(f(n),fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW);try{const s=fs.fstatSync(fd);own(s);if(s.size<1||s.size>max)denied();return fs.readFileSync(fd)}finally{fs.closeSync(fd)}}
 const sync=()=>{const fd=fs.openSync(dir,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW);try{fs.fsyncSync(fd)}finally{fs.closeSync(fd)}}
 const mark=(n,data)=>{const fd=fs.openSync(f(n),fs.constants.O_CREAT|fs.constants.O_EXCL|fs.constants.O_WRONLY|fs.constants.O_NOFOLLOW,0o600);try{fs.writeFileSync(fd,data);fs.fsyncSync(fd)}finally{fs.closeSync(fd)};sync()}
 const ensure=(n,data)=>{if(!exists(n))mark(n,data)}
 const clear=n=>{if(exists(n)){fs.unlinkSync(f(n));sync()}}
 return {exists,read,mark,ensure,clear}
}
const receipt='broker-migration-v1.json',pending='broker-revoked-v1',retired='broker-legacy-retired-v1',legacyRevoked='connection.revoked',legacy='connection.enc'
const encoded=s=>Buffer.from(JSON.stringify(s)).toString('base64')
function unpack(r){if(r?.present!==true||typeof r.record!=='string'||r.record.length>21848||!/^[0-9a-f]{64}$/.test(r.revision))denied();const b=Buffer.from(r.record,'base64');if(b.length>16384||b.toString('base64')!==r.record||sha(b)!==r.revision)denied();return {state:JSON.parse(b),revision:r.revision}}
// Caller must be the explicitly launched signed migration runtime, with production
// publisher/device policy already verified, outside the tunnel supervisor deadline.
export async function migrateLegacyRecord({dir,binding,device,request,safeStorage,now=Date.now}){
 const t=tools(dir);if(t.exists(legacyRevoked)||t.exists(retired)||t.exists(pending))denied()
 const original=t.read(legacy),stamp=sha(original)
 if(t.exists(receipt)){const z=JSON.parse(t.read(receipt,1024)),v=unpack(await request({op:'read'}));if(z.v!==1||z.legacySHA!==stamp||z.device!==device||!validatePairedRecord(v.state,binding,device,now()))denied();return 'ALREADY_MIGRATED'}
 const seen=await request({op:'status'}) // Authenticate the launching ancestor before legacy OS prompt.
 const prefix=Buffer.from('MOGUP-DOT-ASYNC-1\n')
 const ciphertext=original.subarray(0,prefix.length).equals(prefix)?original.subarray(prefix.length):original
 // Electron's authorised API opens only this existing encrypted device record; no raw key or password is requested/exported.
 const x=await safeStorage.decryptStringAsync(ciphertext);if(x?.isTemporarilyUnavailable||typeof x?.result!=='string')throw Error('DOT_LEGACY_AUTHORIZATION_REQUIRED')
 const s=validatePairedRecord(JSON.parse(x.result),binding,device,now()),r=encoded(s)
 if(seen?.present===false)await request({op:'import',record:r})
 const stored=unpack(await request({op:'read'}))
 if(stored.revision!==sha(Buffer.from(r,'base64'))||sha(t.read(legacy))!==stamp||t.exists(legacyRevoked)||t.exists(pending))denied()
 t.mark(receipt,JSON.stringify({v:1,legacySHA:stamp,device,revision:stored.revision}));return 'MIGRATED'
}
export async function openBrokerRecordStore({dir,binding,device,request,now=Date.now}){
 const t=tools(dir);if(!t.exists(receipt))throw Error('DOT_BROKER_MIGRATION_REQUIRED')
 const z=JSON.parse(t.read(receipt,1024));if(z.v!==1||z.device!==device||z.legacySHA!==sha(t.read(legacy))||t.exists(legacyRevoked)!==t.exists(retired)||t.exists(pending)&&!t.exists(retired))denied()
 let state,revision,queue=Promise.resolve(),revokes=0,fault=false
 const revoked=s=>({...s,subscription:null,activeFrameConsent:false})
 // The same device and tunnel must still match. Only the lost or expired lease is forgiven, and only by removing it.
 async function read(){const got=unpack(await request({op:'read'}));validateStoredRecord(got.state,binding,device);state=got.state;revision=got.revision}
 async function commit(next){
  const r=encoded(validateStoredRecord(next,binding,device)),ack=await request({op:'commit',revision,record:r})
  if(ack.revision!==sha(Buffer.from(r,'base64')))denied()
  revision=ack.revision;state=next
 }
 function retire(){if(!t.exists(retired)){t.ensure(legacyRevoked,'revoked\n');t.mark(retired,'broker v1\n')}}
 // An interrupted write leaves the mark behind and may or may not have reached the storage.
 // Read what is stored and finish the revocation; the interrupted permission is never restored.
 async function settle(){
  await read()
  if(t.exists(pending)){
   if(state.subscription!==null||state.activeFrameConsent!==false)await commit(revoked(state))
   if(!revokes)t.clear(pending)
  }
  fault=false
 }
 function change(fn,revoke){
  retire()
  if(revoke){t.ensure(pending,'revoked\n');revokes++}
  const p=queue.then(async()=>{
   try{if(fault)await settle();await commit(fn(structuredClone(state)))}
   catch(e){fault=true;throw e}
   finally{if(revoke)revokes--}
   if(revoke&&!revokes)t.clear(pending)
  });queue=p.catch(()=>{});return p
 }
 await settle()
 if(state.subscription===null||state.subscription.expires<=now()){
  if(state.subscription!==null||state.activeFrameConsent!==false)await change(revoked,true)
 }else{
  // Persist a normalized expired prior signing key before any use.
  const valid=validatePairedRecord(state,binding,device,now())
  if(JSON.stringify(valid)!==JSON.stringify(state))await change(()=>valid,false)
 }
 return {load:()=>structuredClone(t.exists(pending)?revoked(state):state),saveSubscription:sub=>change(s=>({...s,subscription:structuredClone(sub),...(!sub?{activeFrameConsent:false}:{})}),sub===null),saveActiveFrameConsent:v=>{if(typeof v!=='boolean')denied();return change(s=>({...s,activeFrameConsent:v}),!v)}}
}
