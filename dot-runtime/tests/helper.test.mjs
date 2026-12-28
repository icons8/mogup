import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {EventEmitter} from 'node:events'
import {helperReason,localHelper,HELPER_AGENT} from '../../server/dot-helper.mjs'
import {attachDotEditor} from '../../server/dot-native-editor.mjs'

const at='2026-01-01T00:00:00.000Z',now=Date.parse(at)
test('the last stage of the helper becomes one known word',()=>{
 const word=(stage,previous,later=1000)=>helperReason({stage,previous,at},now+later)
 assert.equal(word('DOT_BROKER_STATE_DENIED'),'storage');assert.equal(word('DOT_BROKER_TIMEOUT'),'keychain')
 assert.equal(word('LOCK_REFUSED'),'busy');assert.equal(word('DOT_BROKER_AUTHORIZATION_REQUIRED'),'approval')
 assert.equal(word('START_FAILED','STORE_OK'),'unpaired');assert.equal(word('START_FAILED','HTTP_BOUND'),'failed')
 assert.equal(word('HTTP_READY'),'stopped');assert.equal(word('STORE_BEGIN'),'starting');assert.equal(word('STORE_BEGIN','',61000),'failed')
 for(const bad of ['constructor','/Users/fixture/secret',7,null])assert.equal(word(bad),'unknown')
 assert.equal(helperReason(null),'unknown');assert.equal(helperReason({stage:'HTTP_READY',at:'never'}),'unknown')
})
test('restart runs one fixed launchctl command and only with the installed agent',async()=>{
 const home=mkdtempSync(join(tmpdir(),'mogup-helper-')),calls=[];let fail=null
 // The home folder belongs to the person who runs the test, so the owner check uses their real id.
 const uid=process.getuid?.()??501
 const helper=localHelper({platform:'darwin',home,uid,run:(...a)=>{const done=a.pop();calls.push(a);done(fail)}})
 try{
  assert.equal(helper.reason(),'absent');assert.equal(helper.canRestart(),false)
  await assert.rejects(helper.restart(),/DOT_HELPER_RESTART_UNAVAILABLE/);assert.equal(calls.length,0)
  mkdirSync(join(home,'Library','LaunchAgents'),{recursive:true});writeFileSync(join(home,'Library','LaunchAgents',HELPER_AGENT+'.plist'),'fixture')
  await helper.restart();assert.equal(calls[0][0],'/bin/launchctl');assert.deepEqual(calls[0][1],['kickstart','-k',`gui/${uid}/${HELPER_AGENT}`])
  fail=Error('/private/detail');await assert.rejects(helper.restart(),{message:'DOT_HELPER_RESTART_FAILED'})
  const data=join(home,'Library','Application Support','Mogup MCP Pilot V3 Private');mkdirSync(data,{recursive:true})
  writeFileSync(join(data,'startup-status.json'),JSON.stringify({stage:'HTTP_READY',at}));assert.equal(helper.reason(),'stopped')
  writeFileSync(join(data,'startup-status.json'),'x'.repeat(2000));assert.equal(helper.reason(),'unknown')
 }finally{rmSync(home,{recursive:true,force:true})}
 assert.equal(localHelper({platform:'win32'}),null)
})
function editor(options){
 let handler;const web=Object.assign(new EventEmitter(),{mainFrame:{},isDestroyed:()=>false,getURL:()=>'http://localhost:1/',send(){}})
 const win=Object.assign(new EventEmitter(),{webContents:web,isDestroyed:()=>false,isVisible:()=>true,isMinimized:()=>false})
 const ipcMain=Object.assign(new EventEmitter(),{handle:(_n,f)=>{handler=f},removeHandler(){}})
 const dot=attachDotEditor({win,ipcMain,origin:'http://localhost:1',channel:{},...options})
 return {dot,call:(op,arg)=>handler({sender:web,senderFrame:web.mainFrame},op,arg)}
}
test('the settings window gets the reason and the restart goes through the helper',async()=>{
 let restarts=0,made=0,refuse=true
 const manager={close(){},connect(){made++;return {peer:Promise.reject(Error(refuse?'DOT_PEER_IDENTITY_DENIED':'DOT_PEER_CLOSED')),child:{exitCode:refuse?6:4}}}}
 const helper={reason:()=>'stopped',canRestart:()=>true,restart:async()=>{restarts++}}
 const e=editor({manager,helper,retryMs:20});await new Promise(r=>setTimeout(r,10))
 assert.deepEqual((await e.call('status')).value,{paired:false,runtimeUnavailable:true,link:'refused',helper:'stopped',canRestart:true})
 refuse=false;assert.deepEqual(await e.call('restart'),{ok:true});assert.equal(restarts,1)
 await new Promise(r=>setTimeout(r,60));assert.ok(made>=2);assert.notEqual((await e.call('status')).value.link,'refused')
 helper.restart=async()=>{throw Error('DOT_HELPER_RESTART_FAILED')};assert.deepEqual(await e.call('restart'),{ok:false,error:'DOT_HELPER_RESTART_FAILED'})
 await e.dot.close()
})
