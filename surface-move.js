// Dragging artwork to another part of the object, or to another object. Over the edges of one shell it
// runs by itself (surface-flow.js). Here it changes its carrier and keeps its size in millimetres.

// The part under the pointer that can carry artwork: {id, main | sticker | face}, or null.
function carryPart(m, o, hit) {
  if (!m || !o || !hit || o.kind === 'web') return null
  const child = m.children[hit.child], profile = m.children[0].geometry.userData.profile
  if (isDevice(o)) {
    if (hit.slot === 0) return {id: 'screen', main: true}
    if (hit.slot === 5 && m.userData.sheet) return {id: 'back', sticker: true}
    return child?.userData.shadowPart === 'deck' && carryNormal(m, hit).y > .95 ? {id: 'deck', face: true} : null
  }
  if (m.userData.strap && [5, strapSlot].includes(hit.slot)) return hit.slot === 5 ? {id: 'strap', sticker: true} : null
  const net = flowNet(m)
  if (net) {
    const side = flowSide(net, hit.child, hit.faceId)
    return side ? {id: 'body', side} : null
  }
  if (hit.slot === 0) return {id: 'body', main: true}
  // The flat ends of a round object. Sheets and cards keep one part: their sides have their own way of dragging.
  if (profile) return Math.abs(carryNormal(m, hit).y) > .95 && roomyPart(m, hit) ? {id: 'end'+hit.child, face: true} : null
  const flat = ['card', 'box'].includes(products[o.kind]?.shape || o.kind) && singlePrintFaces(m, hit.child).some(f => printFaceHit(f, hit))
  return flat ? {id: 'body', face: true} : null
}
function carryNormal(m, hit) {
  const child = flatParts(m).children[hit.child], {index, attributes: {position}} = child.geometry
  const [a, b, c] = [0, 1, 2].map(i => {
    const n = hit.faceId*3+i
    return new T.Vector3().fromBufferAttribute(position, index ? index.array[n] : n).applyMatrix4(child.matrix)
  })
  return b.sub(a).cross(c.sub(a)).normalize()
}
// A plane for artwork on a flat face. Its axes follow the face and read upright from the camera.
function carryAnchor(m, hit, side, level) {
  const origin = new T.Vector3(...hit.localPoint), n = side ? side.n.clone() : carryNormal(m, hit)
  const eye = m.worldToLocal(camera.position.clone()).applyMatrix4(unfoldFrame(m, hit.child, origin.x, origin.y))
  if (!side && n.dot(eye.sub(origin)) < 0) n.negate()
  // The rounded edge of a lid or a deck: the plane is that of the whole part.
  if (level) n.set(0, Math.sign(n.y), 0)
  const up = new T.Vector3(0, 1, 0).applyQuaternion(camera.quaternion).applyQuaternion(m.quaternion.clone().invert()).transformDirection(unfoldFrame(m, hit.child, origin.x, origin.y))
  const wanted = up.cross(n)
  const ex = side ? side.ex.clone() : new T.Vector3(1, 0, 0).addScaledVector(n, -n.x)
  if (ex.length() < .1) ex.set(0, 0, 1).addScaledVector(n, -n.z)
  ex.normalize()
  const ey = ex.clone().cross(n).normalize()
  const right = [ex, ey, ex.clone().negate(), ey.clone().negate()].sort((a, b) => b.dot(wanted)-a.dot(wanted))[0]
  const span = m.children[0].geometry.parameters?.height || 3.56
  return {child: hit.child, origin: origin.toArray(), normal: n.toArray(), right: right.toArray(),
    down: right.clone().cross(n).normalize().toArray(), unit: span/1152, ...(!side && {hold: 1})}
}
const roomyParts = new WeakMap()
// A lid or a base has room for artwork. The tab of a can, a cord, a handle and the rim of a mug would hide it.
function roomyPart(m, hit) {
  const {geometry} = m.children[hit.child], up = Math.sign(carryNormal(m, hit).y), key = up*(10+Math.round(hit.localPoint[1]*100)/100)
  if (!roomyParts.has(geometry)) roomyParts.set(geometry, new Map())
  const known = roomyParts.get(geometry)
  if (!known.has(key)) {
    const faces = partFaces(m, {child: hit.child, origin: hit.localPoint, normal: [0, up, 0], right: [1, 0, 0], down: [0, 0, up], unit: 1}), all = faces.flat()
    const [x, y] = ['x', 'y'].map(k => [Math.min(...all.map(p => p[k])), Math.max(...all.map(p => p[k]))])
    // A seventh of the height of the object, and no hole in the middle.
    known.set(key, Math.min(x[1]-x[0], y[1]-y[0]) > .5 && onPart(faces, {x: (x[0]+x[1])/2, y: (y[0]+y[1])/2}))
  }
  return known.get(key)
}
// The triangles that show artwork on this plane, as corners in print units. With an eye, only those it sees.
function partFaces(m, anchor, eye) {
  const child = flatParts(m).children[anchor.child], {index, attributes: {position}} = child.geometry
  const n = new T.Vector3(...anchor.normal), origin = new T.Vector3(...anchor.origin)
  const limit = child.userData.decalDepth ?? .18, faces = []
  faces.taken = new Set()
  for (let i = 0; i < (index?.count ?? position.count); i += 3) {
    const v = [0, 1, 2].map(j => new T.Vector3().fromBufferAttribute(position, index ? index.array[i+j] : i+j).applyMatrix4(child.matrix))
    const depth = v.map(p => n.dot(p)-n.dot(origin))
    if (Math.min(...depth) > limit || Math.max(...depth) < -limit) continue
    const face = v[1].clone().sub(v[0]).cross(v[2].clone().sub(v[0])).normalize()
    if (face.dot(n) < .4 || (eye && face.dot(eye.clone().sub(v[0])) <= 0)) continue
    faces.push(v.map((p, j) => ({...anchorUV(anchor, p), z: depth[j]})))
    faces.taken.add(i)
  }
  return faces
}
function onPart(faces, p) {
  return faces.some(v => {
    const s = v.map((a, i) => { const b = v[(i+1)%3]; return (b.x-a.x)*(p.y-a.y)-(b.y-a.y)*(p.x-a.x) })
    return s.every(k => k >= 0) || s.every(k => k <= 0)
  })
}
// Draws a triangle into a square grid that keeps the largest z of every cell.
function fillCells(cells, size, a, b, c) {
  const area = (b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x)
  if (!area) return
  const x0 = Math.max(0, Math.ceil(Math.min(a.x, b.x, c.x)-.5)), x1 = Math.min(size-1, Math.floor(Math.max(a.x, b.x, c.x)-.5))
  const y0 = Math.max(0, Math.ceil(Math.min(a.y, b.y, c.y)-.5)), y1 = Math.min(size-1, Math.floor(Math.max(a.y, b.y, c.y)-.5))
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const u = ((x+.5-a.x)*(c.y-a.y)-(y+.5-a.y)*(c.x-a.x))/area, v = ((b.x-a.x)*(y+.5-a.y)-(b.y-a.y)*(x+.5-a.x))/area
    if (u < -1e-9 || v < -1e-9 || u+v > 1+1e-9) continue
    cells[y*size+x] = Math.max(cells[y*size+x], a.z+u*(b.z-a.z)+v*(c.z-a.z))
  }
}
// A flat part as the camera sees it, in cells: where it is, and where nothing hides it (a rim, a tab, a trackpad).
function partView(m, anchor) {
  const stand = foldOf(m)?.frame(anchor.child, ...anchor.origin), eye = m.worldToLocal(camera.position.clone())
  if (stand) eye.applyMatrix4(stand.clone().invert())
  const size = 40, wide = 96, faces = partFaces(m, anchor, eye), all = faces.flat()
  const range = (points, k) => points.reduce(([a, b], p) => [Math.min(a, p[k]), Math.max(b, p[k])], [Infinity, -Infinity])
  const [x, y] = ['x', 'y'].map(k => range(all, k)), step = {x: (x[1]-x[0])/size, y: (y[1]-y[0])/size}
  const depth = new Float64Array(size*size).fill(-Infinity), open = new Uint8Array(size*size)
  for (const v of faces) fillCells(depth, size, ...v.map(p => ({x: (p.x-x[0])/step.x, y: (p.y-y[0])/step.y, z: p.z})))
  const cell = p => {
    const i = Math.floor((p.x-x[0])/step.x), j = Math.floor((p.y-y[0])/step.y)
    return i >= 0 && j >= 0 && i < size && j < size ? j*size+i : -1
  }
  const centre = i => ({x: x[0]+(i%size+.5)*step.x, y: y[0]+(Math.floor(i/size)+.5)*step.y})
  // Places on the screen, with the nearness to the eye as z. Without perspective 1/w is the same everywhere, the depth is not.
  const lens = m.matrixWorld.clone().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(m.matrixWorld)
  const look = ({x, y, z}, {elements: e}) => {
    const near = 1/(e[3]*x+e[7]*y+e[11]*z+e[15])
    return {x: (e[0]*x+e[4]*y+e[8]*z+e[12])*near, y: (e[1]*x+e[5]*y+e[9]*z+e[13])*near, z: camera.flat ? 1-(e[2]*x+e[6]*y+e[10]*z+e[14]) : near}
  }
  const n = new T.Vector3(...anchor.normal), spots = []
  depth.forEach((z, i) => {
    const p = centre(i)
    if (z > -Infinity) spots.push({i, ...look(anchorPoint(anchor, p.x, p.y).addScaledVector(n, z), stand ? lens.clone().multiply(stand) : lens)})
  })
  const [across, down] = ['x', 'y'].map(k => range(spots, k))
  const onGrid = p => ({x: (p.x-across[0])/(across[1]-across[0])*wide, y: (p.y-down[0])/(down[1]-down[0])*wide, z: p.z})
  const front = new Float64Array(wide*wide).fill(-Infinity), own = front.slice(), v3 = new T.Vector3()
  m.children.forEach((child, c) => {
    if (!child.geometry || !child.visible) return
    const {index, attributes: {position}} = child.geometry, whole = lens.clone().multiply(child.matrix)
    const seen = Array.from({length: position.count}, (_, i) => onGrid(look(v3.fromBufferAttribute(position, i), whole)))
    for (let i = 0; i < (index?.count ?? position.count); i += 3) {
      const v = [0, 1, 2].map(j => seen[index ? index.array[i+j] : i+j])
      if (v.every(q => q.z > 0)) fillCells(c === anchor.child && faces.taken.has(i) ? own : front, wide, ...v)
    }
  })
  // The slack is .4% of the distance to the eye. Without perspective it is what a lens of 32 degrees gives at this size.
  const slack = -.014*camera.flat*camera.projectionMatrix.elements[10], reach = z => camera.flat ? z+slack : z*1.004
  for (const s of spots) {
    const q = onGrid(s), i = Math.min(wide-1, Math.floor(q.y))*wide+Math.min(wide-1, Math.floor(q.x))
    // Other parts are in front of it, or its own rim is.
    if (own[i] > front[i] && reach(s.z) > own[i]) open[s.i] = 1
  }
  const middle = depth[size/2*size+size/2]
  return {
    has: p => depth[cell(p)] > -Infinity,
    seen: p => open[cell(p)] === 1,
    cells: spots.map(s => centre(s.i)),
    spots: spots.filter(s => open[s.i]).map(s => centre(s.i)),
    part: open.reduce((a, b) => a+b, 0)/(spots.length || 1),
    half: [size*step.x/2, size*step.y/2],
    lift: Math.abs(middle) < .15 ? middle : 0,
  }
}
// What part of the artwork passes a check of its points when its centre is at q.
function artworkShare([w, h], angle, check) {
  const c = Math.cos(angle*rad), s = Math.sin(angle*rad), points = []
  for (let i = -3; i <= 3; i++) for (let j = -3; j <= 3; j++) points.push({x: i*w/7*c-j*h/7*s, y: i*w/7*s+j*h/7*c})
  return q => points.filter(p => check({x: q.x+p.x, y: q.y+p.y})).length/points.length
}
// A flat part takes artwork when it can show a good part of it. Artwork bigger than the part is judged by what fits.
function takesArtwork(view, size, angle) {
  const best = (spots, check) => Math.max(0, ...spots.map(artworkShare(size, angle, check)))
  return view.part >= .15 && best(view.spots, view.seen) >= .55*best(view.cells, view.has)
}
// The nearest place where a good part of the artwork is in view.
function placeInView(view, want, size, angle) {
  const share = artworkShare(size, angle, view.seen)
  if (!view.spots.length || share(want) >= .55) return want
  const all = view.spots.map(q => ({q, share: share(q), far: Math.hypot(q.x-want.x, q.y-want.y)}))
  // Artwork bigger than the part goes where most of it is in view.
  const least = Math.min(.55, .9*Math.max(...all.map(p => p.share)))
  if (share(want) >= least) return want
  let good = all.filter(p => p.share >= least).reduce((a, b) => b.far < a.far ? b : a).q, bad = want
  for (let i = 0; i < 8; i++) {
    const mid = {x: (good.x+bad.x)/2, y: (good.y+bad.y)/2}
    if (share(mid) >= least) good = mid
    else bad = mid
  }
  return good
}
// How far artwork on a flat part moves with the pointer. Past the edge of the part it waits next to the edge, in view.
function holdOnPart(d, m, t, a, now, size, snap) {
  const view = d.view ||= partView(m, t.anchor), at = q => printPointer(d.box, q), from = at(d.p) || {x: 0, y: 0}
  const on = q => { const u = at(q); return !!u && view.has({x: a.x+u.x, y: a.y+u.y}) }
  if (on(now)) d.over = now
  else if (d.over || on(d.p)) {
    let good = d.over || d.p, bad = now
    for (let i = 0; i < 12; i++) {
      const mid = {x: (good.x+bad.x)/2, y: (good.y+bad.y)/2}
      if (on(mid)) good = mid
      else bad = mid
    }
    d.over = good
  }
  const to = at(d.over || now) || from
  const c = placeInView(view, {x: a.x+to.x-from.x, y: a.y+to.y-from.y}, size, t.angle)
  const middle = snap && partMiddle(m, t.anchor)
  return {x: (snap && Math.abs(c.x-middle) < 9 ? middle : c.x)-a.x, y: c.y-a.y}
}
// The middle of a flat part across the artwork. A round object turns about its own axis.
function partMiddle(m, anchor) {
  const {geometry, matrix} = flatParts(m).children[anchor.child], P = new T.Vector3()
  if (!m.children[0].geometry.userData.profile) {
    if (!geometry.boundingBox) geometry.computeBoundingBox()
    P.copy(geometry.boundingBox.min).add(geometry.boundingBox.max).multiplyScalar(.5).applyMatrix4(matrix)
  }
  return anchorUV(anchor, P).x
}
// Artwork on the back of a stack is seen on its lowest sheet, and on a folder it goes with its cover.
function onLastSheet(m, anchor, p) {
  if (foldOf(m)) return foldPoint(m, anchor.child, p)
  if (!(paperStack(m.item)?.sheets > 1) || anchor.normal[2] > -.9) return p
  return p.applyMatrix4(m.children[0].matrix.clone().invert()).applyMatrix4(m.children.at(-1).matrix)
}
// The pointer is beside the round wall of an object. The artwork goes as far as if the pointer had stopped
// at the outline, and its centre stays far enough from there to show a good part of it.
function holdOnRound(m, a, from, ray) {
  const profile = m.children[0].geometry.userData.profile, area = printWindow(m.name), unit = printPeriod(m.name)/tau
  const eye = m.worldToLocal(ray.origin.clone()), way = m.worldToLocal(ray.origin.clone().add(ray.direction)).sub(eye)
  const flat = way.x*way.x+way.z*way.z, [low, high] = [profile[0][1], profile.at(-1)[1]]
  let s = flat > 1e-9 ? -(eye.x*way.x+eye.z*way.z)/flat : 0
  // The radius at the height where the ray passes the axis.
  const h = bound(eye.y+s*way.y, low, high), j = bound(profile.findIndex(p => p[1] >= h), 1, profile.length-1)
  const [r0, y0] = profile[j-1], [r1, y1] = profile[j], radius = r0+(r1-r0)*bound((h-y0)/(y1-y0 || 1), 0, 1)
  const miss = Math.hypot(eye.x+s*way.x, eye.z+s*way.z)
  // Above or below the wall the ray still enters the round; beside it, it passes the outline.
  if (miss < radius && flat > 1e-9) s -= Math.sqrt((radius*radius-miss*miss)/flat)
  const y = area.top+area.height*(high-bound(eye.y+s*way.y, low, high))/(high-low || 1)
  const front = Math.atan2(eye.x, eye.z)*unit, edge = unit*Math.acos(Math.min(1, radius/Math.hypot(eye.x, eye.z))), limit = .8*edge
  const x = bound(printDelta(Math.atan2(eye.x+s*way.x, eye.z+s*way.z)*unit-front, unit*tau), -edge, edge)
  const past = miss < radius ? x : Math.sign(x)*edge
  const off = printDelta(a.x-from.x, unit*tau)+past
  return {x: printDelta(front+bound(off, -limit, limit)-a.x, unit*tau), y: y-from.y}
}
function layerWorld(m, t, x, y) {
  return t.anchor ? m.localToWorld(onLastSheet(m, t.anchor, t.anchor.wrap ? wrapPlane(m, t, x, y) : anchorPoint(t.anchor, x, y))) : t.sticker ? stickerWorld(m, x, y) : surfaceWorld(m, x, y)
}
// Millimetres in one print unit along the two directions of the artwork.
function layerGrain(m, o, t) {
  const mm = typeof itemMillimetres === 'function' ? itemMillimetres(o) : 1
  const c = Math.cos(t.angle*rad), s = Math.sin(t.angle*rad), at = layerWorld(m, t, t.x, t.y)
  return [[c, s], [-s, c]].map(([x, y]) => at.distanceTo(layerWorld(m, t, t.x+x, t.y+y))*mm)
}
// Where the pointer took the artwork: a point of the untransformed drawing.
function layerGrab(m, o, key, hit, box, p, flow) {
  const t = o.layers[key]
  let g = flow?.grab
  if (!g && hit?.index === obj && !t.anchor?.wrap) {
    if (t.anchor && hit.child === t.anchor.child) g = anchorUV(t.anchor, new T.Vector3(...hit.localPoint))
    else if (!t.anchor && hit.slot === (t.sticker ? 5 : 0)) g = hit.uv
    if (g) g = {x: t.sticker || t.anchor ? g.x-t.x : printDelta(g.x-t.x, printPeriod(o.kind)), y: g.y-t.y}
  }
  if (!g && box) g = printPointer(box, p)
  g = rotate(g?.x || 0, g?.y || 0, -t.angle*rad)
  return {x: g.x/t.sx, y: g.y/t.sy}
}
function beginCarry(d, m, o, key) {
  const t = o.layers[key]
  if (!m || !t || !o[key] || key === 'art') return
  const from = {id: t.sticker ? hasStrap(o) ? 'strap' : 'back' : isDevice(o) ? t.anchor ? 'deck' : 'screen' :
    !flowNet(m) && t.anchor && m.children[0].geometry.userData.profile ? 'end'+t.anchor.child : 'body'}
  const grain = layerGrain(m, o, t)
  d.carry = {index: obj, key, value: o[key], layer: copy(t), role: printRole(o, key), ink: printInk(o, key) || printInk(o, 'logo'), font: printFont(o, key),
    size: [grain[0]*t.sx, grain[1]*t.sy], grab: layerGrab(m, o, key, d.hit, d.box, d.p, d.flow), home: from.id, at: from.id, brandSlot: o.brandSlot}
}
function takeLayer(o, key) {
  if (key.startsWith('print')) {
    delete o[key]
    delete o.layers[key]
  } else {
    if (key === 'logo') o.brandSlot = false
    o[key] = ''
  }
}
// Move the dragged layer when the pointer is over another carrier. True when it has moved.
function carryLayer(d, hit) {
  const c = d.carry, o = current(), next = hit && cur.s.items[hit.index], m = hit && models[hit.index]
  if (!c || !next || m?.item !== next) return false
  const to = carryPart(m, next, hit), P = new T.Vector3(...hit.localPoint)
  if (!to || (hit.index === obj && to.id === c.at)) return false
  const onFace = to.face || (to.side && !to.side.atlas), place = hit.index+to.id
  // A flat part that other parts hide from here takes no artwork.
  if (d.shut?.has(place)) return false
  const anchor = onFace && carryAnchor(m, hit, to.side, to.id !== 'body'), view = anchor?.hold ? partView(m, anchor) : undefined
  const back = hit.index === c.index && to.id === c.home
  if (view && !back) {
    const angle = c.layer.angle, art = dimensions(o, selected), grain = layerGrain(m, next, {anchor, angle, x: 0, y: 0})
    if (!takesArtwork(view, grain.map((v, i) => art[i]*c.size[i]/v), angle)) {
      (d.shut ||= new Set()).add(place)
      return false
    }
  }
  if (view?.lift) {
    // A lid lies lower than its rim: the plane goes to the middle of the lid, and the pointer stays on it.
    const n = new T.Vector3(...anchor.normal), way = P.clone().sub(m.worldToLocal(camera.position.clone()))
    P.addScaledVector(way, view.lift/n.dot(way))
    anchor.origin = new T.Vector3(...anchor.origin).addScaledVector(n, view.lift).toArray()
  }
  leaveBackLabel(next)
  takeLayer(o, selected)
  if (c.counter) { c.counter.item.counter = c.counter.value; delete c.counter }
  let key = c.key
  // Back on the face it came from, the layer takes its own coordinates and size again.
  let same = false
  if (back) {
    const t = next.layers[key] = copy(c.layer), a = t.anchor
    next[key] = c.value
    if (key === 'logo') next.brandSlot = c.brandSlot
    if (next.brandSlot === undefined) delete next.brandSlot
    const n = a && new T.Vector3(...a.normal)
    same = a ? onFace && n.dot(to.side ? to.side.n : carryNormal(m, hit)) > .999 && Math.abs(n.dot(P.clone().sub(new T.Vector3(...a.origin)))) < .01 : !onFace
    if (!same) {
      delete t.anchor
      if (onFace) t.anchor = anchor
    }
  } else {
    if (hit.index !== c.index || !key.startsWith('print')) {
      const before = next.counter
      next.counter ??= 0
      do key = 'print'+ ++next.counter
      while (next.layers[key])
      c.counter = {item: next, value: before}
    }
    const t = next.layers[key] = {...copy(c.layer), font: c.font}
    for (const k of ['anchor', 'sticker', 'along', 'flow', 'press', 'samplePose', 'corner']) delete t[k]
    if (c.role !== 'print') t.as = c.role
    if (!printImage(c.value)) t.color = c.ink
    next[key] = c.value
    if (to.sticker) t.sticker = true
    else if (onFace) t.anchor = anchor
  }
  const t = next.layers[key]
  // First under the pointer, then the size there, then the point the pointer holds.
  Object.assign(t, t.anchor ? anchorUV(t.anchor, P)
    : to.side ? mapPoint(to.side.atlas, P.dot(to.side.ex), P.dot(to.side.ey)) : hit.uv)
  if (!same) {
    const grain = layerGrain(m, next, t)
    if (grain.every(v => v > 1e-9)) [t.sx, t.sy] = grain.map((v, i) => c.size[i]/v)
  }
  const g = rotate(c.grab.x*t.sx, c.grab.y*t.sy, t.angle*rad)
  t.x -= g.x
  t.y -= g.y
  c.at = to.id
  d.view = same ? undefined : view
  obj = hit.index
  selected = key
  part = hitPart(next, hit.slot)
  return true
}

// New artwork goes to the face that is turned to the camera. The usual place stays while its face is turned
// to the camera no worse than the others, or almost so.
const faceLead = .15, roundLead = 45
// Where a new layer goes: null for the usual place, {main: true} for the usual place although the artwork
// next to it (home) is on a face turned away, or {anchor?, x, y, sx, sy, angle} on another face.
// The layer already has its artwork and its usual pose.
function cameraSpot(m, o, key, home) {
  if (!m || !canPlaceOnFace(o, key)) return null
  const t = {...o.layers[key], anchor: undefined}, from = home || t, eye = m.worldToLocal(camera.position.clone())
  const looks = (C, n) => n.dot(eye.clone().sub(C).normalize())
  if (m.children[0].geometry.userData.profile) return roundSpot(m, o, key, t, from, eye)
  if (paperStack(o) || sheetBends(o)) {
    const behind = !!from.anchor && from.anchor.normal[2] < -.9, view = sheetSides(m, eye)
    const stays = view[+behind] >= view[+!behind]-faceLead
    if (stays && !behind) return null
    if (!stays && behind) return {main: true}
    const stack = paperStack(o)
    // The sheets of a turned stack hide the back of each other.
    if (stack?.sheets > 1 && stack.twist) return null
    const {width, height, depth} = m.children[0].geometry.parameters
    const anchor = {child: 0, origin: [0, height/2, -depth/2], normal: [0, 0, -1], right: [-1, 0, 0], down: [0, -1, 0], unit: height/1152, paper: true}
    const half = [width/2/anchor.unit, 576], within = p => Math.abs(p.x) <= half[0] && Math.abs(p.y) <= half[1]
    return faceSpot(m, o, key, t, anchor, {half, middle: {x: 0, y: 0}, has: within, seen: within, spots: [{x: 0, y: 0}]})
  }
  const here = layerPlane(m, from), least = looks(here.C, here.n)+faceLead, faces = objectFaces(m, o)
  if (from.anchor) faces.push({...layerPlane(m, t), main: true})
  for (const f of faces) f.look = looks(f.C, f.n)
  // The folds of cloth turn one side by up to forty degrees.
  const better = faces.filter(f => f.look > least && f.look > 0 && f.n.dot(here.n) < (f.side || f.main ? .9 : .7)).sort((a, b) => b.look-a.look)
  // The face of the neighbour stays: the new artwork goes past it.
  if (home?.anchor && !home.anchor.wrap) better.push(...faces.filter(f => !f.main && f.n.dot(here.n) > .99 && Math.abs(f.C.clone().sub(here.C).dot(f.n)) < .05))
  for (const f of better) {
    if (f.main) return {main: true}
    const anchor = carryAnchor(m, {child: f.child, faceId: f.faceId, localPoint: f.C.toArray()}, f.side)
    const spot = faceSpot(m, o, key, t, anchor, partView(m, anchor), f.uv)
    if (spot) return spot
  }
  return null
}
function layerPlane(m, layer) {
  const at = (x, y) => m.worldToLocal(layerWorld(m, layer, x, y)), C = at(layer.x, layer.y)
  return {C, n: at(layer.x, layer.y+1).sub(C).cross(at(layer.x+1, layer.y).sub(C)).normalize()}
}
// How much the front and the back of a sheet are turned to the camera, bent or flat.
function sheetSides(m, eye) {
  const child = m.children[0], {index, attributes: {position}, groups} = child.geometry
  return [4, 5].map(side => {
    let seen = 0, whole = 0
    for (const g of groups) if (g.materialIndex === side) for (let i = g.start; i < g.start+g.count; i += 3) {
      const [a, b, c] = [0, 1, 2].map(j => new T.Vector3().fromBufferAttribute(position, index ? index.array[i+j] : i+j).applyMatrix4(child.matrix))
      const n = b.clone().sub(a).cross(c.clone().sub(a)), area = n.length()
      if (!area) continue
      whole += area
      seen += Math.max(0, n.dot(eye.clone().sub(a).normalize()))
    }
    return whole ? seen/whole : 0
  })
}
// Flat faces of an object that is not round: {C, n, child, side | faceId, uv?}. With uv the face has the main print.
function objectFaces(m, o) {
  const net = flowNet(m)
  if (net) return net.sides.map(side => {
    const C = side.ex.clone().multiplyScalar((side.L+side.R)/2).addScaledVector(side.ey, (side.U+side.D)/2).addScaledVector(side.n, side.off)
    const parts = new Map()
    for (const f of side.tris) parts.set(f.child, (parts.get(f.child) || 0)+f.area)
    return {C, n: side.n, side, child: [...parts].sort((a, b) => b[1]-a[1])[0][0],
      uv: side.atlas && (P => mapPoint(side.atlas, P.dot(side.ex), P.dot(side.ey)))}
  })
  const box = localBox(m), [middle, centre] = [box, localBox({children: [m.children[0]]})].map(b => b.min.clone().add(b.max).multiplyScalar(.5)), faces = []
  for (const axis of ['x', 'y', 'z']) for (const sign of [1, -1]) {
    // The middle of a key ring is empty: then the middle of its main print.
    const hit = [middle, centre].map(p => straightHit(m, p, axis, sign)).find(hit => hit && hit.slot !== 5 && carryNormal(m, hit)[axis]*sign > .9)
    if (!hit) continue
    const n = carryNormal(m, hit)
    faces.push({C: new T.Vector3(...hit.localPoint), n, child: hit.child, faceId: hit.faceId, uv: hit.slot === 0 && (() => hit.uv)})
  }
  return faces
}
// A badge without the strap it hangs on.
const ownParts = m => m.children.slice(0, m.userData?.badge)
function localBox(m) {
  const box = new T.Box3()
  for (const child of ownParts(m)) {
    if (!child.geometry) continue
    if (!child.geometry.boundingBox) child.geometry.computeBoundingBox()
    box.union(child.geometry.boundingBox.clone().applyMatrix4(child.matrix))
  }
  return box
}
// What a straight look at the object from one of its sides meets first, near this point.
function straightHit(m, point, axis, sign) {
  const from = point.clone(), to = point.clone()
  from[axis] += sign*50
  m.localToWorld(from)
  const ray = new T.Raycaster(from, m.localToWorld(to).sub(from).normalize()), hit = ray.intersectObjects(ownParts(m), true)[0]
  const child = hit ? m.children.indexOf(hit.object) : -1
  if (child < 0) return null
  const material = Array.isArray(hit.object.material) ? hit.object.material[hit.face.materialIndex] : hit.object.material
  const area = printWindow(m.name)
  return {child, faceId: hit.faceIndex, slot: material.slot, localPoint: m.worldToLocal(hit.point.clone()).toArray(),
    uv: hit.uv && {x: (hit.uv.x-.5)*2048/printScale(m.name), y: area.top+(1-hit.uv.y)*area.height}}
}
// The pose of a layer on a flat face: upright, of the same size in millimetres, inside the part in view.
function faceSpot(m, o, key, t, anchor, view, uv) {
  const art = dimensions(o, key), was = layerGrain(m, o, t), size = art.map((v, i) => v*(i ? t.sy : t.sx)*was[i])
  const span = [0, 1].map(i => 2*view.half[i]*anchor.unit)
  // The edge of a book or of a sheet is too thin for artwork.
  const whole = localBox(m).getSize(new T.Vector3())
  if (!(Math.min(...span) > .12*Math.max(whole.x, whole.y, whole.z))) return null
  if (view.lift) anchor.origin = new T.Vector3(...anchor.origin).addScaledVector(new T.Vector3(...anchor.normal), view.lift).toArray()
  const up = new T.Vector3(0, 1, 0).applyQuaternion(camera.quaternion).applyQuaternion(m.quaternion.clone().invert())
  const turn = (right, down) => Math.round(Math.atan2(up.dot(right), -up.dot(down))/rad/90)*90 || 0
  const angle = turn(new T.Vector3(...anchor.right), new T.Vector3(...anchor.down))
  // Artwork may have a turn of its own.
  const own = t.angle || 0, full = angle+own
  const grain = layerGrain(m, o, {anchor, angle, x: 0, y: 0}), units = size.map((v, i) => v/grain[i])
  if (!units.every(v => v > 0 && isFinite(v)) || (view.cells && !takesArtwork(view, units, full))) return null
  const middle = view.middle || ['x', 'y'].reduce((p, k) => {
    const all = view.cells.map(q => q[k])
    return {...p, [k]: (Math.min(...all)+Math.max(...all))/2}
  }, {})
  // Down the face in the same order as on the front, past the artwork that is already there.
  const n = new T.Vector3(...anchor.normal), taken = layerKeys(o).filter(k => k !== key && o[k] && !o.layers[k].sticker).map(k => layerPlane(m, o.layers[k]))
    .filter(q => q.n.dot(n) > .99 && Math.abs(q.C.clone().sub(new T.Vector3(...anchor.origin)).dot(n)) < .1).map(q => anchorUV(anchor, q.C))
  const step = Math.abs(angle)%180 ? 'x' : 'y', tall = 2*view.half[step === 'y' ? 1 : 0], back = Math.abs(angle) === 180 || angle === 90 ? -1 : 1
  const wants = [0, -.26, .26, -.13, .13, .4].map(v => ({...middle, [step]: middle[step]+back*v*tall}))
  const want = wants.find(p => taken.every(q => Math.hypot(q.x-p.x, q.y-p.y) > .11*tall)) || middle
  const [c, s] = [Math.cos, Math.sin].map(f => Math.abs(Math.round(f(full*rad)*1e6)/1e6))
  const box = [units[0]*c+units[1]*s, units[0]*s+units[1]*c]
  let k = Math.min(1, ...box.map((v, i) => 1.92*view.half[i]/v)), at
  for (; k > .2; k *= .92) {
    // The outer points of the grid lie on the edge of the artwork.
    const share = artworkShare(units.map(v => v*k*7/6), full, view.seen)
    if (share(want) === 1) { at = want; break }
    const good = view.spots.filter(q => share(q) === 1)
    if (good.length) { at = good.reduce((a, b) => Math.hypot(b.x-want.x, b.y-want.y) < Math.hypot(a.x-want.x, a.y-want.y) ? b : a); break }
  }
  if (!at) return null
  const spot = uv ? {...uv(anchorPoint(anchor, at.x, at.y)), angle: 0} : {...at, anchor, angle}
  if (uv) {
    const p = (x, y) => m.worldToLocal(layerWorld(m, spot, spot.x+x, spot.y+y)), O = p(0, 0)
    spot.angle = turn(p(1, 0).sub(O).normalize(), p(0, 1).sub(O).normalize())
  }
  const now = layerGrain(m, o, spot)
  return {...spot, angle: spot.angle+own, sx: size[0]*k/art[0]/now[0], sy: size[1]*k/art[1]/now[1]}
}
// A round object: the side of the wall that looks at the camera, or its lid or base seen from there.
function roundSpot(m, o, key, t, from, eye) {
  const box = localBox(m), period = printPeriod(o.kind), C = new T.Vector3(0, (box.min.y+box.max.y)/2, 0), way = eye.clone().sub(C).normalize()
  const wall = Math.hypot(way.x, way.z), sign = Math.sign(way.y) || 1, end = from.anchor && !from.anchor.wrap && Math.abs(from.anchor.normal[1]) > .9
  const over = end && way.y*from.anchor.normal[1]
  if (end ? over >= wall-faceLead : Math.abs(way.y) > wall+faceLead) {
    if (end) return null
    const edge = sign > 0 ? box.max.y : box.min.y, hit = straightHit(m, new T.Vector3(.01, C.y, .02), 'y', sign)
    // The floor of an open mug is not a lid.
    if (hit && Math.abs(hit.localPoint[1]-edge) < .2*(box.max.y-box.min.y) && carryNormal(m, hit).y*sign > .95 && roomyPart(m, hit)) {
      const anchor = carryAnchor(m, hit, undefined, true), spot = faceSpot(m, o, key, t, anchor, partView(m, anchor))
      if (spot) return spot
    }
  }
  const at = Math.atan2(way.x, way.z)/tau*period, home = end ? t.x : from.anchor ? null : from.x
  if (home === null) return null
  // Straight above or below the wall is turned nowhere.
  if (wall < .1 || Math.abs(printDelta(at-home, period)) <= roundLead/360*period) return end ? {main: true} : null
  const [w, h] = dimensions(o, key).map((v, i) => v*(i ? t.sy : t.sx)), best = []
  // Past the handle when it stands in front.
  for (const off of [0, 10, -10, 20, -20, 30, -30, 40, -40, 50, -50]) {
    const x = printDelta(at+off/360*period, period)
    let seen = 0
    for (const i of [-.5, -.25, 0, .25, .5]) for (const j of [-.5, 0, .5]) {
      const q = rotate(i*w, j*h, t.angle*rad), P = layerWorld(m, t, x+q.x, t.y+q.y), far = P.distanceTo(camera.position)
      const first = new T.Raycaster(camera.position.clone(), P.sub(camera.position).normalize()).intersectObjects(m.children, true)[0]
      if (first && Math.abs(first.distance-far) < .02) seen++
    }
    best.push({x, seen})
  }
  const most = Math.max(...best.map(b => b.seen))
  return {x: best.find(b => b.seen === most).x, y: t.y, sx: t.sx, sy: t.sy, angle: t.angle}
}
// The same for a scene that is not on the screen yet: a stand-in object under the camera of that scene.
function sceneSpot(s, o, key, home) {
  return canPlaceOnFace(o, key) ? inScene(s, o, m => cameraSpot(m, o, key, home)) : null
}
function inScene(s, o, look) {
  const m = buildObject(o.kind, o), kept = camera.clone()
  if (sheetBent(o)) bendSheet(m.children[0].geometry, o)
  m.item = o
  placeModel(m, o)
  m.updateMatrixWorld(true)
  try {
    aimCamera(camera, s, s.w, s.h)
    camera.updateMatrixWorld()
    return look(m)
  } finally {
    camera.copy(kept)
    camera.updateMatrixWorld()
  }
}
// Artwork for the logo or the text of an object in a scene that is not on the screen yet. When another face is
// turned to the camera, it becomes a layer there and the main print stays. False: the usual place.
// The same command again replaces its own artwork on that face, as it does on the main print.
function printToCamera(s, o, key, value, {scale, angle} = {}) {
  if (!canPlaceOnFace(o, key) || (key === 'logo' ? o.logo && !isMogupMark(o.logo) : o[key])) return false
  const mine = extraKeys(o).filter(k => {
    const a = o.layers[k].agent
    return a?.as === key && a.key === k && a.value === o[k]
  })
  const probe = {...o, print0: value, layers: {...o.layers}}
  for (const k of mine) delete probe.layers[k]
  const layer = probe.layers.print0 = printLayer(probe, value)
  // As large as it would be on the main print.
  const ratio = dimensions({...o, [key]: value}, key)[0]/dimensions(probe, 'print0')[0], asked = {scale, angle}
  let id
  const spot = inScene(s, probe, m => {
    const find = () => {
      const turn = angle ?? layer.angle
      layer.sx = (scale ?? o.layers[key].sx)*ratio
      layer.sy = layer.sx*layerStretch(o.kind, {})
      layer.angle = 0
      turnLayer(o.kind, layer, turn)
      return cameraSpot(m, probe, 'print0')
    }
    const first = find()
    if (!first) return null
    const there = layerPlane(m, first), round = m.children[0].geometry.userData.profile
    id = mine.find(k => {
      const {C, n} = layerPlane(m, o.layers[k])
      return round ? n.dot(there.n) > Math.cos(roundLead*rad) : n.dot(there.n) > .99 && Math.abs(C.sub(there.C).dot(there.n)) < .1
    })
    const was = id && o.layers[id].agent
    if (was?.scale == null && was?.angle == null) return first
    // The size and the turn asked for before stay.
    scale ??= was.scale
    angle ??= was.angle
    return find()
  })
  if (!spot) return false
  const pose = t => JSON.stringify([t.x, t.y, t.sx, t.sy, t.angle, t.anchor?.origin])
  const old = id && o.layers[id]
  if (!old) o.layers[id = nextPrint(o)] = layer
  const t = o.layers[id], {sx, sy} = spot
  // What a person has moved, resized or turned stays so, also after the next command.
  const moved = !!old && pose(old) !== old.agent.pose
  if (!moved) takeSpot(o, id, spot)
  else {
    if (asked.angle != null) turnLayer(o.kind, t, spot.angle)
    if (asked.scale != null) Object.assign(t, {sx, sy})
  }
  o[id] = value
  t.agent = {as: key, key: id, value, scale, angle, pose: moved ? old.agent.pose : pose(t)}
  return true
}
function sameFace(a, b) {
  const n = new T.Vector3(...a.normal)
  return n.dot(new T.Vector3(...b.normal)) > .99 && Math.abs(new T.Vector3(...a.origin).sub(new T.Vector3(...b.origin)).dot(n)) < .1
}
// Two layers on one side of the object. The wall of a round object is one side all around. Parallel faces at
// different depths, such as the glass of a shop window and the light box above it, are two sides.
function sameSide(o, a, b) {
  if (!a.sticker !== !b.sticker) return false
  const m = models.find(m => m.item === o), p = products[o.kind], soft = ['garment', 'tote'].includes(p?.shape) || p?.shape === 'box' && !flowNet(m)
  // Cloth and soft bags have no flat sides: there a side is all that faces the same way.
  const near = (n, k, off) => n.dot(k) > (soft ? .7 : .99) && (soft || Math.abs(off) < .02)
  const flat = t => t.anchor && !t.anchor.wrap
  if (flat(a) && flat(b)) {
    const [n, k, A, B] = [a.anchor.normal, b.anchor.normal, a.anchor.origin, b.anchor.origin].map(v => new T.Vector3(...v))
    return near(n, k, A.sub(B).dot(n))
  }
  const main = !flat(a) && !flat(b)
  // The main print covers one side, but three walls of a hexagonal box.
  if (!m || m.children[0].geometry.userData.profile || main && !flowNet(m)) return main
  const [A, B] = [a, b].map(t => layerPlane(m, t))
  return near(A.n, B.n, A.C.sub(B.C).dot(A.n))
}
const localEye = m => m?.worldToLocal(camera.position.clone())
// A clicked place serves new artwork until the object or the camera turns.
function faceInView({item, hit, eye}) {
  const m = models.find(m => m.item === item), now = localEye(m)
  if (!now || !eye || !hit.localPoint) return true
  const point = new T.Vector3(...hit.localPoint)
  return now.sub(point).angleTo(eye.clone().sub(point)) < 15*rad
}
function takeSpot(o, key, spot) {
  const t = o.layers[key]
  delete t.anchor
  delete t.flow
  Object.assign(t, spot)
  markFlow(o, key)
}
