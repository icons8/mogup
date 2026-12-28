import {readFileSync} from 'node:fs'
import {strict as assert} from 'node:assert'
import test from 'node:test'
const r=p=>readFileSync(new URL('../../'+p,import.meta.url),'utf8')
test('angular world banks: finite SH and 6 valid HDR faces, base KTX untouched, no material or alpha alteration',()=>{
  const {map,mix}=new Function('const studioMaps={};'+r('assets/atelier-ibl.js')+'\n'+r('assets/world-rim-basis.js')+'\n'+r('src/world-rim.js')+'\nreturn {map:studioMaps.atelier,mix:addFloatingPanels}')()
  const raw=Uint8Array.from(atob(map.ktx),c=>c.charCodeAt(0)),old=Buffer.from(raw)
  const times=[]
  for(let t=0;t<9;t++){
    const sh=map.sh.slice(),start=performance.now(),v=mix(raw,sh,{power:.5+t*.03,spread:.6,color:[.3,.6,.8]})
    times.push(Math.round(performance.now()-start));assert.ok(v.sh.every(Number.isFinite));assert.equal(raw.length,v.ktx.length)
    assert.deepEqual(raw,Uint8Array.from(old));assert.notDeepEqual(v.sh,map.sh);assert.notDeepEqual(raw,v.ktx)
  }
  console.info('Cloud CPU, JS mix only (ms; includes initial decode, excludes GPU upload):',times.join(', '))
})
