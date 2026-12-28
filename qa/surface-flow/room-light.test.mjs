// Fast Render and Render HQ give the picture of a room its own light. The letters on a keyboard share the slot and must not get it.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const read = f => readFileSync(new URL('../../'+f, import.meta.url), 'utf8').replaceAll('\r\n', '\n')
const {products, legendsOf, mark} = Function('window', [
  ...['assets/geometry.js', 'assets/garments.js', 'assets/products.js', 'src/products.js'].map(read),
  'const legendsOf = kind => buildProduct({...products[kind], kind}).children.at(-1).userData.legends',
  `const mark = legends => { const surfaces = {9: {}}; ${read('src/final.js').match(/if\(legends\?\.room\).*/)[0]}; return surfaces[9].room }`,
  'return {products, legendsOf, mark}',
].join('\n'))(globalThis)

test('only the shop front has a room, the letters of a keyboard stay print', () => {
  const found = Object.keys(products).map(kind => [kind, legendsOf(kind)]).filter(([, legends]) => legends)
  const rooms = found.filter(([, legends]) => mark(legends)).map(([kind]) => kind)
  assert.deepEqual(rooms, ['shopFront'])
  const letters = found.filter(([kind]) => kind !== 'shopFront')
  assert.ok(letters.length > 2)
  for (const [kind, legends] of letters) assert.ok(legends.caps.length && !mark(legends), kind)
})
