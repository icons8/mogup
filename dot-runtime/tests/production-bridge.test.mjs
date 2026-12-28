import test from 'node:test'
import assert from 'node:assert/strict'
import {fork} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import {once} from 'node:events'
import {productionSession} from '../production-session.mjs'
import {createDotService} from '../dot-v3-service.mjs'
import {privateIPC} from '../../server/dot-ipc.mjs'
import {launchRelay} from './connect-relay.mjs'
import fs from 'node:fs'
import path from 'node:path'
const token='fixture-'+ 'x'.repeat(40), secret='whsec_'+Buffer.alloc(32,3).toString('base64')
function make(){
 let dot,events=0,subs=0,consent=true
 const session=productionSession({canEdit:()=>consent&&dot.localStatus().paired,handleControl:async(op,arg)=>{
  if(op==='status')return {ok:true,value:{paired:dot.localStatus().paired,activeFrameConsent:consent}}
  if(op==='submit')return {ok:true,value:await dot.submit(arg)}
  if(op==='job')return {ok:true,value:dot.localJob(arg)}
  if(op==='disconnect'){consent=false;await dot.revoke();await session.host.revoke();return {ok:true}}
  return {ok:false,error:'INVALID_ACTION'}
 },onDetach:()=>{const id=dot.localStatus().activeJob;if(id)dot.cancel(id)}})
 dot=createDotService({host:session.host,deviceToken:token,deviceId:'fixture_device',deliver:async p=>{const b=JSON.parse(p.body.toString());if(b.type==='verification'){subs++;return {status:200,body:{challenge:b.challenge}}}events++;return {status:202}}})
 const rpc=(method,params)=>dot.dispatch({jsonrpc:'2.0',id:1,method,params},token)
 const tool=(name,args)=>rpc('tools/call',{name,arguments:args})
 const value=r=>JSON.parse(r.result.content[0].text)
 const pair=async()=>{const p=dot.pair();let r=await rpc('events/subscribe',{name:'job.ready',arguments:{device_id:p.deviceId,pairing_code:p.pairingCode},delivery:{mode:'webhook',url:'https://fixture.openai.com/callback',secret},cursor:null});assert.ok(r.result.id)}
 return {session,dot,tool,value,pair,events:()=>events,subs:()=>subs}
}
async function launch(h,socketFixture=null){
 let server=null,argv=[]
 if(socketFixture){const {executable,editorExecutable=executable,socket,requirement}=socketFixture
   assert.equal(fs.existsSync(socket),false,'previous socket must be cleaned by its owner, not by fixture')
   server=launchRelay(executable,'listen',socket,requirement);await server.ready
   argv=['--synthetic-socket',editorExecutable,socket,requirement??'PINNED_LOCAL_FIXTURE']
 }
 const child=fork(new URL('./editor-fixture.mjs',import.meta.url),argv,{stdio:['ignore','ignore','inherit','ipc']})
 let resolver;const ready=new Promise(r=>resolver=r)
 child.on('message',m=>{if(m.fixture==='ready')resolver()})
 let link
 try{link=h.session.attach(server?await server.verified:child);await ready}catch(e){if(child.connected)child.disconnect();child.kill();server?.p.kill();throw e}
 async function call(action,prompt){
  const id=randomUUID();return new Promise(resolve=>{const listen=m=>{if(m.fixture==='receipt'&&m.id===id){child.off('message',listen);resolve(m.result)}};child.on('message',listen);child.send({fixture:'command',id,action,prompt})})
 }
 async function stop(){const exit=once(child,'exit');if(server){child.send({fixture:'command',action:'close'});await exit;link.close();if(server.p.exitCode===null)await once(server.p,'exit');if(socketFixture)assert.equal(fs.existsSync(socketFixture.socket),false,'owned socket still remains after detach')}else{link.close();if(child.connected)child.disconnect();await exit}}
 return {child,call,stop}
}
test('no inherited channel: fail closed, no network route or token file',()=>assert.throws(()=>privateIPC({},{role:'editor'}),/NOT_INHERITED/))
async function runScenario(socketFixture=null){
 const h=make();await h.pair()
 let a=await launch(h,socketFixture)
 try{
  assert.equal((await a.call('status')).value.paired,true)
  assert.throws(()=>h.session.attach(a.child),/ALREADY_ATTACHED/)
  async function claim(prompt,intent,n){
   const j=(await a.call('submit',prompt)).value
   await h.dot.deliverPending(j.id)
   const b=h.value(await h.tool('job_get',{device_id:'fixture_device',job_id:j.id,request_id:'claim'+n}))
   await h.tool('job_get',{device_id:'fixture_device',job_id:j.id,request_id:'claim'+n,intent})
   return {device_id:'fixture_device',job_id:j.id,claim_id:b.claim_id,document:b.document,revision:b.revision,request_id:'finish'+n}
  }
  let b=await claim('What is here?','question',1)
  assert.equal((await h.tool('scene_set_background',{job_id:b.job_id,claim_id:b.claim_id,document:b.document,revision:b.revision,requestId:randomUUID(),color:'#44ccff'})).error.message,'READ_ONLY_JOB')
  assert.equal(h.value(await h.tool('job_result',{...b,reply:'A box',outcome:'answer'})).editCount,0)
  assert.equal((await a.call('job')).value.reply,'A box')
  b=await claim('Make background cyan','edit',2)
  const changed=h.value(await h.tool('scene_set_background',{job_id:b.job_id,claim_id:b.claim_id,document:b.document,revision:b.revision,requestId:randomUUID(),color:'#33ccff'}))
  assert.equal(changed.background,'#33ccff');assert.equal(changed.revision,b.revision+1)
  assert.equal(h.value(await h.tool('job_result',{...b,revision:changed.revision,reply:'Changed',outcome:'edited'})).editCount,1)
  assert.equal((await a.call('job')).value.reply,'Changed')
  b=await claim('Keep cyan','edit',3)
  assert.equal(h.value(await h.tool('job_result',{...b,reply:'Already cyan',outcome:'no_change'})).editCount,0)
  b=await claim('Change old frame','edit',4)
  await a.call('switch')
  assert.ok((await h.tool('scene_set_background',{job_id:b.job_id,claim_id:b.claim_id,document:b.document,revision:b.revision,requestId:randomUUID(),color:'#111111'})).error)
  const stale=b
  await a.stop();assert.equal(h.session.connected(),false)
  a=await launch(h,socketFixture);assert.equal((await a.call('status')).value.paired,true);assert.equal(h.subs(),1)
  const old=await h.tool('job_result',{...stale,reply:'old reply',outcome:'no_change'})
  assert.equal(old.error.message,'JOB_EXPIRED_OR_REVOKED')
  await a.call('hide');assert.equal((await h.tool('scene_summary',{})).result.isError,true)
  await a.call('disconnect');assert.equal(h.dot.localStatus().paired,false);assert.equal(h.subs(),1)
 }finally{await a.stop()}
}
test('genuine separate process IPC uses real V4 service and production scene handler: question/edit/no_change + same task reconnect',()=>runScenario())
if(process.env.MOGUP_SYNTHETIC_RELAY){
 const executable=process.env.MOGUP_SYNTHETIC_RELAY,editorExecutable=process.env.MOGUP_SYNTHETIC_EDITOR_RELAY,requirement=process.env.MOGUP_PINNED_RELAY==='1'?null:process.env.MOGUP_SYNTHETIC_REQUIREMENT,socket=path.join(path.dirname(executable),'relay.sock')
 test('independent synthetic editor authenticates OS peer socket then uses real protocol and same subscription after relaunch',()=>runScenario({executable,editorExecutable,requirement,socket}))
}
