import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,existsSync,rmSync,writeFileSync,readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {EventEmitter} from 'node:events'
import {runInNewContext} from 'node:vm'
import english from '../../qa/english.cjs'
import {attachDotEditor} from '../../server/dot-native-editor.mjs'
import {localConnectionDisclosure,localDelegationStore} from '../../server/dot-delegation-store.mjs'

// Ordinary native IPC + real profile store, synthetic broker/renderer only.
// No passkeys, Keychain, network, personal profile or real app process.
test('old trial -> new release -> following release: same device, per-scope grants, no surprise prompts',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'mogup-scope-fixture-'))
 t.after(()=>rmSync(dir,{recursive:true,force:true}))
 const file=join(dir,'dot-visible-frame-connection-v2.json'),jobs=[]
 const state={deviceId:'device_fixture',paired:true,activeFrameConsent:true,restored:true,delegationPreferenceVersion:1}
 let prompts=0,accept=false,forwarded=0
 async function boot(){
  const web=Object.assign(new EventEmitter(),{isDestroyed:()=>false,getURL:()=>'http://127.0.0.1:1234/',mainFrame:{}})
  const win=Object.assign(new EventEmitter(),{webContents:web,isVisible:()=>true,isMinimized:()=>false})
  const ipcMain=new EventEmitter();let handler,scene
  ipcMain.handle=(_,h)=>handler=h;ipcMain.removeHandler=()=>handler=null
  const call=(op,arg)=>handler({sender:web,senderFrame:web.mainFrame},op,arg)
  web.send=(_,m)=>{forwarded++;queueMicrotask(()=>ipcMain.emit('mogup-scene:result',{sender:web,senderFrame:web.mainFrame},{id:m.id,result:{ok:true}}))}
  const runtime={control:async(op,arg)=>{
   if(op==='status')return {ok:true,value:{...state}}
   if(op==='submit'){jobs.push(arg);return {ok:true,value:{id:jobs.length}}}
   if(op==='consent')state.activeFrameConsent=arg
   if(op==='disconnect')Object.assign(state,{paired:false,activeFrameConsent:false})
   return {ok:true}
  },close:async()=>{}}
  const editor=attachDotEditor({win,ipcMain,origin:'http://127.0.0.1:1234',
   localRuntimeFactory:async opt=>{scene=opt.scene;return runtime},
   dialog:{showMessageBox:async()=>{prompts++;return {response:accept?1:0}}},
   delegationStore:localDelegationStore(dir),connectionDisclosure:localConnectionDisclosure(dir)})
  await call('reconnect')
  return {call,scene:(op)=>scene(op,{}),close:editor.close}
 }
 const query={prompt:'synthetic blue floor',visit:1}
 let e=await boot(),s=(await e.call('status')).value
 assert.equal(s.deviceId,state.deviceId);assert(s.activeFrameConsent&&s.paired&&s.restored);assert.equal(s.previewAllowed,false)
 assert((await e.call('submit',{...query,previewAllowed:true})).ok);assert.equal(jobs.at(-1).previewAllowed,false)
 for(const op of ['scene_render','scene_generate_image','scene_image_exchange'])assert.equal((await e.scene(op)).error,'PERMISSION_DENIED')
 assert.equal(forwarded,0)
 for(const imageBackend of ['dot_gpt_image','mogup_chatgpt_image']){
  assert.equal((await e.call('submit',{...query,imageRequestId:'fixture',imageBackend})).error,'DOT_PREVIEW_CONSENT_REQUIRED')
 }
 assert.equal(jobs.length,1);assert(!existsSync(file));assert.equal(prompts,0)
 assert.equal((await e.call('consent',true)).error,'CANCELLED');assert(!existsSync(file));assert.equal(prompts,1)
 accept=true;assert((await e.call('consent',true)).ok);assert.equal(prompts,2)
 for(let release=0;release<2;release++){
   await e.close();e=await boot();s=(await e.call('status')).value
   assert(s.activeFrameConsent&&s.previewAllowed&&s.restored);assert.equal(s.deviceId,state.deviceId)
   assert((await e.call('submit',query)).ok);assert.equal(jobs.at(-1).previewAllowed,true)
   assert((await e.scene('scene_render')).ok);assert.equal(prompts,2)
 }
 assert((await e.call('consent',false)).ok);await e.close();e=await boot()
 // Simulate stale positive broker acknowledgement: locally explicit denial still wins.
 state.activeFrameConsent=true
 s=(await e.call('status')).value;assert(s.paired&&!s.activeFrameConsent&&!s.previewAllowed)
 assert.equal((await e.call('submit',query)).error,'DOT_CONNECTION_CONSENT_REQUIRED')
 writeFileSync(file,'{corrupt');assert(!(await e.call('status')).value.activeFrameConsent)
 assert.equal((await e.call('submit',query)).error,'DOT_CONNECTION_CONSENT_REQUIRED')
 assert.equal(prompts,2);await e.close()
})

test('ordinary chat: restored structure-only first send works, paired revocation and runtime outage never say to link again',async()=>{
 const history=[],signals=[],nodes={},owner={media:[]}
 const element=()=>({dataset:{},append(...children){for(const c of children)nodes['#'+c.id]=c},setAttribute(){}})
 nodes['#conversation']=element()
 let state={paired:true,activeFrameConsent:true,previewAllowed:false,restored:true}
 const api={status:async()=>({ok:true,value:{...state}}),submit:async(...a)=>{signals.push(a);return {ok:true,value:{id:'job1'}}},job:async()=>({ok:true,value:{state:'complete',reply:'fixture ok'}})}
 const window={mogupDot:api},noop=()=>{}
 runInNewContext(readFileSync(new URL('../../src/mcp-dot-chat.js',import.meta.url),'utf8'),{window,document:{querySelector:q=>nodes[q],createElement:element},connections:[{provider:'dot'}],modelIndex:0,page:'editor',frameVisit:1,chatOwner:owner,thread:()=>history,conversation:noop,showAttachments:noop,setDraft:noop,markDirty:noop,sendState:noop,toast:noop,setInterval:noop,tr:english.tr})
 await window.mogupDotSelected();assert.equal(history.length,0);assert.equal(nodes['#dotInlineStatus'].dataset.ready,'false')
 await window.mogupDotSend({query:'fixture',owner,entries:history,editing:true,media:[],visit:1})
 assert.equal(signals.length,1);assert.equal(history.at(-1).text,'fixture ok');assert.equal(nodes['#dotInlineStatus'].textContent,'Dot connected · no preview')
 state={...state,activeFrameConsent:false};await window.mogupDotSelected();assert.equal(history.at(-1).dotSetupReason,'frame');assert.doesNotMatch(history.at(-1).text,/Link your ChatGPT|Connect your private Mogup plugin/i)
 state={paired:false,runtimeUnavailable:true};await window.mogupDotSelected();assert.equal(history.at(-1).dotSetupReason,'runtime');assert.doesNotMatch(history.at(-1).text,/Link your ChatGPT|Connect your private Mogup plugin/i)
 state={paired:false};await window.mogupDotSelected();assert.equal(history.at(-1).dotSetupReason,'pair');assert.match(history.at(-1).text,/Dot isn’t connected yet/i)
})
