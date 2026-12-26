import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,rm,writeFile,access} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {cleanupOwnedJob,within,shutdownFinal,resumeFinal,finalFrame} from './cycles.mjs'
async function fixture(){
  const root=await mkdtemp(join(tmpdir(),'mogup-quit-qa-'))
  const dir=await mkdtemp(join(root,'mogup-pt-')), other=join(root,'unrelated.txt')
  await writeFile(join(dir,'result.png'),'fixture');await writeFile(other,'must survive')
  return {root,dir,other}
}
test('owned child closes before removing its directory; sibling remains',async()=>{
 const {root,dir,other}=await fixture()
 try{
  const child=spawn(process.execPath,['-e',"console.log('ready');setInterval(()=>{},1000)"],{cwd:dir,windowsHide:true,stdio:['ignore','pipe','ignore']})
  const closed=once(child,'close').then(()=>true);await once(child.stdout,'data')
  const task=cleanupOwnedJob(dir,closed)
  await access(dir);child.kill();await task
  await assert.rejects(access(dir),{code:'ENOENT'});await access(other)
 }finally{await rm(root,{recursive:true,force:true})}
})
test('persistent Windows EPERM is a nonfatal diagnostic and only own scratch is retained',async()=>{
 const {root,dir,other}=await fixture();let tries=0,warning=''
 try{
  await cleanupOwnedJob(dir,Promise.resolve(true),async(path,opt)=>{
   assert.equal(path,dir);assert.equal(opt.force,true);assert.ok(opt.maxRetries>=1&&opt.maxRetries<=5);tries++
   throw Object.assign(Error('locked'),{code:'EPERM'})
  },m=>{warning=m})
  assert.equal(tries,1);assert.match(warning,/retained.*EPERM/);await access(other);await access(dir)
 }finally{await rm(root,{recursive:true,force:true})}
})
test('unconfirmed exit cannot remove even owned scratch; bounded wait',async()=>{
 let rmCalled=false,warning='';const start=Date.now()
 await cleanupOwnedJob('mock-path',new Promise(()=>{}),async()=>{rmCalled=true},m=>{warning=m})
 assert.equal(rmCalled,false);assert.match(warning,/retained/);assert.ok(Date.now()-start<3000)
 assert.equal(await within(new Promise(()=>{}),20),false)
})
test('Windows native held file is retried, same reserved directory only', {skip:process.platform!=='win32'},async()=>{
 const {root,dir,other}=await fixture()
 try{
  const child=spawn('powershell.exe',['-NoLogo','-NoProfile','-NonInteractive','-Command',"$f=[IO.File]::Open('result.png','Open','Read','None');Write-Output 'LOCKED';Start-Sleep -Milliseconds 250;$f.Dispose()"],{cwd:dir,windowsHide:true,stdio:['ignore','pipe','ignore']})
  const closed=once(child,'close');await once(child.stdout,'data')
  await cleanupOwnedJob(dir,Promise.resolve(true));await closed
  await assert.rejects(access(dir),{code:'ENOENT'});await access(other)
 }finally{await rm(root,{recursive:true,force:true})}
})
test('quit with no owned job is safe and does not start or stop other apps',()=>{
 assert.equal(shutdownFinal(),undefined);assert.equal(shutdownFinal(),undefined)
})

test('Stay after quit reopens the renderer without resurrecting an old job',async()=>{
 const old=process.env.MOGUP_BLENDER;process.env.MOGUP_BLENDER=join(tmpdir(),'nonexistent-qa-blender')
 const response={writeHead(){return this},end(message){return message}}
 const payload=JSON.stringify({width:12,height:12,samples:8,devicePolicy:'auto'})
 try{
  shutdownFinal();assert.match(await finalFrame(response,payload),/is closing/)
  resumeFinal();assert.doesNotMatch(await finalFrame(response,payload),/is closing/)
 }finally{if(old===undefined)delete process.env.MOGUP_BLENDER;else process.env.MOGUP_BLENDER=old}
})
