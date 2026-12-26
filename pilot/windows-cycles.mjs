// Private to the signed desktop editor. Neither URLs nor paths come from a scene.
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream, existsSync } from 'node:fs'
import { mkdir, mkdtemp, rename, rm, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'

// https://download.blender.org/release/Blender4.5/blender-4.5.18.sha256
const version='4.5.18', bytes=398359975
const sha256='a30713554b8fe83e92114d7792a75cbc5204333b6edd886852c82195572a6c34'
const file='blender-'+version+'-windows-x64.zip'
const system32=join(process.env.SystemRoot || 'C:\\Windows','System32')
const root=join(process.env.LOCALAPPDATA || join(homedir(),'AppData','Local'),'Mogup','Cycles')
const run=promisify(execFile)

export async function installCycles(dir, notify, signal, execute=run) {
  const dest=join(dir,version), exe=join(dest,'blender.exe')
  if(existsSync(exe)) return exe
  await mkdir(dir,{recursive:true})
  const temp=await mkdtemp(join(dir,'p-'))
  const zip=join(temp,'rt.zip'), unpack=join(temp,'app')
  const options={cwd:temp, windowsHide:true, signal}
  try {
    let percent=-1
    const progress=async()=>{
      const info=await stat(zip).catch(()=>null)
      const next=Math.min(99,Math.floor((info?.size||0)*100/bytes))
      if(next!==percent && !signal.aborted) {
        percent=next
        notify('Downloading Blender · 398 MB · '+percent+'%')
      }
    }
    await progress()
    const timer=setInterval(progress,750)
    try {
      for(const host of ['download.blender.org','mirror.blender.org']) {
        signal.throwIfAborted()
        try {
          await execute(join(system32,'curl.exe'),['--disable','--fail','--silent','--show-error',
            '--location','--max-redirs','4','--proto','=https','--proto-redir','=https',
            '--connect-timeout','20','--speed-limit','1024','--speed-time','60','--max-time','3600',
            '--max-filesize',String(bytes),'--output','rt.zip','https://'+host+'/release/Blender4.5/'+file],options)
          break
        } catch(e) {
          if(host==='mirror.blender.org' || e.code==='ENOENT' || e.code===23) throw e
        }
      }
    } finally { clearInterval(timer) }
    signal.throwIfAborted()
    notify('Checking Blender 4.5 LTS')
    const hash=createHash('sha256')
    for await(const chunk of createReadStream(zip,{signal})) hash.update(chunk)
    if((await stat(zip)).size!==bytes || hash.digest('hex')!==sha256)
      throw Error('The Blender archive did not pass the check. Try again.')
    notify('Unpacking Blender 4.5 LTS')
    await mkdir(unpack)
    await execute(join(system32,'tar.exe'),['-xf','rt.zip','--strip-components','1','-C','app'],options)
    signal.throwIfAborted()
    if(!existsSync(join(unpack,'blender.exe'))) throw Error('There is no Blender in the archive.')
    // Only expose a complete runtime. Never replace a system installation.
    if(!existsSync(exe)) await rename(unpack,dest)
    return exe
  } finally {
    await rm(temp,{recursive:true,force:true,maxRetries:3}).catch(()=>{})
  }
}

let pending
export function stopInstall() {
  if(!pending) return
  pending.controller.abort()
  return pending.result.catch(()=>{})
}

// Reuse the download across viewport redraws. Give the next render time to attach.
export function windowsCycles(notify,signal) {
  if(!pending || pending.controller.signal.aborted) {
    const controller=new AbortController()
    const job=pending={controller,notify}
    job.result=installCycles(root,status=>{
      job.status=status
      job.notify?.(status)
    },controller.signal).finally(()=>{
      clearTimeout(job.timer)
      if(pending===job) pending=null
    })
  }
  const job=pending
  clearTimeout(job.timer)
  job.notify=notify
  if(job.status) notify(job.status)
  return new Promise((resolve,reject)=>{
    const cancel=()=>{
      if(job.notify===notify) {
        job.notify=null
        job.timer=setTimeout(()=>job.controller.abort(),2000)
      }
      resolve(null)
    }
    signal.addEventListener('abort',cancel,{once:true})
    job.result.then(resolve,reject).finally(()=>signal.removeEventListener('abort',cancel))
    if(signal.aborted) cancel()
  })
}
