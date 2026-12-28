import { app, BrowserWindow, dialog, Menu, nativeTheme, shell, ipcMain, net, safeStorage, powerMonitor, session } from 'electron'
import {localDelegationStore,localConnectionDisclosure} from './dot-delegation-store.mjs'
import {attachDotEditor} from './dot-native-editor.mjs'
import {localHelper} from './dot-helper.mjs'
import {openTrustedManager} from './dot-trusted-manager.mjs'
import {attachDamagedStorage} from './damaged-storage.mjs'
import {attachExitQuestion} from './exit-question.mjs'
import {fileURLToPath} from 'node:url'
import { PUBLIC_URL, privateChannel, updates, releaseNotice, systemUpdateRequest } from './releases.mjs'
import { finalFrame, logRendersTo, stopFinal, shutdownFinal, resumeFinal } from './cycles.mjs'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

// IndexedDB belongs to this origin. Never fall back to a random port on restart.
let win, opening = false
function showEditor() {
  if (!win || opening) return
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
}

export async function start({dir,feed,version,trial,port=49173,privateTrial=false}) {
// Finder doesn't inherit the PATH set in the user's terminal.
if (!privateTrial && process.platform === 'darwin') {
  process.env.PATH = [join(homedir(), '.local/bin'), '/opt/homebrew/bin', '/usr/local/bin',
    process.env.PATH, '/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin'].join(':')
}

  // Keep the existing profile and update directory, including in older launchers.
  app.setName('Mogup')
  // The Dot helper, its tunnel and its saved access belong to the private app. The public one never looks for them.
  const publicApp=feed?.url===PUBLIC_URL
  const windowsDot=!privateTrial&&!publicApp&&process.platform==='win32'
  const windowsContext=windowsDot?{userData:app.getPath('userData'),publisherRoot:feed?.pub,moduleURL:import.meta.url,updateDir:dir,resourcesPath:process.resourcesPath,activeVersion:version,safeStorage}:null
  if(windowsDot&&(process.argv.includes('--mogup-dot-enroll-protected')||process.argv.includes('--mogup-dot-enroll-stdin')||process.argv.includes('--mogup-dot-enroll-diagnose'))){
    // Only after an ordinary successful signed editor launch has accepted the
    // version. Never let an enrollment-only run accept an untested trial.
    if(trial){process.stderr.write('DOT_WINDOWS_ORDINARY_TRIAL_REQUIRED\n');app.exit(2);return}
    let stage='PREFLIGHT'
    try{
      const protectedInput=process.argv.includes('--mogup-dot-enroll-protected'),diagnose=process.argv.includes('--mogup-dot-enroll-diagnose')
      if(protectedInput===diagnose||process.argv.includes('--mogup-dot-enroll-stdin'))throw Error('DOT_WINDOWS_PROTECTED_INPUT_REQUIRED')
      const {prepareWindowsEnrollment}=await import('./dot-runtime/windows/provisioning.mjs')
      const enroll=await prepareWindowsEnrollment(windowsContext)
      if(diagnose){stage='DIAGNOSE';await enroll.probe();process.stdout.write('DOT_WINDOWS_ENROLLMENT_DIAGNOSE_OK\n');app.exit(0);return}
      stage='PROTECTED_INPUT'
      const key=await enroll.readProtected()
      stage='VERIFY_AND_STORE'
      await enroll(key)
      process.stdout.write('DOT_WINDOWS_CREDENTIAL_ENROLLED\n')
      setImmediate(()=>app.quit());return
    }catch(e){const category=/^DOT_[A-Z0-9_]{1,80}$/.test(e?.message)?e.message:'DOT_WINDOWS_ENROLLMENT_FAILED';process.stderr.write('DOT_WINDOWS_ENROLLMENT_REFUSED_'+stage+'_'+category+'\n');app.exit(1);return}
  }
  const origin='http://127.0.0.1:'+port
  app.on('second-instance', showEditor)
  app.on('activate', showEditor)
  app.on('window-all-closed', () => app.quit())
  let draining=false, drained=false, dotEditor=null, exit=null
  app.on('before-quit', event=>{
    if(drained)return
    if(draining){event.preventDefault();return}
    // The renders and Dot stop only after the person has agreed: with Cancel they go on.
    if(win && exit?.ask()){event.preventDefault();return}
    const stopping=shutdownFinal()
    const dotStopping=windowsDot&&dotEditor?dotEditor.close():null
    if (stopping||dotStopping) {
      // Await only owned tasks; native guard/Job Object and persistent fault
      // latch prevent re-entry if shutdown cannot be confirmed.
      draining=true
      event.preventDefault()
      Promise.allSettled([stopping,dotStopping]).then(results=>{
        if(dotStopping&&results[1].status==='rejected')process.stderr.write('DOT_WINDOWS_STOP_UNCONFIRMED\n')
        if(!draining)return // meanwhile the page has asked, and the person stays
        drained=true;app.quit()
      })
    }
  })
  let restarting=false, relaunching=false, reopening=false
  const notice=releaseNotice({version,request:(url,options)=>net.fetch(url,options)})
  const updater=privateTrial?null:!feed?notice:updates({dir,feed,version,notice:feed.url===PUBLIC_URL?notice:null,request:systemUpdateRequest(net,feed),restart:async()=>{
    if (!win || restarting || !await win.webContents.executeJavaScript('window.canRestartForUpdate?.() === true')) return false
    restarting=true
    setTimeout(async()=>{
      if(!win || !await win.webContents.executeJavaScript('window.canRestartForUpdate?.() === true').catch(()=>false)) {
        restarting=false
        return
      }
      relaunching=true
      app.quit()
    },250)
    return true
  }})
  const key=randomUUID()
  let server
  if(privateTrial){
    // Private acceptance is synthetic-only. No account/catalog/style reads, CLI,
    // renderer remote HTTP, external render workers or updater.
    const {privateTrialServer}=await import('./private-trial-server.mjs')
    server=privateTrialServer({version,key})
  }else{
    const {studioServer,localStyleRefs}=await import('./server.mjs')
    const {loginCodex,codexCatalog,codexRequest}=await import('./codex.mjs')
    const {connectorProfiles}=await import('./mmx.mjs')
    const {proxyFetch}=await import('./image-providers.mjs')
    logRendersTo(join(app.getPath('userData'),'render.log'))
    const {installer}=await import('./install.mjs')
    // An app opened from Finder has no proxy variables, only the proxy of the system.
    const systemProxy=async site=>{
      const [,host]=(await session.defaultSession.resolveProxy(site)).match(/^PROXY ([^;\s]+)/) || []
      return host ? {HTTPS_PROXY:'http://'+host} : {}
    }
    const throughSystemProxy=(run,site)=>run && (async options=>run({...options,env:{...await systemProxy(site),...process.env}}))
    server=studioServer({},proxyFetch(async url=>({...await systemProxy(url),...process.env})),codexRequest,{version,updater,finalFrame,fontFolder:join(app.getPath('userData'),'fonts'),
      languages:{folder:join(app.getPath('userData'),'languages'),open:folder=>shell.openPath(folder),trash:file=>shell.trashItem(file)},voiceKey:process.env.MOGUP_VOICE_API_KEY,
      login:loginCodex,install:throughSystemProxy(installer('gpt'),'https://chatgpt.com'),catalog:await codexCatalog(),styleRefs:await localStyleRefs(),
      // The person signs in in the browser or a terminal. After that Mogup comes back by itself.
      showEditor:()=>{showEditor();app.focus({steal:true})}
    },connectorProfiles(process.env,{proxy:()=>systemProxy('https://api.anthropic.com')}).map(p=>p.install?{...p,install:throughSystemProxy(p.install,'https://claude.ai')}:p),key)
  }
  server.listen(port, '127.0.0.1')
  await once(server, 'listening')
  app.on('will-quit', () => server.close())
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(process.platform === 'darwin' ? [{ role: 'appMenu', label: 'Mogup' }] : []),
    { role: 'fileMenu', label: 'File' }, { role: 'editMenu', label: 'Edit' },
    { role: 'windowMenu', label: 'Window' },
  ]))
  win = new BrowserWindow({
    width: 1420, height: 924, minWidth: 1024, minHeight: 680,
    title: 'Mogup', show: false, backgroundColor: nativeTheme.shouldUseDarkColors ? '#232427' : '#f7f8fa',
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, preload:fileURLToPath(new URL('./dot-preload.cjs',import.meta.url)), 
      // The editor shows Dot only when it gets the Dot API.
      additionalArguments:['--mogup-share-scene-preload',...(privateChannel(feed)?['--mogup-dot-v3-preload']:[]),'--mogup-storage-preload','--mogup-exit-preload'] },
  })
  const web = win.webContents
  const storage=attachDamagedStorage({win,ipcMain,origin,storagePath:web.session.storagePath,shell})
  let dotManager=null;if(!publicApp)try{dotManager=openTrustedManager('editor',{bootstrapPublicRoot:privateTrial?null:feed?.pub,moduleURL:import.meta.url,updateDir:dir})}catch{}
  const localRuntimeFactory=windowsDot?async ({scene,visible,signal,recover})=>{
    const {openProvisionedWindowsDot}=await import('./dot-runtime/windows/provisioning.mjs')
    return openProvisionedWindowsDot({...windowsContext,scene,visible,signal,recover})
  }:null
  dotEditor=attachDotEditor({win,ipcMain,origin,manager:dotManager,localRuntimeFactory,helper:dotManager?localHelper():null,dialog,delegationStore:localDelegationStore(app.getPath('userData')),connectionDisclosure:localConnectionDisclosure(app.getPath('userData'))})
  powerMonitor.on('resume',()=>dotEditor.wake())
  exit=attachExitQuestion({win,ipcMain,dialog,origin,ready:()=>!opening && !reopening,show:showEditor,again:()=>relaunching,
    // Closing the window quits the app. The page has already said what it had to, so it is not asked again.
    leave(shutdown){ if(relaunching && !shutdown)app.relaunch(); win.destroy() },
    stay(){
      // While the editor opened again, closing went on without a question and may have stopped the renders already.
      restarting=relaunching=draining=drained=false
      resumeFinal()
      if(web.isCrashed()) void reopen(true)
    },
  })
  powerMonitor.on('shutdown',()=>exit.end())
  win.on('query-session-end',event=>exit.hold(event))
  if(privateTrial){
    web.session.setPermissionCheckHandler(()=>false)
    web.session.setPermissionRequestHandler((_w,_p,done)=>done(false))
    web.session.on('will-download',e=>e.preventDefault())
    web.session.webRequest.onBeforeRequest((req,done)=>{
      let u;try{u=new URL(req.url)}catch{return done({cancel:true})}
      done({cancel:!(u.origin===origin||u.protocol==='data:'||u.protocol==='blob:')})
    })
  }
  // The page cannot see whether its file was saved or canceled in the save dialog.
  web.session.on('will-download',(_event,item)=>{
    const url=item.getURL()
    // Otherwise the save dialog is named after the inner address of the file.
    item.setSaveDialogOptions({title:'Save file'})
    item.once('done',(_e,state)=>{
      if(web.isDestroyed() || web.getURL()!==origin+'/') return
      web.executeJavaScript(`downloadDone(${JSON.stringify(url)},${state==='completed'})`).catch(()=>{})
    })
  })
  web.session.webRequest.onBeforeSendHeaders({urls:[origin + '/*']}, (details, done) => {
    if (details.webContentsId === web.id) details.requestHeaders['X-Mogup-Desktop'] = key
    done({requestHeaders:details.requestHeaders})
  })
  // The page may only reload itself.
  web.on('will-navigate', e => {
    if (e.url !== origin + '/') e.preventDefault()
    // After the graphics card has stopped, the page saves the work and asks for a new start.
    if (e.url === origin + '/?restart') { relaunching=true; app.quit() }
  })
  web.setWindowOpenHandler(({url}) => {
    if (!privateTrial&&url.startsWith('https://')) shell.openExternal(url)
    return {action:'deny'}
  })
  // The right button in a text field. Electron has no menu of its own there.
  web.on('context-menu', (_e, {isEditable, editFlags}) => {
    if (!isEditable) return
    Menu.buildFromTemplate([
      {role:'cut', enabled:editFlags.canCut}, {role:'copy', enabled:editFlags.canCopy}, {role:'paste', enabled:editFlags.canPaste},
      {type:'separator'}, {role:'selectAll', enabled:editFlags.canSelectAll},
    ]).popup({window:win})
  })
  // Only a reload gets here. The question before closing is in exit-question.mjs.
  web.on('will-prevent-unload', e => {
    if (closing) return e.preventDefault()
    const choice = dialog.showMessageBoxSync(win, {
      type:'warning', buttons:['Stay', 'Reload'], defaultId:0, cancelId:0,
      message:'Reload Mogup?', detail:'Unsaved changes or a generation result may be lost.',
    })
    if (choice === 1) e.preventDefault()
  })
  win.on('closed', () => { stopFinal(); win = null })
  // When the network of the computer changes, Chromium drops the waiting requests, even those to this computer. The page
  // then stays without some of its scripts, so load it again. The window is hidden until it has all of them.
  opening = true
  let loading = false, incomplete = false, closing = false
  win.on('close', () => { closing = opening || reopening })
  web.session.webRequest.onErrorOccurred({urls:[origin + '/*']}, ({error,resourceType}) => {
    if (!loading || incomplete || error !== 'net::ERR_NETWORK_CHANGED' || !['script','stylesheet'].includes(resourceType)) return
    incomplete = true
    // Half an editor must not get to the saved projects: it is stopped before it opens them, not asked to leave.
    web.forcefullyCrashRenderer()
  })
  async function load() {
    for (let attempt=1;;attempt++) {
      loading = true
      incomplete = false
      await win.loadURL(origin).catch(e => {
        if (!closing && !incomplete && e.code !== 'ERR_NETWORK_CHANGED') throw e
        incomplete = true
      })
      loading = false
      if (!incomplete) break
      if (!closing && attempt === 3) throw Object.assign(Error('The editor did not load because the network connection of this computer kept changing. '+
        'Wait until the connection is steady and open Mogup again.'), {code:'NETWORK_CHANGED'})
      if (!closing) await sleep(500)
      // Mogup is closing: there is no error to show, and a new version is not yet known to work.
      if (closing) return new Promise(() => {})
    }
    if(privateTrial)await web.executeJavaScript("(()=>{for(const event of ['drop','paste'])document.addEventListener(event,e=>{if(e.dataTransfer?.files?.length||e.clipboardData?.files?.length){e.preventDefault();e.stopImmediatePropagation()}},true);document.addEventListener('click',e=>{if(e.target.matches?.('input[type=file]')){e.preventDefault();e.stopImmediatePropagation()}},true)})()")
  }
  // The process that draws the window can end, for example without memory. Open the editor again by itself, but once a
  // minute at most: an editor that ends at once would go round for ever, so then the person decides.
  let reopened = 0, stops = 0
  async function reopen(chosen) {
    // Nothing is left to save, so a window closed meanwhile closes without a question, as at the start.
    reopening = true
    const stop = ++stops
    const again = Date.now() - reopened < 60000
    // Stay in the question before closing was the answer already.
    if (again && !chosen) {
      const {response} = await dialog.showMessageBox(win, {type:'warning', buttons:['Open again', 'Close Mogup'], defaultId:0, cancelId:1, noLink:true,
        message:'The editor stopped again', detail:'Your last saved changes are on this computer. A frame that was never saved is not restored. If it keeps stopping, restart the computer.'})
      if (!win) return
      if (response !== 0) return app.quit()
    }
    reopened = Date.now()
    try {
      await load()
      reopening = false
      if (!again) await web.executeJavaScript('window.studioStarted?.then(editorOpenedAgain)')
    } catch (e) {
      // It may have stopped once more while it opened: then that stop asks. The page fails before the window counts as stopped.
      await sleep(1000)
      if (win && (e.code === 'NETWORK_CHANGED' || stop === stops && !web.isCrashed())) { dialog.showErrorBox('Could not open the editor again', e.message); app.quit() }
    }
  }
  web.on('render-process-gone', (_e, {reason}) => {
    // When it ends during the question before closing, that question comes first. After Stay the editor opens again.
    if (reason === 'clean-exit' || opening || incomplete || !win || exit.asked()) return
    void reopen()
  })
  await storage.saveBroken()
  await load()
  if (trial) {
    const healthy=await web.executeJavaScript('Promise.race([window.studioStarted, new Promise(resolve => setTimeout(()=>resolve(false),45000))])')
    if(!healthy) throw Error('Could not open the editor')
  }
  opening = false
  showEditor()
  if (privateTrial) return
  setTimeout(()=>updater.check(),2500).unref()
  setInterval(()=>updater.check(),6*60*60*1000).unref()
}
