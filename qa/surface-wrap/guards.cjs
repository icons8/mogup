const fs=require('fs'),path=require('path'),vm=require('vm'),assert=require('assert/strict');
const root=path.resolve(__dirname,'../..'),v=vm.createContext({console,tr:require('../english.cjs').tr,Float32Array,Uint8Array,AbortController,TextEncoder});
for(const f of ['assets/geometry.js','assets/garments.js','assets/products.js','src/products.js','src/surface-wrap.js'])vm.runInContext(fs.readFileSync(path.join(root,f),'utf8'),v);
const out=vm.runInContext(`(()=>{const out={};function wall(loop,closed=true){
 const p=[];for(let i=0;i<loop.length-(closed?0:1);i++){const [x,z]=loop[i],[u,w]=loop[(i+1)%loop.length];p.push(x,-1,z,u,-1,w,x,1,z,x,1,z,u,-1,w,u,1,w)}
 return p}function check(p){const g={attributes:{position:{count:p.length/3,getX:i=>p[3*i],getY:i=>p[3*i+1],getZ:i=>p[3*i+2]}}};return !!wrapSection(g,'y',[0,0,1])}
 const square=[[1,1],[1,-1],[-1,-1],[-1,1]],concave=[[1,1],[1,-1],[0,-1],[0,0],[-1,0],[-1,1]];
 out.convex=check(wall(square));out.open=check(wall(square,false));out.concave=check(wall(concave));out.separate=check([...wall(square),...wall(square.map(([x,z])=>[x+4,z]))]);
 return out})()`,v);assert.deepEqual({...out},{convex:true,open:false,concave:false,separate:false});console.log('Closed convex accepted; open, concave and disjoint sections rejected.');
vm.runInContext("const layerKeys=o=>Object.keys(o.layers||{}).filter(k=>o[k])",v);
const state=vm.runInContext(`(()=>{const o={kind:'cardUS',layers:{logo:{}},logo:'source'};const s={items:[o]};requireWrapExport(s,[]);o.layers.logo.anchor={normal:[0,0,1]};requireWrapExport(s,[]);const ordinary=true;o.layers.logo.anchor.wrap={v:1,axis:'y'};let missing,bent;
 try{requireWrapExport(s,[])}catch(e){missing=e.message}
 const m={item:o,gpu:{decals:new Map([['logo',{chart:{},canvas:{}}]])}};requireWrapExport(s,[m]);o.bendX=10;try{requireWrapExport(s,[m])}catch(e){bent=e.message}
 o.hidden=true;requireWrapExport(s,[]);return {ordinary,missing,bent,hidden:true}})()`,v);
assert(state.ordinary&&state.hidden&&state.missing.includes('Export stopped:')&&state.bent.includes('Remove the bend'));console.log('Ordinary face decals and hidden decals pass unchanged. Missing or bent wrap aborts export with recovery message.');

vm.runInContext("let selected;const change=f=>f();const structuredClone=o=>JSON.parse(JSON.stringify(o));const dimensions=(o,k)=>k==='logo'?[420,80]:[450,85];const printInk=()=>'#112233';",v);
const copy=vm.runInContext(`(()=>{const o={logo:'png',layers:{logo:{x:20,y:3,sx:2,sy:2,anchor:{wrap:{},child:2}}}};copyWrapLayer(o,'logo');const a=o.layers.logo,b=o.layers[selected];b.anchor.child=7;return {w:b.sx*450,h:b.sy*85,c:b.color,srcChild:a.anchor.child,duplicateChild:b.anchor.child,id:o[selected],x:b.x}})()`,v);
assert.deepEqual({...copy},{w:840,h:160,c:'#112233',srcChild:2,duplicateChild:7,id:'png',x:36});console.log('Duplication retains physical size across stock-logo vs extra-image dimensions, color and independent editable anchor.');

const press=vm.runInContext(`(()=>{const o={kind:'boxTuck',logo:'ink',layers:{logo:{press:{v:1,depth:.15,fill:0},anchor:{wrap:{}}}}};const snapshot=JSON.stringify(o);
 return [wrapPressConflict(o,'logo'),wrapWarning(o,'logo',{}).includes('Embossing'),snapshot===JSON.stringify(o),wrapPressConflict({layers:{logo:{press:{v:1,depth:0,fill:1}}}},'logo')]})()`,v);
assert.deepEqual([...press],[true,true,true,false]);console.log('Existing blind/ink emboss is preserved and a cross-edge transition is refused, not silently flattened.');
