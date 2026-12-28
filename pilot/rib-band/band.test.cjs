const {test}=require('node:test'), assert=require('node:assert/strict'), fs=require('node:fs'),vm=require('node:vm'),path=require('node:path')
const src=fs.readFileSync(path.join(__dirname,'../../src/studio-finish.js'),'utf8')
const ctx=vm.createContext({Uint8Array,Math,Number,Array,uploads:new Map(),print:()=>({canvas:{}}),tau:Math.PI*2,
 surface:(w,h)=>({drawImage(){},getImageData(){const a=new Uint8Array(w*h*4);for(let i=3;i<a.length;i+=4)a[i]=(i*19)%256;return{data:a}}}),
 randomSequence:seed=>()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296)})
vm.runInContext(src,ctx)
const base={finishMap:'ribs',bump:14,normalMap:17,repeatMap:75}, weights=(o)=>Array.from({length:512},(_,y)=>ctx.ribBandWeight(ctx.ribBand(o),(y+.5)/512))
test('old band is byte-identical for every row and every normal/height/ink byte',()=>{
 const actual=ctx.finishAtlas(base), explicit=ctx.finishAtlas({...base,ribOffset:0,ribHeight:45.8,ribFull:false})
 assert.deepEqual(actual.data,explicit.data)
 const {w,h,data}=actual, ramp=x=>Math.max(0,Math.min(1,x)),freq=Math.round(92*.75)
 const expected=new Uint8Array(w*h*4)
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
   const i=(y*w+x)*4,wave=Math.PI*2*((x+.5)/w)*freq,v=(y+.5)/h
   const zone=ramp((v-.5)*36)*ramp((.958-v)*50), alpha=(i+3)*19%256
   expected.set([Math.round(127.5+zone*Math.sin(wave)*83),128,Math.round(128+99*alpha/255+28*zone*Math.cos(wave)),alpha],i)
 }
 assert.deepEqual(data,expected)
})
test('band only changes placement, also at extremes or for malformed imported values',()=>{
 for(const height of [-400,5,45.8,95,900,undefined,NaN])for(const offset of [-200,-100,-83,0,52,100,400,NaN]){
   const b=ctx.ribBand({ribHeight:height,ribOffset:offset}),a=weights({ribHeight:height,ribOffset:offset})
   assert.ok(b.start>=0&&b.end<=1&&b.end>b.start);assert.ok(a.every(x=>x>=0&&x<=1));assert.ok(a.some(x=>x>.4))
 }
 assert.ok(ctx.ribBand({ribOffset:100}).end<.5)
 assert.ok(ctx.ribBand({ribOffset:-100}).start>.5)
 assert.ok(weights({ribFull:true,ribHeight:5,ribOffset:-100}).every(x=>x===1))
})
test('full body covers both ends; paper texture, alpha and print do not move',()=>{
 const orig=ctx.finishAtlas(base).data,full=ctx.finishAtlas({...base,ribFull:true}).data
 for(let i=0;i<orig.length;i+=4)if(orig[i+3]!==full[i+3]||orig[i+1]!==full[i+1])assert.fail('ink or unrelated channel changed')
 const paper={...base,finishMap:'paper'};assert.deepEqual(ctx.finishAtlas(paper).data,ctx.finishAtlas({...paper,ribOffset:82,ribFull:true,ribHeight:87}).data)
})

test('rib width is one reciprocal view of legacy frequency, not a second shader parameter',()=>{
 const ui=fs.readFileSync(path.join(__dirname,'../../src/app.js'),'utf8'), sandbox=vm.createContext({})
 vm.runInContext(ui.slice(ui.indexOf('function ribScaleForUI('),ui.indexOf('function amount(')),sandbox)
 const {ribScaleForUI:show,ribDensityFromUI:store}=sandbox
 assert.equal(show(undefined),100);assert.equal(store(100),100);assert.equal(show(75),133)
 assert.equal(store(50),200);assert.equal(store(333),30)
 let prev=Infinity
 for(let x=50;x<=333;x++){
   const d=store(x)
   assert.ok(d<prev&&d>=30&&d<=200);assert.equal(show(d),x);prev=d
 }
})
