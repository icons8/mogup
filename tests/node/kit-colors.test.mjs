import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

const source=readFileSync(new URL('../../src/kit-colors.js',import.meta.url),'utf8')
const {oklch,kitRoles,kitRhythm,kitGoodsColor,kitGroundColor,lightnessOf}=new Function('products','surface','uploads',
  source+';return {oklch,kitRoles,kitRhythm,kitGoodsColor,kitGroundColor,lightnessOf}')({card90:{shape:'card'}},null,new Map())
const kits={
  'one color':['#115cb7'],'black and white':['#000000','#ffffff'],
  'eight bright':['#ff3b30','#ff9500','#ffcc00','#34c759','#00c7be','#007aff','#5856d6','#ff2d55'],
  'very pale':['#f6e9ee','#eef3f8'],'very dark':['#0b1020','#141a12'],'only white':['#ffffff'],three:['#68e6ba','#f7c578','#9fd0ff'],
}
for(const [name,colors] of Object.entries(kits)) test('a case in the colors of a kit: '+name,()=>{
  const roles=kitRoles(colors), main=oklch.read(roles.main)
  const frames=kitRhythm.map((_,i)=>{
    const goods=[0,1].map(place=>kitGoodsColor({kind:'can'},roles,i,place))
    return {goods,ground:kitGroundColor(goods.slice(0,1),roles,i)}
  })
  for(const {goods,ground} of frames) {
    assert.ok(Math.abs(lightnessOf(goods[0])-lightnessOf(ground))>=.1,goods[0]+' on '+ground)
    const g=oklch.read(ground)
    // Every background keeps the hue of the main color, and a grey kit stays grey.
    if(main.c<.01) assert.ok(g.c<.01,ground)
    else if(g.c>.02) assert.ok(Math.abs(Math.atan2(Math.sin(g.h-main.h),Math.cos(g.h-main.h)))<.3,ground)
  }
  const shown=new Set(frames.map(f=>f.goods[0]))
  assert.ok(shown.size<=4)
  assert.ok([...shown].every(c=>[roles.main,roles.light,roles.dark,roles.accent].includes(c)))
  assert.ok(roles.accent===roles.main || frames.filter(f=>f.goods.includes(roles.accent)).length<=1)
  assert.equal(kitGoodsColor({kind:'card90'},roles,0,0),'#ffffff')
})
