import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, writeFile, rm, readdir, mkdir, truncate } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { installCycles } from '../../pilot/windows-cycles.mjs'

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
