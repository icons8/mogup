import assert from 'node:assert/strict'
import test from 'node:test'
import vm from 'node:vm'
import {readFile} from 'node:fs/promises'
import {once} from 'node:events'
import {privateTrialServer} from '../private-trial-server.mjs'
import {finalFrame} from './cycles.mjs'
const read=f=>readFile(new URL('../'+f,import.meta.url),'utf8')
const [settings,final,words]=await Promise.all([read('settings.js'),read('final.js'),read('i18n/en.js')])
const settle=()=>new Promise(r=>setTimeout(r,15))

// The real viewport code against a scripted worker: the test says when a pass ends.
function viewport(mode='cycles',reply) {
  const nodes={}, workers=[], toasts=[]
  let size=8
  // The status card is written as HTML: the test reads the words a person sees.
  const node=()=>({dataset:{},set innerHTML(html){this.html=html;this.textContent=html.replace(/<[^>]*>/g,' ')},get innerText(){return this.textContent},
    classList:{add(){},toggle(){},contains:()=>false},setAttribute(){},removeAttribute(){},addEventListener(){},
    width:8,height:8,getContext:()=>({save(){},restore(){},drawImage(){js('painted++')},fillRect(){js('painted++')}})})
  const $=s=>nodes[s]??=node()
  const c=vm.createContext({navigator:{platform:'MacIntel',userAgent:'Electron/45'},
    document:{querySelector:$,querySelectorAll:()=>[],body:node(),addEventListener(){}},
    window:{},services:{},page:'editor',esc:x=>x,icon:()=>'',btn:(_,label)=>label,localStorage:{getItem:()=>null,setItem(){}},
    TextDecoderStream,AbortController,crypto,clearTimeout,setTimeout:()=>0,$,photo:$('#photo'),
    Image:class{naturalWidth=size;naturalHeight=size;async decode(){}},
    fetch:async(_,req)=>{
      if(reply) return reply()
      const body=JSON.parse(req.body)
      if(body.pose){workers.at(-1).poses.push(body.pose);return new Response('{}')}
      let out
      const w={poses:[],aborted:false,say:m=>out.enqueue(new TextEncoder().encode(JSON.stringify(m)+'\n'))}
      const stream=new ReadableStream({start:s=>{out=s}})
      req.signal.addEventListener('abort',()=>{w.aborted=true;out.error(req.signal.reason)})
      workers.push(w)
      return new Response(stream)
    }})
  const js=s=>vm.runInContext(s,c)
  c.toast=m=>toasts.push(m)
  c.addLanguage=(_,{messages})=>{c.tr=(k,values={})=>messages[k].replace(/\{(\w+)\}/g,(_,name)=>values[name])}
  js(words);js(settings);js(final)
  js(`var painted=0,cur={s:{w:8,h:8,angle:0,color:'red',items:[]}},dlg={open:false},models=[],camera={matrixWorld:{elements:[]}}
    activeTreatment=()=>null;backEditing=()=>false;studioSettings=()=>({stripe:0});lightPreset=()=>({});receiverFloorY=()=>0
    finalScene=()=>({width:8,height:8,alpha:true});materialFallbackText=()=>'';cyclesMaterialFallbacks=()=>[];fontJobs=()=>[]
    setRT('${mode}');drawRT(false)`)
  const pass=async(w,over={})=>{
    const pose=w.poses.at(-1), total=mode==='simple'?8:32, done=pose.samples===total
    size=pose.renderScale===50?4:8
    w.say({frame:pose.samples,done,denoised:done,png:'AA==',pixelWidth:8,pixelHeight:8,revision:pose.revision,device:'GPU',
      deviceInfo:{policy:'auto',backend:'METAL',engine:'CYCLES',state:'rendered',fallback:null},...over})
    await settle()
    w.say({ready:true});await settle()
  }
  return {js,workers,toasts,pass,status:()=>nodes['#rtSetup'].textContent,html:()=>nodes['#rtSetup'].html}
}
const counts=w=>w.poses.map(p=>p.samples)
test('a frame over a photo asks Cycles to catch the shadow, a transparent one does not',async()=>{
  let sent
  const v=viewport('cycles',()=>new Response('{}',{status:500}))
  v.js('var posted;{const send=fetch;fetch=(url,req)=>{posted=req.body;return send(url,req)}}')
  const display={exposureEV:0,cyclesView:'Khronos PBR Neutral'}
  for(const [frame,want] of [[{alpha:false,plate:'AA==',display},true],[{alpha:false,plate:'AA==',display:{...display,exposureEV:1}},true],
    [{alpha:false,display},true],[{alpha:true,display},false],[{alpha:true,plate:'AA==',display},false]]) {
    await assert.rejects(v.js(`renderCycles(${JSON.stringify(frame)},new AbortController().signal)`))
    sent=JSON.parse(v.js('posted'))
    assert.equal(sent.flatPlate,want,JSON.stringify(frame))
    assert.equal(sent.plate,frame.plate)
  }
  // Blender: only a floor the camera sees catches the shadow.
  assert.match(await read('pilot/cycles.py'),/floor\.visible_camera=not s\['alpha'\] and bool\(s\.get\('flatPlate'\) or not s\.get\('plate'\)\)/)
})
test('a dark dot on the outline takes the color beside it, the shadow and a dark edge stay',()=>{
  const v=viewport()
  const clean=row=>JSON.parse(v.js(`{const d=new Uint8ClampedArray(${JSON.stringify(row.flat())});cleanOutline(d,${row.length},1);JSON.stringify([...d])}`))
  const solid=[200,180,160,255], none=[0,0,0,0], at=(d,i)=>d.slice(i*4,i*4+4)
  // On a clean backdrop the dot becomes the color of the object with the same coverage.
  const dot=clean([solid,[4,4,4,32],none])
  assert.deepEqual(at(dot,1),[200,180,160,32])
  assert.deepEqual([at(dot,0),at(dot,2)],[solid,none])
  // In a light shadow only the covered part gets the color, so the shadow is as strong as before.
  const lit=at(clean([solid,[4,4,4,64],[0,0,0,32]]),1)
  assert.ok(lit[0]>80 && lit[0]<130 && lit[3]===64,String(lit))
  for(const row of [[[10,10,10,255],[30,30,30,128],none],[solid,[4,4,4,200],[0,0,0,150]],[solid,[0,0,0,90],none],[none,[4,4,4,32],none]])
    assert.deepEqual(clean(row),row.flat())
})
async function started(mode,reply){const v=viewport(mode,reply);await settle();v.workers[0]?.say({ready:true});await settle();return v}

for(const [mode,ladder] of [['cycles',[1,4,16,32]],['simple',[1,4,8]]])test(mode+': noise first, samples grow, the last pass finishes the picture',async()=>{
  const v=await started(mode), w=v.workers[0]
  let shown=0
  for(const n of ladder) {
    assert.equal(counts(w).at(-1),n)
    w.say({status:'Loading render kernels (may take a few minutes the first time)'});await settle()
    assert.equal(v.status().includes('first start'),n!==ladder.at(-1))
    w.say({status:'Sample 1/'+n});await settle()
    assert.match(v.status(),new RegExp('\\b'+Math.max(1,shown)+' of '+ladder.at(-1)+' samples'),'the count never goes back')
    assert.equal(v.status().includes('Denoising'),n===ladder.at(-1))
    await v.pass(w)
    shown=n
    assert.match(v.status(),new RegExp('\\b'+n+' of '+ladder.at(-1)+' samples'))
    assert.equal(v.js('rtPresented.done'),n===ladder.at(-1))
  }
  assert.deepEqual(counts(w),ladder)
  assert.equal(v.workers.length,1)
  assert.equal(v.js('rtPresented.denoised'),true)
})
test('a camera turn between passes starts again from one sample in the same worker',async()=>{
  const v=await started(), w=v.workers[0]
  await v.pass(w);await v.pass(w)
  assert.equal(counts(w).at(-1),16)
  v.js('cur.s.angle=20;drawRT(false)')
  await v.pass(w,{revision:1})
  assert.equal(counts(w).at(-1),1)
  assert.equal(v.js('rtPresented.frame'),4,'the late frame of the old camera is dropped')
  assert.equal(v.workers.length,1);assert.equal(w.aborted,false)
})
test('the first pass of a camera is half size, the next ones are full size',async()=>{
  const v=await started(), w=v.workers[0]
  for(let i=0;i<4;i++)await v.pass(w)
  assert.deepEqual(w.poses.map(p=>p.renderScale),[50,100,100,100])
})
test('a camera turn during a last pass that ends sooner than a new start keeps the worker',async()=>{
  const v=await started(), w=v.workers[0]
  for(let i=0;i<3;i++)await v.pass(w)
  v.js('rtJob.passMs=1000;rtRestart=9000;cur.s.angle=20;drawRT(false)');await settle()
  assert.equal(w.aborted,false);assert.equal(v.js('photo.dataset.frameState'),'pending')
  await v.pass(w)
  assert.equal(v.js('photo.dataset.frameState'),'pending','the finished old camera is not shown')
  assert.equal(counts(w).at(-1),1);assert.equal(v.workers.length,1)
})
test('a camera turn during a last pass longer than a new start stops it and starts again',async()=>{
  const v=await started(), w=v.workers[0]
  for(let i=0;i<3;i++)await v.pass(w)
  assert.equal(counts(w).at(-1),32)
  v.js('rtJob.passMs=9000;rtRestart=1000')
  v.js('cur.s.angle=20;drawRT(false)');await settle()
  assert.equal(w.aborted,true);assert.equal(v.workers.length,2)
  v.workers[1].say({ready:true});await settle()
  assert.deepEqual(counts(v.workers[1]),[1])
})
test('a scene edit stops the old render at any stage',async()=>{
  const v=await started(), w=v.workers[0]
  await v.pass(w)
  v.js("cur.s.color='blue';drawRT(false)");await settle()
  assert.equal(w.aborted,true);assert.equal(v.workers.length,2)
})
test('while the camera moves the ordinary view stays, and the worker gets only the camera of the stop',async()=>{
  const v=await started(), w=v.workers[0]
  const painted=()=>v.js('painted')
  await v.pass(w)
  assert.equal(v.js('photo.dataset.frameState'),'current')
  const before=painted()
  for(const angle of [5,9,14])v.js(`cur.s.angle=${angle};drawRT(true)`)
  assert.equal(v.js('photo.dataset.frameState'),'pending')
  await v.pass(w)
  assert.equal(counts(w).length,2,'no pose of a moving camera is sent')
  assert.equal(painted(),before,'neither the old angle nor a blank covers the 3D view')
  v.js('drawRT(false)');await settle()
  assert.equal(counts(w).length,3);assert.equal(counts(w).at(-1),1)
  await v.pass(w)
  assert.equal(painted(),before+1);assert.equal(v.js('photo.dataset.frameState'),'current')
  assert.equal(v.workers.length,1)
})
test('the canvas is never filled before the first frame, after a failure or after a stop',async()=>{
  const v=await started(), w=v.workers[0]
  assert.equal(v.js('painted'),0);assert.equal(v.js('photo.dataset.renderer'),'studio')
  w.say({error:'Cycles stopped.'});await settle()
  assert.match(v.status(),/Cycles stopped/)
  assert.equal(v.js('painted'),0);assert.equal(v.js('photo.dataset.renderer'),'studio')
})
test('back at the camera of the last picture: it returns at once and nothing is rendered again',async()=>{
  const v=await started(), w=v.workers[0]
  for(let i=0;i<4;i++)await v.pass(w)
  v.js('cur.s.angle=20;drawRT(true)');v.js('cur.s.angle=0;drawRT(false)');await settle()
  assert.equal(v.js('photo.dataset.frameState'),'current');assert.equal(v.js('rtFrames.cycles.frame'),32)
  assert.equal(counts(w).length,4)
})
test('errors are plain sentences, never JSON',async()=>{
  const cases=[[()=>new Response('{"error":"Rendering is turned off in this test copy of Mogup."}',{status:403}),/^Rendering is turned off/],
    [()=>new Response('{}',{status:500}),/^The renderer did not respond\. /],
    [()=>new Response('',{status:500}),/^The renderer did not respond\. /],
    [()=>{throw TypeError('Failed to fetch')},/connection/i]]
  for(const [reply,want] of cases) {
    const v=await started('cycles',reply)
    assert.match(v.js('rtFrames.error'),want)
    assert.ok(v.status().includes(v.js('rtFrames.error')));assert.doesNotMatch(v.status(),/[{}]/)
  }
})
test('without Blender the card links to its download, any other failure does not',async()=>{
  const old=process.env.MOGUP_BLENDER, sent={}
  process.env.MOGUP_BLENDER=new URL('no-blender-here',import.meta.url).pathname
  try {
    await finalFrame({writeHead(status,headers){Object.assign(sent,{status,headers});return this},end(text){sent.text=text}},
      JSON.stringify({width:8,height:8,samples:32}))
  } finally {if(old===undefined) delete process.env.MOGUP_BLENDER; else process.env.MOGUP_BLENDER=old}
  assert.equal(sent.status,503)
  const link=/<a href="https:\/\/download\.blender\.org\/release\/Blender4\.5\/" target="_blank"[^>]*>Download Blender 4\.5<\/a>/
  for(const mode of ['simple','cycles']) {
    const v=await started(mode,()=>new Response(sent.text,sent))
    assert.ok(v.status().includes(sent.text));assert.match(v.status(),/Try again/);assert.match(v.html(),link)
  }
  // The same words without the sign from the server, and another reason with the same status.
  for(const text of [sent.text,'The editor is closing.']) {
    const v=await started('cycles',()=>new Response(text,{status:503}))
    assert.match(v.status(),/Try again/);assert.doesNotMatch(v.html(),/<a /)
  }
})
test('a test copy without a renderer says that its rendering is off',async()=>{
  const key=crypto.randomUUID(), server=privateTrialServer({version:'fixture',key})
  server.listen(0,'127.0.0.1');await once(server,'listening')
  try {
    const origin='http://127.0.0.1:'+server.address().port
    const res=await fetch(origin+'/render/final',{method:'POST',headers:{'x-mogup-desktop':key,origin,'content-type':'application/json'},body:'{}'})
    assert.equal(res.status,403)
    assert.deepEqual(await res.json(),{error:'Rendering is turned off in this test copy of Mogup.'})
  } finally {server.close();await once(server,'close')}
})

test('a test copy with a renderer passes it only a signed request',async()=>{
  const key=crypto.randomUUID(), seen=[]
  const server=privateTrialServer({version:'fixture',key,finalFrame:async(res,data)=>{seen.push(String(data));res.writeHead(200).end('{"done":true}\n')}})
  server.listen(0,'127.0.0.1');await once(server,'listening')
  try {
    const origin='http://127.0.0.1:'+server.address().port, headers={'x-mogup-desktop':key,origin,'content-type':'application/json'}
    const post=(path,over={})=>fetch(origin+path,{method:'POST',headers:{...headers,...over},body:'{"samples":8}'})
    const res=await post('/render/final')
    assert.equal(res.status,200);assert.equal(await res.text(),'{"done":true}\n')
    assert.equal((await post('/render/final',{'x-mogup-desktop':'x'})).status,403)
    assert.equal((await post('/render/final',{'content-type':'text/plain'})).status,415)
    for(const path of ['/agent','/login','/connections','/hdri'])assert.equal((await post(path)).status,403,path)
    assert.deepEqual(seen,['{"samples":8}'])
  } finally {server.close();await once(server,'close')}
})
