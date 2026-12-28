const assert = require('node:assert/strict')
const fs = require('node:fs')
process.chdir(__dirname)
const { T, buildProduct, sweep, keyLabels, keyIcons } = Function(
  ['../assets/geometry.js', '../assets/garments.js', '../src/products.js'].map(f => fs.readFileSync(f, 'utf8')).join('\n') +
    ';return {T,buildProduct,sweep,keyLabels,keyIcons}',
)()

// The wine bottle: outline, size, straight print area and one closed surface.
{
  const spec = require('./products/bordeaux.json')
  const { profile, print } = spec
  assert(profile[0][1] === 0 && profile.every(([r, y], i) => r > 0 && (!i || y > profile[i - 1][1])))
  const radii = profile.filter(([, y]) => y >= print[0] && y <= print[1]).map(([r]) => r)
  assert(radii.every(r => r === 38) && profile.some(([r, y]) => r === 38 && y < print[0]) &&
    profile.some(([r, y]) => r === 38 && y > print[1]))
  const meshes = buildProduct(spec, 1).children
  const size = new T.Box3().setFromObject(meshes[0].parent).getSize(new T.Vector3()).toArray()
  for (const [i, mm] of [76, 300, 76].entries()) assert(Math.abs(size[i] - mm) < .05, String(size))
  const edges = new Map()
  for (const { geometry } of meshes) {
    const { position: p, normal: n, uv } = geometry.attributes, idx = geometry.index.array
    for (const a of [p, n, uv]) assert(a.array.every(Number.isFinite))
    const point = i => [p.getX(i), p.getY(i), p.getZ(i)].map(x => Math.round(x * 1e3) || 0).join(',')
    for (let i = 0; i < idx.length; i += 3) {
      const v = Array.from(idx.slice(i, i + 3), point)
      if (new Set(v).size < 3) continue // the axis
      for (let j = 0; j < 3; j++) {
        const a = v[j], b = v[(j + 1) % 3], key = [a, b].sort().join('/')
        edges.set(key, (edges.get(key) || 0) + (a < b ? 1 : -1))
      }
    }
  }
  assert([...edges.values()].every(v => !v))
  const face = meshes.find(m => m.material.slot === 0)
  assert(face.geometry.attributes.uv.array.every(x => x >= -1e-5 && x <= 1.00001))
}

// A heart outline measured on a straight front photo of a 50 mm blank, right half from the notch to the point:
// https://acrylicblanks.com.au/product/50mm-heart-blank/
const half = [
    [0, 38.3], [1.15, 39.98], [2.98, 41.97], [5.28, 43.65], [7.49, 44.72], [12, 45.55], [16.9, 44.57],
    [20.18, 42.74], [22.63, 39.98], [24.16, 37.23], [24.77, 34.63], [25, 32.19], [24.85, 29.74], [24.31, 26.22],
    [23.32, 23.47], [22.02, 20.87], [19.88, 17.97], [17.2, 15.21], [14.22, 12.46], [11.01, 9.71], [7.87, 6.96],
    [4.82, 4.2], [0, 0],
]
const tracedHeart = {
  ...require('./products/keyHeart.json'), id: 'tracedHeart', size: [50, 45.5, 2], opening: [50, 45.6], hole: [35.8, 3],
  outline: [...half, ...half.slice(1, -1).reverse().map(([x, y]) => [-x, y])],
}
{
  // The built edge follows the photo within 0.5 mm, also at 20 mm, where no point was traced.
  const { geometry, position: at } = buildProduct(tracedHeart, 1).children[4], { position } = geometry.attributes
  const edge = Array.from({ length: position.count }, (_, i) => [position.getX(i), position.getY(i) + at.y, position.getZ(i)])
    .filter(([, , z]) => z > 0)
  const widthAt = y => {
    const xs = edge.slice(1).flatMap(([x1, y1], i) => {
      const [x0, y0] = edge[i]
      return (y0 - y) * (y1 - y) < 0 ? [x0 + (x1 - x0) * (y - y0) / (y1 - y0)] : []
    })
    return Math.max(...xs) - Math.min(...xs)
  }
  const near = (value, mm, what) => assert(Math.abs(value - mm) < .5, what + ' ' + value)
  near(widthAt(20), 42.8, 'width at 20 mm')
  near(Math.max(...edge.filter(([x]) => Math.abs(x) < .01).map(([, y]) => y)), 38.2, 'notch')
  near(edge.reduce((a, b) => b[0] > a[0] ? b : a)[1], 32.2, 'widest place')
  near(Math.min(...edge.map(([, y]) => y)), 0, 'point')
}

for (const id of ['toteCotton', 'toteCanvas', 'keyMotel', 'keyHeart', 'keyRound', 'tracedHeart']) {
  const spec = id === 'tracedHeart' ? tracedHeart : require('./products/' + id + '.json')
  const meshes = buildProduct(spec, 1).children
  const [w, h] = spec.opening
  const y = spec.printY ?? spec.size[1] / 2
  const ray = (x, y, s) => new T.Raycaster(new T.Vector3(x, y, s * 200), new T.Vector3(0, 0, -s))
  for (const side of [1, -1]) {
    const slot = side === 1 ? 0 : 4
    const face = meshes.find(m => m.material.slot === slot)
    assert(face.geometry.attributes.uv.array.every(n => n >= -1e-5 && n <= 1.00001), id)
    for (const u of [.36, .63]) {
      const point = face.geometry.userData.surface?.(u, .52) || new T.Vector3(side * w * (u - .5), y + h * .02)
      const hit = ray(point.x, point.y, side).intersectObjects(meshes)[0]
      assert.equal(hit.object.material.slot, slot, id)
      assert(Math.abs(hit.uv.x - u) < .001 && Math.abs(hit.uv.y - .52) < .001, id)
    }
    if (spec.hole) {
      const [eye, diameter] = spec.hole
      assert.equal(ray(.33 * diameter, eye, side).intersectObjects(meshes).length, 0, id)
    }
  }
}

// Clothes: the artwork lies on the chest only, unmirrored and close to its true size, and the mesh stays light.
for (const id of ['teeClassic', 'polo', 'sweatshirt', 'hoodie', 'capSnapback']) {
  const spec = require('./products/' + id + '.json')
  const meshes = buildProduct(spec, 1).children
  assert(!meshes.some(m => m.material.slot === 4), id)
  for (const { geometry } of meshes) for (const name of ['position', 'normal', 'uv'])
    assert(geometry.attributes[name].array.every(Number.isFinite), id)
  const face = meshes.find(m => m.material.slot === 0), { position: p, uv } = face.geometry.attributes, index = face.geometry.index.array
  assert(uv.array.every(n => n >= -1e-4 && n <= 1.0001), id)
  const [w, h] = spec.opening, at = n => [uv.getX(n) * w, uv.getY(n) * h], xyz = n => new T.Vector3().fromBufferAttribute(p, n)
  let flat = 0, worn = 0
  for (let i = 0; i < index.length; i += 3) {
    const [a, b, c] = index.slice(i, i + 3), [ka, kb, kc] = [a, b, c].map(at), [pa, pb, pc] = [a, b, c].map(xyz)
    const area = ((kb[0] - ka[0]) * (kc[1] - ka[1]) - (kc[0] - ka[0]) * (kb[1] - ka[1])) / 2
    assert(area > -1e-3, id + ' mirrored')
    flat += area
    worn += pb.sub(pa).cross(pc.sub(pa)).length() / 2
  }
  assert(Math.abs(flat / (w * h) - 1) < .02, id + ' covered ' + flat / (w * h))
  assert(Math.abs(worn / flat - 1) < .03, id + ' stretched ' + worn / flat)
  const length = line => Array.from({ length: 41 }, (_, i) => line(i / 40)).reduce((sum, q, i, all) => i ? sum + q.distanceTo(all[i - 1]) : 0, 0)
  for (const at of [.1, .5, .9]) {
    const across = length(t => face.geometry.userData.surface(t, at)) / w, along = length(t => face.geometry.userData.surface(at, t)) / h
    assert(Math.abs(across - 1) < .07 && Math.abs(along - 1) < .03, id + ' proportions ' + across + ' ' + along)
  }
  for (const u of [.25, .75]) for (const v of [.3, .6]) {
    const point = face.geometry.userData.surface(u, v)
    const hit = new T.Raycaster(new T.Vector3(point.x, point.y, 900), new T.Vector3(0, 0, -1)).intersectObjects(meshes)[0]
    assert.equal(hit.object.material.slot, 0, id)
    assert(Math.abs(hit.uv.x - u) < .02 && Math.abs(hit.uv.y - v) < .02, id + ' ' + hit.uv.toArray())
  }
  assert(fs.statSync('models/' + id + '.glb').size < 1700 * 1024, id)
}

// A display, a watch, signs: stated size, light closed parts turned outwards, artwork at its true width on every printed side.
for (const [id, box, look] of [
  ['monitor27', [623, 478, 168], [[0, 300, 1, 0], [0, 300, -1, 1]]],
  ['signRound', [700.6, 601.2, 80], [[60, 400, 1, 0], [-60, 400, -1, 0]]],
  ['shopFront', [5400, 3560, 780], [[60, 3130, 1, 0], [1000, 1500, 1, 8], [0, 1500, -1, 1]]],
  ['watch46', [42.6, 77.2, 58.6], [[0, 38.8, 1, 0], [0, 38.8, -1, 3]]],
  ['aBoard', [638.4, 1099.7, 798.1], [[0, 700, 1, 0], [0, 700, -1, 0]]],
  ['rollUp', [867.6, 2116, 300], [[100, 1200, 1, 0], [100, 1200, -1, 1]]],
  ['capSnapback', [178.1, 125.5, 255.9], [[8, 55, 1, 0], [20, 80, -1, 3]]],
]) {
  const spec = require('./products/' + id + '.json'), group = buildProduct(spec, 1), meshes = group.children
  group.updateMatrixWorld(true)
  const bounds = new T.Box3().setFromObject(group), size = bounds.getSize(new T.Vector3()).toArray()
  size.forEach((mm, i) => assert(Math.abs(mm - box[i]) < .5, id + ' ' + size))
  assert(bounds.min.y > -.01, id + ' is below the ground')
  let triangles = 0
  for (const { geometry, material } of meshes) {
    const { position: p, normal: n } = geometry.attributes, index = geometry.index?.array || Array.from({ length: p.count }, (_, i) => i), middle = new T.Box3().setFromBufferAttribute(p).getCenter(new T.Vector3())
    triangles += index.length / 3
    for (const name of ['position', 'normal', 'uv']) assert(geometry.attributes[name].array.every(Number.isFinite), id)
    for (let i = 0; i < n.count; i++) assert(Math.hypot(n.getX(i), n.getY(i), n.getZ(i)) > .3, id + ' has no normal')
    let volume = 0
    const at = i => new T.Vector3().fromBufferAttribute(p, i).sub(middle)
    for (let i = 0; i < index.length; i += 3) volume += at(index[i]).dot(at(index[i + 1]).cross(at(index[i + 2]))) / 6
    // The back of the bent banner and the picture behind the shop window are single sheets and have no inside.
    assert(volume > -.01 || id === 'rollUp' && index.length === 1536 || id === 'shopFront' && material.slot === 9, id + ' is inside out ' + material.slot + ' ' + volume)
  }
  assert(triangles < 16000, id + ' ' + triangles)
  const hit = (x, y, side) => new T.Raycaster(new T.Vector3(x, y, side * 1000), new T.Vector3(0, 0, -side)).intersectObjects(meshes)[0]
  for (const [x, y, side, slot] of look) {
    const [left, right] = [-5, 5].map(d => hit(x + d * side, y, side))
    assert.equal(left.object.material.slot, slot, id)
    if (slot) continue
    const width = (right.uv.x - left.uv.x) * spec.opening[0]
    assert(Math.abs(width - 10) < .1 && Math.abs(right.uv.y - left.uv.y) < .001, id + ' ' + width)
  }
}

// Folded packs: stated size, closed normals and artwork that lies where the print area says, front and back.
for (const id of ['packPillow', 'packHex', 'packGable', 'packTetra', 'packMilk', 'packSlope', 'packPouch', 'pouchSpout']) {
  const spec = require('./products/' + id + '.json')
  const group = buildProduct(spec, 1), meshes = group.children
  const size = new T.Box3().setFromObject(group).getSize(new T.Vector3()).toArray()
  size.forEach((mm, i) => assert(Math.abs(mm - spec.size[i]) < 1.5, id + ' ' + size))
  for (const { geometry } of meshes) for (const name of ['position', 'normal', 'uv'])
    assert(geometry.attributes[name].array.every(Number.isFinite), id)
  for (const slot of [0, 4]) {
    const face = meshes.find(m => m.material.slot === slot)
    assert(face.geometry.attributes.uv.array.every(n => n >= -1e-4 && n <= 1.0001), id)
    // The tetrahedron has its ridge at the back: a front point has no twin there.
    if (id === 'packTetra' && slot === 4) continue
    // Seen from its own side, the artwork runs left to right at its true width.
    const side = slot ? -1 : 1, y = spec.size[1] * .4
    const [left, right] = [-10, 10].map(x => {
      const hit = new T.Raycaster(new T.Vector3(x * side, y, side * 500), new T.Vector3(0, 0, -side)).intersectObjects(meshes)[0]
      assert.equal(hit.object.material.slot, slot, id)
      return hit.uv
    })
    const width = (right.x - left.x) * spec.opening[0]
    assert(Math.abs(width - 20) < 1.5 && Math.abs(right.y - left.y) < .005, id + ' ' + width)
  }
}

// Stationery: stated size, light mesh, artwork that reads left to right at its true width.
for (const [id, box, look] of [
  ['bagPaper', [240, 438.8, 102.1], [[0, 160, 1, 0], [0, 160, -1, 4]]],
  ['envelopeDL', [220, 110, 0.9], [[0, 50, 1, 0], [0, 40, -1, 3], [0, 98, -1, 1]]],
  ['brochureOpen', [297, 210, 8.3], [[80, 100, 1, 0], [-80, 100, 1, 0], [80, 100, -1, 2]]],
  ['lanyardHook', [142.5, 466, 21.8], []],
  ['stickerRound', [59.1, 59.1, 13], [[-10, 25, 1, 0], [-10, 25, -1, 1]]],
  ['stickerSquare', [63.7, 63.7, 10.1], [[-10, 25, 1, 0], [-10, 25, -1, 1]]],
  ['stickerOval', [63.2, 38.3, 6.1], [[-10, 15, 1, 0], [-10, 15, -1, 1]]],
  ['stickerScallop', [63.5, 62.4, 9.1], [[-10, 25, 1, 0], [-10, 25, -1, 1]]],
  ['stickerCloud', [76.1, 73.9, 10.9], [[-10, 25, 1, 0], [-10, 25, -1, 1]]],
  ['stickerPlaque', [63.7, 76.4, 10.6], [[-10, 25, 1, 0], [-10, 25, -1, 1]]],
  ['stickerSeal', [50.8, 50.9, 7.1], [[-10, 20, 1, 0], [-10, 20, -1, 1]]],
  ['bagCosmetic', [175, 142.7, 66.2], [[0, 50, 1, 0], [0, 50, -1, 3]]],
  ['bagSlider', [200, 180, 16], [[0, 50, 1, 0], [0, 50, -1, 3]]],
  ['bagCoffee', [125.6, 191.6, 65.9], [[0, 50, 1, 0], [0, 50, -1, 4]]],
  ['pouchFlat', [141.1, 217.6, 63], [[20, 60, 1, 0], [-68, 140, 1, 0], [0, 60, -1, 4]]],
  ['magazineOpen', [420, 297, 11], [[100, 150, 1, 0], [-100, 150, 1, 0]]],
  ['posterFrame', [520, 720, 30], [[0, 360, 1, 0], [-200, 100, 1, 0], [0, 715, 1, 1]]],
  ['posterFrameMat', [520, 720, 30], [[0, 360, 1, 0], [0, 80, 1, 1], [0, 715, 1, 2]]],
  ['swingTag', [50.2, 171.6, 3.8], [[0, 40, 1, 0], [0, 40, -1, 3]]],
  ['envelopeA7', [184.15, 133.35, .9], [[0, 60, 1, 0], [0, 40, -1, 3], [0, 120, -1, 1]]],
  ['plasticCard', [85.6, 53.98, .8], [[0, 27, 1, 0], [0, 27, -1, 3]]],
  ['plasticCardChip', [85.6, 53.98, .8], [[15, 15, 1, 0], [0, 27, -1, 3]]],
  ['boxPizza', [336, 334.5, 43], []],
]) {
  const spec = require('./products/' + id + '.json'), group = buildProduct(spec, 1), meshes = group.children
  group.updateMatrixWorld(true)
  const bounds = new T.Box3().setFromObject(group), size = bounds.getSize(new T.Vector3()).toArray()
  size.forEach((mm, i) => assert(Math.abs(mm - box[i]) < 1, id + ' ' + size))
  assert(bounds.min.y > -.2 && (['box', 'block'].includes(spec.shape) || bounds.min.z > -.01), id + ' is below the ground')
  let triangles = 0
  for (const { geometry } of meshes) {
    triangles += (geometry.index || geometry.attributes.position).count / 3
    for (const name of ['position', 'normal', 'uv']) assert(geometry.attributes[name].array.every(Number.isFinite), id)
    const n = geometry.attributes.normal
    for (let i = 0; i < n.count; i++) assert(Math.hypot(n.getX(i), n.getY(i), n.getZ(i)) > .3, id + ' has no normal')
  }
  assert(triangles < 16000, id + ' ' + triangles)
  const hit = (x, y, side) => new T.Raycaster(new T.Vector3(x, y, side * 500), new T.Vector3(0, 0, -side)).intersectObjects(meshes)[0]
  for (const [x, y, side, slot] of look) {
    const [left, right] = [-5, 5].map(d => hit(x + d * side, y, side))
    assert.equal(left.object.material.slot, slot, id)
    if (slot % 4) continue
    const width = (right.uv.x - left.uv.x) * spec.opening[0]
    assert(Math.abs(width - 10) < .3 && Math.abs(right.uv.y - left.uv.y) < .005, id + ' ' + width)
  }
}
// The whole lid of the pizza box is one print area.
{
  const box = buildProduct(require('./products/boxPizza.json'), 1), at = x => new T.Raycaster(new T.Vector3(x, 170, 500), new T.Vector3(0, 0, -1)).intersectObjects(box.children)[0]
  box.updateMatrixWorld(true)
  const [left, right] = [-5, 5].map(at)
  assert(Math.abs((right.uv.x - left.uv.x) * 336 - 10) < .3 && Math.abs(right.uv.y - left.uv.y) < .005, 'boxPizza print')
}
// The bag is closed at the bottom and open at the top.
{
  const bag = buildProduct(require('./products/bagPaper.json'), 1).children, down = new T.Vector3(0, -1, 0)
  for (const [x, z] of [[0, 0], [80, 30], [-80, -30], [100, 0]])
    assert(Math.abs(new T.Raycaster(new T.Vector3(x, 500, z), down).intersectObjects(bag)[0].point.y) < 1.5, 'open bottom')
}
// On both sides of the lanyard the artwork stays upright, and the hook takes the loop of the event badge.
{
  const spec = require('./products/lanyardHook.json'), strap = buildProduct(spec, 1).children
  for (const s of [1, -1]) {
    const at = (x, y) => new T.Raycaster(new T.Vector3(x, y, 500), new T.Vector3(0, 0, -1)).intersectObjects(strap)[0]
    const x = s * 34, low = at(x, 240), high = at(x, 244), next = at(x + 3, 240)
    assert.equal(low.object.material.slot, 0)
    assert(high.uv.y > low.uv.y && next.uv.x > low.uv.x, 'lanyard side ' + s)
  }
  const { wire } = spec.hook, badge = buildProduct(require('./products/badgeEvent.json'), 1).children, p = new T.Vector3()
  const lift = 138 - wire, back = -.8 - spec.strap.z
  // The wire at the bottom of the hook passes through the hole of the loop and touches nothing.
  for (const { geometry } of badge) for (let i = 0, q = geometry.attributes.position; i < q.count; i++) {
    p.fromBufferAttribute(q, i)
    if (Math.abs(p.x) < 3) assert(Math.hypot(p.y - lift - wire, p.z - back - spec.strap.z) > wire, 'the badge enters the hook')
  }
}

// Droppers: the tube hangs inside the glass, clear of the wall and the base.
for (const id of ['dropperRound', 'dropperHeavy']) {
  const spec = require('./products/' + id + '.json')
  const radius = Math.max(...spec.profile.map(([r]) => r)), group = buildProduct(spec, 1)
  group.updateMatrixWorld(true)
  const inside = group.children.map(m => new T.Box3().setFromObject(m)).filter(({ min, max }) =>
    max.x < radius - spec.wall && min.y > spec.base && min.y < spec.print[1] / 2)
  assert(inside.length, id + ' has no tube')
}

// Enamel mug: seen from above, the inside runs from the wall to the top of the rim without a step or a groove.
{
  const spec = require('./products/mugCamp.json'), group = buildProduct(spec, 1), [R, H] = spec.profile.at(-1)
  group.updateMatrixWorld(true)
  const size = new T.Box3().setFromObject(group).getSize(new T.Vector3())
  assert(Math.abs(size.z - 98) < .1 && Math.abs(size.y - 89) < .01, 'mugCamp ' + size.toArray())
  const inside = y => R - new T.Raycaster(new T.Vector3(0, y, 0), new T.Vector3(0, 0, 1)).intersectObjects(group.children)[0].distance
  let last = inside(H - .02)
  for (let y = H - .25; y > H - 20; y -= .25) {
    const now = inside(y)
    assert(now >= last - 1e-3, 'mugCamp has a groove inside at ' + y)
    last = now
  }
  assert(Math.abs(last - (R - 43.5)) < .1, 'mugCamp wall ' + last)
}

// Bottles with hardware: stated size, true-width artwork, a smooth wall, hardware clear of the body.
for (const [id, size] of [['flaskStrainer', [79, 195]], ['flaskCord', [72, 268]], ['flaskHook', [73, 250]], ['jarGlass', [85.6, 85]]]) {
  const spec = require('./products/' + id + '.json'), group = buildProduct(spec, 1), meshes = group.children
  group.updateMatrixWorld(true)
  let triangles = 0
  for (const { geometry } of meshes) {
    triangles += geometry.index.count / 3
    for (const name of ['position', 'normal', 'uv']) assert(geometry.attributes[name].array.every(Number.isFinite), id)
    const n = geometry.attributes.normal
    for (let i = 0; i < n.count; i++) assert(Math.hypot(n.getX(i), n.getY(i), n.getZ(i)) > .3, id + ' has no normal')
  }
  assert(triangles < 32000, id + ' ' + triangles)
  const box = new T.Box3().setFromObject(group)
  assert(Math.abs(box.min.y) < .01 && Math.abs(box.max.y - size[1]) < 1, id + ' ' + box.max.y)
  assert.equal(2 * Math.max(...spec.profile.map(([r]) => r)), size[0], id)
  // From the front and from the back the artwork reads left to right at its true width.
  const y = (spec.print[0] + spec.print[1]) / 2, around = Math.PI * size[0]
  for (const side of [1, -1]) {
    const [left, right] = [-5, 5].map(x => {
      const hit = new T.Raycaster(new T.Vector3(x * side, y, side * 500), new T.Vector3(0, 0, -side)).intersectObjects(meshes)[0]
      assert.equal(hit.object.material.slot, 0, id)
      return hit
    })
    const width = ((right.uv.x - left.uv.x + 1.5) % 1 - .5) * around
    const angle = 2 * Math.asin(5 / Math.hypot(left.point.x, left.point.z))
    assert(Math.abs(width - angle * size[0] / 2) < .1 && Math.abs(right.uv.y - left.uv.y) < .001, id + ' ' + side + ' ' + width)
  }
  // The printed wall is smooth all the way around: nothing breaks a logo.
  const radii = [], point = new T.Vector3()
  for (const m of meshes.filter(m => m.material.slot === 0)) for (let i = 0, p = m.geometry.attributes.position; i < p.count; i++) {
    point.fromBufferAttribute(p, i)
    if (Math.abs(point.y - y) < 60) radii.push(Math.hypot(point.x, point.z))
  }
  assert(radii.every(r => Math.abs(r - size[0] / 2) < .2), id + ' has a dent in the printed wall')
  // The outer radius of the bottle at a height; nothing swept may enter the body.
  const radius = y => { const q = spec.profile, i = q.findIndex(p => p[1] >= y), [a, b] = [q[i - 1], q[i]]
    return a[0] + (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) }
  for (const part of spec.sweeps || []) {
    const p = sweep(1, part).attributes.position
    for (let i = 0; i < p.count; i++) if (p.getY(i) > 0 && p.getY(i) < spec.profile.at(-1)[1] - 8)
      assert(Math.hypot(p.getX(i), p.getZ(i)) > radius(p.getY(i)), id + ' enters the body at ' + p.getY(i))
  }
}

// Soft and translucent products: stated size, light meshes, a known thickness and artwork that reads at its true width.
for (const [id, box, back] of [
  ['gummy', [20.25, 20.25, 11], true], ['soapBar', [80, 60, 25], true], ['lollipop', [50, 120, 8], true],
  ['budsCase', [74, 54.9, 21.8], true], ['keyBarrel', [38.1, 92.9, 5.5], true], ['keyDisc', [50.8, 93.5, 5.5], true],
  ['keyHouse', [54.9, 80, 5.5], true], ['wristband', [64.3, 12, 64.3], false], ['creamTube', [55, 132.3, 35.8], false],
  ['creamJar', [55.4, 50.1, 55.4], false], ['pumpBottle', [56.4, 194.9, 47.8], false], ['balmStick', [32.4, 108, 32.4], false],
]) {
  const spec = require('./products/' + id + '.json'), group = buildProduct(spec, 1), meshes = group.children
  group.updateMatrixWorld(true)
  const bounds = new T.Box3().setFromObject(group), size = bounds.getSize(new T.Vector3()).toArray()
  size.forEach((mm, i) => assert(Math.abs(mm - box[i]) < 1, id + ' ' + size))
  assert(Math.abs(bounds.min.y) < .1, id + ' does not stand on the ground: ' + bounds.min.y)
  assert([spec.polymer].flat().some(mm => mm > 0), id + ' has no thickness')
  let triangles = 0
  for (const { geometry } of meshes) {
    triangles += (geometry.index || geometry.attributes.position).count / 3
    for (const name of ['position', 'normal', 'uv']) assert(geometry.attributes[name].array.every(Number.isFinite), id)
    const n = geometry.attributes.normal
    for (let i = 0; i < n.count; i++) assert(Math.hypot(n.getX(i), n.getY(i), n.getZ(i)) > .3, id + ' has no normal')
  }
  assert(triangles < 16000, id + ' ' + triangles)
  const y = spec.printY ?? (spec.print ? (spec.print[0] + spec.print[1]) / 2 : spec.size[1] / 2)
  for (const side of back ? [1, -1] : [1]) {
    const [left, right] = [-3, 3].map(x => new T.Raycaster(new T.Vector3(x * side, y, side * 500), new T.Vector3(0, 0, -side)).intersectObjects(meshes)[0])
    assert.equal(left.object.material.slot, side > 0 ? 0 : 4, id)
    // Round bodies count the artwork along the circle.
    const r = Math.hypot(left.point.x, left.point.z), arc = spec.profile || spec.shape === 'band'
    const mm = arc ? 2 * r * Math.asin(3 / r) : 6, around = arc ? 2 * Math.PI * r : spec.opening[0]
    const width = ((right.uv.x - left.uv.x + 1.5) % 1 - .5) * around
    assert(Math.abs(width - mm) < .35 && Math.abs(right.uv.y - left.uv.y) < .005, id + ' ' + side + ' ' + width)
    const higher = new T.Raycaster(new T.Vector3(0, y + 2, side * 500), new T.Vector3(0, 0, -side)).intersectObjects(meshes)[0]
    assert(higher.uv.y > left.uv.y, id + ' is upside down')
  }
}

// The faces of soft keyrings cover the outline once, without a gap or an overlap.
for (const id of ['keyBarrel', 'keyDisc', 'keyHouse']) {
  const face = buildProduct(require('./products/' + id + '.json'), 1).children.find(m => m.material.slot === 0).geometry
  const at = face.attributes.position, index = face.index.array, uses = new Map()
  let area = 0, edge = 0
  for (let i = 0; i < index.length; i += 3) {
    const [a, b, c] = [0, 1, 2].map(j => index[i + j])
    const twice = (at.getX(b) - at.getX(a)) * (at.getY(c) - at.getY(a)) - (at.getY(b) - at.getY(a)) * (at.getX(c) - at.getX(a))
    assert(twice > -1e-6, id + ' has a folded face')
    area += twice / 2
    for (const [p, q] of [[a, b], [b, c], [c, a]]) uses.set(p + ' ' + q, 1)
  }
  for (const key of uses.keys()) {
    const [p, q] = key.split(' ').map(Number)
    if (!uses.has(q + ' ' + p)) edge += (at.getX(p) * at.getY(q) - at.getX(q) * at.getY(p)) / 2
  }
  // The soft edge takes a narrow border off the traced outline.
  const {outline} = require('./products/' + id + '.json')
  const traced = Math.abs(outline.reduce((n, [x, y], i) => { const [u, v] = outline[(i + 1) % outline.length]; return n + (x * v - u * y) / 2 }, 0))
  assert(Math.abs(area - edge) < .01 && area > .9 * traced && area < traced, id + ' ' + area + ' ' + edge + ' ' + traced)
}

// The camera pill is detached from the rim and survives replacing the artwork.
for (const id of ['phone18Pro','phone17','phonePixel11','tabletAir','tabletPro13']) {
  const spec = require('./products/' + id + '.json')
  const model = buildProduct(spec, 1)
  const [w,h] = spec.size, [a,b] = spec.opening
  const hit = (x,y,s=1) => new T.Raycaster(new T.Vector3(x,y,s*200),new T.Vector3(0,0,-s))
    .intersectObjects(model.children)[0]
  const slot = h => (h.object.material[h.face.materialIndex] || h.object.material).slot
  // The border between the screen and the metal edge is black too.
  assert.equal(hit((a+w)/4-spec.edge.at(-1)[0]/2,h/2).object.material.renderSlot,10,id+' border')
  for (const u of [.1,.5,.9]) for (const v of [.1,.5,.9]) {
    const pt = hit((u-.5)*a,(v-.5)*b+h/2)
    assert.equal(slot(pt),0,id)
    assert(Math.hypot(pt.uv.x-u,pt.uv.y-v)<1e-6,id)
  }
  // Phones only: the front camera of a tablet is in the frame, outside the picture.
  if (spec.device==='phone') {
    const camera=h-spec.frontCamera[2], cutout=hit(-spec.frontCamera[0]/2+1.2,camera)
    assert.equal(slot(cutout),2,id)
    // The cutout does not take the color of the frame.
    assert.equal(cutout.object.material.renderSlot,10,id)
    assert.equal(slot(hit(0,h/2+b/2-.8)),0,id)
  }
  // The rear is described from its own top left corner, so X is reversed here.
  for (const [x,y,,,glass,eye] of spec.lenses) {
    if (eye) assert.equal(hit(w/2-x+.8*eye,h-y,-1).object.material.renderSlot,7,id)
    assert.equal(hit(w/2-x+(eye+glass)/2,h-y,-1).object.material.renderSlot,10,id+' lens')
  }
}

// A display has a film of glass right in front of the picture, with the same outline.
// The glass of a laptop with a glass border covers the border too: the whole lid inside its metal rim.
for (const id of ['phone18Pro','phone17','phonePixel11','tabletAir','tabletPro13',
  'laptopAir','laptopAir15','laptopPro14','laptopPro16','laptopSurface','laptopThinkPad','monitor27','watch46']) {
  const spec = require('./products/' + id + '.json'), meshes = buildProduct(spec, 1).children
  const [picture, glass] = [0, 8].map(slot => meshes.find(m => [m.material].flat().some(x => x.slot === slot)))
  const [a, b] = [picture, glass].map(m => new T.Box3().setFromObject(m))
  if (spec.device === 'laptop' && spec.glass) {
    for (const [axis, size] of [['x', spec.size[0]], ['y', spec.size[1]]]) {
      assert(Math.abs(b.max[axis] - b.min[axis] - (size - 2 * spec.glass)) < 1e-3, id + ' ' + axis)
      assert(b.min[axis] < a.min[axis] - 1 && b.max[axis] > a.max[axis] + 1, id + ' ' + axis)
    }
  } else assert(glass.geometry === picture.geometry, id)
  assert(!glass.layers.isEnabled(0), id)
  assert(b.max.z - a.max.z > .05 && b.max.z - a.max.z < .4 && glass.userData.lid === picture.userData.lid, id)
}
// Key labels: one flat rectangle per key, right above the cap, not mirrored.
for (const id of ['laptopAir','laptopAir15','laptopPro14','laptopPro16','laptopSurface','laptopThinkPad']) {
  const spec = require('./products/' + id + '.json'), group = buildProduct(spec, 1), sheet = group.children.at(-1)
  const { caps, box: [[left, right], [front, rear]], set } = sheet.userData.legends
  assert(sheet.material.slot === 9 && !sheet.layers.isEnabled(0) && !sheet.userData.lid, id)
  assert.equal(caps.length, keyLabels[set].length, id)
  const { position, uv } = sheet.geometry.attributes, top = sheet.position.y
  const other = group.children.filter(m => m !== sheet && !m.userData.lid)
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), y = -position.getZ(i)
    assert(Math.abs(uv.getX(i) - (x - left) / (right - left)) < 1e-4 && Math.abs(uv.getY(i) - (y - front) / (rear - front)) < 1e-4, id)
  }
  for (const [x, y] of caps) {
    const hit = new T.Raycaster(new T.Vector3(x + sheet.position.x, 60, sheet.position.z - y), new T.Vector3(0, -1, 0)).intersectObjects(other)[0]
    // On a wedge the labels lean together with the keys.
    const gap = top - (spec.wedge || 0) * (.5 - y / spec.size[1]) - hit.point.y
    assert(hit.object.material.slot === 2 && gap > .02 && gap < .1, id + ' ' + gap)
  }
  for (const label of keyLabels[set]) {
    const [name, word] = label.split(':')
    if (word !== undefined && label.length > 2 && !/^(Mode|PrtSc|Home|End|PgUp|PgDn)$/.test(name)) assert(keyIcons[name] || keyIcons[name.replace('Right', '')], id + ' ' + label)
  }
}
// The wedge laptop: thinner to the front, level at the bottom, and the closed lid lies along the slope without touching the keys.
{
  const spec = require('./products/laptopSurface.json'), group = buildProduct(spec, 1), [w, h, d] = spec.size
  const base = group.children.filter(m => !m.userData.lid), lid = group.children.filter(m => m.userData.lid)
  const deck = base.find(m => m.userData.shadowPart === 'deck'), rear = deck.position.z - h / 2
  const cast = (x, z, down, list) => new T.Raycaster(new T.Vector3(x, down ? 300 : -50, z), new T.Vector3(0, down ? -1 : 1, 0)).intersectObjects(list)[0].point.y
  const heights = [12, h - 12].map(z => cast(w / 2 - 6, rear + z, true, [deck]))
  assert(Math.abs(heights[0] - heights[1] - spec.wedge * (h - 24) / h) < .01, String(heights))
  const bottoms = [40, h - 40].map(z => cast(0, rear + z, false, [deck]))
  assert(bottoms.every(y => Math.abs(y - spec.foot) < .01), String(bottoms))
  // Close it the way the editor does.
  const [, py, pz] = group.userData.hinge, closed = new T.Group()
  for (const m of [...lid]) closed.add(m)
  closed.rotation.x = (90 + group.userData.lean) * Math.PI / 180
  const pivot = new T.Vector3(0, py, pz)
  closed.position.copy(pivot).sub(pivot.clone().applyQuaternion(closed.quaternion))
  closed.updateMatrixWorld(true)
  const box = new T.Box3().setFromObject(closed)
  assert(Math.abs(box.max.y - 17.5) < .1, 'closed height ' + box.max.y)
  for (const z of [30, 60, 110, 170, h - 6]) {
    const gap = cast(100, rear + z, false, closed.children) - cast(100, rear + z, true, base)
    assert(gap > .2 && gap < 2.2, z + ' gap ' + gap)
  }
  // The keys have a color of their own, the border of the screen stays black.
  const slots = list => new Set(list.map(m => m.material.renderSlot ?? m.material.slot))
  assert(slots(closed.children).has(10) && !slots(closed.children).has(2) && slots(base).has(2))
  for (const id of ['laptopAir', 'laptopPro14', 'laptopThinkPad']) {
    const other = buildProduct(require('./products/' + id + '.json'), 1)
    assert(other.userData.lean === undefined && other.children.every(m => m.material.renderSlot === undefined), id)
  }
}

// The sip opening of the takeaway cup stands above the flat top of its lid: level with it, the lid showed through.
{
  const parts = buildProduct(require('./products/cupLatte.json'), 1).children
  const top = slot => Math.max(...parts.filter(m => m.material.slot === slot).map(m => new T.Box3().setFromObject(m).max.y))
  const above = top(2) - top(1)
  assert(above > .08 && above < .2, 'sip opening above the lid ' + above)
}
