import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import {readFileSync} from 'node:fs'
const root=new URL('../',import.meta.url), source=f=>readFileSync(new URL(f,root),'utf8')

// wallPath is scalar GLSL, so the same text runs here as JavaScript.
const body=source('assets/shell.glsl').match(/float wallPath\([^)]*\) \{([\s\S]*?)\n\}/)[1]
const wallPath=vm.runInNewContext(`(r,miss,slant,wall)=>{const {max,sqrt}=Math;${body.replace(/highp float/g,'let')}}`)
const c=vm.createContext({})
vm.runInContext(source('assets/products.js')+'\nglobalThis.products=products',c)

test('deep glass takes the wall path in the neck and pale glass keeps its own',()=>{
  const [,wide,path]=source('assets/shell.glsl').match(/highp float wide = (.*);\n\s*path = (.*);/)
  const at=(deep,local)=>vm.runInNewContext(`const mix=(a,b,t)=>a+(b-a)*t,
    smoothstep=(a,b,x)=>{const t=Math.min(1,Math.max(0,(x-a)/(b-a)));return t*t*(3-2*t)}
    const wide=${wide};${path}`,{deep,local,radius:38,wall:2,walls:4,path:30})
  assert.equal(at(1,14),4)
  assert.equal(at(.5,14),4)
  assert.equal(at(0,14),30)
  assert.equal(at(0,38),30)
  // The neck under a lid asks for .05: the wall path there, the body almost as before.
  assert.equal(at(.05,14),4)
  assert.ok(at(.05,38)>28)
})
test('a bottle neck is as thin as its body, not solid glass',()=>{
  for(const kind of ['bordeaux','steinie','officina']) {
    const {profile,wall}=c.products[kind]
    const widest=Math.max(...profile.map(p=>p[0]))
    const neck=Math.min(...profile.filter(p=>p[1]>profile.at(-1)[1]*.6).map(p=>p[0]))
    assert.ok(neck<widest-wall,kind+' has a neck')
    for(const r of [neck,widest]) {
      assert.ok(Math.abs(wallPath(r,0,1,wall)-2*wall)<1e-9,kind+' crosses two walls')
      // Refraction keeps a ray within r/ior of the axis.
      assert.ok(wallPath(r,r/1.51,1,wall)<2*wall*2.2,kind+' stays light near its edge')
    }
  }
})
test('the wall path stays finite on the foot, at the axis and along the bottle',()=>{
  for(const args of [[0,0,1,2],[1,0,1,2],[20,20,1,2],[20,0,0,2]]) {
    const path=wallPath(...args)
    assert.ok(Number.isFinite(path) && path>=4,args.join())
  }
})
