import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,realpathSync,writeFileSync,existsSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {openBrokerRecordStore,migrateLegacyRecord} from './broker-store.mjs'
// The store is made for macOS: owner, access rights and links that are not followed. Windows has none of these.
const mac={skip:process.platform==='win32' && 'a store of macOS'}
const sha=x=>createHash('sha256').update(x).digest('hex')
const sub=(over={})=>({id:'fixture_task',url:'https://example.invalid/cb',signingKey:Buffer.alloc(32,1).toString('base64'),pairingHash:sha('fixture_pair'),expires:Date.now()+3600000,verifiedAt:Date.now(),previousSigningKey:null,previousUntil:null,...over})
async function setup(t){
 const dir=realpathSync.native(mkdtempSync(join(tmpdir(),'broker-recovery-')));t.after(()=>rmSync(dir,{recursive:true,force:true}))
 const device=sha('device_fixture'),binding='private-tunnel:'+sha('synthetic')
 const state={version:1,deviceId:'device_fixture',ownerBinding:binding,activeFrameConsent:true,subscription:sub()}
 writeFileSync(join(dir,'connection.enc'),'MOGUP-DOT-ASYNC-1\nFIXTURE',{mode:0o600})
 // fault: 'lost' = the write never landed, 'late' = it landed but the reply timed out, 'offline' = nothing answers
 const f={fault:null,row:null,commits:0,dir}
 f.put=s=>{const b=Buffer.from(JSON.stringify(s));f.row={record:b.toString('base64'),revision:sha(b)}}
 f.get=()=>JSON.parse(Buffer.from(f.row.record,'base64'))
 f.has=n=>existsSync(join(dir,n))
 f.opt={dir,binding,device,safeStorage:{decryptStringAsync:async()=>({result:JSON.stringify(state)})},async request({op,record,revision}){
  if(f.fault==='offline')throw Error('DOT_BROKER_TIMEOUT')
  if(op==='status')return {present:!!f.row}
  if(op==='read')return {present:!!f.row,...f.row}
  if(op==='commit'){assert.equal(revision,f.row.revision);f.commits++;if(f.fault==='lost')throw Error('DOT_BROKER_TIMEOUT')}
  f.row={record,revision:sha(Buffer.from(record,'base64'))}
  if(f.fault==='late')throw Error('DOT_BROKER_TIMEOUT')
  return {revision:f.row.revision}
 }}
 await migrateLegacyRecord(f.opt)
 return f
}
for(const fault of ['lost','late'])test(`unfinished revocation (${fault} write) is completed at the next start, then a new pairing is stored`,mac,async t=>{
 const f=await setup(t),a=await openBrokerRecordStore(f.opt)
 f.fault=fault;await assert.rejects(a.saveSubscription(null));assert.ok(f.has('broker-revoked-v1'))
 f.fault=null
 const b=await openBrokerRecordStore(f.opt)
 assert.equal(b.load().subscription,null);assert.equal(b.load().activeFrameConsent,false)
 assert.equal(f.get().subscription,null);assert.equal(f.get().deviceId,'device_fixture');assert.ok(!f.has('broker-revoked-v1'))
 await b.saveSubscription(sub({id:'second_task'}))
 const c=await openBrokerRecordStore(f.opt)
 assert.equal(c.load().subscription.id,'second_task');assert.equal(c.load().activeFrameConsent,false)
})
test('unfinished consent withdrawal is read as a full revocation, never as the old permission',mac,async t=>{
 const f=await setup(t),a=await openBrokerRecordStore(f.opt)
 f.fault='lost';await assert.rejects(a.saveActiveFrameConsent(false));f.fault=null
 const b=await openBrokerRecordStore(f.opt)
 assert.equal(b.load().subscription,null);assert.equal(b.load().activeFrameConsent,false)
})
test('while the storage still does not answer the mark stays and the store does not open',mac,async t=>{
 const f=await setup(t),a=await openBrokerRecordStore(f.opt)
 f.fault='lost';await assert.rejects(a.saveSubscription(null))
 for(const fault of ['offline','lost']){f.fault=fault;await assert.rejects(openBrokerRecordStore(f.opt));assert.ok(f.has('broker-revoked-v1'))}
})
test('the running helper recovers without a restart: revocation first, new pairing second',mac,async t=>{
 const f=await setup(t),a=await openBrokerRecordStore(f.opt)
 f.fault='lost';await assert.rejects(a.saveSubscription(null))
 assert.equal(a.load().subscription,null);assert.equal(a.load().activeFrameConsent,false)
 f.fault=null;await a.saveSubscription(sub({id:'second_task'}))
 assert.equal(f.get().subscription.id,'second_task');assert.equal(f.get().activeFrameConsent,false);assert.ok(!f.has('broker-revoked-v1'))
})
test('a finished disconnect or an expired lease opens unpaired after a restart instead of refusing to start',mac,async t=>{
 const f=await setup(t),a=await openBrokerRecordStore(f.opt)
 await a.saveSubscription(null)
 assert.equal((await openBrokerRecordStore(f.opt)).load().subscription,null)
 f.put({...f.get(),activeFrameConsent:true,subscription:sub({expires:Date.now()-1})})
 const b=await openBrokerRecordStore(f.opt)
 assert.equal(b.load().subscription,null);assert.equal(b.load().activeFrameConsent,false);assert.equal(f.get().subscription,null)
})
test('recovery never accepts another device, another tunnel or an inconsistent set of marks',mac,async t=>{
 for(const change of [{deviceId:'device_other'},{ownerBinding:'private-tunnel:'+sha('other')}]){
  const f=await setup(t),a=await openBrokerRecordStore(f.opt)
  f.fault='lost';await assert.rejects(a.saveSubscription(null));f.fault=null
  f.put({...f.get(),...change});const before=f.row
  await assert.rejects(openBrokerRecordStore(f.opt));assert.equal(f.row,before);assert.ok(f.has('broker-revoked-v1'))
 }
 const f=await setup(t);writeFileSync(join(f.dir,'connection.revoked'),'revoked\n',{mode:0o600})
 await assert.rejects(openBrokerRecordStore(f.opt),/STATE_DENIED/)
})
