import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,readFile,rm,writeFile,readdir,open} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {existsSync} from 'node:fs'
import {finalFrame,kernelWait,logRendersTo,resumeFinal,shutdownFinal,stopFinal,takeFrame,withoutPaths} from './cycles.mjs'

// Stands in for Blender: starts writing pass 2 before the editor has read pass 1.
const WORKER=`#!${process.execPath}
const fs=require('fs'), dir=process.argv.at(-1)
const say=o=>console.log('MOGUP '+JSON.stringify(o)), at=f=>dir+'/'+f
const shot=JSON.parse(fs.readFileSync(at('shot.json')))
fs.appendFileSync(__dirname+'/starts',process.pid+' '+dir+'\\n')
const start=fs.readFileSync(__dirname+'/starts','utf8').trim().split('\\n').length, falls=start<=shot.falls
// SIGKILL leaves no crash report in macOS.
const fall=()=>process.kill(process.pid,'SIGKILL')
if(shot.live) {
  let left='',n=0
  const ready=()=>{say({ready:true});if(falls && shot.fallsAt==='ready') fall()}
  process.stdin.on('data',text=>{
    if(falls) return fall()
    const lines=(left+text).split('\\n');left=lines.pop()
    for(const line of lines) {
      const file='frame-'+ ++n+'.png'
      fs.writeFileSync(at(file),'start '+start);say({frame:1,file,revision:JSON.parse(line).revision});ready()
    }
  }).on('end',()=>process.exit())
  setTimeout(ready,start>1?300:0)
}
else if(falls) {
  say({device:'Test GPU',deviceInfo:{state:'selected'}})
  if(shot.fallsAt==='frame') {fs.writeFileSync(at('frame-1.png'),'first pass');say({frame:16,file:'frame-1.png',done:false})}
  if(shot.fallsAt==='error') say({error:'Told by Cycles'})
  if(shot.words) console.error(shot.words)
  setTimeout(fall,shot.fallsAt==='late' || shot.fallsAt==='second' && start===2?20000:100)
}
else if(shot.args) say({status:process.argv.slice(2,-1).join(' ')})
else if(shot.slow) {
  say({device:'Test',deviceInfo:{backend:shot.slow,state:'selected'}})
  console.log('Fra: 1 | Loading render kernels (may take a few minutes the first time)')
  setTimeout(()=>say({done:true}),8600)
}
else if(shot.crash) {
  say({device:'Test GPU',deviceInfo:{state:'selected'}})
  console.log("Saved: '"+dir+"/My client/label.png'")
  console.log('Fra:1 Mem:210M | Sample 1/32')
  console.error(shot.crash)
  process.exitCode=11
}
else if(shot.lose) say({frame:16,file:'frame-1.png'})
else {
  fs.writeFileSync(at('frame-1.png'),'first pass')
  fs.writeFileSync(at('result.png'),'half',{mode:0})
  say({frame:16,file:'frame-1.png',done:false})
  setTimeout(()=>{
    fs.chmodSync(at('result.png'),0o600);fs.writeFileSync(at('result.png'),'last pass')
    const left=fs.readdirSync(dir).filter(f=>f.endsWith('.png'))
    say({frame:32,file:'result.png',done:true,left})
  },400)
}
`
async function run(extra={},on=()=>{},onLog=()=>{}) {
  const root=await mkdtemp(join(tmpdir(),'mogup-frames-qa-')), old=process.env.MOGUP_BLENDER
  const events=[], log=[], error=console.error
  let close, starts=[]
  const res={writeHead(){return this},once(_,f){close=f},write(s){events.push(JSON.parse(s));on(events.at(-1),events,close)},end(){}}
  try {
    process.env.MOGUP_BLENDER=join(root,'blender')
    await writeFile(process.env.MOGUP_BLENDER,WORKER,{mode:0o755})
    console.error=(...a)=>{log.push(a.map(String).join(' '));onLog(log.at(-1),close)}
    await finalFrame(res,JSON.stringify({width:12,height:12,samples:32,...extra}))
    starts=(await readFile(join(root,'starts'),'utf8')).trim().split('\n').map(line=>line.split(' '))
    // Nothing outlives the job: neither a process nor its directory.
    for(const [pid,dir] of starts) {
      assert.throws(()=>process.kill(+pid,0),{code:'ESRCH'});assert.ok(!existsSync(dir))
    }
  } finally {
    console.error=error
    if (old===undefined) delete process.env.MOGUP_BLENDER; else process.env.MOGUP_BLENDER=old
    await rm(root,{recursive:true,force:true})
  }
  return {events,log,starts:starts.length}
}
const text=e=>Buffer.from(e.png,'base64').toString()

// A shebang file is not an executable on Windows; the held-file test below runs there.
test('a pass is read while Blender writes the next one',{skip:process.platform==='win32'},async()=>{
  const {events}=await run(), frames=events.filter(e=>e.frame)
  assert.deepEqual(frames.map(text),['first pass','last pass'])
  assert.ok(!events.some(e=>e.error))
  assert.deepEqual(frames[1].left,['result.png'],'a read pass is deleted')
  assert.ok(frames.every(e=>!('file' in e)),'file names stay on this side')
})
test('a long preparation of the graphics card is told once, an ordinary start is not',t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  // Blender 4.5 and Blender 5 print the same words in other lines.
  for(const line of [s=>'Fra:1 Mem:8.24M (Peak 8.42M) | Time:00:00.00 | Mem:0.00M, Peak:0.00M | Scene, ViewLayer | '+s,
    s=>'00:00.183  render           | Fra: 1 | Mem: 0M | '+s]) {
    let told=0
    const wait=kernelWait(()=>told++,8000), say=s=>wait.line(line(s)), loading='Loading render kernels (may take a few minutes the first time)'
    for(let pass=0;pass<4;pass++) {say(loading);t.mock.timers.tick(3000);say('Updating Scene');say('Sample 1/4');t.mock.timers.tick(60000)}
    assert.equal(told,0,'ordinary passes')
    // Metal counts the kernels it has built. A long build of the scene itself is another matter.
    say(loading);say('Updating Scene BVH | Building BVH');t.mock.timers.tick(20000);assert.equal(told,0)
    for(let n=0;n<96;n++) {say(n+' / 96 render kernels loaded (may take a few minutes the first time)');wait.line('MOGUP {}');t.mock.timers.tick(2500)}
    assert.equal(told,1)
    say('Sample 0/4');say(loading);wait.stop();t.mock.timers.tick(60000);assert.equal(told,1,'a finished render says nothing')
  }
})
test('only a graphics card is prepared, a processor is not',{skip:process.platform==='win32'},async()=>{
  const told=async slow=>(await run({slow})).events.filter(e=>e.status==='Loading render kernels').length
  assert.equal(await told('METAL'),1)
  assert.equal(await told('CPU'),0)
})
test('Blender is asked for the progress of the render',{skip:process.platform==='win32'},async()=>{
  const {events}=await run({args:true})
  assert.match(events.find(e=>e.status?.startsWith('-b')).status,/--log render .*--python /)
})
test('the reason of a failed render goes to the log, a plain sentence to the editor',{skip:process.platform==='win32'},async()=>{
  const {events,log}=await run({lose:true})
  assert.equal(events.at(-1).error,'Could not start the local render.')
  assert.match(log.join('\n'),/local render failed.*ENOENT.*frame-1\.png/)
})
test('a crash of Blender: the log has the exit code and the last output, the editor a plain sentence',{skip:process.platform==='win32'},async()=>{
  const {events,log}=await run({crash:'Error in /Users/ann lee/Secret client/a.blend'}), text=log.join('\n')
  assert.match(text,/exit code 11, Test GPU/);assert.match(text,/Sample 1\/32/)
  assert.doesNotMatch(text,/client|ann|label|mogup-pt-/)
  assert.match(events.at(-1).error,/^The render stopped before the picture was ready \(Test GPU\)\. Try again\./)
  assert.doesNotMatch(events.at(-1).error,/memory/)
  const home=await mkdtemp(join(tmpdir(),'mogup-frames-qa-')), file=join(home,'render.log')
  try {
    logRendersTo(file)
    const full=await run({crash:'System is out of GPU and shared host memory'})
    assert.match(full.events.at(-1).error,/not enough memory/)
    assert.match(await readFile(file,'utf8'),/^\d{4}-.*exit code 11[^]*out of GPU and shared host memory/)
  } finally {logRendersTo();await rm(home,{recursive:true,force:true})}
})
const unix={skip:process.platform==='win32'}, errors=events=>events.filter(e=>e.error)
test('Blender killed by a signal before the first frame starts once more, without a word to the person',unix,async()=>{
  const {events,log,starts}=await run({falls:1})
  assert.deepEqual(errors(events),[]);assert.equal(starts,2)
  assert.deepEqual(events.filter(e=>e.frame).map(text),['first pass','last pass'])
  assert.match(log.join('\n'),/signal SIGKILL, Test GPU\. Starting it once more\./)
})
test('the second stop in a row is told, and both are in the log',unix,async()=>{
  const {events,log,starts}=await run({falls:9}), stops=log.filter(line=>/Blender stopped/.test(line))
  assert.equal(starts,2);assert.equal(errors(events).length,1)
  assert.match(events.at(-1).error,/^The render stopped before the picture was ready \(Test GPU\)\. Try again\./)
  assert.equal(events.at(-1).damaged,false)
  assert.deepEqual(stops.map(line=>/once more/.test(line)),[true,false])
})
test('no second start after a frame, a told error, a lack of memory or an ordinary exit',unix,async()=>{
  for(const [shot,error] of [[{falls:1,fallsAt:'frame'},/^The render stopped/],[{falls:1,fallsAt:'error'},/^Told by Cycles$/],
    [{falls:1,words:'System is out of GPU and shared host memory'},/not enough memory/],[{crash:'Error'},/^The render stopped/]]) {
    const {events,log,starts}=await run(shot)
    assert.equal(starts,1);assert.equal(errors(events).length,1);assert.match(errors(events)[0].error,error)
    assert.doesNotMatch(log.join('\n'),/once more/)
  }
})
test('a cancelled render does not start again, whenever it is cancelled',unix,async()=>{
  for(const cancel of [close=>close(),stopFinal,shutdownFinal]) try {
    const selected=n=>(e,events,close)=>{if(e.deviceInfo && events.filter(e=>e.deviceInfo).length===n) cancel(close)}
    const before=await run({falls:9,fallsAt:'late'},selected(1))
    assert.equal(before.starts,1);assert.deepEqual(errors(before.events),[])
    resumeFinal()
    const between=await run({falls:9},undefined,(line,close)=>{if(/once more/.test(line)) cancel(close)})
    assert.equal(between.starts,1);assert.deepEqual(errors(between.events),[])
    resumeFinal()
    const during=await run({falls:9,fallsAt:'second'},selected(2))
    assert.equal(during.starts,2);assert.deepEqual(errors(during.events),[])
  } finally {resumeFinal()}
})
test('the live view goes on with the new process: a turn sent before, during and after the restart',unix,async()=>{
  // The editor sends one pose to a ready worker and then waits for its frame.
  for(const fallsAt of ['pose','ready']) {
    const replies=[]
    const pose=revision=>finalFrame({writeHead(status){replies.push(status);return this},end(){}},JSON.stringify({live:'view',pose:{revision}}))
    const {events,starts}=await run({live:'view',falls:1,fallsAt},(e,events,close)=>{
      const frames=events.filter(e=>e.frame).length, preparing=events.filter(e=>e.status==='Preparing Cycles').length
      if(fallsAt==='pose' && e.ready && !frames) pose(1)
      if(fallsAt==='ready' && e.status && preparing===2) pose(1)
      if(e.ready && frames===1) pose(2)
      if(frames===2) close()
    })
    assert.equal(starts,2);assert.deepEqual(errors(events),[]);assert.deepEqual(replies,[204,204])
    assert.equal(events.slice(0,events.findIndex(e=>e.frame)).filter(e=>e.ready).length,1,'one ready for one pose')
    assert.deepEqual(events.filter(e=>e.frame).map(e=>[e.revision,text(e)]),[[1,'start 2'],[2,'start 2']])
  }
})
test('no path of a person stays in a log line',()=>{
  for(const line of ["Saved: 'C:\\Users\\Ann Lee\\a.png'",'File "D:/Work/Client/x.py", line 4','read \\\\nas\\Client\\a.png','open /Volumes/Client disk/a.png','(/home/ann/Client)','file:///Users/ann/Client'])
    assert.doesNotMatch(withoutPaths(line),/Ann|Client|nas/i,line)
  for(const line of ['Fra:1 Mem:210M | Time:00:01.20 | Sample 1/32','OptiX error OPTIX_ERROR_X in optixLaunch(a / b)'])assert.equal(withoutPaths(line),line)
})
test('the next pass held open does not block the finished one, nor does a failed delete',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'mogup-frames-qa-'));let next,warning=''
  try {
    await writeFile(join(dir,'frame-1.png'),'one');await writeFile(join(dir,'frame-3.png'),'three')
    next=await open(join(dir,'frame-2.png'),'w');await next.write('half')
    assert.equal(Buffer.from(await takeFrame(dir,'frame-1.png'),'base64').toString(),'one')
    assert.deepEqual((await readdir(dir)).sort(),['frame-2.png','frame-3.png'])
    const png=await takeFrame(dir,'frame-3.png',async()=>{throw Object.assign(Error('held'),{code:'EPERM'})},m=>{warning=m})
    assert.equal(Buffer.from(png,'base64').toString(),'three');assert.match(warning,/EPERM/)
  } finally {await next?.close();await rm(dir,{recursive:true,force:true})}
})
