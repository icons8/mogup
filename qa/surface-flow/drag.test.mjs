// Artwork dragged over the edges of real models: it wraps, its frame changes the side once, and it comes back.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const read = f => readFileSync(new URL('../../'+f, import.meta.url), 'utf8')
const grab = (f, name) => read(f).match(new RegExp(`function ${name}[\\s\\S]*?\\n}`))[0]
const code = [
  ...['assets/geometry.js', 'assets/garments.js', 'assets/products.js', 'src/products.js'].map(read),
  grab('src/studio.js', 'printWindow'), grab('src/studio.js', 'printScale'), grab('src/studio.js', 'buildObject'),grab('src/surface-decals.js', 'canPlaceOnFace'),
  `const rad = Math.PI/180, tau = Math.PI*2, retiredModels = {}, formats = {}, models = []
  for (const [kind, p] of Object.entries(products)) if (p.size && p.size[2] != null) {
    const k = productScale(p)
    formats[kind] = [p.name, p.size[0]*k, p.size[1]*k, p.size[2]*k]
  }
  let obj = 0
  const flatModel = () => false, isDevice = () => false
  ${grab('src/print-finish.js', 'activeLayerFinish').split('\n')[0]}
  ${grab('src/surface-wrap.js', 'wrapPressConflict')}
  const dimensions = (o, k) => o.dims[k]
  function rotate(x, y, a) { const c = Math.cos(a), s = Math.sin(a); return {x: x*c-y*s, y: x*s+y*c} }`,
  read('src/surface-flow.js'),
  'return {products, buildObject,flowNet, flowHome, flowPieces, flowPatch, beginFlowDrag, moveFlowDrag, settleFlow, mapPoint, mapBack, models}',
].join('\n')
const L = Function('window', code)(globalThis)

function setup(kind, layer = {}) {
  const m = L.buildObject(kind)
  m.name = kind
  m.children.forEach(c => c.updateMatrix())
  m.updateMatrixWorld?.(true)
  const t = {x: 0, y: 560, sx: 1, sy: 1, angle: 17, flow: 1, ...layer}
  const o = m.item = {kind, logo: 'x', dims: {logo: [200, 120]}, layers: {logo: t}}
  L.models[0] = m
  const home = L.flowHome(m, o, 'logo')
  return {m, o, t, home, start: L.mapPoint(L.mapBack(home.map), t.x, t.y)}
}
function hitAt(side, x, y) {
  const f = side.tris[0]
  return {index: 0, child: f.child, faceId: f.face,
    localPoint: side.ex.clone().multiplyScalar(x).addScaledVector(side.ey, y).addScaledVector(side.n, side.off).toArray()}
}
// The pointer goes straight over the edge. Distances are counted from the edge.
function walker({m, o, t, home, start}, e) {
  const d = L.beginFlowDrag(m, o, 'logo', hitAt(home.side, start.x, start.y)), back = L.mapBack(e.map)
  const from = start.x*e.out.x+start.y*e.out.y-e.line
  return {d, from, to(past) {
    const x = start.x+e.out.x*(past-from), y = start.y+e.out.y*(past-from), q = L.mapPoint(back, x, y)
    L.moveFlowDrag(d, past > 0 ? hitAt(e.side, q.x, q.y) : hitAt(home.side, x, y))
    const w = L.mapPoint(L.mapBack(d.home.map), t.x, t.y), at = d.home.side === home.side ? w : L.mapPoint(e.map, w.x, w.y)
    return {side: d.home.side, off: Math.hypot(at.x-x, at.y-y)}
  }}
}
const reach = e => .6*Math.min(e.side.R-e.side.L, e.side.D-e.side.U)
// The built-in Box and Notebook are not in the catalogue.
const kinds = ['box', 'book', ...Object.keys(L.products).filter(k => ['box', 'book', 'folder'].includes(L.products[k].shape) &&
  !L.products[k].open && !['pillow', 'pouch', 'carrier', 'spread', 'magazine'].includes(L.products[k].style))]

test('Box and Notebook run over all four edges, the lid and its wall are one side', () => {
  for (const kind of ['box', 'book']) {
    const {m, home} = setup(kind), net = L.flowNet(m)
    assert.equal(home.side.edges.length, 4, kind)
    for (const e of home.side.edges) assert.ok(e.side.edges.some(b => b.side === home.side), `${kind}: no way back`)
    // Every one of them lies on the outside of the object.
    for (const s of [home.side, ...home.side.edges.map(e => e.side)]) for (const q of net.sides)
      for (const t of q.tris) for (const p of t.v) assert.ok(p.dot(s.n) < s.off+.013, `${kind}: side ${s.id} is inside`)
  }
  const {home} = setup('box')
  assert.ok(home.side.D-home.side.U > 3.5, 'from the bottom to the top of the lid')
})

test('the sheet over an edge steps off the paper right at the main artwork', () => {
  for (const kind of ['boxTuck', 'boxMailer', 'packHex']) {
    const {m} = setup(kind), net = L.flowNet(m), seam = [...net.printed].map(s => s.split(',').map(x => x/1e4))
    let steps = 0
    for (const side of net.sides) {
      const patch = L.flowPatch(m, side, false)
      if (!patch) continue
      const at = patch.geo.attributes.position, near = i => Math.min(...seam.map(s => Math.hypot(s[0]-at.getX(i), s[1]-at.getY(i), s[2]-at.getZ(i))))
      for (let n = 0; n < patch.indices.length; n += 3) {
        const gap = [0, 1, 2].map(k => near(patch.indices[n+k]))
        if (Math.min(...gap) > 1.5e-4) continue
        steps++
        assert.ok(Math.max(...gap) < 1.2e-3, `${kind}: a slope from the paper, ${gap}`)
      }
    }
    assert.ok(steps, kind)
  }
})
test('a lid folded from overlapping flaps takes no scraps of the artwork', () => {
  for (const kind of kinds) {
    // Whole sheets may lie close together, as in a folder. Slivers of one lid may not.
    const {m} = setup(kind), net = L.flowNet(m), most = Math.max(...net.sides.map(s => s.flat))
    const sides = net.sides.filter(s => s.edges.length && s.flat < most*.05)
    for (const a of sides) for (const b of sides) assert.ok(a === b || a.n.dot(b.n) < .9997 ||
      Math.abs(a.off-b.off) > net.scale*.01, `${kind}: sides ${a.id} and ${b.id} lie on each other`)
  }
  // Taller than the wall: the artwork goes around the corners, and the lid stays clean.
  const {m, o, t, home} = setup('packHex', {angle: 0}), height = home.side.D-home.side.U
  const c = L.mapPoint(home.map, (home.side.L+home.side.R)/2, (home.side.U+home.side.D)/2)
  const k = Math.hypot(home.map[2], home.map[3])*height/120*1.3
  Object.assign(t, {x: c.x, y: c.y, sx: k, sy: k})
  const reached = L.flowPieces(m, o, 'logo').list.map(p => p.side)
  assert.ok(reached.filter(s => Math.abs(s.n.y) < .1).length >= 3, 'the walls next to it are covered')
  assert.ok(!reached.some(s => s.n.y > .9), 'nothing on the flaps')
})

test('over every edge and back: no jump, one change of side each way, same place and size', () => {
  let edges = 0
  for (const kind of kinds) {
    const s = setup(kind), {m, o, t, home} = s, before = {...t}
    for (const e of home.side.edges) {
      const walk = walker(s, e), far = reach(e), steps = 40
      let side = home.side, changes = 0, pieces = 0
      for (let i = 0; i <= 2*steps; i++) {
        const now = walk.to(walk.from+(far-walk.from)*(i <= steps ? i : 2*steps-i)/steps)
        assert.ok(now.off < 1e-3, `${kind}: the artwork left the pointer by ${now.off}`)
        if (now.side !== side) changes++
        side = now.side
        pieces = Math.max(pieces, L.flowPieces(m, o, 'logo')?.list.length || 0)
      }
      L.settleFlow(walk.d)
      assert.equal(changes, 2, kind)
      assert.ok(pieces > 1, `${kind}: nothing on the next side`)
      for (const k of ['x', 'y', 'sx', 'sy', 'angle']) assert.ok(Math.abs(t[k]-before[k]) < 1e-3, `${kind} ${k}`)
      for (const k of Object.keys(t)) delete t[k]
      Object.assign(t, before)
      edges++
    }
  }
  assert.ok(edges >= 40, String(edges))
})
test('near the middle of a side the artwork stands in the middle, counted from the pointer, not at an edge', () => {
  let sides = 0
  for (const kind of kinds) {
    for (const i of [-1, ...setup(kind).home.side.edges.keys()]) {
      const s = setup(kind, {x: 150}), {m, o, t, home} = s, net = L.flowNet(m), e = home.side.edges[i]
      const d = L.beginFlowDrag(m, o, 'logo', hitAt(home.side, s.start.x, s.start.y))
      if (e) {
        // Over the edge first: half way out, then to the middle of the next side.
        const walk = walker(s, e)
        for (const k of [.5, 1]) walk.to(walk.from+(reach(e)-walk.from)*k)
        L.settleFlow(walk.d)
        Object.assign(d, walk.d)
      }
      const {side, map} = d.home, unit = 1/Math.hypot(map[0], map[1]), at = () => L.mapPoint(L.mapBack(d.home.map), t.x, t.y)
      const mid = (side.L+side.R)/2, y = (side.U+side.D)/2
      if (side.R-mid < 18.5*unit || d.side !== side) continue
      // Where the pointer holds the artwork, on this side.
      const now = at(), grip = L.mapPoint(L.mapBack(d.map), t.x+d.grab.x, t.y+d.grab.y)
      const go = (x, y, snap) => { L.moveFlowDrag(d, hitAt(side, x+grip.x-now.x, y+grip.y-now.y), undefined, snap); return at() }
      const slanted = side.edges.some(e => Math.abs(e.out.x) > .1 && Math.max(...[-9, 9].map(k => (mid+k*unit)*e.out.x))+y*e.out.y-e.line > -9*unit)
      if (slanted) continue
      for (const k of [30, 8.9, -8.9, 4, 0, 9.1, -9.1, 8, -30, 2, 30]) {
        const free = go(mid+k*unit, y, false)
        assert.ok(Math.abs(free.x-mid-k*unit) < 1e-6 && Math.abs(free.y-y) < 1e-6, `${kind}: Alt, ${k}`)
        const shown = go(mid+k*unit, y, true)
        assert.ok(Math.abs(shown.x-mid-(Math.abs(k) < 9 ? 0 : k*unit)) < unit && Math.abs(shown.y-y) < 1e-6, `${kind}: ${k} came to ${(shown.x-mid)/unit}`)
        if (Math.abs(k) < 9 && side.atlas && side === home.side) assert.equal(t.x, 0)
      }
      // Released in the middle, it stays in the middle.
      go(mid+5*unit, y, true)
      const {x} = t
      L.settleFlow(d)
      assert.equal(t.x, x, kind)
      // The same way across every side edge with and without the snap: the frame changes sides at the same step.
      if (!e) for (const over of side.edges.filter(e => Math.abs(e.out.x) > .9)) {
        const run = snap => {
          const s = setup(kind, {angle: 0}), d = L.beginFlowDrag(s.m, s.o, 'logo', hitAt(s.home.side, s.start.x, s.start.y)), seen = []
          const back = L.mapBack(over.map), from = s.start.x*over.out.x+s.start.y*over.out.y-over.line, to = Math.min(reach(over), net.scale*.05)
          for (let i = 0; i <= 60; i++) {
            const past = from+(to-from)*i/60, x = s.start.x+over.out.x*(past-from), y = s.start.y+over.out.y*(past-from), q = L.mapPoint(back, x, y)
            L.moveFlowDrag(d, past > 0 ? hitAt(over.side, q.x, q.y) : hitAt(s.home.side, x, y), undefined, snap)
            if (Math.abs(past) < 9*unit) seen.push([d.home.side === s.home.side, s.t.x, s.t.y])
          }
          return JSON.stringify(seen)
        }
        assert.equal(run(true), run(false), kind)
      }
      sides++
    }
  }
  assert.ok(sides >= 40, String(sides))
})
test('a hand trembling on the edge changes the side once', () => {
  const s = setup('boxTuck'), e = s.home.side.edges.find(e => Math.abs(e.out.x) > .9), walk = walker(s, e)
  let side = s.home.side, changes = 0
  const tremble = [-.004, .004, -.004, .004, -.004, .004], big = reach(e)
  for (const past of [walk.from/2, ...tremble, big, ...tremble]) {
    const now = walk.to(past*(Math.abs(past) === .004 ? big : 1))
    if (now.side !== side) changes++
    side = now.side
  }
  assert.ok(changes <= 1, String(changes))
})
test('released half way, the artwork stays on both sides and belongs to the one with the larger part', () => {
  for (const share of [-.2, .2]) {
    const s = setup('boxTuck', {angle: 0}), e = s.home.side.edges.find(e => Math.abs(e.out.x) > .9), walk = walker(s, e)
    const width = 200*Math.hypot(...L.mapBack(s.home.map).slice(0, 2))
    for (const past of [walk.from, walk.from/2, width*share]) walk.to(past)
    L.settleFlow(walk.d)
    const pieces = L.flowPieces(s.m, s.o, 'logo'), sides = new Set([pieces.home.side, ...pieces.list.map(p => p.side)])
    assert.ok(sides.has(s.home.side) && sides.has(e.side))
    assert.equal(pieces.home.side, share > 0 ? e.side : s.home.side)
  }
})
test('the pointer slips past the object: the centre stays on a side in view and returns under the pointer', () => {
  let drops = 0
  for (const kind of kinds) for (const [yaw, lift] of [[0, .07], [-.6, .4]]) {
    const s = setup(kind, {angle: 0}), {m, o, t, home} = s, before = {...t}, net = L.flowNet(m)
    const centre = home.side.ex.clone().multiplyScalar(s.start.x).addScaledVector(home.side.ey, s.start.y).addScaledVector(home.side.n, home.side.off)
    // The camera looks at the logo; up is whatever is up on its side.
    const up = home.side.ey.clone().negate(), side = home.side.ex
    const view = home.side.n.clone().addScaledVector(side, Math.tan(yaw)).addScaledVector(up, Math.tan(lift)).normalize()
    const eye = centre.clone().addScaledVector(view, net.scale*6)
    const right = up.clone().cross(view).normalize(), top = view.clone().cross(right)
    const tris = net.sides.flatMap(q => q.tris).map(f => {
      const [a, b, c] = f.v, ab = b.clone().sub(a), ac = c.clone().sub(a), from = eye.clone().sub(a), q = from.clone().cross(ab)
      return {f, n: ac.clone().cross(ab), u: ac.clone().cross(from), v: q, k: ac.dot(q)}
    })
    const look = (x, y) => {
      const aim = centre.clone().addScaledVector(right, x).addScaledVector(top, y).sub(eye).normalize()
      let face, near = Infinity
      for (const s of tris) {
        const det = aim.dot(s.n), u = aim.dot(s.u)/det, v = aim.dot(s.v)/det, k = s.k/det
        if (Math.abs(det) < 1e-12 || u < 0 || v < 0 || u+v > 1 || k < 0 || k >= near) continue
        near = k
        face = s.f
      }
      return [face && {index: 0, child: face.child, faceId: face.face, localPoint: eye.clone().addScaledVector(aim, near).toArray()}, {origin: eye, direction: aim}]
    }
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      let rim = 0
      for (let k = 0; k < net.scale*2; k += net.scale*.01) if (look(dx*k, dy*k)[0]) rim = k
      for (const miss of [.03, .12, .6]) {
        const d = L.beginFlowDrag(m, o, 'logo', ...look(0, 0)), go = k => L.moveFlowDrag(d, ...look(dx*k, dy*k)), where = `${kind} ${yaw} ${dx},${dy} ${miss}`
        go(rim*.5)
        const at = () => {
          const {side: q, map} = d.home, p = L.mapPoint(L.mapBack(map), t.x, t.y)
          return q.ex.clone().multiplyScalar(p.x).addScaledVector(q.ey, p.y).addScaledVector(q.n, q.off)
        }
        const inside = at()
        go(rim*.9)
        for (const k of [.3, .7, 1]) go(rim+net.scale*miss*k)
        go(rim*.5)
        // Close to an edge either of its two sides may hold the frame, within the margin.
        const away = at().distanceTo(inside)/net.scale
        assert.ok(away < .02, `${where}: ${away} from the pointer after coming back`)
        for (const k of [.3, .7, 1]) go(rim+net.scale*miss*k)
        L.settleFlow(d)
        const seen = eye.dot(d.home.side.n)-d.home.side.off
        assert.ok(seen > 0, `${where}: released on a side turned away`)
        for (const k of Object.keys(t)) delete t[k]
        Object.assign(t, before)
        drops++
      }
    }
  }
  assert.equal(drops, kinds.length*24)
})
test('a saved layer without the mark stays on its own face', () => {
  const s = setup('boxTuck', {x: 500})
  assert.ok(L.flowPieces(s.m, s.o, 'logo'))
  delete s.t.flow
  assert.equal(L.flowPieces(s.m, s.o, 'logo'), null)
})
test('a finish keeps the artwork on one side, plain ink lets it over the edge again', () => {
  const press = {v: 1, depth: 0, shoulder: .35, fill: 1, profile: 'solid'}
  const s = setup('boxTuck', {x: 500}), whole = L.flowPieces(s.m, s.o, 'logo').list.length
  const drag = () => L.beginFlowDrag(s.m, s.o, 'logo', hitAt(s.home.side, s.start.x, s.start.y))
  for (const real of [{depth: .25}, {depth: -.25}, {depth: -.25, profile: 'rim'}, {fill: .5}]) {
    s.t.press = {...press, ...real}
    assert.equal(L.flowPieces(s.m, s.o, 'logo'), null)
    assert.equal(drag(), undefined)
    // Ink chosen again, or the ink slider back at 100%: the record stays, but it no longer prints anything special.
    s.t.press = {...s.t.press, depth: 0, fill: 1}
    assert.equal(L.flowPieces(s.m, s.o, 'logo')?.list.length, whole)
    assert.ok(drag())
  }
})
test('text saved without an ink of its own takes the colour of the logo, as it always did', () => {
  const paint = Function('o', 'key', `const inks = {night: '#101820'}
    const printImage = () => null, blockText = () => {}, dimensions = () => [100, 40], layerFont = () => ''
    ${['printInk', 'printFont'].map(n => grab('src/studio.js', n)).join('\n')}
    ${read('src/studio.js').match(/const printRole = .*/)[0]}
    ${grab('src/studio.js', 'paintLayer')}
    const c = {fillText() { this.used = this.fillStyle }, measureText: () => ({width: 100}), scale() {}}
    paintLayer(c, o, key)
    return c.used`)
  const o = {ink: 'night', logo: 'mori', print1: 'Side words', layers: {logo: {}, print1: {}}}
  assert.equal(paint(o, 'print1'), '#101820')
  o.layers.print1.color = '#ff0000'
  assert.equal(paint(o, 'print1'), '#ff0000')
})
