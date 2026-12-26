// Only reachable through the authenticated desktop server. No caller-supplied paths.
import { spawn } from 'node:child_process'
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { existsSync } from 'node:fs'
import { windowsCycles, stopInstall } from './windows-cycles.mjs'

function blender() {
  if (process.env.MOGUP_BLENDER) return process.env.MOGUP_BLENDER
  if (process.platform==='win32') return join(process.env.ProgramFiles || 'C:\\Program Files','Blender Foundation','Blender 4.5','blender.exe')
  if (process.platform==='darwin') return [
    join(homedir(),'Library/Application Support/Mogup/Cycles'),
    '/Applications',join(homedir(),'Applications')
  ].map(dir=>join(dir,'Blender.app/Contents/MacOS/Blender')).find(existsSync)
  return ['/usr/bin/blender','/usr/local/bin/blender','/snap/bin/blender'].find(existsSync)
}
let running
const jobs=new Set()
let quitting=false
// Never delete paths from caller input or enumerate old temp directories. A
// job owns exactly one mkdtemp and removes it only after its own child closes.
export function within(task,ms) {
  let timer
  return Promise.race([task, new Promise(resolve=>{timer=setTimeout(()=>resolve(false),ms)})]).finally(()=>clearTimeout(timer))
}
export async function cleanupOwnedJob(dir,closed,remove=rm,warn=console.warn) {
  if (!dir) return
  if (!await within(closed,1200)) {warn('Cycles: worker still closing; scratch retained');return}
  try {await remove(dir,{recursive:true,force:true,maxRetries:4,retryDelay:70})}
  catch(e) {warn('Cycles: scratch retained after cleanup ('+(e.code || 'IO')+')')}
}
// Every pass has its own file: Blender may already be writing the next one.
export async function takeFrame(dir,file,remove=rm,warn=console.warn) {
  const path=join(dir,file), png=await readFile(path,'base64')
  // The job directory is removed at the end anyway, so a held file is not an error.
  await remove(path,{force:true}).catch(e=>warn('Cycles: read frame kept until cleanup ('+(e.code || 'IO')+')'))
  return png
}
// Blender names files in its output. The log keeps the words and drops every path.
export function withoutPaths(line,own=[]) {
  for (const path of own.filter(Boolean)) line=line.replaceAll(path,'<path>')
  return line.replace(/(?:\b[a-z]:[\\/]|\\\\(?=\w))[^'"\r\n]*/gi,'<path>')
    .replace(/(^|[\s'"(=:])(?:~|<path>)?\/+[^\s\/'"][^'"\r\n]*/g,'$1<path>')
}
// The packaged app has no console, so a stopped Blender also leaves its record in a small file.
let renderLog
export function logRendersTo(file) {renderLog=file}
async function record(text) {
  console.error(text)
  if (!renderLog) return
  try {
    const old=(await readFile(renderLog,'utf8').catch(()=>'')).slice(-50000)
    await writeFile(renderLog,old+new Date().toISOString()+' '+text+'\n\n')
  } catch(e) {console.warn('Cycles: render log not written ('+(e.code || 'IO')+')')}
}
export function shutdownFinal() {
  quitting=true
  const installer=stopInstall()
  const pending=[...jobs]
  for (const job of pending) job.abort()
  if (!installer && !pending.length) return
  return within(Promise.allSettled([...pending.map(job=>job.finished),installer]),2200)
}
// A cancelled native 'quit' must not permanently disable subsequent renders.
export function resumeFinal(){quitting=false}
export function stopFinal() {
  running?.abort()
}

export async function finalFrame(res, data) {
  const {width:w,height:h,samples,live,pose,devicePolicy='auto'} = JSON.parse(data)
  // The worker requests a single pose between passes. Never queue mouse events
  // behind the render or let an old viewport write into a replacement job.
  if (pose) {
    if (!live || live!==running?.live || !running.input || running.signal.aborted)
      return res.writeHead(409).end()
    running.input.write(JSON.stringify(pose)+'\n')
    running.input=null
    return res.writeHead(204).end()
  }
  if (!['auto','gpu','cpu'].includes(devicePolicy)) return res.writeHead(400).end('Unknown Cycles device.')
  if (![w,h].every(x=>Number.isInteger(x)&&x>=4&&x<=4096) || ![8,32,64,128].includes(samples))
    return res.writeHead(400).end('Up to 4096 px per side.')
  if (quitting) return res.writeHead(503).end('The editor is closing.')
  let executable=blender()
  const install=process.platform==='win32' && process.arch==='x64' && !process.env.MOGUP_BLENDER && !existsSync(executable)
  if (!install && (!executable || !existsSync(executable))) return res.writeHead(503,{'X-Mogup-Missing':'blender'}).end('To use ray tracing, install Blender 4.5 LTS with Cycles. Studio (3D) works without it.')
  stopFinal()
  const token = running = new AbortController()
  const send = event => { if (!res.destroyed) res.write(JSON.stringify(event)+'\n') }
  res.once('close',()=>token.abort())
  let finish, dir, proc, closed=Promise.resolve(true)
  token.finished=new Promise(resolve=>{finish=resolve})
  jobs.add(token)
  try {
    dir=await mkdtemp(join(tmpdir(),'mogup-pt-'))
    await writeFile(join(dir,'shot.json'),data)
    // Blender is an external process and cannot open a path inside Electron's ASAR.
    const script=join(dir,'cycles.py')
    for(const name of ['cycles.py','cycles_device.py'])
      await writeFile(join(dir,name),await readFile(new URL('./'+name,import.meta.url)))
    if (token.signal.aborted || res.destroyed) return
    res.writeHead(200,{'Content-Type':'application/x-ndjson'})
    if (install) {
      try {
        executable=await windowsCycles(status=>send({status,setup:true}),token.signal)
      } catch(e) {
        if (token.signal.aborted) return
        const diskFull=e.code==='ENOSPC'||e.code===23
        send({error:diskFull?'Could not save Blender. Check the free disk space.':
          'Could not prepare Blender 4.5 LTS. Check the network and the disk space, then try ray tracing again or install Blender by hand.'})
        return
      }
      if (!executable || token.signal.aborted || res.destroyed) return
    }
    send({status:'Preparing Cycles'})
    proc = spawn(executable,['-b','--factory-startup','--disable-autoexec','--python-exit-code','1',
      '--python',script,'--',dir],{cwd:dir,windowsHide:true,stdio:[live?'pipe':'ignore','pipe','pipe'],env:{...process.env,PYTHONUNBUFFERED:'1'}})
    if (live) {
      token.live=live
      proc.stdin.on('error',()=>proc.kill())
    }
    const exited = new Promise(resolve=>{
      proc.on('error',e=>resolve({code:e.code || 'start failed'}))
      proc.on('close',(code,signal)=>resolve({code,signal}))
    })
    const tail=[]
    const keep=line=>{
      line=withoutPaths(line,[dir,homedir(),tmpdir()]).trim().slice(-300)
      if (line) tail.push(line)
      if (tail.length>20) tail.shift()
      return line
    }
    closed=new Promise(resolve=>proc.once('close',()=>resolve(true)))
    const kill = () => { if(proc.exitCode===null && proc.signalCode===null)proc.kill('SIGKILL') }
    token.signal.addEventListener('abort',kill,{once:true})
    let done=false, reportedError=false, selected='', part=''
    createInterface({input:proc.stderr}).on('line',line=>{if((line=keep(line)))console.error(line)})
    for await (const line of createInterface({input:proc.stdout})) {
      if (token.signal.aborted) break
      if (line.startsWith('MOGUP ')) {
        const msg=JSON.parse(line.slice(6))
        if (live && msg.ready) token.input=proc.stdin
        if (msg.file) {
          msg.png=await takeFrame(dir,msg.file)
          delete msg.file
        }
        if (msg.deviceInfo) selected=msg.device || selected
        if (msg.done) done=true
        if (msg.error) reportedError=true
        if (msg.part) {part=msg.part+' · ';continue}
        send(msg)
      } else {
        keep(line)
        if (/Sample \d+\/|Denoising|Loading render kernels/.test(line)) send({status:part+line.split('|').pop().trim()})
      }
      if (process.env.MOGUP_TEST) console.log(line.slice(-260))
    }
    const {code,signal}=await exited
    if(!token.signal.aborted && (!done || code!==0)) {
      await record('Cycles: Blender stopped, exit code '+code+(code>255?' (0x'+code.toString(16)+')':'')+(signal?', signal '+signal:'')+
        (selected?', '+selected:'')+'. Last output:\n'+tail.join('\n'))
      // Name memory only when Blender itself did.
      const memory=tail.some(line=>/out of .*memory|MemoryError|(?:m|c|re)alloc returns null/i.test(line))
      if(!reportedError) send({error:'The render stopped before the picture was ready'+(selected?' ('+selected+')':'')+'. '+
        (memory?'There was not enough memory. Use a smaller frame or fewer objects.':
          'Try again. If it stops again, choose another device in Settings → Rendering.')})
    }
  } catch(e) {
    console.error('Cycles: local render failed',e)
    token.abort()
    send({error:'Could not start the local render.'})
  } finally {
    if (running===token) running=null
    res.end()
    try {await cleanupOwnedJob(dir,closed)} finally {jobs.delete(token);finish()}
  }
}
