import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import {readFileSync} from 'node:fs'
const source=readFileSync(new URL('../../src/packaging-finishes.js',import.meta.url),'utf8')
const products={cup:{},can:{},mug:{material:'ceramic'},tin:{material:'metal'},pin:{shape:'badge',material:'plastic'},carton:{material:'paper'},tube:{material:'plastic'},wax:{material:'wax'}}
const c=vm.createContext({products}); vm.runInContext(source,c)
test('only three physical shell presets; never adopt glass, paper, soft plastic or wax',()=>{
 assert.equal(c.selectedShellFinish({kind:'cup',surfaceFinishId:'future.unsupported'}),false)
 assert.deepEqual(Array.from(vm.runInContext('Object.keys(shellLabRecipes)',c)).filter(k=>k.startsWith('shell.')),['shell.resin','shell.enamel','shell.vinyl'])
 for(const kind of ['cup','can','mug','tin','pin'])assert.equal(c.canUseShellFinish({kind}),true)
 for(const kind of ['carton','tube','wax','missing'])assert.equal(c.canUseShellFinish({kind}),false)
 const o={kind:'cup',glass:true,color:'#024189'};assert.equal(c.selectShellFinish(o,'shell.enamel'),false);assert.deepEqual(o,{kind:'cup',glass:true,color:'#024189'})
})
test('explicit finish stores independently authored percentages without retinting the shell or changing ink, trim, input maps or labels',()=>{
 const orig={kind:'cup',color:'#024189',cap:'#eeeeee',metal:63,gloss:18,art:true,logo:'FORM',layers:{logo:{press:{depth:.4}}}};const o=structuredClone(orig)
 assert.equal(c.selectShellFinish(o,'unknown-id'),false);assert.deepEqual(o,orig)
 assert.equal(c.selectShellFinish(o,'shell.enamel'),true);assert.deepEqual([o.finishBasePct,o.finishCoatPct,o.finishCoatRoughPct],[21,88,9])
 assert.equal(c.selectShellFinish(o,'shell.vinyl'),true);assert.deepEqual([o.finishBasePct,o.finishCoatPct,o.finishCoatRoughPct],[35,32,19])
 c.resetShellFinish(o);assert.deepEqual(o,orig)
})
