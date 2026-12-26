import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,writeFile,readFile,readdir,rm,realpath} from 'node:fs/promises'
import path from 'node:path'
import {tmpdir} from 'node:os'
import {createHash,generateKeyPairSync,sign} from 'node:crypto'
import {createWindowsTunnelSupervisor,windowsTunnelProfile} from './tunnel-supervisor.mjs'
const tunnelId='tunnel_'+'0'.repeat(32),key='sk-fixture-'+ 'z'.repeat(40),deviceToken='fixture_'+ 'x'.repeat(40)
async function fixture(t,{doctorCode=0,failRun=false}={}){
 const root=await realpath(await mkdtemp(path.join(tmpdir(),'mogup-window-tunnel-fixture-')));t.after(()=>rm(root,{recursive:true,force:true}))
 const exe=path.join(root,'tunnel-client.exe'),binary=Buffer.from('synthetic binary')
 await writeFile(exe,binary)
 const {privateKey,publicKey}=generateKeyPairSync('ed25519')
 const pub=publicKey.export({type:'spki',format:'der'}).toString('base64')
 const m={version:1,source:'openai/tunnel-client',release:'v0.0.1',platform:'win32',arch:'x64',sha256:createHash('sha256').update(binary).digest('hex')}
 const bytes=Buffer.from(JSON.stringify(m)),manifest=JSON.stringify({payload:bytes.toString('base64'),signature:sign(null,bytes,privateKey).toString('base64')})
 let keyReads=0,launches=[],stops=0,faults=0,runResolve,clock=0
 const credential={read:async id=>{assert.equal(id,tunnelId);keyReads++;return key}}
 const launchVerified=async o=>{
  launches.push(o.operation)
  assert.equal(o.key,key);assert.equal(o.deviceToken,deviceToken);assert.equal(o.expectedSHA,m.sha256)
  const profile=await readFile(path.join(o.profileDir,'mogup-dot-private.yaml'),'utf8')
  assert.ok(!profile.includes(key)&&!profile.includes(deviceToken));assert.match(profile,/env:CONTROL_PLANE_API_KEY/);assert.match(profile,/env:MOGUP_V3_DEVICE_TOKEN/);assert.equal(createHash('sha256').update(profile).digest('hex'),o.profileSHA)
  const finished=o.operation==='doctor'?Promise.resolve(doctorCode):new Promise(r=>runResolve=r)
  if(o.operation==='run'&&!failRun)await writeFile(path.join(o.profileDir,'health.url'),'http://127.0.0.1:12345')
  return {ownsListener:async port=>port===12345,wait:async()=>finished,stop:async()=>{stops++;if(o.operation==='run')runResolve?.(0)}}
 }
 const input={root,exe,manifest,publisherPublicKey:pub,tunnelId,credential,launchVerified,verifyProtected:async()=>{},request:async url=>{assert.equal(url,'http://127.0.0.1:12345/readyz');return new Response('{}',{status:200})},now:()=>clock,sleep:async ms=>{clock+=ms},arch:'x64'}
 return {root,exe,input,keyReads:()=>keyReads,launches:()=>launches,stops:()=>stops,faults:()=>faults,fail:()=>runResolve(1),onFault:()=>{faults++}}
}
test('verified manifest before key access, official bounded doctor/run profile, clean stop removes only owned marker',async t=>{
 const f=await fixture(t),s=createWindowsTunnelSupervisor(f.input)
 await s.start({port:1234,deviceToken,onFault:f.onFault})
 assert.deepEqual(f.launches(),['doctor','run']);assert.equal(f.keyReads(),1)
 assert.ok((await readdir(f.root)).includes('startup.lock'))
 await s.stop();await s.stop();assert.equal(f.stops(),2)
 assert.deepEqual(await readdir(f.root),['tunnel-client.exe'])
 await assert.rejects(s.start({port:1234,deviceToken}))
})
test('tampered binary refuses before credential access; failed doctor latches/no run',async t=>{
 let f=await fixture(t)
 await writeFile(f.exe,'tampered')
 await assert.rejects(createWindowsTunnelSupervisor(f.input).start({port:1234,deviceToken}))
 assert.equal(f.keyReads(),0);assert.deepEqual(f.launches(),[])
 f=await fixture(t,{doctorCode:1})
 await assert.rejects(createWindowsTunnelSupervisor(f.input).start({port:1234,deviceToken}))
 assert.deepEqual(f.launches(),['doctor']);assert.ok((await readdir(f.root)).includes('startup.lock'))
 await assert.rejects(createWindowsTunnelSupervisor(f.input).start({port:1234,deviceToken}))
 assert.deepEqual(f.launches(),['doctor'])
})
test('child failure signals one fault and retains latch; no auto restart',async t=>{
 const f=await fixture(t),s=createWindowsTunnelSupervisor(f.input)
 await s.start({port:1234,deviceToken,onFault:f.onFault})
 f.fail();await new Promise(r=>setImmediate(r))
 assert.equal(f.faults(),1);await s.stop()
 assert.deepEqual(f.launches(),['doctor','run']);assert.ok((await readdir(f.root)).includes('startup.lock'))
})
test('explicit restart releases only a latch whose tunnel cannot still run',async t=>{
 const f=await fixture(t,{doctorCode:1}),lock=path.join(f.root,'startup.lock'),args={port:1234,deviceToken}
 await assert.rejects(createWindowsTunnelSupervisor(f.input).start(args),/DOCTOR_WAIT/)
 assert.equal(await readFile(lock,'utf8'),'stopped\n')
 await assert.rejects(createWindowsTunnelSupervisor(f.input).start(args),/LATCH_CREATE/)
 await assert.rejects(createWindowsTunnelSupervisor({...f.input,recover:true}).start(args),/DOCTOR_WAIT/)
 const other={...f.input,recover:true,bootedAt:()=>0}
 for(const [text,extra,reason] of [
  ['starting 4242\n',{alive:()=>true},/LATCH_CREATE/],
  ['starting\n',{alive:()=>false},/LATCH_CREATE/],
  ['starting '+process.pid+'\n',{alive:()=>false},/LATCH_CREATE/],
  ['starting 4242\n',{alive:()=>false},/DOCTOR_WAIT/],
  ['starting\n',{bootedAt:()=>Date.now()+60000},/DOCTOR_WAIT/],
 ]){
  await writeFile(lock,text)
  await assert.rejects(createWindowsTunnelSupervisor({...other,...extra}).start(args),reason)
 }
})
test('profile rejects invalid tunnel or port; no plaintext credentials',()=>{
 assert.throws(()=>windowsTunnelProfile({tunnelId:'bad',port:1,healthFile:path.resolve('health.url')}))
 assert.throws(()=>windowsTunnelProfile({tunnelId,port:0,healthFile:path.resolve('health.url')}))
 const p=windowsTunnelProfile({tunnelId,port:1234,healthFile:path.resolve('health.url')})
 assert.ok(!p.includes(key)&&!p.includes(deviceToken));assert.match(p,/https:\/\/api.openai.com/)
})

test('stop during credential await cannot start later child',async t=>{
 const f=await fixture(t);let entered,release
 const started=new Promise(r=>entered=r),pending=new Promise(r=>release=r)
 f.input.credential={read:async()=>{entered();return pending}}
 const s=createWindowsTunnelSupervisor(f.input)
 const launching=s.start({port:1234,deviceToken});launching.catch(()=>{})
 await started;let stopped=false
 const stop=s.stop().then(()=>{stopped=true})
 await new Promise(r=>setImmediate(r));assert.equal(stopped,false)
 release(key);await assert.rejects(launching);await stop
 assert.deepEqual(f.launches(),[])
})
test('stop during delayed owned launch disposes late child before returning',async t=>{
 const f=await fixture(t);let entered,release,lateStop=0
 const started=new Promise(r=>entered=r),pending=new Promise(r=>release=r)
 f.input.launchVerified=async()=>{entered();return pending}
 const s=createWindowsTunnelSupervisor(f.input)
 const launching=s.start({port:1234,deviceToken});launching.catch(()=>{})
 await started;let stopped=false
 const stop=s.stop().then(()=>{stopped=true})
 await new Promise(r=>setImmediate(r));assert.equal(stopped,false)
 release({stop:async()=>{lateStop++}});await assert.rejects(launching);await stop
 assert.equal(lateStop,1)
})
test('callback-free HTTP 200 does not satisfy readiness unless native guard owns exact listener',async t=>{
 const f=await fixture(t)
 let requests=0;const launch=f.input.launchVerified
 f.input.launchVerified=async o=>{const p=await launch(o);return {...p,ownsListener:async()=>false}}
 f.input.request=async()=>{requests++;return new Response('{}',{status:200})}
 const s=createWindowsTunnelSupervisor(f.input)
 await assert.rejects(s.start({port:1234,deviceToken}))
 assert.equal(requests,0)
 assert.ok((await readdir(f.root)).includes('startup.lock'))
})
test('stop failure is surfaced and exact owned latch/files retained; no replacement or false stopped',async t=>{
 const f=await fixture(t),launch=f.input.launchVerified
 f.input.launchVerified=async o=>{const p=await launch(o);return o.operation==='run'?{...p,stop:async()=>{throw Error('fixture stop failure')}}:p}
 const s=createWindowsTunnelSupervisor(f.input)
 await s.start({port:1234,deviceToken})
 await assert.rejects(s.stop(),/DOT_TUNNEL_STOP_UNCONFIRMED/)
 await assert.rejects(s.stop(),/DOT_TUNNEL_STOP_UNCONFIRMED/)
 assert.ok((await readdir(f.root)).includes('startup.lock'))
 assert.ok((await readdir(f.root)).some(x=>x.startsWith('run-')))
 await assert.rejects(s.start({port:1234,deviceToken}))
 assert.deepEqual(f.launches(),['doctor','run'])
})
test('unverified protected root refuses before any credential or profile creation',async t=>{
 const f=await fixture(t);f.input.verifyProtected=async()=>{throw Error('root ACL denied')}
 await assert.rejects(createWindowsTunnelSupervisor(f.input).start({port:1234,deviceToken}))
 assert.equal(f.keyReads(),0);assert.deepEqual(f.launches(),[]);assert.deepEqual(await readdir(f.root),['tunnel-client.exe'])
})

test('official successful poll metric must be nonzero and fresh, local readiness is not proof',async()=>{
 const {freshSuccessfulPoll}=await import('./tunnel-supervisor.mjs')
 const began=1_700_000_000_000,now=began+30000
 const sample=x=>new Response('commands_poll_last_successful_timestamp_seconds{label="synthetic"} '+x+'\n')
 assert.equal(await freshSuccessfulPoll(sample('0'),began,now),false)
 assert.equal(await freshSuccessfulPoll(sample('1699999000'),began,now),false)
 assert.equal(await freshSuccessfulPoll(sample('1700000010'),began,now),true)
 assert.equal(await freshSuccessfulPoll(sample('1700000090'),began,now),false)
 assert.equal(await freshSuccessfulPoll(new Response('unrelated 1\n'),began,now),false)
})

test('enrollment cannot proceed on a ready but unauthenticated poll, verified fresh poll releases only after stop',async t=>{
 let f=await fixture(t)
 f.input.request=async url=>new Response(url.endsWith('/metrics')?'commands_poll_last_successful_timestamp_seconds 0\n':'{}')
 let s=createWindowsTunnelSupervisor(f.input)
 await assert.rejects(s.start({port:1234,deviceToken,requireSuccessfulPoll:true}))
 assert.equal(f.stops(),2);assert.ok((await readdir(f.root)).includes('startup.lock'))
 f=await fixture(t)
 f.input.now=()=>1700000000000
 f.input.request=async url=>new Response(url.endsWith('/metrics')?'commands_poll_last_successful_timestamp_seconds 1700000000\n':'{}')
 s=createWindowsTunnelSupervisor(f.input)
 await s.start({port:1234,deviceToken,requireSuccessfulPoll:true});await s.stop()
 assert.deepEqual(await readdir(f.root),['tunnel-client.exe'])
})

test('stage receipt is fixed and failures identify pre-latch vs post-latch',async t=>{
 let f=await fixture(t),stages=[]
 f.input.verifyProtected=async()=>{throw Error('private unsafe detail')}
 let s=createWindowsTunnelSupervisor(f.input)
 await assert.rejects(s.start({port:1234,deviceToken,onStage:stage=>stages.push(stage)}),/DOT_TUNNEL_FAILED_PROTECTED_ROOT/)
 assert.deepEqual(stages,['PROTECTED_ROOT']);assert.ok(!(await readdir(f.root)).includes('startup.lock'))
 f=await fixture(t,{doctorCode:1});stages=[]
 s=createWindowsTunnelSupervisor(f.input)
 await assert.rejects(s.start({port:1234,deviceToken,onStage:stage=>stages.push(stage)}),/DOT_TUNNEL_FAILED_DOCTOR_WAIT/)
 assert.ok(stages.includes('LATCH_CREATE'));assert.ok(stages.includes('DOCTOR_WAIT'));assert.ok((await readdir(f.root)).includes('startup.lock'))
})
