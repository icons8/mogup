// The covers of a closed folder lie closer to each other than the search for a side reaches.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const read = f => readFileSync(new URL('../../'+f, import.meta.url), 'utf8')
const grab = (f, name) => read(f).match(new RegExp(`function ${name}\\([\\s\\S]*?\\n}`))[0]
const {T, buildObject, flowNet, flowHome} = Function('window', [
  ...['assets/geometry.js', 'assets/garments.js', 'assets/products.js', 'products.js'].map(read),
  ...['printWindow', 'printScale', 'buildObject'].map(n => grab('studio.js', n)),
  grab('surface-decals.js', 'canPlaceOnFace'),
  `const rad = Math.PI/180, tau = Math.PI*2, retiredModels = {}, formats = {}, models = []
  let obj = 0
  const flatModel = () => false, isDevice = o => !!products[o.kind]?.device`,
  read('surface-flow.js'), 'return {T, buildObject, flowNet, flowHome}',
].join('\n'))(globalThis)

test('artwork on the back of a closed folder belongs to the side under it', () => {
  const m = buildObject('folderClosed'), o = m.item = {kind: 'folderClosed', layers: {}}
  m.children.forEach(c => c.updateMatrix())
  m.updateMatrixWorld(true)
  const net = flowNet(m), back = net.sides.filter(s => s.n.z < -.9999).sort((p, q) => q.off-p.off)
  assert.ok(back.length > 1 && back[0].off-back[1].off < net.scale*.01, 'the folder has two close sides that look back')
  const hit = new T.Raycaster(new T.Vector3(.1, m.position.y+1, -20), new T.Vector3(0, 0, 1)).intersectObject(m, true)[0]
  assert.ok(Math.abs(back[0].n.dot(m.worldToLocal(hit.point.clone()))-back[0].off) < 1e-3, 'the outer side is the one a person sees')
  for (const side of back) {
    const origin = side.ex.clone().multiplyScalar((side.L+side.R)/2).addScaledVector(side.ey, (side.U+side.D)/2).addScaledVector(side.n, side.off)
    o.layers.logo = {x: 0, y: 0, sx: 1, sy: 1, angle: 0, flow: 1,
      anchor: {normal: side.n.toArray(), origin: origin.toArray(), right: side.ex.toArray(), down: side.ey.toArray(), unit: .01}}
    assert.equal(flowHome(m, o, 'logo')?.side.id, side.id)
  }
})
