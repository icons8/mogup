const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const ctx=vm.createContext({assert,TextEncoder,AbortController,Float32Array,Uint8Array,console})
for(const f of ['assets/geometry.js','assets/garments.js','assets/products.js','src/products.js','src/surface-decals.js'])vm.runInContext(fs.readFileSync(path.join(__dirname,'../..',f),'utf8'),ctx)
vm.runInContext(`
const printWindow=()=>({top:0,height:1152}),printScale=()=>2,isDevice=()=>false,rad=Math.PI/180,obj=0,dimensions=()=>[120,40]
for(const kind of ['boxTuck','card90','cardUS']){
 const m=buildProduct(products[kind]);m.updateMatrixWorld();m.gpu={};
 const o={kind,logo:'owner text',layers:{logo:{angle:27,sx:.4,sy:.4}}},t=o.layers.logo
 const faces=dragPrintFaces(m,0),front=faces.find(f=>f.n.z>.99),side=faces.find(f=>f.n.x>.99)
 const f=front,edge=front.C.clone();edge.x=side.C.x;const h=printHinge(f,side);assert.ok(h,kind+' real hinge')
 const map=dragPrintMapping(o,f),size=Math.min(side.w*.2,front.w*.1)
 Object.assign(t,map.uv(edge.clone().addScaledVector(side.n,-size)),{sx:size/120/map.u.length(),sy:size/50/map.v.length()})
 const hit=(f,P)=>{const strip=f.pieces?.reduce((a,b)=>Math.abs(a.C.z-P.z)<Math.abs(b.C.z-P.z)?a:b)||f
 const mat=m.children[strip.child].material;return {index:0,child:strip.child,slot:(Array.isArray(mat)?mat[strip.group.materialIndex]:mat).slot,faceId:strip.group.start/3,localPoint:P.toArray()}}
 const centre=map.point(t.x,t.y),d=beginPrintDrag(m,o,'logo',hit(f,centre));assert.ok(d)
 const exact=side.P[0].clone();exact.y=side.C.y
 for (const fraction of [-.01,0,.01,.9]){
   const target=exact.clone().addScaledVector(side.ex,size*fraction);
   // The bevel leaves a tiny unprintable strip: 50% at the edge of the *flat patch*.
   const q=printCoverage(side,target,d.ax.clone().applyQuaternion(h.q),d.ay.clone().applyQuaternion(h.q))
   if(fraction===0)assert.ok(Math.abs(q-.5)<1e-8)
   movePrintDrag(d,hit(side,target))
   if(fraction<=0)assert.equal(t.anchor,undefined)
   else{assert.deepEqual(t.anchor.normal,[1,0,0]);break}
 }
 const center=anchorPoint(t.anchor,t.x,t.y),dims=dimensions(o,'logo')
 assert.ok(Math.abs(d.ax.length()*2-t.sx*t.anchor.unit*dims[0])<1e-8)
 assert.ok(Math.abs(d.ay.length()*2-t.sy*t.anchor.unit*dims[1])<1e-8)
 assert.equal(t.angle,27);assert.ok(new T.Vector3(...t.anchor.right).multiplyScalar(Math.cos(t.angle*rad)).addScaledVector(new T.Vector3(...t.anchor.down),Math.sin(t.angle*rad)).distanceTo(d.ax.clone().normalize())<1e-9)
 if(kind==='card90'){
   const patch=stackPrintGeometry(m,t.anchor);assert.equal(patch.indices.length,products.card90.count*6)
   assert.equal(patch.geo.attributes.position.count,products.card90.count*4)
 }
 const before=JSON.stringify(t);movePrintDrag(d,{index:2,child:0});assert.equal(JSON.stringify(t),before)
 const back=faces.find(f=>f.n.z<-.99);assert.equal(printHinge(front,back),undefined)
 o.bendX=30;assert.equal(beginPrintDrag(m,o,'logo',hit(side,center)),undefined)
 console.log('PASS '+kind+' 49/50/51%, physical scale and angle, different object, opposite face, bent guard')
}
`,ctx)
