const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm')
const c=vm.createContext({products:{can:{material:'metal'},tote:{material:'fabric'},vial:{material:'glass'},page:{material:'paper'},phone:{device:true}},formats:{page:[1,2],phone:[1,2]},window:{},MOGUP_ANGLE_COAT_V1:true,tr:x=>x,builtInName:x=>x,crypto:require('node:crypto').webcrypto})
for(const f of ['src/fine-paper.js','src/cloth-finishes.js','src/packaging-finishes.js','src/any-material.js','src/catalog-finishes.js','src/pilot-scenes.js','src/material-library.js'])vm.runInContext(fs.readFileSync(f,'utf8'),c)
vm.runInContext("const finishes=[['Matte',6,0],['Satin',42,14],['Gloss',88,0],['Metal',76,96]];const localStorage={v:new Map(),getItem(k){return this.v.get(k)},setItem(k,v){this.v.set(k,v)}}",c)
c.setMaterialColor=(o,slot,v)=>{o[slot]=v}
const object=kind=>({kind,color:'#10cca2',cap:'#191919',ring:'#606060',logo:'art',layers:{logo:{sx:.91,x:415}},glass:false,gloss:45,metal:15,finishMap:'ribs',tangentMap:'user-image',repeatMap:157,x:3,y:12,roll:69,shine:76,wallScale:144,baseScale:113})
const identity=o=>JSON.stringify([o.kind,o.color,o.cap,o.ring,o.logo,o.layers,o.finishMap,o.tangentMap,o.repeatMap,o.x,o.y,o.roll,o.wallScale,o.baseScale])
test('every material on every part but a screen, the own ones first; no silent lab enablement',()=>{
 const labels=(kind,slot=0)=>Array.from(c.finishCards(object(kind),slot),r=>r.action),own=(kind,slot=0)=>Array.from(c.finishCards(object(kind),slot).filter(r=>r.own),r=>r.action)
 assert(labels('can').includes('catalogFinish:zinc'));assert(!own('tote').includes('catalogFinish:zinc'));for(const k of ['tote','page'])assert(labels(k).includes('finish:3'),k);assert(!labels('phone').includes('finish:3'));assert(!own('page').includes('glass'));assert(!labels('phone').includes('glass'));assert.deepEqual(own('can',1),['finish:0','finish:1','finish:2','finish:3']);
 const all=labels('can').toSorted();for(const [k,s] of [['can',1],['tote',0],['page',0],['vial',0],['phone',1]])assert.deepEqual(labels(k,s).toSorted(),all,k+s);assert.equal(labels('can',2).length,0)
 for(const a of ['shellFinish:film.smooth','shellFinish:film.mica','catalogFinish:leaf','catalogFinish:soft'])assert(labels('page').includes(a),a)
 for(const a of ['shellFinish:shell.enamel','catalogFinish:turned','catalogFinish:zinc'])assert(!own('page').includes(a),a)
 assert(labels('tote').includes('textile:linen'));assert(!labels('tote').includes('textile:felt'));assert(!own('tote').includes('glass'))
})
test('all production recipes round-trip settings, artwork/map/brand and component geometry unchanged',()=>{
 for(const [kind,family,keys] of [['can','stock',['soft','steel','turned','leaf','ocean','brushed','zinc','chrome']],['can','shell',['shell.enamel','shell.vinyl','film.smooth','film.mica']],['tote','cloth',['jersey','linen','satin']],['vial','glass',['']],['can','base',['']],['can','cap',['']]]){
 for(const k of keys){
  const source=object(kind),target=object(kind),slot=family==='cap'?1:0
  if(family==='stock'){c.setCatalog(source,k);source.catalogSize=173}
  if(family==='shell'){c.selectShellFinish(source,k);source.finishBasePct=28}
  if(family==='cloth'){c.selectTextile(source,k);source.texScale=143;source.texSheen=82}
  if(family==='glass'){source.glass=true;source.glassBlur=48;source.ior=145}
  const p=c.materialSnapshot(source,slot),prior=identity(target);assert.equal(p.family,family);assert.equal(p.id,k)
  assert(c.applyMaterialSnapshot(target,slot,p));assert.deepEqual(c.materialSnapshot(target,slot),p);assert.equal(identity(target),prior)
  assert(!JSON.stringify(p).includes('user-image'));assert(!Object.hasOwn(p.values,'color'))
 }}
})
test('savable data is isolated; malformed or incompatible recipes do not mutate the target',()=>{
 const o=object('can');c.setCatalog(o,'zinc');const p=c.materialSnapshot(o,0);p.values.color='#fff';p.values.x=-40
 const target=object('can'),before=identity(target);assert(c.applyMaterialSnapshot(target,0,p));assert.equal(identity(target),before)
 const screen=object('phone'),untouched=JSON.stringify(screen);assert.equal(c.applyMaterialSnapshot(screen,0,p),false);assert.equal(JSON.stringify(screen),untouched)
 assert(c.saveNamedMaterial('Large zinc',c.materialSnapshot(o,0)));assert.equal(c.saveNamedMaterial('large zinc',p),false);assert.equal(c.ownedMaterials().length,1);assert.equal(c.compatibleMaterial(o,0,{family:'stock',id:'__proto__',values:{}}),false)
})
test('every card goes on a body and on a cap, keeps colour and artwork, and a saved copy of it matches',()=>{
 for(const [kind,slot] of [['can',0],['can',1],['tote',0],['tote',1],['page',0],['vial',0],['phone',1]])for(const row of c.finishCards(object(kind),slot)){
  const o=object(kind),before=identity(o),body=slot&&JSON.stringify(c.materialSnapshot(o,0)),[key,id='']=row.action.split(':'),at=kind+slot+row.action
  assert(c.wearCard(o,slot,key,id),at);assert.equal(identity(/holo/.test(id)?{...o,color:'#10cca2',cap:'#191919'}:o),before,at)
  assert.equal(c.finishCards(o,slot).find(r=>r.action===row.action).active,true,at)
  if(slot)assert.equal(JSON.stringify(c.materialSnapshot(o,0)),body,at)
  const look=c.materialSnapshot(o,slot),other=object('can');assert(c.applyMaterialSnapshot(other,slot,look),at);assert.deepEqual(c.materialSnapshot(other,slot),look,at)
  c.wearCard(o,slot,'finish','0');assert(!o.capLook,at);assert.equal(c.finishCards(o,slot).find(r=>r.action==='finish:0').active,true,at)
 }
})
test('an old project keeps its look: a material that never showed does not wake up',()=>{
 const o={...object('page'),textileId:'linen',polymerId:'polymer.scatter',catalogFinishId:'zinc',surfaceFinishId:'shell.enamel'}
 const at=n=>vm.runInContext(n,c)(o);assert.equal(at('clothOn'),null);assert(!at('activePolymer'));assert.equal(at('borrowed'),'');assert(!at('capWears'))
})
