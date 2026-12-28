// A picture takes the sample artwork off its own side of the object only.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const read = f => readFileSync(new URL('../../'+f, import.meta.url), 'utf8')
const grab = (f, name) => read(f).match(new RegExp(`function ${name}\\([^\\n]*}$|function ${name}\\([\\s\\S]*?\\n}`, 'm'))[0]
const line = (f, name) => read(f).match(new RegExp(`^const ${name} = .*$`, 'm'))[0]
const code = [
  ...['assets/geometry.js', 'assets/garments.js', 'assets/products.js', 'src/products.js'].map(read),
  ...['printWindow', 'printScale', 'printPeriod', 'printDelta', 'buildObject', 'transform', 'freshLayers', 'restretch', 'turnLayer'].map(n => grab('src/studio.js', n)),
  ...['extraKeys', 'layerKeys', 'wallStretch', 'layerStretch'].map(n => line('src/studio.js', n)), line('src/stickers.js', 'isRearMark'),
  ...['canPlaceOnFace', 'faceAnchor', 'anchorPoint', 'anchorUV', 'singlePrintFaces', 'printFaceHit', 'setFace'].map(n => grab('src/surface-decals.js', n)),
  grab('src/editing.js', 'printMesh'), grab('src/editing.js', 'printedPoint'), grab('src/editing.js', 'surfaceWorld'), grab('src/renderer.js', 'flexibleSheet'), grab('src/swiss.js', 'coverAnchor'),
  ...['isSampleText', 'clearSampleText', 'samplePlace', 'clearSample', 'takePlace', 'nextPrint', 'printLayer', 'addPrint'].map(n => grab('src/flow.js', n)),
  `const rad = Math.PI/180, tau = Math.PI*2, retiredModels = {}, formats = {}, models = [], uploads = new Map([['mine', {}], ['next', {}]])
  let obj = 0, adding, panel, tool, selected, steps = 0
  const bound = (n, a, b) => Math.min(b, Math.max(a, n)), dlg = {close() {}}, tr = id => id, kit = () => ['mine', 'next'], project = {}
  const isMogupMark = id => id === 'mark', brandFont = () => null, current = () => models[0].item, change = fn => { steps++; fn() }
  const flatModel = () => false, isDevice = o => !!products[o.kind]?.device
  const dimensions = () => [300, 200]
  function rotate(x, y, a) { const c = Math.cos(a), s = Math.sin(a); return {x: x*c-y*s, y: x*s+y*c} }
  const camera = new T.PerspectiveCamera(32, 1.25, .1, 100)`,
  read('src/surface-flow.js'), read('src/surface-move.js'),
  `return {T, products, models, buildObject, addPrint, samplePlace, clearSampleText, coverAnchor, faceAnchor, sameSide, printWindow, printScale, camera,
    get steps() { return steps }}`,
].join('\n')
const L = Function('window', code)(globalThis), {T, camera} = L, rad = Math.PI/180
const copy = o => JSON.parse(JSON.stringify(o))

function look(turn, elev = 10) {
  const e = elev*rad, a = turn*rad
  camera.position.set(12*Math.cos(e)*Math.sin(a), 1.8+12*Math.sin(e), 12*Math.cos(e)*Math.cos(a))
  camera.lookAt(0, 1.8, 0)
  camera.updateMatrixWorld()
}
const text = (x, y, more) => ({x, y, sx: .4, sy: .4, angle: 0, locked: true, font: 'Geist', sampleText: 'Team',
  samplePose: {x, y, sx: .4, sy: .4, angle: 0, locked: true, font: 'Geist'}, ...more})
// The mark and a sample text in front, as in the library.
function sample(kind) {
  const pose = {sx: .4, sy: .4, angle: 0, locked: true}
  const o = {kind, logo: 'mark', brandSlot: true, caption: '', art: false, ink: 0, print1: 'Team',
    layers: {logo: {x: 0, y: 450, ...pose}, caption: {x: 0, y: 440, ...pose}, art: {x: 0, y: 799, ...pose}, print1: text(0, 850)}}
  return stand(o)
}
function stand(o) {
  const m = L.buildObject(o.kind, o)
  Object.assign(m, {item: o, name: o.kind, gpu: {}})
  m.children.forEach(c => c.updateMatrix())
  m.updateMatrixWorld(true)
  L.models.splice(0, 1, m)
  return {o, m}
}
// The same address as from a click in the middle of the picture, a little aside from the axis.
function click(m, x = 0, y = 0) {
  const ray = new T.Raycaster()
  ray.setFromCamera(new T.Vector2(x, y), camera)
  const hit = ray.intersectObjects(m.children, true)[0]
  assert.ok(hit, m.name+' is under the pointer')
  const material = [hit.object.material].flat()[Array.isArray(hit.object.material) ? hit.face.materialIndex : 0]
  if (material.slot) return {anchor: L.faceAnchor(m, hit)}
  const area = L.printWindow(m.name)
  return {point: {x: (hit.uv.x-.5)*2048/L.printScale(m.name), y: area.top+(1-hit.uv.y)*area.height}}
}
const put = (o, m, at, id = 'mine') => L.addPrint(id, null, at.point ?? null, at.anchor)
const mine = o => Object.keys(o.layers).filter(k => o[k] === 'mine')
const kept = o => [o.logo === 'mark', o.print1 === 'Team']

const sides = {boxTuck: [90, 180], boxMailer: [90, 180], box: [90, 180], packHex: [180], folderClosed: [180], bookletA5: [180], sheetA4: [180],
  teeClassic: [180], hoodie: [180], toteCanvas: [180], bagPaper: [180], packPouch: [180], cityLight: [180]}
test('a picture on another side leaves the mark and the sample text', () => {
  for (const [kind, turns] of Object.entries(sides)) for (const turn of turns) {
    look(turn)
    const {o, m} = sample(kind), at = click(m, .02, .02)
    assert.ok(at.anchor, `${kind} ${turn} has a side there`)
    const before = copy(o), steps = L.steps
    put(o, m, at)
    assert.deepEqual(kept(o), [true, true], `${kind} ${turn}`)
    assert.deepEqual([o.brandSlot, o.layers.logo, o.layers.print1], [true, before.layers.logo, before.layers.print1], `${kind} ${turn}`)
    assert.equal(mine(o).length, 1, `${kind} ${turn}`)
    assert.equal(L.steps, steps+1, 'one step to undo')
  }
})
test('a picture on the side of the samples replaces them', () => {
  for (const kind of [...Object.keys(sides), 'brochureOpen', 'card90', 'badgeClip', 'keyMotel']) {
    look(0)
    const {o, m} = sample(kind), at = click(m, .02, .02)
    put(o, m, at)
    assert.deepEqual([...kept(o), o.brandSlot], [false, false, false], kind)
    assert.equal(mine(o).length, 1, kind)
  }
})
test('the wall of a round object is one side, its lid is another', () => {
  for (const kind of ['mugClassic', 'mugCamp', 'nalgene', 'mirage', 'steinie', 'bottle']) for (const turn of [0, 60, 180]) {
    look(turn)
    const {o, m} = sample(kind), at = click(m, .01, -.05)
    if (!at.point) continue // the handle
    put(o, m, at)
    assert.deepEqual(kept(o), [false, false], `${kind} ${turn}`)
  }
  // Without a click the picture goes to the wall in view, all the same side.
  look(180)
  for (const kind of ['mugClassic', 'bottle', 'can']) {
    const {o} = sample(kind)
    L.addPrint('mine', null, null)
    assert.deepEqual([...kept(o), mine(o).length], [false, false, 1], kind)
  }
  look(0, 80)
  const {o, m} = sample('cupLatte'), at = click(m)
  assert.ok(at.anchor, 'the lid')
  put(o, m, at)
  assert.deepEqual(kept(o), [true, true])
})
test('without a click the picture takes the place of the chosen sample or goes to the side in view', () => {
  look(0)
  let {o} = sample('boxTuck'), was = copy(o.layers.logo)
  L.addPrint('mine', null, null, undefined, o.layers.logo)
  let [key] = mine(o)
  assert.deepEqual([...kept(o), o.layers[key].x, o.layers[key].y], [false, false, was.x, was.y])
  look(90)
  ;({o} = sample('boxTuck'))
  L.addPrint('mine', null, null, undefined, o.layers.logo)
  assert.deepEqual([...kept(o), Math.round(o.layers[mine(o)[0]].anchor.normal[0])], [true, true, 1])
  // The next one in front takes the samples off, the first one stays.
  look(0)
  L.addPrint('next', null, {x: 0, y: 560})
  assert.deepEqual([...kept(o), mine(o).length], [false, false, 1])
})
test('the outside and the inside of a brochure', () => {
  const brochure = () => {
    const cover = L.coverAnchor('brochureOpen'), {o} = sample('brochureOpen')
    Object.assign(o, {print2: 'mark', print3: 'Handbook'})
    o.layers.print2 = {...copy(o.layers.logo), anchor: cover, rear: true}
    o.layers.print3 = text(0, 850, {sampleText: 'Handbook', anchor: cover, rear: true})
    o.layers.print3.samplePose.at = cover.origin.join()
    return stand(o)
  }
  const all = o => [...kept(o), o.print2 === 'mark', o.print3 === 'Handbook']
  look(0)
  let {o, m} = brochure()
  put(o, m, click(m, .05, .02))
  assert.deepEqual(all(o), [false, false, true, true])
  // Behind the left page, seen from the back.
  look(180)
  ;({o, m} = brochure())
  const at = click(m, .15, .02)
  assert.ok(at.anchor)
  put(o, m, at)
  assert.deepEqual(all(o), [true, true, false, false])
  // The chosen mark of the cover gives its place, the pages keep theirs.
  ;({o} = brochure())
  L.addPrint('mine', null, null, o.layers.print2.anchor, o.layers.print2)
  assert.deepEqual([...all(o), o.layers[mine(o)[0]].anchor], [true, true, false, false, L.coverAnchor('brochureOpen')])
})
test('the screen and the back of a device', () => {
  for (const kind of ['phone18Pro', 'laptopAir']) {
    const {o} = sample(kind)
    o.print2 = 'mark'
    o.layers.print2 = {...copy(o.layers.logo), sticker: true}
    look(0)
    put(o, null, {point: {x: 0, y: 560}})
    assert.deepEqual([...kept(o), o.print2], [false, false, 'mark'], kind)
  }
})
test('parallel faces at different depths are two sides', () => {
  look(0)
  const {o} = sample('cityLight'), wall = z => ({x: 0, y: 0, anchor: {child: 0, origin: [0, 1, z], normal: [0, 0, 1], right: [1, 0, 0], down: [0, -1, 0], unit: .003}})
  assert.equal(L.sameSide(o, wall(.3), wall(.3)), true)
  assert.equal(L.sameSide(o, wall(.3), wall(.24)), false)
})
test('a saved object keeps the rule', () => {
  look(90)
  const {o, m} = sample('boxTuck')
  put(o, m, click(m, .02, .02))
  const again = stand(copy(o))
  assert.deepEqual(copy(again.o), copy(o))
  look(0)
  put(again.o, again.m, click(again.m, .02, .02), 'next')
  assert.deepEqual([...kept(again.o), mine(again.o).length], [false, false, 1])
})
