import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
// Objects of one frame are drawn in proportion to their millimetres.
const read = name => readFileSync(new URL('../../' + name, import.meta.url), 'utf8').replaceAll('\r\n', '\n')
// A box of the stated size stands in for the mesh, the camera is not needed here.
const {products, productSize, modelScale, ownScale, itemMillimetres, isOutdoor, realSizes, appendSceneItem, replaceInScene} = Function(`
  ${read('assets/geometry.js')}\n${read('assets/products.js')}\n${read('src/products.js')}
  const copy = structuredClone, tr = key => key, MogupSceneActions = {instructions:''}, mugFocus = 1.16
  ${read('src/floor-rule.js').replace("'use strict'", '')}
  const hasFloor = s => s.bg !== null && !s.floating, lowestPoint = o => itemBox(o).min.y
  ${read('src/agent-scene.js')}
  const replaceSceneItem =(o, kind) => { o.kind = kind }
  function itemBox(o) {
    const [w, h] = products[o.kind] ? productSize(products[o.kind]) : [80, 100]
    const unit = modelScale(o.kind)
    return new T.Box3(new T.Vector3(o.x - w * unit * o.scale / 2, o.y, o.z - .1),
      new T.Vector3(o.x + w * unit * o.scale / 2, o.y + h * unit * o.height, o.z + .1))
  }
  return {products, productSize, modelScale, ownScale, itemMillimetres, isOutdoor, realSizes, appendSceneItem, replaceInScene}`)()
const item = (kind, more) => ({kind, x:0, y:0, z:0, scale:1, height:1, ...more})
const frame = (...items) => ({w:1280, h:960, items})
const tall = o => productSize(products[o.kind])[1] * modelScale(o.kind) * o.height
const near = (a, b) => assert(Math.abs(a / b - 1) < 1e-6, `${a} is not ${b}`)

test('any two models of the same class keep the ratio of their millimetres', () => {
  const kinds = Object.keys(products)
  for (const a of kinds) for (const b of kinds) {
    if (isOutdoor(a) !== isOutdoor(b)) continue
    const s = frame(item(a)), o = appendSceneItem(s, item(b))
    near(tall(o) / tall(s.items[0]), productSize(products[b])[1] / productSize(products[a])[1])
    assert.equal(o.scale, o.height)
    assert.deepEqual(s.items[0], item(a))
  }
})
test('the size alone makes a model large, whatever its category', () => {
  for (const [kind, p] of Object.entries(products)) {
    const [w, h] = productSize(p)
    assert.equal(isOutdoor(kind), h > 1424 || w > 1860, kind)
    // A shop sign and a pavement board are street signs too, but a person can carry them.
    if (p.category === 'outdoor') assert.equal(isOutdoor(kind), !['signRound', 'aBoard'].includes(kind), kind)
  }
  assert(isOutdoor('billboard') && isOutdoor('city') && !isOutdoor('poster'))
  products.van = {id:'van', category:'vehicles', shape:'box', size:[5900, 2700, 2050]}
  products.car = {id:'car', category:'vehicles', shape:'box', size:[1840, 1450, 4500]}
  const s = frame(item('van')), o = appendSceneItem(s, item('car'))
  assert(isOutdoor('van') && isOutdoor('car'))
  near(tall(o) / tall(s.items[0]), 1450 / 2700)
  delete products.van
  delete products.car
})
test('a billboard next to a mug keeps its size, and so does a lone or a copied object', () => {
  assert.equal(appendSceneItem(frame(item('mugClassic')), item('board6')).scale, 1)
  assert.equal(appendSceneItem(frame(), item('cupGlass')).scale, 1)
  assert.equal(appendSceneItem(frame(item('mirage')), item('cupGlass', {scale:.5, height:.7}), false).height, .7)
})
test('the new object follows the median of an old frame and ignores hidden objects', () => {
  const s = frame(item('mirage'), item('mirage'), item('cupGlass'), item('cupGlass', {hidden:true, scale:9}))
  near(tall(appendSceneItem(s, item('steinie'))), 174 / 255 * tall(s.items[0]))
})
test('a replaced model gets its real size, times the size given by hand', () => {
  for (const factor of [1, 1.5]) {
    const s = frame(item('mirage')), o = appendSceneItem(s, item('cupGlass'))
    o.scale *= factor
    o.height *= factor
    replaceInScene(s, o, 'bordeaux')
    near(tall(o) / tall(s.items[0]), factor * 300 / 255)
  }
  const s = frame(item('mirage', {scale:1.3, height:1.3}))
  replaceInScene(s, s.items[0], 'cupGlass')
  assert.equal(s.items[0].scale, 1.3)
})
test('an old frame passes on only what a person added, and a lone object is drawn at its own size', () => {
  const s = frame(item('mirage'), item('mugClassic', {x:4, scale:1.1, height:1.1}))
  replaceInScene(s, s.items[1], 'cupGlass')
  near(tall(s.items[1]) / tall(s.items[0]), 1.1 * 88.9 / 255)
  s.items.shift()
  replaceInScene(s, s.items[0], 'bordeaux')
  near(s.items[0].scale, 1.1)
  assert.equal('fit' in s.items[0], false)
})
test('a composition is in proportion and its largest object keeps scale 1', () => {
  const items = ['mirage', 'cupGlass', 'card90'].map(kind => item(kind))
  realSizes(items)
  assert.equal(Math.max(...items.map(o => o.scale)), 1)
  near(tall(items[1]) / tall(items[0]), 88.9 / 255)
})
test('relief, weave and grain keep their millimetres in a real size, not in one given by hand', () => {
  const s = frame(item('mirage')), o = appendSceneItem(s, item('cupGlass'))
  near(ownScale(o), 1)
  o.scale *= 1.5
  near(ownScale(o), 1.5)
  replaceInScene(s, o, 'bordeaux')
  near(ownScale(o), 1.5)
  near(ownScale(item('mirage', {scale:.6})), .6)
  // One scene unit is the same number of millimetres in the whole frame.
  near(itemMillimetres(o), itemMillimetres(s.items[0]))
  near(itemMillimetres(item('mirage')) * tall(item('mirage')), 255)
  assert.equal('fit' in s.items[0], false)
})
// The rest needs the real camera: what is cut off comes back, in the middle.
const {showWhole, showOpening, edges, zoomStep} = Function(`
  // A lid that rises to twice the height of its block, and a sheet that comes out to the right.
  const openingOf = o => ({max:180, sheet:o.sheet}), copy = structuredClone
  const setFold = (s, o, angle, pull) => {const [a, b] = o.shut || o.box; o.box = [a, [b[0] + pull / 50, b[1] * (1 + angle / 180), b[2]]]}
  ${read('assets/geometry.js')}
  const tr = key => key, MogupSceneActions = {instructions:''}, mugFocus = 1.16, rad = Math.PI / 180
  const bound = (n, a, b) => Math.min(b, Math.max(a, n))
  const itemBox = o => new T.Box3(new T.Vector3(...o.box[0]), new T.Vector3(...o.box[1]))
  ${read('src/ortho.js')}
  ${read('src/studio.js').match(/^function aimCamera[\s\S]*?^}/m)[0]}
  ${read('src/agent-scene.js')}
  function edges(s) {
    const eye = new T.PerspectiveCamera(32, 1, .1, 100), around = new T.Box3()
    aimCamera(eye, s, s.w, s.h)
    eye.updateMatrixWorld(true)
    for (const {box:[a, b]} of s.items.filter(o => !o.hidden)) for (const x of [a[0], b[0]]) for (const y of [a[1], b[1]]) for (const z of [a[2], b[2]])
      around.expandByPoint(new T.Vector3(x, y, z).project(eye))
    return around
  }
  return {showWhole, showOpening, edges, zoomStep}`)()
const block = (x, w, h, more) => ({kind:'box', box:[[x - w / 2, 0, -.2], [x + w / 2, h, .2]], ...more})
const view = (...items) => ({w:1280, h:960, angle:0, elev:8, fov:32, zoom:.95, px:-.07, py:.02, items})
const centred = s => {
  const {min, max} = edges(s)
  assert(Math.abs(min.x + max.x) < .002 && Math.abs(min.y + max.y) < .002, JSON.stringify([min, max]))
  assert(Math.max(max.x, max.y) <= .881)
}
test('a group that does not fit steps back into the middle, only the zoom and the shift change', () => {
  for (const items of [
    [block(0, 3, 3), block(8, 12, 17)],                     // a mug and a poster
    [block(0, 3, 2), block(-22, 40, 45)],                   // a card and a hoodie, on the left
    [block(0, 2.5, 2.5), block(3, 2, 7)],                   // a glass and a thermos
    [block(0, 2.5, 2.5), block(3, 2, 7), block(12, 12, 17)],
  ]) for (const [w, h] of [[1280, 960], [1080, 1920]]) for (const angle of [0, 35]) {
    const s = {...view(...items), w, h, angle, cameraRoll:angle / 5}, before = structuredClone(s)
    showWhole(s, [items.at(-1)])
    centred(s)
    assert(s.zoom < before.zoom)
    assert.deepEqual({...s, zoom:0, px:0, py:0}, {...before, zoom:0, px:0, py:0})
    // Exactly as far as it takes: the group fills the frame up to its margin.
    const {max} = edges(s)
    assert(Math.max(max.x, max.y) > .878, JSON.stringify(max))
  }
})
test('when a shift alone brings the object back, the camera does not step back', () => {
  const s = view(block(0, 2.5, 2.5), block(2.9, 3, 3))
  assert(edges(s).max.x > .97)
  showWhole(s, [s.items[1]])
  assert.equal(s.zoom, .95)
  const {min, max} = edges(s)
  assert(Math.abs(min.x + max.x) < .002 && max.x <= .881)
})
test('the camera stays when everything fits, and hidden objects do not count', () => {
  const s = view(block(0, 2, 3), block(2, 1, 2), block(90, 9, 9, {hidden:true})), before = structuredClone(s)
  showWhole(s, s.items)
  assert.deepEqual(s, before)
  showWhole(s, [])
  assert.deepEqual(s, before)
  s.items.push(block(8, 12, 17))
  showWhole(s, [s.items.at(-1)])
  centred(s)
})
test('a lone object and a shift from the request keep their shift', () => {
  const lone = view(block(0, 6, 9)), asked = view(block(0, 3, 3), block(8, 12, 17))
  showWhole(lone, lone.items)
  showWhole(asked, asked.items, false)
  for (const s of [lone, asked]) {
    assert.deepEqual([s.px, s.py], [-.07, .02])
    assert(s.zoom < .95)
  }
})
test('a new thing that opens stands in the middle and stays in the frame at every place of its slider', () => {
  const shut = block(0, 3, 3), wide = block(0, 3, 6, {shut:shut.box}), letter = block(0, 3, 2, {sheet:true})
  for (const item of [shut, wide, letter]) for (const [w, h] of [[1280, 960], [1080, 1920]]) {
    const s = {...view(structuredClone(item)), w, h}, before = structuredClone(s)
    showOpening(s)
    centred(s)
    assert.deepEqual({...s, zoom:0, px:0, py:0}, {...before, zoom:0, px:0, py:0})
    const [a, b] = item.shut || item.box
    for (const box of [[a, b], [a, [b[0], b[1] * 2, b[2]]], [a, [b[0] + (item.sheet ? 2 : 0), b[1] * 2, b[2]]]]) {
      const {min, max} = edges({...s, items:[{box}]})
      assert(Math.max(max.x, max.y, -min.x, -min.y) <= .9701, JSON.stringify([min, max]))
    }
  }
  const small = view(block(1, 1, 1))
  showOpening(small)
  assert.equal(small.zoom, .95)
  centred(small)
})
test('a press of plus and a press of minus undo each other, and the number always changes', () => {
  const shown = z => Math.round(z * 100)
  for (let i = 25; i <= 2500; i++) {
    const z = i / 1000, closer = zoomStep(z, true), away = zoomStep(z, false)
    if (z < 2.49) assert(shown(closer) > shown(z), z)
    assert(shown(away) < shown(z) && shown(away) >= 2, z)
    if (z <= 2.4) near(zoomStep(closer, false), z)
    if (z >= .0375) near(zoomStep(away, true), z)
    if (z >= .3) near(away, z - .1)
  }
  assert.equal(zoomStep(.02, false), .02)
  assert.equal(zoomStep(2.5, true), 2.5)
})

test('the panel names the ratio of a design in small numbers', () => {
  const designRatio = Function(`
    ${read('src/app.js').match(/const ratio = [\s\S]*?\n}/)[0]}
    ${read('src/surfaces.js').match(/function designRatio\([\s\S]*?\n}/)[0]}
    return designRatio`)()
  const label = (w, h) => designRatio(w * .0211363, h * .0211363)
  assert.equal(label(220, 110), '2:1')
  assert.equal(label(110, 220), '1:2')
  assert.equal(label(1920, 1080), '16:9')
  assert.equal(label(330, 360), '11:12', 'an exact ratio wins over a simpler one nearby')
  assert.equal(label(302.4, 198.6), '213:140', 'nothing simple within 1%')
})
test('every sheet of the A series carries one name, whatever its rounding', () => {
  const aSeries = Function(read('src/surfaces.js').match(/const aSeries = .*/)[0]+'\nreturn aSeries')()
  for (const [w, h] of [[420, 594], [297, 420], [210, 297], [148, 210], [105, 148], [297, 210]]) assert.ok(aSeries(w, h), `${w} × ${h}`)
  for (const [w, h] of [[99, 210], [216, 279], [90, 50], [330, 360], [7, 5]]) assert.ok(!aSeries(w, h), `${w} × ${h}`)
})
