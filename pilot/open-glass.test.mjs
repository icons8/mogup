import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import {readFileSync} from 'node:fs'
const root=new URL('../',import.meta.url), source=f=>readFileSync(new URL(f,root),'utf8')
const c=vm.createContext({})
vm.runInContext(source('assets/products.js')+'\nglobalThis.products=products',c)
const code=source('src/renderer.js'), rule=code.match(/const turned=.*/)[0]
const wide=source('src/liquid.js').match(/const wideJar = .*\nconst openGlass = .*/)[0]
const shape=(spec,tone='PBR_NEUTRAL')=>vm.runInNewContext(`${wide}\n${rule};({turned:!!turned,open:!!open})`,{item:{},spec,sceneTone:()=>tone,f:{}}), shell=kind=>shape(c.products[kind])

test('every round glass vessel is drawn as a hollow wall, not as a flat sheet',()=>{
  const round=Object.values(c.products).filter(p=>p.material==='glass' && p.profile && p.wall)
  assert.ok(round.some(p=>p.shape==='cup') && round.some(p=>p.shape==='bottle'))
  for(const p of round) assert.equal(shell(p.id).turned,true,p.id)
  for(const kind of ['glassCase','glassPanel']) assert.equal(shell(kind).turned,false,kind)
})
test('only a vessel without a lid has an open mouth',()=>{
  for(const kind of ['cupGlass','mugGlass']) assert.equal(shell(kind).open,true,kind)
  for(const kind of ['ampoule','bordeaux','dropperRound','dropperHeavy','officina','steinie','cupLatte']) assert.equal(shell(kind).open,false,kind)
})
test('a jar with a wide neck is an open glass under its lid, a bottle is not',()=>{
  const jar={shape:'bottle',cap:'metal',wall:2.6,base:5,profile:[[42.8,0],[42.8,54.9],[38.8,68],[38.8,74]]}
  assert.equal(shape(jar).open,true)
  assert.equal(shape({...jar,strainer:{}}).open,false)
  assert.equal(shape({...jar,profile:[[42.8,0],[42.8,54.9],[30,74]]}).open,false)
  const mouth=source('src/renderer.js').match(/setFloatParameter\('mouth', (.*)\)\n/)[1]
  const value=(kind,tone)=>vm.runInNewContext(`${wide}\n${rule};${mouth}`,{item:{},spec:c.products[kind] ?? jar,sceneTone:()=>tone,f:{}})
  assert.deepEqual(['cupGlass','jar','ampoule','flaskStrainer','dropperRound'].map(k=>value(k,'PBR_NEUTRAL')),[1,2,0,-1,-2])
  // An older project keeps its picture.
  assert.equal(shape(jar,'ACES').open,false)
  assert.deepEqual(['cupGlass','jar','ampoule','flaskStrainer','dropperRound'].map(k=>value(k,'ACES')),[1,0,0,0,0])
})
test('an empty shoulder is a thin shell, not a solid lens',()=>{
  const shellSource=source('assets/shell.glsl')
  assert.match(shellSource,/bool shoulder = local<radius-wall\*\.6 \|\| dot\(normal,axis\)>\.03;/)
  assert.match(shellSource,/if\(!filled && abs\(materialParams\.mouth\)>1\.5 && \(shoulder/)
})
test('an open mouth adds no dark lid and a thick base stays clear',()=>{
  const glass=source('assets/glass.mat')
  assert.match(source('assets/shell.glsl'),/lid=materialParams\.mouth>0\. \? 0\. : 1\./)
  assert.match(glass,/underLid=materialParams\.mouth>0\. \? 0\. :/)
  assert.match(glass,/if\(materialParams\.mouth>0\.\) \{\s*base=min\(base,materialParams\.section\.x\*2\.7\)/)
  // The solid base is clear, and only an open glass gets the calm lip and base.
  assert.match(glass,/lip=0\.,slab=0\.,farGlint=1\.;/)
  assert.match(glass,/if\(materialParams\.mouth>0\.\) \{\s*float flank=[^}]*,slab\);[^}]*,lip\);\s*\}/)
})
