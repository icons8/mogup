// Artwork that reaches an edge continues on the next face. The faces of a rigid object are flat sides
// in a net: neighbouring sides share an edge, and one side unfolds over it into the plane of the other.
// A layer takes part when it carries flow:1. Layers saved without the mark stay cut at the edge.

// 2D affine maps, column order as in a canvas transform.
const mapPoint = (m, x, y) => ({x: m[0]*x+m[2]*y+m[4], y: m[1]*x+m[3]*y+m[5]})
const mapJoin = (m, n) => [m[0]*n[0]+m[2]*n[1], m[1]*n[0]+m[3]*n[1], m[0]*n[2]+m[2]*n[3], m[1]*n[2]+m[3]*n[3],
  m[0]*n[4]+m[2]*n[5]+m[4], m[1]*n[4]+m[3]*n[5]+m[5]]
function mapBack(m) {
  const d = m[0]*m[3]-m[1]*m[2]
  return [m[3]/d, -m[1]/d, -m[2]/d, m[0]/d, (m[2]*m[5]-m[3]*m[4])/d, (m[1]*m[4]-m[0]*m[5])/d]
}
function mapFrom(from, to) {
  // The map that takes three points to three other points.
  const basis = ([a, b, c]) => [b.x-a.x, b.y-a.y, c.x-a.x, c.y-a.y, a.x, a.y]
  return mapJoin(basis(to), mapBack(basis(from)))
}

const flowNets = new WeakMap()
function flowKind(o, layers = Object.values(o?.layers || {})) {
  if (o?.kind === 'box' || o?.kind === 'book') return true // The built-in ones are not in the catalogue.
  const spec = products[retiredModels[o?.kind] || o?.kind]
  // An envelope and a sticker are not one flat sheet to wrap artwork around.
  if (spec?.shape === 'card' && spec.board) return false
  // A card is flat for everything except the artwork a person wrapped around it.
  if (spec?.shape === 'card') return layers.some(t => t.along) && !sheetBent(o)
  // A pillow pack and a pouch are curved film without one flat side. The walls of a paper bag bulge and the pages of an open brochure rise to the spine.
  return !!spec && !spec.open && ['box', 'folder', 'book'].includes(spec.shape) && !['pillow', 'pouch', 'carrier', 'spread', 'magazine'].includes(spec.style)
}
// Sides of the model: {n, off, ex, ey, L, R, U, D, flat, tris, atlas, edges}. Only printable shells take part, not trims.
function flowNet(m, layers) {
  if (!m || !flowKind(m.item || {kind: m.name}, layers)) return null
  if (foldOf(m)) m = Object.assign(flatParts(m), {name: m.name})
  const card = products[retiredModels[m.name] || m.name]?.shape === 'card'
  // A stack of cards. The sheets of a new one repeat its top sheet.
  if (card && m.children.length > 1 && !paperStack(m.item)) return null
  const id = m.children[0]?.geometry
  if (flowNets.has(id)) return flowNets.get(id)
  const kind = m.name, window = printWindow(kind), sides = [], soft = [], owner = new Map()
  const box = new T.Box3()
  ;(card ? m.children.slice(0, 1) : m.children).forEach((child, c) => {
    const geo = child.geometry, {position, normal, uv} = geo?.attributes || {}
    if (!position || !normal || kind === 'box' && c === 2) return // The neck of the built-in box is under its lid.
    const P = Array.from({length: position.count}, (_, i) => new T.Vector3().fromBufferAttribute(position, i).applyMatrix4(child.matrix))
    const N = P.map((_, i) => new T.Vector3().fromBufferAttribute(normal, i)
      .divide(child.scale).applyQuaternion(child.quaternion).normalize())
    const count = geo.index?.count ?? position.count, at = i => geo.index ? geo.index.array[i] : i
    const groups = Array.isArray(child.material) ? geo.groups : [{start: 0, count}]
    for (const g of groups) {
      const material = Array.isArray(child.material) ? child.material[g.materialIndex] : child.material, slot = material?.slot
      if (![0, 3, 4, card ? 5 : 0].includes(slot) || material.renderSlot && material.renderSlot !== baseSlot) continue // The pages of the notebook lie inside its cover.
      for (let i = g.start; i < g.start+g.count; i += 3) {
        const ids = [at(i), at(i+1), at(i+2)], v = ids.map(j => P[j]), ns = ids.map(j => N[j])
        const cross = v[1].clone().sub(v[0]).cross(v[2].clone().sub(v[0])), area = cross.length()/2
        if (!(area > 1e-10)) continue
        const n = cross.divideScalar(area*2)
        if (n.dot(ns[0]) < 0) n.negate()
        v.forEach(p => box.expandByPoint(p))
        const tri = {child: c, face: i/3, slot, v, ns, n, area, uv: uv && ids.map(j => [uv.getX(j), uv.getY(j)])}
        if (ns.every(q => q.dot(n) > .9995)) {
          const off = n.dot(v[0])
          // The lid of the built-in box stands out over its wall by .011: one artwork spans both.
          const step = kind === 'box' ? .012 : 2e-3*Math.max(1, Math.abs(off))
          let side = sides.find(s => s.n.dot(n) > .9999 && Math.abs(s.off-off) < step)
          if (!side) sides.push(side = {n, off, tris: [], flat: 0})
          side.tris.push(tri)
          side.flat += area
        } else soft.push(tri)
      }
    }
  })
  const scale = box.getSize(new T.Vector3()).length(), most = Math.max(0, ...sides.map(s => s.flat))
  // Bevels and small folds are not sides of their own. The thin edges of a book are: they stand square to its cover.
  // The edges of a card with its own thickness count however thin the paper is.
  const thin = card && !!paperStack(m.item)
  const square = s => (thin || s.flat > most*.002) && Math.max(...s.n.toArray().map(Math.abs)) > .9999
  // A top folded from overlapping flaps is not: every flap would show another scrap, so the artwork ends at the wall.
  const flap = s => sides.some(q => q !== s && q.flat <= most*.05 && square(q) && q.n.dot(s.n) > .9997 &&
    Math.abs(q.off-s.off) < scale*.01)
  const net = {sides: sides.filter(s => s.flat > most*.05 || square(s) && !flap(s) || (soft.push(...s.tris), false)), owner, scale}
  const extent = s => {
    s.L = s.U = Infinity
    s.R = s.D = -Infinity
    for (const t of s.tris) for (const p of t.v) {
      const x = p.dot(s.ex), y = p.dot(s.ey)
      s.L = Math.min(s.L, x); s.R = Math.max(s.R, x); s.U = Math.min(s.U, y); s.D = Math.max(s.D, y)
    }
  }
  for (const s of net.sides) {
    s.ex = Math.abs(s.n.y) > .99 ? new T.Vector3(1, 0, 0) : new T.Vector3(0, 1, 0).cross(s.n).normalize()
    s.ey = s.ex.clone().cross(s.n).normalize()
    s.normal = s.n
    extent(s)
  }
  // Rounded edges belong to the side they face, so the artwork runs over them too.
  const near = scale*.03
  for (const t of soft) {
    const c = t.v[0].clone().add(t.v[1]).add(t.v[2]).divideScalar(3)
    let best, score = .6
    for (const s of net.sides) {
      const facing = s.n.dot(t.n), depth = s.off-s.n.dot(c)
      if (facing <= score || depth > near || depth < -near*.1) continue
      const x = c.dot(s.ex), y = c.dot(s.ey)
      if (x < s.L-near || x > s.R+near || y < s.U-near || y > s.D+near) continue
      best = s
      score = facing
    }
    if (best) (best.round ??= []).push(t)
  }
  net.printed = new Set()
  const lift = net.lift = new Map(), spot = net.spot = p => p.toArray().map(x => Math.round(x*1e4)).join()
  net.sides.forEach((s, i) => {
    s.id = i
    s.tris.push(...s.round || [])
    extent(s)
    for (const t of s.tris) {
      owner.set(t.child+':'+t.face, s)
      // Triangles that meet in a point rise together, or the body shows through between them.
      for (const p of t.v) {
        lift.set(spot(p), (lift.get(spot(p)) || new T.Vector3()).add(t.n))
        if (t.slot === 0) net.printed.add(spot(p))
      }
    }
    // Print coordinates of the main artwork, when this side carries it.
    // A lid that opens is cut off with a strip of the front on its rounded edge. That strip does not measure the top or the bottom.
    const front = s.tris.filter(t => t.slot === 0 && t.uv && !s.round?.includes(t)).sort((a, b) => b.area-a.area)
    const printed = front.reduce((sum, t) => sum+t.area, 0) > s.flat*.01 && front[0]
    if (printed) s.atlas = mapFrom(printed.v.map(p => ({x: p.dot(s.ex), y: p.dot(s.ey)})),
      printed.uv.map(([u, v]) => ({x: (u-.5)*2048/printScale(kind), y: window.top+(1-v)*window.height})))
    s.edges = []
  })
  for (const a of net.sides) for (const b of net.sides) {
    const e = a !== b && flowEdge(a, b, scale)
    if (e) a.edges.push(e)
  }
  // Two sheets may lie on each other at one edge. The closest outer one continues the artwork.
  for (const s of net.sides) s.edges = s.edges.sort((a, b) => a.gap-b.gap || b.side.flat-a.side.flat)
    .filter((e, i, all) => !all.slice(0, i).some(q => q.out.x*e.out.x+q.out.y*e.out.y > .97))
  if (!net.sides.some(s => s.atlas && (!card || s.edges.length))) flowNets.set(id, null)
  else flowNets.set(id, net)
  return flowNets.get(id)
}
// The fold between two sides: where a ends towards b, and the map that lays b flat next to a.
function flowEdge(a, b, scale) {
  const turn = a.n.dot(b.n)
  if (turn > .985 || turn < -.8) return
  const along = a.n.clone().cross(b.n).normalize()
  const outward = (s, next) => {
    const p = next.n.clone().addScaledVector(s.n, -turn).normalize()
    return p
  }
  const pa = outward(a, b), pb = outward(b, a)
  const reach = (s, next, p) => {
    let most = -Infinity
    for (const t of s.tris) for (const v of t.v) most = Math.max(most, v.dot(next.n))
    const edge = (next.off-most)/p.dot(next.n), low = most-scale*.012
    let from = Infinity, to = -Infinity, line = -Infinity, first = Infinity, last = -Infinity
    for (const t of s.tris) for (const v of t.v) {
      const k = v.dot(along)
      line = Math.max(line, v.dot(p)); first = Math.min(first, k); last = Math.max(last, k)
      if (v.dot(next.n) >= low) { from = Math.min(from, k); to = Math.max(to, k) }
    }
    return {gap: edge, from, to, line, length: last-first}
  }
  const A = reach(a, b, pa), B = reach(b, a, pb)
  if ([A.gap, B.gap].some(g => g < -scale*.004 || g > scale*.03)) return
  const shared = Math.min(A.to, B.to)-Math.max(A.from, B.from)
  if (!(shared > .25*Math.min(A.length, B.length))) return // Two sides that only touch at a corner.
  const flat = (s, v) => ({x: v.dot(s.ex), y: v.dot(s.ey)})
  const base = along.clone().multiplyScalar((A.from+A.to)/2)
  const on = (s, p, line, off, k, out) => base.clone().addScaledVector(along, k).addScaledVector(p, line+out).addScaledVector(s.n, off)
  const from = [[0, 0], [1, 0], [0, 1]]
  const map = mapFrom(from.map(([k, d]) => flat(b, on(b, pb, B.line, b.off, k, -d))),
    from.map(([k, d]) => flat(a, on(a, pa, A.line, a.off, k, d))))
  return {side: b, map, out: {x: pa.dot(a.ex), y: pa.dot(a.ey)}, line: A.line, gap: Math.abs(A.gap)+Math.abs(B.gap)}
}
const flowSide = (net, child, face) => net?.owner.get(child+':'+face)
const flowCorners = s => [[s.L, s.U], [s.R, s.U], [s.R, s.D], [s.L, s.D]]

// Where a layer lives: its side, and the map from that side into the layer's own print coordinates.
function flowHome(m, o, key, net = flowNet(m)) {
  const t = o.layers[key], a = t?.anchor
  if (!net || !t || !flowKind(o, [t]) || t.sticker || a?.wrap || a?.paper || Number.isInteger(a?.stackEdge) || !canPlaceOnFace(o, key)) return
  if (a) {
    const n = new T.Vector3(...a.normal), origin = new T.Vector3(...a.origin)
    // Two sheets may lie closer than that: the outer side of a cover and the inner side of the other one. The nearest is meant.
    const away = s => Math.abs(s.off-s.n.dot(origin))
    // A sheet may have become thicker or thinner since.
    const near = paperStack(m.item) ? .3 : net.scale*.01
    const side = net.sides.filter(s => s.n.dot(n) > .9999 && away(s) < near).sort((p, q) => away(p)-away(q) || q.flat-p.flat)[0]
    if (!side) return
    const right = new T.Vector3(...a.right), down = new T.Vector3(...a.down), k = 1/a.unit
    return {side, along: t.along, map: [side.ex.dot(right)*k, side.ex.dot(down)*k, side.ey.dot(right)*k, side.ey.dot(down)*k,
      (side.n.dot(right)*side.off-origin.dot(right))*k, (side.n.dot(down)*side.off-origin.dot(down))*k]}
  }
  let best, least = Infinity
  for (const side of net.sides) {
    if (!side.atlas) continue
    const p = mapPoint(mapBack(side.atlas), t.x, t.y)
    const away = Math.max(side.L-p.x, p.x-side.R, 0)+Math.max(side.U-p.y, p.y-side.D, 0)
    if (away < least) { least = away; best = side }
  }
  return best && {side: best, map: best.atlas, atlas: true, along: t.along}
}
function flowsLayer(o, key) {
  const t = o.layers[key]
  return !!t?.flow && flowKind(o, [t]) && !!o[key] && !t.sticker && !t.anchor?.wrap && !wrapPressConflict(o, key) && canPlaceOnFace(o, key)
}
// Every side the artwork can reach by going straight over the edges, laid flat around the home side.
// Artwork wrapped along an axis goes around it only: over the sides, or over the top and the bottom.
const flowBand = (side, axis) => !axis || Math.abs(side.n[axis]) < .5
function flowImages(home) {
  const images = [{side: home.side, map: home.map, across: true}]
  for (const first of home.side.edges) {
    if (!flowBand(first.side, home.along)) continue
    const dir = map => e => { const v = [map[0]*e.out.x+map[2]*e.out.y, map[1]*e.out.x+map[3]*e.out.y], l = Math.hypot(...v); return {x: v[0]/l, y: v[1]/l} }
    const heading = dir(home.map)(first), across = Math.abs(heading.x) > Math.abs(heading.y), run = []
    let from = home, edge = first, period = null
    for (let i = 0; i < 12 && edge; i++) {
      let map = mapJoin(from.map, edge.map)
      if (edge.side === home.side) {
        const c = flowCorners(home.side)[0], p = mapPoint(home.map, ...c), q = mapPoint(map, ...c)
        period = {x: q.x-p.x, y: q.y-p.y}
        break
      }
      // Neighbouring panels of one printed sheet keep their own print coordinates.
      if (home.atlas && edge.side.atlas) {
        const s = edge.side, x = (s.L+s.R)/2, y = (s.U+s.D)/2, p = mapPoint(map, x, y), q = mapPoint(s.atlas, x, y)
        const width = Math.hypot(map[0], map[1])*(s.R-s.L)
        if (Math.hypot(p.x-q.x, p.y-q.y) < width*.05) map = s.atlas
      }
      from = {side: edge.side, map}
      run.push({side: edge.side, map, across})
      const turn = dir(map)
      edge = edge.side.edges.find(e => { const v = turn(e); return v.x*heading.x+v.y*heading.y > .9 })
    }
    for (const image of run) images.push({...image, period})
  }
  return images
}
function flowQuad(o, key) {
  const t = o.layers[key], [w, h] = dimensions(o, key), c = Math.cos(t.angle*rad), s = Math.sin(t.angle*rad)
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => {
    const x = a*w*t.sx/2, y = b*h*t.sy/2
    return {x: t.x+x*c-y*s, y: t.y+x*s+y*c}
  })
}
function quadsMeet(a, b, slack = 0) {
  for (const quad of [a, b]) for (let i = 0; i < quad.length; i++) {
    const p = quad[i], q = quad[(i+1)%quad.length], l = Math.hypot(q.x-p.x, q.y-p.y) || 1
    const x = (p.y-q.y)/l, y = (q.x-p.x)/l, A = a.map(v => v.x*x+v.y*y), B = b.map(v => v.x*x+v.y*y)
    if (Math.max(...A) <= Math.min(...B)+slack || Math.max(...B) <= Math.min(...A)+slack) return false
  }
  return true
}
// The sides this artwork covers now: [{side, maps:[{map, period}]}], or null while it stays inside its own face.
function flowPieces(m, o, key) {
  if (!flowsLayer(o, key)) return null
  const net = flowNet(m), home = flowHome(m, o, key, net)
  if (!home) return null
  const quad = flowQuad(o, key), back = mapBack(home.map), a = o.layers[key].anchor
  // The part of the home side that already shows the artwork without any help.
  const own = home.side.tris.filter(t => !home.side.round?.includes(t) && (a ? t.child === a.child : t.slot === 0))
  let L = Infinity, R = -Infinity, U = Infinity, D = -Infinity
  for (const t of own) for (const p of t.v) {
    const x = p.dot(home.side.ex), y = p.dot(home.side.ey)
    L = Math.min(L, x); R = Math.max(R, x); U = Math.min(U, y); D = Math.max(D, y)
  }
  const slack = net.scale*1e-5
  if (quad.every(p => {
    const q = mapPoint(back, p.x, p.y)
    return q.x >= L-slack && q.x <= R+slack && q.y >= U-slack && q.y <= D+slack &&
      home.side.edges.every(e => q.x*e.out.x+q.y*e.out.y <= e.line)
  })) return null
  const pieces = new Map()
  for (const image of flowImages(home).sort((p, q) => q.across-p.across)) {
    const known = pieces.get(image.side)
    if (known && !(known.across && image.across)) continue
    if (!quadsMeet(quad, flowCorners(image.side).map(p => mapPoint(image.map, ...p)), 1e-3)) continue
    if (known) known.maps.push(image)
    else pieces.set(image.side, {side: image.side, across: image.across, maps: [image]})
  }
  return {home, list: [...pieces.values()]}
}
// One turn around the object at most: the artwork never lies on itself.
function flowInside(t, period, x, y) {
  if (!period) return true
  const l = Math.hypot(period.x, period.y)
  return Math.abs((x-t.x)*period.x+(y-t.y)*period.y)/l <= l/2
}
function flowWindow(ctx, t, period) {
  if (!period) return
  const l = Math.hypot(period.x, period.y), x = period.x/l, y = period.y/l, far = 1e5
  const p = (a, b) => [t.x+a*x*l/2-b*y*far, t.y+a*y*l/2+b*x*far]
  ctx.beginPath()
  ctx.moveTo(...p(-1, -1))
  for (const q of [p(1, -1), p(1, 1), p(-1, 1)]) ctx.lineTo(...q)
  ctx.closePath()
  ctx.clip()
}
function flowPatch(m, side, printed) {
  const flat = flowSheet(m, side, printed), fold = foldOf(m), key = side.id+(printed ? 'whole' : 'rest')
  if (!flat || !fold) return flat
  // The same sheet of artwork on the folded cover.
  if (!fold.patches.has(key)) fold.patches.set(key, {...flat, geo: foldGeometry(flat.geo, fold.frame, i => flat.parts[i])})
  return fold.patches.get(key)
}
// Where a point of the model lies when its side is laid flat, as in the net.
function flowFlat(m, side, p) {
  if (!foldOf(m)) return p
  const {child, v} = side.tris.reduce((a, b) => b.area > a.area ? b : a)
  return p.applyMatrix4(unfoldFrame(m, child, v[0].x, v[0].y))
}
function flowSheet(m, side, printed) {
  const key = printed ? 'whole' : 'rest'
  if (side[key] !== undefined) return side[key]
  const net = flowNet(m), w = side.R-side.L, h = side.D-side.U, xyz = [], normals = [], uvs = [], indices = [], parts = []
  for (const t of side.tris) {
    if (!printed && t.slot === 0) continue
    // Keep the winding of the lit side.
    const cross = t.v[1].clone().sub(t.v[0]).cross(t.v[2].clone().sub(t.v[0])), order = cross.dot(t.n) < 0 ? [0, 2, 1] : [0, 1, 2]
    const spots = t.v.map(net.spot), seam = spots.map(q => !printed && net.printed.has(q))
    const corner = (i, height) => {
      const up = net.lift.get(spots[i]).clone().normalize()
      indices.push(xyz.length/3)
      parts.push(t.child)
      xyz.push(...t.v[i].clone().addScaledVector(up, height/Math.max(.4, up.dot(t.n))).toArray())
      normals.push(...t.ns[i].toArray())
      uvs.push((t.v[i].dot(side.ex)-side.L)/w, 1-(t.v[i].dot(side.ey)-side.U)/h)
    }
    // Next to the main artwork, which lies in the surface itself, the sheet steps up at once:
    // a gentle slope from that height is lost in the depth buffer and lets the paper through.
    const step = .0004
    for (const i of order) corner(i, seam[i] ? step : .001)
    order.forEach((i, n) => {
      const j = order[(n+1)%3]
      if (seam[i] && seam[j]) for (const [k, height] of [[i, 0], [j, 0], [j, step], [i, 0], [j, step], [i, step]]) corner(k, height)
    })
  }
  if (!indices.length) return side[key] = null
  const geo = m.children[0].geometry.clone(), attribute = geo.attributes.position.constructor
  geo.clearGroups()
  for (const k of Object.keys(geo.attributes)) geo.deleteAttribute(k)
  geo.setAttribute('position', new attribute(new Float32Array(xyz), 3))
  geo.setAttribute('normal', new attribute(new Float32Array(normals), 3))
  geo.setAttribute('uv', new attribute(new Float32Array(uvs), 2))
  geo.setIndex(indices)
  return side[key] = {geo, indices, uvs, w, h, left: side.L, top: side.U, parts}
}
// Back to the front face, from a side it was dragged or wrapped to. True when it was not in front.
function bringToFront(t) {
  if (!t?.flow && !t?.along && !t?.as) return false
  const away = !!(t.anchor || t.sticker)
  for (const k of ['anchor', 'sticker', 'along']) delete t[k]
  return away
}
// Moving, turning or scaling a layer by hand lets it run over the edges from then on.
function markFlow(o, key) {
  const t = o?.layers?.[key]
  if (t && flowKind(o, [t]) && canPlaceOnFace(o, key) && !t.sticker && !t.anchor?.wrap && !t.anchor?.paper) t.flow = 1
}
// Wrap the layer around the object at the clicked point. It stays an ordinary layer with a frame.
// True when done, false when the click missed, undefined when the object has no sides or round wall to use.
function wrapLayer(m, o, key, hit, axis) {
  const t = o.layers[key], round = m.children[0].geometry.userData.profile && hit.slot === 0 && axis === 'y'
  const net = round ? null : flowNet(m, [{along: axis}])
  if (!round && !net) return
  const side = net && flowSide(net, hit.child, hit.faceId)
  if (net && !side) return false
  // Over the top from a face at the side: front and back stay out of the way.
  if (axis === 'x' && side && Math.abs(side.n.x) > .5) axis = 'z'
  if (side && !flowBand(side, axis)) return false
  change(() => {
    const before = layerGrain(m, o, t), size = [before[0]*t.sx, before[1]*t.sy], P = new T.Vector3(...hit.localPoint)
    for (const k of ['anchor', 'sticker', 'along', 'flow']) delete t[k]
    if (side) Object.assign(t, {along: axis, flow: 1})
    if (side && !side.atlas) Object.assign(t, {anchor: carryAnchor(m, hit, side), x: 0, y: 0})
    else Object.assign(t, side ? mapPoint(side.atlas, P.dot(side.ex), P.dot(side.ey)) : hit.uv)
    const after = layerGrain(m, o, t)
    if (after.every(v => v > 1e-9) && size.every(v => v > 0)) [t.sx, t.sy] = after.map((v, i) => size[i]/v)
  })
  return true
}
// Extra textures this object needs for the continued artwork.
function flowSheets(o) {
  const m = Object.values(o.layers || {}).some(t => t.flow) && models.find(m => m.item === o)
  return m ? layerKeys(o).reduce((n, key) => n+(flowPieces(m, o, key)?.list.length || 0), 0) : 0
}
// The artwork on one side, in the units of the model.
function paintFlow(ctx, o, key, piece, patch) {
  const t = o.layers[key]
  for (const {map, period} of piece.maps) {
    ctx.save()
    ctx.translate(-patch.left, -patch.top)
    ctx.transform(...mapBack(map))
    flowWindow(ctx, t, period)
    ctx.translate(t.x, t.y)
    ctx.rotate(t.angle*rad)
    ctx.scale(t.sx, t.sy)
    paintLayer(ctx, o, key)
    ctx.restore()
  }
  finishProof(ctx, o, true)
}
// Is this layer under a point of the surface? Undefined while the layer stays inside its own face.
function flowLayerHit(m, o, key, child, face, point) {
  const pieces = flowPieces(m, o, key), side = pieces && flowSide(flowNet(m), child, face)
  if (!pieces) return
  const piece = side && pieces.list.find(p => p.side === side)
  if (!piece) return false
  const t = o.layers[key], [w, h] = dimensions(o, key), P = new T.Vector3(...point)
  return piece.maps.some(({map, period}) => {
    const p = mapPoint(map, P.dot(side.ex), P.dot(side.ey)), q = rotate(p.x-t.x, p.y-t.y, -t.angle*rad)
    return Math.abs(q.x) <= w*Math.abs(t.sx)/2 && Math.abs(q.y) <= h*Math.abs(t.sy)/2 && flowInside(t, period, p.x, p.y)
  })
}

// Dragging happens on the net. The pointer and the artwork each know their side, and a fold carries
// both over together, so neither the artwork nor its size jumps when the frame moves to the next side.
function beginFlowDrag(m, o, key, hit, ray) {
  const net = flowNet(m), home = flowHome(m, o, key, net), t = o?.layers?.[key]
  if (!home || wrapPressConflict(o, key)) return
  const d = {m, o, key, net, home, side: home.side, map: home.map}
  const side = hit?.index === obj && flowSide(net, hit.child, hit.faceId)
  if (side) {
    const P = new T.Vector3(...hit.localPoint), x = P.dot(side.ex), y = P.dot(side.ey)
    const near = flowImages(home).filter(i => i.side === side).map(i => {
      const p = mapPoint(i.map, x, y)
      return {map: i.map, away: Math.hypot(p.x-t.x, p.y-t.y)}
    }).sort((a, b) => a.away-b.away)[0]
    if (near) Object.assign(d, {side, map: near.map})
  }
  const p = flowPointer(d, hit, ray)
  if (!p) return
  d.grab = {x: p.x-t.x, y: p.y-t.y}
  return d
}
function flowPointer(d, hit, ray) {
  const side = hit?.index === obj && flowSide(d.net, hit.child, hit.faceId)
  let P
  if (side) {
    if (side !== d.side) {
      const edge = d.side.edges.find(e => e.side === side)
      let map = side === d.home.side ? d.home.map : edge && mapJoin(d.map, edge.map)
      if (!map) {
        const last = d.last || {x: d.o.layers[d.key].x, y: d.o.layers[d.key].y}, c = [(side.L+side.R)/2, (side.U+side.D)/2]
        map = flowImages(d.home).filter(i => i.side === side)
          .sort((a, b) => { const [p, q] = [a, b].map(i => mapPoint(i.map, ...c)); return Math.hypot(p.x-last.x, p.y-last.y)-Math.hypot(q.x-last.x, q.y-last.y) })[0]?.map
      }
      if (map) Object.assign(d, {side, map})
    }
    if (side === d.side) P = new T.Vector3(...hit.localPoint)
  }
  if (!P) {
    // Over a seam or beside the object the pointer keeps moving in the plane of the side it left.
    const [eye, to] = [ray.origin.clone(), ray.origin.clone().add(ray.direction)].map(p => flowFlat(d.m, d.side, d.m.worldToLocal(p)))
    to.sub(eye)
    const slope = to.dot(d.side.n), away = (d.side.off-eye.dot(d.side.n))/slope
    if (!(Math.abs(slope) > 1e-3*to.length()) || !(away > 0)) return
    P = eye.addScaledVector(to, away)
  }
  const q = {x: P.dot(d.side.ex), y: P.dot(d.side.ey)}
  // Seen almost edge-on, that plane runs far away within a few pixels. Beside the object the pointer stops at the rim.
  if (d.eye) flowHold(d, d.side, q)
  return d.last = mapPoint(d.map, q.x, q.y)
}
// Beside the object: the pointer is on no side of it, nor on a seam or a trim within the side it left.
function flowBeside(d, hit, ray) {
  if (hit?.index === obj) {
    if (flowSide(d.net, hit.child, hit.faceId)) return
    const P = new T.Vector3(...hit.localPoint), x = P.dot(d.side.ex), y = P.dot(d.side.ey), s = d.side, near = d.net.scale*.03
    if (x > s.L-near && x < s.R+near && y > s.U-near && y < s.D+near) return
  }
  return d.m.worldToLocal(ray.origin.clone())
}
// A side turned away from the camera, or seen as a hairline.
const flowHidden = (d, side) => !!d.eye && side !== d.side && flowFlat(d.m, side, d.eye.clone()).dot(side.n)-side.off < .05*d.eye.length()
// Keep a point on its side, just inside the rim. Edges in "open" may be crossed.
function flowHold(d, side, q, open = []) {
  const rim = Math.min(d.net.scale*.02, .3*Math.min(side.R-side.L, side.D-side.U))
  for (const e of side.edges) {
    const by = q.x*e.out.x+q.y*e.out.y-e.line+rim
    if (by > 0 && !open.includes(e)) { q.x -= e.out.x*by; q.y -= e.out.y*by }
  }
  const free = (x, y) => open.some(e => e.out.x*x+e.out.y*y > .5)
  if (!free(-1, 0)) q.x = Math.max(side.L+rim, q.x)
  if (!free(1, 0)) q.x = Math.min(side.R-rim, q.x)
  if (!free(0, -1)) q.y = Math.max(side.U+rim, q.y)
  if (!free(0, 1)) q.y = Math.min(side.D-rim, q.y)
}
function moveFlowDrag(d, hit, ray, snap) {
  const eye = flowBeside(d, hit, ray)
  // Going out and coming back, the artwork starts from the side the pointer was on, which is in view.
  if ((eye || d.eye) && d.home.side !== d.side) flowRehome(d, {side: d.side, map: mapJoin(mapBack(d.home.map), d.map)})
  d.eye = eye
  const p = flowPointer(d, hit, ray)
  if (!p && !eye) return
  const t = d.o.layers[d.key]
  t.flow = 1
  if (p) {
    t.x = p.x-d.grab.x
    t.y = p.y-d.grab.y
  }
  settleFlow(d, d.net.scale*.012)
  if (snap && p) flowCentre(d)
}
// Within 9 print units of the middle of its side the artwork stands in the middle. The next move counts from the
// pointer again. A side edge that close wins: there the artwork stays under the pointer.
function flowCentre(d) {
  const t = d.o.layers[d.key], {side, map} = d.home, q = mapPoint(mapBack(map), t.x, t.y)
  const near = 9/Math.hypot(map[0], map[1]), x = (side.L+side.R)/2
  if (Math.abs(q.x-x) >= near || Math.min(x-side.L, side.R-x) < near*2) return
  if (side.edges.some(e => Math.abs(e.out.x) > .1 && Math.max(q.x*e.out.x, x*e.out.x)+q.y*e.out.y-e.line > -near)) return
  Object.assign(t, mapPoint(map, x, q.y))
  // The middle of the main print is its zero, as everywhere else.
  if (side.atlas && Math.abs(t.x) < 1) t.x = 0
}
// Move the layer to the side that holds its centre. The margin keeps the frame from flickering on the edge.
// While the pointer is beside the object, and when it is released there, the centre stays on sides in view.
function settleFlow(d, margin = 0) {
  const t = d.o.layers[d.key]
  for (let i = 0; i < 8; i++) {
    const {side, map} = d.home, q = mapPoint(mapBack(map), t.x, t.y), edges = side.edges.filter(e => !flowHidden(d, e.side))
    if (d.eye) {
      flowHold(d, side, q, edges)
      Object.assign(t, mapPoint(map, q.x, q.y))
    }
    const beyond = edges.map(edge => ({edge, by: q.x*edge.out.x+q.y*edge.out.y-edge.line})).sort((a, b) => b.by-a.by)[0]
    const next = beyond?.edge.side
    if (beyond && beyond.by > Math.min(margin, .3*Math.min(next.R-next.L, next.D-next.U))) { flowRehome(d, beyond.edge); continue }
    const open = beyond?.by > 0 ? beyond.edge.out : {x: 0, y: 0}
    // No side to go to: the centre stays on this one.
    const x = Math.abs(open.x) > .5 ? q.x : Math.max(side.L, Math.min(side.R, q.x))
    const y = Math.abs(open.y) > .5 ? q.y : Math.max(side.U, Math.min(side.D, q.y))
    if (x !== q.x || y !== q.y) Object.assign(t, mapPoint(map, x, y))
    return
  }
}
function flowRehome(d, edge) {
  const t = d.o.layers[d.key], side = edge.side, map = mapJoin(d.home.map, edge.map), back = mapBack(map)
  const centre = mapPoint(back, t.x, t.y)
  let next
  if (side.atlas) {
    next = side.atlas
    delete t.anchor
  } else {
    const across = side.ex.clone().multiplyScalar(back[0]).addScaledVector(side.ey, back[1]), unit = across.length()
    const right = across.divideScalar(unit), down = side.ex.clone().multiplyScalar(back[2]).addScaledVector(side.ey, back[3]).normalize()
    const P = side.ex.clone().multiplyScalar((side.L+side.R)/2).addScaledVector(side.ey, (side.U+side.D)/2).addScaledVector(side.n, side.off)
    // The part under the centre, or the largest one.
    const parts = new Map()
    for (const f of side.tris) parts.set(f.child, (parts.get(f.child) || 0)+f.area)
    t.anchor = {child: [...parts].sort((a, b) => b[1]-a[1])[0][0], origin: P.toArray(), normal: side.n.toArray(),
      right: right.toArray(), down: down.toArray(), unit}
    next = flowHome(d.m, d.o, d.key, d.net).map
  }
  // Old print coordinates to new ones: a shift, plus a turn and a scale when the side has its own print.
  const change = mapJoin(next, back), turn = Math.atan2(change[1], change[0])/rad, grow = Math.hypot(change[0], change[1])
  Object.assign(t, mapPoint(next, centre.x, centre.y))
  const tall = Math.hypot(change[2], change[3]), c = Math.cos(t.angle*rad)**2
  if (Math.abs(turn) > 1e-6) t.angle = Math.round((t.angle+turn)*1e6)/1e6
  // The front print of the built-in ones is stretched: keep the size at any angle, the way back undoes it.
  if (Math.abs(tall/grow-1) > .01) {
    t.sx *= grow**c*tall**(1-c)
    t.sy *= grow**(1-c)*tall**c
  } else if (Math.abs(grow-1) > 1e-9) { t.sx *= grow; t.sy *= tall }
  d.grab = {x: change[0]*d.grab.x+change[2]*d.grab.y, y: change[1]*d.grab.x+change[3]*d.grab.y}
  d.map = mapJoin(change, d.map)
  if (d.last) d.last = mapPoint(change, d.last.x, d.last.y)
  // Pulled off its band, a wrapped print goes over every edge again. On a card it turns to the other direction.
  if (t.along && !flowBand(side, t.along)) {
    if (products[retiredModels[d.o.kind] || d.o.kind]?.shape === 'card') t.along = t.along === 'y' ? 'x' : 'y'
    else delete t.along
  }
  d.home = {side, map: next, atlas: !!side.atlas, along: t.along}
}
