// A constant neutral radiance has no highlight shapes or implied softboxes.
 // Construct the analytic isotropic term only if used. Same KTX1 contract
 // as existing world controls and export, without a photograph or HDRI download.
{
  let bytes
  studioMaps.roomtone={name:'Neutral fill',preview:'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 3"%3E%3Cpath fill="%23bcbcbc" d="M0 0h4v3H0z"/%3E%3C/svg%3E'.replaceAll('"','%22'),
    sh:[.5,.5,.5,...Array(24).fill(0)],
    get ktx(){
      if(bytes)return bytes
      const cube=new Uint32Array(16+4+6*(128**2+64**2+32**2+16**2))
      cube.set([0x58544bab,0xbb313120,0x0a1a0a0d,0x04030201,0x8c3a,1,0x1907,0x8c3a,0x8c3a,128,128,0,0,6,4,0])
      const half=896+(896<<11)+(448*2**22);let i=16
      for(const n of [128,64,32,16]){cube[i++]=n*n*4;cube.fill(half,i,i+n*n*6);i+=n*n*6}
      return bytes=new Uint8Array(cube.buffer)
    }}
}
// Studio sets built from softboxes: [azimuth, elevation, half width, half height, power, soft edge] in degrees, 0 faces
// the camera, + is to its right. They are computed on first use, so they add nothing to the download.
const studioRigs = {
  strips:{name:'Long strips', amb:.22, boxes:[[-72,10,16,70,9,6],[78,10,8,70,7,6],[0,80,180,14,2.5,6]]},
  key:{name:'Large softbox', amb:.35, top:.3, boxes:[[-34,36,34,30,7,12],[62,14,18,45,3,10]]},
  side:{name:'Side softbox', amb:.24, top:.3, boxes:[[-46,28,16,26,15,9],[128,10,20,45,5,10]]},
  // Beside a lamp: an even fill with two thin lines. Glaze and plastic draw them, paper and cloth are too rough to.
  line:{name:'Fill with lines', amb:.28, boxes:[[-58,18,7,60,34,3],[84,15,5,62,18,3]]},
}
function rigPanorama({amb,top=0,boxes}) {
  const w=256,h=128,data=new Float32Array(w*h*4)
  for(let j=0;j<h;j++)for(let i=0;i<w;i++){
    const el=90-(j+.5)*180/h, az=270-(i+.5)*360/w
    let v=amb+top*Math.max(0,Math.sin(el*rad))
    for(const [a,e,bw,bh,power,soft] of boxes){
      const side=(d,r)=>{const x=Math.min(1,Math.max(0,(r+soft-d)/(2*soft)));return x*x*(3-2*x)}
      const k=side(Math.abs((az-a+900)%360-180),bw)*side(Math.abs(el-e),bh)
      v+=k*(power-v)
    }
    data.set([v,v,v,1],4*(j*w+i))
  }
  return {w,h,data,flip:false}
}
for(const [id,rig] of Object.entries(studioRigs)) {
  let built
  const map=()=>built ||= filterPanorama(rigPanorama(rig))
  const cards=rig.boxes.map(([a,e,bw,bh])=>'%3Cpath fill="%23fff" d="M'+((a+180)/90-bw/90).toFixed(2)+' '+((90-e-bh)/60).toFixed(2)+'h'+(bw/45).toFixed(2)+'v'+(bh/30).toFixed(2)+'h-'+(bw/45).toFixed(2)+'z"/%3E').join('')
  studioMaps[id]={name:rig.name,
    preview:('data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 3"%3E%3Cpath fill="%23555" d="M0 0h4v3H0z"/%3E'+cards+'%3C/svg%3E').replaceAll('"','%22'),
    get ktx(){return map().ktx}, get sh(){return map().sh}}
}
const mapName = m => m && builtInName(m.name)
let mapTab='', mapQuery='', mapLimit=60, mapStatus='', mapBusy=false, mapDB
let onlineMaps=havenMapIds.map(id=>({id,name:id.replaceAll('_',' ').replace(/\b[a-z]/g,c=>c.toUpperCase()),tags:''}))
function environmentId(s) {
  return s.hdri || lightPreset(s).map
}
// A chosen HDRI replaces the preset: its lamp goes out and the map alone lights the frame and casts the shadow.
// Only a person's or the agent's choice comes here. A saved mix of a lamp and a map opens as it was.
function applyHDRI(s, id) {
  if(!s.mapShadow) delete s.iblPower // The strength was set for the light that goes away.
  Object.assign(s, {hdri:id, power:0, mapShadow:true})
  if(s.iblPower===0) delete s.iblPower
}
// The scenes of the library were lit for the neutral tone; older projects keep the one they were made with.
function setColorView(s, standard) {
  if(s.colorView==='neutral') s.neutralTone=true
  if(standard) s.colorView='standard'
  else if(s.neutralTone) { s.colorView='neutral'; delete s.neutralTone }
  else delete s.colorView
}
const presetId = s => Object.keys(looks).find(id=>lighting[id]===lightPreset(s))
const presetLit = s => !s.hdri || sceneKeyPower(s)>0
const mapLit = s => !!s.hdri && s.iblPower!==0
let worldOptionsOpen=false
document.addEventListener('toggle',e=>{if(e.target.matches?.('[data-world-settings]') && e.target.isConnected)worldOptionsOpen=e.target.open},true)
const studioCardFields=['Power','Azimuth','Height','Width','Color','Shape']
function studioSwatch(s,key,label){
  return '<label class="row color">'+label+'<input type="color" aria-label="'+label+'" data-bind="'+key+'" data-target="cam" value="'+esc(s[key]||'#ffffff')+'"></label>'
}
function studioCardControls(s,edge,toggle){
  const key=edge?'edgePanel':'sidePanel',p=edge?'edge':'panel',d=edge?'strip':'box'
  return toggle(key,edge?tr('hdri.edgeLightPanel'):tr('hdri.fillLightPanel'),!!s[key])+
    (!s[key]?'':amount(p+'Azimuth',tr('hdri.azimuth'),-180,180,'°','cam')+amount(p+'Height',tr('hdri.elevation'),-30,85,'°','cam')+
    amount(p+'Width',tr('hdri.width'),5,145,'%','cam')+amount(p+'Power',tr('hdri.intensity'),0,300,'%','cam')+
    studioSwatch(s,p+'Color',tr('hdri.panelColor'))+
    '<div class="seg studioCardShapes">'+[['box',tr('hdri.box')],['diffuser',tr('hdri.diffuser')],['window',tr('hdri.window')],['strip',tr('hdri.strip')]].map(([v,label])=>btn('hdri:'+p+'Shape:'+v,label,(s[p+'Shape']||d)===v?'on':'')).join('')+'</div>'+
    btn('hdri:'+p+'Reset',tr('hdri.resetThisPanel'),'outline'))
}
function worldOptions(s){
  const toggle=(key,label,on)=>'<label class="spread check">'+label+'<input type="checkbox" data-do="'+key+'"'+(on?' checked':'')+'></label>'
  return '<details class="mapAdjust" data-world-settings'+(worldOptionsOpen?' open':'')+'>'+disclosure('Orbit',tr('hdri.worldAndFastRender'))+
    toggle('localMirrors',tr('hdri.objectReflections3d'),s.localMirrors!==false)+
    (s.localMirrors!==false && s.optics===true?amount('probeBlur',tr('hdri.neighborReflectionBlur'),0,100,'%','cam'):'')+
    (studioMaps[environmentId(s)]?amount('worldContrast',tr('hdri.environmentContrast'),0,150,'%','cam')+
      studioSwatch(s,'worldColor',tr('hdri.worldLightingColor'))+
      toggle('nightLighting',tr('hdri.nightLighting'),!!s.nightLighting)+
      (s.iblPower===0?'<small role="status">'+tr('hdri.worldIntensityIsZeroPanels')+'</small>':'')+
      studioCardControls(s,false,toggle)+studioCardControls(s,true,toggle):'')+
    toggle('groundContact',tr('hdri.floorContactShadow'),s.groundContact!==false)+
    toggle('groundCast',tr('hdri.castShadowOnFloor'),s.groundCast!==false)+
    (s.floating && studioMaps[environmentId(s)]?toggle('floatingRim',tr('hdri.studioRimLights'),!!s.floatingRim)+
      (s.floatingRim?toggle('rimBackdrop',tr('hdri.linkLightColorToBackdrop'),s.rimBackdrop!==false)+
      (s.rimBackdrop===false?'<label class="row color">'+tr('hdri.rimColor')+'<input type="color" aria-label="'+tr('hdri.rimColor')+'" data-bind="rimColor" data-target="cam" value="'+esc(s.rimColor||'#ffffff')+'"></label>':'')+
      amount('rimPower',tr('hdri.rimIntensity'),0,100,'%','cam')+
      amount('rimSpread',tr('hdri.rimBankSpread'),0,100,'%','cam'):''):'')+
    '<small>'+tr('hdri.studioRimPanelsCarryThrough')+'</small>'+
    btn('hdri:worldReset',tr('hdri.resetRenderSettings'),'outline')+'</details>'
}
function environmentControls(s) {
  const map=studioMaps[environmentId(s)], id=presetId(s), preset=builtInName(looks[id])
  return '<div class="mapCurrentRow">'+btn('hdri:local', (map && s.iblPower!==0?'<img alt="" src="'+map.preview+'">':'')+
    '<span><small>'+tr('hdri.worldIllumination')+'</small>'+esc(s.iblPower===0 ? tr('hdri.off') : !s.hdri ? tr('hdri.fromPreset',{name:preset}) : mapName(map) || tr('hdri.original'))+'</span>'+icon('ChevronRight',15),'mapCurrent outline'+(mapLit(s) && !presetLit(s)?' on':''))+
      (mapLit(s) && presetLit(s) ? ico('hdri:off','X',tr('hdri.turnOffHdri')) : '')+'</div>'+
    (s.hdri ? btn('look:'+id,icon('RotateCcw',14)+tr('hdri.usePresetOnly',{name:preset}),'outline') : '')+
    '<div>'+tr('hdri.nearbyReflections')+
    '<div class="seg">'+
    btn('optics:off',tr('hdri.off2'),s.optics===false?'on':'')+
    btn('optics:soft',tr('hdri.soft'),s.optics==null?'on':'')+
    btn('optics:detail',tr('hdri.detailed'),s.optics?'on':'')+'</div></div>'+
    '<details class="mapAdjust">'+disclosure('Droplet',tr('hdri.reflectionsAndTemperature'))+
    amount('iblPower',tr('hdri.worldStrength'),0,300,'%','cam')+amount('iblAngle',tr('hdri.hdriRotation'),-180,180,'°','cam')+
    amount('kelvin',tr('hdri.lightTemperature'),2500,10000,' K','cam')+
    '<label class="spread check">'+tr('hdri.screenReflectionsWhenStill')+'<input type="checkbox" data-do="reflections"'+(s.reflections?' checked':'')+'></label>'+
    btn('hdri:reset',tr('hdri.resetSettings'),'outline')+'</details>'+
    '<details class="mapAdjust">'+disclosure('Sun',tr('hdri.exposureAndColor'))+
    amount('exposureEV',tr('hdri.frameExposure'),-3,3,' EV','cam')+
    '<div class="seg">'+btn('hdri:colorLegacy',tr('hdri.studio'),s.colorView!=='standard'?'on':'')+
    btn('hdri:colorStandard','Standard sRGB',s.colorView==='standard'?'on':'','',!render?.standardView)+'</div>'+
    '<small>'+tr('hdri.standardSrgbNeutralOutputFor')+'</small>'+
    btn('hdri:exposureReset',tr('hdri.resetExposureAndColor'),'outline')+'</details>'+worldOptions(s)
}
function mapTiles(s) {
  const active=s.hdri
  const term=mapQuery.toLowerCase().trim()
  const matches=mapTab==='online'?onlineMaps.filter(m=>(m.name+' '+m.tags+' '+m.id).toLowerCase().includes(term)):[]
  const local=Object.entries(studioMaps).map(([id,{name,ph}])=>({id,name,ph}))
  const list=mapTab==='online'?matches.slice(0,mapLimit):local
  return list.map(m=>{
    const loaded=Object.hasOwn(studioMaps,m.id)
    const src=loaded ? studioMaps[m.id].preview : 'https://cdn.polyhaven.com/asset_img/thumbs/'+m.id+'.png?width=160&height=160'
    const text=(loaded?tr('hdri.apply'):tr('hdri.downloadAndApply'))+' · '+mapName(m)+(m.ph||!loaded?' · Poly Haven':'')
    return btn('hdri:'+(loaded?'apply':'get')+':'+m.id,
      '<img loading="lazy" referrerpolicy="no-referrer" alt="" src="'+src+'"><span>'+esc(mapName(m))+'</span>'+
      (m.id===active?icon('Check',14):!loaded?'<i class="downloadMap">'+icon('Upload',14)+'</i>':''),
      'mapTile'+(active===m.id?' chosen':''),text,!loaded && mapBusy)
  }).join('') + (mapTab==='online' ?
    (matches.length>mapLimit?btn('hdri:more',tr('hdri.more')+' · '+(matches.length-mapLimit),'outline'):''):'')
}
function environmentLibrary(s) {
  const online=mapTab==='online'
  return '<div class="mapLibrary">'+spread(btn('hdri:back',icon('ChevronLeft',14)+tr('hdri.light')),'<b>HDRI</b>',ico('popup:light','X',tr('hdri.close')))+
    '<div class="mapTabs">'+btn('hdri:local',tr('hdri.my')+' · '+Object.keys(studioMaps).length,online?'':'on')+
    btn('hdri:online','Poly Haven',online?'on':'')+'</div>'+
    (online?'<input id="mapQuery" type="search" aria-label="'+tr('hdri.searchHdri')+'" placeholder="'+tr('hdri.searchStudioSunset')+'" value="'+esc(mapQuery)+'">':
      btn('hdri:file',icon('Plus',14)+tr('hdri.uploadHdrExr'),'outline',tr('hdri.21PanoramaUpTo'),mapBusy))+
    '<small role="status" id="mapStatus">'+esc(mapStatus||(online?'':tr('hdri.lightingChangesWithoutTheBackground')))+'</small>'+
    '<div class="mapTiles">'+mapTiles(s)+'</div>'+
    (online?spread('<small>CC0 · 1K · '+onlineMaps.length+'</small>',btn('hdri:refresh',icon('RotateCw',13)+tr('hdri.refresh'),'','',mapBusy)):btn('hdri:apply:original',tr('hdri.originalLighting'),s.hdri==='original'?'on':''))+'</div>'
}
document.addEventListener('input',e=>{
  if(e.target.id==='mapQuery'){
    mapQuery=e.target.value
    mapLimit=60
    $('.mapTiles').innerHTML=mapTiles(cur.s)
    $('.mapTiles').scrollTop=0
  }
})
const readMaps=req=>new Promise((resolve,reject)=>{
  req.onsuccess=()=>resolve(req.result)
  req.onerror=()=>reject(req.error)
})
function openMaps() {
  const req=indexedDB.open('mogup-hdri',1)
  req.onupgradeneeded=()=>req.result.createObjectStore('maps')
  return readMaps(req)
}
async function restoreMaps() {
  // Keep binary maps separate from case history and older editor versions.
  try {
    mapDB=await openMaps()
    const maps=await readMaps(mapDB.transaction('maps').objectStore('maps').getAll())
    for(const m of maps) studioMaps[m.id]=m
  } catch { mapStatus=tr('hdri.hdriStorageIsUnavailable') }
}
// Only connects again. The maps are stored already, and on a full disk one more write could close both databases.
async function reconnectMaps() {
  const had=mapDB
  mapDB=null
  had?.close()
  if(!had) return restoreMaps()
  mapDB=await openMaps().catch(()=>null)
}
// After saving is back: connect again and write the user's maps that are still in this window.
async function reopenMaps() {
  const own=Object.values(studioMaps).filter(m=>m.id)
  mapDB?.close()
  mapDB=null
  mapStatus=''
  await restoreMaps()
  if(!mapDB || !own.length) return
  await new Promise(resolve=>{
    const tx=mapDB.transaction('maps','readwrite')
    tx.oncomplete=resolve
    tx.onabort=()=>{ mapStatus=tr('hdri.couldNotSaveTheHdri'); resolve() }
    for(const m of own) tx.objectStore('maps').put(m,m.id)
  })
}
function convertMap(buf) {
  const code=[hdriCodecs,'\n',decodePanorama.toString(),'\n',filterPanorama.toString(),
    '\nonmessage=e=>{try{const m=filterPanorama(decodePanorama(e.data));postMessage(m,[m.ktx.buffer])}catch(err){postMessage({error:err.message})}}']
  const url=URL.createObjectURL(new Blob(code,{type:'text/javascript'}))
  const worker=new Worker(url)
  URL.revokeObjectURL(url)
  let timeout
  return new Promise((resolve,reject)=>{
    const fail=()=>reject(Error(tr('hdri.couldNotReadThePanorama')))
    worker.onerror=fail
    timeout=setTimeout(fail,30000)
    worker.onmessage=({data})=>data.ktx?resolve(data):fail()
    worker.postMessage(buf,[buf])
  }).finally(()=>{clearTimeout(timeout);worker.terminate()})
}
async function mapRequest(id) {
  const res=await fetch('/hdri',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id})})
  if(!res.ok) throw Error((await res.json()).error)
  return res
}
function applyMap(id) {
  if(id!=='original' && !Object.hasOwn(studioMaps,id)) return
  mapTab=''
  change(s=>applyHDRI(s,id))
}
async function mapAction(action,id,file) {
  if(['edgeShape','panelShape'].includes(action) && ['box','diffuser','window','strip'].includes(id))return change(s=>{s[action]=id})
  if(['edgeReset','panelReset'].includes(action))return change(s=>{const p=action==='edgeReset'?'edge':'panel';for(const k of studioCardFields)delete s[p+k]})
  if(action==='keyReset')return change(s=>{for(const k of ['power','direction','keyHeight','keyColor','kelvin','lightCard','bankWidth'])delete s[k];if(s.mapShadow)s.power=0}) // Beside a map that lights alone, the lamp is off by default.
  if(action==='exposureReset')return change(s=>{setColorView(s);delete s.exposureEV})
  if(action==='colorLegacy'||action==='colorStandard')return change(s=>setColorView(s,action==='colorStandard'&&render?.standardView))
  if(action==='worldReset') return change(s=>{for(const k of ['localMirrors','groundContact','groundCast','probeBlur','floatingRim','rimPower','rimSpread','rimBackdrop','rimColor','sidePanel','panelAzimuth','panelHeight','panelWidth','panelPower','panelColor','panelShape','edgePanel','edgeAzimuth','edgeHeight','edgeWidth','edgePower','edgeShape','edgeColor','worldColor','worldContrast','nightLighting'])delete s[k]})
  if(action==='default') return change(s=>{
    applyLightPreset(s, defaultLightPreset)
    delete s.tintShadows
    delete s.oldShadow
    delete s.reflections
    delete s.optics
  })
  if(action==='more') {
    const grid=$('.mapTiles')
    mapLimit+=60
    const top=grid.scrollTop
    grid.innerHTML=mapTiles(cur.s)
    grid.scrollTop=top
    return
  }
  if(action==='apply') return applyMap(id)
  if(action==='off') return change(s=>{s.iblPower=0})
  if(action==='reset') return change(s=>{delete s.iblPower;delete s.iblAngle;delete s.kelvin;delete s.reflections;delete s.optics})
  if(action==='file') {
    const input=document.createElement('input')
    input.type='file'
    input.accept='.hdr,.exr'
    input.onchange=()=>{if(input.files[0]) mapAction('import','local_'+crypto.randomUUID(),input.files[0])}
    return input.click()
  }
  const refresh=()=>{ if(page==='editor'&&pop==='light'&&mapTab) context() }
  if(['local','online','back'].includes(action)) {
    mapTab=action==='back'?'':action
    if(!mapBusy) mapStatus=''
    return context()
  }
  if(mapBusy) return
  const frame=cur, scene=cur.s, prev=environmentId(scene)
  mapBusy=true
  mapStatus=file?tr('hdri.preparingLight'):action==='refresh'?tr('hdri.updatingTheCatalog'):tr('hdri.downloadingHdri')
  refresh()
  try {
    if(!file && location.protocol==='file:') throw Error(tr('hdri.theCatalogIsAvailableIn'))
    if(action==='refresh') {
      const latest=await (await mapRequest('')).json()
      if(!latest.length) throw Error('Empty catalog')
      onlineMaps=latest
      mapStatus=''
      return
    }
    if(!mapDB) throw Error(tr('hdri.couldNotOpenHdriStorage'))
    if(file && file.size>64*1024*1024) throw Error(tr('hdri.chooseAnHdrOrExr'))
    const name=file?file.name.replace(/\.(hdr|exr)$/i,'').slice(0,90):onlineMaps.find(m=>m.id===id).name
    const buf=await (file||await mapRequest(id)).arrayBuffer()
    mapStatus=tr('hdri.preparingLight')
    if($('#mapStatus')) $('#mapStatus').textContent=mapStatus
    const {ktx,sh,thumb}=await convertMap(buf)
    const c=surface(144,72)
    c.putImageData(new ImageData(thumb,144,72),0,0)
    const map={id,name,ktx,sh,preview:c.canvas.toDataURL('image/jpeg',.9),ph:!file}
    await new Promise((resolve,reject)=>{
      const tx=mapDB.transaction('maps','readwrite')
      tx.oncomplete=resolve
      tx.onabort=()=>reject(Error(tr('hdri.couldNotSaveTheHdri')))
      tx.objectStore('maps').put(map,id)
    })
    studioMaps[id]=map
    mapStatus=''
    if(frame===cur&&cur.s===scene&&prev===environmentId(cur.s)&&page==='editor'&&pop==='light'&&mapTab===(file?'local':'online')&&!drag&&!gesture)
      applyMap(id)
    else toast(tr('hdri.hdriSaved')+' · '+name)
  } catch(e) {
    mapStatus=action==='refresh'?tr('hdri.updatingIsUnavailableYouCan'):e instanceof TypeError?tr('hdri.couldNotReachPolyHaven'):e.message
    if(!$('#mapStatus'))toast(mapStatus)
  } finally {
    mapBusy=false
    refresh()
  }
}

// User-owned light rigs. Never serialize an entire frame, case, item or brand.
const userLightPresets = (() => {
  const key='mogup-light-schemes-v1'
  const keys=('look hdri power direction softness shadowFade bounce lightCard bankWidth slit reflector iblPower iblAngle kelvin reflections optics localMirrors probeBlur groundContact groundCast tintShadows floatingRim rimPower rimSpread rimBackdrop rimColor sidePanel panelAzimuth panelHeight panelWidth panelPower panelColor panelShape edgePanel edgeAzimuth edgeHeight edgeWidth edgePower edgeColor edgeShape worldColor worldContrast nightLighting keyHeight keyColor mapShadow').split(' ')
  const pick=s=>Object.fromEntries(keys.filter(k=>Object.hasOwn(s,k)&&['string','number','boolean'].includes(typeof s[k])).map(k=>[k,s[k]]))
  const same=(a,b)=>JSON.stringify(pick(a))===JSON.stringify(pick(b))
  const nameLimit=64
  let selectedId='', edit=null
  const read=()=>{
    const raw=localStorage.getItem(key)
    if(raw===null)return []
    const doc=JSON.parse(raw)
    if(doc?.version!==1 || !Array.isArray(doc.rows) || doc.rows.some(r=>!r || typeof r.id!=='string'||typeof r.name!=='string'||!r.rig||typeof r.rig!=='object'))throw Error('schema')
    return doc.rows
  }
  const error=()=>toast(tr('hdri.cannotReadOrSaveLight'))
  function panel(){
    let rows
    try{rows=read()}catch{return '<small role="status">'+tr('hdri.myLightRigsAreUnavailable')+'</small>'}
    if(!rows.some(r=>r.id===selectedId)) selectedId=rows[0]?.id||''
    const label=tr('hdri.myLightRigs')
    const active=rows.some(r=>r.id===selectedId&&same(cur.s,r.rig))
    const options=rows.map(r=>'<option value="'+esc(r.id)+'"'+(r.id===selectedId?' selected':'')+'>'+esc(storedLabel(r.name))+'</option>').join('')
    if(!rows.length)return ''
    return '<div class="userLights"><label for="myLightRig">'+label+'</label><select id="myLightRig" class="field" aria-label="'+label+'">'+options+'</select><div class="spread">'+btn('lightScheme:apply',active?'✓ '+tr('hdri.applied'):tr('hdri.apply'),'outline')+
      btn('lightScheme:manage',tr('hdri.manage'),'outline')+'</div></div>'
  }
  document.addEventListener('change',e=>{if(e.target.id==='myLightRig'){selectedId=e.target.value;inspector();$('#myLightRig')?.focus({preventScroll:true})}})
  function unique(rows,name,skip){return !rows.some(r=>r.id!==skip&&r.name.toLocaleLowerCase()===name.toLocaleLowerCase())}
  function free(rows,base){
    let n=1,title=base
    while(!unique(rows,title)) title=base.slice(0,nameLimit-8)+' '+(++n)
    return title
  }
  function write(rows,id){localStorage.setItem(key,JSON.stringify({version:1,rows}));selectedId=id;edit=null;if(dlg.open)dlg.close();inspector()}
  function form(mode,row,rows){
    edit={mode,id:row?.id||'',rig:mode==='new'?pick(cur.s):undefined}
    const initial=mode==='rename'?row.name:mode==='copy'?free(rows,(row.name.slice(0,48)+' · '+english('hdri.copy'))):free(rows,english('hdri.myRig'))
    modal(mode==='rename'?tr('hdri.renameLightRig'):mode==='copy'?tr('hdri.duplicateLightRig'):tr('hdri.saveLightRig'),
      '<label>'+tr('hdri.name')+'<input id="lightRigName" maxlength="'+nameLimit+'" value="'+esc(initial)+'" required></label>'+
      '<small id="lightRigError" role="status"></small>'+rowButtons('save',tr('hdri.save')),null)
    const input=$('#lightRigName');input.focus();input.select()
    input.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();act('save')}}
  }
  function rowButtons(action,label){return row(btn('close',tr('hdri.cancel'),'outline'),btn('lightScheme:'+action,label,'primary'))}
  function act(action){
    try{
      const rows=read()
      const id=(['save','confirmDelete'].includes(action)?edit?.id:selectedId)||''
      const entry=rows.find(r=>r.id===id)
      if(action==='new')return form('new',null,rows)
      if(action==='save'){
        if(!edit || !$('#lightRigName'))return
        const name=$('#lightRigName').value.trim().slice(0,nameLimit), rename=edit.mode==='rename'
        if(!name||!unique(rows,name,rename?id:null)){$('#lightRigError').textContent=!name?tr('hdri.enterAName'):tr('hdri.thisNameIsAlreadyUsed');return}
        if(rename || edit.mode==='copy'){if(!entry)return toast(tr('hdri.thisRigWasRemoved'))}
        if(rename){entry.name=name;return write(rows,id)}
        const added={id:crypto.randomUUID(),name,rig:edit.mode==='copy'?pick(entry.rig):edit.rig}
        return write([...rows,added],added.id)
      }
      if(!entry){inspector();return toast(tr('hdri.lightRigNotFound'))}
      if(action==='apply'){
        if(entry.rig.hdri && entry.rig.hdri!=='original'&&!Object.hasOwn(studioMaps,entry.rig.hdri))return toast(tr('hdri.thisRigSHdriIs'))
        if(!same(cur.s,entry.rig))change(s=>{for(const k of keys)delete s[k];Object.assign(s,pick(entry.rig))})
        return
      }
      if(action==='manage')return modal(storedLabel(entry.name),row(btn('lightScheme:rename',tr('hdri.rename'),'outline'),btn('lightScheme:copy',tr('hdri.duplicate'),'outline'))+btn('lightScheme:delete',tr('hdri.deleteLightRig'),'outline'),null)
      if(action==='rename'||action==='copy')return form(action,entry,rows)
      if(action==='delete'){edit={mode:'delete',id};return modal(tr('hdri.deleteLightRig2'),'<p>'+esc(entry.name)+'</p><small>'+tr('hdri.lightingInExistingFramesWill')+'</small>'+rowButtons('confirmDelete',tr('hdri.delete')),null)}
      if(action==='confirmDelete'&&edit?.mode==='delete'){const rest=rows.filter(r=>r.id!==id);return write(rest,rest[0]?.id||'')}
    } catch {error()}
  }
  // For the assistant: names only, and the same replacement as the Apply button on a scene copy.
  const saved=()=>{try{return read()}catch{return []}}
  const names=()=>saved().map(r=>r.name)
  function use(s,name) {
    const entry=saved().find(r=>r.name.toLocaleLowerCase()===String(name).trim().toLocaleLowerCase())
    if(!entry || typeof entry.rig.hdri==='string'&&entry.rig.hdri!=='original'&&!studioMaps[entry.rig.hdri])return false
    for(const k of keys)delete s[k]
    Object.assign(s,pick(entry.rig))
    return true
  }
  return {panel,act,names,use}
})()
