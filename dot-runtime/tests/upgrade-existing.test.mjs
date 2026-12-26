import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {createHash} from 'node:crypto'
import {createEncryptedStore,privateOwnerBinding} from '../dot-v3-store.mjs'
const binding=privateOwnerBinding('tunnel_'+'a'.repeat(32))
const digest=x=>createHash('sha256').update(x).digest('hex')
const now=()=>100000
const storage={isAsyncEncryptionAvailable:async()=>true,encryptStringAsync:async s=>Buffer.from(s),decryptStringAsync:async b=>({result:b.toString()})}
const validSub={id:'fixture_sub',url:'https://fixture.openai.com/callback',signingKey:Buffer.alloc(32,7).toString('base64'),pairingHash:'a'.repeat(64),expires:200000,verifiedAt:100000,previousSigningKey:null,previousUntil:null}
async function seeded(dir,{sub=validSub,consent=true}={}){
 const s=await createEncryptedStore({safeStorage:storage,dir,ownerBinding:binding,now,random:()=> 'synthetic_id'})
 await s.saveSubscription(sub);if(consent)await s.saveActiveFrameConsent(true)
 return s.load()
}
const upgrade=(dir,expected,clock=now)=>createEncryptedStore({safeStorage:storage,dir,ownerBinding:binding,now:clock,requireExistingPair:true,expectedDeviceDigest:expected})
test('missing container refuses before creation or OS encryption; same existing device+lease restored without new identity, consent not widened',async()=>{
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),'mogup-upgrade-')),dir=path.join(temp,'state')
 try{
  await assert.rejects(()=>upgrade(dir,digest('device_synthetic_id')),/EXISTING_PAIR_REQUIRED/)
  assert.equal(fs.existsSync(dir),false)
  const state=await seeded(dir,{consent:false})
  const expected=digest(state.deviceId)
  const upgraded=await upgrade(dir,expected)
  assert.deepEqual(upgraded.load(),state);assert.equal(upgraded.load().activeFrameConsent,false)
  await assert.rejects(()=>upgrade(dir,digest('wrong_fixture')),/DEVICE_MISMATCH/)
  assert.deepEqual((await upgrade(dir,expected)).load(),state)
 }finally{fs.rmSync(temp,{recursive:true,force:true})}
})
test('expired, revoked tombstone, corrupt or missing subscription cannot recreate or become ready',async()=>{
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),'mogup-upgrade-')),dir=path.join(temp,'state')
 try{
  const state=await seeded(dir),expected=digest(state.deviceId),file=path.join(dir,'connection.enc'),before=fs.readFileSync(file)
  await assert.rejects(()=>upgrade(dir,expected,()=>300000),/EXISTING_PAIR_REQUIRED/)
  assert.deepEqual(fs.readFileSync(file),before)
  fs.writeFileSync(path.join(dir,'connection.revoked'),'revoked\n',{mode:0o600})
  await assert.rejects(()=>upgrade(dir,expected),/PAIR_REVOKED/)
  assert.equal(fs.existsSync(path.join(dir,'connection.revoked')),true)
  fs.unlinkSync(path.join(dir,'connection.revoked'))
  fs.writeFileSync(file,'corrupt')
  await assert.rejects(()=>upgrade(dir,expected),/STORE_CORRUPT/)
  assert.equal(fs.readFileSync(file,'utf8'),'corrupt')
 }finally{fs.rmSync(temp,{recursive:true,force:true})}
})
