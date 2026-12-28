// Any material on any part. A model keeps the rules of its own materials; what they leave out goes on by hand,
// and o.anyFinish says so. A saved project has no such mark, so nothing in it changes. A screen stays a screen.
function permitsBaseMetal(o,slot=0){const p=products[o.kind];return !!slot||!!o.capPart||!(p?.device||p?.lightBox)}
function permitsStudioGlass(o){
  const p=products[o.kind]
  return !p?.device && !['box','book','poster'].includes(o.kind) && !['paper','fabric'].includes(p?.material) &&
    (!formats[o.kind] || p?.shape==='block'&&p.material==='glass')
}
const lookLabels=Object.freeze({'shell.resin':()=>tr('materialLibrary.resinCoat'),'shell.enamel':()=>tr('materialLibrary.enamel'),'shell.vinyl':()=>tr('materialLibrary.softVinyl'),'film.smooth':()=>tr('materialLibrary.pearl'),'film.mica':()=>tr('materialLibrary.mica')})
const opticGlass=['','clear','acid','cells']
// What there is to choose from, by family.
function knownLook(family,id){
  switch(family){
    case 'base':return true
    case 'glass':return opticGlass.includes(id||'')
    case 'polymer':return id==='polymer.scatter'
    case 'paper':return Object.hasOwn(paperFinishPresets,id)
    case 'stock':return Object.hasOwn(finishCatalog,id)
    case 'shell':return Object.hasOwn(lookLabels,id)&&(!id.startsWith('film.')||globalThis.MOGUP_ANGLE_COAT_V1===true)
    case 'cloth':return textileReadyIds.includes(id)&&textileAvailable(id)
  }
  return false
}
// The model takes this material by its own rules.
function ownsLook(o,family,id){
  if(o.capPart)return family==='base'
  const bare={...o,glass:false,anyFinish:false}
  switch(family){
    case 'base':return true
    case 'glass':return permitsStudioGlass(o)
    case 'polymer':return canUsePolymer(bare)
    case 'paper':return paperFinishEligible(bare)&&(id!=='fine20'||finePaperEligible(bare))
    case 'stock':return catalogEligible(bare,id)
    case 'shell':return shellFinishAllowed(bare,id)
    case 'cloth':return products[o.kind]?.material==='fabric'
  }
  return false
}
const canWear=(o,family,id)=>!!o&&knownLook(family,id)&&(ownsLook(o,family,id)||permitsBaseMetal(o))
// Every choice of a material, by hand, from the shelf or by the agent, goes through here.
function wear(o,family,id=''){
  if(!canWear(o,family,id))return false
  const any=family!=='glass'&&!ownsLook(o,family,id), was=o.glass
  clearTextile(o)
  // The film of a chosen stock hands its own colour back, so a stock clears the last one by itself.
  if(family!=='stock')resetShellFinish(o)
  o.glass=family==='glass'
  if(any)o.anyFinish=true
  let ok=true
  if(family==='paper')ok=selectPaperFinish(o,id)
  else if(family==='polymer')ok=choosePolymer(o)
  else if(family==='stock')ok=setCatalog(o,id)
  else if(family==='shell')ok=selectShellFinish(o,id)
  else if(family==='cloth')selectTextile(o,id)
  else if(family==='glass'){
    o.metal=0
    if(!id)o.gloss=95
    else if(id==='cells'){if(!was)chooseStudioGlass(o,'clear');o.bubbleRelief=true;o.bubbleSize??=7;o.bubbleDepth??=55}
    else chooseStudioGlass(o,id)
  }
  if(any){
    // These begin with a clean object and take the mark away with the rest.
    o.anyFinish=true
    if(['cloth','paper'].includes(family)&&o.metal>14)o.metal=0
  }
  return ok!==false
}
// A saved weave on a thing that is no cloth never showed, and an old project must not wake it up.
const clothOn=o=>(o.anyFinish||products[o.kind]?.material==='fabric')&&typeof activeTextileId==='function'?activeTextileId(o):null

// The second part of a thing (cap, lid, casing) keeps a material of its own in capLook, under the names a body uses.
const lookFields=['glass','anyFinish','polymerId','polyScatter','polyTransmit','polyRough','polyGlow','catalogFinishId','catalogRough','catalogMetal','catalogSize','catalogAmount','catalogDirection','holoBase',
  'surfaceFinishId','finishBasePct','finishCoatPct','finishCoatRoughPct','finishEffectPct','paperFinishId','coatBand','glassBlur','glassScatter','density','through','reflect','refraction','ior','glassTint','bubbleRelief','bubbleSize','bubbleDepth',
  'textileId','texScale','texBump','texSheen','texAngle','texPile','texWidth','texDensity','texBend','texJitter','texSeed']
const bodyFields=['foil','bump','normalMap','spot','finishMap','heightMap','tangentMap','maskMap','repeatMap','ribFull','ribOffset','ribHeight','frost','wallScale','baseScale','liquid','metalCap']
const lookKeys=['glass','polymerId','catalogFinishId','surfaceFinishId','paperFinishId','textileId']
const capWears=o=>!!o?.capLook&&lookKeys.some(k=>o.capLook[k])
// The cap as an object of its own: every rule and every setting of a material reads it like a body.
function capItem(o){
  const c={...o};for(const k of lookFields)delete c[k]
  for(const k of bodyFields)delete c[k]
  return Object.assign(c,{color:o.cap,gloss:o.shine,glass:false},o.capLook,{metal:capFields(o).metal,anyFinish:true,capPart:true})
}
const capSlots=o=>isDevice(o)?[1,3]:[1]
// The program and the points a part needs for its material: '' for the ordinary ones.
const lookKind=o=>o.glass?'glass':finePaperActive(o)?'fine':clothOn(o)?'cloth':activePolymer(o)?'poly':catalogRecipe(o)&&catalogPack?'stock':''
const capKind=o=>capWears(o)?lookKind(capItem(o)):''
// What tells the model of a thing in a borrowed material from the ordinary model of the same thing.
const borrowed=o=>(o.anyFinish?'/any':'')+(!o.glass&&products[o.kind]?.material!=='fabric'&&clothOn(o)?'/cloth':'')+(capKind(o)&&'/cap-'+capKind(o))
function takeCap(o,c){
  const look={};for(const k of lookFields)if(k!=='anyFinish'&&c[k]!==undefined&&c[k]!==false&&c[k]!==null)look[k]=c[k]
  o.shine=c.gloss
  if(c.color!==o.cap)setMaterialColor(o,'cap',c.color)
  if(lookKeys.some(k=>look[k]))o.capLook={...look,metal:0}
  else delete o.capLook
}
function wearPart(o,slot,family,id=''){
  if(!slot)return wear(o,family,id)
  const c=capItem(o);if(slot!==1||!wear(c,family,id))return false
  delete c.polyGlow // the light edge is measured on a body
  takeCap(o,c);return true
}
// Gloss and Metal of the shelf for either part.
function basePart(o,slot,gloss,metal){if(slot)capFinish(o,gloss,metal);else baseFinish(o,gloss,metal)}
// Panel and agent name a card the same way.
function wearCard(o,slot,key,id){
  const family={glass:'glass',opticFinish:'glass',polymer:'polymer',paperFinish:'paper',catalogFinish:'stock',shellFinish:'shell',textile:'cloth'}[key]
  if(key==='finish'){const f=finishes[Number(id)];if(!f||id==='3'&&!permitsBaseMetal(o,slot))return false;basePart(o,slot,f[1],f[2]);return true}
  return !!family&&wearPart(o,slot,family,key==='polymer'?'polymer.scatter':key==='glass'?'':id)
}
