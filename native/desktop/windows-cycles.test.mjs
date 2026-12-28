import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, writeFile, rm, readdir, mkdir, truncate, readFile, rename, utimes } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { pathToFileURL } from 'node:url'
import { execFileSync } from 'node:child_process'
import { installCycles, windowsCycles, stopInstall } from '../../pilot/windows-cycles.mjs'

async function directory(t) {
  const dir=await mkdtemp(join(tmpdir(),'Mogup RT Épreuve-'))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  return dir
}

test('installed Cycles is reused offline',async t=>{
  const dir=await directory(t)
  const exe=join(dir,'4.5.18','blender.exe')
  await mkdir(join(dir,'4.5.18'))
  await writeFile(exe,'fixture')
  const fail=()=>assert.fail('Unexpected download')
  assert.equal(await installCycles(dir,fail,new AbortController().signal,fail),exe)
})

test('even a correct size cannot bypass the pinned SHA-256 or trigger unpacking',async t=>{
  const dir=await directory(t)
  const hosts=[]
  const fake=async(tool,args,{cwd,windowsHide})=>{
    assert.ok(tool.endsWith('curl.exe') && windowsHide)
    const url=new URL(args.at(-1))
    assert.equal(url.protocol,'https:')
    hosts.push(url.host)
    if(hosts.length===1) throw Error('offline')
    const zip=join(cwd,'rt.zip')
    await writeFile(zip,'wrong content')
    await truncate(zip,Number(args[args.indexOf('--max-filesize')+1]))
  }
  await assert.rejects(installCycles(dir,()=>{},new AbortController().signal,fake),/Blender/)
  assert.deepEqual(hosts,['download.blender.org','mirror.blender.org'])
  assert.deepEqual(await readdir(dir),[])
})

test('cancelled transfer leaves no executable or partial archive',async t=>{
  const dir=await directory(t)
  const cancel=new AbortController()
  const fake=async(tool,args,{cwd,signal})=>{
    await writeFile(join(cwd,'rt.zip'),'partial')
    cancel.abort()
    signal.throwIfAborted()
  }
  await assert.rejects(installCycles(dir,()=>{},cancel.signal,fake),{name:'AbortError'})
  assert.deepEqual(await readdir(dir),[])
})

test('a folder left by a forced end is removed, a download of another Mogup and other files stay',async t=>{
  const dir=await directory(t), old=new Date(Date.now()-2*3600000)
  await mkdir(join(dir,'4.5.18'));await writeFile(join(dir,'4.5.18','blender.exe'),'fixture')
  for(const name of ['p-dead01','p-live01','p-notes and more']) {
    await mkdir(join(dir,name,'app'),{recursive:true});await writeFile(join(dir,name,'rt.zip'),'part')
    for(const path of [...(name==='p-live01'?[]:['rt.zip']),'app','.']) await utimes(join(dir,name,path),old,old)
  }
  // An ordinary file with such a name is not ours.
  await writeFile(join(dir,'p-report'),'text');await utimes(join(dir,'p-report'),old,old)
  const go=()=>installCycles(dir,()=>{},new AbortController().signal,()=>assert.fail('Unexpected download'))
  await go()
  assert.deepEqual((await readdir(dir)).sort(),['4.5.18','p-live01','p-notes and more','p-report'])
})
// The real archive is not here: its size and hash are replaced in a copy of the module.
async function withArchive(dir) {
  const {createHash}=await import('node:crypto'), file=join(dir,'windows-cycles.mjs')
  const code=await readFile(new URL('../../pilot/windows-cycles.mjs',import.meta.url),'utf8')
  await writeFile(file,code.replace('bytes=398359975','bytes=3').replace(/sha256='\w+'/,"sha256='"+createHash('sha256').update('zip').digest('hex')+"'"))
  const execute=async(tool,args,{cwd})=>tool.endsWith('curl.exe') ? writeFile(join(cwd,'rt.zip'),'zip') : writeFile(join(cwd,'app/blender.exe'),'new')
  return {...await import(pathToFileURL(file)),execute}
}
test('a damaged copy is replaced on request, and one without blender.exe always',async t=>{
  const dir=await directory(t), {installCycles,execute}=await withArchive(await directory(t))
  const dest=join(dir,'4.5.18'), exe=join(dest,'blender.exe'), go=again=>installCycles(dir,()=>{},new AbortController().signal,execute,again)
  await mkdir(dest);await writeFile(join(dest,'leftover.dll'),'old')
  assert.equal(await go(),exe)
  assert.deepEqual([await readdir(dir),await readdir(dest)],[['4.5.18'],['blender.exe']])
  await writeFile(exe,'damaged')
  await go();assert.equal(await readFile(exe,'utf8'),'damaged')
  await go(true);assert.equal(await readFile(exe,'utf8'),'new')
  // Neither a failed download nor a failed replacement takes away what was there.
  const locked=async(from,to)=>{if(to===dest) throw Object.assign(Error('locked'),{code:'EPERM'});await rename(from,to)}
  await assert.rejects(installCycles(dir,()=>{},new AbortController().signal,execute,true,locked),{code:'EPERM'})
  await assert.rejects(installCycles(dir,()=>{},new AbortController().signal,async()=>{throw Error('offline')},true))
  // Another Mogup runs it: said before the download, not after it.
  for(const [code,said] of [['EPERM','BLENDER_IN_USE'],['EBUSY','BLENDER_IN_USE'],['ENOSPC','ENOSPC']])
    await assert.rejects(installCycles(dir,()=>{},new AbortController().signal,()=>assert.fail('Unexpected download'),true,async()=>{throw Object.assign(Error(code),{code})}),{code:said})
  assert.deepEqual([await readdir(dir),await readFile(exe,'utf8')],[['4.5.18'],'new'])
})
// A render with a stand-in for the downloaded Blender, on what looks like Windows.
async function renderWith(t,blender,before='') {
  const dir=await directory(t), dest=join(dir,'Mogup','Cycles','4.5.18')
  await mkdir(dest,{recursive:true})
  await writeFile(join(dest,'blender.exe'),blender,{mode:0o755})
  const code=`Object.defineProperty(process,'platform',{value:'win32'});Object.defineProperty(process,'arch',{value:'x64'});${before}
    const {finalFrame}=await import(${JSON.stringify(new URL('../../pilot/cycles.mjs',import.meta.url).href)}), sent=[]
    await finalFrame({writeHead(){return this},write(text){sent.push(JSON.parse(text))},end(){},once(){}},JSON.stringify({width:8,height:8,samples:8}))
    console.log(JSON.stringify(sent.find(x=>x.error)))`
  return JSON.parse(execFileSync(process.execPath,['--input-type=module','-e',code],
    {encoding:'utf8',stdio:['ignore','pipe','ignore'],env:{...process.env,LOCALAPPDATA:dir,ProgramFiles:dir,TEMP:dir,MOGUP_BLENDER:''}}).trim().split('\n').at(-1))
}
test('a downloaded Blender that stops is offered for a new download, unless memory ran out',{skip:process.platform==='win32'},async t=>{
  // Windows throws at once for a file that is not a program.
  const refuse=`const {default:cp}=await import('node:child_process');cp.spawn=()=>{throw Error('UNKNOWN')};(await import('node:module')).syncBuiltinESMExports();`
  const [early,late,memory,cut]=await Promise.all(['exit 1',`echo 'MOGUP {"deviceInfo":{},"device":"GPU"}'; exit 11`,'echo "Out of memory" >&2; exit 1'].map(x=>renderWith(t,'#!/bin/sh\n'+x+'\n')).concat(renderWith(t,'',refuse)))
  assert.deepEqual(early,{damaged:true,error:'Blender stopped before the render began. Its files may be damaged.'})
  assert.equal(late.damaged,true);assert.match(late.error,/\(GPU\).*choose another device/)
  assert.equal(memory.damaged,false);assert.match(memory.error,/not enough memory/)
  assert.deepEqual(cut,{damaged:true,error:'Blender did not start. Its files may be damaged.'})
})

// A download that lasts until the test ends it, and the renders that wait for it.
function download() {
  const {promise,resolve,reject}=Promise.withResolvers(), d={starts:0,finish:resolve}
  const install=(_,notify,signal)=>{
    d.starts++
    notify('Downloading Blender · 398 MB · 6%')
    signal.addEventListener('abort',()=>{d.stopped=true;reject(signal.reason)})
    return promise
  }
  d.render=(keep,notify=()=>{})=>{
    const leave=new AbortController()
    return {leave,exe:windowsCycles(notify,leave.signal,{keep,install})}
  }
  return d
}
test('leaving the editor keeps the download, and the next render goes on with it',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const d=download(), first=d.render(true), seen=[]
  first.leave.abort()
  assert.equal(await first.exe,null)
  t.mock.timers.tick(200000)
  assert.ok(!d.stopped)
  const second=d.render(true,status=>seen.push(status))
  assert.deepEqual([d.starts,seen],[1,['Downloading Blender · 398 MB · 6%']])
  // An export that joined it does not stop it either.
  const other=d.render(false);other.leave.abort();await other.exe
  t.mock.timers.tick(200000)
  d.finish('blender.exe')
  assert.equal(await second.exe,'blender.exe')
})
test('a canceled export stops the download it started, and so does closing Mogup',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const d=download(), only=d.render(false)
  only.leave.abort();await only.exe
  t.mock.timers.tick(1000);assert.ok(!d.stopped)
  t.mock.timers.tick(1000);assert.ok(d.stopped)
  await new Promise(setImmediate)
  const live=download(), view=live.render(true)
  view.leave.abort();await view.exe
  await stopInstall()
  assert.ok(live.stopped)
})
