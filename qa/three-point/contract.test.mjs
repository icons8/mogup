import {strict as assert} from 'node:assert'
import test from 'node:test'
import vm from 'node:vm'
import {readFileSync as read} from 'node:fs'
const source=f=>read(new URL('../../'+f,import.meta.url),'utf8')
const script=source('src/renderer.js').split('let render\n')[0]
const ctx=vm.createContext({formats:{bottle:[null,1,3]},rad:Math.PI/180,objectWidth:o=>o.scale*1.6})
vm.runInContext(script,ctx)
const eval_=s=>vm.runInContext(s,ctx)
const names=['workbench','rakecloth','sculptedge']
const sample={look:'white',cameraRoll:1,px:.1,ground:'#c0c7c5',items:[{kind:'bottle',x:0,z:0,scale:1,height:1},{kind:'bottle',x:1.6,z:.5,scale:1,height:.8}]}
test('a new frame opens with Product studio and no preset source mutates camera/items; returning to white removes the bulb pair',()=>{
 const s=structuredClone(sample),items=JSON.stringify(s.items),old=JSON.stringify(ctx.lightPreset(s))
 assert.equal(eval_('defaultLightPreset'),'atelier');assert.deepEqual([...ctx.threePointRows(s)],[])
 for(const v of names){ctx.applyLightPreset(s,v);assert.equal(ctx.lightPreset(s).map,'roomtone');assert.equal(ctx.threePointRows(s).length,2)}
 ctx.applyLightPreset(s,'white');assert.equal(JSON.stringify(ctx.lightPreset(s)),old);assert.equal(JSON.stringify(s.items),items);assert.equal(s.ground,sample.ground);assert.equal(s.px,.1);assert.equal(s.cameraRoll,1);assert.equal(ctx.threePointRows(s).length,0)
})
test('physical lights have distinct axes, follow camera yaw, scale with subject, respect key power and do not depend on photo maps',()=>{
 for(const v of names){
  const s=structuredClone(sample);ctx.applyLightPreset(s,v)
  const a=ctx.threePointRows(s),axis=ctx.lightDirection(s);assert.notDeepEqual([...a[0].position],[...a[1].position])
  s.angle=60;const b=ctx.threePointRows(s);assert.notDeepEqual([...b[0].position],[...a[0].position]);assert.equal(b[0].position[1],a[0].position[1]);assert.notDeepEqual(ctx.lightDirection(s),axis)
  s.power=50;assert.equal(ctx.threePointRows(s)[1].lumens,b[1].lumens*.5);s.power=0;assert.ok(ctx.threePointRows(s).every(r=>!r.lumens))
  s.items.forEach(o=>{o.scale*=2;o.height*=2;o.x*=2;o.z*=2});s.power=100;const c=ctx.threePointRows(s)
  assert.ok(Math.abs(c[0].lumens/b[0].lumens-4)<1e-6);assert.ok(Math.abs(c[0].radius/b[0].radius-2)<1e-6)
 }
})
test('analytic ambient is isotropic, complete and cached; no third-party HDR image is involved',()=>{
 let h=source('src/hdri.js').split('const mapName')[0];let w=vm.runInNewContext('const studioMaps={};'+h+';studioMaps.roomtone')
 assert.deepEqual([...w.sh],[.5,.5,.5,...Array(24).fill(0)]);const bytes=w.ktx;assert.equal(bytes,w.ktx)
 const u=new Uint32Array(bytes.buffer);let i=16
 for(const n of [128,64,32,16]){assert.equal(u[i++],4*n*n);const face=u.slice(i,i+6*n*n);assert.equal(new Set(face).size,1);assert.equal(face[0]&2047,896);i+=6*n*n}assert.equal(i,u.length)
})
