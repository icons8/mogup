import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
// A new model is accepted only with a real source: a page the agent opened, or dimensions from the person.
const read = name => readFileSync(new URL('../../' + name, import.meta.url), 'utf8').replaceAll('\r\n', '\n')
const {readDesign, sourcedDesign, statedLengths, englishRequest, designDimensions, guide} = Function(
  ['src/romanize.js', 'src/russian-requests.js', 'assets/geometry.js', 'assets/products.js', 'src/products.js'].map(read).join('\n') +
  '\nreturn {readDesign, sourcedDesign, statedLengths, englishRequest, designDimensions, guide:modelGuide}')()
const glass = (more = {}) => ({name:'Tumbler', shape:'cup', material:'glass', profile:[[32,0],[35,4],[47,124]], print:[15,105], wall:2.5, base:7, ...more})
const box = (more = {}) => ({name:'Mailer', shape:'box', style:'mailer', size:[200,80,150], seam:10, ...more})
const page = 'https://glass.example/tumbler-124'

test('a draft without a source is refused', () => {
  for (const source of [undefined, '', 'javascript:void(0)', 'http://glass.example/a', 'my own idea'])
    assert.deepEqual(sourcedDesign(glass({source}), {search:true}), {missing:'source'})
  assert.equal(sourcedDesign(glass({source:'', measured:'Height 124 mm'}), {text:'Make a glass 124 mm high', search:true}).missing, 'source')
  assert.equal(sourcedDesign(glass()).missing, 'source')
})
test('a new tuck-end box closes flat, other boxes and saved models keep their seam', () => {
  const made = style => sourcedDesign(box({style, seam:12, source:page}), {search:true}).design.seam
  assert.deepEqual(['tuck', 'lid', 'mailer'].map(made), [2, 12, 12])
  assert.equal(readDesign(box({style:'tuck', seam:12})).seam, 12)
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
test('a box by three numbers is built from the words, its third number is the height', () => {
  const placed = (text, more) => {
    const {design, from} = sourcedDesign(box(more), {text:englishRequest(text)})
    assert.equal(from, 'text', text)
    assert.deepEqual(readDesign(JSON.parse(JSON.stringify(design)), design.id), design, 'it opens again after saving')
    return [design.size.map(n => +n.toFixed(1)), designDimensions(design).map(n => +n.toFixed(1))]
  }
  // However the model turned the box, the base and the height come from the order of the words.
  const base = [240,160,90], carton = [240,90,160]
  for (const text of ['Make a box 240 × 160 × 90 mm', 'a box 24 x 16 x 9 cm', 'a box 24 by 16 by 9 cm', 'a box 240 mm × 160 mm × 90 mm', 'box 24x16x9', 'a box 90 mm high, 240 × 160 mm', 'a box 90 × 240 × 160 mm, 90 mm high', 'a box 24 × 16 × 9 _sm'])
    for (const size of [[240,160,90], [240,90,160], [90,240,160], [160,240,90]]) {
      const mailer = placed(text, {size, seam:3})[0]
      assert.equal(mailer[2], 90, text + size)
      const [tuck, said] = placed(text, {style:'tuck', size, seam:2})
      assert.equal(tuck[1], 90, text + size)
      assert.equal(said[2], 90)
    }
  // The Russian "240 by 160 by 90" arrives as "240 on 160 on 90". A floor and a logo are not a side of the box.
  for (const text of ['box 240 on 160 on 90 mm', 'box 24 on 16 on 9 _sm', 'box _d on _sh on in 240 on 160 on 90 mm', 'box 240 × 160 × 90 mm on floor', 'logo 60 on 40 mm on box 240 on 160 on 90 mm', 'logo 60 on 40 mm on 2 _storony, box 240 on 160 on 90 mm', 'box 240 on 160 on 90 mm, logo 60 on 40 mm on 2 _storony'])
    for (const size of [[240,160,90], [240,90,160], [90,240,160], [160,240,90]])
      for (const style of ['mailer', 'tuck', 'lid'])
        assert.equal(placed(text, {style, size, seam:style === 'tuck' ? 2 : 3})[0][style === 'tuck' ? 1 : 2], 90, [text, style, size].join())
  assert.deepEqual(placed('Make a box 240 × 160 × 90 mm', {size:carton, seam:3}), [base, base])
  assert.deepEqual(placed('Make a box 240 × 160 × 90 mm', {style:'tuck', size:base, seam:2}), [carton, base])
  assert.deepEqual(placed('9.45 × 6.3 × 3.54 in box', {style:'tuck', size:carton, seam:2}), [carton, base].map(v => v.map(n => ({240:240, 160:160, 90:89.9})[n] ?? n)))
  // Named dimensions win over the order.
  assert.equal(placed('a box 60 × 160 × 40 mm, 160 mm high', {style:'tuck', size:[60,160,40], seam:2})[0][1], 160)
  assert.deepEqual(placed('a box, W × H × D 60 × 160 × 40 mm', {style:'tuck', size:[60,160,40], seam:2})[0], [60,160,40])
  for (const text of ['L × W × H: 240 × 160 × 90 mm', 'W × D × H 240 × 160 × 90 mm', '240 × 160 × 90 mm (L × W × H)', 'W × H × D: 240 × 90 × 160 mm', 'width × height × depth 240 × 90 × 160 mm', 'box _d × _sh × in: 240 × 160 × 90 mm', 'box 90×240×160 mm, height — 90 mm', 'box 90×240×160 mm, height box 90 mm'])
    assert.equal(placed(text, {size:[240,160,90], seam:3})[0][2], 90, text)
  // The messages come newest first, and the newest one with these numbers decides.
  const latest = text => sourcedDesign(box({size:[240,160,90], seam:3}), {text}).design
  assert.equal(latest(['a box 240 × 90 × 160 mm', 'a box 240 × 160 × 90 mm']).size[2], 160)
  assert.equal(latest(['make it white', 'a box 240 × 160 × 90 mm']).size[2], 90)
  assert.equal(latest(['a kraft box 240 × 160 × 90 mm', 'a box']).color, '#bf925f')
  assert.notEqual(latest(['a box 240 × 160 × 90 mm', 'a kraft mailer']).color, '#bf925f')
  // Numbers the person did not name are refused.
  for (const text of ['Make a box','Make a box 240 × 160 mm', 'Make a box 240 × 160 × 90 mm']) {
    const size = text.endsWith('90 mm') ? [240,95,160] : [240,90,160]
    assert.equal(sourcedDesign(box({style:'tuck', size, seam:2}), {text, search:true}).missing, 'source', text)
  }
  // A flat box keeps its numbers, no matter which of them the closure needs.
  assert.equal(sourcedDesign(box({size:[80,120,3], seam:3}), {text:'a box 80 × 120 × 3 mm'}).from, 'text')
})
const bottle = (body, cap = 22) => ({name:'Bottle', shape:'bottle', material:'glass', profile:[[33,0],[35,4],[35,body*.7],[14,body*.85],[14,body]], print:[20,body*.6], wall:2, base:5, cap:{radius:16, height:cap}})
test('the height of a bottle a person names goes to the top of the cap', () => {
  const text = 'Make a bottle 70 mm in diameter and 250 mm high with a cap'
  for (const raw of [bottle(228), bottle(250), bottle(250, 100)]) {
    const {design, from} = sourcedDesign(raw, {text})
    assert.equal(from, 'text')
    assert.deepEqual(designDimensions(design).map(n => +n.toFixed(3)), [70, 250])
    assert.deepEqual(readDesign(JSON.parse(JSON.stringify(design)), design.id), design)
  }
  for (const words of ['a bottle 70 mm wide and 250 mm high without the cap', 'bottle 70 mm, height 250 mm without _ucheta lid', 'bottle 70 mm, height 250 mm without _probki'])
    assert.deepEqual(designDimensions(sourcedDesign(bottle(250), {text:words}).design), [70, 272], words)
  assert.equal(sourcedDesign(bottle(240), {text}).missing, 'source')
})
test('kraft in the words is kraft on the model', () => {
  const color = (more, text = '240 × 160 × 90 mm') => sourcedDesign(box({size:[240,160,90], ...more}), {text}).design.color
  assert.equal(color({ref:'Kraft mailer box'}), '#bf925f')
  assert.equal(color({}, 'a kraft box 240 × 160 × 90 mm'), '#bf925f')
  assert.equal(color({ref:'Kraft mailer box', color:'#112233'}), '#112233')
  assert(/Always give it/.test(guide) && guide.includes('"color":"#'))
})
test('a plain box needs no dieline, a folder, an envelope and a bag still do', () => {
  assert(/plain rectangular box with three dimensions from the person[^.]*needs no source\. Do not search and do not ask for a die/.test(guide))
  assert(/for a folder, an envelope, a bag or a box of a complex shape, a die with creases[^;]*without it do not build/.test(guide))
  assert(!/for a folder, a box,/.test(guide))
  assert(read('server.mjs').includes('A plain box with three dimensions from the person needs no search and no dieline.'))
  for (const raw of [{shape:'folder', size:[230,310,.8], spine:5, pocket:100}, {shape:'card', style:'envelope', size:[170,120,.9]}])
    assert.equal(sourcedDesign({name:'Paper', ...raw}, {text:'Make a folder and an envelope', search:true}).missing, 'source')
})
