// Offline local fixture. Real app UI and real MCP HTTP; fake owner/device and image bytes.
import assert from 'node:assert/strict'
import {randomUUID,createHash} from 'node:crypto'
import {createPrivateHTTP} from '../dot-runtime/dot-v3-http.mjs'
import {createDotService} from '../dot-runtime/dot-v3-service.mjs'
import {createSceneHost} from '../dot-runtime/scene-mcp-host.mjs'
import {files,mime,readStaticAsset} from '../server/static-assets.mjs'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {localDelegationStore,localConnectionDisclosure} from '../server/dot-delegation-store.mjs'
const scratch=mkdtempSync(join(tmpdir(),'mogup-route-ui-'));const prefs=localDelegationStore(scratch),connection=localConnectionDisclosure(scratch);connection.save(true) // synthetic already-confirmed ordinary connection
const {chromium}=await import(process.env.QA_PLAYWRIGHT||'playwright')
const chrome=await chromium.launch({channel:'chrome',headless:true,args:['--disable-background-networking','--disable-sync']})
const page=await chrome.newPage({viewport:{width:1200,height:810}})
let appProvider=0
const origin='http://127.0.0.1:49171',key='fixture_'+randomUUID(),deviceId='fixture_direct_image'
page.on('dialog',d=>d.accept())
await page.route('**/*',async route=>{
 const u=new URL(route.request().url()),name=u.pathname.slice(1)||'index.html'
 if(u.origin!==origin)return route.abort()
 if(name==='agent')return route.fulfill({json:{codex:'signedOut',selected:'dot',providers:[]}})
 if(name==='shoot/scoped'){appProvider++;return route.fulfill({status:429,body:'synthetic app quota'})}
 if(route.request().method()!=='GET'||!files.has(name))return route.fulfill({status:404})
 return route.fulfill({body:await readStaticAsset(name,new URL('../server.mjs',import.meta.url)),contentType:mime[name.split('.').at(-1)]||'application/octet-stream'})
})
const host=createSceneHost((op,a)=>page.evaluate(([o,x])=>window.fixtureScene(o,x),[op,a]),{allowAutomatic:()=>true,accessAllowed:()=>true})
const svc=createDotService({host,deviceToken:key,deviceId,deliver:async packet=>{const e=JSON.parse(packet.body);return e.type==='verification'?{status:200,body:{challenge:e.challenge}}:{status:202}}})
const http=await createPrivateHTTP(svc)
const rpc=async(method,params)=>{const r=await fetch('http://127.0.0.1:'+http.port+'/mcp',{method:'POST',headers:{'content-type':'application/json','x-mogup-device-key':key},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})});assert.equal(r.status,200);return r.json()}
const call=(name,args)=>rpc('tools/call',{name,arguments:args})
const value=r=>{assert.ok(!r.error&&!r.result.isError,JSON.stringify(r.error||r.result.content[0]).slice(0,180));return JSON.parse(r.result.content[0].text)}
let submitted
try{
 await page.exposeFunction('fixtureControl',async([op,...a])=>{
   if(op==='delegation')return {ok:true,value:prefs.read()}
   if(op==='saveDelegation')return {ok:true,value:prefs.save(a[0])}
   if(op==='status')return {ok:true,value:{...svc.localStatus(),activeFrameConsent:true,share:host.access()}}
   if(op==='submit'){const job=await svc.submit({prompt:a[0],visit:a[1],delegationPreference:prefs.read(),previewAllowed:connection.read(),imageRequestId:a[2]||null,imageBackend:a[2]?(a[3]==='app'?'mogup_chatgpt_image':'dot_gpt_image'):null});await svc.deliverPending(job.id);submitted=job.id;return {ok:true,value:job}}
   if(op==='job')return {ok:true,value:svc.localJob(a[0])}
   if(op==='cancel')return {ok:true,value:svc.cancel(a[0])}
   return {ok:false,error:'UNAVAILABLE'}
 })
 await page.addInitScript(()=>{window.mogupLocalScene={listen:f=>window.fixtureScene=f};window.mogupDot=Object.fromEntries(['status','submit','job','cancel','delegation','saveDelegation'].map(k=>[k,(...a)=>fixtureControl([k,...a])]))})
 const p=svc.pair();assert.ok((await rpc('events/subscribe',{name:'job.ready',arguments:{device_id:deviceId,pairing_code:p.pairingCode},delivery:{mode:'webhook',url:'https://fixture.openai.com/device',secret:'whsec_'+Buffer.alloc(32,9).toString('base64')},cursor:null})).result.id)
 await page.goto(origin);await page.waitForFunction(()=>window.studioStarted)
 await page.evaluate(()=>createFromPrompt('Test',['cup']));await page.waitForFunction(()=>cur?.s?.items?.length>0&&connections[modelIndex]?.provider==='dot')
 const before=await page.evaluate(()=>JSON.stringify(cur.s));if(process.env.QA_SCREEN_DIR)await page.screenshot({path:process.env.QA_SCREEN_DIR+'/hosted-before.png'})
 async function start(prompt){
   submitted=null;await page.fill('#question',prompt);await page.click('#send')
   for(let i=0;!submitted&&i<120;i++)await page.waitForTimeout(200)
   assert.ok(submitted,'no job');const ids={device_id:deviceId,job_id:submitted,request_id:randomUUID()}
   const j=value(await call('job_get',ids));value(await call('job_get',{...ids,intent:'edit'}))
   return {j,b:{job_id:j.job_id,claim_id:j.claim_id,document:j.document,revision:j.revision,requestId:j.image_request_id||randomUUID()}}
 }
 async function finishJob(b,revision,outcome,reply){
   const {document,job_id,claim_id}=b
   return value(await call('job_result',{document,job_id,claim_id,revision,device_id:deviceId,request_id:randomUUID(),outcome,reply}))
 }
 const waitReply=t=>page.waitForFunction(x=>thread().at(-1)?.text===x&&!thread().at(-1)?.waiting,t,{timeout:15000})
 await page.evaluate(()=>window.mogupDotSettings(''));await page.waitForSelector('#dotDelegate')
 assert.equal(await page.isChecked('#dotDelegate'),false);assert.equal(await page.isDisabled('#dotDelegateModel'),true);assert.equal(await page.inputValue('#dotDelegateModel'),'gpt-6.2-astra:ultra')
 await page.check('#dotDelegate');await page.waitForFunction(()=>document.querySelector('#dotDelegateModel')?.disabled===false)
 const visit=await page.evaluate(()=>frameVisit)
 if(process.env.QA_SETTINGS_SCREEN)await page.locator('#dotSettings').screenshot({path:process.env.QA_SETTINGS_SCREEN})
 await page.selectOption('#dotDelegateModel','gpt-6.2-sol:high');await page.waitForFunction(()=>document.querySelector('#dotDelegateModel')?.disabled===false&&document.querySelector('#dotDelegateModel')?.value==='gpt-6.2-sol:high')
 await page.evaluate(()=>dlg.close());await page.evaluate(()=>window.mogupDotSettings(''))
 await page.waitForFunction(()=>document.querySelector('#dotDelegate')?.checked&&document.querySelector('#dotDelegateModel')?.value==='gpt-6.2-sol:high');await page.evaluate(()=>dlg.close())
 // No job => no preview, regardless of ordinary connected state.
 const args=b=>({job_id:b.job_id,claim_id:b.claim_id,document:b.document,revision:b.revision})
 const without=await call('scene_render',{document:randomUUID(),revision:1});assert.ok(without.error||without.result?.isError)
 assert.equal(await page.locator('#dotFramePreview').count(),0)
 const pv=await start('Look at the frame'),render=() => call('scene_render',args(pv.b))
 assert.equal(pv.j.preview_available,true)
 const pixels=(await render()).result.content[0];assert.equal(pixels.type,'image');assert.equal(pixels.mimeType,'image/jpeg')
 const img=Buffer.from(pixels.data,'base64');assert.ok(img.length>2048&&img.length<2250000&&img[0]===255&&img[1]===216)
 const same=await page.evaluate(()=>{const ratio=Math.min(1,1024/Math.max(photo.width,photo.height)),c=document.createElement('canvas');c.width=Math.max(1,Math.round(photo.width*ratio));c.height=Math.max(1,Math.round(photo.height*ratio));const cx=c.getContext('2d');cx.fillStyle='white';cx.fillRect(0,0,c.width,c.height);cx.drawImage(photo,0,0,c.width,c.height);return c.toDataURL('image/jpeg',.88).split(',')[1]})
 assert.equal(pixels.data,same,'JPEG must match displayed viewport pixels, not desktop or history')
 await page.evaluate(()=>frameVisit++) // actual navigation boundary changed; old claim may not reuse pixels
 const stale=await render();assert.ok(stale.error||stale.result?.isError);svc.cancel(pv.b.job_id)
 await page.waitForFunction(()=>!thread().at(-1)?.waiting)
 const cancelled=await start('One more preview');svc.cancel(cancelled.b.job_id);const rejected=await call('scene_render',args(cancelled.b));assert.ok(rejected.error||rejected.result?.isError);await page.waitForFunction(()=>!thread().at(-1)?.waiting)
 const catalogue=(await rpc('tools/list',{})).result.tools
 assert.equal(catalogue.length,16)
 assert.equal(catalogue.find(t=>t.name==='scene_remove_object').annotations.destructiveHint,true)
 const {b,j}=await start('Light it like a god')
 assert.deepEqual(j.delegation_preference,{enabled:true,model:'gpt-6.2-sol',effort:'high'});assert.equal(j.routing_policy.classify,'semantic_in_cloud'); assert.equal(j.prompt,'Light it like a god')
 let revision=b.revision
 const take=async(name,params)=>{const q=await call(name,{...b,requestId:randomUUID(),revision,...params});const v=value(q);assert.ok(v.revision>revision);revision=v.revision;return v}
 const reject=async(name,params)=>{const q=await call(name,{...b,requestId:randomUUID(),revision,...params});assert.ok(q.error||q.result?.isError)}
 const capture=()=>page.evaluate(()=>JSON.stringify(cur.s))
 async function undo(from){await take('scene_undo_edit',{});assert.equal(await capture(),from)}
 await reject('scene_add_object',{kind:'../../local.png'})
 await reject('scene_set_frame',{patch:{width:1}})
 await reject('scene_set_frame',{patch:{width:240.5}})
 await reject('scene_set_frame',{claim_id:'wrong',patch:{width:1200}})
 await reject('scene_set_frame',{revision:revision+1,patch:{width:1200}})
 let a=await take('scene_set_frame',{patch:{width:1200,heightPx:800,floating:true,transparent:true}})
 assert.equal(a.width,1200); assert.equal(a.height,800);assert.deepEqual(a.frame,{floating:true,transparent:true});await undo(before)
 a=await take('scene_add_object',{kind:'can'});assert.equal(a.items.at(-1).kind,'can');assert.equal(a.itemCount,2)
 const two=await capture()
 a=await take('scene_duplicate_object',{item:2});assert.equal(a.itemCount,3);await undo(two)
 a=await take('scene_remove_object',{item:1});assert.equal(a.itemCount,1);assert.equal(a.items[0].kind,'can');await undo(two)
 a=await take('scene_set_material',{item:2,patch:{finishMap:'ribs',ribFull:false,ribHeight:62,ribOffset:21,bump:60}})
 assert.equal(a.items[1].material.ribHeight,62);assert.equal(a.items[1].material.ribOffset,21)
 a=await take('scene_set_material',{item:2,patch:{ribFull:true}});assert.equal(a.items[1].material.ribFull,true)
 await reject('scene_set_material',{item:2,patch:{ribOffset:0}});await reject('scene_set_material',{item:2,patch:{ribOffset:120}})
 a=await take('scene_set_light',{patch:{look:'atelier',iblPower:75,slit:65,bounce:22}});assert.equal(a.light.look,'atelier');assert.equal(a.light.bounce,22)
 a=await take('scene_set_object',{item:2,patch:{hidden:true}});assert.equal(a.items.length,1)
 await reject('scene_remove_object',{item:2});await reject('scene_duplicate_object',{item:2})
 const after=await capture();await host.revoke();await reject('scene_add_object',{kind:'box'});assert.equal(await capture(),after)
 assert.equal(appProvider,0)
 console.log('PASS real offline editor and authenticated MCP: 16 discovered tools, job route actual prompt preserved; add/duplicate/remove/undo, frame/floor exact restore, rib rotation/coverage, light params, hidden/stale/wrong-claim/revoke rejected. No cloud/owner data.')
}finally{svc.closeSession();await http.close();await chrome.close();rmSync(scratch,{recursive:true,force:true})
}
