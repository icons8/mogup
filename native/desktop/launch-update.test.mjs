// The real launch.mjs and releases.mjs with signed packages on disk and a channel, started again each time they ask for it.
import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {generateKeyPairSync,sign} from 'node:crypto'
import {chmod,cp,mkdir,mkdtemp,readdir,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {digest,message,packageFolder,PUBLIC_URL} from './releases.mjs'

const {privateKey,publicKey}=generateKeyPairSync('ed25519')
const pub=publicKey.export({type:'spki',format:'der'}).toString('base64')
const PUBLIC={url:PUBLIC_URL,channel:'stable',pub}, PRIVATE={url:'https://updates.fixture.invalid',channel:'fixture-channel',pub}
const body=version=>Buffer.from('editor '+version)
const signed=version=>{
  const meta={version,size:body(version).length,sha256:digest(body(version))}
  return JSON.stringify({...meta,signature:sign(null,message(meta),privateKey).toString('base64')})
}

async function computer(t,feed=PUBLIC,own='0.3.0') {
  const root=await mkdtemp(join(tmpdir(),'mogup-launch-')), app=join(root,'app'), dir=join(root,'profile',packageFolder(feed))
  t.after(()=>rm(root,{recursive:true,force:true}))
  await mkdir(join(app,'editor'),{recursive:true}); await mkdir(dir,{recursive:true})
  for(const name of ['launch.mjs','releases.mjs'])await cp(new URL(name,import.meta.url),join(app,name))
  await writeFile(join(app,'feed.json'),JSON.stringify(feed))
  // broken: what happens when a version opens. true is an error without a code, 'POWER OFF' ends the program there and then.
  await writeFile(join(app,'run.mjs'),`import {registerHooks} from 'node:module'
    import {EventEmitter} from 'node:events'
    import {chmodSync} from 'node:fs'
    import {Readable} from 'node:stream'
    const {channel,packages,broken}=JSON.parse(process.env.PLAN), log=[]
    const end=()=>{console.log(JSON.stringify(log));process.exit()}
    globalThis.started=version=>{
      log.push(version)
      if(broken[version]==='POWER OFF')end()
      if(broken[version]==='STAYS OPEN')return void setTimeout(end,3000)
      if(broken[version]==='FOLDER CLOSED'){chmodSync(${JSON.stringify(dir)},0o500);return void setTimeout(end,2000)}
      if(broken[version])throw Object.assign(Error(version+' is broken'),broken[version]===true?{}:{code:broken[version]})
      setTimeout(end,100)
    }
    const file=version=>{
      log.push('download '+version)
      if(broken.download==='POWER OFF')end()
      return Buffer.from(packages[version],'base64')
    }
    // SLOW: a byte every 100 ms, while the minute of the launcher takes 300 ms.
    const wait=setTimeout, slow=async function*(bytes){for(const byte of bytes){yield Buffer.from([byte]);await new Promise(r=>wait(r,100))}}
    if(broken.download==='SLOW')globalThis.setTimeout=(run,ms,...rest)=>wait(ms===60000?(...a)=>{log.push('60 s');run(...a)}:run,ms===60000?300:ms,...rest)
    const request=({url})=>{
      const r=new EventEmitter
      return Object.assign(r,{abort(){},end(){
        const bytes=file(url.match(/editor-(.+)\\.asar$/)[1])
        r.emit('response',Object.assign(Readable.from(broken.download==='SLOW'?slow(bytes):[bytes]),{statusCode:200}))
      }})
    }
    const fetch=async (url,{signal})=>{
      if(!url.endsWith('/latest'))return new Response(file(url.split('/').pop()))
      log.push('channel')
      if(broken.channel==='POWER OFF')end()
      if(!channel)throw Error('offline')
      if(channel==='silence')return new Promise((_,reject)=>{setInterval(()=>{},1000);signal.onabort=()=>reject(signal.reason)})
      return new Response(channel)
    }
    const paths={appData:${JSON.stringify(root)},userData:${JSON.stringify(join(root,'profile'))}}
    globalThis.electron={dialog:{showErrorBox:(title,text)=>{log.push(title+': '+text)}},net:{request,fetch},
      app:{commandLine:{getSwitchValue:()=>'',hasSwitch:()=>true,appendSwitch(){}},getVersion:()=>${JSON.stringify(own)},getPath:name=>paths[name],setName(){},setPath(){},
        relaunch:options=>log.push({again:options?.args??process.argv.slice(1)}),exit:end,quit:end,requestSingleInstanceLock:()=>!broken.lock,whenReady:async()=>{}}}
    // The app takes its arguments from the second one on, here they come after the name of this file.
    process.argv.splice(1,1)
    const start=version=>'data:text/javascript,export const start=()=>started('+JSON.stringify(version)+')'
    registerHooks({resolve:(name,context,next)=>{
      const version=name.match(/([\\d.]+)\\.asar\\/main\\.mjs$/)?.[1] ?? (name.endsWith('/app/editor/main.mjs')&&${JSON.stringify(own)})
      return name==='electron' ? {url:'data:text/javascript,export const {app,dialog,net}=globalThis.electron',shortCircuit:true}
        : version ? {url:start(version),shortCircuit:true} : next(name,context)
    }})
    await import('./launch.mjs')`)
  return {
    profile:join(root,'profile'),
    put:async(version,mark,bytes=body(version))=>{
      await writeFile(join(dir,version+'.asar'),bytes); await writeFile(join(dir,version+'.json'),signed(version))
      if(mark)await writeFile(join(dir,version+'.'+mark),'')
    },
    lock:readOnly=>chmod(dir,readOnly?0o500:0o700),
    marks:async()=>(await readdir(dir)).filter(name=>!/\.(asar|json)$/.test(name)).sort(),
    // One launch by the person with every restart that follows.
    open:({latest,broken={}}={})=>{
      const seen=[], PLAN=JSON.stringify({broken,channel:latest==='silence'?latest:latest&&signed(latest),packages:latest?{[latest]:body(latest).toString('base64')}:{}})
      for(let args=[],turn=0;args;turn++) {
        assert(turn<8,'restarts for ever: '+JSON.stringify(seen))
        const lines=JSON.parse(execFileSync(process.execPath,[join(app,'run.mjs'),...args],{encoding:'utf8',timeout:30000,env:{...process.env,PLAN}}))
        seen.push(...lines.filter(line=>typeof line==='string')); args=lines.find(line=>line.again)?.again
      }
      return seen
    },
  }
}

test('a profile folder that cannot be written is named, and a second copy closes without a word',{skip:process.platform==='win32'||process.getuid?.()===0},async t=>{
  const c=await computer(t), files=(await readdir(c.profile)).sort()
  assert.deepEqual(c.open({broken:{lock:true}}),[])
  assert.deepEqual((await readdir(c.profile)).sort(),files)
  await chmod(c.profile,0o500)
  const [message,...more]=c.open({broken:{lock:true}})
  await chmod(c.profile,0o700)
  assert.deepEqual(more,[])
  assert(message.startsWith('Could not open Mogup: Mogup cannot write to its folder (EACCES):\n'+c.profile+'\n'),message)
  assert.match(message,/Your projects are in this folder and stay there/)
})

test('a first launch that was cut off does not refuse a good version',async t=>{
  const c=await computer(t)
  await c.put('0.4.0')
  assert.deepEqual(c.open({broken:{'0.4.0':'POWER OFF'}}),['0.4.0'])
  assert.deepEqual(await c.marks(),['0.4.0.first'])
  assert.deepEqual(c.open(),['0.4.0'])
  assert.deepEqual(await c.marks(),['0.4.0.ok'])
  assert.deepEqual(c.open(),['0.4.0'])
})

test('a version that did not open twice is refused for good, and the next one is taken',async t=>{
  const c=await computer(t)
  await c.put('0.4.0')
  assert.deepEqual(c.open({broken:{'0.4.0':true}}),['0.4.0','0.4.0','0.3.0'])
  assert.deepEqual(c.open(),['0.3.0'])
  await c.put('0.5.0')
  for(let launch=1;launch<3;launch++)assert.deepEqual(c.open({broken:{'0.5.0':'POWER OFF'}}),['0.5.0'])
  assert.deepEqual(c.open(),['0.3.0'])
  await c.put('0.6.0')
  assert.deepEqual(c.open(),['0.6.0'])
  assert.deepEqual(c.open(),['0.6.0'])
})

test('a busy port, a busy folder and a changing network use up neither launch',async t=>{
  const c=await computer(t)
  await c.put('0.4.0')
  for(let turn=1;turn<3;turn++)for(const code of ['EADDRINUSE','STORAGE_BUSY','NETWORK_CHANGED'])
    assert.equal(c.open({broken:{'0.4.0':code}}).length,2,code)
  assert.deepEqual(await c.marks(),[])
  c.open({broken:{'0.4.0':'POWER OFF'}})
  assert.equal(c.open({broken:{'0.4.0':'EADDRINUSE'}}).length,2)
  assert.deepEqual(await c.marks(),['0.4.0.first'])
  assert.deepEqual(c.open(),['0.4.0'])
})

test('the second launch checks the package again',async t=>{
  const c=await computer(t)
  await c.put('0.4.0')
  c.open({broken:{'0.4.0':'POWER OFF'}})
  await c.put('0.4.0',null,Buffer.from('Editor 0.4.0'))
  assert.deepEqual(c.open(),['0.3.0'])
})

test('on the private channel a version still has one launch',async t=>{
  const c=await computer(t,PRIVATE)
  await c.put('0.4.0')
  assert.deepEqual(c.open({broken:{'0.4.0':true}}),['0.4.0','0.3.0'])
  assert.deepEqual(await c.marks(),['0.4.0.trial'])
})

const advice=`.\n\nConnect to the internet and open Mogup again, or install the latest version from https://github.com/icons8/mogup/releases over this copy.`
test('a version that worked and no longer opens is replaced by a newer one from the channel',async t=>{
  const c=await computer(t), broken={'0.4.0':true}
  await c.put('0.4.0','ok')
  assert.deepEqual(c.open({broken,latest:'0.5.0'}),['0.4.0','channel','download 0.5.0','0.5.0'])
  assert.deepEqual(await c.marks(),['0.4.0.ok','0.5.0.ok'])
  assert.deepEqual(c.open({broken}),['0.5.0'])
  // The editor that came with the installer does not open.
  const fresh=await computer(t)
  assert.deepEqual(fresh.open({broken:{'0.3.0':true},latest:'0.4.0'}),['0.3.0','channel','download 0.4.0','0.4.0'])
})

test('without a newer version there is one look at the channel, no restart and an address',async t=>{
  const c=await computer(t), broken={'0.4.0':true}, failed='Could not open Mogup: 0.4.0 is broken'+advice
  await c.put('0.4.0','ok')
  for(const latest of [undefined,'0.4.0','0.3.0']) assert.deepEqual(c.open({broken,latest}),['0.4.0','channel',failed])
  // The newer version does not open either: its two launches, then the message. Later it is not even downloaded.
  broken['0.5.0']=true
  assert.deepEqual(c.open({broken,latest:'0.5.0'}),['0.4.0','channel','download 0.5.0','0.5.0','0.5.0','0.4.0',failed])
  assert.deepEqual(c.open({broken,latest:'0.5.0'}),['0.4.0','channel',failed])
})

test('a new version whose launch cannot be written down is not started and does not restart Mogup for ever',{skip:process.platform==='win32'||process.getuid?.()===0},async t=>{
  const c=await computer(t)
  await c.put('0.4.0','ok'); await c.put('0.5.0')
  await c.lock(true)
  try { assert.deepEqual(c.open({broken:{'0.4.0':true},latest:'0.5.0'}),['0.4.0','channel','Could not open Mogup: 0.4.0 is broken'+advice]) }
  finally { await c.lock(false) }
})

test('a version that worked and now hangs or takes the program down is replaced at the next launch',async t=>{
  for(const [own,put] of [['0.4.0',false],['0.3.0',true]]) {
    const c=await computer(t,PUBLIC,own), broken={'0.4.0':'POWER OFF'}
    if(put)await c.put('0.4.0','ok')
    assert.deepEqual(c.open({broken,latest:'0.5.0'}),['0.4.0'])
    assert.deepEqual(c.open({broken,latest:'0.5.0'}),['channel','download 0.5.0','0.5.0'])
    assert.deepEqual(c.open({broken}),['0.5.0'])
  }
})

test('after one launch that was cut off the same version opens, and the next launch does not ask the channel',async t=>{
  const c=await computer(t)
  await c.put('0.4.0','ok')
  c.open({broken:{'0.4.0':'POWER OFF'}})
  assert.deepEqual(c.open(),['channel','0.4.0'])
  assert.deepEqual(c.open(),['0.4.0'])
  assert.deepEqual(await c.marks(),['0.4.0.ok'])
  // One look in a launch, also when the editor then fails.
  c.open({broken:{'0.4.0':'POWER OFF'}})
  assert.deepEqual(c.open({broken:{'0.4.0':true}}),['channel','0.4.0','Could not open Mogup: 0.4.0 is broken'+advice])
})

test('a search that the person cuts off is not repeated at the next launch',async t=>{
  const c=await computer(t), version={'0.4.0':'POWER OFF'}
  await c.put('0.4.0','ok')
  c.open({broken:version})
  // The package comes for ever, and the person closes Mogup.
  assert.deepEqual(c.open({latest:'0.5.0',broken:{download:'POWER OFF'}}),['channel','download 0.5.0'])
  assert.deepEqual(c.open({latest:'0.5.0'}),['0.4.0'])
  // The same with a channel that does not answer at all.
  c.open({broken:version})
  assert.deepEqual(c.open({latest:'silence',broken:{channel:'POWER OFF'}}),['channel'])
  assert.deepEqual(c.open(),['0.4.0'])
  // A version that really hangs leaves the file again and gets its search.
  c.open({broken:version})
  assert.deepEqual(c.open({broken:version}),['channel','0.4.0'])
  assert.deepEqual(c.open({broken:version,latest:'0.5.0'}),['channel','download 0.5.0','0.5.0'])
})

test('a slow search before the launch ends after a minute, and the download ends with it',async t=>{
  const c=await computer(t)
  await c.put('0.4.0','ok')
  c.open({broken:{'0.4.0':'POWER OFF'}})
  assert.deepEqual(c.open({latest:'0.5.0',broken:{download:'SLOW','0.4.0':'STAYS OPEN'}}),['channel','download 0.5.0','60 s','0.4.0'])
  assert.deepEqual(await c.marks(),['0.4.0.ok'])
  assert.deepEqual(c.open(),['0.4.0'])
})

test('an open editor stays open when its mark cannot be written',{skip:process.platform==='win32'||process.getuid?.()===0},async t=>{
  const c=await computer(t)
  await c.put('0.4.0')
  try { assert.deepEqual(c.open({broken:{'0.4.0':'FOLDER CLOSED'}}),['0.4.0']) } finally { await c.lock(false) }
  assert.deepEqual(await c.marks(),['0.4.0.first'])
  assert.deepEqual(c.open(),['0.4.0'])
  assert.deepEqual(await c.marks(),['0.4.0.ok'])
})

test('a busy port, a busy folder or a changing network is told at once, without the channel',async t=>{
  const c=await computer(t)
  await c.put('0.4.0','ok')
  for(const code of ['STORAGE_BUSY','NETWORK_CHANGED'])
    assert.deepEqual(c.open({broken:{'0.4.0':code},latest:'0.5.0'}),['0.4.0','Could not open Mogup: 0.4.0 is broken'])
  const [,text,...rest]=c.open({broken:{'0.4.0':'EADDRINUSE'},latest:'0.5.0'})
  assert.match(text,/is using port 28174/)
  assert.deepEqual(rest,[])
})

test('a damaged package that worked is downloaded again; if it cannot be, there is an address',async t=>{
  const c=await computer(t), damaged='Could not start Mogup: The editor package is damaged and could not be downloaded again'+advice
  await c.put('0.4.0','ok',Buffer.from('cut'))
  assert.deepEqual(c.open(),['channel',damaged])
  await c.put('0.5.0','trial')
  assert.deepEqual(c.open({latest:'0.5.0'}),['channel',damaged])
  assert.deepEqual(c.open({latest:'0.4.0'}),['channel','download 0.4.0','0.4.0'])
  // Repaired, but it does not open: the one look of this launch is spent.
  await c.put('0.4.0','ok',Buffer.from('cut'))
  assert.deepEqual(c.open({broken:{'0.4.0':true},latest:'0.4.0'}),['channel','download 0.4.0','0.4.0','Could not open Mogup: 0.4.0 is broken'+advice])
})

test('a channel that does not answer holds the message back for ten seconds',async t=>{
  const c=await computer(t)
  await c.put('0.4.0','ok')
  const begun=performance.now()
  assert.deepEqual(c.open({broken:{'0.4.0':true},latest:'silence'}),['0.4.0','channel','Could not open Mogup: 0.4.0 is broken'+advice])
  const seconds=(performance.now()-begun)/1000
  assert(seconds>9 && seconds<15,seconds+' s')
})

test('on the private channel a message names no public address',async t=>{
  const c=await computer(t,PRIVATE)
  await c.put('0.4.0','ok')
  assert.deepEqual(c.open({broken:{'0.4.0':true}}),['0.4.0','channel','Could not open Mogup: 0.4.0 is broken'])
  assert.deepEqual(c.open({broken:{'0.4.0':true},latest:'0.5.0'}),['0.4.0','channel','download 0.5.0','0.5.0'])
})
