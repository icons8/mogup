import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,readFile,rm,writeFile,readdir,open} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {finalFrame,logRendersTo,takeFrame,withoutPaths} from './cycles.mjs'

// Stands in for Blender: starts writing pass 2 before the editor has read pass 1.
const WORKER=`#!${process.execPath}
const fs=require('fs'), dir=process.argv.at(-1)
const say=o=>console.log('MOGUP '+JSON.stringify(o)), at=f=>dir+'/'+f
const shot=JSON.parse(fs.readFileSync(at('shot.json')))
if(shot.crash) {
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
async function run(extra={}) {
  const root=await mkdtemp(join(tmpdir(),'mogup-frames-qa-')), old=process.env.MOGUP_BLENDER
  const events=[], log=[], error=console.error
  const res={writeHead(){return this},once(){},write(s){events.push(JSON.parse(s))},end(){}}
  try {
    process.env.MOGUP_BLENDER=join(root,'blender')
    await writeFile(process.env.MOGUP_BLENDER,WORKER,{mode:0o755})
    console.error=(...a)=>log.push(a.map(String).join(' '))
    await finalFrame(res,JSON.stringify({width:12,height:12,samples:32,...extra}))
  } finally {
    console.error=error
    if (old===undefined) delete process.env.MOGUP_BLENDER; else process.env.MOGUP_BLENDER=old
    await rm(root,{recursive:true,force:true})
  }
  return {events,log}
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
