// In an orthographic view new artwork goes to the side in view, as it does in perspective.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const read = f => readFileSync(new URL('../../'+f, import.meta.url), 'utf8')
const grab = (f, name) => read(f).match(new RegExp(`function ${name}\\([^\\n]*}$|function ${name}\\([\\s\\S]*?\\n}`, 'm'))[0]
const L = Function('window', [
  ...['assets/geometry.js', 'assets/garments.js', 'assets/products.js', 'src/products.js'].map(read),
  ...['printWindow', 'printScale', 'printPeriod', 'printDelta', 'buildObject', 'aimCamera'].map(n => grab('src/studio.js', n)),
  ...['canPlaceOnFace', 'anchorPoint', 'anchorUV', 'singlePrintFaces', 'printFaceHit'].map(n => grab('src/surface-decals.js', n)),
  grab('src/editing.js', 'printMesh'), grab('src/editing.js', 'printedPoint'), grab('src/editing.js', 'surfaceWorld'), grab('src/renderer.js', 'flexibleSheet'), read('src/ortho.js'),
  `const rad = Math.PI/180, tau = Math.PI*2, mugFocus = 1.16, retiredModels = {}, formats = {}, models = []
  let obj = 0
  const bound = (n, a, b) => Math.min(b, Math.max(a, n))
  const flatModel = () => false, isDevice = o => !!products[o.kind]?.device, layerKeys = o => Object.keys(o.layers).filter(k => o[k])
  const dimensions = () => [300, 200]
  function rotate(x, y, a) { const c = Math.cos(a), s = Math.sin(a); return {x: x*c-y*s, y: x*s+y*c} }
  const camera = new StudioCamera(32, 1.25, .1, 100)`,
  read('src/surface-flow.js'), read('src/surface-move.js'),
  'return {T, buildObject, aimCamera, cameraSpot, layerWorld, camera}',
].join('\n'))(globalThis), {T, camera} = L

function place(kind, yaw, projection, elev = 10) {
  const o = {kind, print0: 'x', layers: {print0: {x: 0, y: 560, sx: .5, sy: .5, angle: 0}}}, m = L.buildObject(kind, o)
  m.item = o
  m.name = kind
  m.rotation.y = yaw*Math.PI/180
  m.children.forEach(c => c.updateMatrix())
  m.updateMatrixWorld(true)
  L.aimCamera(camera, {angle: 0, elev, fov: 32, zoom: .8, px: 0, py: 0, items: [o], projection}, 1280, 960)
  camera.updateMatrixWorld(true)
  return {m, o, spot: L.cameraSpot(m, o, 'print0')}
}
// The first thing the camera meets where the middle of the artwork is drawn is the artwork.
function inView(m, t) {
  const P = L.layerWorld(m, t, t.x, t.y), ray = new T.Raycaster()
  ray.setFromCamera(P.clone().project(camera), camera)
  return ray.intersectObjects(m.children, true)[0]?.point.distanceTo(P) < .06
}
test('an object seen from the back or from its side takes new artwork on the side in view', () => {
  for (const [kind, yaws] of [['boxTuck', [180, 205, 90, 270]], ['noteWire', [180, 205]]]) for (const yaw of yaws) {
    const why = `${kind} ${yaw}`, {m, o, spot} = place(kind, yaw, 'orthographic')
    assert.ok(camera.flat > 0)
    assert.ok(!inView(m, o.layers.print0), why+': the usual place is hidden')
    assert.ok(spot?.anchor, why+': another side')
    assert.ok(inView(m, spot), why+': in view')
    assert.deepEqual(spot.anchor.normal, place(kind, yaw).spot.anchor.normal, why+': the side it takes in perspective')
  }
})
test('an object that faces the camera keeps the usual place', () => {
  for (const kind of ['boxTuck', 'noteWire']) for (const yaw of [0, 25, -25]) {
    const {m, o, spot} = place(kind, yaw, 'orthographic')
    assert.equal(spot, null, `${kind} ${yaw}`)
    assert.ok(inView(m, o.layers.print0), `${kind} ${yaw}`)
  }
})
