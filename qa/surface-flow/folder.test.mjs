// The covers of a closed folder lie closer to each other than the search for a side reaches.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const read = f => readFileSync(new URL('../../'+f, import.meta.url), 'utf8')
const grab = (f, name) => read(f).match(new RegExp(`function ${name}\\([\\s\\S]*?\\n}`))[0]
const {T, buildObject, flowNet, flowHome, products, foldRest, folded} = Function('window', [
  ...['assets/geometry.js', 'assets/garments.js', 'assets/products.js', 'src/products.js'].map(read),
  ...['printWindow', 'printScale', 'buildObject'].map(n => grab('src/studio.js', n)),
  grab('src/surface-decals.js', 'canPlaceOnFace'),
  `const rad = Math.PI/180, tau = Math.PI*2, retiredModels = {}, formats = {}, models = []
  let obj = 0
  const flatModel = () => false, isDevice = o => !!products[o.kind]?.device`,
  read('src/surface-flow.js'), 'return {T, buildObject, flowNet, flowHome, products, foldRest, folded}',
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

const vertices = (part, name = 'position') => {
  const a = part.geometry.attributes[name]
  return Array.from({length: a.count}, (_, i) => new T.Vector3().fromBufferAttribute(a, i))
}
const size = m => new T.Box3().setFromObject(m).getSize(new T.Vector3()).toArray()
// The two sides of the paper that carry the artwork when the folder is flat or closed.
const covers = (kind, m) => {
  const rest = foldRest(products[kind]).children, cover = products[kind].open ? [0, 0] : [0, 1]
  return cover.map((child, i) => {
    const flat = vertices(rest[child]), normals = vertices(rest[child], 'normal'), now = vertices(m.children[child], 'normal')
    const at = flat.findIndex((p, j) => normals[j].z * (child ? -1 : 1) > .999 && (!products[kind].open || Math.sign(p.x) === (i ? 1 : -1) && Math.abs(p.x) > 1))
    return {child, normal: now[at]}
  })
}

for (const kind of ['folderPFI', 'folderClosed']) test(kind + ' folds along the spine', () => {
  const plain = buildObject(kind), open = products[kind].open
  assert.equal(folded({kind}), null)
  assert.equal(plain.children[0].geometry.fold, undefined, 'a saved folder keeps the old model')
  size(buildObject(kind, {kind, fold: open ? 180 : 0})).forEach((v, i) => assert.ok(Math.abs(v - size(plain)[i]) < .002, 'the end of the slider is the size of the old model'))
  for (const fold of [180, 110, 90, 0]) {
    const m = buildObject(kind, {kind, fold}), rest = foldRest(products[kind]).children
    m.children.forEach((part, child) => {
      const now = vertices(part), flat = vertices(rest[child])
      assert.ok(now.every(p => [p.x, p.y, p.z].every(Number.isFinite)))
      for (let i = 0; i < now.length; i += 3) for (const [a, b] of [[0, 1], [1, 2], [0, 2]])
        assert.ok(Math.abs(now[i + a].distanceTo(now[i + b]) - flat[i + a].distanceTo(flat[i + b])) < .002, 'the paper does not stretch')
      assert.deepEqual([...part.geometry.attributes.uv.array], [...rest[child].geometry.attributes.uv.array], 'the print stays in its place')
    })
    const {min, max} = new T.Box3().setFromObject(m.clone()), was = new T.Box3().setFromObject(plain)
    for (const axis of ['x', 'z']) assert.ok(Math.abs(min[axis] + max[axis] - was.min[axis] - was.max[axis]) < .03, `${axis} is centred at ${fold}`)
    const [a, b] = covers(kind, m), between = a.normal.angleTo(b.normal) * 180 / Math.PI
    assert.ok(Math.abs(between - (180 - fold)) < .1, `${between} at ${fold}`)
  }
})

test('the pockets of a closed folder lie between the covers and touch nothing', () => {
  const kind = 'folderPFI', p = products[kind], m = buildObject(kind, {kind, fold: 0}), rest = foldRest(p).children
  const depth = {left: [], right: []}
  m.children.forEach((part, child) => {
    const flat = vertices(rest[child])
    vertices(part).forEach((v, i) => Math.abs(flat[i].x) > .1 && depth[flat[i].x < 0 ? 'left' : 'right'].push(v.z))
  })
  assert.ok(Math.min(...depth.left) > Math.max(...depth.right), 'the covers do not cross')
})

// Every edge of one set of triangles against every triangle of the other one.
const crossings = (a, b) => {
  const ray = new T.Raycaster().ray, hit = new T.Vector3(), way = new T.Vector3()
  const boxes = b.map(t => new T.Box3().setFromPoints(t)), own = new T.Box3()
  const edges = (from, to, areas) => from.reduce((sum, t) => sum + [0, 1, 2].filter(i => {
    const p = t[i], q = t[(i + 1) % 3], length = way.subVectors(q, p).length()
    if (!length) return false
    own.setFromPoints([p, q])
    ray.set(p, way.divideScalar(length))
    return to.some((s, j) => areas[j].intersectsBox(own) && ray.intersectTriangle(...s, false, hit) && hit.distanceTo(p) < length)
  }).length, 0)
  return edges(a, b, boxes) + edges(b, a, a.map(t => new T.Box3().setFromPoints(t)))
}
test('the paper of a folder never passes through its pockets or its other cover', () => {
  const glued = {}
  for (const kind of ['folderPFI', 'folderClosed']) for (const fold of [180, 150, 110, 90, 60, 30, 0]) {
    const p = products[kind], m = buildObject(kind, {kind, fold}), rest = foldRest(p).children, near = p.spine * .01
    const sets = {left: [], right: [], leftPocket: [], rightPocket: []}
    m.children.forEach((part, child) => {
      const now = vertices(part), flat = vertices(rest[child])
      for (let i = 0; i < now.length; i += 3) {
        const x = (flat[i].x + flat[i + 1].x + flat[i + 2].x) / 3
        const side = p.open ? Math.abs(x) > near && (x < 0 ? 'left' : 'right') : ['left', 'right'][child]
        if (side) sets[side + (p.open && child > 1 ? 'Pocket' : '')].push(now.slice(i, i + 3))
      }
    })
    const {left, right, leftPocket, rightPocket} = sets, at = `${kind} at ${fold}`
    assert.ok(left.length && right.length, at)
    assert.equal(leftPocket.length > 0, kind === 'folderPFI', at)
    if (!p.open) assert.equal(m.children.length, 5, 'two covers, a spine and its two rounded folds: no pockets')
    for (const [a, b] of [[left, right], [leftPocket, right], [left, rightPocket], [leftPocket, rightPocket]])
      assert.equal(crossings(a, b), 0, at)
    // A pocket is glued to its own cover by the edge. The two turn as one, so folding never pushes it any deeper.
    const gaps = [[left, leftPocket], [right, rightPocket]].flatMap(([cover, pocket]) =>
      pocket.flat().flatMap(p => cover.slice(0, 3).flat().map(q => p.distanceTo(q))))
    glued[kind] ??= gaps
    assert.ok(gaps.every((gap, i) => Math.abs(gap - glued[kind][i]) < .001), at)
  }
})
