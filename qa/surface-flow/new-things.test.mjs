// How a thing stands when it comes from the library, and that a saved one keeps the model it was saved with.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const read = f => readFileSync(new URL('../../'+f, import.meta.url), 'utf8').replaceAll('\r\n', '\n')
const grab = (f, name) => read(f).match(new RegExp(`function ${name}\\([\\s\\S]*?\\n}`))[0]
const flow = read('src/flow.js'), from = flow.indexOf('for (const [i,s] of samples.entries())')
const {samples, products, productSize, productScale, folded, foldAngle, foldYaw, openingOf} = Function('window', [
  ...['assets/geometry.js', 'assets/garments.js', 'assets/products.js', 'src/products.js'].map(read),
  grab('src/app.js', 'keepTurn'), read('src/app.js').match(/const turnOf = .*/)[0],
  `const samples = ['box', ...Object.keys(products)].map(kind => ({items: [{kind, x: 0, y: 0, z: 0, yaw: 0}]}))
  const vialFinishes = {}, sampleFinishes = {}, sampleZooms = {}, sampleShifts = {}, glassGrounds = {}, tones = {}, copy = structuredClone, styleSample = () => {}, finishSamplePaper = () => {}`,
  grab('src/flow.js', 'layBox'),
  flow.slice(from, flow.indexOf('for (const s of [...variants', from)),
  'return {samples, products, productSize, productScale, folded, foldAngle, foldYaw, openingOf}',
].join('\n'))(globalThis)
const fresh = kind => samples.find(s => s.items[0].kind === kind).items[0]

test('a new box is closed and faces the front, the three that open upwards lie on the bottom', () => {
  const boxes = ['box', ...Object.values(products).filter(p => p.shape === 'box').map(p => p.id)]
  assert.deepEqual(boxes.filter(kind => openingOf({kind})).sort(), ['box', 'boxDrawer', 'boxGift', 'boxMailer', 'boxPizza', 'boxSleeve', 'boxTuck'])
  for (const kind of boxes) {
    const o = fresh(kind)
    assert.deepEqual([folded(o), foldAngle(o), o.yaw, o.pitch || 0, o.roll || 0], [null, 0, 0, ['boxMailer', 'boxGift', 'boxPizza'].includes(kind) ? -90 : 0, 0], kind)
  }
})
test('a new folder is open at 110 degrees', () => {
  for (const [kind, turn] of [['folderPFI', 0], ['folderClosed', -35]]) {
    const o = fresh(kind)
    assert.equal(folded(o), 110)
    assert.equal(o.yaw, foldYaw(o) + turn)
    assert.equal(o.start.yaw, o.yaw)
  }
})
test('a new pen lies on the table and the camera looks down on it', () => {
  const pens = samples.filter(s => products[s.items[0].kind]?.shape === 'pen'), turn = Math.PI / 180
  assert.deepEqual(pens.map(s => s.items[0].kind).sort(), ['penEntity', 'penMetal'])
  for (const s of pens) {
    const o = s.items[0], p = products[o.kind], [thick, long] = productSize(p), scale = productScale(p)
    assert(Math.abs(Math.cos(o.pitch * turn) * Math.cos(o.roll * turn)) < 1e-9, o.kind + ' lies flat')
    assert(Math.abs(o.y + (long - thick) * scale / 2) < 1e-9, o.kind + ' touches the table')
    assert(s.floating === false && s.elev >= 40, o.kind + ' shows its shadow')
  }
})
test('a saved thing without a position keeps the old model', () => {
  for (const kind of ['box', ...Object.keys(products)]) assert.equal(folded({kind}), null, kind)
  assert.deepEqual(['folderPFI', 'folderClosed', 'brochureOpen', 'boxGift'].map(kind => foldAngle({kind})), [180, 0, 180, 0])
})
