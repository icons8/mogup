import test from 'node:test';import assert from 'node:assert/strict';import vm from 'node:vm';import {readFileSync} from 'node:fs'
const c=vm.createContext({products:{can:{material:'metal'},paper:{material:'paper'},mug:{material:'ceramic'},device:{material:'plastic',device:true}},tr:(ru,en)=>en});for(const name of ['packaging-finishes','catalog-finishes'])vm.runInContext(readFileSync(new URL('../../src/'+name+'.js',import.meta.url),'utf8'),c)
test('independent parameters and color for every manufacturing family',()=>{for(const [id,rough,metal] of [['steel',.508,.88],['soft',.52,0],['turned',.399,.98],['leaf',.305,.68],['ocean',.279,.72],['brushed',.384,.95],['zinc',.376,.85],['chrome',.19,.95]]){let o={kind:'can',color:'#1869b9',logo:'FORM',ink:4};assert.ok(c.setCatalog(o,id));let v=c.catalogValues(o,c.catalogRecipe(o));assert.ok(Math.abs(v.rough-rough)<1e-8);assert.equal(v.metal,metal);assert.equal(o.color,'#1869b9');assert.equal(o.logo,'FORM');assert.equal(o.ink,4);assert.equal(c.catalogFallback({items:[o]}),id!=='chrome');o.hidden=true;assert.equal(c.catalogFallback({items:[o]}),false)}})
test('no default change/forbidden materials/undo shell selection',()=>{for(const o of [{kind:'paper',glass:true},{kind:'device'},{kind:'can',glass:true}]){assert.equal(c.setCatalog(o,'soft'),false);assert.equal(c.catalogRecipe(o),null)}let o={kind:'can',color:'#580bbc'};assert.equal(c.setCatalog(o,'x'),false);c.selectShellFinish(o,'film.smooth');c.setCatalog(o,'turned');assert.equal(o.surfaceFinishId,undefined);c.selectShellFinish(o,'shell.enamel');assert.equal(c.catalogRecipe(o),null);assert.equal(o.color,'#580bbc')})
test('paper takes foil, metallic and soft-touch, not lathe rings or zinc',()=>{
 for(const id of ['soft','steel','leaf','ocean','brushed','chrome']){const o={kind:'paper',color:'#580bbc'};assert.ok(c.setCatalog(o,id),id);assert.ok(c.catalogRecipe(o));assert.equal(o.color,'#580bbc')}
 for(const id of ['turned','zinc']){const o={kind:'paper'};assert.equal(c.setCatalog(o,id),false);assert.equal(c.catalogRecipe({...o,catalogFinishId:id}),null)}
})
test('pattern scale has its own channel and safe limits; old 100% never changes accepted appearance',()=>{
 for(const id of ['soft','steel','turned','leaf','ocean','brushed','zinc']){const o={kind:'can',color:'#465a5b',ink:4,logo:'O',layers:{logo:{x:23,y:9,scale:.7}}}
 c.setCatalog(o,id);const r=c.catalogRecipe(o);let baseline=c.catalogValues(o,r), values=structuredClone(o);delete o.catalogSize;assert.equal(c.catalogScale(o),100)
 for(const [input,mult] of [[50,.5],[100,1],[200,2],[173,1.73],[-20,.3],[1000,2.5],[NaN,1]]){
  o.catalogSize=input;let v=c.catalogValues(o,r);assert.equal(v.profile[1],mult);assert.equal(v.rough,baseline.rough);assert.equal(v.metal,baseline.metal);assert.equal(v.profile[2],baseline.profile[2]);assert.deepEqual(o.layers,values.layers);assert.equal(o.ink,4);assert.equal(o.color,values.color)
 }}
})
const holoIds=['holoPastel','holoSilver','holoDark','holoGrain']
c.setMaterialColor=(o,key,value)=>{o[key]=value}
test('a holographic foil starts from its tint and gives the old color back',()=>{
 for(const id of holoIds)for(const kind of ['can','paper','mug']){const o={kind,color:'#580bbc'};assert.ok(c.setCatalog(o,id),id+kind);assert.equal(o.color,c.catalogRecipe(o).swatch);c.resetShellFinish(o);assert.equal(o.color,'#580bbc');assert.equal(o.holoBase,undefined)}
 for(const o of [{kind:'device'},{kind:'can',glass:true}])assert.equal(c.setCatalog(o,'holoPastel'),false)
})
test('a tint chosen by the person survives other foils, a saved project and a plain finish',()=>{
 let o={kind:'paper',color:'#580bbc'};c.setCatalog(o,'holoPastel');o.color='#12ab56';o.catalogAmount=35
 o=JSON.parse(JSON.stringify(o));assert.equal(o.color,'#12ab56');assert.equal(c.catalogValues(o,c.catalogRecipe(o)).profile[2],.35)
 c.setCatalog(o,'holoSilver');assert.equal(o.color,'#12ab56');c.setCatalog(o,'soft');assert.equal(o.color,'#12ab56');assert.equal(o.holoBase,undefined)
})
test('an old project with a catalog finish keeps every field',()=>{
 const o={kind:'can',color:'#1869b9',catalogFinishId:'leaf',catalogRough:31,catalogSize:100};const was=JSON.stringify(o);assert.equal(c.holoRecipe(o),null);c.catalogValues(o,c.catalogRecipe(o));assert.equal(JSON.stringify(o),was)
 c.setCatalog(o,'steel');assert.equal(o.color,'#1869b9')
})
