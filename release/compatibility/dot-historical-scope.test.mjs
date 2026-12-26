// Historical reproduction, not an installed-OS attestation or a promotion criterion.
// Run with published .64's git object fetched (no network access from this test).
import test from 'node:test'
import assert from 'node:assert/strict'
import {EventEmitter} from 'node:events'
import {execFileSync} from 'node:child_process'
import {mkdtemp,writeFile,rm,access} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {pathToFileURL,fileURLToPath} from 'node:url'
const shipped='ac17e2e30a41e9440437421c0ee2cb69c2967656'
const root=fileURLToPath(new URL('../../',import.meta.url))
const archived=(()=>{try{execFileSync('git',['cat-file','-e',shipped+'^{commit}'],{cwd:root,stdio:'ignore'});return true}catch{return false}})()
test('archived .64 reproduces false no-access on pre-pixel pairing; this historical failure is NOT required to turn into a pass',{skip:!archived&&'the .64 commit is not in this clone'},async t=>{
 const dir=await mkdtemp(join(tmpdir(),'mogup-historical-consent-'))
 t.after(()=>rm(dir,{recursive:true,force:true}))
 for(const file of ['dot-native-editor.mjs','dot-ipc.mjs','dot-delegation-store.mjs','mcp-contract.js']){
  await writeFile(join(dir,file),execFileSync('git',['show',shipped+':'+file],{cwd:root}))
 }
 const {attachDotEditor}=await import(pathToFileURL(join(dir,'dot-native-editor.mjs')))
 const {localConnectionDisclosure,localDelegationStore}=await import(pathToFileURL(join(dir,'dot-delegation-store.mjs')))
 const web=Object.assign(new EventEmitter(),{isDestroyed:()=>false,getURL:()=>'http://127.0.0.1:1234/',mainFrame:{}})
 const win=Object.assign(new EventEmitter(),{webContents:web,isVisible:()=>true,isMinimized:()=>false})
 let act,jobs=0
 const ipcMain=Object.assign(new EventEmitter(),{handle:(_,f)=>act=f,removeHandler:()=>act=null})
 const runtime={control:async op=>{if(op==='submit')jobs++;return {ok:true,value:{deviceId:'fixture',paired:true,activeFrameConsent:true,restored:true,delegationPreferenceVersion:1}}},close:async()=>{}}
 const app=attachDotEditor({win,ipcMain,origin:'http://127.0.0.1:1234',localRuntimeFactory:async()=>runtime,delegationStore:localDelegationStore(dir),connectionDisclosure:localConnectionDisclosure(dir)})
 const call=(op,arg)=>act({sender:web,senderFrame:web.mainFrame},op,arg)
 await call('reconnect');const status=(await call('status')).value
 assert.equal(status.paired,true);assert.equal(status.activeFrameConsent,false)
 assert.equal((await call('submit',{prompt:'fixture',visit:1})).error,'DOT_CONNECTION_CONSENT_REQUIRED');assert.equal(jobs,0)
 await assert.rejects(access(join(dir,'dot-visible-frame-connection-v2.json')),{code:'ENOENT'})
 await app.close()
})
