import {strict as assert} from 'node:assert'
import test from 'node:test'
import vm from 'node:vm'
import {readFileSync as read} from 'node:fs'
const js=name=>read(new URL('../../'+name,import.meta.url),'utf8')
const render=js('src/renderer.js').split('let render\n')[0],studio=js('src/studio.js')
const ctx=vm.createContext({rad:Math.PI/180,formats:{},objectWidth:()=>1})
vm.runInContext(render+'\n'+studio.slice(studio.indexOf('function nearFloorFootprint'),studio.indexOf('function floorBounds')),ctx)
const hex=rgb=>'#'+Array.from(rgb,c=>Math.round(255*(c<=.0031308?12.92*c:1.055*c**(1/2.4)-.055)).toString(16).padStart(2,'0')).join('').toUpperCase()
test('neutral key and exact sRGB emission for each ordered fill/rim pair',()=>{
 for(const [look,pair] of Object.entries({workbench:['#F1F7FF','#EAF4FF'],rakecloth:['#F4F8FF','#E9F4FF'],sculptedge:['#F4FAFF','#EEF6FF']})){
  const s={look,items:[]};assert.equal(hex(ctx.sceneLightColor(s)),'#FFFFFF')
  assert.deepEqual(Array.from(ctx.threePointRows(s),x=>hex(x.color)),pair)
 }
})
const corners=(a,b)=>[{x:-1,y:a,z:-1},{x:1,y:b,z:-1},{x:1,y:b,z:1},{x:-1,y:a,z:1}]
test('tilt does not remove contact at the touching edge or darken the lifted end',()=>{
 for(const edge of [.499,.501,.7,1.0]){
  const s=ctx.nearFloorFootprint(corners(0,edge),0);assert.equal(s.opacity,1);assert.ok(s.points.length>=3);assert.ok([...s.points].every(p=>p.y<=.500001))
 }
 const raised=ctx.nearFloorFootprint(corners(0,1),0);assert.ok(Math.abs(Math.max(...raised.points.map(p=>p.x))+.76)<1e-7)
})
test('fully suspended objects retain cast shadows only; near threshold fades without a one-frame switch',()=>{
 assert.equal(ctx.nearFloorFootprint(corners(.5,.5),0),null)
 assert.ok(ctx.nearFloorFootprint(corners(.499,.499),0).opacity<.00003)
 assert.ok(ctx.nearFloorFootprint(corners(.42,.42),0).opacity>ctx.nearFloorFootprint(corners(.49,.49),0).opacity)
 assert.equal(ctx.nearFloorFootprint([],0),null)
 const feet=corners(-.1,-.1);assert.equal(ctx.nearFloorFootprint(feet,-.1).points,feet)
})

test('known low-memory and device limits cap both shadow tiers, without inflating previous 3×',()=>{
 assert.deepEqual([[false,8192,8],[false,8192,4],[true,8192,4],[true,8192,undefined],[false,512,8]].map(a=>ctx.floorAtlasEdge(...a)),[3072,1536,768,1024,512])
})

test('plain substrate has no high-res allocation; text, print, multipage and stickers keep fine detail',()=>{
 assert.equal(ctx.hasFineArtwork({layers:{logo:{},caption:{},art:{}}}),false)
 for(const o of [{caption:'mark'},{art:true},{logo:'brand'},{pages:['p']},{backLabel:{text:'back'}},{proofInk:true},{layers:{print1:{anchor:{}}},print1:'decal'},{layers:{print9:{sampleText:'A'}}}])assert.equal(ctx.hasFineArtwork(o),true)
})

test('legacy cast radius unchanged, the three new rigs react to height and incidence, and a hard key stays hard',()=>{
 assert.equal(ctx.floorRigSpread({look:'white',softness:60},20),.6)
 assert.equal(ctx.floorRigSpread({look:'rakecloth',softness:0},5),0)
 for(const look of ['workbench','rakecloth','sculptedge']){
  const a=ctx.floorRigSpread({look},1),b=ctx.floorRigSpread({look},2);assert.ok(a>0&&b>a)
  assert.equal(ctx.floorRigSpread({look,keyHeight:1},1e4),2)
 }
})
