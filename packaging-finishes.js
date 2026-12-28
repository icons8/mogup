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
  return !o.glass && (!!o.anyFinish || !printedCarrier(o) && !(o.physicalParts===1 && p?.device) && (o.kind==='cup' || p?.material==='ceramic' || o.kind==='can' || p?.material==='metal' || p?.shape==='badge'))
}
// Pearl and mica are also laminated onto paper. Resin, enamel and vinyl are not.
function canUseFilm(o) {return canUseShellFinish(o) || paperFinishEligible(o)}
function shellFinishAllowed(o,id) {
  return Object.hasOwn(shellLabRecipes,id) && (shellLabRecipes[id].film ? canUseFilm(o) : canUseShellFinish(o))
}
function selectedShellFinish(o) {
  return shellFinishAllowed(o,o.surfaceFinishId)
}
// Millimetres of material the light passes through, from the product file: one number, or a list by material slot.
// The flat keyrings use their own thickness.
function polymerThickness(kind,slot=0){
  const mm=products[kind]?.polymer??(['keyHeart','keyMotel'].includes(kind)?products[kind].size[2]:0)
  return Array.isArray(mm)?mm[slot]??mm[0]:mm
}
// A body that was never molded counts as a 3 mm wall.
const foreignWall=3
const molded=kind=>[products[kind]?.polymer??polymerThickness(kind)].flat().some(mm=>mm>0)
function canUsePolymer(o){return !!o&&(!!o.anyFinish||molded(o.kind))}
function activePolymer(o){return canUsePolymer(o)&&o.polymerId==='polymer.scatter'&&!o.glass}
// polyGlow: light edges, a deeper middle and a second, sharp highlight. A project without it keeps the even look it was saved with.
function choosePolymer(o){if(!canUsePolymer(o))return false;clearTextile(o);resetShellFinish(o);Object.assign(o,{glass:false,metal:0,polymerId:'polymer.scatter',polyScatter:74,polyTransmit:44,polyRough:30,polyGlow:true});return true}
function resetShellFinish(o) {
  delete o.foil
  delete o.anyFinish
  clearPaperFinish(o)
  for(const k of ['polymerId','polyScatter','polyTransmit','polyRough','polyGlow'])delete o[k]
  if(typeof clearCatalog==='function')clearCatalog(o)
  for(const key of ['surfaceFinishId','finishBasePct','finishCoatPct','finishCoatRoughPct','finishEffectPct']) delete o[key]
}
function selectShellFinish(o,id) {
  const p=shellLabRecipes[id]
  if(!shellFinishAllowed(o,id))return false
  delete o.foil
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
  if(shots.some(s=>s?.colorView!=='neutral'&&(s?.items||[]).some(o=>!o.hidden&&(!o.glass&&clothOn(o)||capKind(o)==='cloth'))))flags.push('textile-weave:base-material')
  if(shots.some(s=>(s?.items||[]).some(o=>!o.hidden&&o.glass&&Number.isFinite(o.glassScatter)&&o.glassScatter!==(o.glassBlur||0))))flags.push('glass-haze:physical-frost')
  if(shots.some(catalogFallback))flags.push('stock-mesostructure:base-coating')
  return flags
}
function materialFallbackText(flags) {
  const lines=[]
  if(flags.includes('textile-weave:base-material'))lines.push(tr('packagingFinishes.cyclesKeepsTheFabricBase'))
  if(flags.includes('glass-haze:physical-frost'))lines.push(tr('packagingFinishes.cyclesUsesPhysicalFrostThe'))
  if(flags.includes('stock-mesostructure:base-coating'))lines.push(tr('packagingFinishes.cyclesPreservesBaseTintRoughness'))
  if(lines.length)lines.push(tr('packagingFinishes.toKeepTheStudioAppearance'))
  return lines.join(' ')
}
function opticalWarningText(s){return materialFallbackText(cyclesMaterialFallbacks([s]))}

// Paper and folding things kept a metal number that never showed. It counts from the first touch of Metal, so saved projects keep their look.
const metalSleeps=o=>{const p=products[o.kind];return !!p&&!o.capPart&&!!(p.opening||p.material==='paper')}
const metalOf=o=>metalSleeps(o)&&!o.foil?0:o.metal||0
// A flat face mirrors one even tone, so paper, boxes and books get a softbox of their own to mirror. Round metal finds it in the scene.
const foilFace=o=>metalSleeps(o)||o.kind==='box'||o.kind==='book'
function setMetal(o,v){o.metal=v;if(foilFace(o))o.foil=true}
// Softboxes: azimuth, elevation, half width, half height, power, soft edge, in degrees; 0 faces the camera, + is to its right.
const foilRig={amb:.62,boxes:[[-34,12,20,60,2.6,26],[93,10,26,60,4.6,16]]}
const foilRamp=(v,a,b)=>Math.min(1,Math.max(0,(v-a)/(b-a)))
// No metal is as pure in hue as paint: a deep colour is lifted by a share of itself, so black stays black.
function foilTint(tint,metal){
  const top=Math.max(...tint), lift=metal*foilRamp(top,0,.1)*Math.max(0,.16-top)/(top+.04), out=tint.map(v=>v*(1+lift)+lift*.03)
  const floor=metal*Math.max(0,.022-Math.max(...out))
  return out.map(v=>v+floor)
}
// How a tinted metal takes the softbox. hold: a pale one would burn out, so its bright side is held back.
// deep: towards full metal a flat or a black thing gets light lighter and dark darker. shine: black mirrors the lamp itself, not its own colour.
function foilLook(tint,metal,flat){
  const top=Math.max(...tint), black=1-foilRamp(top,.025,.1)
  return {hold:.75*Math.max(0,top-.16),deep:.6*foilRamp(metal,.5,1)*Math.max(flat?1:0,black)*(1-foilRamp(top,.3,.7)),shine:black*metal*metal*.34/Math.max(top,.02)}
}
const foilFlat=o=>{const p=products[o.kind];return o.kind==='box'||o.kind==='book'||!!p&&!p.film&&['box','card','folder','book'].includes(p.shape)}
let foilLight
// Six levels of a small cube, each softer than the last. The light is worked out once, a colour or the slider only tints it.
const foilLevels=()=>foilLight??=Array.from({length:6},(_,level)=>{
  const size=32>>level, light=new Float32Array(size*size*6), ease=t=>{const x=Math.min(1,Math.max(0,t));return x*x*(3-2*x)};let at=0
  for(let face=0;face<6;face++)for(let j=0;j<size;j++)for(let i=0;i<size;i++){
    const u=(i+.5)*2/size-1,v=(j+.5)*2/size-1
    const [x,y,z]=[[1,-v,-u],[-1,-v,u],[u,1,v],[u,-1,-v],[u,-v,1],[-u,-v,-1]][face]
    const turn=Math.atan2(x,z)/rad,rise=Math.atan2(y,Math.hypot(x,z))/rad;let sum=foilRig.amb
    for(const [a,e,w,h,power,edge] of foilRig.boxes){
      const soft=edge+level*40/7, side=(d,r)=>1-ease((d-r+soft)/(2*soft))
      sum+=(power-sum)*side(Math.abs(((turn-a+540)%360+360)%360-180),w)*side(Math.abs(rise-e),h)
    }
    light[at++]=sum
  }
  return light
})
// print.mat colours a mirror by the metal number, so half metal went grey: that share is taken out here.
// The last level is the even light of the room, it gives printed ink its brightness back.
// Ink is rougher than a glossy sheet and reads levels 2 and 3: they stay dim unless the sheet itself reads them, or black ink goes grey.
function foilCubeLevels(tint,metal,rough,flat=false){
  const [r,g,b]=tint.map(v=>metal<1?v/(1+(v-1)*metal):1), room=1.2*Math.min(1,metal/.15)
  const {hold,deep,shine}=foilLook(tint,metal,flat), own=rough*7-.4
  return foilLevels().map((light,level)=>{
    const data=new Float32Array(light.length*4), dim=level===2||level===3?1-.85*Math.min(1,Math.max(0,Math.abs(level-own)-1)):1
    for(let i=0;i<light.length;i++){const l=light[i],v=dim*(l*(l/1.3)**deep+dim*shine*foilRamp(l,.62,2.6)**2)/(1+hold*l);data.set(level===5?[room,room,room,1]:[r*v,g*v,b*v,1],i*4)}
    return data
  })
}
// A coating from the library: up to the metal of Satin it stays paint.
function baseFinish(o,gloss,metal){clearTextile(o);resetShellFinish(o);Object.assign(o,{gloss,metal,glass:false});if(metal>14)setMetal(o,metal)}
// The second part of a thing (cap, lid, casing) has a metal of its own once it is asked for. Until then it is what the model says.
function capMetal(o,slot=1){
  const p=products[o.kind]
  if(Number.isFinite(o.capLook?.metal))return o.capLook.metal/100
  if(p?.cameraPlate&&slot===3)return .37
  if(p?.pieces)return o.metal/100
  if(o.physicalParts===1&&p&&slot===1){
    if(p.binding==='wire'||p.staple)return .9
    if(['folder','box'].includes(p.shape))return 0
  }
  if(p?.material==='fabric'||slot===1&&o.plasticCap)return 0
  return p?.cap?.metal||o.metalCap?.94:p&&(p.material==='paper'||p.cap&&p.material!=='metal')?.08:.84
}
const capFields=o=>({metal:Math.round(100*capMetal(o,products[o.kind]?.cameraPlate?3:1)),...o.capLook})
function setCap(o,k,v){o.capLook={...o.capLook,[k]:v}}
function capFinish(o,gloss,metal){o.shine=gloss;if(metal>14)o.capLook={metal};else delete o.capLook}

// Printable coated stock: existing Mogup paper grain with a progressively
// smoother finish. No swatch tint, no alteration of artwork or sheet geometry.
const paperFinishPresets=Object.freeze({
  fine20:Object.freeze({name:'Fine fibre · uncoated paper',rough:.88,coat:0,coatRough:.88,tooth:0}),
  paperSatin:Object.freeze({name:'Satin coated paper',rough:.54,coat:0,coatRough:.35,tooth:.115}),
  paperSilk:Object.freeze({name:'Silk magazine paper',rough:.38,coat:.25,coatRough:.23,tooth:.078}),
  paperCoated:Object.freeze({name:'High-gloss coated paper',rough:.24,coat:.64,coatRough:.093,tooth:.034}),
})
function paperFinishEligible(o) {
  return !o.glass && (!!o.anyFinish || ['box','book','poster'].includes(o.kind) || products[o.kind]?.material==='paper' || printedCarrier(o))
}
function paperFinishRecipe(o) {
  return paperFinishEligible(o)&&(o.paperFinishId!=='fine20'||finePaperActive(o))&&Object.hasOwn(paperFinishPresets,o.paperFinishId)?paperFinishPresets[o.paperFinishId]:null
}
// coatBand: the varnish shows one soft diagonal reflection. A project without it keeps the even varnish it was saved with.
function clearPaperFinish(o){delete o.paperFinishId;delete o.coatBand}
function selectPaperFinish(o,id) {
  if((id==='fine20'&&!finePaperEligible(o))||!paperFinishEligible(o)||!Object.hasOwn(paperFinishPresets,id))return false
  delete o.foil
  clearPaperFinish(o)
  o.paperFinishId=id
  if(id==='paperCoated')o.coatBand=true
  return true
}
