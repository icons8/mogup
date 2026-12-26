const assert = require('node:assert/strict')
const fs = require('node:fs')
process.chdir(__dirname)
const { T, buildProduct, sweep, keyLabels, keyIcons } = Function(
  ['../assets/geometry.js', '../assets/garments.js', '../products.js'].map(f => fs.readFileSync(f, 'utf8')).join('\n') +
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
for (const id of ['teeClassic', 'polo', 'sweatshirt', 'hoodie']) {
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

// Folded packs: stated size, closed normals and artwork that lies where the print area says, front and back.
for (const id of ['packPillow', 'packHex', 'packGable', 'packTetra', 'packMilk', 'packSlope', 'packPouch']) {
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

// Droppers: the tube hangs inside the glass, clear of the wall and the base.
for (const id of ['dropperRound', 'dropperHeavy']) {
  const spec = require('./products/' + id + '.json')
  const radius = Math.max(...spec.profile.map(([r]) => r)), group = buildProduct(spec, 1)
  group.updateMatrixWorld(true)
  const inside = group.children.map(m => new T.Box3().setFromObject(m)).filter(({ min, max }) =>
    max.x < radius - spec.wall && min.y > spec.base && min.y < spec.print[1] / 2)
  assert(inside.length, id + ' has no tube')
}

// Bottles with hardware: stated size, true-width artwork, panels pressed in, hardware clear of the body.
for (const [id, size] of [['flaskStrainer', [79, 195]], ['flaskCord', [72, 268]], ['flaskHook', [73, 250]]]) {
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
    // A pressed panel lies closer to the axis, so the same angle covers less of it.
    const angle = 2 * Math.asin(5 / Math.hypot(left.point.x, left.point.z))
    assert(Math.abs(width - angle * size[0] / 2) < .1 && Math.abs(right.uv.y - left.uv.y) < .001, id + ' ' + side + ' ' + width)
    if (spec.panels) assert(Math.abs(Math.hypot(left.point.x, left.point.z) - size[0] / 2 + spec.panels.depth) < .05, id)
  }
  // The outer radius of the bottle at a height; nothing swept may enter the body.
  const radius = y => { const q = spec.profile, i = q.findIndex(p => p[1] >= y), [a, b] = [q[i - 1], q[i]]
    return a[0] + (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) }
  for (const part of spec.sweeps || []) {
    const p = sweep(1, part).attributes.position
    for (let i = 0; i < p.count; i++) if (p.getY(i) > 0 && p.getY(i) < spec.profile.at(-1)[1] - 8)
      assert(Math.hypot(p.getX(i), p.getZ(i)) > radius(p.getY(i)), id + ' enters the body at ' + p.getY(i))
  }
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
for (const id of ['phone18Pro','phone17','phonePixel11','tabletAir','tabletPro13',
  'laptopAir','laptopAir15','laptopPro14','laptopPro16','laptopThinkPad']) {
  const meshes = buildProduct(require('./products/' + id + '.json'), 1).children
  const [picture, glass] = [0, 8].map(slot => meshes.find(m => [m.material].flat().some(x => x.slot === slot)))
  const [a, b] = [picture, glass].map(m => new T.Box3().setFromObject(m))
  assert(glass.geometry === picture.geometry && !glass.layers.isEnabled(0), id)
  assert(b.max.z - a.max.z > .05 && b.max.z - a.max.z < .4 && glass.userData.lid === picture.userData.lid, id)
}
// Key labels: one flat rectangle per key, right above the cap, not mirrored.
for (const id of ['laptopAir','laptopAir15','laptopPro14','laptopPro16','laptopThinkPad']) {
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
    const gap = top - hit.point.y
    assert(hit.object.material.slot === 2 && gap > .02 && gap < .1, id + ' ' + gap)
  }
  for (const label of keyLabels[set]) {
    const [name, word] = label.split(':')
    if (word !== undefined && label.length > 2 && !/^(Mode|PrtSc)$/.test(name)) assert(keyIcons[name] || keyIcons[name.replace('Right', '')], id + ' ' + label)
  }
}
