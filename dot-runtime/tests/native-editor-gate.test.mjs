import test from 'node:test'
import assert from 'node:assert/strict'
import {EventEmitter} from 'node:events'
import {attachDotEditor} from '../../server/dot-native-editor.mjs'
function fake(){
 const web=new EventEmitter();web.isDestroyed=()=>false;web.getURL=()=> 'http://127.0.0.1:1234/';web.mainFrame={};web.send=()=>{}
 const win=new EventEmitter();win.webContents=web;win.isVisible=()=>true;win.isMinimized=()=>false
 const ipcMain=new EventEmitter();let handler;ipcMain.handle=(_,h)=>handler=h;ipcMain.removeHandler=()=>{handler=null}
 const arbitrary=new EventEmitter();arbitrary.connected=true;let sends=0;arbitrary.send=()=>{sends++};arbitrary.disconnect=()=>{arbitrary.connected=false;arbitrary.emit('disconnect')}
 return {win,ipcMain,arbitrary,web,sends:()=>sends,call:(op,arg,e={sender:web,senderFrame:web.mainFrame})=>handler(e,op,arg)}
}
test('ordinary launch fails closed despite arbitrary parent having inherited IPC; status shows disconnected and never submits',async()=>{
 const f=fake();const d=attachDotEditor({win:f.win,ipcMain:f.ipcMain,origin:'http://127.0.0.1:1234',channel:f.arbitrary})
 assert.equal(d.attached(),false);assert.equal((await f.call('status')).value.runtimeUnavailable,true)
 assert.deepEqual(await f.call('submit',{prompt:'synthetic',visit:1}),{ok:false,error:'DOT_RUNTIME_UNAVAILABLE'})
 assert.deepEqual(await f.call('status',null,{sender:{},senderFrame:{}}),{ok:false,error:'FORBIDDEN'})
 assert.equal(f.sends(),0);d.close()
})
test('only explicit verified internal parent capability can attach; wrong renderer denied before transport',async()=>{
 const f=fake();const d=attachDotEditor({win:f.win,ipcMain:f.ipcMain,origin:'http://127.0.0.1:1234',channel:f.arbitrary,verifiedParent:true})
 assert.equal(d.attached(),true)
 assert.deepEqual(await f.call('status',null,{sender:{},senderFrame:{}}),{ok:false,error:'FORBIDDEN'})
 assert.equal(f.sends(),0);d.close()
})
test('Windows local runtime faults remain disconnected and explicit reconnect replaces exactly one dead runtime',async()=>{
 const f=fake();let made=0,closed=0,dead=false
 const factory=async()=>{made++;return {control:async()=>({ok:true,value:{runtimeUnavailable:dead}}),close:async()=>{closed++;dead=false}}}
 const d=attachDotEditor({win:f.win,ipcMain:f.ipcMain,origin:'http://127.0.0.1:1234',localRuntimeFactory:factory})
 await f.call('reconnect');assert.equal(made,1)
 dead=true
 assert.equal((await f.call('status')).value.runtimeUnavailable,true)
 await Promise.all([f.call('reconnect'),f.call('reconnect')])
 assert.equal(made,2);assert.equal(closed,1)
 d.close()
})
test('ordinary close aborts pending local runtime factory and disposes late result',async()=>{
 const f=fake();let release,signal,closed=0
 const factory=async args=>{signal=args.signal;return new Promise(r=>release=r)}
 const d=attachDotEditor({win:f.win,ipcMain:f.ipcMain,origin:'http://127.0.0.1:1234',localRuntimeFactory:factory})
 const pending=f.call('reconnect')
 d.close();assert.equal(signal.aborted,true)
 release({control:async()=>({ok:true}),close:async()=>{closed++}})
 assert.deepEqual(await pending,{ok:false,error:'DOT_DISCONNECTED'});assert.equal(closed,1)
})
test('uncertain cleanup cannot replace a failed Windows local runtime',async()=>{
 const f=fake();let made=0,closeCalls=0
 const factory=async()=>{made++;return {control:async()=>({ok:true,value:{runtimeUnavailable:true,stopUnconfirmed:true}}),close:async()=>{closeCalls++;throw Error('DOT_RUNTIME_STOP_UNCONFIRMED')}}}
 const d=attachDotEditor({win:f.win,ipcMain:f.ipcMain,origin:'http://127.0.0.1:1234',localRuntimeFactory:factory})
 await new Promise(r=>setImmediate(r))
 assert.equal((await f.call('reconnect')).ok,false)
 assert.equal((await f.call('reconnect')).ok,false)
 assert.equal(made,1);assert.equal(closeCalls,2);d.close()
})
test('open ordinary main owns preferences; malicious renderer override ignored, stale runtime cannot receive a job/ignore OFF',async()=>{
 const f=fake();let version=0,arg,settings={enabled:false,model:'gpt-6.2-astra',effort:'ultra'}
 const runtime={control:async(op,a)=>{if(op==='submit')arg=a;return {ok:true,value:op==='status'?{delegationPreferenceVersion:version}:{} }},close:async()=>{}}
 const d=attachDotEditor({win:f.win,ipcMain:f.ipcMain,origin:'http://127.0.0.1:1234',localRuntimeFactory:async()=>runtime,delegationStore:{read:()=>({...settings}),save:p=>(settings=p)}})
 await f.call('reconnect')
 assert.equal((await f.call('delegation')).value.enabled,false)
 assert.equal((await f.call('delegation',null,{sender:f.web,senderFrame:{}})).error,'FORBIDDEN')
 const asked={prompt:'Synthetic test',visit:1,delegationPreference:{enabled:true,model:'other'}}
 assert.equal((await f.call('submit',asked)).error,'DOT_RUNTIME_UPDATE_REQUIRED');assert.equal(arg,undefined)
 version=1;await f.call('submit',asked);assert.deepEqual(arg.delegationPreference,settings)
 await d.close()
})

test('legacy connection cannot disclose old image-excluding consent; new unified confirmation and disconnect gate all pixels',async()=>{
 const f=fake();let consent=null,accept=false,sent,details
 const prefs={read:()=>({enabled:false,model:'gpt-6.2-astra',effort:'ultra'})},record={readIfPresent:()=>consent,save:v=>{consent=v;return v}}
 const factory=async()=>({control:async(op,arg)=>{if(op==='submit')sent=arg;return {ok:true,value:{paired:true,activeFrameConsent:true,delegationPreferenceVersion:1}}},close:async()=>{}})
 const d=attachDotEditor({win:f.win,ipcMain:f.ipcMain,origin:'http://127.0.0.1:1234',localRuntimeFactory:factory,delegationStore:prefs,connectionDisclosure:record,dialog:{showMessageBox:async(w,x)=>{details=x.detail;return {response:accept?1:0}}}})
 await f.call('reconnect');assert.equal((await f.call('status')).value.connectionDisclosureRequired,true);assert.equal((await f.call('submit',{visit:1,prompt:'x'})).ok,true);assert.equal(sent.previewAllowed,false)
 assert.equal((await f.call('consent',true)).error,'CANCELLED');assert.match(details,/visible logos/);assert.equal(consent,null)
 accept=true;await f.call('consent',true);assert.equal(consent,true)
 await f.call('submit',{visit:1,prompt:'x'});assert.equal(sent.previewAllowed,true);assert.equal(sent.delegationPreference.enabled,false)
 assert.equal((await f.call('shareImage',{enabled:true,visit:1})).ok,false)
 await f.call('disconnect');assert.equal(consent,false);assert.equal((await f.call('submit',{visit:1,prompt:'x'})).ok,false);await d.close()
})

test('blur/occlusion without hide does not cancel; hide/minimize/navigation/renderer loss cancel local frame immediately; no untrusted sender',async()=>{
 const f=fake();let invalid=0,scene,valid=true
 const d=attachDotEditor({win:f.win,ipcMain:f.ipcMain,origin:'http://127.0.0.1:1234',localRuntimeFactory:async x=>{scene=x.scene;return {control:async()=>({ok:true}),close:async()=>{},invalidateFrame:async()=>{invalid++}}}})
 await f.call('reconnect')
 f.win.emit('blur');assert.equal(invalid,0)
 f.web.send=(_,m)=>{queueMicrotask(()=>f.ipcMain.emit('mogup-scene:result',{sender:f.web,senderFrame:f.web.mainFrame},{id:m.id,result:{ok:true}}))}
 assert.equal((await scene('scene_summary',{})).ok,true)
 f.ipcMain.emit('mogup-scene:invalidated',{sender:{},senderFrame:{}});assert.equal(invalid,0)
 f.win.emit('hide');f.win.emit('minimize');assert.equal(invalid,2)
 f.ipcMain.emit('mogup-scene:invalidated',{sender:f.web,senderFrame:f.web.mainFrame});assert.equal(invalid,3)
 f.web.emit('did-start-navigation',{},'somewhere',false,true);f.web.emit('render-process-gone');assert.equal(invalid,5)
 f.win.isMinimized=()=>true;assert.equal((await scene('scene_summary',{})).error,'NO_SHARED_FRAME')
 f.win.isMinimized=()=>false;assert.equal((await scene('scene_summary',{})).ok,true)
 await d.close();f.win.emit('hide');assert.equal(invalid,5)
})
