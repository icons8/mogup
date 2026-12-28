import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const read = f => readFileSync(new URL('../../' + f, import.meta.url), 'utf8')
const {T, StudioCamera, aimCamera, cyclesLens} = Function(`
  ${read('assets/geometry.js')}
  const mugFocus = 1.16, rad = Math.PI / 180
  ${read('src/ortho.js').replace('camera.flat ?', 'eyeOf(s).flat ?').replaceAll(/\bcamera\.(flat|far)/g, 'eyeOf(s).$1')}
  ${read('src/studio.js').match(/^function aimCamera[\s\S]*?^}/m)[0]}
  const eyeOf = s => {const eye = new StudioCamera(32, 1, .1, 100); aimCamera(eye, s, s.w, s.h); return eye}
  return {T, StudioCamera, aimCamera, cyclesLens}`)()
const frame = {w:1280, h:960, angle:45, elev:35.264, fov:32, zoom:.8, px:.11, py:-.07, cameraRoll:7, cameraX:.4, cameraY:-.3, cameraZ:.6, focusY:1.8, items:[]}
const eye = (more, w = 1280, h = 960) => {
  const camera = new StudioCamera(32, 1, .1, 100)
  aimCamera(camera, {...frame, ...more}, w, h)
  camera.updateMatrixWorld(true)
  return camera
}
const flat = {projection:'orthographic'}
const at = (camera, x, y, z) => {
  const p = new T.Vector3(x, y, z).project(camera)
  return [p.x * 640, p.y * 480]
}
const near = (a, b, off = .001) => a.forEach((v, i) => assert(Math.abs(v - b[i]) < off, a + ' is not ' + b))
const target = [.4, 2.4, -.3]
const aside = (camera, k) => {
  const [x, y, z] = camera.matrixWorld.elements
  return at(camera, target[0] + x * k, target[1] + y * k, target[2] + z * k)
}

test('switching the projection keeps the target in place and at its size', () => {
  for (const more of [{}, {fov:15, zoom:2}, {angle:0, elev:90, cameraRoll:0}, {elev:3, fov:70}, {w:600, h:1200}]) {
    const deep = eye(more), even = eye({...more, ...flat})
    near(at(even, ...target), at(deep, ...target))
    near(aside(even, 1), aside(deep, 1))
    near(aside(even, -1), aside(deep, -1))
  }
})
test('parallel edges are parallel and equally long in an orthographic view, and only there', () => {
  const edge = (camera, x, y) => {
    const a = at(camera, x, y, -2), b = at(camera, x, y, 2)
    return [b[0] - a[0], b[1] - a[1]]
  }
  near(edge(eye(flat), 0, 0), edge(eye(flat), 3, 4))
  assert(Math.hypot(...edge(eye(), 0, 0).map((v, i) => v - edge(eye(), 3, 4)[i])) > 5)
})
test('a true isometric view shows three axes at the same length', () => {
  const camera = eye({...flat, elev:Math.atan(Math.SQRT1_2) * 180 / Math.PI}), from = at(camera, 0, 0, 0)
  const long = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map(p => Math.hypot(...at(camera, ...p).map((v, i) => v - from[i])))
  near([long[0], long[1]], [long[2], long[2]])
})
test('the pointer meets the same place it was drawn at, in both projections', () => {
  for (const more of [{}, flat]) {
    const camera = eye(more), point = new T.Vector3(1, .5, 2), ray = new T.Raycaster()
    const p = point.clone().project(camera)
    ray.setFromCamera(new T.Vector2(p.x, p.y), camera)
    assert(ray.ray.distanceToPoint(point) < .001)
  }
})
test('a thumbnail in the other projection gives the pointer its camera back', () => {
  for (const [own, other] of [[flat, {}], [{}, flat]]) {
    const camera = eye(own), kept = camera.clone(), point = new T.Vector3(1, .5, 2), ray = new T.Raycaster()
    aimCamera(camera, {...frame, ...other}, 1280, 960)
    camera.copy(kept).updateMatrixWorld(true)
    const p = point.clone().project(camera)
    ray.setFromCamera(new T.Vector2(p.x, p.y), camera)
    assert(ray.ray.distanceToPoint(point) < .001)
  }
})
test('a tile of a large export is a part of the same picture', () => {
  const camera = eye(flat), whole = at(camera, 1, 2, 1)
  camera.setViewOffset(1280, 960, 640 - .11 * 1280, 480 + .07 * 960, 640, 480)
  camera.updateProjectionMatrix()
  const p = new T.Vector3(1, 2, 1).project(camera)
  near([(p.x + 1) * 320 + 640, (1 - p.y) * 240 + 480], [whole[0] + 640, 480 - whole[1]])
})
test('nothing in front of a large scene is cut off', () => {
  const camera = eye({...flat, zoom:.05}), z = new T.Vector3(...target).add(camera.position.clone().sub(new T.Vector3(...target)).setLength(150)).project(camera).z
  assert(z > -1 && z < 1)
})
test('the lamps reach the objects of an orthographic view', () => {
  for (const more of [{}, {elev:3}, {zoom:4}, {fov:15}]) {
    const away = eye({...flat, ...more}).position.distanceTo(new T.Vector3(...target))
    assert(away + 10 < 100, 'the renderer drops the lamps for anything farther than 100: ' + away)
  }
})
test('a project without the field keeps the plain perspective camera', () => {
  const old = new T.PerspectiveCamera(32, 1, .1, 100)
  aimCamera(old, frame, 1280, 960)
  for (const more of [{}, {projection:'perspective'}]) {
    const camera = eye(more)
    assert.deepEqual(camera.projectionMatrix.elements, old.projectionMatrix.elements)
    assert.deepEqual(camera.position.toArray(), old.position.toArray())
    assert(camera.isPerspectiveCamera && !camera.isOrthographicCamera)
  }
  // One camera goes there and back.
  const camera = eye(flat)
  aimCamera(camera, frame, 1280, 960)
  assert.deepEqual(camera.projectionMatrix.elements, old.projectionMatrix.elements)
  assert.deepEqual(cyclesLens(frame), {fov:32})
})
test('Cycles gets the height of the frame in the scene', () => {
  const s = {...frame, ...flat}, {fov, ortho, away} = cyclesLens(s), camera = eye(flat)
  assert.equal(fov, 32)
  const up = new T.Vector3().setFromMatrixColumn(camera.matrixWorld, 1), half = new T.Vector3(...target).addScaledVector(up, ortho / 2)
  near([Math.abs(at(camera, ...half.toArray())[1] - at(camera, ...target)[1])], [480])
  near([away], [camera.position.distanceTo(new T.Vector3(...target))])
})
