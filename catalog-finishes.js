// Editable manufactured coatings; same user tint across all presets unless a swatch is requested.
const finishCatalog=Object.freeze({
 soft:{name:'Soft-touch',rough:.52,metal:0,coat:.057,coatRough:.48,mode:1,scale:100,strength:51,swatch:'#5d6368'},
 steel:{name:'Satin steel',rough:.508,metal:.88,coat:0,coatRough:.24,mode:2,scale:100,strength:60,swatch:'#909eb0'},
 turned:{name:'Turned rings',rough:.399,metal:.98,coat:0,coatRough:.24,mode:3,scale:100,strength:84,swatch:'#cbd6e2'},
 leaf:{name:'Flake · lime',rough:.305,metal:.68,coat:.48,coatRough:.194,mode:4,scale:100,strength:69,swatch:'#9cbf52'},
 ocean:{name:'Flake · cobalt',rough:.279,metal:.72,coat:.64,coatRough:.143,mode:5,scale:100,strength:85,swatch:'#40699f'},
 brushed:{name:'Brushed aluminum',rough:.384,metal:.95,coat:0,coatRough:.24,mode:6,scale:100,strength:76,swatch:'#b5c6d9'},
 zinc:{name:'Spangled zinc',rough:.376,metal:.85,coat:0,coatRough:.25,mode:7,scale:100,strength:75,swatch:'#9caabe'},
 chrome:{name:'Polished chrome',rough:.19,metal:.95,coat:0,coatRough:.19,mode:8,scale:100,strength:0,swatch:'#e8eef8'},
 // Soft holographic foils: mode 9 and up. The swatch is the tint a fresh pick starts from.
 holoPastel:{name:'Pastel holo',rough:.40,metal:0,coat:.18,coatRough:.28,mode:9,scale:100,strength:90,swatch:'#e9e6f7',holo:true},
 holoSilver:{name:'Silver holo',rough:.26,metal:.12,coat:.42,coatRough:.16,mode:10,scale:100,strength:85,swatch:'#dfe3ec',holo:true},
 holoDark:{name:'Dark holo',rough:.34,metal:.08,coat:.40,coatRough:.18,mode:11,scale:100,strength:85,swatch:'#2b2a3d',holo:true},
 holoGrain:{name:'Grain holo',rough:.46,metal:0,coat:.10,coatRough:.34,mode:12,scale:100,strength:80,swatch:'#e4e6f2',holo:true}
})
const holoTints=Object.freeze(['#e9e6f7','#f3b9d4','#b4ecd3','#aed0f7','#ecc878','#2b2a3d'])
let catalogPack=null,catalogPromise=null
async function loadCatalogPack(){
 if(catalogPack)return catalogPack
 if(!catalogPromise)catalogPromise=fetch('assets/catalog-finish-pack.json').then(r=>{if(!r.ok)throw Error('catalog pack unavailable');return r.json()}).then(p=>{
   if(p.version!==1||!Array.isArray(p.programs)||p.programs.length!==2)throw Error('incompatible catalog pack')
   return catalogPack=p.programs.map(v=>Uint8Array.from(atob(v),c=>c.charCodeAt(0)))
 }).catch(e=>{catalogPromise=null;throw e})
 return catalogPromise
}
// Foil, metallic and soft-touch stocks exist on paper. Lathe rings and zinc spangle do not.
const paperCatalog=Object.freeze(['soft','steel','leaf','ocean','brushed','chrome','holoPastel','holoSilver','holoDark','holoGrain'])
function catalogEligible(o,id){
 if(paperFinishEligible(o))return !id||paperCatalog.includes(id)
 const p=products[o.kind];return !o.glass && (['cup','can','bottle'].includes(o.kind)||!!p && !p.device && ['ceramic','plastic','metal'].includes(p.material))
}
function catalogRecipe(o){return Object.hasOwn(finishCatalog,o.catalogFinishId)&&catalogEligible(o,o.catalogFinishId)?finishCatalog[o.catalogFinishId]:null}
function holoRecipe(o){const r=catalogRecipe(o);return r?.holo?r:null}
function clearCatalog(o){for(const k of ['catalogFinishId','catalogRough','catalogMetal','catalogSize','catalogAmount','catalogDirection'])delete o[k]
 // A foil preset tints the object only while the foil is on. A tint the person mixed stays.
 if(!o.holoBase)return
 const own=!holoTints.includes(o.color)&&!Object.values(finishCatalog).some(r=>r.holo&&r.swatch===o.color)
 if(!own&&/^#[\da-f]{6}$/i.test(o.holoBase))setMaterialColor(o,'color',o.holoBase)
 delete o.holoBase
}
function setCatalog(o,id){
 if(!Object.hasOwn(finishCatalog,id)||!catalogEligible(o,id))return false
 const was=holoRecipe(o),tint=o.color,base=o.holoBase;resetShellFinish(o);const r=finishCatalog[id];Object.assign(o,{catalogFinishId:id,catalogRough:Math.round(r.rough*1000)/10,catalogMetal:Math.round(r.metal*100),catalogSize:r.scale,catalogAmount:r.strength,catalogDirection:0})
 if(r.holo){o.holoBase=base||o.color;setMaterialColor(o,'color',was&&tint!==was.swatch?tint:r.swatch)}
 return true
}
const catalogScaleRange=Object.freeze({min:30,max:250,home:100})
const catalogScaleStops=Object.freeze([50,100,200])
function catalogScale(o){return Math.min(catalogScaleRange.max,Math.max(catalogScaleRange.min,Number.isFinite(o.catalogSize)?o.catalogSize:catalogScaleRange.home))}
function catalogScaleControls(o,chosen){
 if(chosen.mode===8)return ''
 const v=catalogScale(o)
 return amount('catalogSize',tr('catalogFinishes.patternScale'),catalogScaleRange.min,catalogScaleRange.max)+
   '<div class="seg" role="group" aria-label="'+tr('catalogFinishes.surfacePatternSize')+'">'+catalogScaleStops.map((pct,i)=>btn('catalogSize:'+pct,[tr('catalogFinishes.fine'),'1:1',tr('catalogFinishes.coarse')][i],v===pct?'on':'')).join('')+'</div>'+
   amount('catalogAmount',tr('catalogFinishes.patternStrength'),0,100)
}
function catalogValues(o,r){const n=(v,d,a,b)=>Math.min(b,Math.max(a,Number.isFinite(v)?v:d))
 return {rough:n(o.catalogRough,r.rough*100,8,96)/100,metal:n(o.catalogMetal,r.metal*100,0,100)/100,profile:[r.mode,catalogScale(o)/100,n(o.catalogAmount,r.strength,0,100)/100,n(o.catalogDirection,0,0,180)*Math.PI/180]}
}
function catalogControls(o,showPicker=true){
 if(!catalogEligible(o))return ''
 const chosen=catalogRecipe(o)
 if(!showPicker&&!chosen)return ''
 let s='<details class="sceneGroup" data-group="manufactured"'+(chosen?' open':'')+'>'+disclosure('Droplet',showPicker?tr('catalogFinishes.plasticAndMetals'):builtInName(chosen.name))
 if(showPicker)for(const group of [['soft','steel'],['turned','brushed'],['leaf','ocean'],['zinc','chrome'],['holoPastel','holoSilver'],['holoDark','holoGrain']])s+='<div class="seg">'+group.filter(id=>catalogEligible(o,id)).map(id=>btn('catalogFinish:'+id,builtInName(finishCatalog[id].name),o.catalogFinishId===id?'on':'')).join('')+'</div>'
 if(chosen){s+=amount('catalogRough',tr('catalogFinishes.roughness'),8,96)+amount('catalogMetal',tr('catalogFinishes.metalness'),0,100)
 s+=catalogScaleControls(o,chosen)
 if([2,3,6].includes(chosen.mode))s+=amount('catalogDirection',tr('catalogFinishes.brushDirection'),0,180,'°')
 s+=btn('catalogSwatch',tr('catalogFinishes.useSampleTint'),'outline')+(chosen.holo?'':'<small>'+tr('catalogFinishes.changingFinishKeepsYourColor')+'</small>')}
 return s+'</details>'
}
