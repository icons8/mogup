// Three finishes use the same library mesh. Each is available in an existing case.
const vialFinishes={ampoule:'clear',ampouleSatin:'satin',ampouleRibs:'ribs'}
products.ampouleSatin={...products.ampoule,id:'ampouleSatin',name:'50 ml vial · Frosted glass',aliases:['frosted vial']}
products.ampouleRibs={...products.ampoule,id:'ampouleRibs',name:'50 ml vial · Ribbed plastic',aliases:['ribbed vial','plastic vial'],material:'plastic',polymer:2,color:'#d9a184'}
// Wall and base multipliers are shared by the analytic shell and Cycles mesh.
function vessel(o) {
  const spec=products[o.kind]
  return {...spec,wall:spec.wall*(o.wallScale??100)/100,base:spec.base*(o.baseScale??100)/100}
}
function materialSample(finish='clear') {
  const kind=Object.keys(vialFinishes).find(k=>vialFinishes[k]===finish)
  const p=products[kind]
  const o={...item(kind,0,false),color:p.color,cap:p.cap.color,ring:'#8a5f4e',metal:0,gloss:94,
    glass:true,shine:78,refraction:49}
  o.logo=swissBlack
  o.layers.logo={...transform(0,445),sx:1.18,sy:1.18}
  o.caption='50 mL    /    1.69 FL OZ'
  o.layers.caption={...transform(0,890),color:mogupBrown,sx:.6,sy:.6,font:'Geist'}
  if(finish==='clear') o.color='#fff3ce'
  if(finish==='satin') Object.assign(o,{glassBlur:64,gloss:71})
  if(finish==='ribs') {
    Object.assign(o,{glass:false,gloss:54,finishMap:'ribs',bump:18,normalMap:56})
    choosePolymer(o)
  }
  return shot(p.name,kind,0,6,{category:productCategories.package,look:'gallery',ground:libraryGround,
    angle:0,elev:9,fov:22,floating:true,zoom:.95,focusY:1.78,items:[o]})
}


// Studio optic profiles are edits to the existing dielectric, never replacement meshes or colours.
const studioGlassProfiles=Object.freeze({
 clear:{gloss:94,glassBlur:0,glassScatter:0,refraction:60,ior:151,reflect:100,density:36,through:100},
 acid:{gloss:72,glassBlur:66,glassScatter:22,refraction:60,ior:151,reflect:92,density:36,through:97}
})
function chooseStudioGlass(o,id){
 if(!o?.glass||!Object.hasOwn(studioGlassProfiles,id))return false
 Object.assign(o,studioGlassProfiles[id]);return true
}
function isStudioGlass(o,id){return !!o?.glass && Object.hasOwn(studioGlassProfiles,id) && Object.entries(studioGlassProfiles[id]).every(([k,n])=>o[k]===n)}
function glassProfileControls(o){if(!o?.glass)return ''
 return '<div class="seg glassProfiles">'+btn('studioGlass:clear',tr('pilotScenes.clearGlass'),isStudioGlass(o,'clear')?'on':'')+btn('studioGlass:acid',tr('pilotScenes.etchedGlass'),isStudioGlass(o,'acid')?'on':'')+'</div>'
}
