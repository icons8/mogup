// Offscreen reference app, no existing Mogup profile, sockets, Codex or browser.
const {app,BrowserWindow}=require('electron')
const fs=require('node:fs'),path=require('node:path'),{pathToFileURL}=require('node:url'),os=require('node:os'),{randomUUID,createHash}=require('node:crypto'),assert=require('node:assert/strict')
const asar=path.resolve(process.env.MOGUP_TEST_ASAR),out=path.resolve(process.env.MOGUP_TEST_OUT)
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'mogup-exact-viewport-'));fs.mkdirSync(out,{recursive:true})
app.setPath('userData',profile);if(process.platform==='darwin')app.setActivationPolicy('prohibited')
let server,win
app.whenReady().then(async()=>{
 const mod=fn=>import(pathToFileURL(path.join(asar,fn)).href)
 const {studioServer}=await mod('server.mjs'),render=await mod('cycles.mjs');const key=randomUUID()
 let refuse=false
 server=studioServer({},fetch,null,{state:'absent',finalFrame:(res,d)=>refuse?res.writeHead(503).end('QA: renderer offline'):render.finalFrame(res,d)},[],key)
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port
 win=new BrowserWindow({width:1080,height:760,show:false,webPreferences:{offscreen:true,sandbox:true,nodeIntegration:false,contextIsolation:true,backgroundThrottling:false}})
 win.webContents.session.webRequest.onBeforeRequest((d,g)=>g({cancel:!d.url.startsWith(origin+'/')&&!d.url.startsWith('blob:')&&!d.url.startsWith('data:')}))
 win.webContents.session.webRequest.onBeforeSendHeaders({urls:[origin+'/*']},(d,done)=>{d.requestHeaders['X-Mogup-Desktop']=key;done({requestHeaders:d.requestHeaders})})
 await win.loadURL(origin);const ev=js=>win.webContents.executeJavaScript(js)
 const wait=async(js,ms=100000)=>{const start=Date.now();while(!await ev(js)){if(Date.now()-start>ms)throw Error('Timed out: '+js+' '+await ev("$('#rtSetup').textContent"));await new Promise(r=>setTimeout(r,80))}}
 const save=(name,data)=>fs.writeFileSync(path.join(out,name),Buffer.from(data.split(',')[1],'base64'))
 await ev('window.studioStarted')
 const ready="rtFrames[rtMode]?.done && photo.dataset.frameState==='current'"
 await ev("setRT('');viewQuality='eco';{const shot=copy(sets.find(s=>s.name==='Notebook set'));shot.w=480;shot.h=360;beginProject(shot);draw()}")
 const source=await ev('JSON.stringify(cur.s)');save('native-3D.png',await ev('photo.toDataURL()'))
 const receipts=[]
 for(const mode of ['simple','cycles']){
  await ev("document.querySelector('[data-do=\"rt:"+mode+"\"]').click()");await wait(ready)
  const p=await ev("({screen:photo.toDataURL(),renderer:photo.dataset.renderer,raw:rtFrames[rtMode].img.src,backend:rtPresented.backend,spp:rtPresented.frame,device:rtPresented.device,stamp:rtPresented.stamp===JSON.stringify(cur.s)})")
  save('native-'+mode+'.png',p.screen);save('native-'+mode+'-worker.png',p.raw)
  assert.equal(p.screen,p.raw,'solid studio viewport pixels must come from the rendered worker frame');assert.equal(p.renderer,'cycles');assert.equal(p.stamp,true);assert.equal(source,await ev('JSON.stringify(cur.s)'))
  receipts.push({mode,backend:p.backend,spp:p.spp,device:p.device,sceneExact:true})
 }
 // Trigger a real DOM orbit: latest camera stamp must stay render-provenanced.
 const rect=await ev("(()=>{let r=photo.getBoundingClientRect();return {x:Math.round(r.x+r.width*.45),y:Math.round(r.y+r.height*.45)}})()")
 win.webContents.sendInputEvent({type:'mouseDown',x:rect.x,y:rect.y,button:'right',clickCount:1})
 win.webContents.sendInputEvent({type:'mouseMove',x:rect.x+47,y:rect.y+14,movementX:47,movementY:14,modifiers:['rightButtonDown']})
 win.webContents.sendInputEvent({type:'mouseUp',x:rect.x+47,y:rect.y+14,button:'right',clickCount:1})
 await wait(ready+" && JSON.stringify(cur.s)!=="+JSON.stringify(source));save('native-rotated.png',await ev('photo.toDataURL()'))
 const dup=await ev("(()=>{const old=cur;run('copy:'+project.frames.indexOf(cur));return old!==cur})()")
 assert.ok(dup);await wait(ready+" && rtPresented.owner===cur && rtFrames.owner===cur")
 // Explicit worker loss never shows Filament under a Cycles device badge.
 refuse=true;await ev("setRT('simple');draw()");await wait("rtFrames.failed==='simple'")
 assert.equal(await ev('photo.dataset.renderer'),'studio');assert.equal(await ev("$('#rtSetup').textContent.includes('QA: renderer offline')"),true)
 refuse=false;await ev("document.querySelector('[data-do=\"rt:simple\"]').click()");await wait(ready)
 fs.writeFileSync(path.join(out,'packaged-receipt.json'),JSON.stringify({versions:process.versions.electron+'/'+process.versions.chrome,asar: createHash('sha256').update(require('original-fs').readFileSync(asar)).digest('hex'),receipts,duplicateReloaded:true,orbit:true,refusalHonest:true,retryReady:true},null,2))
 await ev("setRT('');draw()");await render.shutdownFinal();win.destroy();server.close();console.log('PASS packed native');app.exit(0)
}).catch(e=>{console.error(e);app.exit(1)})
