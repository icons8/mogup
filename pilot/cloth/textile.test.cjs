const {test}=require('node:test'),A=require('node:assert/strict'),crypto=require('node:crypto'),fs=require('node:fs')
const {clothArgs,clothTile,selectTextile,clearTextile,textilePresets}=require('../../src/cloth-finishes.js')
function item(id){const o={color:'#567890',kind:'toteCotton'};selectTextile(o,id);return o}
const hash=t=>crypto.createHash('sha256').update(t.data).digest('hex')
test('five drafts produce distinct mip-ready tiles without albedo or illumination baked in',()=>{
 const vals=['jersey','linen','satin','velour','felt'].map(id=>clothTile(item(id),128));A.equal(new Set(vals.map(hash)).size,5)
 for(const t of vals){A.equal(t.mm,8);A.equal(t.data.length,128*128*4);
 let avg=[0,0,0,0];for(let i=0;i<t.data.length;i++)avg[i%4]+=t.data[i]/(128*128)
 A.ok(Math.abs(avg[0]-127.5)<4&&Math.abs(avg[1]-127.5)<4);if(t.key.startsWith("velour/"))A.ok(avg[3]>0&&avg[3]<255,"A stores variable nap height");else A.ok(avg[3]>112&&avg[3]<145,avg)}
})
test('dimension, tint, orbit and UV rotation reuse the tile, no object-size bake',()=>{
 const o=item('velour');const t=clothTile(o,128);Object.assign(o,{color:'#000000',scale:3,height:1.2,texAngle:80,texScale:153,texBump:13,texSheen:64})
 A.equal(t,clothTile(o,128));A.equal(clothArgs(o).scale,1.53)
})
test('persistent independent control of pile density,length,width,bend,tone and seed',()=>{
 const o=item('felt'),base=hash(clothTile(o,128));for(const [k,v] of Object.entries({texWidth:81,texDensity:15,texBend:5,texPile:28,texJitter:3,texSeed:7})){
 const tuned=structuredClone(o);tuned[k]=v;A.notEqual(hash(clothTile(tuned,128)),base,k)}
 A.equal(hash(clothTile(JSON.parse(JSON.stringify(o)),128)),base)
})
test('opt-in accepts finite authoring ranges; clearing cannot mutate labels or base colour',()=>{
 const o=item('jersey');Object.assign(o,{texScale:-1,texAngle:1e6,texPile:NaN,logo:'A'});const a=clothArgs(o);A.equal(a.scale,.35);A.equal(a.direction,2*Math.PI)
 clearTextile(o);A.equal(clothArgs(o),null);A.equal(o.logo,'A');A.equal(o.color,'#567890');A.equal(clothArgs({textileId:'constructor'}),null)
})
test('calibrated textile charts cover actual print and non-print groups on both real tote meshes and the clothes, independent of paper',()=>{
 const vm=require('node:vm'),ctx=vm.createContext({console,atob,AbortController,structuredClone})
 for(const f of ['assets/geometry.js','assets/garments.js','assets/products.js','src/products.js'])vm.runInContext(fs.readFileSync(f,'utf8'),ctx)
 for(const id of ['toteCotton','toteCanvas','teeClassic','polo','sweatshirt','hoodie']){
 const res=JSON.parse(vm.runInContext("JSON.stringify((()=>{const spec=products['"+id+"'],g=buildProduct(spec),q=g.children[0].geometry,uv=q.userData.clothMM,u=q.attributes.uv.array;return {s:spec.opening,dx:Math.max(...uv.filter((q,i)=>i%2===0))-Math.min(...uv.filter((q,i)=>i%2===0)),dy:Math.max(...uv.filter((q,i)=>i%2===1))-Math.min(...uv.filter((q,i)=>i%2===1)),sizes:g.children.map(c=>c.geometry.userData.clothMM?.length===2*c.geometry.attributes.position.count),inkUV:Math.max(...u)-Math.min(...u)}})())",ctx))
 A.ok(res.sizes.every(Boolean));for(const [value,mm] of [[res.dx,res.s[0]],[res.dy,res.s[1]],[res.inkUV,1]])A.ok(Math.abs(value-mm)<=mm*1e-3,id+' '+value)
 }
})

test('strict pigment contract: yarn and nap cannot recolour the base or print',()=>{
 const s=fs.readFileSync('assets/textile.mat','utf8')
 A.deepEqual(s.match(/m\.baseColor[^;]*;/g),['m.baseColor=vec4(bg,1.);'])
 A.ok(s.includes('vec3 bg=mix(materialParams.tint,texture(materialParams_mark,uv).rgb,materialParams.cloth.w);'))
})

test('public textiles are exactly the qualified recipes; legacy felt remains opt-in',()=>{
 const {textileAvailable,activeTextileId,textileReadyIds}=require('../../src/cloth-finishes.js')
 const ids=()=>Object.keys(textilePresets).filter(textileAvailable).sort()
 A.deepEqual(ids(),['jersey','linen','satin','knit','pique','sportMesh','velour','wool','plush','stretch','microMesh','twill'].sort())
 A.deepEqual([...textileReadyIds].sort(),ids());const o=item('felt');A.equal(activeTextileId(o),null);A.equal(o.textileId,'felt')
 try{globalThis.MOGUP_TEXTILE_PILE_LAB=true;A.equal(activeTextileId(o),'felt');A.equal(ids().length,13)}finally{delete globalThis.MOGUP_TEXTILE_PILE_LAB}
 A.equal(activeTextileId(o),null)
})
