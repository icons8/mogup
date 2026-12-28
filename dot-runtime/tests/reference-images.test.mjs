import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {EventEmitter} from 'node:events'
import {randomUUID,createHash} from 'node:crypto'
import {runInNewContext} from 'node:vm'
import {createDotService} from '../dot-v3-service.mjs'
import {createPrivateHTTP} from '../dot-v3-http.mjs'
import {attachDotEditor} from '../../server/dot-native-editor.mjs'
import {fingerprint,standardCatalog} from '../../release/compatibility/mac-dot-catalog.mjs'
import english from '../../qa/english.cjs'

// Entirely synthetic, 4x4 blue tile. No user files, actual tunnel, credentials or paid service.
const photo='/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAAEAAQDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDxyiiiv3E8w//Z', sha='d762d527c2481f9089f3ba731c17e797d376deb7c270126b1189f592c5418c9d', key='synthetic-device-key-'.repeat(2), device='fixture_device'
const ok=value=>({ok:true,value}), noop=()=>{}
const source=p=>readFileSync(new URL('../../'+p,import.meta.url),'utf8')
async function fixture(t){
 const events=[],doc=randomUUID(),grant={document:doc,generation:1,image:true,write:true,visit:1},now={ms:Date.now()}
 const svc=createDotService({deviceId:device,deviceToken:key,now:()=>now.ms,
  host:{access:()=>({...grant}),beginOwnerJob:async()=>({ok:true}),call:async op=>{assert.equal(op,'scene_summary');return ok({document:doc,revision:1})}},
  deliver:async p=>{const body=JSON.parse(p.body);if(body.type==='verification')return {status:200,body:{challenge:body.challenge}};events.push(body);return {status:202}}})
 const http=await createPrivateHTTP(svc);t.after(async()=>{svc.closeSession();await http.close()})
 const rpc=async(method,params,auth=key)=>{
  const r=await fetch('http://127.0.0.1:'+http.port+'/mcp',{method:'POST',headers:{'content-type':'application/json','x-mogup-device-key':auth},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})});return r.json()
 }
 const call=(name,args)=>rpc('tools/call',{name,arguments:args})
 const req=(id)=>({device_id:device,job_id:id,request_id:randomUUID()})
 const pairing=svc.pair();assert.ok((await rpc('events/subscribe',{name:'job.ready',arguments:{device_id:device,pairing_code:pairing.pairingCode},delivery:{mode:'webhook',url:'https://fixture.openai.com/device',secret:'whsec_'+Buffer.alloc(32,1).toString('base64')},cursor:null})).result.id)
 return {svc,call,req,rpc,events,grant,now,doc}
}
test('home Send -> draft -> preload -> native editor -> job_get: owner text and exact JPEG reach the paired recipient',async t=>{
 const {svc,call,req,events,doc}=await fixture(t),q='What colour is my reference?',inputs=[],replies=[]
 const runtime={control:async(op,arg)=>{
  if(op==='status')return ok({...svc.localStatus(),activeFrameConsent:true})
  if(op==='submit'){inputs.push(arg);const job=await svc.submit(arg);await svc.deliverPending(job.id);return ok(job)}
  if(op==='job'){
   const id=req(arg),r=await call('job_get',id),content=r.result.content
   assert.deepEqual(content.map(b=>b.type),['text','image']);assert.equal(content[1].mimeType,'image/jpeg')
   const record=JSON.parse(content[0].text);assert.equal(record.prompt,q);assert.equal(record.attached_reference_images,1)
   assert.equal(createHash('sha256').update(Buffer.from(content[1].data,'base64')).digest('hex'),sha)
   assert.doesNotMatch(JSON.stringify(content),/PRIVATEFILE|local-path/)
   await call('job_get',{...id,intent:'question'});const receipt=await call('job_result',{device_id:device,job_id:arg,claim_id:record.claim_id,document:doc,revision:1,request_id:randomUUID(),reply:'Saw the synthetic reference.',outcome:'answer'})
   assert.equal(receipt.result.isError,false);replies.push(record);return ok(svc.localJob(arg))
  }throw Error('unexpected '+op)
 },close:async()=>{}}
 const ipc=new EventEmitter(),web=Object.assign(new EventEmitter(),{mainFrame:{},isDestroyed:()=>false,getURL:()=>'http://fixture.local/'}),win=Object.assign(new EventEmitter(),{webContents:web,isVisible:()=>true,isMinimized:()=>false});let handler
 ipc.handle=(_,fn)=>handler=fn;ipc.removeHandler=noop
 const shell=attachDotEditor({win,ipcMain:ipc,origin:'http://fixture.local',localRuntimeFactory:async()=>runtime,delegationStore:{read:()=>globalThis.MogupMcpContract.defaultDelegation},connectionDisclosure:{read:()=>true}});t.after(()=>shell.close())
 const native=(op,arg)=>handler({sender:web,senderFrame:web.mainFrame},op,arg)
 await native('reconnect')
 const window={}
 runInNewContext(source('server/dot-preload.cjs'),{process:{argv:['--mogup-dot-v3-preload']},require:()=>({contextBridge:{exposeInMainWorld:(k,v)=>window[k]=v},ipcRenderer:{invoke:(_,op,arg)=>native(op,arg)}})})
 const nodes={},element=()=>({dataset:{},append(...children){for(const c of children)nodes['#'+c.id]=c},setAttribute(){}})
 nodes['#conversation']=element()
 const input={name:'PRIVATEFILE.jpg',frames:[photo]},home={draft:q,media:[input],chat:[]},draft={draft:'',media:[],chat:[]}
 const ui={window,document:{querySelector:s=>nodes[s],createElement:element},connections:[{provider:'dot'}],modelIndex:0,page:'projects',brief:null,frameVisit:0,cur:null,chatOwner:home,thread:()=>ui.chatOwner.chat,conversation:noop,showAttachments:noop,setDraft:s=>{ui.chatOwner.draft=s},markDirty:noop,sendState:noop,toast:assert.fail,setInterval:noop,tr:english.tr}
 window.mogupDrafts={openForAgent:()=>{ui.page='editor';ui.cur={};ui.chatOwner=draft;ui.frameVisit=1;return true}}
 runInNewContext(source('src/mcp-dot-chat.js'),ui)
 await window.mogupDotSend({query:q,owner:home,entries:home.chat,editing:false,media:home.media,visit:0})
 assert.equal(replies.length,1);assert.equal(inputs.length,1);assert.equal(draft.chat.at(-1).text,'Saw the synthetic reference.');assert.equal(draft.draft,'');assert.equal(draft.media.length,0)
 assert.deepEqual(Object.keys(events[0].data).sort(),['device_id','job_id'])
 assert.ok(!JSON.stringify(events).includes(q)&&!JSON.stringify(events).includes(photo))
})
test('references cannot be polled anonymously, claimed by another request, recovered from another job, or read after cancel and expiry',async t=>{
 const {svc,req,call,rpc,now,grant}=await fixture(t)
 const submit=(extra={})=>svc.submit({prompt:'sample',visit:1,previewAllowed:true,referenceImages:[photo],...extra})
 await assert.rejects(submit({previewAllowed:false}),/CONSENT_REQUIRED/)
 for(const v of [['file:///local-path'],[photo+'AAAA'],Array(7).fill(photo),[{url:'https://fixture.invalid'}],['a'.repeat(1500004)]])await assert.rejects(submit({referenceImages:v}),/INVALID_REFERENCE_IMAGE/)
 const extra=Buffer.from(photo,'base64'),meta=Buffer.concat([extra.subarray(0,2),Buffer.from([255,225,0,6,69,120,105,102]),extra.subarray(2)]).toString('base64')
 await assert.rejects(submit({referenceImages:[meta]}),/INVALID_REFERENCE_IMAGE/)
 const a=await submit(),args=req(a.id)
 assert.ok((await rpc('tools/call',{name:'job_get',arguments:args},'wrong')).error)
 assert.equal((await call('job_get',args)).result.content[1].data,photo)
 assert.ok((await call('job_get',req(a.id))).error);svc.cancel(a.id);assert.ok((await call('job_get',args)).error)
 const plain=await submit({referenceImages:undefined});assert.equal((await call('job_get',req(plain.id))).result.content.length,1);svc.cancel(plain.id)
 const expired=await submit();now.ms+=300001;assert.ok((await call('job_get',req(expired.id))).error)
 const revoked=await submit();grant.image=false;assert.ok((await call('job_get',req(revoked.id))).error)
 assert.equal(fingerprint(await standardCatalog()),'7a0a2c123b106a59235a3cc7f4a8d9ef86555d98ee42bc0c97fde8f3e5c178f2')
})
