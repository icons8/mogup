import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync, readdirSync} from 'node:fs'
import english from '../../qa/english.cjs'
const read = file => readFileSync(new URL('../../' + file, import.meta.url), 'utf8')
const {products} = Function(read('assets/products.js') + '\nreturn {products}')()
const {sizes} = english.dictionaries.en
// A held model waits in model-lab with its size line ready.
const held = readdirSync(new URL('../../model-lab/products/', import.meta.url)).filter(name => name.endsWith('.json'))
  .map(name => JSON.parse(read('model-lab/products/' + name))).filter(p => p.held).map(p => p.id)
const code = read('src/app.js').match(/^function modelInfo\([\s\S]*?^}/m)[0]
const info = Function('tr', 'modelSize', 'esc', 'sceneGroup', code + '\nreturn modelInfo')(
  english.tr, english.modelSize, String, (key, label, glyph, ...content) => content.join(''))

test('every model has its size line in About the model', () => {
  assert.deepEqual(Object.keys(products).filter(id => !sizes[id]), [])
  assert.deepEqual(Object.keys(sizes).filter(id => !products[id]).sort(), held.sort())
  for (const [id, spec] of Object.entries(products)) assert(info(id, spec).includes('<p>' + sizes[id] + '</p>'), id)
})
test('the source is shown only when there is a page to open', () => {
  const plain = Object.keys(products).filter(id => !info(id, products[id]).includes('<a '))
  assert.deepEqual(plain.sort(), ['ampoule', 'bordeaux', 'glassCase', 'glassPanel', 'siteWide'])
  for (const id of plain) assert.equal(info(id, products[id]), '<div class="modelInfo"><p>' + sizes[id] + '</p></div>')
})
test('a model without a size line shows its measured text and never the estimated one', () => {
  const html = info('draft1', {measured: '10 × 20 mm', estimated: 'Guessed', ref: 'Sketch', source: ''})
  assert.equal(html, '<div class="modelInfo"><p>10 × 20 mm</p></div>')
})
