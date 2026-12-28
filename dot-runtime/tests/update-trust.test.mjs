import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {pathToFileURL} from 'node:url'
import {generateKeyPairSync,sign,createHash} from 'node:crypto'
import {verifyAllowance,verifyRolePayload,verifyActiveEditor} from '../../server/dot-trust.mjs'
// Every path of the policy begins with /, Windows has a policy of its own.
const posix={skip:process.platform==='win32' && 'a policy with paths of macOS'}
const hash=x=>createHash('sha256').update(x).digest('hex')
const pin=x=>'cdhash H"'+x.repeat(40)+'"'
function setup(){
 const dir=fs.realpathSync(fs.mkdtempSync('/tmp/dot-update-fixture-'))
 const {publicKey,privateKey}=generateKeyPairSync('ed25519'),pub=publicKey.export({format:'der',type:'spki'}).toString('base64')
 const runtime=path.join(dir,'Runtime.app'),editor=path.join(dir,'Editor.app')
 const rr=path.join(runtime,'Contents/Resources'),er=path.join(editor,'Contents/Resources'),updates=path.join(dir,'editor-v1'),socket=path.join(dir,'socket')
 for(const d of [rr,er,updates,socket])fs.mkdirSync(d,{recursive:true,mode:0o700})
 const asar=Buffer.from('synthetic signed update'),version='0.2.45'
 const payload=path.join(updates,version+'.asar'),metadata=path.join(updates,version+'.json')
 fs.writeFileSync(payload,asar,{mode:0o600})
 const meta={version,size:asar.length,sha256:hash(asar)}
 meta.signature=sign(null,Buffer.from(['mogup-v1',meta.version,meta.size,meta.sha256].join(':')),privateKey).toString('base64')
 fs.writeFileSync(metadata,JSON.stringify(meta),{mode:0o600})
 fs.writeFileSync(path.join(rr,'app.asar'),'runtime bootstrap');fs.writeFileSync(path.join(er,'app.asar'),'legacy editor bootstrap')
 fs.writeFileSync(path.join(rr,'dot-verify-peer'),'verified local runtime helper')
 const relay=path.join(dir,'relay');fs.writeFileSync(relay,'native relay fixture')
 const vf=hash('verified local runtime helper')
 const policy={version:2,expires:Date.now()+60000,runtime:{bundle:runtime,asarSHA:hash('runtime bootstrap'),requirement:pin('a'),verifierSHA:vf},editor:{bundle:editor,asarSHA:hash('legacy editor bootstrap'),requirement:pin('b'),verifierSHA:vf,activeAsarSHA:meta.sha256,activeVersion:version},relay:{path:relay,sha:hash('native relay fixture'),requirement:pin('c')},socketDir:socket,expectedDeviceDigest:hash('synthetic device')}
 const envelope=p=>{const bytes=Buffer.from(JSON.stringify(p));return JSON.stringify({payload:bytes.toString('base64'),signature:sign(null,bytes,privateKey).toString('base64')})}
 const update={moduleURL:pathToFileURL(path.join(payload,'main.mjs')).href,updateDir:updates,publisherRoot:pub}
 return {dir,policy,pub,envelope,update,payload,metadata,meta,rr,er,cleanup:()=>fs.rmSync(dir,{recursive:true,force:true})}
}
test('publisher-signed update policy verifies old bootstrap and actual active signed ASAR; verifier delivered by exact runtime bundle',posix,()=>{
 const f=setup();try{
  const p=verifyAllowance(f.envelope(f.policy),f.pub)
  const result=verifyRolePayload(p,'editor',f.er,f.update)
  assert.equal(result.verifierBundle,f.policy.runtime.bundle)
  assert.equal(result.verifier,path.join(f.rr,'dot-verify-peer'))
  assert.equal(verifyRolePayload(p,'runtime',f.rr).verifierBundle,f.policy.runtime.bundle)
  assert.throws(()=>verifyRolePayload(p,'editor',f.er),/NOT_VERIFIED/)
  assert.throws(()=>verifyRolePayload(p,'editor',f.er,{...f.update,moduleURL:f.update.moduleURL.replace('0.2.45','0.2.46')}),/NOT_VERIFIED/)
 }finally{f.cleanup()}
})
test('updated ASAR wrong hash/signature, metadata tamper, bootstrap/runtime verifier tamper fail closed',posix,()=>{
 const f=setup();try{
  const p=verifyAllowance(f.envelope(f.policy),f.pub)
  fs.writeFileSync(f.metadata,JSON.stringify({...f.meta,signature:Buffer.alloc(64).toString('base64')}))
  assert.throws(()=>verifyRolePayload(p,'editor',f.er,f.update),/NOT_VERIFIED/)
  fs.writeFileSync(f.metadata,JSON.stringify(f.meta))
  fs.writeFileSync(f.payload,'tampered signed update')
  assert.throws(()=>verifyRolePayload(p,'editor',f.er,f.update),/NOT_VERIFIED/)
  fs.writeFileSync(f.payload,'synthetic signed update')
  fs.writeFileSync(path.join(f.er,'app.asar'),'tampered bootstrap')
  assert.throws(()=>verifyRolePayload(p,'editor',f.er,f.update),/NOT_VERIFIED/)
  fs.writeFileSync(path.join(f.er,'app.asar'),'legacy editor bootstrap')
  fs.writeFileSync(path.join(f.rr,'dot-verify-peer'),'untrusted replacement')
  assert.throws(()=>verifyRolePayload(p,'editor',f.er,f.update),/NOT_VERIFIED/)
 }finally{f.cleanup()}
})
