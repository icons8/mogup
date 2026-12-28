// Recovery after sleep, a relay fault, a long session and a failed write. Synthetic fixtures only.
import test from 'node:test'
import assert from 'node:assert/strict'
import {EventEmitter} from 'node:events'
import {servePeers} from '../peer-loop.mjs'
import {createDotService} from '../dot-v3-service.mjs'
import {privateIPC} from '../../server/dot-ipc.mjs'
import {attachDotEditor} from '../../server/dot-native-editor.mjs'
const tick=()=>new Promise(r=>setImmediate(r))
async function until(done){for(let k=0;k<400&&!done();k++)await new Promise(r=>setTimeout(r,5));assert.ok(done(),'condition was not reached')}
function relay({denied=null,exits=true}={}){
 const child=new EventEmitter();child.exitCode=null;child.signalCode=null
 const channel=new EventEmitter();channel.connected=true;channel.send=(_m,done)=>done?.()
 const end=code=>{if(child.exitCode!==null)return;child.exitCode=code;child.emit('exit',code)}
 channel.disconnect=()=>{if(!channel.connected)return;channel.connected=false;channel.emit('disconnect');if(exits)end(0)}
 child.stdin={end(){if(exits)end(0)}}
 if(denied===6)child.exitCode=6
 const peer=denied?Promise.reject(Error(denied===6?'DOT_PEER_CLOSED':denied)):Promise.resolve(channel);peer.catch(()=>{})
 return {child,channel,peer,ready:Promise.resolve(),lease:()=>'1 2 3 4 5',drop(code){end(code);channel.connected=false;channel.emit('disconnect')}}
}
function helper(links,options={}){
 const reports=[],waits=[],recovered=[],stop=new AbortController();let next=0
 const manager={connect:()=>{if(next>=links.length){stop.abort();throw Error('END')}return links[next++]},recover:async link=>{recovered.push(link)}}
 const done=servePeers({manager,session:{attach:()=>({ready:Promise.resolve()})},first:manager.connect(),report:x=>reports.push(x),signal:stop.signal,sleep:async ms=>{waits.push(ms)},...options})
 return {done,reports,waits,recovered,stop,used:()=>next}
}
test('helper listens again after a relay fault and after an ordinary close',async()=>{
 const links=[relay(),relay(),relay()],h=helper(links)
 await tick();links[0].drop(5);await tick();await tick()
 assert.equal(h.used(),2);assert.deepEqual(h.waits,[2000]);assert.equal(h.recovered[0],links[0])
 links[1].channel.disconnect();await tick();await tick()
 assert.equal(h.used(),3);assert.deepEqual(h.waits,[2000])
 h.stop.abort();links[2].channel.disconnect();assert.equal(await h.done,'CLOSED')
})
test('helper backs off on repeated faults up to the limit',async()=>{
 const h=helper(Array.from({length:8},()=>relay({denied:'DOT_PEER_TIMEOUT'})))
 assert.equal(await h.done,'CLOSED');assert.deepEqual(h.waits.filter(ms=>ms!==5000).slice(0,7),[2000,4000,8000,16000,32000,60000,60000])
})
test('a failed signature check is final for the helper',async()=>{
 for(const denied of ['DOT_PEER_IDENTITY_DENIED',6]){
  const h=helper([relay({denied}),relay()])
  assert.equal(await h.done,'REFUSED');assert.equal(h.used(),1);assert.deepEqual(h.reports,['local_peer_refused'])
 }
})
test('no second relay next to one that has not confirmed its exit',async()=>{
 const h=helper([relay({denied:'DOT_PEER_TIMEOUT',exits:false}),relay()])
 assert.equal(await h.done,'STOP_UNCONFIRMED');assert.equal(h.used(),1);assert.equal(h.recovered.length,0)
})

function local(role,handle){
 const channel=new EventEmitter();channel.connected=true;channel.sent=[]
 channel.send=(m,done)=>{channel.sent.push(m);done?.()};channel.disconnect=()=>{channel.connected=false}
 return {channel,rpc:privateIPC(channel,{role,handle})}
}
test('a long session does not close on the number of requests; a repeated request still closes it',async()=>{
 const {channel,rpc}=local('runtime',async()=>({ok:true}))
 for(let k=0;k<5000;k++){channel.emit('message',{channel:'mogup-dot-local-v1',role:'editor',kind:'request',id:'r'+k,op:'status',arg:null});await Promise.resolve();await Promise.resolve();await Promise.resolve()}
 await tick();assert.equal(rpc.connected(),true);assert.equal(channel.sent.length,5000)
 channel.emit('message',{channel:'mogup-dot-local-v1',role:'editor',kind:'request',id:'r4999',op:'status',arg:null})
 assert.equal(rpc.connected(),false)
})

function editor(manager,options={}){
 const web=new EventEmitter();web.isDestroyed=()=>false;web.getURL=()=>'http://127.0.0.1:1234/';web.mainFrame={};web.send=()=>{}
 const win=new EventEmitter();win.webContents=web;win.isVisible=()=>true;win.isMinimized=()=>false
 const ipcMain=new EventEmitter();let handler;ipcMain.handle=(_,h)=>handler=h;ipcMain.removeHandler=()=>{}
 const dot=attachDotEditor({win,ipcMain,origin:'http://127.0.0.1:1234',channel:{},manager,retryMs:5,...options})
 return {dot,call:(op,arg)=>handler({sender:web,senderFrame:web.mainFrame},op,arg)}
}
function editorManager(make){let made=0,open=0;return {made:()=>made,open:()=>open,close(){},connect(){made++;const link=make(made);if(link.channel.connected&&link.child.exitCode===null){open++;link.child.once('exit',()=>open--)}return link}}}
test('editor finds a restarted helper by itself and keeps one connection',async()=>{
 const links=[],m=editorManager(n=>{const l=relay(n===2||n===3?{denied:'DOT_PEER_CLOSED'}:{});links.push(l);if(n===2||n===3)l.child.exitCode=4;return l})
 const e=editor(m);await until(()=>e.dot.attached());assert.equal(m.made(),1)
 links[0].drop(0);assert.equal(e.dot.attached(),false)
 assert.equal((await e.call('status')).value.link,'waiting')
 await until(()=>e.dot.attached());assert.equal(m.made(),4);assert.equal(m.open(),1)
 e.dot.wake();await tick();assert.equal(m.made(),4)
 await e.dot.close();links[3].drop(0);await new Promise(r=>setTimeout(r,40));assert.equal(m.made(),4)
})
test('waking the computer skips the pause',async()=>{
 const m=editorManager(n=>{const l=relay(n===1?{denied:'DOT_PEER_CLOSED'}:{});if(n===1)l.child.exitCode=4;return l})
 const e=editor(m,{retryMs:60000});await until(()=>m.made()===1);await tick();await tick()
 assert.equal(e.dot.attached(),false);e.dot.wake();await until(()=>e.dot.attached());assert.equal(m.made(),2);await e.dot.close()
})
test('editor does not repeat a refused signature check until the person asks',async()=>{
 const m=editorManager(()=>relay({denied:6})),e=editor(m)
 await new Promise(r=>setTimeout(r,60));assert.equal(m.made(),1);assert.equal((await e.call('status')).value.link,'refused')
 e.dot.wake();await tick();assert.equal(m.made(),1)
 assert.deepEqual(await e.call('reconnect'),{ok:false,error:'DOT_PEER_IDENTITY_DENIED'});assert.equal(m.made(),2);await e.dot.close()
})

const host={revoke:async()=>{},access:()=>null},token='fixture-'+'x'.repeat(40)
function service(){
 let fail=false,saved=[],time=1_000_000
 const key=Buffer.alloc(32,3).toString('base64')
 const record={deviceId:'fixture_device',activeFrameConsent:true,subscription:{id:'fixture_subscription',url:'https://fixture.openai.com/callback',signingKey:key,pairingHash:'0'.repeat(64),expires:time+86_400_000,verifiedAt:time-1000,previousSigningKey:null,previousUntil:null}}
 const store={load:()=>record,saveSubscription:async s=>{if(fail)throw Error('disk');saved.push(s);record.subscription=s}}
 const dot=createDotService({host,store,deviceToken:token,now:()=>time,deliver:async()=>({status:200}),leaseMs:86_400_000,maxLeaseMs:604_800_000})
 return {dot,saved,break:v=>{fail=v},forward:ms=>{time+=ms}}
}
test('after a failed write the helper finishes the revocation; the old pairing does not come back',async()=>{
 const s=service();assert.equal(s.dot.localStatus().paired,true)
 s.break(true);await assert.rejects(s.dot.revoke());assert.equal(s.dot.localStatus().paired,false);assert.equal(s.dot.localStatus().storageFault,true)
 s.break(false);await s.dot.maintenance();assert.equal(s.dot.localStatus().storageFault,true)
 s.forward(31_000);await s.dot.maintenance()
 assert.equal(s.dot.localStatus().storageFault,false);assert.equal(s.dot.localStatus().paired,false);assert.deepEqual(s.saved,[null])
 s.dot.pair();assert.match(s.dot.localStatus().pairingCode,/\S/)
})
test('storage that still fails keeps access closed and gives no code',async()=>{
 const s=service();s.break(true);await assert.rejects(s.dot.revoke());await assert.rejects(s.dot.recover())
 assert.equal(s.dot.localStatus().storageFault,true);assert.throws(()=>s.dot.pair())
})
