// Offline local fixture. Real app UI and real MCP HTTP; fake owner/device and image bytes.
import assert from 'node:assert/strict'
import {randomUUID,createHash} from 'node:crypto'
import {createPrivateHTTP} from '../dot-runtime/dot-v3-http.mjs'
import {createDotService} from '../dot-runtime/dot-v3-service.mjs'
import {createSceneHost} from '../dot-runtime/scene-mcp-host.mjs'
import {files,mime,readStaticAsset} from '../server/static-assets.mjs'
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
   if(op==='status')return {ok:true,value:{...svc.localStatus(),activeFrameConsent:true}}
   if(op==='submit'){const job=await svc.submit({prompt:a[0],visit:a[1],imageRequestId:a[2]||null,imageBackend:a[2]?(a[3]==='app'?'mogup_chatgpt_image':'dot_gpt_image'):null});await svc.deliverPending(job.id);submitted=job.id;return {ok:true,value:job}}
   if(op==='job')return {ok:true,value:svc.localJob(a[0])}
   if(op==='cancel')return {ok:true,value:svc.cancel(a[0])}
   return {ok:false,error:'UNAVAILABLE'}
 })
 await page.addInitScript(()=>{window.mogupLocalScene={listen:f=>window.fixtureScene=f};window.mogupDot=Object.fromEntries(['status','submit','job','cancel'].map(k=>[k,(...a)=>fixtureControl([k,...a])]))})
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
 const no=await start('Generate a white studio background')
 assert.equal(no.j.image_tool,'scene_image_exchange');assert.equal(no.j.image_backend,'dot_gpt_image')
 const ex=(b,fields)=>call('scene_image_exchange',{...b,...fields})
 const g=await ex(no.b,{phase:'guide'});assert.equal(g.result.content[1].mimeType,'image/jpeg');assert.equal(value(g).target,'background')
 const quota='GPT Image: the quota is used up. The frame is not changed.'
 assert.equal((await finishJob(no.b,no.b.revision,'no_change',quota)).editCount,0);await waitReply(quota)
 assert.equal(await page.evaluate(()=>JSON.stringify(cur.s)),before)
 const {b}=await start('Generate a sticker with a white star')
 assert.equal(value(await ex(b,{phase:'guide'})).target,'decal')
 assert.ok((await ex(b,{phase:'guide',url:'https://invalid.invalid'})).error)
 // Nonpersonal procedural PNG only, intentionally large enough for multiple chunks.
 const png=Buffer.from(await page.evaluate(()=>{const c=document.createElement('canvas');c.width=c.height=256;const ctx=c.getContext('2d');const i=ctx.createImageData(256,256);let k=5;for(let n=0;n<i.data.length;n+=4){k=(1664525*k+1013904223)>>>0;i.data[n]=193+(k>>24&31);i.data[n+1]=70+(k>>16&31);i.data[n+2]=41;i.data[n+3]=255}ctx.putImageData(i,0,0);ctx.fillStyle='white';ctx.fillRect(118,40,20,176);ctx.fillRect(40,118,176,20);return c.toDataURL('image/png').split(',')[1]}),'base64')
 assert(png.length>32766)
 const meta={size:png.length,sha256:createHash('sha256').update(png).digest('hex'),mime:'image/png'}
 let part=0
 for(let o=0;o<png.length;o+=32766,part++){
    const data=png.subarray(o,o+32766).toString('base64'),pkt={phase:'part',...meta,part,data}
    if(!o){const skip=await ex(b,{...pkt,part:1});assert(skip.error||skip.result?.isError)}
    const rec=value(await ex(b,pkt));assert.equal(rec.received,Math.min(o+32766,png.length))
    if(!o)assert.equal(value(await ex(b,pkt)).received,rec.received)
 }
 let v;for(let n=0;n<50;n++){v=value(await ex(b,{phase:'finish'}));if(v.generation==='applied')break;await page.waitForTimeout(80)}
 assert.equal(v.generation,'applied');assert.equal(v.revision,b.revision+1);assert.equal(value(await ex(b,{phase:'finish'})).revision,v.revision)
 const done='The artwork is added.';assert.equal((await finishJob(b,v.revision,'edited',done)).editCount,1);await waitReply(done)
 if(process.env.QA_SCREEN_DIR)await page.screenshot({path:process.env.QA_SCREEN_DIR+'/hosted-after.png'})
 assert.notEqual(await page.evaluate(()=>JSON.stringify(cur.s)),before)
 const undo=await start('Undo the latest change')
 assert(!undo.j.image_request_id)
 const undone=value(await call('scene_undo_edit',undo.b));assert.equal(await page.evaluate(()=>JSON.stringify(cur.s)),before)
 await finishJob(undo.b,undone.revision,'edited','Undone');await waitReply('Undone')
 // A late upload cannot repaint an owner-edited frame. JPEG is accepted for
 // staging; revoke the shared frame before any commit, then preserve local edit.
 const late=await start('Generate a new background');value(await ex(late.b,{phase:'guide'}))
 const jpg=Buffer.from(await page.evaluate(()=>{const c=document.createElement('canvas');c.width=16;c.height=16;return c.toDataURL('image/jpeg').split(',')[1]}),'base64')
 assert.equal(value(await ex(late.b,{phase:'part',part:0,size:jpg.length,sha256:createHash('sha256').update(jpg).digest('hex'),mime:'image/jpeg',data:jpg.toString('base64')})).received,jpg.length)
 await page.evaluate(()=>change(s=>s.angle+=11));const changed=await page.evaluate(()=>JSON.stringify(cur.s))
 const stale=await ex(late.b,{phase:'finish'});assert(stale.error||stale.result.isError)
 await host.revoke();const revoked=await ex(late.b,{phase:'finish'});assert(revoked.error||revoked.result.isError)
 svc.cancel(late.b.job_id);assert.equal(await page.evaluate(()=>JSON.stringify(cur.s)),changed)
 assert.equal(appProvider,0);assert.equal(await page.evaluate(()=>connections[modelIndex].provider),'dot')
 await page.waitForFunction(()=>!thread().at(-1)?.waiting)
 // This is a separately submitted request, never automatic quota failover. Dot
 // remains selected. Only a provider explicitly connected to this fixture exists.
 await page.evaluate(()=>loadModels({codex:'ready',selected:'dot',providers:[{id:'codex',name:'fixture app',models:['fixture'],imageGeneration:true}]}))
 const alt=await start('Generate a background with the Mogup image generator')
 assert.equal(alt.j.image_tool,'scene_generate_image');assert.equal(alt.j.image_backend,'mogup_chatgpt_image')
 assert.equal((await ex(alt.b,{phase:'guide'})).error.message,'IMAGE_BACKEND_NOT_AUTHORIZED')
 let altResult;for(let i=0;i<30;i++){altResult=await call('scene_generate_image',alt.b);if(altResult.result?.isError)break;await page.waitForTimeout(80)}
 assert.equal(altResult.result.content[0].text,'IMAGE_QUOTA')
 await finishJob(alt.b,alt.b.revision,'no_change','The quota of the Mogup generator is used up.');await waitReply('The quota of the Mogup generator is used up.')
 assert.equal(appProvider,1);assert.equal(await page.evaluate(()=>connections[modelIndex].provider),'dot')
 assert.equal(await page.evaluate(()=>JSON.stringify(cur.s)),changed)
 console.log('PASS: explicit alternative used its own fixture provider once without changing Dot, 429 no-change; no automatic provider failover.')
 console.log('PASS: real visible browser composer + strict owner-job HTTP/scene bridge, synthetic image actor: guide→'+part+' real MCP parts→one commit→visible result→new job undo. Quota→no_change/no fallback, actual model remained Dot; no external network.')
}finally{svc.closeSession();await http.close();await chrome.close()}
