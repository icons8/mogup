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
// Every render loads kernels, mostly at once. On a new computer Blender may first build them for the graphics card,
// which takes minutes without a sample: only such a wait is worth a word. A processor has nothing to prepare.
export function kernelWait(tell,ms=8000) {
  let timer
  const stop=()=>{clearTimeout(timer);timer=null}
  return {stop,line(line) {
    if (/kernels.*first time/.test(line)) timer??=setTimeout(tell,ms)
    else if (/\bFra: ?\d/.test(line)) stop()
  }}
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
  const {width:w,height:h,samples,live,pose,again,check,devicePolicy='auto'} = JSON.parse(data)
  // The worker requests a single pose between passes. Never queue mouse events
  // behind the render or let an old viewport write into a replacement job.
  if (pose) {
    if (!live || live!==running?.live || !(running.input || running.restarting) || running.signal.aborted)
      return res.writeHead(409).end()
    // The editor sends a pose once, so it is kept for a Blender that has to start again.
    running.pose=pose
    running.input?.write(JSON.stringify(pose)+'\n')
    running.input=null
    return res.writeHead(204).end()
  }
  if (!['auto','gpu','cpu'].includes(devicePolicy)) return res.writeHead(400).end('Unknown Cycles device.')
  if (!check && (![w,h].every(x=>Number.isInteger(x)&&x>=4&&x<=4096) || ![8,32,64,128].includes(samples)))
    return res.writeHead(400).end('Up to 4096 px per side.')
  if (quitting) return res.writeHead(503).end('The editor is closing.')
  let executable=blender()
  const install=process.platform==='win32' && process.arch==='x64' && !process.env.MOGUP_BLENDER && !existsSync(executable)
  if (!install && (!executable || !existsSync(executable))) return res.writeHead(503,{'X-Mogup-Missing':'blender'}).end('To use ray tracing, install Blender 4.5 LTS with Cycles. Studio (3D) works without it.')
  // The export window only asks whether ray tracing can start.
  if (check) return res.writeHead(204).end()
  stopFinal()
  const token = running = new AbortController()
  const send = event => { if (!res.destroyed) res.write(JSON.stringify(event)+'\n') }
  res.once('close',()=>token.abort())
  let part='', finish, dir, proc, starting, closed=Promise.resolve(true)
  const kernels=kernelWait(()=>send({status:part+'Loading render kernels'}))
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
        executable=await windowsCycles(status=>send({status,setup:true}),token.signal,{keep:!!live,again:!!again})
      } catch(e) {
        if (token.signal.aborted) return
        const diskFull=e.code==='ENOSPC'||e.code===23, inUse=e.code==='BLENDER_IN_USE'
        // The button for the new download stays: the old copy is still the damaged one.
        send({damaged:inUse && !!again,error:inUse?'Could not replace Blender because it is in use. Close other Mogup windows and try again.':diskFull?'Could not save Blender. Check the free disk space.':
          'Could not prepare Blender 4.5 LTS. Check the network and the disk space, then try ray tracing again or install Blender by hand.'})
        return
      }
      if (!executable || token.signal.aborted || res.destroyed) return
    }
    const kill = () => { if(proc?.exitCode===null && proc.signalCode===null)proc.kill('SIGKILL') }
    token.signal.addEventListener('abort',kill,{once:true})
    if (live) token.live=live
    let told=false
    // Blender for Mac sometimes crashes in its first seconds, and the next start works.
    for (const last of [false,true]) {
      send({status:'Preparing Cycles'})
      starting=true
      // Blender 5 prints the progress of a render only when asked. Blender 4.5 always does.
      const child = proc = spawn(executable,['-b','--log','render','--factory-startup','--disable-autoexec','--python-exit-code','1',
        '--python',script,'--',dir],{cwd:dir,windowsHide:true,stdio:[live?'pipe':'ignore','pipe','pipe'],env:{...process.env,PYTHONUNBUFFERED:'1'}})
      if (live) child.stdin.on('error',()=>child.kill())
      const exited = new Promise(resolve=>{
        child.on('error',e=>resolve({code:e.code || 'start failed'}))
        child.on('close',(code,signal)=>resolve({code,signal}))
      })
      const tail=[]
      const keep=line=>{
        line=withoutPaths(line,[dir,homedir(),tmpdir()]).trim().slice(-300)
        if (line) tail.push(line)
        if (tail.length>20) tail.shift()
        return line
      }
      closed=new Promise(resolve=>child.once('close',()=>resolve(true)))
      let done=false, framed=false, reportedError=false, selected='', gpu=false
      createInterface({input:child.stderr}).on('line',line=>{if((line=keep(line)))console.error(line)})
      for await (const line of createInterface({input:child.stdout})) {
        if (token.signal.aborted) break
        if (line.startsWith('MOGUP ')) {
          const msg=JSON.parse(line.slice(6))
          if (live && msg.ready) {
            const restarted=token.restarting
            token.restarting=false
            // The editor may already wait for the frame of a pose it has sent.
            if (restarted && token.pose) child.stdin.write(JSON.stringify(token.pose)+'\n')
            else token.input=child.stdin
            // It has heard the first 'ready', and one 'ready' allows one pose.
            if (restarted && told) continue
            told=true
          }
          if (msg.file) {
            msg.png=await takeFrame(dir,msg.file)
            delete msg.file
            framed=true
          }
          if (msg.deviceInfo) {selected=msg.device || selected;gpu=msg.deviceInfo.backend!=='CPU'}
          if (msg.done) done=true
          if (msg.error) reportedError=true
          if (msg.part) {part=msg.part+' · ';continue}
          send(msg)
        } else {
          keep(line)
          if (gpu) kernels.line(line)
          if (/Sample \d+\/|Denoising/.test(line)) send({status:part+line.split('|').pop().trim()})
        }
        if (process.env.MOGUP_TEST) console.log(line.slice(-260))
      }
      const {code,signal}=await exited
      if (token.signal.aborted || (done && code===0)) return
      // Name memory only when Blender itself did.
      const memory=tail.some(line=>/out of .*memory|MemoryError|(?:m|c|re)alloc returns null/i.test(line))
      // Windows reports a crash as an exit code; a signal there is only our own kill().
      const retry=!last && !!signal && process.platform!=='win32' && !done && !framed && !reportedError && !memory
      if (retry) token.input=null
      token.restarting=retry
      await record('Cycles: Blender stopped, exit code '+code+(code>255?' (0x'+code.toString(16)+')':'')+(signal?', signal '+signal:'')+
        (selected?', '+selected:'')+(retry?'. Starting it once more':'')+'. Last output:\n'+tail.join('\n'))
      if (retry) {
        if (token.signal.aborted || res.destroyed) return
        kernels.stop()
        part=''
        continue
      }
      // Only the copy that Mogup has downloaded can be downloaded again.
      const damaged=install && !memory
      if(!reportedError) send({damaged,error:damaged && !selected ? 'Blender stopped before the render began. Its files may be damaged.' :
        'The render stopped before the picture was ready'+(selected?' ('+selected+')':'')+'. '+
        (memory?'There was not enough memory. Use a smaller frame or fewer objects.':
          'Try again. If it stops again, choose another device in Settings → Rendering.')})
      return
    }
  } catch(e) {
    console.error('Cycles: local render failed',e)
    token.abort()
    // Windows refuses a cut blender.exe right here.
    const damaged=install && !!starting && !proc
    send({damaged,error:damaged?'Blender did not start. Its files may be damaged.':'Could not start the local render.'})
  } finally {
    kernels.stop()
    if (running===token) running=null
    res.end()
    try {await cleanupOwnedJob(dir,closed)} finally {jobs.delete(token);finish()}
  }
}
