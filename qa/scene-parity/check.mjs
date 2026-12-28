import {readFileSync} from 'node:fs'
import test from 'node:test'
import assert from 'node:assert/strict'
const read=p=>readFileSync(new URL('../../'+p,import.meta.url),'utf8')
const {map,mix,settings}=new Function('const studioMaps={}, T={Color:class {constructor(v){this.rgb=[1,3,5].map(i=>parseInt(v.slice(i,i+2),16)/255)} toArray(){return this.rgb}}};'+read('assets/atelier-ibl.js')+'\n'+read('assets/world-rim-basis.js')+'\n'+read('src/world-rim.js')+'\nreturn {map:studioMaps.atelier,mix:assembledPanels,settings:studioAssemblySettings}')()
const orig=map.ktx,originalSH=JSON.stringify(map.sh)
test('original map untouched, neutral defaults need no decode or new SH, no accidental off-rig',()=>{
 for(const s of [{},{worldColor:'#ffffff',worldContrast:100,edgePanel:false,sidePanel:false},{edgePanel:true,edgePower:0}]){
  assert.equal(settings(s,'atelier'),undefined);assert.equal(settings(s,'missing'),undefined)
 }
})
test('diffuse and specular track the same card and color; energy at zero/high contrast; cache is stable',()=>{
 const spec=s=>{const rig=settings(s,'atelier'),v=mix(map,rig);assert.equal(mix(map,rig),v);assert.equal(v.ktx.length,atob(orig).length);assert(v.sh.every(Number.isFinite));return v}
 const start=performance.now(),low=spec({worldContrast:0}),high=spec({worldContrast:150}),box=spec({sidePanel:true}),edge=spec({edgePanel:true}),night=spec({nightLighting:true}),nightEdge=spec({nightLighting:true,edgePanel:true}),tint=spec({worldColor:'#00ffff'})
 for(let i=0;i<3;i++){assert(Math.abs(high.sh[i]-map.sh[i])<.00001);assert(Math.abs(low.sh[i]-map.sh[i])<.00001);assert(box.sh[i]>map.sh[i]);assert(edge.sh[i]>map.sh[i]);assert(nightEdge.sh[i]>night.sh[i]);assert(Math.abs(night.sh[i]-.23*map.sh[i])<.00001)}
 assert(low.sh.slice(3).every(v=>v===0));assert(tint.sh[0]===0);assert.notDeepEqual(box.ktx,edge.ktx)
 assert.equal(map.ktx,orig);assert.equal(JSON.stringify(map.sh),originalSH)
 console.info('7 distinct world updates in cloud CPU, millis:',Math.round(performance.now()-start))
})