import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {createDotService} from '../dot-v3-service.mjs'
import {once} from 'node:events'
import {studioServer} from '../../server.mjs'
const key='fixture_device_'+'x'.repeat(32)
async function fixture(t){
 let revision=1,staged=0
 const document=randomUUID(),deviceId='fixture_device'
 const access={document,write:true,image:false,generation:1,visit:1}
 const host={access:()=>access,call:async(name,args)=>{
  if(name==='scene_summary')return {ok:true,value:{document,revision}}
  if(name==='scene_image_exchange'){
   if(args.phase==='guide')return {ok:true,jpeg:'/9j/fixture',target:'frame'}
   if(args.phase==='part')return {ok:true,value:{document,revision,generation:'uploading',received:36}}
  }
  if(name==='scene_generate_image'||name==='scene_image_exchange'){
   staged++
   return staged===1?{ok:true,value:{document,revision,generation:'pending'}}:{ok:true,value:{document,revision:++revision,generation:'applied'}}
  }throw Error('UNEXPECTED')
 }}
 const svc=createDotService({host,deviceToken:key,deviceId,deliver:async p=>{const m=JSON.parse(p.body);return m.type==='verification'?{status:200,body:{challenge:m.challenge}}:{status:202}}})
 t.after(()=>svc.closeSession())
 const rpc=(method,params)=>svc.dispatch({jsonrpc:'2.0',id:1,method,params},key)
 const call=(name,args)=>rpc('tools/call',{name,arguments:args})
 const p=svc.pair()
 const r=await rpc('events/subscribe',{name:'job.ready',arguments:{device_id:deviceId,pairing_code:p.pairingCode},delivery:{mode:'webhook',url:'https://fixture.openai.com/device',secret:'whsec_'+Buffer.alloc(32,1).toString('base64')},cursor:null})
 assert.ok(r.result.id)
 async function claim(imageRequestId,intent='edit',imageBackend=imageRequestId?'mogup_chatgpt_image':null){
  const j=await svc.submit({prompt:'fixture request',visit:1,imageRequestId,imageBackend})
  await svc.deliverPending(j.id)
  const common={device_id:deviceId,job_id:j.id,request_id:randomUUID()}
  const read=await call('job_get',common),a=JSON.parse(read.result.content[0].text)
  assert.equal(a.image_request_id,imageRequestId??undefined)
  await call('job_get',{...common,intent})
  return {job_id:j.id,claim_id:a.claim_id,document,revision:a.revision,requestId:imageRequestId||randomUUID()}
 }
 return {claim,call,staged:()=>staged,svc,deviceId}
}
test('image operation requires explicit owner cap AND current edit claim; read-only, other task id, forged URL denied',async t=>{
 const f=await fixture(t)
 let a=await f.claim(null)
 assert.equal((await f.call('scene_generate_image',a)).error.message,'EXPLICIT_IMAGE_REQUEST_REQUIRED')
 f.svc.cancel(a.job_id)
 a=await f.claim(randomUUID(),'question')
 assert.equal((await f.call('scene_generate_image',a)).error.message,'EXPLICIT_IMAGE_REQUEST_REQUIRED')
 f.svc.cancel(a.job_id)
 a=await f.claim(randomUUID())
 assert.equal((await f.call('scene_generate_image',{...a,requestId:randomUUID()})).error.message,'EXPLICIT_IMAGE_REQUEST_REQUIRED')
 assert.equal(globalThis.MogupMcpContract.validate('scene_generate_image',{document:a.document,revision:a.revision,requestId:a.requestId,url:'file:///other'}),false)
 assert.equal(f.staged(),0)
})
test('pending counts zero; repeat polls once, commit advanced revision, replay has one receipt and no regeneration',async t=>{
 const f=await fixture(t),a=await f.claim(randomUUID())
 const v=r=>JSON.parse(r.result.content[0].text)
 assert.equal(v(await f.call('scene_generate_image',a)).generation,'pending')
 const finish={device_id:f.deviceId,job_id:a.job_id,claim_id:a.claim_id,document:a.document,revision:a.revision,request_id:randomUUID(),reply:'Changed',outcome:'edited'}
 assert.equal((await f.call('job_result',finish)).error.message,'ACTUAL_EDIT_REQUIRED')
 const applied=v(await f.call('scene_generate_image',a));assert.equal(applied.revision,2)
 assert.equal(v(await f.call('scene_generate_image',a)).revision,2)
 assert.equal(v(await f.call('job_result',{...finish,revision:2})).editCount,1)
 assert.equal(f.staged(),2)
})
test('native app provider route: exact one guide, no hidden references, no URL/tool/path, no unsigned external callers',async t=>{
 let calls=0
 const server=studioServer({},assert.fail,async(p,image,refs)=>{calls++;assert.ok(image);assert.equal(refs.length,1);assert.match(p,/printable decal/);return Buffer.from('synthetic image')},null,[],'fixture')
 server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>server.close())
 const origin='http://127.0.0.1:'+server.address().port
 const req=(b,h={})=>fetch(origin+'/shoot/scoped',{method:'POST',headers:{origin,'content-type':'application/json','x-mogup-desktop':'fixture',...h},body:JSON.stringify(b)})
 const good={kind:'decal',guide:Buffer.from([255,216,255,217]).toString('base64'),idea:'Draw decal',format:'1:1'}
 assert.equal((await req({...good,url:'http://outside.invalid'})).status,400)
 assert.equal((await req(good,{origin:'https://outside.invalid'})).status,403)
 assert.equal((await req(good)).status,200);assert.equal(calls,1)
})
test('direct hosted image: guide/parts are not edits, no_change on quota, no raw pixels in status',async t=>{
 const f=await fixture(t);const a=await f.claim(randomUUID(),'edit','dot_gpt_image')
 assert.equal((await f.call('scene_image_exchange',{...a,phase:'guide',url:'https://untrusted.invalid'})).error.message,'INVALID_ARGUMENT')
 assert.equal((await f.call('scene_generate_image',a)).error.message,'IMAGE_BACKEND_NOT_AUTHORIZED')
 const g=await f.call('scene_image_exchange',{...a,phase:'guide'});assert.equal(g.result.content[1].mimeType,'image/jpeg')
 const finish={device_id:f.deviceId,job_id:a.job_id,claim_id:a.claim_id,document:a.document,revision:a.revision,request_id:randomUUID(),reply:'GPT Image: 429, the frame is not changed.',outcome:'no_change'}
 assert.equal(JSON.parse((await f.call('job_result',finish)).result.content[0].text).editCount,0)
 assert.doesNotMatch(JSON.stringify(f.svc.localJob(a.job_id)),/\/9j\//)
})
test('hosted chunks stay attached to the edit claim; finish replay has one revision receipt',async t=>{
 const f=await fixture(t),a=await f.claim(randomUUID(),'edit','dot_gpt_image')
 const p={...a,phase:'part',part:0,size:36,mime:'image/png',sha256:'c'.repeat(64),data:'A'.repeat(48)}
 assert.equal((await f.call('scene_image_exchange',{...a,claim_id:'different',phase:'guide'})).error.message,'JOB_CLAIM_REQUIRED')
 assert.ok((await f.call('scene_image_exchange',{...a,phase:'guide'})).result.content[1].data)
 assert.equal(JSON.parse((await f.call('scene_image_exchange',p)).result.content[0].text).generation,'uploading')
 const v=async()=>JSON.parse((await f.call('scene_image_exchange',{...a,phase:'finish'})).result.content[0].text)
 assert.equal((await v()).generation,'pending')
 assert.equal((await v()).revision,2)
 assert.equal((await v()).revision,2)
 assert.equal(f.svc.localJob(a.job_id).editCount,1)
})
test('app-local image provider is separate: exact LIMIT is HTTP 429, signed out is 401 and never falls back to a second account',async t=>{
 for(const [state,expected,invocations] of [['ready',429,1],['signedOut',401,0]]){
  let calls=0
  const s=studioServer({},assert.fail,async()=>{calls++;throw Object.assign(Error('fixture provider quota'),{code:'LIMIT'})},{state},[],'fixture')
  s.listen(0,'127.0.0.1');await once(s,'listening');t.after(()=>s.close())
  const origin='http://127.0.0.1:'+s.address().port
  const r=await fetch(origin+'/shoot/scoped',{method:'POST',headers:{origin,'content-type':'application/json','x-mogup-desktop':'fixture'},body:JSON.stringify({kind:'frame',guide:Buffer.from([255,216,255,217]).toString('base64'),format:'1:1',idea:'Generate a synthetic mug image'})})
  assert.equal(r.status,expected);assert.equal(calls,invocations)
 }
})
