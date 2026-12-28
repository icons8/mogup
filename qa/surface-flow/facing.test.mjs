// New artwork goes to the face that is turned to the camera. Without a turn it keeps its usual place.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const read = f => readFileSync(new URL('../../'+f, import.meta.url), 'utf8')
const grab = (f, name) => read(f).match(new RegExp(`function ${name}\\([^\\n]*}$|function ${name}\\([\\s\\S]*?\\n}`, 'm'))[0]
const code = [
  ...['assets/geometry.js', 'assets/garments.js', 'assets/products.js', 'src/products.js'].map(read),
  ...['printWindow', 'printScale', 'printPeriod', 'printDelta', 'buildObject'].map(n => grab('src/studio.js', n)),
  ...['canPlaceOnFace', 'anchorPoint', 'anchorUV', 'singlePrintFaces', 'printFaceHit'].map(n => grab('src/surface-decals.js', n)),
  grab('src/editing.js', 'printMesh'), grab('src/editing.js', 'printedPoint'), grab('src/editing.js', 'surfaceWorld'), grab('src/renderer.js', 'flexibleSheet'),
  `const rad = Math.PI/180, tau = Math.PI*2, retiredModels = {}, formats = {}, models = []
  let obj = 0
  const bound = (n, a, b) => Math.min(b, Math.max(a, n))
  const flatModel = () => false, isDevice = o => !!products[o.kind]?.device, layerKeys = o => Object.keys(o.layers).filter(k => o[k])
  const dimensions = () => [300, 200]
  function rotate(x, y, a) { const c = Math.cos(a), s = Math.sin(a); return {x: x*c-y*s, y: x*s+y*c} }
  const camera = new T.PerspectiveCamera(32, 1.25, .1, 100)`,
  read('src/surface-flow.js'), read('src/surface-move.js'),
  'return {T, products, buildObject, cameraSpot, layerWorld, layerGrain, camera}',
].join('\n')
const L = Function('window', code)(globalThis), {T, camera} = L, rad = Math.PI/180

function look(turn, elev = 10) {
  const e = elev*rad, a = turn*rad
  camera.position.set(12*Math.cos(e)*Math.sin(a), 1.8+12*Math.sin(e), 12*Math.cos(e)*Math.cos(a))
  camera.lookAt(0, 1.8, 0)
  camera.updateMatrixWorld()
}
function build(kind, yaw = 0) {
  const o = {kind, print0: 'x', layers: {print0: {x: 0, y: 560, sx: .5, sy: .5, angle: 0}}}, m = L.buildObject(kind, o)
  m.item = o
  m.name = kind
  m.rotation.y = yaw*rad
  m.children.forEach(c => c.updateMatrix())
  m.updateMatrixWorld(true)
  return {m, o}
}
// The artwork in its new place: turned to the eye, not mirrored, upright.
function pose(m, spot) {
  const at = (x, y) => {
    const a = spot.angle*rad
    return L.layerWorld(m, spot, spot.x+x*Math.cos(a)-y*Math.sin(a), spot.y+x*Math.sin(a)+y*Math.cos(a))
  }
  const O = at(0, 0), right = at(1, 0).sub(O).normalize(), down = at(0, 1).sub(O).normalize(), eye = camera.position.clone().sub(O).normalize()
  const across = new T.Vector3(1, 0, 0).applyQuaternion(camera.quaternion), up = new T.Vector3(0, 1, 0).applyQuaternion(camera.quaternion)
  return {face: down.clone().cross(right).dot(eye), right: right.dot(across), up: -down.dot(up)}
}
const flat = ['sheetA4', 'card90', 'cardEuro', 'boxTuck', 'boxMailer', 'folderClosed', 'toteCanvas', 'bookletA5', 'teeClassic', 'sweatshirt', 'hoodie', 'cityLight']
const round = ['mugClassic', 'mugCamp', 'cupLatte', 'nalgene', 'mirage', 'steinie']

test('the usual view keeps the usual place', () => {
  for (const kind of [...flat, ...round]) for (const turn of [0, 25, -19, -25]) {
    look(turn)
    const {m, o} = build(kind)
    assert.equal(L.cameraSpot(m, o, 'print0'), null, `${kind} ${turn}`)
  }
})
test('the back in view takes the artwork, upright and of the same size', () => {
  for (const kind of [...flat, ...round]) for (const [turn, yaw] of [[180, 0], [0, 180]]) {
    look(turn)
    const {m, o} = build(kind, yaw), spot = L.cameraSpot(m, o, 'print0')
    assert.ok(spot && !spot.main, `${kind} ${turn}/${yaw}`)
    const p = pose(m, spot), was = L.layerGrain(m, o, o.layers.print0)
    assert.ok(p.face > .7 && p.right > .8 && p.up > .8, `${kind} ${turn}/${yaw} ${JSON.stringify(p)}`)
    if (flat.includes(kind)) L.layerGrain(m, o, spot).forEach((g, i) => {
      const share = g*(i ? spot.sy : spot.sx)/(was[i]*.5)
      assert.ok(share > .5 && share < 1.02, `${kind} size ${share}`)
    })
  }
})
test('every side of a box and its top', () => {
  for (const [turn, elev, n] of [[90, 10, 'x'], [270, 10, 'x'], [180, 10, 'z'], [10, 78, 'y']]) {
    look(turn, elev)
    const {m, o} = build('boxTuck'), spot = L.cameraSpot(m, o, 'print0')
    assert.ok(spot?.anchor, `${turn}/${elev}`)
    assert.ok(Math.abs(new T.Vector3(...spot.anchor.normal)[n]) > .95, `${turn}/${elev} ${spot.anchor.normal}`)
    const p = pose(m, spot)
    assert.ok(p.face > .7 && p.right > .8 && p.up > .7, JSON.stringify(p))
  }
})
test('the strap of a badge does not change the place of the artwork', () => {
  for (const kind of ['badgeClip', 'badgeEvent']) for (const turn of [0, 180, 215]) {
    look(turn)
    const [bare, worn] = [false, true].map(strap => {
      const o = {kind, strap, print0: 'x', layers: {print0: {x: 0, y: 560, sx: .5, sy: .5, angle: 0}}}, m = L.buildObject(kind, o)
      m.item = o
      m.name = kind
      m.children.forEach(c => c.updateMatrix())
      m.updateMatrixWorld(true)
      const s = L.cameraSpot(m, o, 'print0')
      return s && [...L.layerWorld(m, s, s.x, s.y).toArray(), s.sx, s.sy, s.angle]
    })
    assert.equal(!!bare, turn > 0, `${kind} ${turn}`)
    assert.equal(!!worn, !!bare, `${kind} ${turn}`)
    bare?.forEach((v, i) => assert.ok(Math.abs(v-worn[i]) < .001, `${kind} ${turn}: ${worn} instead of ${bare}`))
  }
})
test('artwork beside a neighbour on the back returns to the front in view', () => {
  look(180)
  const {m, o} = build('sheetA4'), home = L.cameraSpot(m, o, 'print0')
  o.print1 = 'x'
  o.layers.print1 = home
  const next = L.cameraSpot(m, o, 'print0', home)
  assert.ok(next.anchor && Math.abs(next.y-home.y) > 200, JSON.stringify(next))
  look(0)
  assert.deepEqual(L.cameraSpot(m, o, 'print0', home), {main: true})
})
test('screens and a twisted stack keep their place', () => {
  look(180)
  for (const kind of ['phone17', 'laptopAir']) {
    const o = {kind, print0: 'x', layers: {print0: {x: 0, y: 560, sx: 1, sy: 1, angle: 0}}}
    assert.equal(L.cameraSpot({}, o, 'print0'), null)
  }
  const o = {kind: 'sheetA4', sheets: 40, paper: 300, twist: 20, print0: 'x', layers: {print0: {x: 0, y: 560, sx: 1, sy: 1, angle: 0}}}
  const m = L.buildObject('sheetA4', o)
  m.children.forEach(c => c.updateMatrix())
  m.updateMatrixWorld(true)
  assert.equal(L.cameraSpot(m, o, 'print0'), null)
})
