const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm')
const c=vm.createContext({products:{can:{material:'metal'},tote:{material:'fabric'},vial:{material:'glass'},page:{material:'paper'},phone:{device:true}},formats:{page:[1,2],phone:[1,2]},window:{},MOGUP_ANGLE_COAT_V1:true,tr:x=>x,builtInName:x=>x,crypto:require('node:crypto').webcrypto})
for(const f of ['fine-paper.js','cloth-finishes.js','packaging-finishes.js','catalog-finishes.js','material-library.js'])vm.runInContext(fs.readFileSync(f,'utf8'),c)
vm.runInContext("const finishes=[['Matte',6,0],['Satin',42,14],['Gloss',88,0],['Metal',76,96]];const localStorage={v:new Map(),getItem(k){return this.v.get(k)},setItem(k,v){this.v.set(k,v)}}",c)
const object=kind=>({kind,color:'#10cca2',cap:'#191919',ring:'#606060',logo:'art',layers:{logo:{sx:.91,x:415}},glass:false,gloss:45,metal:15,finishMap:'ribs',tangentMap:'user-image',repeatMap:157,x:3,y:12,roll:69,shine:76,wallScale:144,baseScale:113})
const identity=o=>JSON.stringify([o.kind,o.color,o.cap,o.ring,o.logo,o.layers,o.finishMap,o.tangentMap,o.repeatMap,o.x,o.y,o.roll,o.wallScale,o.baseScale])
test('context-aware groups and three cap finishes; no silent lab enablement',()=>{
 const labels=(kind,slot=0)=>Array.from(c.finishCards(object(kind),slot),r=>r.action)
 assert(labels('can').includes('catalogFinish:zinc'));assert(!labels('tote').includes('catalogFinish:zinc'));assert(!labels('tote').includes('finish:3'));assert(!labels('page').includes('finish:3'));assert(!labels('page').includes('glass'));assert(!labels('phone').includes('glass'));assert.deepEqual(labels('can',1),['finish:0','finish:1','finish:2']);assert.equal(labels('can',2).length,0)
 for(const a of ['shellFinish:film.smooth','shellFinish:film.mica','catalogFinish:leaf','catalogFinish:soft'])assert(labels('page').includes(a),a)
 for(const a of ['shellFinish:shell.enamel','catalogFinish:turned','catalogFinish:zinc'])assert(!labels('page').includes(a),a)
 assert(labels('tote').includes('textile:linen'));assert(!labels('tote').includes('textile:felt'));assert(!labels('tote').includes('glass'))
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
 const fabric=object('tote'),untouched=JSON.stringify(fabric);assert.equal(c.applyMaterialSnapshot(fabric,0,p),false);assert.equal(JSON.stringify(fabric),untouched)
 assert(c.saveNamedMaterial('Large zinc',c.materialSnapshot(o,0)));assert.equal(c.saveNamedMaterial('large zinc',p),false);assert.equal(c.ownedMaterials().length,1);assert.equal(c.compatibleMaterial(o,0,{family:'stock',id:'__proto__',values:{}}),false)
})
