import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import {readFileSync} from 'node:fs'
const root=new URL('../',import.meta.url), source=f=>readFileSync(new URL(f,root),'utf8')
function contract() {
  const code=source('src/renderer.js'), gpu=code.slice(code.indexOf('const renderColorContract='),code.indexOf('let render\n'))
  const c=vm.createContext({strapSlot:11,products:{card:{material:'paper'},soft:{material:'wax'},device:{material:'plastic',device:true}}})
  vm.runInContext(gpu,c)
  return c
}
test('only the actual GPU coat lobe is inherited by exported surfaces',()=>{
  const c=contract()
  for(const [kind,slot,glass,expected] of [['cup',0,false,.78],['cup',3,false,.78],['cup',1,false,0],['cup',0,true,0],['card',0,false,0],['device',0,false,.23],['device',11,false,.23],['soft',0,false,0]])
    assert.equal(c.surfaceCoat(kind,slot,glass),expected)
})
test('outer glass and frosted wall share material parameters except the clear inner mask',()=>{
  const c=contract(), o={ior:152,reflect:72,density:85,refraction:90,through:78,glassBlur:53}
  assert.deepEqual({...c.glassOptics(o)}, {ior:1.52,reflect:.72,density:.85,thickness:1.5,through:.78,blur:.53})
  assert.deepEqual({...c.glassOptics(o,true)}, {...c.glassOptics(o),blur:0})
  assert.equal(c.glassOptics({through:0,reflect:0}).through,0)
})
test('neutral white balance and opposite warm/cool key agree without environment-specific casts',()=>{
  const c=contract()
  assert.deepEqual(Array.from(c.studioLightColor(6500)),[1,1,1])
  assert.ok(c.studioLightColor(3000)[0]>c.studioLightColor(3000)[2])
  assert.ok(c.studioLightColor(8500)[0]<c.studioLightColor(8500)[2])
})
