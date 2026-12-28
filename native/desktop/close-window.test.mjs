// The window that starts anew or opens again, in the real main.mjs with the real question before closing, and what the
// page saves before that, from the real flow.js.
import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'

// Opens Mogup, runs the scenario and lists what happened. The person answers a system box with the next of `answers`.
async function mogup(t,scenario,answers=[]){
  const dir=await mkdtemp(join(tmpdir(),'mogup-close-'))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  await writeFile(join(dir,'run.mjs'),`import {registerHooks} from 'node:module'
    import {EventEmitter} from 'node:events'
    const log=[],answers=${JSON.stringify(answers)},page='http://127.0.0.1:49173/'
    const deep=()=>new Proxy(function(){},{get:(_,key)=>key==='then'?undefined:key===Symbol.toPrimitive?()=>'':deep(),apply:()=>deep(),construct:()=>deep()})
    const by=(emitter,name,event={})=>{let kept=false;emitter.emit(name,{...event,preventDefault(){kept=true}});return kept}
    const web=Object.assign(new EventEmitter,{session:new Proxy({},{get:(_,key)=>key==='on'?(name,run)=>{if(name==='will-download')globalThis.saveFile=run}:deep()}),mainFrame:{},crashed:false,getURL:()=>page,setWindowOpenHandler(){},isDestroyed:()=>false,isCrashed:()=>web.crashed,
      send:(_name,_ending,again)=>log.push(again?'asked to restart':'asked'),executeJavaScript:async()=>true})
    let win,closed=false
    class Window extends EventEmitter{
      constructor(){super();win=this}
      webContents=web
      loadURL=async()=>{log.push('load');web.crashed=false}
      show(){}
      focus(){}
      isMinimized(){}
      isDestroyed(){return false}
      destroy(){closed=true;log.push('closed');this.emit('closed');app.emit('window-all-closed')}
    }
    const app=Object.assign(new EventEmitter,{relaunch(){log.push('relaunch')},setName(){},getPath:()=>'/data',quit(){if(!by(app,'before-quit') && win.listenerCount('close') && !by(win,'close') && !closed)log.push('quit')}})
    globalThis.electron={app,net:{fetch:async()=>{throw Error('offline')}},nativeTheme:{},shell:{},ipcMain:new EventEmitter,
      safeStorage:{},powerMonitor:new EventEmitter,Menu:{setApplicationMenu(){},buildFromTemplate:items=>({popup(){log.push(items.filter(i=>i.enabled).map(i=>i.role).join())}})},BrowserWindow:Window,
      dialog:{showErrorBox:title=>log.push(title),showMessageBox:async(_,box)=>{log.push(box.message+(box.noLink?'':' in two languages'));await wait(20);return {response:answers.shift()}}}}
    globalThis.stopRenders=globalThis.resumeRenders=()=>{}
    globalThis.server=()=>Object.assign(new EventEmitter,{listen(){setImmediate(()=>this.emit('listening'))},close(){}})
    const stand={electron:'export const {app,BrowserWindow,dialog,Menu,nativeTheme,shell,ipcMain,net,safeStorage,powerMonitor,session}=globalThis.electron',
      './dot-trusted-manager.mjs':'export const openTrustedManager=()=>null','./dot-helper.mjs':'export const localHelper=()=>null','./dot-native-editor.mjs':'export const attachDotEditor=()=>({wake(){},close(){}})',
      './dot-delegation-store.mjs':'export const localDelegationStore=()=>{},localConnectionDisclosure=()=>{}','./damaged-storage.mjs':'export const attachDamagedStorage=()=>({saveBroken(){}})',
      './cycles.mjs':'export const finalFrame=0,logRendersTo=()=>{},stopFinal=()=>{},shutdownFinal=()=>stopRenders(),resumeFinal=()=>resumeRenders()',
      './server.mjs':'export const studioServer=()=>server(),localStyleRefs=async()=>{}','./codex.mjs':'export const loginCodex=0,codexCatalog=async()=>{},codexRequest=0',
      './mmx.mjs':'export const connectorProfiles=()=>[]','./image-providers.mjs':'export const proxyFetch=()=>{}','./install.mjs':'export const installer=()=>{}'}
    const real={'./exit-question.mjs':${JSON.stringify(new URL('../../server/exit-question.mjs',import.meta.url).href)}}
    registerHooks({resolve:(name,context,next)=>real[name]?{url:real[name],shortCircuit:true}:stand[name]?{url:'data:text/javascript,'+encodeURIComponent(stand[name]),shortCircuit:true}:next(name,context)})
    const {start}=await import(${JSON.stringify(new URL('main.mjs',import.meta.url).href)})
    const wait=ms=>new Promise(done=>setTimeout(done,ms))
    const say=value=>electron.ipcMain.emit('mogup-exit:answer',{sender:web,senderFrame:web.mainFrame},value)
    await start({dir:'/data/x',feed:null,version:'0.3.0',trial:false})
    log.length=0
    ${scenario}
    console.log(JSON.stringify(log));process.exit(0)`)
  return JSON.parse(execFileSync(process.execPath,[join(dir,'run.mjs')],{encoding:'utf8',timeout:30000}).trim().split('\n').at(-1))
}

test('after the graphics card has stopped the page asks for one new start, and Cancel calls it off',async t=>{
  const restart="log.push(by(web,'will-navigate',{url:page+'?restart'}));"
  assert.deepEqual(await mogup(t,restart+"say('close')"),['asked to restart',true,'relaunch','closed'])
  assert.deepEqual(await mogup(t,restart+"say('shown');say('stay');app.quit();say('close')"),['asked to restart',true,'asked','closed'])
})

const gone="web.crashed=true;web.emit('render-process-gone',{},{reason:'crashed'});await wait(5);"
test('a window whose process has ended opens by itself once, then the person is asked',async t=>{
  assert.deepEqual(await mogup(t,"web.emit('render-process-gone',{},{reason:'clean-exit'});"+gone+gone+"await wait(50);app.quit();say('close')",[0]),
    ['load','The editor stopped again','load','asked','closed'])
  assert.deepEqual(await mogup(t,gone+gone+"await wait(50)",[1]),['load','The editor stopped again','quit'],'one question is enough')
})
test('a window that ends during the question before closing: first the question, and after Stay the editor opens again',async t=>{
  const during="app.quit();say('shown');"+gone+"await wait(50);"
  assert.deepEqual(await mogup(t,during,[1]),['asked','Close Mogup?','closed'])
  assert.deepEqual(await mogup(t,during+"app.quit();say('close')",[0]),['asked','Close Mogup?','load','asked','closed'])
  // It has ended less than a minute ago: Stay is the answer, there is no second box.
  assert.deepEqual(await mogup(t,gone+during,[0]),['load','asked','Close Mogup?','load'])
  // The page answers late, after Stay, and only then ends.
  assert.deepEqual(await mogup(t,"app.quit();await wait(4100);say('shown');"+gone+"await wait(50);",[0]),['asked','Close Mogup?','load'])
  // The page has nothing to say while it opens again.
  assert.deepEqual(await mogup(t,"win.loadURL=()=>new Promise(()=>{});"+gone+"log.push(by(win,'close'))"),[false])
})

test('quitting while the editor opens again: when the page can answer before the renders have stopped, Cancel keeps them possible',async t=>{
  const open="let ready;win.loadURL=()=>new Promise(done=>{ready=()=>{web.crashed=false;done()}});globalThis.stopRenders=()=>{log.push('renders stop');return wait(100)};globalThis.resumeRenders=()=>log.push('renders again');"+gone+"app.quit();ready();"
  // The page is asked by the quit that goes on after the renders.
  assert.deepEqual(await mogup(t,open+"await wait(150);say('shown');say('stay');stopRenders=()=>log.push('renders stop') && undefined;app.quit();say('close')"),
    ['renders stop','asked','renders again','asked','closed','renders stop'])
  // The person is faster: that quit is off, too.
  assert.deepEqual(await mogup(t,open+"await wait(5);win.emit('close',{preventDefault(){}});say('shown');say('stay');await wait(150)"),
    ['renders stop','asked','renders again'])
})

test('the right button in a text field opens the menu with what is possible there, and nowhere else',async t=>{
  const press=(isEditable,canCut)=>`web.emit('context-menu',{},{isEditable:${isEditable},editFlags:{canCut:${canCut},canCopy:${canCut},canPaste:true,canSelectAll:true}});`
  assert.deepEqual(await mogup(t,press(true,true)+press(true,false)+press(false,true)),['cut,copy,paste,selectAll','paste,selectAll'])
})

test('the save dialog has a plain title, and the page learns what became of the file',async t=>{
  const file=state=>"{const item=Object.assign(new EventEmitter,{getURL:()=>'blob:x',setSaveDialogOptions:box=>log.push(box.title)});saveFile({},item);item.emit('done',{},'"+state+"')};"
  assert.deepEqual(await mogup(t,"web.executeJavaScript=async code=>{log.push(code)};"+file('cancelled')+file('completed')),
    ['Save file','downloadDone("blob:x",false)','Save file','downloadDone("blob:x",true)'])
})

test('a window that ends again while it opens leads to the question, and only an editor that cannot load closes Mogup',async t=>{
  // The load fails first, and the window is not marked as stopped yet.
  const twice="let loads=0;win.loadURL=async()=>{log.push('load');web.crashed=false;if(!loads++){setTimeout(()=>{"+gone.replace('await wait(5);','')+"},300);throw Error('ERR_FAILED')}};"
  assert.deepEqual(await mogup(t,twice+gone+"await wait(1400);app.quit();say('close')",[0]),['load','The editor stopped again','load','asked','closed'])
  assert.deepEqual(await mogup(t,"win.loadURL=async()=>{log.push('load');web.crashed=false;throw Error('ERR_FAILED')};"+gone+"await wait(1400)"),
    ['load','Could not open the editor again','quit'])
})

const text=async name=>(await readFile(new URL('../../'+name,import.meta.url),'utf8')).replaceAll('\r\n','\n')
const flow=await text('src/flow.js'),recovery=await text('src/save-recovery.js'),hdri=await text('src/hdri.js'),dialog=await text('src/exit-dialog.js'),cases=await text('src/agent-context.js'),editing=await text('src/editing.js')
const slice=(from,to,source=flow)=>{const a=source.indexOf(from),b=source.indexOf(to,a);assert(a>=0&&b>a,from);return source.slice(a,b)}
function page({works=true,untouched=false,draft='',names=['Mug'],rendering=false,activeExports=0,finalRunning=false}={}){
  return Function('works','untouched','draft','names','rendering','activeExports','finalRunning',`const window={addEventListener(_,ask){this.ask=ask}},tr=key=>key,projects=[],frames=names.map(name=>({s:{name},rendering})),frame=frames[0],cur=frame,db={},showSave=()=>{},head=()=>{},saveCause=()=>'the reason',reconnectStudio=async()=>{},caseChanged=()=>false,brandReads=new Set(),kitKnown=()=>true
    const chatSessions=new Map([[frame,{draft}]])
    let temporary={owner:{name:'Mug',frames}},project=temporary.owner,dirty=false,writing=null,written=null,brief=null
    const temporaryChanged=()=>!!temporary && !untouched
    ${slice('function temporaryToSave','function openTemporaryFrame')}
    const markDirty=()=>{dirty=true}
    const flushStudio=async()=>{await new Promise(done=>setTimeout(done,20));if(!works)return false;if(dirty)written=projects.length;dirty=false;return true}
    ${slice("window.addEventListener('beforeunload'",'// A workspace frame has no project record')}
    ${slice('const framesAsDrafts','function temporaryDialog')}
    return {keep:keepTemporaryFrame,render:draftBeforeRender,save:saveBeforeRestart,look:()=>({drafts:projects.map(p=>p.kind+' '+p.name),shown:project.frames.length,written,open:!!temporary}),
      asks:()=>{const e={preventDefault(){}};temporary=null;window.ask(e);return !!e.returnValue}}`)(works,untouched,draft,names,rendering,activeExports,finalRunning)
}
test('the unsaved frame goes to Drafts once, also when a second window asks to save it meanwhile',async()=>{
  const p=page()
  assert.deepEqual(await Promise.all([p.keep('draft'),p.save()]),[undefined,''])
  assert.deepEqual(p.look(),{drafts:['draft Mug'],shown:1,written:1,open:false})
})
test('an untouched frame is kept only when its chat has text that is not sent yet',async()=>{
  for(const [draft,drafts] of [['',[]],['make it red',['draft Mug']]]){
    const p=page({untouched:true,draft})
    assert.equal(await p.save(),'')
    assert.deepEqual(p.look().drafts,drafts)
  }
})
test('before an export or Final the unsaved frame is in Drafts already, and a failed save does not stop the render',async()=>{
  const p=page()
  await p.render();await p.render()
  assert.deepEqual(p.look(),{drafts:['draft Mug'],shown:1,written:1,open:false})
  // Several frames stay together, also before a new start.
  for(const way of ['render','save']){
    const pages=page({names:['Mug','Page 2','Page 3']})
    await pages[way]()
    assert.deepEqual(pages.look(),{drafts:['case Mug'],shown:3,written:1,open:false},way)
  }
  const same=page({untouched:true})
  await same.render()
  assert.deepEqual(same.look(),{drafts:[],shown:1,written:null,open:true})
  const full=page({works:false})
  await full.render()
  assert.deepEqual(full.look(),{drafts:[],shown:1,written:null,open:true})
})
test('without a finished write the frame stays open and unsaved',async()=>{
  const p=page({works:false})
  assert.equal(await p.save(),'the reason')
  assert.deepEqual(p.look(),{drafts:[],shown:1,written:null,open:true})
})
test('a running export or Final asks before the page is loaded again, and a new start waits for it',async()=>{
  assert.equal(page().asks(),false)
  for(const running of [{activeExports:1},{finalRunning:true}]){
    assert.equal(page(running).asks(),true)
    assert.equal(await page(running).save(),'flow.waitForExportToFinish')
  }
  const busy=page({rendering:true})
  assert.equal(await busy.save(),'flow.waitForGenerationToFinish')
  assert.equal(busy.look().open,true)
})
test('after a full disk the lighting maps are connected again with the projects, but not while the computer shuts down',async()=>{
  const connect=(maps,broken)=>Function('maps','broken',`const log=[],failure='Not saved',studioLoaded=true,writing=false,db={close:()=>log.push('old closed')}
    let saveError='closed'
    const indexedDB={open(){const req={result:{}};setTimeout(()=>broken?req.onerror():req.onsuccess());return req}},connectStudio=()=>log.push('projects'),reconnectMaps=async()=>{log.push('maps')}
    ${slice('async function reconnectStudio','// Connects again and saves this window',recovery)}
    return reconnectStudio(maps).then(()=>[...log,saveError])`)(maps,broken)
  assert.deepEqual(await connect(),['old closed','projects','maps','closed'])
  assert.deepEqual(await connect(false),['old closed','projects','closed'])
  assert.deepEqual(await connect(undefined,true),[undefined])
})
test('connecting the lighting maps again writes nothing, and maps that did not open at the start are read',async()=>{
  const maps=(had,broken=false)=>Function('had','broken',`const log=[],studioMaps={},tr=key=>key
    let mapStatus='',mapDB=had?{close:()=>log.push('old closed')}:null
    const answer=result=>{const req={result};setTimeout(()=>broken?req.onerror():req.onsuccess());return req}
    const indexedDB={open:()=>answer({transaction:(_,mode='readonly')=>{log.push(mode);return {objectStore:()=>({getAll:()=>answer([{id:'a'}])})}}})}
    ${slice('const readMaps','// After saving is back',hdri)}
    return reconnectMaps().then(()=>({log,connected:!!mapDB,maps:Object.keys(studioMaps)}))`)(had,broken)
  assert.deepEqual(await maps(true),{log:['old closed'],connected:true,maps:[]})
  assert.deepEqual(await maps(false),{log:['readonly'],connected:true,maps:['a']})
  assert.deepEqual(await maps(true,true),{log:['old closed'],connected:false,maps:[]})
})
test('closing during a save of the frame waits for it, and asks only about what is left',async()=>{
  const close=refused=>Function('refused',`const log=[],window={mogupExit:{answer:value=>log.push(value)}},exitDialog={},exitUnasked=()=>'',exitFlush=async()=>true,leaveMogup=()=>log.push('close')
    let exitAsking=false,exitQuiet=false,exitAgain=false,exitSaving=0,exitEnding=null,unsaved=true
    let keepingFrame=new Promise(done=>setTimeout(done,20)).then(()=>{unsaved=refused;log.push('written')}).finally(()=>{keepingFrame=null})
    const exitNeeds=()=>unsaved?'frame':'',showExit=view=>log.push(view),EXIT_SAVE_LIMIT=0
    ${slice('async function askBeforeExit','window.mogupExit?.listen',dialog)}
    return Promise.all([askBeforeExit(false),askBeforeExit(false)]).then(()=>log)`)(refused)
  assert.deepEqual(await close(false),['written','close'])
  assert.deepEqual(await close(true),['written','frame','shown'])
})
test('a case made by the agent does not take the place of an untouched template with text for the chat',()=>{
  const make=kept=>Function('kept',`let temporary={owner:{frames:[{}]}}
    const dest={},tr=key=>key,fail=text=>{throw Error(text)},temporaryChanged=()=>false,temporaryToSave=()=>kept
    ${slice('if(temporary && dest!==temporary.owner)',"if(spec.target==='new')",cases)}
    return temporary`)(kept)
  assert.equal(make(false),null)
  assert.throws(()=>make(true),/library.saveOrDiscard/)
})
test('turning the frame with the right button and letting go over a text field opens no menu there',()=>{
  const on={},node=(...inside)=>({contains:other=>inside.includes(other)}),frame=node(),line=node(),field=node(line)
  Function('addEventListener',slice('let rightPress','stage.addEventListener',editing))((name,run)=>{on[name]=run})
  const menu=target=>{let shown=true;on.contextmenu({target,preventDefault(){shown=false}});return shown}
  on.pointerdown({button:2,target:frame});assert.equal(menu(field),false)
  assert.equal(menu(field),true,'the menu key of the keyboard')
  on.pointerdown({button:2,target:line});assert.equal(menu(field),true)
  on.pointerdown({button:2,target:frame});on.pointerdown({button:0,target:field});assert.equal(menu(field),true,'Control and a click on a Mac')
})
