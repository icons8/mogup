// The real launch.mjs with its output going into pipes that nobody reads any more.
import test from 'node:test'
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {cp,mkdir,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'

// Starts launch.mjs in a separate Node with a stand-in for Electron, closes the reading ends, then lets the editor run `act`.
async function launched(t,act){
  const dir=await mkdtemp(join(tmpdir(),'mogup-closed-output-'))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  for(const name of ['launch.mjs','releases.mjs'])await cp(new URL(name,import.meta.url),join(dir,name))
  await mkdir(join(dir,'editor'))
  await writeFile(join(dir,'editor/main.mjs'),`import {appendFileSync} from 'node:fs'
    const note=line=>appendFileSync(${JSON.stringify(join(dir,'log'))},line+'\\n')
    const turn=()=>new Promise(resolve=>setTimeout(resolve,20))
    // Only watches: a listener on the streams here would itself keep the program alive.
    process.on('uncaughtExceptionMonitor',e=>note('crash '+e.code))
    const write=stream=>stream.write('text\\n',e=>e&&note(e.code))
    export async function start(){
      await new Promise(resolve=>process.stdin.once('data',resolve))
      process.stdin.destroy()
      ${act}
      note('alive')
      process.exit(0)
    }`)
  await writeFile(join(dir,'run.mjs'),`import {registerHooks} from 'node:module'
    globalThis.electron={dialog:{showErrorBox(){}},net:{},app:{commandLine:{getSwitchValue:()=>'',hasSwitch:()=>true,appendSwitch(){}},
      getVersion:()=>'0.3.0',getPath:()=>${JSON.stringify(dir)},setName(){},setPath(){},quit(){},exit(){},requestSingleInstanceLock:()=>true,whenReady:async()=>{}}}
    registerHooks({resolve:(name,context,next)=>name==='electron'
      ? {url:'data:text/javascript,export const {app,dialog,net}=globalThis.electron',shortCircuit:true} : next(name,context)})
    await import('./launch.mjs')`)
  const child=spawn(process.execPath,[join(dir,'run.mjs')],{stdio:'pipe',timeout:30000})
  const closed=[child.stdout,child.stderr].map(stream=>once(stream,'close'))
  child.stdout.destroy(); child.stderr.destroy()
  await Promise.all(closed)
  child.stdin.end('go')
  const [code]=await once(child,'exit')
  return {code,log:(await readFile(join(dir,'log'),'utf8').catch(()=>'')).split('\n').filter(Boolean)}
}

test('a closed output does not stop the program',async t=>{
  const {code,log}=await launched(t,`for(let i=0;i<3;i++){
      write(process.stdout); write(process.stderr); console.log('log'); console.error('error'); await turn()
    }`)
  assert.equal(code,0,String(log))
  assert.equal(log.at(-1),'alive')
  assert(log.includes('EPIPE'),'the writes did not meet a closed pipe: '+log)
})

test('a lost terminal does not stop the program either',async t=>{
  const {code,log}=await launched(t,`for(const stream of [process.stdout,process.stderr]){
      stream.destroy(Object.assign(Error('write EIO'),{code:'EIO'})); await turn()
    }`)
  assert.equal(code,0,String(log))
  assert.deepEqual(log,['alive'])
})

for(const name of ['stdout','stderr'])test('a full disk under '+name+' does not stop the program',async t=>{
  const {code,log}=await launched(t,`process.${name}.destroy(Object.assign(Error('write ENOSPC'),{code:'ENOSPC'})); await turn()`)
  assert.equal(code,0,String(log))
  assert.deepEqual(log,['alive'])
})
