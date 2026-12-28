// Artwork put on a flat part (a lid, a base, the deck of a laptop) stays there when the pointer leaves the part.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const read = f => readFileSync(new URL('../../'+f, import.meta.url), 'utf8')
const grab = (f, name) => read(f).match(new RegExp(`function ${name}\\([\\s\\S]*?\\n}`))[0]
const code = [
  ...['assets/geometry.js', 'assets/garments.js', 'assets/products.js', 'src/products.js'].map(read),
  ...['printWindow', 'printScale', 'printPeriod', 'printDelta', 'buildObject'].map(n => grab('src/studio.js', n)),
  ...['canPlaceOnFace', 'anchorPoint', 'anchorUV'].map(n => grab('src/surface-decals.js', n)),
  grab('src/editing.js', 'printPointer'), grab('src/editing.js', 'printMesh'), grab('src/editing.js', 'printedPoint'), grab('src/editing.js', 'surfaceWorld'),
  `const bound = (n, a, b) => Math.min(b, Math.max(a, n))
  const rad = Math.PI/180, tau = Math.PI*2, retiredModels = {}, formats = {}, models = []
  let obj = 0
  const flatModel = () => false, isDevice = o => !!products[o.kind]?.device
  const camera = new T.PerspectiveCamera(32, 1.25, .1, 100), photo = {clientWidth: 1000, clientHeight: 800}`,
  read('src/surface-flow.js'), read('src/surface-move.js'),
  'return {T, products, buildObject, printPointer, anchorPoint, anchorUV, carryPart, carryAnchor, partView, takesArtwork, holdOnPart, holdOnRound, surfaceWorld, printPeriod, printDelta, printWindow, camera, photo}',
].join('\n')
const L = Function('window', code)(globalThis), {T, camera, photo} = L

const screen = p => { const q = p.clone().project(camera); return {x: (1+q.x)*photo.clientWidth/2, y: (1-q.y)*photo.clientHeight/2} }
function look(elev, turn = 25) {
  const e = elev*Math.PI/180, a = turn*Math.PI/180
  camera.position.set(12*Math.cos(e)*Math.sin(a), 1.8+12*Math.sin(e), 12*Math.cos(e)*Math.cos(a))
  camera.lookAt(0, 1.8, 0)
  camera.updateMatrixWorld()
}
function build(kind) {
  const m = L.buildObject(kind), o = m.item = {kind, layers: {}}
  m.children.forEach(c => c.updateMatrix())
  m.updateMatrixWorld(true)
  return {m, o}
}
function pick(m, p) {
  const ray = new T.Raycaster()
  ray.setFromCamera({x: 2*p.x/photo.clientWidth-1, y: 1-2*p.y/photo.clientHeight}, camera)
  const hit = ray.intersectObjects([m], true)[0]
  if (!hit) return null
  const mat = Array.isArray(hit.object.material) ? hit.object.material[hit.face.materialIndex] : hit.object.material
  return {index: 0, child: m.children.indexOf(hit.object), slot: mat.slot, faceId: hit.faceIndex, localPoint: m.worldToLocal(hit.point.clone()).toArray()}
}
// The places on the screen where artwork would go to a flat part, one list for every part.
function landings(m, o) {
  const parts = new Map()
  m.children.forEach((child, i) => {
    const {index, attributes: {position}} = child.geometry, count = (index?.count ?? position.count)/3, flat = []
    for (let f = 0; f < count; f++) {
      const v = [0, 1, 2].map(j => new T.Vector3().fromBufferAttribute(position, index ? index.array[f*3+j] : f*3+j).applyMatrix4(child.matrix))
      const n = v[1].clone().sub(v[0]).cross(v[2].clone().sub(v[0])), size = n.length()
      if (Math.abs(n.y) > .95*size && n.dot(camera.position.clone().sub(v[0])) > 0) flat.push({size, at: v[0].add(v[1]).add(v[2]).divideScalar(3)})
    }
    const some = flat.sort((a, b) => b.size-a.size).filter((_, j) => j%Math.ceil(flat.length/12) === 0)
    for (const {at} of some) {
      const p = screen(at), hit = pick(m, p), to = hit && L.carryPart(m, o, hit)
      if (!to?.face) continue
      if (!parts.has(to.id)) parts.set(to.id, [])
      parts.get(to.id).push({p, hit})
    }
  })
  return parts
}
// The gesture after the artwork has landed. It was taken `grip` pixels away from its centre.
function land(m, spot, grip = [0, 0]) {
  const {p, hit} = spot, child = m.children[hit.child]
  const anchor = L.carryAnchor(m, hit, undefined, true), at = q => m.localToWorld(L.anchorPoint(anchor, q.x, q.y))
  const view = spot.view ||= L.partView(m, anchor), size = [view.half[0], view.half[0]*.3], n = new T.Vector3(...anchor.normal)
  anchor.origin = new T.Vector3(...anchor.origin).addScaledVector(n, view.lift).toArray()
  const flat = {origin: at({x: 0, y: 0}), across: at({x: 1, y: 0}).sub(at({x: 0, y: 0})), down: at({x: 0, y: 1}).sub(at({x: 0, y: 0}))}
  const a = L.printPointer(flat, {x: p.x-grip[0], y: p.y-grip[1]})
  const box = {...flat, origin: at(a)}, d = {box, p, view}
  // Whether a camera ray meets the artwork at this point: first the point of the part under it, then the ray to that point.
  const seen = q => {
    const [hit] = new T.Raycaster(at(q).addScaledVector(n, .3), n.clone().negate(), 0, .6).intersectObject(child, false)
    const on = hit && pick(m, screen(hit.point))
    return !!on && on.child === anchor.child && m.localToWorld(new T.Vector3(...on.localPoint)).distanceTo(hit.point) < .02
  }
  const shown = c => {
    let sum = 0
    for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) sum += seen({x: c.x+i*size[0]/5, y: c.y+j*size[1]/5})
    return sum/25
  }
  return {view, anchor, start: a, shown, to(now, snap) {
    const by = L.holdOnPart(d, m, {anchor, angle: 0}, a, now, size, snap), c = {x: a.x+by.x, y: a.y+by.y}
    return {c, px: screen(at(c)), pointer: L.printPointer(flat, now),
      frame: [-.4, -.2, 0, .2, .4].some(i => [-.4, -.2, 0, .2, .4].some(j => pick(m, screen(at({x: c.x+i*size[0], y: c.y+j*size[1]})))?.child === anchor.child))}
  }}
}
const kinds = ['can', 'bottle', 'cup', ...Object.keys(L.products)].filter(k => {
  const {m, o} = build(k)
  return m.children[0].geometry.userData.profile || o.kind.startsWith('laptop')
})

test('past every edge of every flat part most of the artwork stays in view', () => {
  let parts = 0, least = 1
  for (const kind of kinds) for (const elev of [12, 14, 18, 40, -30]) {
    look(elev)
    const {m, o} = build(kind)
    for (const [id, spots] of landings(m, o)) {
      const view = L.partView(m, L.carryAnchor(m, spots[0].hit, undefined, true))
      if (!L.takesArtwork(view, [view.half[0], view.half[0]*.3], 0)) continue
      // From these heights only a part that something hides needs a look.
      if ([14, 18].includes(elev) && view.part > .9) continue
      parts++
      const c = [0, 1].map(i => spots.reduce((s, q) => s+[q.p.x, q.p.y][i], 0)/spots.length)
      const spot = spots.reduce((s, q) => Math.hypot(q.p.x-c[0], q.p.y-c[1]) < Math.hypot(s.p.x-c[0], s.p.y-c[1]) ? q : s)
      for (let k = 0; k < 8; k++) {
        const grip = k%2 ? [20, -25] : [0, 0]
        const go = land(m, spot, grip), way = [Math.cos(k*Math.PI/4), Math.sin(k*Math.PI/4)]
        go.to({x: spot.p.x+way[0]*1500, y: spot.p.y+way[1]*1500})
        const now = go.to({x: spot.p.x+way[0]*3000, y: spot.p.y+way[1]*3000}), shown = go.shown(now.c)
        least = Math.min(least, shown)
        if (process.env.SHOW && (shown < .4 || !now.frame)) console.log(kind, id, elev, k, grip, shown, now.frame)
        else assert.ok(shown >= .33 && now.frame, `${kind} ${id} at ${elev}, way ${k}: only ${shown} of the artwork is in view`)
        // The pointer comes back: the artwork is where it was.
        const back = go.to(spot.p), again = go.to(spot.p)
        assert.ok(Math.hypot(back.c.x-again.c.x, back.c.y-again.c.y) < 1e-6, `${kind} ${id}`)
        if (go.shown(go.start) > .8) assert.ok(Math.hypot(back.c.x-go.start.x, back.c.y-go.start.y) < 1e-6, `${kind} ${id}`)
      }
    }
  }
  if (process.env.SHOW) console.log({parts, least})
  assert.ok(parts > 25, `only ${parts} parts seen`)
})

test('over the part the artwork follows the pointer exactly', () => {
  look(35)
  let exact = 0
  for (const kind of ['can', 'laptopAir']) {
    const {m, o} = build(kind)
    for (const spots of landings(m, o).values()) {
      const go = land(m, spots[0])
      for (const q of spots) {
        const now = go.to(q.p)
        if (go.view.has(now.pointer) && go.shown(now.pointer) > .6) assert.ok(++exact &&Math.hypot(now.px.x-q.p.x, now.px.y-q.p.y) < .01, kind)
      }
    }
  }
})

test('beside a round object the artwork stays at the outline, in view, and comes back under the pointer', () => {
  let walls = 0, exact = 0, least = 1
  for (const kind of kinds) for (const elev of [4, 25]) {
    look(elev)
    const {m} = build(kind), period = L.printPeriod(kind), area = L.printWindow(kind)
    if (!period || !m.children[0].geometry.userData.profile) continue
    const at = (x, y) => m.localToWorld(m.worldToLocal(L.surfaceWorld(m, x, y)))
    const eye = m.worldToLocal(camera.position.clone()), front = Math.atan2(eye.x, eye.z)*period/2/Math.PI
    const ray = p => { const r = new T.Raycaster(); r.setFromCamera({x: 2*p.x/photo.clientWidth-1, y: 1-2*p.y/photo.clientHeight}, camera); return r.ray }
    // The middle of the wall, taken a little away from the middle of the artwork.
    const from = {x: front+period*.03, y: area.top+area.height*.5}, p = screen(at(from.x, from.y))
    if (pick(m, p)?.slot !== 0) continue
    walls++
    // On the wall it counts the same place as the pointer does. The artwork is held so that no limit is reached.
    for (const [u, v] of [[-.2, 0], [-.15, .1], [-.05, -.1], [.1, .05], [.15, 0], [.2, -.05]]) {
      const to = {x: front+u*period, y: from.y+v*area.height}, q = screen(at(to.x, to.y)), hit = pick(m, q)
      if (hit?.slot !== 0 || at(to.x, to.y).distanceTo(m.localToWorld(new T.Vector3(...hit.localPoint))) > .05) continue
      const by = L.holdOnRound(m, {x: front-(to.x-from.x), y: 0}, from, ray(q))
      exact++
      assert.ok(Math.abs(L.printDelta(by.x-to.x+from.x, period)) < period*.02 && Math.abs(by.y-to.y+from.y) < area.height*.03, `${kind} ${elev} ${u} ${v}: ${by.x} ${by.y} ${to.x-from.x} ${to.y-from.y}`)
    }
    for (const way of [-1, 1]) {
      let rim = 0
      while (pick(m, {x: p.x+way*rim, y: p.y})) rim += 2
      const a = {x: front, y: from.y}, go = past => L.holdOnRound(m, a, from, ray({x: p.x+way*(rim+past), y: p.y})), first = go(2)
      for (const past of [2, 30, 200, 300]) {
        const by = go(past), x = a.x+by.x, turn = L.printDelta(x-front, period)/period*360
        assert.ok(turn*way > 40 && turn*way < 75, `${kind} ${elev} ${way} ${past}: ${turn} degrees`)
        assert.ok(Math.abs(by.x-first.x) < period*.01, `${kind}: it moves on beside the object`)
        // Artwork a quarter of the way round.
        let seen = 0
        for (let i = -5; i <= 5; i++) {
          const s = L.surfaceWorld(m, x+i/40*period, from.y), hit = pick(m, screen(s))
          if (hit && s.distanceTo(m.localToWorld(new T.Vector3(...hit.localPoint))) < .1) seen++
        }
        least = Math.min(least, seen/11)
        assert.ok(seen/11 > .5, `${kind} ${elev} ${way}: ${seen} of 11 in view`)
      }
      // Artwork most of the way round, taken near its end, does not jump to the other side.
      const wide = {x: front+way*period*.4, y: from.y}, by = L.holdOnRound(m, wide, from, ray({x: p.x+way*(rim+30), y: p.y}))
      assert.ok(L.printDelta(wide.x+by.x-front, period)*way > 0, `${kind}: it jumps to the other side`)
    }
  }
  if (process.env.SHOW) console.log({walls, exact, least})
  assert.ok(walls > 20 && exact > 80, `${walls} ${exact}`)
})

test('near the middle of a part the artwork stands in the middle, Alt keeps it under the pointer', () => {
  look(35)
  for (const kind of ['can', 'laptopAir']) {
    const {m, o} = build(kind)
    let caught = 0, free = 0
    for (const spots of landings(m, o).values()) {
      const go = land(m, spots[0]), x = c => L.anchorPoint(go.anchor, c.x, c.y).x/go.anchor.unit
      for (const {hit} of spots.slice(0, 4)) for (let i = -20; i <= 20; i += 2) {
        const [, y, z] = hit.localPoint, p = screen(m.localToWorld(new T.Vector3(0, y, z)))
        p.x += i
        const exact = go.to(p), snapped = go.to(p, true)
        if (!go.view.has(exact.pointer)) continue
        assert.ok(Math.abs(snapped.c.y-exact.c.y) < 1e-6, kind)
        if (Math.abs(x(exact.c)) < 9) { caught++; assert.ok(Math.abs(x(snapped.c)) < .01, `${kind} ${x(snapped.c)}`) }
        else { free++; assert.equal(snapped.c.x, exact.c.x, kind) }
      }
    }
    assert.ok(caught && free, `${kind}: ${caught} ${free}`)
  }
})

test('a tab, a cord, a handle and the rim of a mug take no artwork', () => {
  look(24)
  const seen = Object.fromEntries(kinds.map(kind => { const {m, o} = build(kind); return [kind, [...landings(m, o).keys()].join()] }))
  if (process.env.SHOW) console.log(seen)
  assert.equal(seen.can, 'end3')
  assert.equal(seen.laptopAir, 'deck')
  for (const kind of ['mugClassic', 'mugCamp', 'penMetal', 'penEntity']) assert.equal(seen[kind], '', kind)
})
