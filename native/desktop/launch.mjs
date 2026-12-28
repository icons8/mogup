import { app, dialog, net } from 'electron'
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { available, packageFolder, program, PUBLIC_URL, RELEASES, systemUpdateRequest, updates } from './releases.mjs'

// Whatever started Mogup may stop reading its output. A write to these two streams then fails, and Electron would show
// its error window. A log file on a full disk does the same. Text for a log is never worth stopping an open project.
for (const stream of [process.stdout, process.stderr]) stream.on('error', () => {})

// A build without an update channel has no feed.json and always runs its own editor.
let feed=null, feedError
try { feed=JSON.parse(readFileSync(new URL('./feed.json',import.meta.url),'utf8')) }
catch(e) { if(e.code!=='ENOENT') feedError=e }
const own=program(feed), publicApp=feed?.url===PUBLIC_URL
// Before anything reads the profile: the lock below belongs to it too.
if(own.profile) {
  if(!app.commandLine.hasSwitch('user-data-dir')) app.setPath('userData',join(app.getPath('appData'),own.profile))
  // Chromium names its keychain record after the app when it starts. main.mjs sets the visible name later.
  if(process.platform==='darwin') app.setName(own.profile)
}

// Use Core Animation's display timestamps for BeginFrame. Chromium checks
// macOS support and falls back to CVDisplayLink if creation fails.
if (process.platform === 'darwin') {
  const features = app.commandLine.getSwitchValue('enable-features')
  if (!features.includes('CADisplayLinkIn')) {
    app.commandLine.appendSwitch('enable-features', [features, 'CADisplayLinkInGpu'].filter(Boolean).join(','))
  }
}

// Without a GPU device Chromium may leave the editor without a WebGL2 context.
if (process.platform === 'linux' && !existsSync('/dev/dri') && !existsSync('/dev/nvidia0') && !app.commandLine.hasSwitch('use-angle')) {
  app.commandLine.appendSwitch('use-angle','swiftshader')
  // On CPU-only Linux the initial Filament shaders can take over a minute to compile.
  app.commandLine.appendSwitch('gpu-watchdog-timeout-seconds','180')
}

// Only a new installer replaces this file, so an editor that does not open must not leave the person without a way out.
const RENEWED='--mogup-renewed'
const withAdvice=e=>publicApp
  ? `${e.message.replace(/\.$/,'')}.\n\nConnect to the internet and open Mogup again, or install the latest version from ${RELEASES} over this copy.`
  : e.message

async function launch() {
  if(feedError) throw feedError
  const dir=join(app.getPath('userData'),packageFolder(feed))
  const version=app.getVersion()
  const find=()=>available(dir,version,feed.pub,{twice:publicApp})
  // Looks in the channel at most once in a launch for a version above `than`. Nothing is on the screen meanwhile:
  // ten seconds without an answer or without data are enough, and a slow download gets `limit`.
  let looked=false
  const search=new AbortController()
  const renew=async (than,limit=180000)=>{
    if(looked) return false
    looked=true
    try {
      const check=updates({dir,feed,version:than,request:systemUpdateRequest(net,feed),wait:10000,stall:10000,signal:search.signal}).check()
      return (await Promise.race([check,new Promise(resolve=>setTimeout(resolve,limit,{}))])).status==='ready'
    } catch { return false } // The person is told why Mogup did not open, not why this look failed.
  }
  let candidate=feed ? await find() : undefined
  if (candidate?.repair) {
    if(await renew(version)) candidate=await find()
    if(!candidate?.file) throw Error(publicApp ? 'The editor package is damaged and could not be downloaded again.'
      : 'The editor package is damaged. Connect to the internet and open Mogup again to repair it.')
  }
  // An editor that hangs or takes the whole program down throws nothing. The file stays when a launch did not reach its end:
  // then a newer version goes first, and without one the same editor opens as usual. A new version has marks of its own.
  // The file goes before the search: a person who closes Mogup while nothing is on the screen must not wait again next time.
  const opening=join(dir,'opening')
  const ended=()=>{ try { unlinkSync(opening) } catch {} }
  if (feed && !candidate?.trial) {
    if(existsSync(opening)) { ended(); if(await renew(candidate?.version ?? version,60000)) candidate=await find() }
    if(!candidate?.trial) try { mkdirSync(dir,{recursive:true,mode:0o700}); writeFileSync(opening,'') } catch {}
  }
  try {
    const entry=candidate ? pathToFileURL(join(candidate.file,'main.mjs')) : new URL('./editor/main.mjs',import.meta.url)
    const {start}=await import(entry.href)
    await start({dir,feed,version:candidate?.version ?? app.getVersion(),trial:!!candidate?.trial,port:own.port})
    ended()
    // From here the editor looks for updates itself. If it hangs instead, a slow download goes on for the next launch.
    search.abort()
    await candidate?.accept()
  } catch (e) {
    ended()
    // Windows answers EACCES when a connection of another program, such as a VPN, holds the port.
    const portBusy=e.code==='EADDRINUSE' || (e.code==='EACCES' && e.syscall==='listen')
    // A busy port or database folder, or a changing network, is not a broken package. Keep it eligible for another launch.
    const passing=portBusy || ['STORAGE_BUSY','NETWORK_CHANGED'].includes(e.code)
    if (candidate?.trial) {
      if (passing) await candidate.retry()
      else { app.relaunch(); app.exit(1); return }
    }
    // Updates come through an open editor. This one worked before or came with the installer, and now it does not open:
    // look for its fix here. The argument stays with every restart that follows, so there is one such restart.
    else if (feed && !passing && !process.argv.includes(RENEWED) && await renew(candidate?.version ?? version)) {
      app.relaunch({args:[...process.argv.slice(1),RENEWED]})
      app.exit(1)
      return
    }
    dialog.showErrorBox('Could not open Mogup',portBusy
      ? `Another copy of Mogup or a different program is using port ${own.port}. Close it and open Mogup again. If you cannot find it, restart the computer. Your data is saved on this computer.`
      : passing ? e.message : withAdvice(e))
    app.quit()
  }
}
// Without the right to write in its profile folder Mogup gets no lock either, and no other copy shows its window then.
function closedFolder() {
  const folder=app.getPath('userData'), probe=join(folder,'write-check-'+process.pid)
  try { mkdirSync(folder,{recursive:true}); writeFileSync(probe,'Mogup') } catch(e) { return {folder,code:e.code} }
  finally { try { unlinkSync(probe) } catch {} }
}
if (!app.requestSingleInstanceLock()) {
  const closed=closedFolder()
  const quit=()=>{
    if(closed)dialog.showErrorBox('Could not open Mogup',`Mogup cannot write to its folder${closed.code ? ` (${closed.code})` : ''}:\n${closed.folder}\n\n`+
      'Your projects are in this folder and stay there. Allow your account to change the folder, check that the disk is not full, and open Mogup again.')
    app.quit()
  }
  // On Linux a message needs a started app. Elsewhere it does not wait for one: with a closed folder the start may fail.
  if(closed && process.platform==='linux')app.whenReady().then(quit)
  else quit()
}
else app.whenReady().then(launch).catch(e=>{dialog.showErrorBox('Could not start Mogup',withAdvice(e));app.quit()})
