import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

// Blender 5 has another input before the vector, so inputs[0] is not the vector there.
test('the vector of every Vector Transform node is found by its name',()=>{
  const lines=readFileSync(new URL('cycles.py',import.meta.url),'utf8').split('\n')
  const made=lines.flatMap((line,i)=>{const name=line.match(/(\w+)=node\(tree,'VectorTransform'\)/)?.[1];return name?[{name,i}]:[]})
  assert.equal(made.length,lines.join('\n').split("'VectorTransform'").length-1)
  assert.ok(made.length>=5)
  for(const {name,i} of made) {
    const near=lines.slice(i,i+4).join('\n')
    assert.ok(near.includes(name+".inputs['Vector']"),'line '+(i+1))
    assert.ok(!near.includes(name+'.inputs[0]'),'line '+(i+1))
  }
})
