// A UI registry only. Recipes, feature gates and renderers stay in their own modules.
// Persist a small whitelist of finish parameters, never mesh transforms, colors, maps or artwork.
const materialShelfKey = 'mogup.material-library.v1'
const baseSwatches = ['matte','satin','gloss','metal']
const glassLabels = {clear:'Polished',acid:'Frosted',cells:'Embossed'}
const materialProperties = {
  paper:[],polymer:['polyScatter','polyTransmit','polyRough'], base:['gloss','metal'], cap:['shine'],
  glass:['gloss','metal','glassBlur','glassScatter','density','through','reflect','refraction','ior','glassTint'],
  shell:['finishBasePct','finishCoatPct','finishCoatRoughPct','finishEffectPct'],
  stock:['catalogRough','catalogMetal','catalogSize','catalogAmount','catalogDirection'],
  cloth:clothFields.filter(k=>k!=='textileId')
}
const materialTiles = new Set(['soft','steel','turned','leaf','ocean','brushed','zinc','chrome','holoPastel','holoSilver','holoDark','holoGrain'].map(k=>'stock.'+k).concat(textileReadyIds.map(k=>'cloth.'+k),baseSwatches,['glass','polymer.scatter','optic.clear','optic.acid','optic.cells','shell.resin','paper.fine20','paper.paperSatin','paper.paperSilk','paper.paperCoated','shell.vinyl','shell.enamel','film.smooth','film.mica']))
// Every material of the library for this part. Its own ones come first, the rest follow as they are; a screen has only its own.
function finishCards(o,slot) {
  if(!o || slot>1)return []
  const c=slot?capItem(o):o, look=o.capLook?.metal
  const rows=[], none=!activePolymer(c)&&!c.glass&&!catalogRecipe(c)&&!selectedShellFinish(c)&&!activeTextileId(c)&&!paperFinishRecipe(c)
  function add(family,id,group,action,label,image,active){if(canWear(c,family,id))rows.push({group,action,label,image:materialTiles.has(image)?image:null,active:!!active,own:ownsLook(c,family,id)})}
  finishes.slice(0,permitsBaseMetal(o,slot)?4:3).forEach(([label,g,m],i)=>add('base','',i===3?'metal':'base','finish:'+i,builtInName(label),baseSwatches[i],none&&c.gloss===g&&(slot?(i<3?look??m:look):metalOf(o)||Math.min(14,o.metal))===m))
  add('polymer','polymer.scatter','base','polymer:scatter',tr('materialLibrary.translucentPolymer'),'polymer.scatter',activePolymer(c))
  for(const [id,r] of Object.entries(finishCatalog))add('stock',id,id==='soft'?'base':r.holo?'optics':'metal','catalogFinish:'+id,builtInName(r.name),'stock.'+id,c.catalogFinishId===id)
  for(const [id,label] of Object.entries(lookLabels))add('shell',id,id.startsWith('film.')?'optics':'base','shellFinish:'+id,label(),id,c.surfaceFinishId===id)
  for(const id of textileReadyIds)add('cloth',id,'cloth','textile:'+id,builtInName(textilePresets[id].en),'cloth.'+id,c.textileId===id)
  for(const [id,p] of Object.entries(paperFinishPresets))add('paper',id,'paper','paperFinish:'+id,builtInName(p.name),'paper.'+id,c.paperFinishId===id)
  const studio=k=>typeof isStudioGlass==='function'&&isStudioGlass(c,k)
  add('glass','','glass','glass',tr('materialLibrary.glass'),'glass',!!c.glass && !c.bubbleRelief && !['clear','acid'].some(studio))
  for(const [id,label] of Object.entries(glassLabels))
    add('glass',id,'glass','opticFinish:'+id,builtInName(label),'optic.'+id,id==='cells'?!!c.glass&&!!c.bubbleRelief:!c.bubbleRelief&&studio(id))
  return rows.sort((a,b)=>b.own-a.own)
}
function materialSnapshot(o,slot){
  if(!o || slot>1)return null
  if(slot&&capWears(o))return materialSnapshot(capItem(o),0)
  let family='base',id=''
  if(slot===1)family='cap'
  else if(activePolymer(o)){family='polymer';id=o.polymerId}
  else if(o.glass)family='glass'
  else if(activeTextileId(o)){family='cloth';id=o.textileId}
  else if(paperFinishRecipe(o)){family='paper';id=o.paperFinishId}
  else if(catalogRecipe(o)){family='stock';id=o.catalogFinishId}
  else if(selectedShellFinish(o)){family='shell';id=o.surfaceFinishId}
  const values={}
  for(const k of materialProperties[family])if(Number.isFinite(o[k]))values[k]=o[k]
  if(family==='base'&&metalSleeps(o)&&!o.foil)values.metal=Math.min(14,o.metal||0)
  if(slot===1&&Number.isFinite(o.capLook?.metal))values.metal=o.capLook.metal
  return {family,id,values}
}
function compatibleMaterial(o,slot,p){
  if(!p||!o||!Object.hasOwn(materialProperties,p.family)||slot>1||!p.values||typeof p.values!=='object')return false
  if(p.family==='cap'||p.family==='base')return permitsBaseMetal(o,slot)||!(p.values.metal>14)
  return p.family==='glass'&&!!o.glass||canWear(slot?capItem(o):o,p.family,p.id)
}
function applyMaterialSnapshot(o,slot,p){
  if(!compatibleMaterial(o,slot,p))return false
  const v=k=>Number.isFinite(p.values[k])?p.values[k]:undefined
  if(p.family==='cap'||p.family==='base'){
    const gloss=v('shine')??v('gloss')??(slot?o.shine:o.gloss), metal=v('metal')
    if(slot){
      o.shine=gloss;delete o.capLook
      if(metal!==undefined&&(p.family==='cap'||metal>14))o.capLook={metal}
    }else baseFinish(o,gloss,metal??0)
    return true
  }
  const c=slot?capItem(o):o
  wear(c,p.family,p.id)
  for(const k of materialProperties[p.family])if(v(k)!==undefined)c[k]=v(k);else delete c[k]
  if(slot)takeCap(o,c)
  return true
}
function ownedMaterials(){
  try{const v=JSON.parse(localStorage.getItem(materialShelfKey)||'[]');return Array.isArray(v)?v.filter(x=>x&&typeof x.key==='string'&&/^[a-zA-Z0-9-]{1,64}$/.test(x.key)&&typeof x.name==='string'&&x.name.length<=60&&x.look&&Object.hasOwn(materialProperties,x.look.family)).slice(0,100):[]}
  catch{return []}
}
function saveNamedMaterial(name,look){
  name=name.trim();if(!name||name.length>60||!look)return false
  const rows=ownedMaterials();if(rows.length>=100||rows.some(x=>x.name.toLocaleLowerCase()===name.toLocaleLowerCase()))return false
  try{rows.push({key:crypto.randomUUID(),name,look});localStorage.setItem(materialShelfKey,JSON.stringify(rows));return true}catch{return false}
}
let shelfExpanded=false,finishCatalogSelection='',shelfContext=null,materialTryOn=false,materialTryEpoch=0
// A finish by the name of its card, for the body.
const tryExtendedFinish=(o,key,id)=>wearCard(o,0,key,id)
function materialGallery(o,slot) {
  const groups={all:tr('materialLibrary.all'),base:tr('materialLibrary.coatings'),metal:tr('materialLibrary.metals'),optics:tr('materialLibrary.iridescent'),glass:tr('materialLibrary.glass'),cloth:tr('materialLibrary.textiles'),paper:tr('materialLibrary.paper'),mine:tr('materialLibrary.saved')}
  const cards=finishCards(o,slot),groupsHere=Object.keys(groups).filter(g=>g==='all'||g==='mine'||cards.some(r=>r.group===g))
  if(shelfContext?.o!==o||shelfContext?.slot!==slot){shelfContext={o,slot};finishCatalogSelection='';shelfExpanded=false}
  const group=groupsHere.includes(finishCatalogSelection)?finishCatalogSelection:'all'
  const button=(action,html,css,label,on,disabled=false)=>btn(action,html,css,label,disabled).replace('<button','<button aria-pressed="'+!!on+'"')
  const shortTitles={'stock.steel':tr('materialLibrary.satinSteel'),'stock.turned':tr('materialLibrary.turnedRings'),'stock.brushed':tr('materialLibrary.brushed'),'stock.zinc':tr('materialLibrary.spangledZinc'),'stock.chrome':tr('materialLibrary.chrome'),'stock.soft':tr('materialLibrary.softTouch')}
  // Four recipes up front. A screen has no metal and gets its next one instead.
  const quick=cards.filter(r=>r.action.startsWith('finish:'))
  const extra=cards.find(r=>!quick.includes(r))
  if(quick.length<4 && extra)quick.push(extra)
  const filters='<div class="mcFilters" role="group" aria-label="'+tr('materialLibrary.materialCategories')+'">'+groupsHere.map(k=>button('catalogGroup:'+k,groups[k],k===group?'chosen':'',groups[k],k===group)).join('')+'</div>'
  let content
  if(group==='mine'){
    const all=ownedMaterials()
    content=all.map(x=>{const ok=compatibleMaterial(o,slot,x.look);const on=ok&&JSON.stringify(x.look)===JSON.stringify(materialSnapshot(o,slot))
      return '<div class="mcSaved">'+button('useMaterial:'+x.key,esc(x.name)+(on?' ✓':''),'outline',ok?x.name:tr('materialLibrary.notAvailableForThisPart'),on,!ok)+btn('removeMaterial:'+x.key,'×','ico',tr('materialLibrary.remove')+' '+x.name)+'</div>'}).join('') || '<small>'+tr('materialLibrary.savedFinishesAppearHereColor')+'</small>'
  }else{
    const grid=(rows,css='')=>'<div class="mcGrid'+css+'">'+rows.map(r=>button(r.action,(r.image?'<span class="mcImg"><img width="144" height="144" loading="lazy" decoding="async" alt="" src="assets/swatch-'+r.image+'-v2.webp">'+(r.active?'<b aria-hidden="true">✓</b>':'')+'</span>':'')+'<span class="mcLabel">'+esc(shortTitles[r.image]||r.label)+'</span>','mcCard'+(r.active?' chosen':''),r.label,r.active)).join('')+'</div>'
    content=shelfExpanded?grid(cards.filter(r=>group==='all'||r.group===group)):grid(quick,' mcQuick')
  }
  const more=btn('catalogMore',rowContent('Grid2X2',shelfExpanded?tr('inspector.collapseLibrary'):tr('hdri.more')),'mcMore')
    .replace('<button','<button aria-expanded="'+shelfExpanded+'" aria-controls="materialShelfList"')
  return '<div class="mogupCatalog"><div class="mcHeading"><strong>'+tr('materialLibrary.materialLibrary')+'</strong></div>'+
    (shelfExpanded?more:'')+'<div id="materialShelfList" data-unfold="shelf">'+(shelfExpanded?filters:'')+content+'</div>'+(!shelfExpanded?more:'')+
    '<div class="mcShelfFoot">'+button('tryMaterial',tr('materialLibrary.preview'),'outline'+(materialTryOn?' chosen':''),'',materialTryOn)+
    btn('nameMaterial','+ '+tr('materialLibrary.save'),'outline')+'</div></div>'
}
function previewFinish(key,val,o,slot){
  const f=cur,epoch=++materialTryEpoch, action=key+(val?':'+val:''), row=finishCards(o,slot).find(r=>r.action===action)
  const preset=key==='useMaterial'?ownedMaterials().find(r=>r.key===val):null
  if(!row&&!preset)return false
  if(preset&&!compatibleMaterial(o,slot,preset.look))return true
  const present=()=>{
    if(cur!==f||current()!==o||part!==slot||epoch!==materialTryEpoch||dlg.open)return
    const scene=structuredClone(f.s),sample=scene.items[obj]
    if(preset)applyMaterialSnapshot(sample,slot,preset.look)
    else wearCard(sample,slot,key,val)
    const cv=document.createElement('canvas')
    try{
      paint(scene,cv,Math.min(420,Math.max(1,Math.round(420*scene.w/scene.h))),false,false,false,false,true)
      modal(row?.label||preset.name,'<div class="mcPreview"></div><small>'+tr('materialLibrary.studioPreviewYourFrameHas')+'</small>'+rowButtons(),null)
      document.querySelector('.mcPreview').appendChild(cv)
      const apply=dlg.querySelector('[data-mc-accept]')
      apply.onclick=()=>{dlg.close();if(cur===f&&current()===o&&part===slot){materialTryOn=false;run(action)}}
    }catch{toast(tr('materialLibrary.couldNotRenderThePreview'))}
    finally{draw(false,false)}
  }
  function rowButtons(){return '<div class="row">'+btn('close',tr('hdri.cancel'),'outline')+'<button class="primary" data-mc-accept>'+tr('hdri.apply')+'</button></div>'}
  if(key==='catalogFinish'||preset?.look.family==='stock')loadCatalogPack().then(present).catch(()=>toast(tr('materialLibrary.couldNotLoadThisFinish')))
  else present()
  return true
}
function materialLibraryAction(key,val,o,slot){
  if(key==='resetMat'&&panel==='material'){
    if(slot>1||!o)return true
    const original=materialSnapshot(startScene(o.kind).items[0],slot)
    if(compatibleMaterial(o,slot,original))change(()=>applyMaterialSnapshot(o,slot,original))
    return true
  }
  if(key==='catalogMore'){shelfExpanded=!shelfExpanded;finishCatalogSelection='';inspector();document.querySelector('#panel [data-do="catalogMore"]')?.focus({preventScroll:true});return true}
  if(key==='tryMaterial'){materialTryOn=!materialTryOn;inspector();return true}
  if(materialTryOn&&panel==='material'&&['finish','glass','polymer','catalogFinish','shellFinish','textile','paperFinish','opticFinish','useMaterial'].includes(key)&&previewFinish(key,val,o,slot))return true
  if(key==='paperFinish'||key==='opticFinish'){if(finishCards(o,slot).some(r=>r.action===key+':'+val))change(()=>wearCard(o,slot,key,val));return true}
  if(key==='catalogGroup'){finishCatalogSelection=val;inspector();document.querySelector('#panel [data-do="catalogGroup:'+CSS.escape(val)+'"]')?.focus({preventScroll:true});return true}
  if(key==='nameMaterial'){
    modal(tr('materialLibrary.saveFinish'),'<label>'+tr('hdri.name')+'<input id="mcName" type="text" maxlength="60" autocomplete="off"></label><small>'+tr('materialLibrary.onlyFinishSettingsColorArtwork')+'</small>'+btn('saveMaterial',tr('hdri.save'),'primary'),null)
    document.querySelector('#mcName')?.focus();return true
  }
  if(key==='saveMaterial'){
    const input=document.querySelector('#mcName');if(!input)return true
    if(!saveNamedMaterial(input.value,materialSnapshot(o,slot))){input.setCustomValidity(tr('materialLibrary.useAUniqueNameUp'));input.reportValidity();input.oninput=()=>input.setCustomValidity('');return true}
    dlg.close();shelfExpanded=true;finishCatalogSelection='mine';inspector();return true
  }
  if(key==='removeMaterial'){const rows=ownedMaterials();try{localStorage.setItem(materialShelfKey,JSON.stringify(rows.filter(r=>r.key!==val)));inspector()}catch{toast(tr('materialLibrary.couldNotSaveChanges'))}return true}
  if(key==='useMaterial'){
    const p=ownedMaterials().find(r=>r.key===val)?.look,f=cur
    if(!compatibleMaterial(o,slot,p))return true
    const commit=()=>{if(cur===f&&current()===o&&part===slot&&compatibleMaterial(o,slot,p))change(()=>applyMaterialSnapshot(o,slot,p))}
    if(p.family==='stock')loadCatalogPack().then(commit).catch(()=>toast(tr('materialLibrary.couldNotLoadThisFinish')));else commit()
    return true
  }
  return false
}
