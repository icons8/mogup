// The tag and the plastic card come with a print of their own on the back, as a business card can have one.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const read = f => readFileSync(new URL('../../'+f, import.meta.url), 'utf8').replaceAll('\r\n', '\n')
const grab = (f, name) => read(f).match(new RegExp(`function ${name}\\([^\\n]*}$|function ${name}\\([\\s\\S]*?\\n}`, 'm'))[0]
const line = (f, start) => read(f).split('\n').find(l => l.startsWith(start))
const swiss = read('src/swiss.js')
const L = Function('window', [
  ...['assets/geometry.js', 'assets/garments.js', 'assets/products.js', 'src/products.js'].map(read),
  ...['printWindow', 'printScale', 'buildObject'].map(n => grab('src/studio.js', n)), grab('src/surface-decals.js', 'anchorPoint'),
  ...['mogupGreen', 'mogupOrange', 'mogupBlack', 'mogupAccent', 'mogupWhite', 'savedMogup'].map(n => line('src/app.js', `const ${n} =`)),
  read('src/flow.js').match(/const tones = {[\s\S]*?\n}/)[0], line('src/stickers.js', 'const isRearMark ='),
  swiss.slice(0, swiss.indexOf('const swissSymbols')), grab('src/flow.js', 'isSampleText'),
  // The sizes of the prints are those the app measures.
  `const flatModel = () => false, retiredModels = {}, formats = {}, headlineFont = 'head', copy = structuredClone, layerStretch = () => 1, unmeasuredSamples = null
  const isMogupMark = id => [mogupBlack, mogupAccent, mogupWhite, ...swissMarks[0]].includes(id), transform = (x, y) => ({x, y, sx: 1, sy: 1, angle: 0, locked: true})
  const textStyle = (o, key) => o.layers[key], extraKeys = o => Object.keys(o.layers).filter(k => k.startsWith('print')), isDevice = () => false
  const dimensions = () => [450, 108.7], blockText = () => [392, 292]`,
  ...['sampleInk', 'coverAnchor', 'backAnchor', 'stylePrintSample'].map(n => grab('src/swiss.js', n)), grab('src/app.js', 'setMaterialColor'),
  'return {T, products, buildObject, anchorPoint, stylePrintSample, setMaterialColor, tones, swissMarks, mogupBlack, dimensions}',
].join('\n'))(globalThis), {T, tones} = L

function sample(kind) {
  const o = {kind, color: tones.orange, logo: L.mogupBlack, layers: {logo: {x: 0, y: 576, sx: 1, sy: 1, angle: 0}}}
  const {opening: [w, h] = [1, 1.4]} = L.products[kind]
  L.stylePrintSample(o, 1152*w/h)
  L.setMaterialColor(o, 'color', o.color)
  return o
}
for (const kind of ['swingTag', 'plasticCard']) {
  test(kind + ': the print lies on the back, upright, not mirrored and clear of the hole and the edges', () => {
    const o = sample(kind), group = L.buildObject(kind, o), meshes = group.children
    group.updateMatrixWorld(true)
    // The front keeps its mark, number and line, the back gets one mark.
    assert.deepEqual(Object.keys(o.layers).filter(k => o.layers[k].rear), ['print3'])
    assert.deepEqual(Object.keys(o.layers), ['logo', 'print1', 'print2', 'print3'])
    {
      const key = 'print3'
      const t = o.layers[key], a = t.anchor, [w, h] = L.dimensions(), n = new T.Vector3(...a.normal)
      const at = (x, y) => L.anchorPoint(a, t.x+x*w*t.sx, t.y+y*h*t.sy)
      // Behind the object the camera has -X on its right and +Y above.
      assert(at(.5, 0).x < at(-.5, 0).x && at(0, .5).y < at(0, -.5).y && n.z === -1, key)
      const first = p => new T.Raycaster(p.clone().addScaledVector(n, 5), n.clone().negate()).intersectObjects(meshes)[0]
      for (let x = -.5; x <= .5; x += .05) for (let y = -.5; y <= .5; y += .05) {
        const p = at(x, y), hit = first(p)
        assert(hit && hit.object === meshes[a.child] && hit.object.material.slot === 3, `${key} ${x} ${y}`)
        assert(hit.point.distanceTo(p) < 1e-4, `${key} is off the surface`)
      }
    }
  })
  test(kind + ': the print on the back takes the ink of the front when the color changes', () => {
    const o = sample(kind), marks = L.swissMarks[0]
    for (const [color, mark] of [[tones.orange, 0], ['#ffffff', 0], [tones.sage, 0], [tones.navy, 2], [tones.stock, 0]]) {
      L.setMaterialColor(o, 'color', color)
      assert.deepEqual([o.logo, o.print3], [marks[mark], marks[mark]], color)
    }
  })
}
test('the mark on the back of a device is a sticker and keeps its ink', () => {
  const o = sample('plasticCard')
  o.layers.print3 = {sticker: true}
  for (const color of [tones.stock, tones.navy]) {
    o.print3 = L.swissMarks[0][2]
    L.setMaterialColor(o, 'color', color)
    assert.equal(o.print3, L.swissMarks[0][2])
  }
})
test('the card with a chip and the open brochure keep the prints they had', () => {
  const rearKeys = o => Object.keys(o.layers).filter(k => o.layers[k].rear)
  assert.deepEqual(rearKeys(sample('plasticCardChip')), [])
  const o = sample('brochureOpen'), rear = rearKeys(o)
  assert.deepEqual(rear, ['print4', 'print5'])
  const before = [o.print4, o.layers.print5.color]
  L.setMaterialColor(o, 'color', tones.navy)
  assert.deepEqual([o.print4, o.layers.print5.color], before)
})
test('every kind has one print of its own: a second case would never run', () => {
  const kinds = [...grab('src/swiss.js', 'stylePrintSample').matchAll(/^    case '(\w+)':/gm)].map(m => m[1])
  assert.deepEqual(kinds.filter((k, i) => kinds.indexOf(k) !== i), [])
})
test('every kind with a print has it on the front, not on the back alone', () => {
  const kinds = [...grab('src/swiss.js', 'stylePrintSample').matchAll(/^    case '(\w+)':/gm)].map(m => m[1]).filter(k => L.products[k])
  for (const kind of ['swingTag', 'plasticCard', 'magazineA4', 'stickerSquare', 'boxPizza']) assert(kinds.includes(kind), kind)
  // The lone mark is all the print of the small molded things.
  const bare = kinds.filter(kind => {
    const o = sample(kind), {x, y, sx} = o.layers.logo
    return x === 0 && y === 576 && sx === 1 && !Object.keys(o.layers).some(k => k !== 'logo' && !o.layers[k].rear)
  })
  assert.deepEqual(bare, ['budsCase', 'gummy', 'lollipop'])
})
