// The public app and the private one on the same computer. The private one, and a build without a channel, keep every value.
import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {createPackage} from '@electron/asar'
import {cp,mkdir,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {PUBLIC_URL,program} from './releases.mjs'
import {appId} from './mac-sign.mjs'
import {makensisArgs} from './windows-installer.mjs'

const PRIVATE={url:'https://updates.fixture.invalid',channel:'fixture-channel',pub:'fixture'}
const PUBLIC={url:PUBLIC_URL,channel:'public',pub:'fixture'}
const source=name=>new URL(name,import.meta.url)
async function folder(t){
  const dir=await mkdtemp(join(tmpdir(),'mogup-two-apps-'))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  return dir
}
// Runs a script in a separate Node with a stand-in for Electron and returns what it wrote down.
async function run(dir,script){
  await writeFile(join(dir,'run.mjs'),script)
  return JSON.parse(execFileSync(process.execPath,[join(dir,'run.mjs')],{encoding:'utf8',timeout:30000}).trim().split('\n').at(-1))
}

async function launched(t,feed,{flag=false,platform='darwin',busy='',syscall,trial=false}={}){
  const dir=await folder(t)
  await cp(source('launch.mjs'),join(dir,'launch.mjs'))
  await cp(source('releases.mjs'),join(dir,trial?'real.mjs':'releases.mjs'))
  // A downloaded version on its first launch.
  if(trial)await writeFile(join(dir,'releases.mjs'),`export * from './real.mjs'
    export const available=async()=>({file:${JSON.stringify(join(dir,'editor'))},version:'0.4.0',trial:true,retry:async()=>{globalThis.kept='kept for another launch'}})`)
  if(feed)await writeFile(join(dir,'feed.json'),JSON.stringify(feed))
  await mkdir(join(dir,'editor'))
  await writeFile(join(dir,'editor/main.mjs'),busy
    ? `export const start=()=>{throw Object.assign(Error("The folder is busy"),${JSON.stringify({code:busy,syscall})})}`
    : 'export const start=options=>{log.push(["start",options.port,options.dir]);console.log(JSON.stringify(log))}')
  const log=await run(dir,`import {registerHooks} from 'node:module'
    Object.defineProperty(process,'platform',{value:${JSON.stringify(platform)}})
    globalThis.log=[]
    const paths={appData:'/data',userData:'/data/mogup'}
    globalThis.electron={dialog:{showErrorBox:(...a)=>{if(!${!!busy})throw Error(a.join());console.log(JSON.stringify(a.concat(globalThis.kept??[])))}},net:{},app:{
      relaunch(){},exit(){console.log('["the version is refused"]')},
      commandLine:{getSwitchValue:()=>'',hasSwitch:name=>${flag}&&name==='user-data-dir',appendSwitch(){}},
      getVersion:()=>'0.3.0',getPath:name=>paths[name],quit(){},
      setPath:(name,path)=>{log.push(['setPath',name,path]);paths[name]=path},setName:name=>log.push(['setName',name]),
      requestSingleInstanceLock:()=>{log.push(['lock',paths.userData]);return true},whenReady:async()=>{}}}
    registerHooks({resolve:(name,context,next)=>name==='electron'
      ? {url:'data:text/javascript,export const {app,dialog,net}=globalThis.electron',shortCircuit:true} : next(name,context)})
    await import('./launch.mjs')`)
  return JSON.parse(JSON.stringify(log).replaceAll('\\\\','/'))
}

test('a busy port is named, and another program may hold it',async t=>{
  for(const [feed,port] of [[PUBLIC,28174],[PRIVATE,49173]]) {
    const [title,text]=await launched(t,feed,{busy:'EADDRINUSE'})
    assert.equal(title,'Could not open Mogup')
    assert.match(text,new RegExp(`different program is using port ${port}\\. Close it and open Mogup again`))
  }
  assert.deepEqual(await launched(t,PUBLIC,{busy:'STORAGE_BUSY'}),['Could not open Mogup','The folder is busy'])
  // On Windows a connection of another program can hold the port. No access to a file is something else.
  const [,text]=await launched(t,PUBLIC,{busy:'EACCES',syscall:'listen'})
  assert.match(text,new RegExp(`different program is using port ${program(PUBLIC).port}\\. Close it and open Mogup again`))
  const [title,other]=await launched(t,PUBLIC,{busy:'EACCES',syscall:'open'})
  assert.equal(title,'Could not open Mogup')
  assert.match(other,/^The folder is busy\.\n\nConnect to the internet and open Mogup again, or install the latest version from https:\/\/github\.com\/icons8\/mogup\/releases /)
  assert.deepEqual(await launched(t,PRIVATE,{busy:'EACCES',syscall:'open'}),['Could not open Mogup','The folder is busy'])
})
test('a new version is not refused because of a busy port, a busy folder or a changing network',async t=>{
  for(const busy of ['EADDRINUSE','STORAGE_BUSY','NETWORK_CHANGED'])
    assert.equal((await launched(t,PUBLIC,{busy,trial:true})).at(-1),'kept for another launch',busy)
  assert.equal((await launched(t,PUBLIC,{busy:'EACCES',syscall:'listen',trial:true})).at(-1),'kept for another launch')
  assert.deepEqual(await launched(t,PUBLIC,{busy:'EACCES',syscall:'open',trial:true}),['the version is refused'])
  assert.deepEqual(await launched(t,PUBLIC,{busy:'OTHER',trial:true}),['the version is refused'])
})
test('the public app has its own profile and port, set before the lock; the others start as before',async t=>{
  assert.deepEqual(await launched(t,PUBLIC),[['setPath','userData','/data/Mogup Public'],['setName','Mogup Public'],
    ['lock','/data/Mogup Public'],['start',28174,'/data/Mogup Public/editor-public']])
  // The name only decides which record of the Mac keychain is used. On Linux the window would lose its icon.
  assert.deepEqual((await launched(t,PUBLIC,{platform:'linux'})).map(([what])=>what),['setPath','lock','start'])
  for(const feed of [PRIVATE,null])
    assert.deepEqual(await launched(t,feed),[['lock','/data/mogup'],['start',49173,'/data/mogup/editor-v1']])
  // A profile named on the command line still wins.
  assert.deepEqual((await launched(t,PUBLIC,{flag:true})).find(([what])=>what==='lock'),['lock','/data/mogup'])
})

// Starts the real main.mjs up to its window and lists every use of Dot's helper, tunnel and protected storage.
// lost: for every load of the page, the request that Chromium drops in it. With it the window and its questions are listed too.
async function dotUse(t,feed,platform,{portBusy=false,folderBusy=false,lost=[],trial=false,healthy=true,exit=''}={}){
  return run(await folder(t),`import {registerHooks} from 'node:module'
    import {EventEmitter} from 'node:events'
    Object.defineProperty(process,'platform',{value:${JSON.stringify(platform)}})
    globalThis.used=[]
    const deep=()=>new Proxy(function(){},{get:(_,key)=>key==='then'?undefined:key===Symbol.toPrimitive?()=>'':deep(),apply:()=>deep(),construct:()=>deep()})
    const lost=${JSON.stringify(lost)},watched=lost.length>0,events=new EventEmitter,webRequest={onBeforeSendHeaders(){},onErrorOccurred(_filter,listener){webRequest.failed=listener}}
    const finish=()=>{console.log(JSON.stringify(used));process.exit(0)}
    // A running page objects to being left: it may have unsaved changes.
    let running=false
    const leave=()=>{let left=!running;if(running)events.emit('will-prevent-unload',{preventDefault(){left=true}});return left}
    const parts={session:{on(){},webRequest},on:(name,listener)=>events.on(name,listener),
      // The page has loaded and is only asked whether it works: what it loses now must not stop it.
      executeJavaScript:async()=>{webRequest.failed({error:'net::ERR_NETWORK_CHANGED',resourceType:'script'});return ${healthy}},
      forcefullyCrashRenderer(){used.push('stopped');running=false}}
    const web=new Proxy(deep(),{get:(target,key)=>parts[key]??target[key]})
    const loadURL=async()=>{
      if(!leave())throw Error('The page stayed')
      used.push('page')
      const {error='net::ERR_NETWORK_CHANGED',resourceType,closed}=lost.shift()??{},failed=error=>{throw Object.assign(Error(error),{code:error.replace('net::','')})}
      // Electron reports the interrupted load first and closes the window after that.
      const close=()=>{events.emit('close');setTimeout(()=>events.emit('closed'),50);setTimeout(finish,1000)}
      if(closed==='loading'){close();failed('net::ERR_FAILED')}
      if(closed==='waiting')setTimeout(close,100)
      if(resourceType==='mainFrame')failed(error)
      running=true
      if(resourceType)webRequest.failed({error,resourceType})
      if(!running)failed('net::ERR_FAILED')
    }
    const shown={loadURL,webContents:web,on:(name,listener)=>events.on(name,listener),show(){if(watched)used.push('window')}}
    const page=()=>new Proxy(deep(),{get:(target,key)=>shown[key]??target[key]})
    globalThis.electron={app:Object.assign(new EventEmitter,{setName(){},getPath:()=>'/data',quit(){}}),net:{fetch:async()=>{throw Error('offline')},request:()=>{throw Error('offline')}},nativeTheme:{},shell:{},ipcMain:new EventEmitter,
      safeStorage:new Proxy({},{get:(_,key)=>{used.push('safeStorage.'+String(key))}}),powerMonitor:new EventEmitter,dialog:{showMessageBoxSync(){used.push('question');return 1}},
      Menu:{setApplicationMenu(){},buildFromTemplate(){}},BrowserWindow:function(){return page()}}
    globalThis.server=()=>Object.assign(new EventEmitter,{listen(port){used.push('port '+port);setImmediate(()=>${portBusy}?this.emit('error',Error('EADDRINUSE')):this.emit('listening'))},close(){}})
    const stand={
      electron:'export const {app,BrowserWindow,dialog,Menu,nativeTheme,shell,ipcMain,net,safeStorage,powerMonitor,session}=globalThis.electron',
      './dot-trusted-manager.mjs':'export const openTrustedManager=()=>{used.push("manager");return {}}',
      './dot-helper.mjs':'export const localHelper=()=>{used.push("helper");return {}}',
      './dot-native-editor.mjs':'export const attachDotEditor=o=>{used.push(["manager","localRuntimeFactory","helper"].filter(k=>o[k]).join("+")||"nothing given");return {}}',
      './dot-delegation-store.mjs':'export const localDelegationStore=()=>{},localConnectionDisclosure=()=>{}',
      './damaged-storage.mjs':'export const attachDamagedStorage=()=>({saveBroken:async()=>{used.push("database");if(${folderBusy})throw Error("STORAGE_BUSY")}})',
      './cycles.mjs':'export const finalFrame=0,logRendersTo=()=>{},stopFinal=()=>{},shutdownFinal=()=>{},resumeFinal=()=>{}',
      './server.mjs':'export const studioServer=()=>server(),localStyleRefs=async()=>{}',
      './codex.mjs':'export const loginState=async()=>{},loginCodex=0,codexCatalog=async()=>{},codexRequest=0',
      './mmx.mjs':'export const connectorProfiles=()=>[]',
      './image-providers.mjs':'export const proxyFetch=()=>{}',
      './install.mjs':'export const installer=()=>{}'}
    const real={'./exit-question.mjs':${JSON.stringify(source('../../server/exit-question.mjs').href)}}
    if(${!!exit}){
      Object.assign(parts,{mainFrame:{},getURL:()=>'http://127.0.0.1:49173/',isCrashed:()=>false,isDestroyed:()=>false,send(_name,ending){used.push(ending?'save':'asked')}})
      Object.assign(shown,{isDestroyed:()=>false,destroy(){used.push('closed');events.emit('closed')}})
      electron.app.relaunch=()=>used.push('relaunch')
      stand['./cycles.mjs']=stand['./cycles.mjs'].replace('shutdownFinal=()=>{}','shutdownFinal=()=>{used.push("renders stop")}')
      stand['./releases.mjs']='export * from '+${JSON.stringify(JSON.stringify(source('releases.mjs').href))}+';export const updates=o=>{globalThis.restart=o.restart;return {check(){}}}'
    }
    // Ways to close, as Electron reports them. True: Mogup stays open.
    const by=(emitter,name)=>{let kept=false;emitter.emit(name,{preventDefault(){kept=true}});return kept}
    const quit=()=>by(electron.app,'before-quit'),cross=()=>by(events,'close')
    const say=value=>electron.ipcMain.emit('mogup-exit:answer',{sender:web,senderFrame:parts.mainFrame},value)
    registerHooks({resolve:(name,context,next)=>real[name] ? {url:real[name],shortCircuit:true} : stand[name]
      ? {url:'data:text/javascript,'+encodeURIComponent(stand[name]),shortCircuit:true} : next(name,context)})
    const {start}=await import(${JSON.stringify(source('main.mjs').href)})
    await start({dir:'/data/x',feed:${JSON.stringify(feed)},version:'0.3.0',trial:${trial}}).then(()=>{if(watched)leave()},e=>used.push(e.message,...e.code?[e.code]:[]))
    ${exit}
    finish()`)
}

test('Mogup asks the page before it closes, and until the person agrees nothing stops',async t=>{
  const after=async exit=>(await dotUse(t,PUBLIC,'darwin',{exit})).slice(4)
  // Cmd+Q, then the cross while the window of the page is open, then Cancel, then the cross again and Close.
  assert.deepEqual(await after(`used.push(quit());say('shown');used.push(cross());say('stay');used.push(cross());say('close');used.push(quit())`),
    ['asked',true,'asked',true,'asked',true,'closed','renders stop',false])
  // An update restarts Mogup only after the person agrees. After Cancel an ordinary exit does not restart it.
  const update=`electron.app.quit=()=>used.push(quit());const again=async()=>{used.push(await restart());await new Promise(r=>setTimeout(r,400))};await again();`
  assert.deepEqual(await after(update+`say('close')`),[true,'asked',true,'relaunch','closed'])
  assert.deepEqual(await after(update+`say('shown');say('stay');cross();say('close')`),[true,'asked',true,'asked','closed'])
  assert.deepEqual(await after(update+`say('stay');await again();say('close')`),[true,'asked',true,true,'asked',true,'relaunch','closed'])
  // The computer shuts down: the page only saves, and a stopped shutdown leaves Mogup open.
  assert.deepEqual(await after(`electron.powerMonitor.emit('shutdown');say('saved');used.push(quit());say('saved')`),['save','save',true,'closed'])
  // Windows waits for the page to save, then Mogup closes by itself. It does not start again, even if an update was about to.
  const windows=`used.push(by(events,'query-session-end'),by(events,'query-session-end'),quit());say('saved')`
  assert.deepEqual(await after(windows),['save',true,true,true,'closed'])
  assert.deepEqual(await after(update+windows),[true,'asked',true,'save',true,true,true,'closed'])
})

test('the public app never looks for the Dot helper, its tunnel or its protected storage',async t=>{
  for(const platform of ['darwin','win32'])assert.deepEqual(await dotUse(t,PUBLIC,platform),['port 49173','nothing given','database','page'],platform)
  for(const feed of [PRIVATE,null]){
    assert.deepEqual(await dotUse(t,feed,'darwin'),['port 49173','manager','helper','manager+helper','database','page'])
    assert.deepEqual(await dotUse(t,feed,'win32'),['port 49173','manager','helper','manager+localRuntimeFactory+helper','database','page'])
  }
})

test('the database is looked at after the port is taken and before the page opens',async t=>{
  // Another copy of Mogup holds the port: its database is open and must not be touched.
  assert.deepEqual(await dotUse(t,PUBLIC,'darwin',{portBusy:true}),['port 49173','EADDRINUSE'])
  assert.deepEqual(await dotUse(t,PUBLIC,'darwin',{folderBusy:true}),['port 49173','nothing given','database','STORAGE_BUSY'])
})

test('a page that lost its scripts to a changing network is loaded again, at most three times, before the window is shown',async t=>{
  const script={resourceType:'script'},page={resourceType:'mainFrame'},before=['port 49173','nothing given','database']
  const opened=async(lost,options)=>{
    const all=await dotUse(t,PUBLIC,'darwin',{lost,...options})
    assert.deepEqual(all.splice(0,before.length),before)
    return all
  }
  // The question at the end is of the open window. A page without a script is stopped at once, before it opens the projects.
  const ready=['page','window','question'],half=['page','stopped']
  assert.deepEqual(await opened([{}]),ready)
  for(const lost of [script,{resourceType:'stylesheet'}])assert.deepEqual(await opened([lost]),[...half,...ready],lost.resourceType)
  assert.deepEqual(await opened([page]),['page',...ready])
  assert.deepEqual(await opened([script,page]),[...half,'page',...ready])
  assert.deepEqual(await opened([script],{trial:true}),[...half,...ready],'a new version that opens after that is accepted')
  const text='The editor did not load because the network connection of this computer kept changing. Wait until the connection is steady and open Mogup again.'
  for(const trial of [false,true])assert.deepEqual(await opened([script,page,script,script],{trial}),[...half,'page',...half,text,'NETWORK_CHANGED'])
  // A lost picture or a request of the running page does not break the editor.
  for(const resourceType of ['image','font','xhr'])assert.deepEqual(await opened([{resourceType}]),ready,resourceType)
  // Any other error is not of the network: nothing is repeated, and a broken new version is refused.
  assert.deepEqual(await opened([{...page,error:'net::ERR_CONNECTION_REFUSED'}]),['page','net::ERR_CONNECTION_REFUSED','ERR_CONNECTION_REFUSED'])
  for(const lost of [{},{...script,error:'net::ERR_FAILED'}])
    assert.deepEqual(await opened([lost],{trial:true,healthy:false}),['page','Could not open the editor'])
  // Closed while the page loads or before the next load: no error, no window, no more loads.
  assert.deepEqual(await opened([{...script,closed:'waiting'}]),half)
  assert.deepEqual(await opened([{...page,closed:'waiting'}]),['page'])
  assert.deepEqual(await opened([{closed:'loading'}]),['page'])
  assert.deepEqual(await opened([script,{closed:'loading'}]),[...half,'page'])
})

test('each Mac app has the bundle id of its own channel, and mac-sign.mjs reads the channel from the app',async t=>{
  assert.equal(program(PUBLIC).bundleId,'studio.mogup.public')
  for(const feed of [PRIVATE,null])assert.equal(program(feed).bundleId,'studio.mogup.editor')
  assert.match(await readFile(source('build.mjs'),'utf8'),/appBundleId: program\(feed\)\.bundleId/)
  for(const feed of [PUBLIC,PRIVATE,null]){
    const dir=await folder(t),resources=join(dir,'Mogup.app/Contents/Resources'),packed=join(dir,'packed')
    await mkdir(resources,{recursive:true});await mkdir(packed)
    await writeFile(join(packed,'aaa.txt'),'Before the feed, ünicode')
    if(feed)await writeFile(join(packed,'feed.json'),JSON.stringify(feed))
    await createPackage(packed,join(resources,'app.asar'))
    assert.equal(appId(join(dir,'Mogup.app')),program(feed).bundleId)
  }
})

// What is left of setup.nsi for one of the two apps on a Mac.
function script(text,defined){
  const keep=[true],lines=[],names={}
  for(const line of text.split('\n').map(x=>x.trim())){
    const [,word,name,value]=/^!(ifdef|else|endif|define)\b\s*(\w+)?\s*(?:"(.*)")?/.exec(line)??[]
    if(word==='ifdef')keep.push(keep.at(-1)&&defined.includes(name))
    else if(word==='else')keep.push(!keep.pop()&&keep.at(-1))
    else if(word==='endif')keep.pop()
    else if(!keep.at(-1)||!line||line.startsWith(';'))continue
    else if(word==='define')names[name]=value
    else lines.push(line.replace(/\$\{(\w+)\}/g,(all,key)=>names[key]??all))
  }
  assert.equal(keep.length,1)
  return lines
}
const section=(lines,name)=>lines.slice(lines.indexOf(name)+1,lines.indexOf('SectionEnd',lines.indexOf(name)))
const KEY='HKCU "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\'

test('on Windows the private app installs and uninstalls as before',async()=>{
  const lines=script(await readFile(source('setup.nsi'),'utf8'),[])
  assert(lines.includes('InstallDir "$LOCALAPPDATA\\Programs\\Mogup"')&&lines.includes('StrCpy $INSTDIR "$LOCALAPPDATA\\Programs\\Mogup"'))
  assert.deepEqual(section(lines,'Section'),['SetShellVarContext current','SetOutPath "$INSTDIR"','SetOverwrite on','File /r "dist/Mogup-win32-x64/*"',
    'WriteUninstaller "$INSTDIR\\Uninstall.exe"','CreateShortcut "$SMPROGRAMS\\Mogup.lnk" "$INSTDIR\\Mogup.exe"','CreateShortcut "$DESKTOP\\Mogup.lnk" "$INSTDIR\\Mogup.exe"',
    `WriteRegStr ${KEY}Mogup" "DisplayName" "Mogup"`,`WriteRegStr ${KEY}Mogup" "DisplayVersion" "\${VERSION}"`,`WriteRegStr ${KEY}Mogup" "Publisher" "Icons8 LLC"`,`WriteRegStr ${KEY}Mogup" "DisplayIcon" "$INSTDIR\\Mogup.exe"`,
    `WriteRegStr ${KEY}Mogup" "UninstallString" '"$INSTDIR\\Uninstall.exe"'`,'IfSilent +2',`Exec '"$INSTDIR\\Mogup.exe"'`])
  assert.deepEqual(section(lines,'Section "Uninstall"'),['SetShellVarContext current','StrCmp $INSTDIR "$LOCALAPPDATA\\Programs\\Mogup" 0 done',
    'Delete "$SMPROGRAMS\\Mogup.lnk"','Delete "$DESKTOP\\Mogup.lnk"',`DeleteRegKey ${KEY}Mogup"`,'!include "dist/remove-files.nsh"',
    'Delete "$INSTDIR\\Uninstall.exe"','RMDir "$INSTDIR"','done:'])
})

test('on Windows the public app has its own folder and entry and leaves the private one alone',async()=>{
  const lines=script(await readFile(source('setup.nsi'),'utf8'),['PUBLIC'])
  assert(lines.includes('InstallDir "$LOCALAPPDATA\\Programs\\Mogup Public"')&&lines.includes('StrCpy $INSTDIR "$LOCALAPPDATA\\Programs\\Mogup Public"'))
  assert(lines.includes('StrCmp $INSTDIR "$LOCALAPPDATA\\Programs\\Mogup Public" 0 done'))
  // The folder of the private app is only looked at.
  const other='IfFileExists "$LOCALAPPDATA\\Programs\\Mogup\\Mogup.exe"'
  for(const line of lines.filter(x=>/Programs\\Mogup[\\"]/.test(x)))assert(line.startsWith(other),line)
  for(const line of lines.filter(x=>x.includes('Uninstall\\')))assert(line.includes(KEY+'Mogup Public"'),line)
  const install=section(lines,'Section'),remove=section(lines,'Section "Uninstall"')
  const at=install.indexOf(other+' 0 +2')
  assert.deepEqual(install.slice(at-1,at+4),['StrCpy $0 "Mogup"',other+' 0 +2','StrCpy $0 "Mogup Public"',
    'CreateShortcut "$SMPROGRAMS\\$0.lnk" "$INSTDIR\\Mogup.exe"','CreateShortcut "$DESKTOP\\$0.lnk" "$INSTDIR\\Mogup.exe"'])
  assert(!install.some(x=>x.includes('\\Mogup.lnk')))
  const shared=remove.indexOf(other+' +3')
  assert.deepEqual(remove.slice(shared+1,shared+3),['Delete "$SMPROGRAMS\\Mogup.lnk"','Delete "$DESKTOP\\Mogup.lnk"'])
  assert.equal(remove.filter(x=>x.includes('\\Mogup.lnk')).length,2)
})

test('the Windows installer takes the channel from the app it packs',async t=>{
  for(const feed of [PUBLIC,PRIVATE,null]){
    const dir=await folder(t),packed=join(dir,'packed')
    await mkdir(join(dir,'resources'));await mkdir(packed)
    await writeFile(join(packed,'package.json'),'{}')
    if(feed)await writeFile(join(packed,'feed.json'),JSON.stringify(feed))
    await createPackage(packed,join(dir,'resources/app.asar'))
    assert.deepEqual(makensisArgs(dir,'0.3.0'),['-V2','-DVERSION=0.3.0',...feed===PUBLIC?['-DPUBLIC']:[],'setup.nsi'])
  }
})

test('an open Mogup is neither overwritten nor half removed',async()=>{
  for(const defined of [[],['PUBLIC']]){
    const lines=script(await readFile(source('setup.nsi'),'utf8'),defined)
    assert(lines.includes('AllowSkipFiles off'))
    const start=lines.indexOf('!macro StopIfOpen'),check=lines.slice(start+1,lines.indexOf('!macroend',start))
    // Mode "a" opens the file that is there without emptying it, and fails while the program runs.
    assert.deepEqual(check,['IfFileExists "$INSTDIR\\Mogup.exe" 0 free','again:','ClearErrors','FileOpen $0 "$INSTDIR\\Mogup.exe" a','IfErrors 0 close',
      'MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "Mogup is open. Close Mogup and press Retry." /SD IDCANCEL IDRETRY again','SetErrorLevel 2','Quit',
      'close:','FileClose $0','free:'])
    // The check is the last thing before the sections, so nothing is copied or deleted ahead of it.
    for(const name of ['Function .onInit','Function un.onInit']){
      const body=lines.slice(lines.indexOf(name)+1,lines.indexOf('FunctionEnd',lines.indexOf(name)))
      assert(lines.includes(name)&&body.at(-1)==='!insertmacro StopIfOpen',name)
      assert(!body.some(x=>/^(File|Delete|RMDir|Create|Write)/.test(x)))
    }
  }
})
