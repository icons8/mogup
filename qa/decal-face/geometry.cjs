const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict')
const ctx=vm.createContext({assert,AbortController,TextEncoder,Float32Array,Uint8Array})
for(const f of ['assets/geometry.js','assets/garments.js','assets/products.js','src/products.js','src/surface-decals.js','src/stickers.js'])
  vm.runInContext(fs.readFileSync(path.join(__dirname,'../..',f),'utf8'),ctx)
const count=vm.runInContext(`
const tr=key=>key,models=[],isDevice=()=>false,printWindow=()=>({top:0,height:1152}),printScale=()=>2.7,rad=Math.PI/180,flexibleSheet=()=>false,formats={}
const dimensions=()=>[190,70],change=fn=>fn()
let checks=0
for(const kind of ['boxTuck','cardUS','card90','ampoule']){
  const m=buildProduct(products[kind]),o={kind,logo:'x',layers:{logo:{x:35,y:600,sx:.6,sy:.8,angle:30}}}
  m.item=o;models.splice(0,models.length,m);m.updateMatrixWorld()
  const t=o.layers.logo,primary=selectedDecalFace(o,'logo')
  if(kind==='ampoule'){assert.ok(primary.why);continue}
  assert.ok(primary.w>0 && primary.h>0)
  const ch=m.children[0]
  for(let j=0;j<6;j++){
    const patch=decalFlatPatch(ch,j);assert.ok(patch)
    const P=patch.pts.map(v=>v.p.clone().applyMatrix4(ch.matrix)),C=P[0].clone().lerp(P[3],.5)
    const x=P[1].clone().sub(P[0]).normalize(),y=P[2].clone().sub(P[0]).normalize(),n=patch.normal.clone().applyQuaternion(ch.quaternion)
    const z=.41,r=x.clone().multiplyScalar(Math.cos(z)).addScaledVector(y,Math.sin(z)),d=r.clone().cross(n)
    t.anchor={child:0,origin:C.toArray(),normal:n.toArray(),right:r.toArray(),down:d.toArray(),unit:.003}
    const f=selectedDecalFace(o,'logo');assert.ok(!f.why && Math.abs(Math.abs(f.angle)-z/rad)<1e-6)
    const saved=JSON.stringify(t.anchor),centre=[t.x,t.y],sizes=[t.sx,t.sy]
    applyDecalFace(o,'logo','align');assert.deepEqual([t.x,t.y],centre);assert.deepEqual([t.sx,t.sy],sizes)
    applyDecalFace(o,'logo','fit');assert.ok(Math.abs(t.angle-f.angle)<1e-8);assert.ok(Math.abs(t.sx/t.sy-.75)<1e-6)
    assert.equal(JSON.stringify(t.anchor),saved);checks++
  }
  t.anchor.wrap={v:1,axis:'y'};assert.ok(selectedDecalFace(o,'logo').why)
  delete t.anchor;o.bendX=15;assert.ok(selectedDecalFace(o,'logo').why)
}
checks`,ctx)
console.log(count+' verified face frames; shape guards, wrap preservation, independent angle / fit')
