import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import {readFileSync} from 'node:fs'
const root=new URL('../',import.meta.url), source=f=>readFileSync(new URL(f,root),'utf8')
const code=source('src/renderer.js'), c=vm.createContext({products:{}})
vm.runInContext(code.slice(code.indexOf('const renderColorContract='),code.indexOf('let render\n')),c)
const green=[.0545,.0823,.0194], amber=[.2542,.0704,.0060], pale=[.6172,.8632,.9560], white=[1,1,1], wall=.06
const plain=(v)=>JSON.parse(JSON.stringify(v)), stain=(o,rgb,w=wall)=>plain(c.glassStain(o,rgb,w))
// Light left by each channel after two walls.
const left=(o,rgb)=>stain(o,rgb).stain.slice(0,3).map(v=>Math.exp(-v*2*wall*2.1))

test('zero is clear glass for any color',()=>{
  for(const rgb of [green,amber,pale,white]) for(const w of [wall,0]) {
    const s=stain({glassTint:0},rgb,w)
    for(const v of [...s.stain.slice(0,3),...s.film,...s.volume]) assert.ok(Math.abs(v)<1e-12)
  }
})
test('an old project without the value opens with the default',()=>{
  for(const rgb of [green,amber,pale]) {
    assert.deepEqual(stain({},rgb),stain({glassTint:20},rgb))
    assert.deepEqual(stain({glassTint:null},rgb),stain({glassTint:20},rgb))
  }
  assert.equal(vm.runInContext('glassTintDefault',c),20)
})
test('the default is light and the top is vivid but still lets light through',()=>{
  for(const rgb of [green,amber]) {
    const strongest=rgb.indexOf(Math.max(...rgb)), weakest=rgb.indexOf(Math.min(...rgb))
    const light=left({},rgb), vivid=left({glassTint:100},rgb)
    assert.ok(light[weakest]>.2,'light tint')
    assert.ok(vivid[weakest]<light[weakest]/3,'vivid color')
    assert.ok(vivid[strongest]>.6,'not black')
    let last=[1,1,1]
    for(let t=0;t<=100;t+=5) {
      const now=left({glassTint:t},rgb)
      assert.ok(now.every((v,i)=>v<=last[i]+1e-9),'grows with the slider')
      last=now
    }
  }
})
test('white glass never takes a tint',()=>{
  for(const t of [0,20,60,100]) for(const v of left({glassTint:t},white)) assert.equal(v,1)
})
test('pale glass keeps its former look by default, in the editor and in Final',()=>{
  const s=stain({},pale)
  pale.forEach((v,i)=>{
    assert.ok(Math.abs(s.stain[i]+Math.log(v))<1e-9)
    assert.ok(Math.abs(s.film[i]+Math.log(v))<1e-9)
    assert.ok(Math.abs(s.volume[i]-1.45*(1-v))<1e-9)
  })
  assert.equal(s.stain[3],0)
})
// 1.5 was measured: the same bottle in the same scene shows the same tint in both.
test('Final follows the tint of the editor',()=>{
  for(const t of [20,60,100]) {
    const s=stain({glassTint:t},amber)
    s.volume.forEach((v,i)=>assert.ok(Math.abs(v-1.5*s.stain[i])<1e-9))
  }
  for(const t of [20,60,100]) for(const sheet of [.1,.28]) {
    const s=plain(c.glassStain({glassTint:t},amber,0,sheet))
    s.volume.forEach((v,i)=>assert.ok(Math.abs(v*sheet-.24*s.film[i])<1e-9,'flat glass'))
  }
  assert.match(source('src/final.js'),/\{volume,stain,film\}=glassStain\(o,g\.glassColor,wall,sheet\)/)
  assert.match(source('pilot/cycles.py'),/absorb=m\['absorb'\]/)
})
test('a preset with low absorption still reaches the vivid end',()=>{
  assert.ok(left({density:36,glassTint:100},amber)[2]<.1)
})
test('a light blue neck is measured like the body, the palest glass is left alone',()=>{
  assert.equal(stain({},[.552,.716,.823]).stain[3],1)
  assert.equal(stain({},pale).stain[3],0)
  assert.equal(stain({glassTint:60},pale).stain[3],1)
})
