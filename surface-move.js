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
  const child = m.children[hit.child], {index, attributes: {position}} = child.geometry
  const [a, b, c] = [0, 1, 2].map(i => {
    const n = hit.faceId*3+i
    return new T.Vector3().fromBufferAttribute(position, index ? index.array[n] : n).applyMatrix4(child.matrix)
  })
  return b.sub(a).cross(c.sub(a)).normalize()
}
// A plane for artwork on a flat face. Its axes follow the face and read upright from the camera.
function carryAnchor(m, hit, side, level) {
  const origin = new T.Vector3(...hit.localPoint), n = side ? side.n.clone() : carryNormal(m, hit)
  const eye = m.worldToLocal(camera.position.clone())
  if (!side && n.dot(eye.sub(origin)) < 0) n.negate()
  // The rounded edge of a lid or a deck: the plane is that of the whole part.
  if (level) n.set(0, Math.sign(n.y), 0)
  const up = new T.Vector3(0, 1, 0).applyQuaternion(camera.quaternion).applyQuaternion(m.quaternion.clone().invert())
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
  const child = m.children[anchor.child], {index, attributes: {position}} = child.geometry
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
  const size = 40, wide = 96, faces = partFaces(m, anchor, m.worldToLocal(camera.position.clone())), all = faces.flat()
  const range = (points, k) => points.reduce(([a, b], p) => [Math.min(a, p[k]), Math.max(b, p[k])], [Infinity, -Infinity])
  const [x, y] = ['x', 'y'].map(k => range(all, k)), step = {x: (x[1]-x[0])/size, y: (y[1]-y[0])/size}
  const depth = new Float64Array(size*size).fill(-Infinity), open = new Uint8Array(size*size)
  for (const v of faces) fillCells(depth, size, ...v.map(p => ({x: (p.x-x[0])/step.x, y: (p.y-y[0])/step.y, z: p.z})))
  const cell = p => {
    const i = Math.floor((p.x-x[0])/step.x), j = Math.floor((p.y-y[0])/step.y)
    return i >= 0 && j >= 0 && i < size && j < size ? j*size+i : -1
  }
  const centre = i => ({x: x[0]+(i%size+.5)*step.x, y: y[0]+(Math.floor(i/size)+.5)*step.y})
  // Places on the screen, with the nearness to the eye as z.
  const lens = m.matrixWorld.clone().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(m.matrixWorld)
  const look = ({x, y, z}, {elements: e}) => {
    const near = 1/(e[3]*x+e[7]*y+e[11]*z+e[15])
    return {x: (e[0]*x+e[4]*y+e[8]*z+e[12])*near, y: (e[1]*x+e[5]*y+e[9]*z+e[13])*near, z: near}
  }
  const n = new T.Vector3(...anchor.normal), spots = []
  depth.forEach((z, i) => {
    const p = centre(i)
    if (z > -Infinity) spots.push({i, ...look(anchorPoint(anchor, p.x, p.y).addScaledVector(n, z), lens)})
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
  for (const s of spots) {
    const q = onGrid(s), i = Math.min(wide-1, Math.floor(q.y))*wide+Math.min(wide-1, Math.floor(q.x))
    // Other parts are in front of it, or its own rim is.
    if (own[i] > front[i] && s.z*1.004 > own[i]) open[s.i] = 1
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
  const {geometry, matrix} = m.children[anchor.child], P = new T.Vector3()
  if (!m.children[0].geometry.userData.profile) {
    if (!geometry.boundingBox) geometry.computeBoundingBox()
    P.copy(geometry.boundingBox.min).add(geometry.boundingBox.max).multiplyScalar(.5).applyMatrix4(matrix)
  }
  return anchorUV(anchor, P).x
}
// Artwork on the back of a stack is seen on its lowest sheet.
function onLastSheet(m, anchor, p) {
  if (!(paperStack(m.item)?.sheets > 1) || anchor.normal[2] > -.9) return p
  return p.applyMatrix4(m.children[0].matrix.clone().invert()).applyMatrix4(m.children.at(-1).matrix)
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
  const from = {id: t.sticker ? 'back' : isDevice(o) ? t.anchor ? 'deck' : 'screen' :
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
    for (const k of ['anchor', 'sticker', 'along', 'flow', 'press', 'samplePose']) delete t[k]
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
