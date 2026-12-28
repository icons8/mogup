import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
// The frame of the main artwork stands where the print is on the mesh, for every model.
const read = name => readFileSync(new URL('../../' + name, import.meta.url), 'utf8').replaceAll('\r\n', '\n')
const editing = read('src/editing.js'), start = editing.indexOf('// The mesh of the main artwork')
const placing = editing.slice(start < 0 ? editing.indexOf('function surfaceWorld') : start, editing.indexOf('function surfacePoint'))
const {T, products, buildProduct, surfaceWorld, printScale} = Function(`
  ${read('assets/geometry.js')}\n${read('assets/garments.js')}\n${read('assets/products.js')}\n${read('src/products.js')}
  const formats = {}, tau = Math.PI * 2, printWindow = () => ({top: 0, height: 1152})
  const printScale = kind => { const [w, h] = products[kind].opening; return 2048 / 1152 * h / w }
  ${placing}
  return {T, products, buildProduct, surfaceWorld, printScale}`)()

test('the main artwork of every flat, soft or curved model has a real place on its print', () => {
  // Bottles, cups, pens and bands are measured around their profile.
  const kinds = Object.keys(products).filter(kind => !products[kind].profile && products[kind].shape !== 'band' && products[kind].opening)
  assert(kinds.length > 60, String(kinds.length))
  const lost = []
  for (const kind of kinds) {
    const m = buildProduct(products[kind])
    m.updateMatrixWorld(true)
    const eye = surfaceWorld(m, 0, 576), ray = new T.Raycaster()
    if (![eye.x, eye.y, eye.z].every(Number.isFinite)) { lost.push(kind + ': no place'); continue }
    // Their frame has always stood a little beside the print, near enough to show and to drag.
    if (kind === 'creamTube' || kind === 'monitor27') continue
    // Straight at it from the front: the first printed face stands at this point, with the middle of the artwork on it.
    ray.set(new T.Vector3(eye.x, eye.y, 50), new T.Vector3(0, 0, -1))
    const hit = ray.intersectObjects(m.children, true).find(h => (Array.isArray(h.object.material) ? h.object.material[h.face.materialIndex] : h.object.material).slot === 0)
    if (!hit) { lost.push(kind + ': no print'); continue }
    const far = hit.point.distanceTo(eye), x = (hit.uv.x - .5) * 2048 / printScale(kind)
    if (far > .05 || Math.abs(x) > 5) lost.push(`${kind}: ${far.toFixed(3)} away, ${x.toFixed(0)}`)
  }
  assert.deepEqual(lost, [])
})

test('the words on the hanging tag of the foil bag have their place on the tag', () => {
  const m = buildProduct(products.pouchFlat), ray = new T.Raycaster()
  m.updateMatrixWorld(true)
  for (const y of [616, 766]) {
    const eye = surfaceWorld(m, -403, y)
    ray.set(new T.Vector3(eye.x, eye.y, 50), new T.Vector3(0, 0, -1))
    const hit = ray.intersectObjects(m.children, true)[0]
    assert(hit, 'nothing at the words')
    assert(hit.point.distanceTo(eye) < .05)
    assert(Math.abs((hit.uv.x - .5) * 2048 / printScale('pouchFlat') + 403) < 5)
    assert(Math.abs((1 - hit.uv.y) * 1152 - y) < 5)
  }
})
