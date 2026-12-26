import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import {tmpdir} from 'node:os'
import {windowsDpapiStorage} from './dpapi.mjs'
import {windowsCredentialStore} from './credential-store.mjs'
import {prepareWindowsDeviceStore} from './provisioning.mjs'
test('native adapter probes, encrypted credential and device store survive cold reopen, no legacy fallback on native failure',async t=>{
 const userData=await fs.realpath(await fs.mkdtemp(path.join(tmpdir(),'mogup-dpapi-')));t.after(()=>fs.rm(userData,{recursive:true,force:true}))
 const root=path.join(userData,'dot-windows');await fs.mkdir(root)
 let helperCalls=0,legacyCalls=0,calls=[]
 const run=async(_ps,r,op,b)=>{assert.equal(r,root);calls.push(op);return Buffer.from(b.map(x=>x^165))}
 const legacy={isAsyncEncryptionAvailable:async()=>true,decryptStringAsync:async()=>{legacyCalls++;return {result:'legacy'}}}
 const args={root,platform:'win32',legacy,resolveHelper:async()=>{helperCalls++;return 'synthetic'},run}
 let storage=windowsDpapiStorage(args)
 assert.equal(await storage.isAsyncEncryptionAvailable(),true);assert.equal(await storage.isAsyncEncryptionAvailable(),true);assert.equal(helperCalls,1)
 const tunnelId='tunnel_'+'0'.repeat(32),key='sk-fixture-'+'z'.repeat(40),credential=windowsCredentialStore({safeStorage:storage,userData,platform:'win32'})
 await credential.enroll({tunnelId,key});assert.equal(await credential.read(tunnelId),key)
 const cipher=await fs.readFile(path.join(root,'credential.enc'));assert.equal(cipher.includes(Buffer.from(key)),false)
 const policy={installationId:'00000000-0000-0000-0000-000000000000',tunnelId}
 const store=await prepareWindowsDeviceStore({root,policy,safeStorage:storage});const device=store.load().deviceId
 await store.saveActiveFrameConsent(true)
 storage=windowsDpapiStorage(args);const restored=await prepareWindowsDeviceStore({root,policy,safeStorage:storage})
 assert.equal(restored.load().deviceId,device);assert.equal(restored.load().activeFrameConsent,true)
 const native=await storage.encryptStringAsync('synthetic')
 const bad=windowsDpapiStorage({...args,run:async()=>{throw Error('native failed')}})
 await assert.rejects(bad.decryptStringAsync(native));assert.equal(legacyCalls,0)
 const old=await storage.decryptStringAsync(Buffer.from('legacy'));assert.equal(old.shouldReEncrypt,true);assert.equal(legacyCalls,1)
})
test('invalid or nonexistent canonical root cannot invoke native credential operations',async t=>{
 const parent=await fs.realpath(await fs.mkdtemp(path.join(tmpdir(),'mogup-dpapi-no-root-')));t.after(()=>fs.rm(parent,{recursive:true,force:true}))
 let calls=0
 const storage=windowsDpapiStorage({root:path.join(parent,'dot-windows'),platform:'win32',resolveHelper:async()=>{calls++;return 'fake'},run:async()=>{calls++;return Buffer.from('fake')}})
 await assert.rejects(storage.isAsyncEncryptionAvailable());assert.equal(calls,0)
 assert.throws(()=>windowsDpapiStorage({root:parent,platform:'win32'}))
})
