const test=require('node:test'), assert=require('node:assert/strict'), vm=require('node:vm'), fs=require('node:fs')
const c=vm.createContext({tr:key=>key,builtInName:s=>s,window:{},MOGUP_ANGLE_COAT_V1:true,formats:{glassCase:[],glassPanel:[],phone18Pro:[],boxTuck:[],board6:[],badgeClip:[]}})
for(const f of ['assets/products.js','src/fine-paper.js','src/cloth-finishes.js','src/packaging-finishes.js','src/any-material.js','src/catalog-finishes.js','src/pilot-scenes.js','src/material-library.js'])vm.runInContext(fs.readFileSync(f,'utf8'),c)
vm.runInContext("const finishes=[['matte',6,0],['satin',42,14],['gloss',88,0],['metal',76,96]]",c)
const o=kind=>({kind,physicalParts:1,color:'#1899df',logo:'ink',layers:{logo:{x:17}}})
test('real flat glass is not a paper or device screen; optics retain the artwork',()=>{
 for(const k of ['glassCase','glassPanel']){const a=o(k);assert(c.wearCard(a,0,'opticFinish','acid'));assert.equal(a.glassScatter,22);assert.equal(a.logo,'ink');assert.equal(a.color,'#1899df');assert.deepEqual(a.layers,{logo:{x:17}})}
 for(const k of ['book','box','boxTuck','phone18Pro','toteCanvas'])assert(!c.ownsLook(o(k),'glass',''));const can=k=>vm.runInContext('canWear',c)(o(k),'glass','');for(const k of ['book','box','boxTuck','toteCanvas'])assert(can(k),k);assert(!can('phone18Pro'))
})
test('housing materials are borrowed on new artwork surfaces, not their own; unversioned authored scenes remain readable',()=>{
 for(const k of ['board6','badgeClip']){const a=o(k);assert(c.paperFinishEligible(a));assert(c.catalogEligible(a,'leaf'));assert(!c.catalogEligible(a,'turned'));assert(!c.canUseShellFinish(a));assert(c.permitsBaseMetal(a))}
 assert(!c.canUseShellFinish(o('phone18Pro')));assert(c.catalogEligible(o('penEntity')))
 assert(c.canUseShellFinish({kind:'phone18Pro',surfaceFinishId:'shell.vinyl'}));assert(c.catalogEligible({kind:'board6',catalogFinishId:'chrome'}))
})
