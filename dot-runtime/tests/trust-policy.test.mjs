import test from 'node:test'
import assert from 'node:assert/strict'
import {generateKeyPairSync,sign} from 'node:crypto'
import {verifyAllowance} from '../../server/dot-trust.mjs'
// Every path of the policy begins with /, Windows has a policy of its own.
const posix={skip:process.platform==='win32' && 'a policy with paths of macOS'}
const {publicKey,privateKey}=generateKeyPairSync('ed25519')
const pub=publicKey.export({format:'der',type:'spki'}).toString('base64')
const h='a'.repeat(64),pin=x=>'cdhash H"'+x.repeat(40)+'"'
const good={version:1,expires:Date.now()+60000,runtime:{bundle:'/private/tmp/Runtime.app',asarSHA:h,requirement:pin('a'),verifierSHA:h},editor:{bundle:'/private/tmp/Editor.app',asarSHA:h,requirement:pin('b'),verifierSHA:h},relay:{path:'/private/tmp/relay',sha:h,requirement:pin('c')},socketDir:'/private/tmp/dot-socket',expectedDeviceDigest:h}
const wrap=p=>{const bytes=Buffer.from(JSON.stringify(p));return JSON.stringify({payload:bytes.toString('base64'),signature:sign(null,bytes,privateKey).toString('base64')})}
test('detached allowance only accepts exact signed immutable roots, no fixture input trust',posix,()=>{
 assert.deepEqual(verifyAllowance(wrap(good),pub),good)
 let o=JSON.parse(wrap(good));o.payload=Buffer.from(JSON.stringify({...good,socketDir:'/private/tmp/changed'})).toString('base64')
 assert.throws(()=>verifyAllowance(JSON.stringify(o),pub),/NOT_VERIFIED/)
 const other=generateKeyPairSync('ed25519').publicKey.export({format:'der',type:'spki'}).toString('base64')
 assert.throws(()=>verifyAllowance(wrap(good),other),/NOT_VERIFIED/)
})
test('signed unknown fields, expired, traversal or same identity fail closed',posix,()=>{
 for(const x of [{...good,credential:'synthetic'}, {...good,expires:0},{...good,socketDir:'/private/tmp/../tmp/dot-socket'},{...good,editor:good.runtime}])assert.throws(()=>verifyAllowance(wrap(x),pub),/NOT_VERIFIED/)
})
