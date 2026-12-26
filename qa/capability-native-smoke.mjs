// Isolated Mac native packaging test: no ordinary app starts, no user profiles,
// system secrets, network destinations or cloud calls. No window is ever shown.
import {mkdtemp,writeFile,mkdir,readFile,rm,copyFile,readdir,realpath} from 'node:fs/promises'
import {tmpdir,homedir} from 'node:os'
import {join,resolve,dirname} from 'node:path'
import {execFileSync} from 'node:child_process'
import {createRequire} from 'node:module'
import {createHash} from 'node:crypto'
const require=createRequire(new URL('../native/desktop/build.mjs',import.meta.url))
const {packager}=await import(require.resolve('@electron/packager'))
const {extractAll}=await import(require.resolve('@electron/asar'))
const [asar,zipDir]=process.argv.slice(2)
if(!asar||!zipDir)throw Error('CANDIDATE_AND_CACHE_REQUIRED')
const tmp=await realpath(await mkdtemp(join(tmpdir(),'mogup-native56-')))
const src=join(tmp,'src'),profile=join(tmp,'profile'),out=join(tmp,'out')
try{
 await mkdir(src);await mkdir(profile);await mkdir(out);await mkdir(join(src,'editor'))
 extractAll(asar,join(src,'editor'))
 await writeFile(join(src,'package.json'),JSON.stringify({name:'mogup-56-offline-qa',version:'1.0.0',main:'main.mjs',type:'module'}))
 await writeFile(join(src,'main.mjs'),`import {app,BrowserWindow,session,ipcMain} from 'electron'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {attachDotEditor} from './editor/dot-native-editor.mjs'
import {localDelegationStore,localConnectionDisclosure} from './editor/dot-delegation-store.mjs'
import {files,mime,readStaticAsset} from './editor/static-assets.mjs'
const profile=process.env.MOGUP_SYNTHETIC_PROFILE
app.setPath('userData',profile);app.setPath('sessionData',profile);app.setAppLogsPath(join(profile,'logs'));app.setActivationPolicy('prohibited')
app.commandLine.appendSwitch('disable-background-networking')
let win,server,editor;const timeout=setTimeout(()=>app.exit(2),20000)
async function run(){await app.whenReady();app.dock?.hide()
 server=createServer(async(req,res)=>{const name=req.url.slice(1)||'index.html';if(req.url==='/agent'){res.setHeader('content-type','application/json');res.end(JSON.stringify({codex:'signedOut',selected:'dot',providers:[]}));return}
 if(req.method!=='GET'||!files.has(name)){res.writeHead(404);res.end();return}res.setHeader('content-type',mime[name.split('.').at(-1)]||'application/octet-stream');res.end(await readStaticAsset(name,new URL('./editor/server.mjs',import.meta.url)))})
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port
 session.defaultSession.webRequest.onBeforeRequest((d,cb)=>cb({cancel:!d.url.startsWith(origin+'/')&&!d.url.startsWith('data:')&&!d.url.startsWith('blob:'+origin+'/')}))
 session.defaultSession.setPermissionRequestHandler((_w,_p,cb)=>cb(false))
 win=new BrowserWindow({show:false,skipTaskbar:true,width:900,height:700,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false,preload:fileURLToPath(new URL('./editor/dot-preload.cjs',import.meta.url)),additionalArguments:['--mogup-share-scene-preload','--mogup-dot-v3-preload']}})
 let scene;editor=attachDotEditor({win,origin,ipcMain,localRuntimeFactory:async deps=>{scene=deps.scene;return {control:async()=>({ok:true,value:{paired:true,activeFrameConsent:true,delegationPreferenceVersion:1}}),close:async()=>{}}},delegationStore:localDelegationStore(profile),connectionDisclosure:localConnectionDisclosure(profile)})
 await win.loadURL(origin+'/')
 const q=script=>win.webContents.executeJavaScript(script)
 assert.equal(win.isVisible(),false);assert.equal(await q('typeof window.mogupDot.submit'), 'function')
 assert.equal(await q('typeof require'), 'undefined');assert.equal((await q('mogupDot.status()')).value.connectionDisclosureRequired,true)
 assert.equal((await q("mogupDot.submit('fixture',1)")).error,'NO_SHARED_FRAME')
 assert.equal((await q('mogupDot.delegation()')).error,'DOT_PREFERENCES_UNAVAILABLE')
 assert.equal((await scene('scene_render',{})).error,'PERMISSION_DENIED');assert.equal(win.isVisible(),false)
 // Signed trust mismatch produces a null manager in ordinary main. Prove the same
 // renderer stays alive, rejects submit and can still open ordinary app content.
 await editor.close();editor=attachDotEditor({win,origin,ipcMain,manager:null,localRuntimeFactory:null})
 assert.deepEqual((await q('mogupDot.status()')).value,{paired:false,runtimeUnavailable:true})
 assert.equal((await q("mogupDot.submit('sentinel',1)")).error,'DOT_RUNTIME_UNAVAILABLE')
 assert.equal(await q("document.readyState"),'complete');assert.equal(win.isDestroyed(),false)
 writeFileSync(join(profile,'receipt.json'),JSON.stringify({electron:process.versions.electron,oldPolicySoftUnavailable:true,sandboxedPreload:true,hiddenWindowGate:true,legacyConsentPreserved:true,noExternalNetwork:true}))
}
run().then(async()=>{clearTimeout(timeout);await editor?.close();win?.destroy();server?.close();app.exit(0)}).catch(()=>app.exit(3))`)
 const [appDir]=await packager({dir:src,name:'Mogup56 Native QA',platform:'darwin',arch:'arm64',electronVersion:'45.8.2',electronZipDir:resolve(zipDir),out,asar:true,prune:false,appBundleId:'studio.mogup.qa.private56',extendInfo:{LSUIElement:true}})
 const bin=join(appDir,'Mogup56 Native QA.app','Contents','MacOS','Mogup56 Native QA')
 execFileSync(bin,[`--user-data-dir=${profile}`,'--disable-background-networking','--disable-sync','--disable-breakpad','--password-store=basic'],{timeout:30000,stdio:'ignore',env:{HOME:tmp,PATH:'/usr/bin:/bin:/usr/sbin:/sbin',TMPDIR:tmp,MOGUP_SYNTHETIC_PROFILE:profile}})
 const proof=JSON.parse(await readFile(join(profile,'receipt.json'),'utf8'));console.log(JSON.stringify({...proof,artifactSHA:createHash('sha256').update(await readFile(asar)).digest('hex')}))
}finally{await rm(tmp,{recursive:true,force:true})}
