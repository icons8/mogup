// A UI registry only. Recipes, feature gates and renderers stay in their own modules.
// Persist a small whitelist of finish parameters, never mesh transforms, colors, maps or artwork.
const materialShelfKey = 'mogup.material-library.v1'
const baseSwatches = ['matte','satin','gloss','metal']
const materialProperties = {
  paper:[],polymer:['polyScatter','polyTransmit','polyRough'], base:['gloss','metal'], cap:['shine'],
  glass:['gloss','metal','glassBlur','glassScatter','density','through','reflect','refraction','ior','glassTint'],
  shell:['finishBasePct','finishCoatPct','finishCoatRoughPct','finishEffectPct'],
  stock:['catalogRough','catalogMetal','catalogSize','catalogAmount','catalogDirection'],
  cloth:clothFields.filter(k=>k!=='textileId')
}
const materialTiles = new Set(['soft','steel','turned','leaf','ocean','brushed','zinc','chrome','holoPastel','holoSilver','holoDark','holoGrain'].map(k=>'stock.'+k).concat(textileReadyIds.map(k=>'cloth.'+k),baseSwatches,['glass','polymer.scatter','optic.clear','optic.acid','optic.cells','shell.resin','paper.fine20','paper.paperSatin','paper.paperSilk','paper.paperCoated','shell.vinyl','shell.enamel','film.smooth','film.mica']))
function permitsBaseMetal(o){const role=products[o.kind];return !role?.device&&!printedCarrier(o)&&!['box','book','poster'].includes(o.kind)&&!['fabric','paper'].includes(role?.material)}
function permitsStudioGlass(o){
  const p=products[o.kind]
  return !p?.device && !['box','book','poster'].includes(o.kind) && !['paper','fabric'].includes(p?.material) &&
    (!formats[o.kind] || p?.shape==='block'&&p.material==='glass')
}
function finishCards(o,slot) {
  if(!o || slot>1)return []
  const rows=[], body=slot===0, none=body&&!activePolymer(o)&&!o.glass&&!catalogRecipe(o)&&!selectedShellFinish(o)&&!activeTextileId(o)&&!paperFinishRecipe(o)
  function add(group,action,label,image,active){rows.push({group,action,label,image:materialTiles.has(image)?image:null,active:!!active})}
  finishes.slice(0,body&&permitsBaseMetal(o)?4:3).forEach(([label,g,m],i)=>add(i===3?'metal':'base','finish:'+i,builtInName(label),baseSwatches[i],body?none&&o.gloss===g&&o.metal===m:o.shine===g))
  if(!body)return rows
  if(canUsePolymer(o))add('base','polymer:scatter',tr('materialLibrary.translucentPolymer'),'polymer.scatter',activePolymer(o))
  if(catalogEligible(o))for(const [id,r] of Object.entries(finishCatalog))if(catalogEligible(o,id))add(id==='soft'?'base':r.holo?'optics':'metal','catalogFinish:'+id,builtInName(r.name),'stock.'+id,o.catalogFinishId===id)
  if(canUseFilm(o)){
    const titles={'shell.resin':tr('materialLibrary.resinCoat'),'shell.enamel':tr('materialLibrary.enamel'),'shell.vinyl':tr('materialLibrary.softVinyl'),'film.smooth':tr('materialLibrary.pearl'),'film.mica':tr('materialLibrary.mica')}
    for(const id of Object.keys(shellLabRecipes))if(titles[id]&&shellFinishAllowed(o,id)&&(!id.startsWith('film.')||globalThis.MOGUP_ANGLE_COAT_V1===true))add(id.startsWith('film.')?'optics':'base','shellFinish:'+id,titles[id],id,o.surfaceFinishId===id)
  }
  if(products[o.kind]?.material==='fabric')for(const id of textileReadyIds) {
    const r=textilePresets[id];if(r&&textileAvailable(id))add('cloth','textile:'+id,builtInName(r.en),'cloth.'+id,o.textileId===id)
  }
  if(paperFinishEligible(o))for(const [id,p] of Object.entries(paperFinishPresets))
    if(id!=='fine20'||finePaperKinds.includes(o.kind))add('paper','paperFinish:'+id,builtInName(p.name),'paper.'+id,o.paperFinishId===id)
  if(permitsStudioGlass(o)){
    add('glass','glass',tr('materialLibrary.glass'),'glass',!!o.glass && !o.bubbleRelief && !['clear','acid'].some(k=>typeof isStudioGlass==='function'&&isStudioGlass(o,k)))
    for(const [id,label] of [['clear','Polished'],['acid','Frosted'],['cells','Embossed']])
      add('glass','opticFinish:'+id,builtInName(label),'optic.'+id,id==='cells'?!!o.glass&&!!o.bubbleRelief:!o.bubbleRelief&&typeof isStudioGlass==='function'&&isStudioGlass(o,id))
  }
  return rows
}
function materialSnapshot(o,slot){
  if(!o || slot>1)return null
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
  return {family,id,values}
}
function compatibleMaterial(o,slot,p){
  if(!p||!o||!Object.hasOwn(materialProperties,p.family)||slot>1||!p.values||typeof p.values!=='object')return false
  if(slot===1)return p.family==='cap'
  const test={...o,glass:false}
  switch(p.family){
    case 'base':return permitsBaseMetal(o)||!(p.values.metal>Math.max(...finishes.slice(0,3).map(r=>r[2])))
    case 'polymer':return p.id==='polymer.scatter'&&canUsePolymer(o)
    case 'cap':return false
    case 'glass':return !!o.glass || finishCards(test,0).some(r=>r.action==='glass')
    case 'paper':return paperFinishEligible(test)&&(p.id!=='fine20'||finePaperKinds.includes(test.kind))&&Object.hasOwn(paperFinishPresets,p.id)
    case 'stock':return Object.hasOwn(finishCatalog,p.id)&&catalogEligible(test,p.id)
    case 'shell':return shellFinishAllowed(test,p.id)&&(!p.id.startsWith('film.')||globalThis.MOGUP_ANGLE_COAT_V1===true)
    case 'cloth':return products[o.kind]?.material==='fabric'&&textileReadyIds.includes(p.id)&&textileAvailable(p.id)
  }
  return false
}
function applyMaterialSnapshot(o,slot,p){
  if(!compatibleMaterial(o,slot,p))return false
  if(slot===0){
    clearTextile(o);resetShellFinish(o);o.glass=p.family==='glass'
    if(p.family==='paper')selectPaperFinish(o,p.id)
    if(p.family==='polymer')choosePolymer(o)
    if(p.family==='stock')setCatalog(o,p.id)
    if(p.family==='shell')selectShellFinish(o,p.id)
    if(p.family==='cloth')selectTextile(o,p.id)
  }
  for(const k of materialProperties[p.family]){
    if(Object.hasOwn(p.values,k)&&Number.isFinite(p.values[k]))o[k]=p.values[k];else delete o[k]
  }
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
let shelfExpanded=false,shelfOthers=false,finishCatalogSelection='',shelfContext=null,materialTryOn=false,materialTryEpoch=0
// A global catalogue, not a list restricted to the currently selected mockup. Only the
// real target decides whether an action can run; carrier objects are metadata examples.
function materialIndex(o,slot){
  const current=finishCards(o,slot), byAction=new Map(current.map(r=>[r.action,{...r,eligible:true}]))
  // An older project can hold a finish this part no longer offers. It still counts as the one in use.
  const foreign=slot===0&&!current.some(r=>r.active)
  for(const kind of ['can','cup','toteCotton','boxTuck','keyHeart']){
    const worn=foreign?new Set(finishCards({...o,kind},0).filter(r=>r.active).map(r=>r.action)):null
    for(const r of finishCards({kind,glass:false},0))
      if(!byAction.has(r.action))byAction.set(r.action,{...r,active:!!worn?.has(r.action),eligible:false})
  }
  return [...byAction.values()]
}
function tryExtendedFinish(o,key,id){
  if(key==='paperFinish'){
    if(!paperFinishEligible(o)||(id==='fine20'&&!finePaperKinds.includes(o.kind))||!Object.hasOwn(paperFinishPresets,id))return false
    clearTextile(o);resetShellFinish(o);return selectPaperFinish(o,id)
  }
  if(key==='opticFinish'&&['clear','acid','cells'].includes(id)&&finishCards(o,0).some(r=>r.action==='opticFinish:'+id)){
    const was=o.glass;clearTextile(o);resetShellFinish(o);Object.assign(o,{glass:true,metal:0})
    if(id==='cells'){if(!was)chooseStudioGlass(o,'clear');o.bubbleRelief=true;o.bubbleSize??=7;o.bubbleDepth??=55;return true}
    // The signed relief is an independent layer. A deliberate optical edit does not destroy its size/depth or user's relief.
    return chooseStudioGlass(o,id)
  }
  return false
}
function materialGallery(o,slot) {
  const groups={all:tr('materialLibrary.all'),base:tr('materialLibrary.coatings'),metal:tr('materialLibrary.metals'),optics:tr('materialLibrary.iridescent'),glass:tr('materialLibrary.glass'),cloth:tr('materialLibrary.textiles'),paper:tr('materialLibrary.paper'),mine:tr('materialLibrary.saved')}
  const cards=materialIndex(o,slot),fits=cards.filter(r=>r.eligible||r.active),groupsHere=Object.keys(groups).filter(g=>g==='all'||g==='mine'||fits.some(r=>r.group===g))
  if(shelfContext?.o!==o||shelfContext?.slot!==slot){shelfContext={o,slot};finishCatalogSelection='';shelfExpanded=false;shelfOthers=false}
  const group=groupsHere.includes(finishCatalogSelection)?finishCatalogSelection:'all'
  const button=(action,html,css,label,on,disabled=false)=>btn(action,html,css,label,disabled).replace('<button','<button aria-pressed="'+!!on+'"')
  const shortTitles={'stock.steel':tr('materialLibrary.satinSteel'),'stock.turned':tr('materialLibrary.turnedRings'),'stock.brushed':tr('materialLibrary.brushed'),'stock.zinc':tr('materialLibrary.spangledZinc'),'stock.chrome':tr('materialLibrary.chrome'),'stock.soft':tr('materialLibrary.softTouch')}
  // Keep the four most useful compatible recipes up front. A paper or textile gets
  // its own fourth swatch instead of a disabled metal coating; never alias action IDs.
  const quick=cards.filter(r=>r.eligible && r.action.startsWith('finish:'))
  const extra=cards.find(r=>r.eligible && r.group==='paper') || cards.find(r=>r.eligible && !quick.includes(r))
  if(quick.length<4 && extra)quick.push(extra)
  const filters='<div class="mcFilters" role="group" aria-label="'+tr('materialLibrary.materialCategories')+'">'+groupsHere.map(k=>button('catalogGroup:'+k,groups[k],k===group?'chosen':'',groups[k],k===group)).join('')+'</div>'
  let content
  if(group==='mine'){
    const all=ownedMaterials()
    content=all.map(x=>{const ok=compatibleMaterial(o,slot,x.look);const on=ok&&JSON.stringify(x.look)===JSON.stringify(materialSnapshot(o,slot))
      return '<div class="mcSaved">'+button('useMaterial:'+x.key,esc(x.name)+(on?' ✓':''),'outline',ok?x.name:tr('materialLibrary.notAvailableForThisPart'),on,!ok)+btn('removeMaterial:'+x.key,'×','ico',tr('materialLibrary.remove')+' '+x.name)+'</div>'}).join('') || '<small>'+tr('materialLibrary.savedFinishesAppearHereColor')+'</small>'
  }else{
    const grid=(rows,css='')=>'<div class="mcGrid'+css+'">'+rows.map(r=>button(r.action,(r.image?'<span class="mcImg"><img width="144" height="144" loading="lazy" decoding="async" alt="" src="assets/swatch-'+r.image+'-v2.webp">'+(r.active?'<b aria-hidden="true">✓</b>':'')+'</span>':'')+'<span class="mcLabel">'+esc(shortTitles[r.image]||r.label)+'</span>'+(!r.eligible?'<small>'+tr('materialLibrary.otherPart')+'</small>':''),'mcCard'+(r.active?' chosen':''),r.eligible?r.label:r.label+' · '+tr('materialLibrary.notAvailableForThisPart2'),r.active,!r.eligible)).join('')+'</div>'
    const inGroup=r=>group==='all'||r.group===group, others=cards.filter(r=>!fits.includes(r)&&inGroup(r))
    content=shelfExpanded?grid(fits.filter(inGroup)):grid(quick,' mcQuick')
    if(shelfExpanded&&others.length)content+=btn('catalogOthers','<span>'+tr('materialLibrary.forOtherParts')+'</span><small class="groupValue">'+others.length+'</small>'+icon('ChevronDown',16),'mcMore')
      .replace('<button','<button aria-expanded="'+shelfOthers+'"')+(shelfOthers?grid(others,' mcOthers'):'')
  }
  const more=btn('catalogMore',rowContent('Grid2X2',shelfExpanded?tr('inspector.collapseLibrary'):tr('hdri.more')),'mcMore')
    .replace('<button','<button aria-expanded="'+shelfExpanded+'" aria-controls="materialShelfList"')
  return '<div class="mogupCatalog"><div class="mcHeading"><strong>'+tr('materialLibrary.materialLibrary')+'</strong></div>'+
    (shelfExpanded?more:'')+'<div id="materialShelfList">'+(shelfExpanded?filters:'')+content+'</div>'+(!shelfExpanded?more:'')+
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
    else if(key==='finish'){
      const [,g,m]=finishes[Number(val)]
      if(slot)sample.shine=g
      else {clearTextile(sample);resetShellFinish(sample);Object.assign(sample,{glass:false,metal:m,gloss:g})}
    }else if(key==='paperFinish'||key==='opticFinish')tryExtendedFinish(sample,key,val)
    else if(key==='polymer')choosePolymer(sample)
    else if(key==='catalogFinish')setCatalog(sample,val)
    else if(key==='shellFinish')selectShellFinish(sample,val)
    else if(key==='textile')selectTextile(sample,val)
    else if(key==='glass'){clearTextile(sample);resetShellFinish(sample);Object.assign(sample,{glass:true,metal:0,gloss:95})}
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
  if(key==='catalogOthers'){shelfOthers=!shelfOthers;inspector();document.querySelector('#panel [data-do="catalogOthers"]')?.focus({preventScroll:true});return true}
  if(key==='tryMaterial'){materialTryOn=!materialTryOn;inspector();return true}
  if(materialTryOn&&panel==='material'&&['finish','glass','polymer','catalogFinish','shellFinish','textile','paperFinish','opticFinish','useMaterial'].includes(key)&&previewFinish(key,val,o,slot))return true
  if((key==='paperFinish'||key==='opticFinish')&&!slot){if(finishCards(o,slot).some(r=>r.action===key+':'+val))change(()=>tryExtendedFinish(o,key,val));return true}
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
