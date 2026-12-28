import assert from 'node:assert/strict'
import test from 'node:test'
import vm from 'node:vm'
import {readFile} from 'node:fs/promises'
const read=f=>readFile(new URL('../'+f,import.meta.url),'utf8')
const [settings,final]=await Promise.all([read('src/settings.js'),read('src/final.js')])
function editor(platform,cache=new Map(),desktop=true,frame) {
  const doc={querySelector:()=>null,querySelectorAll:()=>[],body:{classList:{add(){}}},addEventListener(){}}
  const c=vm.createContext({navigator:{platform,userAgent:desktop?'Electron/45':'Web Browser'},
    document:doc,window:{},services:{},page:'overview',esc:x=>x,tr:x=>x,icon:()=>'',localStorage:{
      getItem:k=>cache.get(k)??null,setItem:(k,v)=>cache.set(k,v)},TextDecoderStream,clearTimeout,
    fetch:async(_,req)=>{c.request=JSON.parse(req.body);return new Response(JSON.stringify(frame)+'\n')},
    motionBefore:()=>null,motionAfter(){},$:()=>({removeAttribute(){}})})
  vm.runInContext(settings,c)
  vm.runInContext(final,c)
  return {js:s=>vm.runInContext(s,c),c,cache}
}
for(const p of ['Win32','Linux x86_64'])test(p+': default Auto; persistent device independent of quality/RT',()=>{
  const cache=new Map([['mogup-quality','high'],['mogup-rt-mode','simple']])
  const a=editor(p,cache)
  assert.equal(a.js('cyclesPreference()'),'auto')
  assert.match(a.js('cyclesDeviceSettings()'),/data-role="cycles-device"/)
  a.js("setCyclesPreference('gpu')")
  assert.equal(editor(p,cache).js('cyclesPreference()'),'gpu')
  assert.equal(cache.get('mogup-quality'),'high');assert.equal(cache.get('mogup-rt-mode'),'simple')
  a.js("setCyclesPreference('gpu+cpu')");assert.equal(cache.get('mogup-cycles-device'),'gpu')
})
test('Mac ignores a copied preference without rewriting it; no selector; browser no UI',()=>{
  const cache=new Map([['mogup-cycles-device','cpu']]), m=editor('MacIntel',cache)
  assert.equal(m.js('cyclesPreference()'),'auto')
  assert.doesNotMatch(m.js('cyclesDeviceSettings()'),/<select/)
  m.js("updateCyclesDeviceStatus('Metal: Apple M4')")
  assert.match(m.js('cyclesDeviceSettings()'),/Metal: Apple M4/)
  m.js("setCyclesPreference('gpu')");assert.equal(cache.get('mogup-cycles-device'),'cpu')
  assert.equal(editor('Win32',cache,false).js('cyclesDeviceSettings()'),'')
})
const frame=(policy,backend,state='rendered')=>({done:true,frame:8,png:'AA==',device:backend,
  deviceInfo:{policy,backend,engine:'CYCLES',state,fallback:null}})
async function run(policy,msg) {
  const e=editor('Win32',new Map([['mogup-cycles-device',policy]]),true,msg)
  const data={alpha:true};const result=await e.c.renderCycles(data,AbortSignal.timeout(1000))
  return [result,e.c.request]
}
test('requested preference sent to transport; completed receipt returned',async()=>{
  const [res,req]=await run('gpu',frame('gpu','OPTIX'))
  assert.equal(req.devicePolicy,'gpu');assert.equal(res.deviceInfo.backend,'OPTIX')
})
test('no acceptance of CPU masquerading as GPU, unconfirmed PNG, or non-Cycles image',async()=>{
  await assert.rejects(run('gpu',frame('gpu','CPU')))
  await assert.rejects(run('cpu',frame('cpu','OPTIX')))
  await assert.rejects(run('auto',frame('auto','CPU','selected')))
  await assert.rejects(run('auto',{done:true,png:'AA=='}))
  const wrong=frame('auto','OPTIX');wrong.deviceInfo.engine='BLENDER_EEVEE_NEXT'
  await assert.rejects(run('auto',wrong))
})
