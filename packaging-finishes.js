// Generated from finish-lab authoring recipes; only opt-in lit shell previews.
const shellLabRecipes=Object.freeze({"shell.resin":{"coatRough":0.097,"roughness":0.23,"metal":0.042,"coat":0.8,"grainWeight":0.0115},"shell.enamel":{"coatRough":0.085,"roughness":0.21,"metal":0,"coat":0.88,"grainWeight":0.019},"shell.vinyl":{"coatRough":0.19,"roughness":0.35,"metal":0,"coat":0.32,"grainWeight":0.095},"film.smooth":{"coatRough":0.105,"roughness":0.22,"metal":0.64,"coat":0.76,"grainWeight":0.012,"film":[0.65,420,0,0]},"film.mica":{"coatRough":0.145,"roughness":0.31,"metal":0.44,"coat":0.61,"grainWeight":0.055,"film":[0.94,420,1,0]}});
// UI and renderer share slot eligibility. Preserve existing glass/stock paths.
// New built-in starters opt in. Do not reinterpret any existing project or its assigned coatings.
function printedCarrier(o) {
  const p=products[o.kind]
  return o.physicalParts===1 && (p?.shape==='sign' || p?.shape==='badge')
}
function canUseShellFinish(o) {
  const p=products[o.kind]
  return !o.glass && !printedCarrier(o) && !(o.physicalParts===1 && p?.device) && (o.kind==='cup' || p?.material==='ceramic' || o.kind==='can' || p?.material==='metal' || p?.shape==='badge')
}
// Pearl and mica are also laminated onto paper. Resin, enamel and vinyl are not.
function canUseFilm(o) {return canUseShellFinish(o) || paperFinishEligible(o)}
function shellFinishAllowed(o,id) {
  return Object.hasOwn(shellLabRecipes,id) && (shellLabRecipes[id].film ? canUseFilm(o) : canUseShellFinish(o))
}
function selectedShellFinish(o) {
  return shellFinishAllowed(o,o.surfaceFinishId)
}
function canUsePolymer(o){return !!o&&['keyHeart','keyMotel'].includes(o.kind)}
function activePolymer(o){return canUsePolymer(o)&&o.polymerId==='polymer.scatter'&&!o.glass}
function choosePolymer(o){if(!canUsePolymer(o))return false;clearTextile(o);resetShellFinish(o);Object.assign(o,{glass:false,metal:0,polymerId:'polymer.scatter',polyScatter:74,polyTransmit:44,polyRough:30});return true}
function resetShellFinish(o) {
  clearPaperFinish(o)
  for(const k of ['polymerId','polyScatter','polyTransmit','polyRough'])delete o[k]
  if(typeof clearCatalog==='function')clearCatalog(o)
  for(const key of ['surfaceFinishId','finishBasePct','finishCoatPct','finishCoatRoughPct','finishEffectPct']) delete o[key]
}
function selectShellFinish(o,id) {
  const p=shellLabRecipes[id]
  if(!shellFinishAllowed(o,id))return false
  clearPaperFinish(o)
  if(typeof clearCatalog==='function')clearCatalog(o)
  Object.assign(o,{surfaceFinishId:id,finishBasePct:Math.round(p.roughness*100),finishCoatPct:Math.round(p.coat*100),finishCoatRoughPct:Math.round(p.coatRough*100)})
  if(p.film)o.finishEffectPct=Math.round(100*p.film[0]);else delete o.finishEffectPct
  return true
}

function liveFilm(o){
  const f=globalThis.MOGUP_ANGLE_COAT_V1===true && canUseFilm(o) && shellLabRecipes[o.surfaceFinishId]?.film
  return f?[Number.isFinite(o.finishEffectPct)?Math.max(0,Math.min(1,o.finishEffectPct/100)):f[0],f[1],f[2],1]:null
}
function catalogFallback(s){return (s?.items||[]).some(o=>!o.hidden&&typeof catalogRecipe==='function'&&catalogRecipe(o)?.mode>0&&catalogRecipe(o)?.mode<8)}
function cyclesMaterialFallbacks(shots) {
  const flags=[]
  if(shots.some(s=>(s?.items||[]).some(o=>!o.hidden&&activePolymer(o))))flags.push("polymer-scatter:studio-only")
  if(shots.some(s=>(s?.items||[]).some(o=>!o.hidden&&!o.glass&&products[o.kind]?.material==='fabric'&&activeTextileId(o))))flags.push('textile-weave:base-material')
  if(shots.some(s=>(s?.items||[]).some(o=>!o.hidden&&o.glass&&Number.isFinite(o.glassScatter)&&o.glassScatter!==(o.glassBlur||0))))flags.push('glass-haze:physical-frost')
  if(shots.some(catalogFallback))flags.push('stock-mesostructure:base-coating')
  return flags
}
function materialFallbackText(flags) {
  const lines=[]
  if(flags.includes("polymer-scatter:studio-only"))lines.push(tr('packagingFinishes.polymerScatteringIsAStudio'))
  if(flags.includes('textile-weave:base-material'))lines.push(tr('packagingFinishes.cyclesKeepsTheFabricBase'))
  if(flags.includes('glass-haze:physical-frost'))lines.push(tr('packagingFinishes.cyclesUsesPhysicalFrostThe'))
  if(flags.includes('stock-mesostructure:base-coating'))lines.push(tr('packagingFinishes.cyclesPreservesBaseTintRoughness'))
  if(lines.length)lines.push(tr('packagingFinishes.toKeepTheStudioAppearance'))
  return lines.join(' ')
}
function opticalWarningText(s){return materialFallbackText(cyclesMaterialFallbacks([s]))}

// Printable coated stock: existing Mogup paper grain with a progressively
// smoother finish. No swatch tint, no alteration of artwork or sheet geometry.
const paperFinishPresets=Object.freeze({
  fine20:Object.freeze({name:'Fine fibre · uncoated paper',rough:.88,coat:0,coatRough:.88,tooth:0}),
  paperSatin:Object.freeze({name:'Satin coated paper',rough:.54,coat:0,coatRough:.35,tooth:.115}),
  paperSilk:Object.freeze({name:'Silk magazine paper',rough:.38,coat:.25,coatRough:.23,tooth:.078}),
  paperCoated:Object.freeze({name:'High-gloss coated paper',rough:.24,coat:.64,coatRough:.093,tooth:.034}),
})
function paperFinishEligible(o) {
  return !o.glass && (['box','book','poster'].includes(o.kind) || products[o.kind]?.material==='paper' || printedCarrier(o))
}
function paperFinishRecipe(o) {
  return paperFinishEligible(o)&&(o.paperFinishId!=='fine20'||finePaperActive(o))&&Object.hasOwn(paperFinishPresets,o.paperFinishId)?paperFinishPresets[o.paperFinishId]:null
}
function clearPaperFinish(o){delete o.paperFinishId}
function selectPaperFinish(o,id) {
  if((id==='fine20'&&!finePaperKinds.includes(o.kind))||!paperFinishEligible(o)||!Object.hasOwn(paperFinishPresets,id))return false
  o.paperFinishId=id
  return true
}
