const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm')
const context=vm.createContext({tr:key=>key,builtInName:s=>s,formats:{sheetA4:[20,30]},window:{},MOGUP_ANGLE_COAT_V1:true})
for(const f of ['assets/products.js','src/fine-paper.js','src/cloth-finishes.js','src/packaging-finishes.js','src/any-material.js','src/catalog-finishes.js','src/pilot-scenes.js','src/material-library.js'])vm.runInContext(fs.readFileSync(f,'utf8'),context)
vm.runInContext("const finishes=[['matte',6,0],['satin',42,14],['gloss',88,0],['metal',76,96]]",context)
const registry=JSON.parse(fs.readFileSync('pilot/coverage/registry.json'))
test('all 28 picker and 5 extra materials have a card on every thing, its own ones first',()=>{
 assert.equal(registry.filter(r=>r.visible).length,28);assert.equal(registry.length,33);assert.equal(new Set(registry.map(r=>r.action)).size,33)
 for(const kind of ['boxTuck','toteCotton','cup']){const cards=context.finishCards({kind,glass:false},0)
  assert.equal(registry.filter(r=>r.action).length,33);assert.equal(cards.find(c=>c.action==='polymer:scatter').own,false);assert.ok(cards.findIndex(c=>!c.own)>cards.findLastIndex(c=>c.own));for(const r of registry)assert.ok(cards.find(c=>c.action===r.action),kind+':'+r.action)
  assert.equal(cards.some(c=>c.action==='textile:felt'),false)
 }
})
test('a glass box and a paper box are both reversible and store no artwork',()=>{
 const o={kind:'boxTuck',glass:false,color:'#2676b2',logo:'A',layers:{logo:{x:23}},gloss:44,metal:0,repeatMap:150,bubbleRelief:true,bubbleDepth:-77}
 const orig=JSON.stringify(o)
 const box=JSON.parse(orig);assert(context.wearCard(box,0,'opticFinish','acid'));assert(box.glass);assert.equal(box.logo,'A');assert.equal(box.color,'#2676b2')
 assert.equal(context.wearCard(o,0,'paperFinish','paperSilk'),true);assert.equal(context.paperFinishRecipe(o).rough,.38);assert.equal(o.bubbleDepth,-77)
 let p=context.materialSnapshot(o,0);assert.equal(p.family,'paper');assert.equal(p.id,'paperSilk');assert.deepEqual(Object.keys(p.values),[])
 const another={kind:'sheetA4',color:'#ee3322',logo:'B'};assert(context.applyMaterialSnapshot(another,0,p));assert.equal(another.color,'#ee3322');assert.equal(another.logo,'B');assert.equal(another.paperFinishId,'paperSilk')
 assert(context.compatibleMaterial({kind:'cup'},0,p));context.resetShellFinish(o);assert.equal(JSON.stringify(o),orig)
})
test('embossed glass reuses existing signed layer, preserves a tuned cell size and negative depth',()=>{
 const o={kind:'cup',color:'#aabbcc',logo:'A',bubbleDepth:-42,bubbleSize:9}
 assert(context.wearCard(o,0,'opticFinish','cells'));assert.equal(o.bubbleDepth,-42);assert.equal(o.bubbleSize,9);assert.equal(o.color,'#aabbcc');assert.equal(o.logo,'A')
 context.wearCard(o,0,'opticFinish','acid');assert(o.glass);assert.equal(o.glassBlur,66);assert.equal(o.bubbleDepth,-42)
})
test('Fine20 has a local preview, goes on everything and survives a saved-material round-trip',()=>{
 for(const k of ['noteWire','boxTuck','card90','sheetA4','toteCotton','cup']){
  const o={kind:k,glass:false,color:'#2676b2',logo:'A',layers:{logo:{x:23}}},before=JSON.stringify(o);
  const enabled=!['toteCotton','cup'].includes(k);
  const row=context.finishCards(o,0).find(r=>r.action==='paperFinish:fine20');assert.equal(row.own,enabled);assert.equal(row.image,'paper.fine20');
  assert(context.wearCard(o,0,'paperFinish','fine20'));assert(context.finePaperActive(o));assert.equal(!!o.anyFinish,!enabled);
  {const look=context.materialSnapshot(o,0);assert.equal(look.id,'fine20');const copy=JSON.parse(before);assert(context.applyMaterialSnapshot(copy,0,look));assert.deepEqual(copy,o);context.resetShellFinish(o)}
  assert.equal(JSON.stringify(o),before);
 }
})
