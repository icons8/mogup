import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
const source = ['src/packaging-finishes.js','src/any-material.js'].map(f => fs.readFileSync(new URL('../../'+f, import.meta.url), 'utf8')).join('\n')
function execute(body) { return vm.runInNewContext(source+';'+body, {products:{}, MOGUP_ANGLE_COAT_V1:true}) }
test('two physical finishes and two optical families use opt-in, clamped recipes',()=>{
  const result=execute(`(()=>{const o={kind:'can',color:'#354057'};selectShellFinish(o,'film.smooth');const d=liveFilm(o);o.finishEffectPct=1000;const max=liveFilm(o);o.finishEffectPct=0;const zero=liveFilm(o);selectShellFinish(o,'shell.enamel');return JSON.stringify([d,max,zero,liveFilm(o),o.color,Object.hasOwn(o,'finishEffectPct')])})()`)
  assert.deepEqual(JSON.parse(result),[[.65,420,0,1],[1,420,0,1],[0,420,0,1],null,'#354057',false])
})
test('no angle family implicitly applies to glass or unselected solids',()=>{
  assert.equal(execute("JSON.stringify([liveFilm({kind:'can'}),liveFilm({kind:'can',glass:true,surfaceFinishId:'film.mica'}),liveFilm({kind:'box'}),liveFilm({kind:'box',glass:true,surfaceFinishId:'film.mica'})])"),'[null,null,null,null]')
})
test('paper takes pearl and mica, never resin, enamel or vinyl; stock and color stay',()=>{
 const got=execute(`(()=>{const o={kind:'box',color:'#354057',paperFinishId:'satin'};const r=[selectShellFinish(o,'film.smooth'),!!liveFilm(o),o.color,Object.hasOwn(o,'paperFinishId')];for(const id of ['shell.resin','shell.enamel','shell.vinyl'])r.push(selectShellFinish(o,id));r.push(o.surfaceFinishId,selectedShellFinish({kind:'box',surfaceFinishId:'shell.enamel'}));return JSON.stringify(r)})()`)
 assert.deepEqual(JSON.parse(got),[true,true,'#354057',false,false,false,false,'film.smooth',false])
})
test('Cycles traces pearl and mica itself: no simplified-material notice, source values stay',()=>{
 const checks=execute(`(()=>{const o={kind:'can',color:'#12345f'},s={items:[o]},got=[];for(const id of ['film.smooth','film.mica']){selectShellFinish(o,id);const before=JSON.stringify(s);got.push(!!liveFilm(o),cyclesMaterialFallbacks([s]).length,before===JSON.stringify(s))}return JSON.stringify(got)})()`)
 assert.deepEqual(JSON.parse(checks),[true,0,true,true,0,true])
})
