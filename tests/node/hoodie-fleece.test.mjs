import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import vm from 'node:vm'
const read = name => readFileSync(new URL('../../' + name, import.meta.url), 'utf8').replaceAll('\r\n', '\n')
const final = read('src/final.js')
test('hoodies and sweatshirts open in brushed fleece with a quiet nap', () => {
  const row = read('src/flow.js').match(/\['hoodie','sweatshirt'\]\.includes\(p\.id\)\)\{selectTextile\(o,'wool'\);Object\.assign\(o,\{texScale:(\d+),texBump:(\d+),texSheen:(\d+)\}\)/)
  assert.ok(row)
  assert.ok(+row[3] <= 15, 'a strong sheen draws bands over dark cloth')
})
test('a render carries the weave of new frames only', () => {
  const box = {products: {hoodie: {material: 'fabric'}}, clothOn: o => o.textileId, clothArgs: () => ({direction: 0, scale: 1}), ownScale: () => 1}
  vm.runInNewContext(final.slice(final.indexOf('const renderedWeave='), final.indexOf('function finalGeometry(')) + '\nthis.renderedWeave=renderedWeave;this.weaveChart=weaveChart', box)
  const o = {kind: 'hoodie', textileId: 'wool'}
  assert.ok(box.renderedWeave(o, true))
  assert.equal(box.renderedWeave(o, false), null)
  assert.deepEqual([...box.weaveChart(o, {direction: 0, scale: 1}, [8, 16])], [1, 2])
  assert.match(final, /renderedWeave\(o,s\.colorView==='neutral'\)/)
})
