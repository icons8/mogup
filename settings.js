let updateState = {status:'idle'}, updateTimer
const releasesPage='https://github.com/icons8/mogup/releases'
const defaultRoles = {sender:'gpt-6-luna', brand:'gpt-6-luna', design:''}
function roleModel(role) {
  try { return localStorage.getItem('mogup-'+role) || defaultRoles[role] } catch { return defaultRoles[role] }
}
function settingsEntry() {
  return btn('settings',icon('Settings',18)+'<span>'+tr('settings.settings')+'</span>','settingsEntry'+(updateState.status==='ready'?' updateReady':''),tr('settings.settings'))
}
// Machine-local execution preference. A Mac always uses Auto; leave any
// unrelated/stored preferences untouched. The worker enforces platform policy.
function cyclesPlatform() {
  const ua=navigator.userAgentData?.platform || navigator.platform || navigator.userAgent
  return /mac/i.test(ua)?'mac':/win/i.test(ua)?'windows':/linux/i.test(ua)?'linux':'other'
}
function editableCyclesDevice() {
  return navigator.userAgent.includes('Electron/') && ['windows','linux'].includes(cyclesPlatform())
}
function cyclesPreference() {
  if(editableCyclesDevice()) {
    try {const v=localStorage.getItem('mogup-cycles-device');if(['cpu','gpu'].includes(v))return v} catch {}
  }
  return 'auto'
}
let cyclesLastDevice=''
function cyclesDeviceSettings() {
  if(!navigator.userAgent.includes('Electron/'))return ''
  const pref=cyclesPreference()
  const select=editableCyclesDevice() ? preference(tr('settings.cyclesDevice'),tr('settings.usedByRt8Rt32And'),
    '<select data-role="cycles-device">'+[['auto',tr('settings.autoPreferGpu')],['gpu',tr('settings.gpuOnly')],['cpu',tr('settings.cpuOnly')]]
    .map(([v,t])=>'<option value="'+v+'" '+(pref===v?'selected':'')+'>'+t+'</option>').join('')+'</select>') : ''
  return select+'<small id="cyclesDeviceLast" role="status">'+esc(cyclesLastDevice)+'</small>'
}
// One row of the settings window: what it is and, if it needs one, a short note on the left, the control on the right.
function preference(name,note,control,tag='label') {
  return '<'+tag+' class="preference"><span><strong>'+name+'</strong>'+(note?'<small>'+note+'</small>':'')+'</span>'+control+'</'+tag+'>'
}
function updateCyclesDeviceStatus(text) {
  cyclesLastDevice=text
  const node=document.querySelector('#cyclesDeviceLast')
  if(node)node.textContent=text
}
function setCyclesPreference(value) {
  if(!editableCyclesDevice() || !['gpu','cpu','auto'].includes(value))return
  if(value===cyclesPreference())return
  try {localStorage.setItem('mogup-cycles-device',value)} catch {return toast(tr('settings.couldNotSaveCyclesDevice'))}
  updateCyclesDeviceStatus(tr('settings.appliesToTheNextCycles'))
  stopRT();rtPresented=null;rtFrames={};lastFinal=null
  if(page==='editor')draw()
}
function settings(tab='models') {
  clearTimeout(updateTimer)
  if($('#modelMenu')) modelMenu(false)
  const tabs={models:tr('settings.models'),connections:tr('settings.connections'),render:tr('settings.rendering'),updates:tr('settings.updates')}
  const nav='<div class="seg preferenceTabs">'+Object.entries(tabs).map(([id,title])=>btn('settings:'+id,title,id===tab?'on':'')).join('')+'</div>'
  if(tab==='connections') return addProvider(nav)
  const codex=connections.filter(c=>c.provider==='codex')
  function field(role,label) {
    const current=role==='writer'?writerId:roleModel(role)
    const options=role==='scene'?connections.map((c,i)=>[i,connectionLabel(c)+(c.paid?' · '+tr('agent.paidImages'):'')]):codex.map(c=>[c.model,modelLabel(c.model)])
    if(role==='design') options.unshift(['',tr('settings.sameAsScene')])
    if(role!=='scene' && !options.some(o=>o[0]===current)) options.unshift([current,modelLabel(current)+' · '+tr('settings.unavailable')])
    return preference(label,'','<select data-role="'+role+'">'+
      options.map(([value,text])=>'<option value="'+esc(String(value))+'" '+(value===(role==='scene'?modelIndex:current)?'selected':'')+'>'+esc(text)+'</option>').join('')+'</select>')
  }
  // Without ChatGPT the other choices have nothing to choose from: one way out instead of four gray lists.
  const connected=connections.some(c=>!['local','dot'].includes(c.provider))
  const connect='<div class="connectFirst">'+icon('Sparkles',22)+'<span><strong>'+(connected?tr('settings.connectChatgpt'):tr('settings.connectAnAgent'))+'</strong><small>'+
    (connected?tr('settings.connectChatgptForGenerationAnd'):tr('settings.anAgentChatsAndGenerates'))+'</small></span>'+btn('settings:connections',tr('settings.connect'),'primary')+'</div>'
  const roles=(codex.length?'':connect)+field('scene',tr('settings.chatAnd3dScene'))+
    (codex.length?field('design',tr('settings.newObjects'))+'<h3>'+tr('settings.images')+'</h3>'+
      field('writer',tr('settings.photoPrompt'))+field('sender',tr('settings.sendToGptImage'))+
      '<h3>'+tr('settings.brandKits')+'</h3>'+field('brand',tr('settings.brandKitAnalysis')):'')
  const qualityArt={auto:icon('Sparkles',26),eco:icon('Leaf',26),balanced:icon('Scale',26),high:icon('Diamond',26)}
  const quality=preference(tr('settings.previewQuality'),tr('settings.exportsAlwaysUseFullQuality'),'','div')+
    '<div class="qualityTiles" role="radiogroup" aria-label="'+tr('settings.previewQuality')+'">'+
    [{id:'auto',label:'Auto'},...viewProfiles].map(p=>'<label><input type="radio" name="quality" data-role="quality" value="'+p.id+'" '+(viewQuality===p.id?'checked':'')+'>'+qualityArt[p.id]+builtInName(p.label)+'</label>').join('')+'</div>'+
    (document.body.classList.contains('noRT')?'':preference(tr('settings.realTimeRayTracing'),tr('settings.rt8AndRt32DisplayCycles'),
      '<input type="checkbox" role="switch" data-role="realtime" '+(rtMode?'checked':'')+'>'))
  const renderSettings=quality+cyclesDeviceSettings()
  const version=services.version
  const mockups=Object.keys(products).length
  const languages=Object.keys(dictionaries).length<2?'':preference(tr('settings.interfaceLanguage'),'','<select id="interfaceLanguage" data-tab="'+tab+'">'+
    Object.entries(dictionaries).map(([code,{name}])=>'<option value="'+code+'"'+(language===code?' selected':'')+'>'+esc(name)+'</option>').join('')+'</select>')
  const updates=languages+'<div class="preference"><span><strong>Mogup'+(version?' '+esc(version):'')+'</strong>'+
    '<small id="updateResult" role="status">'+(version?'':tr('settings.updateChecksAreAvailableIn'))+'</small></span>'+
    (version?'<button class="outline" id="checkVersion">'+tr('settings.checkForUpdates')+'</button><button class="primary" id="installUpdate" hidden>'+tr('settings.restartAndUpdate')+'</button>'+
      '<a class="primary" id="newVersion" hidden href="'+releasesPage+'" target="_blank" rel="noopener">'+tr('settings.downloadNewVersion')+'</a>':'')+'</div>'+
    (version?'<a class="releaseNotes" href="'+releasesPage+'" target="_blank" rel="noopener">'+tr('settings.releaseNotes')+'</a>':'')+
    '<div class="preference"><span><strong>'+tr('settings.mockups')+'</strong><small id="modelsResult" role="status">'+tr('settings.mockupsInMogup',{count:mockups})+'</small></span>'+
    (version?'<button class="outline" id="checkModels">'+tr('settings.checkNewModels')+'</button>':'')+'</div>'
  modal(tr('settings.settings'),nav+'<div id="preferences">'+(tab==='updates'?updates:tab==='render'?renderSettings:roles)+'</div>',null)
  $('#preferences').onchange=e=>{
    const role=e.target.dataset.role,value=e.target.value
    if(role==='cycles-device') return setCyclesPreference(value)
    if(role==='realtime') return enableRealtime(e.target.checked)
    if(role==='scene') return chooseModel(Number(value))
    if(role==='writer') writerId=value
    try {localStorage.setItem('mogup-'+role,value)} catch {}
    if(role==='quality') {
      viewQuality=value
      draw()
      return
    }
    if(page==='editor' && panel==='shoot') inspector()
  }
  if(tab==='updates' && version) {
    const result=$('#updateResult'), check=$('#checkVersion'), install=$('#installUpdate')
    const show=data=>{
      updateState=data
      const latest=data.latest ? ' '+data.latest : ''
      result.textContent=({manual:tr('settings.newVersionsArePublished'),release:tr('settings.versionIsAvailable',{latest}),idle:'',empty:tr('settings.noUpdatesYet'),current:tr('settings.youHaveTheLatestVersion'),offline:tr('settings.noNetworkConnectionTryAgain'),error:tr('settings.couldNotCheckForUpdates'),unavailable:tr('settings.updatesAreCurrentlyUnavailable'),new:tr('settings.versionAvailablePreparingDownload',{latest}),downloading:tr('settings.downloadingUpdate')+latest+(Number.isFinite(data.percent)?' · '+Math.round(data.percent)+'%':'')+'…',ready:tr('settings.versionWillBeInstalledOn',{latest})})[data.status] || tr('settings.checkingForUpdates')
      install.hidden=data.status!=='ready'
      // Without an update channel the app only says that a newer release exists.
      check.hidden=['manual','release','ready'].includes(data.status)
      // An error comes with a number when GitHub has a newer release.
      $('#newVersion').hidden=data.status!=='release' && !(data.status==='error' && data.latest)
      document.querySelectorAll('.settingsEntry').forEach(el=>el.classList.toggle('updateReady',data.status==='ready'))
      clearTimeout(updateTimer)
      if(['new','downloading','checking'].includes(data.status)) updateTimer=setTimeout(()=>load('/updates/status'),2000)
    }
    const load=async url=>{
      try {
        const response=await fetch(url)
        if(!response.ok) throw Error()
        const data=await response.json()
        if(result.isConnected && dlg.open) show(data)
      } catch { if(result.isConnected && dlg.open) show({status:'error'}) }
    }
    check.onclick=async()=>{check.disabled=true; result.textContent=tr('settings.checking'); await load('/updates'); check.disabled=false}
    // The library ships inside the app, so new mockups arrive with a new version: the same check, answered about mockups.
    const models=$('#modelsResult')
    $('#checkModels').onclick=async e=>{
      const button=e.currentTarget
      button.disabled=true; models.textContent=tr('settings.checking')
      await load('/updates')
      const latest=updateState.latest ? ' '+updateState.latest : ''
      models.textContent=['current','idle','empty'].includes(updateState.status) ? tr('settings.youHaveEveryMockup',{count:mockups})
        : ['release','new','downloading','ready'].includes(updateState.status) ? tr('settings.updateMogupForNewMockups',{latest}) : result.textContent
      button.disabled=false
    }
    install.onclick=async()=>{
      install.disabled=true
      try {
        const response=await fetch('/updates/install',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'})
        const data=await response.json()
        if(data.status==='busy') result.textContent=tr('settings.finishYourWorkAndSave')
        else if(!response.ok || data.status!=='restarting') result.textContent=tr('settings.couldNotInstallTheUpdate')
        else result.textContent=tr('settings.restarting')
      } catch {result.textContent=tr('settings.couldNotInstallTheUpdate')}
      finally {install.disabled=false}
    }
    load('/updates/status')
  }
}

window.canRestartForUpdate = () => {
  try {
    const frames=projects.flatMap(p=>p.frames)
    const owners=[document,...projects,...frames].map(scope=>chatSessions.get(scope)).filter(Boolean)
    return !activeExports && !dirty && !writing && !failure && !(brief?.editing && caseChanged()) &&
      !frames.some(f=>f.rendering) && !owners.some(o=>o.preparing || o.draft || o.media?.length || Object.values(o.chats || {}).some(c=>c.some(m=>m.waiting))) &&
      !document.querySelector('[data-dirty="true"]') &&
      (!dlg.open || !!$('#updateResult'))
  } catch { return false }
}

async function refreshUpdateIndicator() {
  try {
    const response=await fetch('/updates/status')
    if(response.ok) {
      updateState=await response.json()
      document.querySelectorAll('.settingsEntry').forEach(el=>el.classList.toggle('updateReady',updateState.status==='ready'))
    }
  } catch {}
  setTimeout(refreshUpdateIndicator,30000)
}
let pollingUpdates=false
function startUpdateIndicator() {
  if(pollingUpdates || !services.version) return
  pollingUpdates=true
  refreshUpdateIndicator()
}
startUpdateIndicator()

document.addEventListener('change', e => {
  if (e.target.id !== 'interfaceLanguage') return
  const tab = e.target.dataset.tab
  const form = $('#apiForm')
  const draft = form && Object.fromEntries(new FormData(form))
  setLanguage(e.target.value)
  redraw()
  showModel()
  settings(tab)
  if (draft) for (const [name, value] of Object.entries(draft)) {
    const input = $('#apiForm')?.elements.namedItem(name)
    if (input) input.value = value
  }
})
