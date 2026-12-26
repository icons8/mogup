import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
// A new model is accepted only with a real source: a page the agent opened, or dimensions from the person.
const read = name => readFileSync(new URL(name, import.meta.url), 'utf8').replaceAll('\r\n', '\n')
const {readDesign, sourcedDesign, statedLengths, englishRequest, guide} = Function(
  ['romanize.js', 'russian-requests.js', 'assets/geometry.js', 'assets/products.js', 'products.js'].map(read).join('\n') +
  '\nreturn {readDesign, sourcedDesign, statedLengths, englishRequest, guide:modelGuide}')()
const glass = (more = {}) => ({name:'Tumbler', shape:'cup', material:'glass', profile:[[32,0],[35,4],[47,124]], print:[15,105], wall:2.5, base:7, ...more})
const box = (more = {}) => ({name:'Mailer', shape:'box', style:'mailer', size:[200,80,150], seam:10, ...more})
const page = 'https://glass.example/tumbler-124'

test('a draft without a source is refused', () => {
  for (const source of [undefined, '', 'javascript:void(0)', 'http://glass.example/a', 'my own idea'])
    assert.deepEqual(sourcedDesign(glass({source}), {search:true}), {missing:'source'})
  assert.equal(sourcedDesign(glass({source:'', measured:'Height 124 mm'}), {text:'Make a glass 124 mm high', search:true}).missing, 'source')
  assert.equal(sourcedDesign(glass()).missing, 'source')
})
test('a page the agent opened is accepted, and only from an agent that can search', () => {
  const {design, from} = sourcedDesign(glass({source:page}), {search:true})
  assert(from === 'page' && design.source === page)
  assert.equal(sourcedDesign(glass({source:page})).missing, 'source')
})
test('dimensions from the person are checked against the model', () => {
  const said = text => sourcedDesign(glass({source:page}), {text:englishRequest(text)})
  for (const text of ['A glass 94 mm wide and 124 mm high', '9.4 × 12.4 cm', '9,4 x 12,4', 'height 124, diameter 94', 'Ø94 mm, H124', '3.7 x 4.88 in']) assert.equal(said(text).from, 'text', text)
  assert.equal(said('A glass 94 mm wide and 124 mm high').design.source, '')
  for (const text of ['A glass 124 mm high', '94 cm × 124 cm', 'two glasses']) assert.equal(said(text).missing, 'source', text)
  assert.equal(sourcedDesign(box(), {text:'a box 200 × 80 mm'}).missing, 'source')
  assert.equal(sourcedDesign(box(), {text:'a box 200 × 150 × 80 mm'}).from, 'text')
  // One number is one dimension, in one unit, and only when it is a length.
  const square = glass({profile:[[62,0],[62,124]]}), tall = glass({profile:[[36,0],[36,500]]})
  assert.equal(sourcedDesign(square, {text:'Make a glass 124 mm high'}).missing, 'source')
  assert.equal(sourcedDesign(square, {text:['Make a glass 124 mm high', 'I said 124 mm']}).missing, 'source')
  assert.equal(sourcedDesign(square, {text:'124 × 124 mm'}).from, 'text')
  assert.equal(sourcedDesign(tall, {text:'A 500 ml bottle, 72 mm wide'}).missing, 'source')
  assert.equal(sourcedDesign(glass(), {text:['Height 124', 'The top is 94 mm wide']}).from, 'text')
  for (const text of ['height 124, diameter 9.4', '94 mm wide, item A-124', '94 mm, https://glass.example/124', '94 mm, 124%', '94 mm, turned 124°', '94 mm, 124 g']) assert.equal(said(text).missing, 'source', text)
  assert.deepEqual(statedLengths('3.7 in wide, 4 in high').map(n => +n.toFixed(2)), [93.98, 101.6])
  assert.deepEqual(statedLengths('22 × 31 cm, 5 mm').sort((a, b) => a - b), [5, 220, 310])
})
test('an attached file counts only when it is there and gives dimensions', () => {
  const draft = glass({given:'file', measured:'Height 124 mm, top Ø 94 mm'})
  assert.equal(sourcedDesign(draft, {files:1}).from, 'file')
  assert.equal(sourcedDesign(draft).missing, 'source')
  assert.equal(sourcedDesign({...draft, measured:'The shape'}, {files:1}).missing, 'source')
})
test('numbers that make no shape are reported separately', () => {
  assert.equal(sourcedDesign(glass({source:page, profile:[[0,1],[3,2]]}), {search:true}).missing, 'shape')
})
test('a model saved before the rule still opens', () => {
  const id = 'draft' + 'a'.repeat(32), saved = readDesign(glass({name:'Old sketch'}), id)
  assert(saved.id === id && saved.source === '' && saved.profile.at(-1)[1] === 124)
  assert.deepEqual(readDesign(JSON.parse(JSON.stringify(saved)), id), saved)
})
test('the chat guide tells the agent to stop without a source', () => {
  assert(guide.includes('"needsSource":true') && guide.includes('do not return a draft') && !/typical analog|estimate\.$/.test(guide))
})
