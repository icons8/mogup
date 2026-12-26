import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,mkdir,writeFile,readFile,rm,access} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {digest} from '../../../native/desktop/releases.mjs'
import {installedFixturePublicKeys} from '../../compatibility/dot-installed-fixtures.mjs'
import {fixtureFeed} from './feed.mjs'
import {signedUpdateSmoke} from './updater-smoke.mjs'
import {standardCatalog} from '../../compatibility/mac-dot-catalog.mjs'
import {measureInstalledMatrix} from './measure.mjs'
import {installedRun} from './guest-runner.mjs'
import {buildControl} from '../../../native/desktop/dot-fixture-control.mjs'
import {createRequire} from 'node:module'
import {pathToFileURL} from 'node:url'
const repo='example-owner/example-releases'
const require=createRequire(new URL('../../../native/desktop/package.json',import.meta.url))
const asar=await import(pathToFileURL(require.resolve('@electron/asar')))
const artifacts=['1.0.0','1.0.1','1.0.2'].map(version=>({version,body:Buffer.from('fixture '+version)})),h=s=>digest(Buffer.from(s)),ref=a=>({version:a.version,sha256:digest(a.body),size:a.body.length})
test('unmodified updater/transport signature, content, disk commit and cold selection for three artifacts; no attestable result',async()=>{
 const r=await signedUpdateSmoke(artifacts)
 assert.equal(r.attestable,false);assert.deepEqual(r.seen,artifacts.map(ref))
 await assert.rejects(signedUpdateSmoke(artifacts,async(u,r)=>!u.endsWith('/latest')?new Response('wrong'):r),/refused/)
 await assert.rejects(signedUpdateSmoke(artifacts,async(u,r)=>{if(!u.endsWith('/latest'))return r;const m=await r.json();return Response.json({...m,signature:'AAAA'})}),/refused/)
})
test('private collector sees only signed test feed head/current body, no remote or control endpoint',async()=>{
 const f=fixtureFeed(artifacts),{channel}=f.feed
 const get=async(p,c=channel)=>f.request(f.feed.url+p,{headers:{'x-mogup-channel':c}})
 assert.equal((await get('/v1/latest','other')).status,403)
 assert.equal((await get('/v1/1.0.2')).status,404)
 assert.equal((await get('/advance')).status,404)
 assert.equal((await get('/v1/1.0.0')).status,200);f.advance();assert.equal((await get('/v1/1.0.0')).status,404)
})
test('control builder preserves actual code incl executable, produces independent SHA + inert marker, refuses overwrite',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'fixture-control-tool-test-'));t.after(()=>rm(dir,{recursive:true,force:true}))
 const src=join(dir,'src'),out=join(dir,'control'),arch=join(dir,'candidate.asar')
 await mkdir(src);await writeFile(join(src,'app.mjs'),'export const test=true',{mode:0o755});await asar.createPackage(src,arch)
 const input={candidatePath:arch,version:'1.0.1',controlVersion:'1.0.2',out},r=await buildControl(input)
 assert.notEqual(r.candidate.sha256,r.control.sha256);assert.equal(digest(await readFile(join(out,'editor.control.asar'))),r.control.sha256)
 assert.deepEqual(JSON.parse(await readFile(join(out,'manifest.json'))),r.control)
 await assert.rejects(buildControl(input),{code:'EEXIST'});await assert.rejects(buildControl({...input,controlVersion:'1.0.0'}))
})
const catalog=await standardCatalog()
function syntheticNative({fault}={}){
 let cleanups=0,aborts=0
 const driver={measureTestedInstaller:async()=>h('test-dmg'),assertDisposable:async()=>({os:'macos',guestClass:'ephemeral-dedicated',network:'fixture-only',nativePromptObserver:true,productionCredentials:false}),async prepare(mode){
  const allowed=['preview','scene-only'].includes(mode),pixel=mode==='preview',paired=mode!=='unpaired',identity={fixtureId:h(mode),device:paired?h('device'+mode):null,subscription:paired?h('subscription'+mode):null,holder:h('holder')},document=h('doc'+mode)
  let phase=0,col='#112233',rev=0,transfers=0,token=''
  const active=()=>({...ref(artifacts[phase]),processStart:'process'+phase})
  const result=(attempt,ok,extra={})=>({attempt,completed:true,outcome:ok?'ok':'denied',...(ok?{receipt:h(attempt),...extra}:{reason:paired?'PERMISSION_DENIED':'NOT_PAIRED'})})
  return {active,installedFrom:async()=>({artifact:h(fault==='installerMismatch'?'other':'test-dmg'),nativeInstallReceipt:true,transactionDigest:h('native transaction '+mode)}),identity:async()=>({...identity,...(fault==='device'&&phase?{device:h('wrong')}: {})}),
   observe:async({challenge})=>{token=challenge;transfers=0;return {abort:async()=>{aborts++},finish:async()=>({challenge:token,coverage:'native-os-and-app',canarySeen:fault!=='observer',dropped:fault==='gap'?1:0,continuous:true,nativePrompts:fault==='osPrompt'?1:0,appPrompts:0,permissionWrites:fault==='scopeWrite'?1:0,previewTransfers:transfers+(fault==='leak'?1:0),signatureAccepted:fault!=='unverified',signedTarget:ref(artifacts[phase]),processStart:active().processStart})}},
   checkAndInstall:async()=>{phase++},waitActive:async()=>fault==='sameProcess'?{...active(),processStart:'process'+(phase-1)}:active(),
   localFrame:async()=>({color:col,revision:rev,document,extraneous:'NEVER_IN_TRACE'}),
   dotQuery:async({attempt})=>result(attempt,allowed,{color:col,document}),
   dotSetColor:async({attempt,color})=>{if(allowed&&fault!=='pretendEdit'){col=color;rev++}return result(attempt,allowed)},
   dotPreview:async({attempt})=>{if(pixel)transfers++;const x=result(attempt,pixel,{document,frameDigest:h('image'),bytes:50});return fault==='timeout'&&!pixel?{...x,reason:'TIMEOUT'}:x},
   observeInstalledCatalog:async()=>fault==='staleCatalog'?{...catalog,tools:catalog.tools.slice(0,11)}:catalog,dispose:async()=>{cleanups++}}
 }}
 return {driver,cleanups:()=>cleanups,aborts:()=>aborts}
}
function memoryFeed(a){const f=fixtureFeed(a);f.listen=async()=>({port:0,close:async()=>{}});return f}
test('collector derives all eight hops from independent reads, attempted edits/reversal, preview transfer and native observer; no signature in component tests',async()=>{
 const s=syntheticNative();const x=await measureInstalledMatrix({repo,driver:s.driver,artifacts,os:'macos',feedFactory:memoryFeed})
 assert.equal(s.cleanups(),4);assert.equal(x.record.traceSha256,digest(x.traceBytes));assert.equal(x.record.profiles.revoked.hops[0].editApplied,false)
 assert.equal(x.record.profiles.preview.hops[0].pixelTransfers,1);assert.equal(x.record.profiles['scene-only'].hops[0].pixelTransfers,0)
 assert.equal(x.record.profiles.preview.hops[1].after.sha256,ref(artifacts[2]).sha256);assert.equal('signature'in x,false);assert(!x.traceBytes.includes('NEVER_IN_TRACE'))
})
for(const fault of ['device','observer','gap','osPrompt','scopeWrite','leak','unverified','sameProcess','pretendEdit','timeout','staleCatalog'])test('no measured report: '+fault,async()=>{
 const s=syntheticNative({fault});await assert.rejects(measureInstalledMatrix({repo,driver:s.driver,artifacts,os:'macos',feedFactory:memoryFeed}),/DOT_PROMOTION_HOLD/);assert(s.cleanups()>0)
})
test('no enrollment: native runner stops before touching a machine or even opening stage files',{skip:!!installedFixturePublicKeys[process.platform==='win32'?'windows':process.platform==='darwin'?'macos':'unsupported']},async()=>{
 await assert.rejects(installedRun('/nonexistent-do-not-read','/nonexistent-do-not-write'),/not enrolled/)
})

test('full package evidence requires separately observed actual installer transaction in all fresh profiles',async()=>{
 const input={artifacts,os:'macos',feedFactory:memoryFeed,installer:{sha256:h('test-dmg')}}
 const good=await measureInstalledMatrix({repo,...input,driver:syntheticNative().driver})
 assert.equal(good.record.testedInstaller,h('test-dmg'))
 await assert.rejects(measureInstalledMatrix({repo,...input,driver:syntheticNative({fault:'installerMismatch'}).driver}),/installer readback/)
})
