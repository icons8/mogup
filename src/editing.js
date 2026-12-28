// Local coordinates are measured in print texture pixels, origin at the top centre.
const stage = $('#viewport'),
  overlay = $('#overlay'),
  rad = Math.PI / 180
let cameraMode = false, cameraGrid = false
let selectedFace
let drag = null,
  frameBox = null
const bound = (n, a, b) => Math.min(b, Math.max(a, n))
const rotate = (x, y, a) => ({ x: x * Math.cos(a) - y * Math.sin(a), y: x * Math.sin(a) + y * Math.cos(a) })
const flatModel = (o) => !!formats[o.kind] || ['tag', 'box', 'book'].includes(o.kind)

function projectOnCanvas(p) {
  p.project(camera)
  // Match pick() even when the fitted canvas has fractional CSS dimensions.
  const { width, height } = photo.getBoundingClientRect()
  return { x: ((1 + p.x) * width) / 2, y: ((1 - p.y) * height) / 2 }
}
// The mesh of the main artwork. A soft keyring starts with its edge and a cap with its crown.
function printMesh(m) {
  const main = c => [].concat(c.material).some(mat => mat.slot === 0)
  return main(m.children[0]) ? m.children[0] : m.children.find(main) || m.children[0]
}
// Where a point of the artwork lies on the mesh: read from its texture coordinates, so it is always where the print is.
// Past the edge the nearest triangle goes on.
function printedPoint(mesh, u, v) {
  const {index, groups, attributes: {position, uv}} = mesh.geometry, list = Array.isArray(mesh.material)
  let best = -Infinity, found
  for (const g of list ? groups : [{start: 0, count: index?.count ?? position.count}]) {
    if (list && mesh.material[g.materialIndex]?.slot !== 0) continue
    for (let i = g.start; i < g.start + g.count && best < 0; i += 3) {
      const t = [i, i+1, i+2].map(n => index ? index.getX(n) : n)
      const [a, b, c] = t.map(n => [uv.getX(n) - u, uv.getY(n) - v])
      const s = [b[0]*c[1] - b[1]*c[0], c[0]*a[1] - c[1]*a[0], a[0]*b[1] - a[1]*b[0]], total = s[0] + s[1] + s[2]
      if (Math.abs(total) < 1e-12) continue
      const low = Math.min(...s.map(n => n / total))
      if (low > best) { best = low; found = [t, s.map(n => n / total)] }
    }
  }
  if (!found) return null
  const p = new T.Vector3()
  found[0].forEach((n, i) => p.addScaledVector(new T.Vector3().fromBufferAttribute(position, n), found[1][i]))
  return p
}
function surfaceWorld(m, x, y) {
  const mesh = printMesh(m), geo = mesh.geometry
  if (geo.userData.surface) {
    const u = .5+x*printScale(m.name)/2048, v = 1-y/1152, {tag, film, opening} = products[m.name] || {}
    // The hanging tag is printed in the left margin of the page, beside the bag.
    const p = tag && u < .5-film.wide/2/opening[0] && printedPoint(mesh, u, v)
    return p ? mesh.localToWorld(p) : geo.userData.surface(u, v).applyMatrix4(m.matrixWorld)
  }
  const profile = geo.userData.profile
  let p
  // The size of the first mesh says nothing about artwork on another one, nor about a watch face far in front of the middle.
  if (!profile && (mesh !== m.children[0] || m.name === 'watch46')) {
    p = printedPoint(mesh, .5+x*printScale(m.name)/2048, 1-y/1152)
    if (p) return mesh.localToWorld(p)
  }
  if (!profile) {
    const { width, height, depth } = geo.parameters
    const bottom = m.lid || products[m.name]?.opening ? m.children[0].position.y-height/2 : 0
    p = new T.Vector3((width * x * printScale(m.name)) / 2048, height * (1 - y / 1152) + bottom, depth / 2)
  } else {
    const area = printWindow(m.name)
    const first = profile[0][1],
      top = profile.at(-1)[1],
      h = top - ((y - area.top) / area.height) * (top - first)
    let j = 1
    while (j < profile.length - 1 && profile[j][1] < h) j++
    const [r0, y0] = profile[j - 1],
      [r1, y1] = profile[j]
    const radius = r0 + (r1 - r0) * bound((h - y0) / (y1 - y0 || 1), 0, 1)
    const a = (x * printScale(m.name) * tau) / 2048
    p = new T.Vector3(radius * Math.sin(a), h, radius * Math.cos(a))
  }
  return p.applyMatrix4((m.lid || m).matrixWorld)
}
function surfacePoint(m, x, y) {
  return projectOnCanvas(surfaceWorld(m, x, y))
}
function pointerRay(clientX, clientY) {
  const r = photo.getBoundingClientRect(),
    ray = new T.Raycaster()
  ray.setFromCamera(
    { x: ((clientX - r.left) / r.width) * 2 - 1, y: 1 - ((clientY - r.top) / r.height) * 2 },
    camera,
  )
  return ray
}
function pick(clientX, clientY) {
  const ray = pointerRay(clientX, clientY)
  const hit = ray.intersectObjects(models, true)[0]
  if (!hit) return null
  const m = hit.object.parent,
    index = cur.s.items.indexOf(m.item),
    o = m.item
  if (index < 0) return null
  const mat = Array.isArray(hit.object.material)
    ? hit.object.material[hit.face.materialIndex]
    : hit.object.material
  // An inner sheet of a stack repeats the top one: the same place on it, but never its artwork.
  const place = paperStack(o) ? m.children.indexOf(hit.object) : 0
  const sheet = place === m.children.length-1 && hit.face.materialIndex === 5 ? 0 : place
  if (place) {
    m.children[0].localToWorld(hit.object.worldToLocal(hit.point))
    hit.object = m.children[0]
  }
  const child=m.children.indexOf(hit.object),spot=m.worldToLocal(hit.point.clone());
  const localPoint=(unfoldHit(m,child,hit.faceIndex,spot)?.point || spot).toArray();
  const sticker = mat.slot === 5
  const width = sticker ? stickerWidth(o, m.userData.sheet) : 2048 / printScale(o.kind)
  const area = printWindow(o.kind)
  const uv = { x: (hit.uv.x - 0.5) * width, y: area.top + (1 - hit.uv.y) * area.height }
  let layer = 'object'
  const anchored = layerKeys(o).some(k=>o.layers[k].anchor), places = canPlaceOnFace(o,'logo')
  const address = places && mat.slot!==0 || anchored ? faceAnchor(m,hit) : null
  const face = mat.slot!==0 ? address : null, anchor = places ? face : null
  if (!sheet && (mat.slot === 0 || sticker || face)) {
    for (const key of layerKeys(o)) {
      const flowing = o.layers[key].flow && flowLayerHit(m,o,key,child,hit.faceIndex,localPoint)
      if (flowing) { layer = key; break }
      if (flowing === false) continue
      const layerWrap=o.layers[key].anchor?.wrap;
      if(o[key] && layerWrap){
        const t=o.layers[key],d=m.gpu.decals.get(key);
        if(t.anchor.child!==child || !d?.chart?.accepts(hit.faceIndex)) continue;
        const q=d.chart.coord(localPoint);if(q.dist>d.chart.scale*.0015)continue;
        const a=rotate(printDelta(q.u/t.anchor.unit-t.x,d.w),q.v/t.anchor.unit-t.y,-t.angle*rad),[w,h]=dimensions(o,key);
        if(Math.abs(a.x)<=w*Math.abs(t.sx)/2 && Math.abs(a.y)<=h*Math.abs(t.sy)/2){layer=key;break}
        continue;
      }
      if (!o[key] || !!o.layers[key].sticker !== sticker) continue
      const t = o.layers[key]
      if (t.anchor ? !address || !anchorChildHit(m,t.anchor,address.child) || new T.Vector3(...t.anchor.normal).dot(new T.Vector3(...address.normal))<.4 : face && !sticker) continue
      const point = t.anchor ? anchorUV(t.anchor,new T.Vector3(...address.origin)) : uv
      const local = rotate(printDelta(point.x - t.x,t.anchor || sticker ? 0 : printPeriod(o.kind)), point.y - t.y, -t.angle * rad),
        [w, h] = dimensions(o, key)
      if (Math.abs(local.x) <= (w * t.sx) / 2 && Math.abs(local.y) <= (h * t.sy) / 2) {
        layer = key
        break
      }
    }
  }
  return { index, layer, uv, slot: mat.slot, anchor,child,sheet,localPoint,faceId:hit.faceIndex,faceAddress:placingLayer?.wrapKey ? faceAnchor(m,hit):null }
}
// Artwork that is being dragged stays on its own sheet when the pointer crosses the corners of the others.
function pickPrint(e) {
  const hit = pick(e.clientX, e.clientY)
  return hit?.sheet ? null : hit
}
function hitPart(o, slot) {
  if ((slot === 3 || slot === 5) && isDevice(o)) return 1
  if (hasStrap(o) && (slot === 5 || slot === strapSlot)) return 3
  return parts[o.kind][slot] ? slot : 0
}
function boundsOf(points, angle = 0) {
  const aligned = points.map((p) => rotate(p.x, p.y, -angle))
  const xx = aligned.map((p) => p.x),
    yy = aligned.map((p) => p.y)
  const x0 = Math.min(...xx),
    x1 = Math.max(...xx),
    y0 = Math.min(...yy),
    y1 = Math.max(...yy)
  return {
    ...rotate((x0 + x1) / 2, (y0 + y1) / 2, angle),
    w: Math.max(34, x1 - x0 + 10),
    h: Math.max(26, y1 - y0 + 10),
    angle,
  }
}
function projectedExtents(m) {
  const vp = camera.projectionMatrix.clone().multiply(camera.matrixWorldInverse)
  const matrix = vp.clone(), point = new T.Vector3()
  let left = Infinity, right = -Infinity, top = -Infinity, bottom = Infinity
  for (const child of m.children) {
    const pos = child.geometry.attributes.position
    matrix.multiplyMatrices(vp, child.matrixWorld)
    for (let i = 0; i < pos.count; i++) {
      point.fromBufferAttribute(pos,i).applyMatrix4(matrix)
      left = Math.min(point.x,left)
      right = Math.max(point.x,right)
      top = Math.max(point.y,top)
      bottom = Math.min(point.y,bottom)
    }
  }
  return {left,top,right,bottom}
}
function objectFrame(m) {
  const w = photo.clientWidth / 2, h = photo.clientHeight / 2
  const {left,top,right,bottom}=projectedExtents(m)
  return boundsOf([{x:(1+left)*w, y:(1-top)*h}, {x:(1+right)*w, y:(1-bottom)*h}])
}
function layerFrame(m, o, key) {
  const t = o.layers[key],
    [w, h] = dimensions(o, key)
  const world = t.anchor?.wrap ? (m,x,y)=>m.localToWorld(wrapPlane(m,t,x,y)) : t.anchor ? (m,x,y)=>{
    const p=anchorPoint(t.anchor,x,y)
    if (t.anchor.paper && m.gpu.paper?.curve) {
      const h=m.children[0].position.y
      m.gpu.paper.curve.map(p.x,p.y-h,p.z,p)
      p.y+=h
    }
    return m.localToWorld(onLastSheet(m,t.anchor,p))
  } : t.sticker ? stickerWorld : surfaceWorld
  const centre = projectOnCanvas(world(m, t.x, t.y))
  const r = photo.getBoundingClientRect()
  let hit = pick(centre.x + r.left, centre.y + r.top)
  // Artwork at the edge of a lid: any part of it in view is enough for the frame.
  if (!drag && t.anchor?.hold) for (let i = 0; i < 25; i++) {
    if (hit?.index === obj && hit.child === t.anchor.child) break
    const v = rotate((i%5-2)*.2*w*t.sx, (Math.floor(i/5)-2)*.2*h*t.sy, t.angle*rad), q = projectOnCanvas(world(m, t.x+v.x, t.y+v.y))
    hit = pick(q.x + r.left, q.y + r.top)
  }
  // Artwork over an edge: its centre may lie on the bevel, next to the face the frame belongs to.
  const flows = t.flow && flowsLayer(o, key) && hit?.index === obj &&
    m.localToWorld(foldPoint(m, hit.child, new T.Vector3(...hit.localPoint))).distanceTo(world(m, t.x, t.y)) < flowNet(m)?.scale*.03
  if (!drag && !flows && (!hit || hit.index !== obj || (t.anchor ? !anchorChildHit(m,t.anchor,hit.child) : hit.slot !== (t.sticker ? 5 : 0) || Math.abs(printDelta(hit.uv.x-t.x,t.sticker?0:printPeriod(o.kind))) > 65))) return null
  const width = w * t.sx, height = h * t.sy, rotation = t.angle * rad
  // Fit a single plane over the printable patch. On a cylinder use the
  // visible chord (at most half a turn), not a tangent of unbounded width.
  const u = rotate(width / 2, 0, rotation), v = rotate(0, height / 2, rotation)
  const rx = Math.abs(u.x) + Math.abs(v.x), ry = Math.abs(u.y) + Math.abs(v.y)
  const curved = !t.anchor && m.children[0].geometry.userData.profile
  const span = curved ? Math.min(rx, 512 / printScale(m.name)) : rx
  const point = (a,b) => world(m, t.x + a * span, t.y + b * ry)
  const start = point(-1,0), end = point(1,0)
  const origin = start.clone().lerp(end, .5)
  const across = end.sub(start).multiplyScalar(.5 / rx)
  const down = point(0,1).sub(point(0,-1)).multiplyScalar(.5 / ry)
  const position = (a,b) => projectOnCanvas(origin.clone()
    .addScaledVector(across, a*u.x+b*v.x).addScaledVector(down, a*u.y+b*v.y))
  const center = position(0,0), left = position(-1,-1), right = position(1,-1)
  const angle = Math.atan2(right.y-left.y, right.x-left.x)
  const offset = (a,b) => {
    const p = position(a,b)
    return rotate(p.x-center.x, p.y-center.y, -angle)
  }
  const points = [[-1,-1],[1,-1],[1,1],[-1,1]].map(([a,b]) => offset(a,b))
  const box = boundsOf(points)
  // The bounding rectangle only positions the controls. The outline and hit
  // area use the same four projected corners as the artwork.
  return {...center, angle, w:box.w, h:box.h, points, offset, origin, across, down}
}
function printPointer(box, pt) {
  const {origin, across, down} = box
  const ray = new T.Raycaster()
  ray.setFromCamera({x:2*pt.x/photo.clientWidth-1, y:1-2*pt.y/photo.clientHeight}, camera)
  const {origin:eye, direction} = ray.ray
  const normal = across.clone().cross(down)
  const denom = normal.dot(direction)
  if (Math.abs(denom) < 1e-6 * normal.length()) return null
  const delta = eye.clone().sub(origin)
  delta.addScaledVector(direction, -normal.dot(delta)/denom)
  return {x: delta.clone().cross(down).dot(normal)/normal.lengthSq(),
    y: across.clone().cross(delta).dot(normal)/normal.lengthSq()}
}
function selectLayer(key, nextTool = 'select') {
  leaveBackLabel(current(), key)
  adding = false
  selectedFace = null
  selected = key
  tool = nextTool
  // Layers live in Material. An object keeps that tab when it is already open.
  if (key !== 'object') panel = 'material'
  else if (panel !== 'material') panel = 'item'
  sidebar()
  head()
  context()
  inspector()
  draw()
}
function objectTurn(o) {
  const pose = new T.Group()
  pose.rotation.set((o.pitch || 0) * rad, (o.yaw || 0) * rad, (o.roll || 0) * rad, 'YXZ')
  return pose.quaternion
}
function startTurn(o) {
  if (o.start) return o.start
  // Saved before the turn was recorded: how a lying object was placed is unknown, so its turn counts as the start.
  if (Math.abs(Math.cos((o.pitch || 0) * rad) * Math.cos((o.roll || 0) * rad)) < Math.SQRT1_2) return turnOf(o)
  if (isFolder(o)) return { pitch: 0, yaw: foldYaw(o), roll: 0 }
  const kind = retiredModels[o.kind] || o.kind
  const { pitch = 0, yaw = 0, roll = 0 } = samples.find(s => s.items[0].kind === kind)?.items[0] || {}
  return { pitch, yaw, roll }
}
const isTurned = o => objectTurn(o).angleTo(objectTurn(startTurn(o))) > .05 * rad
function resetTurn(s, o) {
  const held = holdFloor(s), tilted = o.roll || o.pitch
  Object.assign(o, startTurn(o))
  // From the floor it returns to the height of a new object, from the air it keeps its height.
  if (hasFloor(s) && tilted && !o.roll && !o.pitch && !held.floor && Math.abs(held.above(o)) < .001) o.y = 0
  held.apply()
}
// Only the drag sensitivity depends on perspective at the object's position.
function axisScale(box, dir) {
  const vp = camera.projectionMatrix.clone().multiply(camera.matrixWorldInverse).elements
  const [cx, cy, , dw] = [0,1,2,3].map(row => dir.x * vp[row] + dir.y * vp[row + 4] + dir.z * vp[row + 8])
  const w = photo.clientWidth / 2, h = photo.clientHeight / 2
  const dx = w * cx - (box.x - w) * dw
  const dy = -h * cy - (box.y - h) * dw
  return {length: Math.hypot(dx, dy), dw}
}
function rotationBasis(view) {
  return [0,1,2].map(i => new T.Vector3().setComponent(i, 1).applyQuaternion(view))
}
function rotationRing(basis, i, radius) {
  const u = basis[(i+1)%3], v = basis[(i+2)%3]
  // Projecting a unit circle yields an ellipse with minor radius |normal.z|.
  const normal = basis[i], theta = Math.atan2(normal.x, normal.y)
  const x = radius * Math.cos(theta), y = radius * Math.sin(theta)
  const arc = `A${radius} ${radius * Math.abs(normal.z)} ${theta/rad} 0 1 `
  const ring = `M${x} ${y}${arc}${-x} ${-y}${arc}${x} ${y}Z`
  return {
    shape: '<path d="'+ring+'"/><path d="'+ring+'" stroke="transparent" stroke-width="10"/>',
    data: ` data-ux="${u.x}" data-uy="${-u.y}" data-vx="${v.x}" data-vy="${-v.y}"`,
  }
}
function ringTangent(node, radius, x, y) {
  const {ux, uy, vx, vy} = node.dataset
  const u = {x: ux * radius, y: uy * radius}, v = {x: vx * radius, y: vy * radius}
  let best = Infinity, theta = 0
  for (let n = 0; n < 128; n++) {
    const t = n * Math.PI / 64
    const d = Math.hypot(x - u.x * Math.cos(t) - v.x * Math.sin(t), y - u.y * Math.cos(t) - v.y * Math.sin(t))
    if (d < best) { best = d; theta = t }
  }
  return {x: -u.x * Math.sin(theta) + v.x * Math.cos(theta), y: -u.y * Math.sin(theta) + v.y * Math.cos(theta)}
}
// A turn goes in steps of 10° to round numbers. Shift keeps its 15°, Alt (Option) turns by whole degrees.
const turnStep = e => e.shiftKey ? 15 : e.altKey ? 1 : 10
const toStep = (n, step) => Math.round(n / step) * step || 0
// The stored angle that a turn around this axis of the object adds to. Only then a round number can be reached.
function turnedAngle(o, axis, turntable) {
  const pitch = o.pitch || 0, roll = o.roll || 0
  return axis === 'z' && !turntable ? roll : turntable || !pitch && !roll ? (axis === 'x' && !turntable ? pitch : o.yaw || 0) : axis === 'x' && !roll ? pitch : 0
}
function spinAngle(t, dx, dy) {
  const length = Math.hypot(t.x,t.y)
  return length < 10 ? (dx-dy)*.8*rad : (dx*t.x + dy*t.y) / (length * Math.max(length,32))
}
// Bring a drawn part to its new markup without building it again: a button put into the page makes the browser
// work out the styles of the whole page.
function redrawPart(old, next) {
  if (old.nodeName !== next.nodeName || old.childNodes.length !== next.childNodes.length) return old.replaceWith(next)
  if (old.nodeType !== 1) {
    if (old.data !== next.data) old.data = next.data
    return
  }
  for (const name of old.getAttributeNames()) if (!next.hasAttribute(name)) old.removeAttribute(name)
  for (const name of next.getAttributeNames()) if (old.getAttribute(name) !== next.getAttribute(name)) old.setAttribute(name, next.getAttribute(name))
  ;[...next.childNodes].forEach((node, i) => redrawPart(old.childNodes[i], node))
}
let drawnFrame = '', drawnAxis
function showSelection(motion) {
  // Under the hand the outline is only drawn, nothing in it moves by itself.
  if (motion === true) return drawSelection(motion)
  const before = motionBefore(overlay)
  drawSelection(motion)
  motionAfter(overlay, before)
}
function drawSelection(motion) {
  // Everything is measured before the outline is replaced: a measure after it lays out the whole page again.
  const before = drawnFrame, clear = () => { overlay.innerHTML = '' }
  drawnFrame = ''
  overlay.style.width = photo.style.width
  overlay.style.height = photo.style.height
  frameBox = null
  photo.style.cursor = cameraMode ? 'grab' : ({ select: 'default', move: 'move', scale: 'nwse-resize' })[tool] || 'grab'
  if (placingLayer && (placingLayer.place ? placingLayer.item!==current() || (placingLayer.wrapKey? selected!==placingLayer.wrapKey:selected!=='object') :
      placingLayer!==current()?.layers[selected])) placingLayer=null
  if (placingLayer) {
    photo.style.cursor='crosshair'
    overlay.innerHTML=btn('placeFace',tr('editing.chooseASpotOnThe'),'face')
    return
  }
  if (backEditing()) {
    const m = models.find(m => m.item === current())
    if (m) { clear(); return backSelection(current(), m) }
  }
  if (cameraMode || (panel !== 'item' && panel !== 'material') || tool === 'pan' || !selected || $('main').classList.contains('full')) return clear()
  const o = current(),
    m = models.find(m => m.item === o),
    isObject = selected === 'object'
  if (!m || (!isObject && !o[selected])) return clear()
  const box = isObject ? objectFrame(m) : layerFrame(m, o, selected)
  if (!box) {
    overlay.innerHTML = btn('face', icon('Focus', 15) + tr('editing.showArtwork'), 'face')
    return
  }
  frameBox = box
  const { x, y, w, h, angle } = box
  const locked = (isObject ? o : o.layers[selected]).locked
  const corners = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ]
  if (!locked) corners.push([-1, 0], [1, 0], [0, -1], [0, 1])
  const handles = corners
    .map(
      ([a, b]) => {
        const pos = isObject ? {x:a*(w/2-1.5), y:b*(h/2-1.5)} : box.offset(a,b)
        return '<i data-handle="resize" data-x="' +
        a +
        '" data-y="' +
        b +
        '" style="left:' +
        (w/2+pos.x) +
        'px;top:' +
        (h/2+pos.y) +
        'px;cursor:' +
        (!a ? 'ns' : !b ? 'ew' : a === b ? 'nwse' : 'nesw') +
        '-resize" title="'+tr('editing.resize')+'"></i>'
      }
    )
    .join('')
  const label = locked ? tr('editing.unlockProportions') : tr('editing.lockProportions')
  let reading = Math.round(w) + ' × ' + Math.round(h)
  if (drag?.axis) {
    // How far this gesture went around the axis or along it.
    reading = axisName[drag.axis] + '  ' + (drag.op === 'spin' ? Math.round(drag.path) + '°' : drag.path.toFixed(2))
  } else if (drag?.op === 'rotate') {
    reading = Math.round(isObject ? o.yaw : o.layers[selected].angle) + '°'
  } else if (drag?.op === 'turn') {
    reading = 'X ' + Math.round(o.pitch) + '°  Z ' + Math.round(o.yaw) + '°'
  }
  const turnName = isObject ? tr('editing.rotateObject') : tr('editing.rotate')
  const status = drag?.moved ? '<output class="readout">' + reading + '</output>' : ''
  const centerTool = tool === 'rotate' ? ['RotateCw', tr('editing.rotateObject')] : ['MoveDiagonal2', tr('editing.resizeObject')]
  const name = isObject
    ? kindName(o.kind)
    : selected === 'art'
      ? tr('editing.illustration')
      : printImage(o[selected])
        ? tr('editing.image')
        : tr('editing.text')
  const area = stage.getBoundingClientRect(), dock = $('#context .dock')?.getBoundingClientRect(), axis = $('#axis').getBoundingClientRect().x
  const outline = isObject ? '' : box.points.map(p => (w/2+p.x)+','+(h/2+p.y)).join(' ')
  const frame =
    '<div class="bounds' + (isObject ? '' : ' printBounds') + '" data-motion="bounds:' + motionId(o) + ':' + selected + '" aria-label="' +
    name +
    '" style="width:' +
    w +
    'px;height:' +
    h +
    'px;left:' +
    x +
    'px;top:' +
    y +
    'px;transform:translate(-50%,-50%) rotate(' +
    angle +
    'rad)">' +
    (isObject
      ? '<span class="partTag">' +
        builtInName(partsOf(o)[part]) +
        '</span>' + (tool === 'scale' ? '' : objectAxes()) + (tool==='select' || tool==='move' ? '' : '<button class="moveObject" data-handle="move" aria-label="' + centerTool[1] + '" title="' + centerTool[1] + '">' +
        icon(centerTool[0], 15) +
        '</button>')
      : '<svg width="100%" height="100%"><polygon class="halo" points="' + outline + '"/><polygon class="interior" data-handle="move" points="' + outline +
        '"><title>'+tr('editing.move')+' · ' + name + '</title></polygon></svg>') +
    handles +
    (isObject && tool === 'scale' ? '' : '<button type="button" ' + (isObject ? 'data-handle="spin" data-axis="y"' : 'data-handle="rotate"') +
    ' title="' + turnName + '" aria-label="'+turnName+'" class="rotation">' +
    icon('RotateCw', 16) +
    '</button>') +
    (isObject ? '<output class="axisTip"></output>' : '') +
    btn(
      'lock',
      icon(locked ? 'LockKeyhole' : 'LockKeyholeOpen', 15),
      'lock ' + (isObject && w < 150 ? 'offset ' : '') + (locked ? 'locked' : ''),
      label,
    ) +
    (isObject && isTurned(o) ? btn('resetTurn', icon('RotateCcw', 15), 'resetTurn', tr('editing.resetRotation')) : '') +
    status +
    '</div>'
  // While a finish is dragged the outline stands still, and so do its buttons.
  const place = isObject ? [overlay.style.width, overlay.style.height, ...[area, dock].flatMap(r => r ? [r.x, r.y, r.width, r.height] : 0), frame].join() : ''
  if (motion === true && place && place === before) {
    drawnFrame = before
    // The camera axes go back to their corner when the toolbar hides, and the reset button may be there.
    if (axis !== drawnAxis) placeResetTurn()
    drawnAxis = axis
    return
  }
  if (motion === true && isObject && before) {
    const next = document.createElement('template')
    next.innerHTML = frame
    overlay.classList.add('moving')
    redrawPart(overlay.firstChild, next.content.firstChild)
  } else {
    overlay.classList.remove('moving')
    overlay.innerHTML = frame
  }
  drawnFrame = place
  drawnAxis = axis
  const buttons = [...overlay.querySelectorAll('.rotation,.lock')], rects = buttons.map(button => button.getBoundingClientRect())
  for (const [i, button] of buttons.entries()) {
    let r = rects[i]
    if (!isObject) {
      const turning = button.classList.contains('rotation')
      const edge = turning ? box.offset(0,-1) : box.offset(1,0)
      button.style.left = (w/2 + edge.x + (turning ? 0 : 41)) + 'px'
      button.style.top = (h/2 + edge.y - (turning ? 46 : 14)) + 'px'
      const blocked = () => {
        const at = button.getBoundingClientRect()
        const hit = pick(at.x + at.width / 2, at.y + at.height / 2)
        return hit && (hit.index !== obj || (hit.layer !== 'object' && hit.layer !== selected))
      }
      // Hold the handle on the same side throughout the gesture.
      let side = drag?.handles[turning ? 'turn' : 'lock']
      if (!side && blocked()) side = turning ? 'below' : 'left'
      if (side === 'below') {
        button.classList.add('below')
        const bottom = box.offset(0,1)
        button.style.left = (w/2+bottom.x) + 'px'
        button.style.top = (h/2+bottom.y+18) + 'px'
        if (!drag && blocked()) side = 'left'
      }
      if (side === 'left') {
        button.classList.remove('below')
        button.classList.add('pinned')
        button.style.top = turning ? 'calc(50% - 46px)' : 'calc(50% - 14px)'
        button.style.left = '-41px'
      }
      button.dataset.side = side || 'default'
      r = button.getBoundingClientRect()
    }
    const dx = bound(r.left, area.left + 4, area.right - r.width - 4) - r.left
    // The camera bar floats over the top edge. A handle pushed there goes under it, not behind it.
    const covered = isObject && dock && r.left < dock.right + 4 && r.right > dock.left - 4 && r.top < dock.bottom + 4
    const dy = bound(r.top, covered ? dock.bottom + 8 : area.top + 4, area.bottom - r.height - 4) - r.top
    if (dx || dy) {
      const offset = rotate(dx, dy, -angle)
      button.classList.add('pinned')
      button.style.translate = offset.x + 'px ' + offset.y + 'px'
    }
  }
  placeResetTurn()
}
// The reset stands in the top right corner of the outline. When the corner is taken or off the canvas it goes down
// the same side, and next to the lock when the outline is too small to hold it.
function placeResetTurn() {
  const button = overlay.querySelector('.resetTurn')
  if (!button) return
  const rect = q => [...document.querySelectorAll(q)].map(node => node.getBoundingClientRect()).filter(r => r.width)
  const area = stage.getBoundingClientRect(), [box] = rect('.bounds'), [lock] = rect('.bounds .lock'), [axes] = rect('.transformAxes')
  const taken = rect('.bounds .partTag,.bounds i,.bounds button:not(.resetTurn),#axis,#rtModes,#rtSetup,#context .dock,#tools > .group')
  const size = button.offsetWidth, ring = axes ? axes.width * (orbitRadius + 9) / 128 : 0
  const cx = box.left + box.width / 2, cy = box.top + box.height / 2
  const fits = ([x, y]) => x >= area.left + 4 && y >= area.top + 4 && x + size <= area.right - 4 && y + size <= area.bottom - 4 &&
    taken.every(r => x + size + 4 < r.left || x - 4 > r.right || y + size + 4 < r.top || y - 4 > r.bottom) &&
    Math.hypot(bound(cx, x, x + size) - cx, bound(cy, y, y + size) - cy) > ring
  const x = Math.min(box.right - 14, area.right - 4) - size, y = Math.max(box.top + 14, area.top + 4)
  const spots = []
  for (let down = y; down + size + 14 <= box.bottom; down += 8) spots.push([x, down])
  const corner = spots[0] || [x, y]
  for (const side of [lock.left, box.left - 14 - size]) spots.push([side, lock.bottom + 8], [side, lock.top - 8 - size])
  // A small outline at the edge has no such place: take the nearest free one on the canvas.
  const nearest = () => {
    let best, reach = Infinity
    for (let left = area.left + 4; left < area.right; left += 8) for (let top = area.top + 4; top < area.bottom; top += 8) {
      const far = Math.hypot(left - corner[0], top - corner[1])
      if (far < reach && fits([left, top])) { best = [left, top]; reach = far }
    }
    return best
  }
  const [left, top] = spots.find(fits) || nearest() || corner
  button.style.left = left - box.left - overlay.querySelector('.bounds').clientLeft + 'px'
  button.style.top = top - box.top - overlay.querySelector('.bounds').clientTop + 'px'
}
// Name the axis handle under the pointer at once. A native tooltip comes too late to choose by.
overlay.addEventListener('pointerover', e => {
  const tip = overlay.querySelector('.axisTip')
  if (tip) tip.textContent = drag ? '' : e.target.closest('.transformAxes [data-handle]')?.getAttribute('aria-label') || ''
})
overlay.addEventListener('pointerleave', () => {
  const tip = overlay.querySelector('.axisTip')
  if (tip) tip.textContent = ''
})
function pointer(e) {
  const r = photo.getBoundingClientRect()
  return { x: e.clientX - r.left, y: e.clientY - r.top }
}
function angleAt(pt, box) {
  return Math.atan2(pt.y - box.y, pt.x - box.x)
}
let spacePan=false
document.addEventListener('keydown',e=>{
  if (e.code!=='Space' || page!=='editor' || dlg.open || e.target.isContentEditable ||
      e.target.closest('input,select,textarea,button,summary')) return
  spacePan=true
  e.preventDefault()
})
window.addEventListener('keyup',e=>{if(e.code==='Space')spacePan=false})
window.addEventListener('blur',()=>{spacePan=false})
function start(e) {
  if (gesture || angleDrag) return
  if (expanded) conversation(false)
  if (!drag && placeChatPoint(e)) return
  if (drag || !render || e.target.closest('[data-do],[popovertarget],#selectionMenu') || (e.button > 1 && e.target !== photo)) return
  // A press on the canvas takes no focus by itself. It ends the edit of the words first: they belong to the artwork selected now.
  if (isLettering(document.activeElement) && (e.target === photo || e.target.closest('[data-handle]'))) document.activeElement.blur()
  if (e.button === 0 && backEditing() && startBackRect(e)) return
  const node = e.target.closest('[data-handle]'),
    p = pointer(e)
  const hit = pick(e.clientX, e.clientY)
  if (placingLayer && e.button===0 && !e.altKey && !spacePan) {
    if (!hit || hit.index!==obj || (hit.slot!==0 && !hit.anchor)) return toast(tr('editing.clickTheSelectedObject'))
    const layer=placingLayer
    placingLayer=null
    if (layer.place) return layer.place(hit)
    if (layer===current().layers[selected]) change(()=>setFace(current(),layer,hit))
    return
  }
  let op = node?.dataset.handle
  if (e.button === 1 || (e.button===0 && spacePan) || (e.button === 0 && e.shiftKey && e.target === photo && !hit)) op = 'pan'
  else if (cameraMode || e.button === 2 || (e.altKey && (e.target === photo || node?.classList.contains('interior')))) op = 'orbit'
  if (!op && e.target !== photo) return
  // A projected frame includes empty space. A different visible print still accepts the click.
  if (
    node?.classList.contains('interior') &&
    hit &&
    (hit.index !== obj || (hit.layer !== 'object' && hit.layer !== selected))
  )
    op = null
  if (!op) {
    if (tool === 'pan') op = tool
    else if (hit) {
      leaveBackLabel(cur.s.items[hit.index])
      obj = hit.index
      part = hitPart(current(), hit.slot)
      if (hit.layer === 'object') highlightMaterial(part)
      selectLayer(tool === 'select' ? hit.layer : 'object', tool)
      if (selected==='object') selectedFace={item:current(),part,hit,eye:localEye(models.find(m=>m.item===current()))}
      op = 'move'
    } else {
      selected = null
      panel = 'scene'
      sidebar()
      inspector()
      draw()
      op = 'orbit'
    }
  }
  if (op === 'move' && tool === 'scale') op = 'scale'
  if (op === 'move' && tool === 'rotate') op = 'turn'
  const o = current(),
    t = o?.layers[selected],
    box = frameBox
  const snap = copy(cur.s)
  drag = {
    p,
    op,
    s: snap,
    box,
    hit,
    handles: { turn: $('.rotation')?.dataset.side, lock: $('.bounds .lock')?.dataset.side },
    frame: cur,
    id: e.pointerId,
    moved: false,
    // Panning or orbiting from a ring or an arrow does not move the object along its axis.
    axis: op === 'spin' || op === 'slide' ? node.dataset.axis : undefined,
    path: 0,
    ax: +node?.dataset.x,
    ay: +node?.dataset.y,
  }
  aimLayerDrag(drag,o,e)
  if (op==='move' && t) beginCarry(drag,models.find(m=>m.item===o),o,selected)
  // The rings and the arrows follow the object's own axes.
  if (drag.axis) drag.dir = new T.Vector3().setComponent('xyz'.indexOf(drag.axis), 1).applyQuaternion(objectTurn(o))
  if (op === 'slide') {
    // Above a floor only a steep arrow changes the height. The others keep it, however the object is tilted.
    if (hasFloor(cur.s)) {
      if (Math.abs(drag.dir.y) < .7) drag.dir.setY(0).normalize()
      drag.low = Math.max(0, holdFloor(cur.s).above(o))
    }
    Object.assign(drag, axisScale(box, drag.dir))
  }
  if (op === 'spin' && box) {
    // The round handle turns the object like a turntable: a drag to the side, whatever the camera and the tilt.
    drag.turntable = !node.ownerSVGElement
    if (drag.turntable) {
      drag.dir = new T.Vector3(0, 1, 0)
      drag.tangent = {x:72, y:0}
    } else {
      const radius = orbitRadius * node.ownerSVGElement.getBoundingClientRect().width / 128
      drag.tangent = ringTangent(node, radius, p.x - box.x, p.y - box.y)
    }
  }
  // A grabbed axis keeps its light: the captured pointer no longer hovers it.
  if (drag.axis && node.ownerSVGElement) node.classList.add('active')
  stage.setPointerCapture(e.pointerId)
  e.preventDefault()
}
// How the pointer moves the selected layer over its carrier.
function aimLayerDrag(drag, o, e) {
  const t = o?.layers[selected]
  if (!t) return
  const model = models.find(m => m.item === o)
  drag.flow = drag.printSurface = drag.inverse = undefined
  if (drag.op === 'move') {
    drag.flow = beginFlowDrag(model, o, selected, drag.hit, pointerRay(e.clientX, e.clientY).ray)
    if (!drag.flow) drag.printSurface = beginPrintDrag(model, o, selected, drag.hit)
  }
  if (t.sticker || t.anchor) return
  const origin = surfacePoint(model, t.x, t.y),
    right = surfacePoint(model, t.x + 5, t.y),
    down = surfacePoint(model, t.x, t.y + 5)
  const ax = (right.x - origin.x) / 5,
    ay = (right.y - origin.y) / 5,
    bx = (down.x - origin.x) / 5,
    by = (down.y - origin.y) / 5
  const det = ax * by - bx * ay
  drag.inverse = (x, y) =>
    Math.abs(det) < 0.001 ? { x, y } : { x: (by * x - bx * y) / det, y: (ax * y - ay * x) / det }
}
// The range counts from the real size: a pen beside a poster starts far below 1. Where it already is, it may stay.
function scaleLimits(s, o, {scale, height}) {
  const unit = sceneUnit(peersOf(s, o), o.kind), real = unit ? unit / modelScale(o.kind) : 1
  return [Math.min(.12 * Math.min(1, real), scale, height), Math.max(3 * Math.max(1, real), scale, height)]
}
function adjust(e) {
  if (!drag || drag.id !== e.pointerId || cur !== drag.frame) return
  const { op, p, s, box, hit, ax, ay, axis } = drag
  const now = pointer(e),
    dx = now.x - p.x,
    dy = now.y - p.y
  if (!drag.moved) {
    if (Math.hypot(dx, dy) < 2) return
    drag.moved = true
    if (selected === 'object' && ['move', 'slide', 'spin', 'turn', 'scale', 'resize'].includes(op)) drag.floor = holdFloor(cur.s)
    record()
    if (['move', 'rotate', 'resize'].includes(op) && selected !== 'object') markFlow(current(), selected)
  }
  if (op === 'move' && drag.carry) {
    const under = pick(e.clientX, e.clientY)
    if (carryLayer(drag, under)) {
      // The gesture goes on from here, on the new carrier.
      const o = current(), m = models[obj]
      markFlow(o, selected)
      if (o.layers[selected].sticker) fitSticker(o, selected, m.userData.sheet)
      Object.assign(drag, {p: now, s: copy(cur.s), hit: under, box: layerFrame(m, o, selected), over: undefined})
      aimLayerDrag(drag, o, e)
      return motionDraw()
    }
  }
  const v = cur.s,
    o = current(),
    start = s.items[obj]
  const isObject = selected === 'object'
  const a = isObject ? start : start?.layers[selected],
    t = isObject ? o : o?.layers[selected]
  const snap = (n, step, tolerance) => {
    const nearest = Math.round(n / step) * step
    return !e.altKey && Math.abs(n - nearest) < tolerance ? nearest : n
  }
  drag.floor?.reset()
  if (op === 'orbit') {
    // Integer degrees stall the highlights during a slow orbit.
    const angle = ((s.angle - (dx / photo.clientWidth) * 240 + 2340) % 360) - 180
    v.angle = snap(angle, 90, 4)
    v.elev = bound(snap(s.elev + (dy / photo.clientHeight) * 115, 90, 4), -89.9, 89.9)
  } else if (op === 'pan') {
    v.px = bound(s.px + dx / photo.clientWidth, -0.62, 0.62)
    v.py = bound(s.py + dy / photo.clientHeight, -0.58, 0.58)
  } else if (op === 'scale') {
    const [least, most] = scaleLimits(s, o, a)
    const factor = bound(Math.exp((dx - dy) / 220), least / Math.min(a.scale, a.height), most / Math.max(a.scale, a.height))
    o.scale = a.scale * factor
    o.height = a.height * factor
  } else if (op === 'slide') {
    const pixels = ax || ay ? (dx * ax + dy * ay) / Math.hypot(ax, ay) : dy * -Math.sign(drag.dw)
    const mid = ((formats[o.kind]?.[2] ?? 3.56) * a.height) / 2
    const depth = camera.span(-new T.Vector3(a.x, a.y + mid, a.z).applyMatrix4(camera.matrixWorldInverse).z)
    // Solve pixels = distance * length / (depth + distance * dw).
    // Limit sensitivity when the axis points almost straight at the camera.
    const focal = camera.projectionMatrix.elements[5] * photo.clientHeight / 2
    const units = depth / Math.max(focal * .24, drag.length - pixels * drag.dw)
    // What was pulled past the floor is forgotten: the way up starts at once.
    drag.path = pixels * units + (drag.over || 0)
    // Other objects guide the move only along an axis of the scene.
    const key = ['x','y','z'].find(k => Math.abs(drag.dir[k]) > 1 - 1e-9)
    if (key) {
      const sign = Math.sign(drag.dir[key]), next = a[key] + sign * drag.path
      const guides = [0, ...s.items.filter((item,i) => i !== obj && !item.hidden).map(item => item[key])]
      o[key] = e.altKey ? next : guides.find(n => Math.abs(n - next) < units * 6) ?? next
      drag.path = sign * (o[key] - a[key])
    } else for (const k of 'xyz') o[k] = a[k] + drag.dir[k] * drag.path
    // Down to the floor and no further.
    if (drag.low + drag.dir.y * drag.path < 0) {
      drag.path = -drag.low / drag.dir.y
      drag.over = drag.path - pixels * units
      for (const k of 'xyz') o[k] = a[k] + drag.dir[k] * drag.path
    }
  } else if (op === 'spin' || op === 'turn') {
    const tilt = (key, delta) => { o[key] = toStep((a[key] || 0) + delta, turnStep(e)) }
    if (axis) {
      const from = e.shiftKey ? 0 : turnedAngle(a, axis, drag.turntable)
      const delta = toStep(from + spinAngle(drag.tangent, dx, dy) / rad, turnStep(e)) - from
      drag.path = delta
      const result = new T.Group()
      result.rotation.order = 'YXZ'
      result.quaternion.setFromAxisAngle(drag.dir, delta*rad).multiply(objectTurn(a))
      for (const [k, r] of [['pitch', 'x'], ['yaw', 'y'], ['roll', 'z']]) o[k] = +(result.rotation[r] / rad).toFixed(6) || 0
    } else {
      tilt('pitch', dy * .8)
      tilt('yaw', dx * .8)
    }
  } else if (op === 'rotate') {
    const delta = (angleAt(now, box) - angleAt(p, box)) / rad
    const k = isObject ? 'yaw' : 'angle',
      next = a[k] + delta
    const turn = toStep(next, turnStep(e))
    if (isObject) t[k] = turn
    else {
      Object.assign(t, { sx: a.sx, sy: a.sy, angle: a.angle })
      turnLayer(o.kind, t, turn)
    }
  } else if (op === 'resize') {
    let d = rotate(dx, dy, -box.angle), width = box.w, height = box.h
    if (!isObject) {
      const from = printPointer(box, p), to = printPointer(box, now)
      if (!from || !to) return
      d = rotate(to.x-from.x, to.y-from.y, -a.angle * rad)
      const size = dimensions(o, selected)
      width = size[0]*a.sx
      height = size[1]*a.sy
    }
    let fx = 1 + (2 * d.x * ax) / width,
      fy = 1 + (2 * d.y * ay) / height
    if (a.locked) fx = fy = 1 + (2 * (d.x * ax * width + d.y * ay * height)) / (width ** 2 + height ** 2)
    const kx = isObject ? 'scale' : 'sx',
      ky = isObject ? 'height' : 'sy'
    const [min, max] = isObject ? scaleLimits(s, o, a) : [0.12, Infinity]
    if (a.locked) fx = fy = bound(fx, min / Math.min(a[kx], a[ky]), max / Math.max(a[kx], a[ky]))
    t[kx] = bound(a[kx] * fx, min, max)
    t[ky] = bound(a[ky] * fy, min, max)
  } else if (isObject) {
    // Move in the camera plane at the object's depth, including in the top view.
    const mid = (formats[o.kind] ? formats[o.kind][2] / 2 : o.kind === 'cup' ? 1.16 : 1.8) * start.height
    const place = dy => {
      const pos = new T.Vector3(start.x, start.y + mid, start.z).project(camera)
      pos.x += (2 * dx) / photo.clientWidth
      if (!e.shiftKey) pos.y -= (2 * dy) / photo.clientHeight
      return pos.unproject(camera)
    }
    let pos = place(dy - (drag.over || 0))
    // In a view from the side the object stops at the floor and goes up again at once.
    // From above it slides along the floor towards the viewer.
    const under = pos.y - mid - start.y + (drag.floor?.above(o) ?? Infinity)
    if (under < 0 && !e.shiftKey && !s.cameraRoll && Math.abs(s.elev) < 30) {
      drag.over = (drag.over || 0) - under / (place(0).y - place(1).y)
      pos = place(dy - drag.over)
    }
    if (e.shiftKey) {
      const depth = (dy * 9.84) / s.zoom / photo.clientHeight
      pos.add(new T.Vector3(0, 0, depth).applyQuaternion(camera.quaternion))
    }
    o.x = pos.x
    o.y = pos.y - mid
    o.z = pos.z
  } else if (op==='move' && drag.flow) {
    moveFlowDrag(drag.flow,pickPrint(e),pointerRay(e.clientX,e.clientY).ray,!e.altKey)
  } else if (op==='move' && drag.printSurface) {
    movePrintDrag(drag.printSurface,pickPrint(e))
  } else if (t?.anchor?.wrap && op==='move') {
    const target=pickPrint(e),d=models[obj].gpu.decals.get(selected);
    if(!hit||target?.index!==obj||hit.child!==t.anchor.child||target.child!==hit.child||!d?.chart?.accepts(target.faceId))return;
    const q0=d.chart.coord(hit.localPoint),q1=d.chart.coord(target.localPoint),unit=t.anchor.unit;
    if(q1.dist>d.chart.scale*.0015)return;
    t.x=printDelta(a.x+printDelta(q1.u-q0.u,d.chart.total)/unit,d.w);
    t.y=a.y+(q1.v-q0.v)/unit;
  } else if (t?.sticker || t?.anchor) {
    if (!box) return
    if (op === 'move' && t.anchor?.hold) {
      const [w, h] = dimensions(o, selected), by = holdOnPart(drag, models[obj], t, a, now, [w*t.sx, h*t.sy], !e.altKey)
      t.x = a.x + by.x
      t.y = a.y + by.y
      return motionDraw()
    }
    const from = printPointer(box, p), to = printPointer(box, now)
    if (!from || !to) return
    t.x = a.x + to.x - from.x
    t.y = a.y + to.y - from.y
  } else {
    const target = pickPrint(e)
    const direct = hit?.slot === 0 && target?.slot === 0 && target.index === obj && hit.index === obj
    const period=printPeriod(o.kind)
    const round = period && hit?.slot === 0 && hit.index === obj && models[obj].children[0].geometry.userData.profile
    const delta = direct ? { x: printDelta(target.uv.x-hit.uv.x,period), y: target.uv.y - hit.uv.y }
      : round ? holdOnRound(models[obj], a, hit.uv, pointerRay(e.clientX, e.clientY).ray) : drag.inverse(dx, dy)
    const max = 984 / printScale(o.kind)
    const x=printDelta(a.x+delta.x,period)
    t.x=!e.altKey && Math.abs(x)<9 ? 0 : period ? x : bound(x,-max,max)
    const area = printWindow(o.kind)
    t.y = bound(a.y + delta.y, area.top + 20, area.top + area.height - 20)
  }
  drag.floor?.apply()
  if (t?.sticker && ['move', 'rotate', 'resize'].includes(op))
    fitSticker(o, selected, models.find(m => m.item === o).userData.sheet)
  motionDraw()
}
function finish(cancel = false) {
  if (!drag) return
  const d = drag
  drag = null
  if (stage.hasPointerCapture(d.id)) stage.releasePointerCapture(d.id)
  if (d.frame !== cur) return
  if (!d.moved) overlay.querySelector('.axisDiagram .active')?.classList.replace('active', 'hovered')
  if (!cancel && !d.moved && d.turntable) return run('tool:rotate')
  if (d.moved && cancel) {
    const prev = cur.undo.pop()
    Object.assign(cur, prev)
    if (d.carry) { obj = d.carry.index; selected = d.carry.key }
  }
  if (d.moved) {
    if (d.flow && !cancel) settleFlow(d.flow)
    markDirty()
    redraw()
  }
}
photo.addEventListener('contextmenu',e=>e.preventDefault())
// Windows opens the menu where the right button is released. After the frame has been turned this may be a text field.
let rightPress = null
addEventListener('pointerdown', e => { rightPress = e.button === 2 ? e.target : null }, true)
addEventListener('contextmenu', e => {
  if (rightPress && !e.target.contains(rightPress)) e.preventDefault()
  rightPress = null
}, true)
stage.addEventListener('pointerdown', start)
stage.addEventListener('pointermove', (e) => {
  if (drag) return adjust(e)
  if (!placingLayer && !backEditing() && tool === 'select' && e.target === photo && render)
    photo.style.cursor = pick(e.clientX, e.clientY) ? 'move' : 'default'
})
stage.addEventListener('pointerup', () => finish())
stage.addEventListener('pointercancel', () => finish(true))
stage.addEventListener('lostpointercapture', (e) => {
  if (drag?.id === e.pointerId) finish()
})
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || dlg.open || page !== 'editor') return
  if (placingLayer) { placingLayer=null; return redraw() }
  if (drag) finish(true)
  else if (selected) {
    selected = null
    inspector()
    showSelection()
    showGizmos()
  }
})

let litPart, highlightTimer, dropPoint
function highlightMaterial(index) {
  litPart = { o: current(), index }
  clearTimeout(highlightTimer)
  highlightTimer = setTimeout(() => {
    litPart = null
    // Fading a material highlight must not replace the open menu or its trigger.
    if (!drag && !dlg.open) draw(false, false)
  }, 850)
}
function placeDropped(o, alone) {
  const r = photo.getBoundingClientRect(),
    v = new T.Vector3(dropPoint.x * 2 - 1, 1 - dropPoint.y * 2, 0)
  const mid = (formats[o.kind]?.[2] ?? (o.kind === 'cup' ? 2.32 : 3.56)) * o.height / 2
  v.z = new T.Vector3(0, mid, 0).project(camera).z
  v.unproject(camera)
  o.x = v.x
  if (!hasFloor(cur.s)) o.y = v.y - mid
  o.z = v.z
  if (!alone) clearPlace(cur.s, o)
}
stage.addEventListener('dragover', (e) => {
  if (!e.dataTransfer.types.includes('application/x-mogup')) return
  e.preventDefault()
  stage.classList.add('drop')
})
stage.addEventListener('dragleave', () => stage.classList.remove('drop'))
stage.addEventListener('drop', (e) => {
  stage.classList.remove('drop')
  const kind = e.dataTransfer.getData('application/x-mogup')
  if (!Object.hasOwn(kinds, kind)) return
  e.preventDefault()
  const r = photo.getBoundingClientRect()
  dropPoint = {
    x: bound((e.clientX - r.x) / r.width, 0.1, 0.9),
    y: bound((e.clientY - r.y) / r.height, 0.15, 0.85),
  }
  try {
    run('insert:' + kind)
  } finally {
    dropPoint = null
  }
})

// A scrollable screen handles the wheel first in surfaces.js.
let wheelStep, wheelState
stage.addEventListener('wheel', e => {
  if (e.defaultPrevented || page !== 'editor' || dlg.open || drag || gesture || !e.deltaY) return
  e.preventDefault()
  const s = cur.s
  const zoom = bound(s.zoom * Math.exp(-e.deltaY * (e.deltaMode ? .04 : e.ctrlKey ? .01 : .0017)), minZoom, maxZoom)
  if (zoom === s.zoom) return
  // Turns of the wheel with nothing done between them are one undo, however slow they are.
  // A lock or typed text leaves no undo of its own, so the scene itself is compared.
  const state = () => JSON.stringify([frameVisit, cur.saved, s])
  if (wheelStep !== cur.undo.at(-1) || wheelState !== state() || cur.picked >= 0) record()
  else mcpSceneMutationStamp++
  s.zoom = zoom
  wheelStep = cur.undo.at(-1)
  wheelState = state()
  markDirty()
  $('#tools .zoom').textContent = Math.round(zoom * 100) + '%'
  thumbnails.delete(s)
  motionDraw()
}, { passive: false })

function startupFailure(title, detail = '') {
  $('header').textContent = 'Mogup'
  dlg.innerHTML = '<div class="stack"><h2>' + title + '</h2>' + (detail && '<p>' + detail + '</p>') +
    '<button class="primary">'+tr('editing.tryAgain')+'</button></div>'
  dlg.querySelector('button').onclick = () => location.reload()
  dlg.oncancel = e => e.preventDefault()
  dlg.showModal()
}
async function startStudio() {
  let errorTitle = tr('editing.couldNotStartTheFilament')
  try {
    const [driver] = await Promise.all([initialize(), restoreStudio(), restoreMaps(), prepareSamples(), loadCatalogPack().catch(()=>{}), // the foil samples of the library need it
      document.fonts.load('700 16px Inter', tr('editing.mogupText')).catch(()=>{}),
      document.fonts.load('700 16px Roboto', tr('editing.mogupText')).catch(()=>{})])
    if (!driver) return startupFailure(tr('editing.webgl2IsUnavailable'),
      tr('editing.toUse3dTurnOn'))
    let catalogLoadError=false
    if(!catalogPack&&projects.some(p=>p.frames?.some(f=>f.s?.items?.some(o=>catalogRecipe(o)))))try{await loadCatalogPack()}catch{catalogLoadError=true}
    render = driver
    errorTitle = tr('editing.couldNotOpenTheStudio')
    redraw()
    showSave()
    if(catalogLoadError)toast(tr('editing.textureUnavailableShowingTheBase'))
    new ResizeObserver(() => { if (viewSize() !== drawnSize) draw() }).observe($('#viewport'))
    return true
  } catch (e) {
    console.error(e)
    startupFailure(errorTitle)
  }
}
window.studioStarted = startStudio()
// These controls live above the canvas. They never become part of a saved render.
const gizmos = $('#gizmos')
let gesture, shownGizmos
function positionSelectionTools(bar) {
  const area=stage.getBoundingClientRect()
  const width=stage.clientWidth, height=stage.clientHeight
  const cx=photo.offsetLeft+frameBox.x
  // The projected print can be rotated. Include its handles, lock and the axis widget.
  const obstacles = [...overlay.querySelectorAll('.bounds,.bounds i,.bounds button:not(.resetTurn),.transformAxes')]
    .map(node=>node.getBoundingClientRect())
  const axis=$('#axis'), dock=$('.dock').getBoundingClientRect()
  // Leave the top right handle reachable when an object is against the edge.
  const size=axis.offsetWidth
  const blocked=obstacles.slice(1).some(r=>r.right>area.right-18-size && r.top<area.top+size+16)
  axis.classList.toggle('opposite',blocked && obstacles[0].left>area.left+size+18)
  placeResetTurn()
  const reset=overlay.querySelector('.resetTurn')?.getBoundingClientRect()
  if (reset) obstacles.push(reset)
  const zoom=$('#tools > .group').getBoundingClientRect()
  obstacles.push(axis.getBoundingClientRect(),dock,zoom)
  // Keep the toolbar off the host object and its neighbours, even for a tiny print.
  const photoRect=photo.getBoundingClientRect()
  let host=obstacles[0]
  for (const m of models) {
    if (m.item===current() && selected==='object') continue
    const {x,y,w,h}=objectFrame(m)
    const rect=new DOMRect(photoRect.x+x-w/2,photoRect.y+y-h/2,w,h)
    if (m.item===current()) host=rect
    obstacles.push(rect)
  }
  const clear=(x,y,w,h)=>x>=6 && x+w<=width-6 && y>=6 && y+h<=height-6 &&
    obstacles.every(r=>x+w+9<r.left-area.left || x-9>r.right-area.left ||
      y+h+9<r.top-area.top || y-9>r.bottom-area.top)
  const place=(el,x,y)=>{el.style.left=x+'px';el.style.top=y+'px'}
  // The plus goes outside the corner, or inside it when the edge of the canvas or the axis widget is in the way.
  const add=gizmos.querySelector('.selectionAdd'), edge=obstacles[0], size2=add.offsetWidth
  const above2=[axis,$('#rtModes'),$('#rtSetup'),...document.querySelectorAll('#context .dock,#tools > .group')]
    .map(node=>node.getBoundingClientRect()).filter(r=>r.width)
  if (reset) above2.push(reset)
  const lock=overlay.querySelector('.bounds .lock')?.getBoundingClientRect()
  if (lock) above2.push(lock)
  const fits=([x,y])=>x>=6 && y>=6 && x+size2<=width-6 && y+size2<=height-6 &&
    above2.every(r=>x+size2+6<r.left-area.left || x-6>r.right-area.left || y+size2+6<r.top-area.top || y-6>r.bottom-area.top)
  const left=edge.left-area.left, right=edge.right-area.left, top=edge.top-area.top
  const inside=bound(right-size2-12,6,width-size2-6), high=bound(top+12,6,height-size2-6)
  const spots=[[right+12,top-6],[right-size2-12,top+12],[right+12,top+size+12],[left-size2-12,top-6]]
  // The lock of a small outline stands right at that corner: the plus goes above it.
  if (lock && lock.top<edge.top+size2) spots.splice(1,0,[right+12,Math.min(top-6,lock.top-area.top-8)-size2])
  if (reset && reset.right<edge.right) spots.splice(2,0,[right-size2-12,reset.bottom-area.top+8])
  // An outline larger than the canvas: the first free place down its right side.
  for (let y=high; y<height-size2-6; y+=8) spots.push([inside,y])
  const [ax,ay]=spots.find(fits) || [inside,high]
  place(add,ax,ay)
  obstacles.push(add.getBoundingClientRect())
  const w=bar.offsetWidth, h=bar.offsetHeight
  const x=bound(cx-w/2,6,width-w-6)
  const below=host.bottom-area.top+18, above=host.top-area.top-h-18
  const bottom=Math.min(height,zoom.top-area.top)-h-8
  let y=clear(x,below,w,h)?below:clear(x,above,w,h)?above:bottom
  // With no room outside, the bar stands inside the outline and never across its lower edge.
  if (y===bottom) for (const edge of [host.bottom,obstacles[0].bottom].sort((a,b)=>b-a)) {
    const line=edge-area.top
    if (line>y-9 && line<y+h+9 && line-h-14>6) y=line-h-14
  }
  bar.classList.toggle('parked',y+h>height-96)
  place(bar,x,y)
}
// The card of the render comes and goes without a redraw, and the plus steps out of its way.
new ResizeObserver(()=>{
  const bar=gizmos.querySelector('.quickActions:not(.leaving)')
  if (bar && !gesture && !gizmos.querySelector(':popover-open')) positionSelectionTools(bar)
}).observe($('#rtSetup'))
function showGizmos(motion=false) {
  // A redraw in motion leaves the open plus menu, its slider and the focus where they are.
  if (gesture || pressesText || plusSliding() || (motion && plusView) || document.activeElement?.id==='canvasText') return
  const s = cur.s,
    layer = s.overlay,
    o = current()
  const handle = (kind, ic, text, title) =>
    '<button class="handle ' +
    kind +
    '" data-gesture="' +
    kind +
    (kind.endsWith('Drag') ? '' : '" data-motion="handle:' + kind) +
    (title ? '" title="' + title : '') +
    '" aria-label="' +
    (title || text) +
    '">' +
    icon(ic, 16) +
    '<span>' +
    text +
    '</span></button>'
  let html = ''
  if ($('main').classList.contains('full') && !pop) {
    shownGizmos = ''
    return swapHTML(gizmos, '')
  }
  if (pop === 'light' || (!pop && panel === 'light')) {
    html = handle('lamp', 'Sun', tr('hdri.light'), tr('editing.dragHorizontallyToRotateUp'))
    if (!evenFill(s)) html += handle('mapLight','Orbit','HDRI',tr('editing.dragHorizontallyToRotateHdri'))
    if ((s.bg !== null && !s.floating) || s.items.filter((o) => !o.hidden && formats[o.kind]).length > 1)
      html += handle('penumbra', 'MoveHorizontal', tr('editing.shadowSharpness'))
  } else if (!pop && (panel==='item' || panel==='material') && o && !o.hidden && frameBox && tool==='select' && !drag?.moved && !motion) {
    const chip=(color,label,i='')=>btn('canvasColor'+(i===''?'':':'+i),'<i style="background:'+color+'"></i>','quickColor'+(i===part?' on':''),label)
    if (selected==='object') {
      const finish=part>1 ? '' : handle('finishDrag','Move',tr('editing.material'),
        part || o.glass ? tr('editing.chooseMaterialDragRightFor') : tr('editing.chooseMaterialDragRightFor2'))
      // Every part has its color at hand: the screen, the body, the lid.
      html=partsOf(o).map((name,i)=>chip(i===3 ? strapTone(o) : o[partColor(i)],tr('editing.color')+' · '+builtInName(name),i)).join('')+
        (sheetBends(o) ? handle('bendDrag','Move',tr('editing.bend'),tr('editing.dragAlongTheSheetWidth')) : finish)
    } else if (printImage(o[selected])) {
      html=btn('replaceArtwork', icon('ImagePlus',14)+tr('editing.replace'))+
        btn('replaceFromKit', icon('SwatchBook',14)+tr('editing.fromBrandKit'))
    } else if (selected && selected!=='art') {
      html=chip(printInk(o,selected),tr('editing.textColor'))+
        letteringField(o,selected,'canvasText',tr('editing.canvasText'))+
        btn('canvasFont',icon('Type',15)+esc(printFont(o,selected)),'',tr('editing.chooseFont'))
    }
    if (canPlaceOnFace(o,selected)) html+=btn('placeFace',icon('Move',14)+tr('editing.move2'),'',tr('editing.moveToAnotherSideOf'))
    if(canLogoFinish(o) && (selected==='object' || surfaceLayerKeys(o).includes(selected))) html+=btn('logoFinish:open',icon('Droplet',15)+tr('printFinish.finish'),'',tr('printFinish.logoFinish'))
    const action=(id,glyph,label)=>btn(id,icon(glyph,18)+label)
    const addLabel=tr('editing.add')
    if(plusView==='effect' && !canPlusEffect(o)) plusView=''
    // The plus stands at the top right corner of the outline, the bar keeps the colors and the material.
    const owner=motionId(o)+':'+selected
    html='<div class="quickActions'+(selected==='object'?'':' decalQuickActions')+'" data-motion="bar:'+owner+'">'+html+'</div>'+
      '<button class="selectionAdd" data-motion="plus:'+owner+'" popovertarget="selectionMenu" title="'+addLabel+'" aria-label="'+addLabel+'">'+icon('Plus',18)+'</button>'+
      '<div id="selectionMenu" popover role="group" aria-label="'+(plusView==='effect'?tr('printFinish.effect'):addLabel)+'">'+(plusView==='effect' ? plusEffect(o) :
      action('selection:upload','ImageUpload',tr('editing.upload'))+
      action('selection:generate','Sparkles',tr('editing.create'))+
      action('selection:brand','SwatchBook',tr('editing.fromBrandKit'))+
      action('write','Type',tr('editing.text'))+
      (supportsBackLabel(o.kind) ? action('selection:backLabel','Tag',o.backLabel ? tr('backLabel.editBackLabel') : tr('backLabel.addBackLabel')) : '')+
      (canPlusEffect(o) ? action('logoFinish:effect','Droplet',tr('printFinish.effect')) : '')+'<hr>'+
      action('selection:comment','Comment',tr('editing.comment')))+'</div>'
  } else if (!pop && panel === 'overlay' && layer && !layer.hidden) {
    html =
      handle('moveLayer', 'Move', effectName(layer), tr('editing.moveAcrossFrame')) +
      handle('rotateLayer', 'RotateCw', tr('editing.rotation'), tr('editing.dragHorizontallyToRotateOverlay')) +
      handle('opacity', 'MoveHorizontal', tr('editing.opacity'))
    if (layer.source || layer.effect) html += handle('scaleLayer', 'MoveDiagonal2', tr('editing.size'))
  } else if ((pop === 'back' || (!pop && panel === 'bg')) && s.mode !== 'studio' && s.bg !== null) {
    html = handle('defocus', 'MoveHorizontal', tr('editing.backgroundBlur'))
  }
  const focus=plusView && plusFocus()
  // The same tools again: an open plus menu stays open. Nothing again: what is leaving goes on.
  const same = html === shownGizmos && (!html || gizmos.querySelector('#selectionMenu:popover-open'))
  if (!same) {
    const old = motionBefore(gizmos)
    // The plus menu that opens again in the same place is not a menu that leaves.
    if (old && plusView) old.menu = null
    gizmos.innerHTML = html
    motionAfter(gizmos, old)
  }
  shownGizmos = html
  const bar=gizmos.querySelector('.quickActions:not(.leaving)')
  if (!bar) plusView=''
  if (!html) return
  if (bar) {
    positionSelectionTools(bar)
    return same || reopenPlus(focus)
  }
  if ($('.lamp:not(.leaving)')) {
    const power = s.power ?? 100,
      angle = s.direction ?? 0
    $('.lamp').style.left = 72 + angle / 10 + '%'
    $('.lamp').style.top = 37 - power * 0.13 + '%'
  }
  if ($('.mapLight:not(.leaving)')) {
    $('.mapLight').style.left=24+(s.iblAngle||0)/14+'%'
    $('.mapLight').style.top=37-(s.iblPower??100)*.08+'%'
  }
  if ($('.penumbra:not(.leaving)')) $('.penumbra').style.left = 59 + (100 - shadowSoftness(s)) * 0.27 + '%'
  if ($('.moveLayer:not(.leaving)')) {
    $('.moveLayer').style.left =
      bound(50 + ((layer.x || 0) * 100 * photo.clientWidth) / stage.clientWidth, 12, 88) + '%'
    $('.moveLayer').style.top = bound(50 + (layer.y || 0) * 100, 10, 88) + '%'
  }
}
gizmos.addEventListener('click', e=>{
  // The finish tiles keep the menu open; every other item closes it.
  if (e.target.closest('#selectionMenu button:not([data-do^="logoFinish:"])')) {
    plusView=''
    $('#selectionMenu').hidePopover()
  }
  const finish=e.target.closest('.finishDrag')
  if (!finish) return
  const rect=finish.getBoundingClientRect()
  run('tab:material')
  modal(tr('editing.material')+' · '+builtInName(partsOf(current())[part]),
    '<div class="quickFinish">'+finishChoices(current())+'</div>',rect)
})
gizmos.addEventListener('pointerdown', (e) => {
  const node = e.target.closest('[data-gesture]')
  if (!node || gesture || e.button !== 0) return
  e.stopPropagation()
  e.preventDefault()
  litPart = null
  gesture = {
    node,
    x: e.clientX,
    y: e.clientY,
    left: node.offsetLeft,
    top: node.offsetTop,
    s: copy(cur.s),
    frame: cur,
  }
  node.setPointerCapture(e.pointerId)
})
gizmos.addEventListener('pointermove', (e) => {
  if (!gesture || gesture.frame !== cur) return
  const { node, x, y, left, top, s } = gesture
  const dx = e.clientX - x,
    dy = e.clientY - y
  if (!gesture.moved) {
    if (Math.hypot(dx, dy) < 2) return
    gesture.moved = true
    record()
  }
  const active = node.dataset.gesture,
    scene = cur.s,
    t = scene.overlay,
    o = current(),
    original = s.items[obj]
  const percent = (x) => bound(Math.round(x), 0, 100)
  let label = ''
  if (active === 'lamp') {
    scene.direction = bound(Math.round((s.direction || 0) + (dx * 360) / stage.clientWidth), -180, 180)
    scene.power = bound(Math.round((s.power ?? 100) - (dy * 200) / stage.clientHeight), 10, 200)
    label = scene.direction + '° · ' + scene.power + '%'
  } else if (active === 'mapLight') {
    scene.iblAngle=bound(Math.round((s.iblAngle||0)+dx*360/stage.clientWidth),-180,180)
    scene.iblPower=bound(Math.round((s.iblPower??100)-dy*250/stage.clientHeight),0,250)
    label=scene.iblAngle+'° · '+scene.iblPower+'%'
  } else if (active === 'penumbra') {
    scene.softness = 100 - percent(100 - shadowSoftness(s) + dx * 0.52)
    label = tr('editing.sharpness',{n:100 - scene.softness})
  } else if (active === 'bendDrag') {
    const angle = (value,delta) => bound(Math.round(((value||0)+delta*1.5)/(e.shiftKey?15:1))*(e.shiftKey?15:1),-270,270)
    o.bendX=angle(original.bendX,dx)
    o.bendY=angle(original.bendY,-dy)
    label=o.bendX+'° · '+o.bendY+'°'
  } else if (active === 'finishDrag') {
    const k = part ? 'shine' : 'gloss'
    o[k] = percent(original[k] + dx * 0.6)
    label = tr('editing.gloss',{value:o[k]})
    if (!part && !o.glass) {
      setMetal(o, percent(metalOf(original) - dy * 0.6))
      label += ' · '+tr('editing.metal',{metal:o.metal})
      if (original.paperFinishId) o.paperFinishId = original.paperFinishId
      if (original.coatBand) o.coatBand = original.coatBand
      glossOverPaper(o)
    }
  } else if (active === 'defocus') {
    scene.blur = bound(Math.round(s.blur + dx * 0.22), 0, 40)
    label = tr('editing.blur',{blur:scene.blur})
  } else if (active === 'moveLayer') {
    t.x = bound((s.overlay.x || 0) + dx / photo.clientWidth, -0.5, 0.5)
    t.y = bound((s.overlay.y || 0) + dy / photo.clientHeight, -0.5, 0.5)
  } else if (active === 'scaleLayer') {
    t.scale = bound((s.overlay.scale || 1) + (dx + dy) / 240, 0.05, 4)
    label = Math.round(t.scale * 100) + '%'
  } else if (active === 'rotateLayer') {
    const angle = (s.overlay.angle || 0) + dx * .7
    t.angle = bound(toStep(angle, turnStep(e)), -180, 180)
    label = t.angle + '°'
  } else if (active === 'opacity') {
    t.opacity = percent(s.overlay.opacity + dx * 0.55)
    label = tr('editing.opacity2',{opacity:t.opacity})
  }
  if (label) node.querySelector('span').textContent = label
  if (!['finishDrag','bendDrag','rotateLayer'].includes(active)) node.style.left = bound(left + dx, node.offsetWidth / 2, stage.clientWidth - node.offsetWidth / 2) + 'px'
  if (['lamp', 'mapLight', 'moveLayer', 'scaleLayer'].includes(active))
    node.style.top = bound(top + dy, 22, stage.clientHeight - 22) + 'px'
  for (const el of document.querySelectorAll('[type=range][data-bind]')) {
    const key = el.dataset.bind
    const target = el.dataset.target === 'overlay' ? t : el.dataset.target === 'cam' ? scene : el.dataset.target === 'cap' ? capFields(o) : o
    const value = key === 'shadowSharpness' ? 100 - shadowSoftness(target) : key === 'shadowFade' ? shadowFade(target) : key === 'metal' && target === o ? metalOf(o) : target[key]
    if (value != null) syncAmount(el, value)
  }
  motionDraw()
})
function endGesture(cancel) {
  if (!gesture) return
  const { moved, frame, node } = gesture
  gesture = null
  if (cur !== frame) return
  if (!moved && !cancel && !node.classList.contains('finishDrag')) toast(node.title)
  if (moved && cancel) Object.assign(cur, cur.undo.pop())
  if (moved) {
    markDirty()
    redraw()
  }
}
gizmos.onpointerup = () => endGesture(false)
gizmos.onpointercancel = () => endGesture(true)
gizmos.addEventListener('lostpointercapture', () => endGesture(false))
gizmos.addEventListener('input', e=>{
  if(e.target.id!=='canvasText') return
  const field=$('#lettering')
  field.value=e.target.value
  field.dispatchEvent(new Event('input',{bubbles:true}))
})
gizmos.addEventListener('change', e=>{
  if(e.target.id!=='canvasText') return
  const field=$('#lettering')
  field.dispatchEvent(new Event('change',{bubbles:true}))
  e.target.value=field.value
})
gizmos.addEventListener('keydown',e=>{
  if(e.target.id!=='canvasText') return
  if(e.key==='Enter' && 'lines' in e.target.dataset && !e.metaKey && !e.ctrlKey) return
  if(e.key==='Escape'||e.key==='Enter'){
    e.stopPropagation()
    if(e.key==='Escape'){
      e.target.value=e.target.defaultValue
      e.target.dispatchEvent(new Event('input',{bubbles:true}))
    }
    e.target.blur()
    e.target.defaultValue=e.target.value
  }
})
// Escape brings the words back in the field of the panel too.
$('#panel').addEventListener('keydown',e=>{
  const field=e.target
  if(field.id!=='lettering' || e.key!=='Escape' || e.isComposing) return
  e.stopPropagation()
  if(field.value!==field.defaultValue){
    field.value=field.defaultValue
    field.dispatchEvent(new Event('input',{bubbles:true}))
    field.dispatchEvent(new Event('change',{bubbles:true}))
  }
  field.blur()
})
// A press on the canvas field ends the edit in the panel, and the redraw that follows must not take the field away.
let pressesText=false
addEventListener('pointerdown',e=>{pressesText=e.target.id==='canvasText'},true)
for(const type of ['pointerup','pointercancel'])addEventListener(type,()=>{pressesText=false},true)
stage.addEventListener('dblclick', (e) => {
  if(e.target.closest('#gizmos')) return
  if (tool !== 'select' || !selected || selected === 'object') return
  const input = $('#canvasText') || $('#lettering')
  if (input) {
    input.focus()
    input.select()
  }
})
// Orbit the camera in the opposite direction to keep the scene under the pointer.
$('#context').addEventListener('pointerdown', (e) => {
  const cube = e.target.closest('#axis')
  if (!cube || drag || gesture || e.button !== 0) return
  const handle = e.target.closest('[data-orbit]')
  const action = e.target.closest('[data-do]')?.dataset.do
  const box = cube.querySelector('svg').getBoundingClientRect()
  const px = e.clientX - box.left - box.width/2, py = e.clientY - box.top - box.height/2
  // All three axes meet at the centre, so the centre turns the camera.
  const centre = Math.hypot(px,py) <= 5
  const axis = !centre && handle?.dataset.orbit
  const x = e.clientX,
    y = e.clientY,
    frame = cur,
    a = cur.s.angle,
    b = cur.s.elev
  const pose = new T.Group()
  pose.rotation.set(-b * rad, a * rad, (cur.s.cameraRoll || 0) * rad, 'YXZ')
  // The editor labels X, Y, Z correspond to renderer X, Z, Y.
  const world = new T.Vector3(+(axis === 'X'), +(axis === 'Z'), +(axis === 'Y'))
  const screen = world.clone().applyQuaternion(pose.quaternion.clone().invert())
  const length = Math.hypot(screen.x, screen.y)
  const field = 'camera' + axis
  const start = cur.s[field] || 0
  const perPixel = 4.92 * Math.max(1, .74 * cur.s.h / cur.s.w) / (cur.s.zoom * photo.clientHeight)
  if (axis) cube.dataset.move = axis
  let moved = false
  e.preventDefault()
  cube.setPointerCapture(e.pointerId)
  cube.onpointermove = (event) => {
    const dx = event.clientX - x,
      dy = event.clientY - y
    if (frame !== cur || (Math.hypot(dx, dy) < 2 && !moved)) return
    if (!moved) {
      record()
      moved = true
    }
    if (axis) {
      const delta = length < .08 ? -dy : (dx * screen.x - dy * screen.y) / length
      const value = start + delta * perPixel
      cur.s[field] = event.shiftKey ? Math.round(value * 10) / 10 : value
    } else {
      cur.s.angle = Math.round(((a - dx + 2340) % 360) - 180)
      cur.s.elev = bound(b + dy, -89.9, 89.9)
      if (!event.altKey) {
        const right = Math.round(cur.s.angle / 90) * 90
        if (Math.abs(right - cur.s.angle) < 4) cur.s.angle = right
        if (Math.abs(cur.s.elev) < 4) cur.s.elev = 0
      }
    }
    markDirty()
    motionDraw()
    axes()
  }
  cube.onlostpointercapture = () => {
    cube.onpointermove = null
    // The redraw replaces the ball while its axis is still lit, so the light can go out softly.
    if (frame === cur && moved) return redraw()
    delete cube.dataset.move
    if (frame === cur && action) run(action)
  }
})

// Draw the guide between the floor and the subject, only in the editor.
function drawCameraGrid(c,w,h) {
  if (!cameraGrid) return
  c.save()
  c.strokeStyle='rgba(55,104,186,.42)'
  c.lineWidth=w/Math.max(1,photo.clientWidth)
  c.beginPath()
  function point(x,z) {
    const v=new T.Vector3(x,0,z).applyMatrix4(camera.matrixWorldInverse)
    v.z=Math.min(-camera.near,v.z)
    v.applyMatrix4(camera.projectionMatrix)
    return [(1+v.x)*w/2,(1-v.y)*h/2]
  }
  for(let i=-5;i<=5;i++) {
    c.moveTo(...point(i,-5))
    c.lineTo(...point(i,5))
    c.moveTo(...point(-5,i))
    c.lineTo(...point(5,i))
  }
  c.stroke()
  c.restore()
}

let angleDrag
function cameraDegrees(key,value) {
  return key==='elev' ? bound(value,-89.9,89.9) : ((value%360+540)%360)-180
}
function cameraText(key) {
  const n=Math.round(cameraDegrees(key,cur.s[key])*10)/10
  return String(n===-180 ? 180 : n || 0).replace('.',tr('app.decimalSeparator'))
}
// Both the quick camera menu and the sidebar contain the same controls.
const cameraPanel = $('main')
cameraPanel.addEventListener('pointerdown',e=>{
  const chart = e.target.closest('.positionChart')
  if (!chart || e.button!==0 || angleDrag || drag || gesture || !e.isPrimary) return
  const input = chart.querySelector('input'), number = e.target===input
  e.preventDefault()
  document.activeElement?.blur()
  const key=chart.dataset.angle, s=cur.s, start=s[key]
  const box=chart.querySelector('svg').getBoundingClientRect()
  const polar = event => Math.atan2(box.y+box.height/2-event.clientY,event.clientX-box.x-box.width/2)/rad
  const origin=polar(e)
  angleDrag = chart
  chart.setPointerCapture(e.pointerId)
  let moved=false
  chart.onpointermove=event=>{
    if (event.pointerId!==e.pointerId || s!==cur.s) return
    const dx=event.clientX-e.clientX, dy=event.clientY-e.clientY
    if (!moved && Math.hypot(dx,dy)<3) return
    let delta=dx*.5
    if (!number) {
      const angle=polar(event)
      delta=key==='elev' ? bound(angle,-90,90)-origin : angle-origin
    }
    const next=cameraDegrees(key,toStep(start+delta,turnStep(event)))
    if (next===s[key]) return
    if (!moved) record()
    moved=true
    s[key]=next
    motionDraw()
  }
  chart.onlostpointercapture=event=>{
    if (event.pointerId!==e.pointerId) return
    chart.onpointermove=chart.onlostpointercapture=null
    angleDrag=null
    if (s!==cur.s) return
    if (moved) { markDirty(); axes(); updateFramePreview() }
    else if (number) input.focus()
  }
})
cameraPanel.addEventListener('focusin',e=>{
  if (!e.target.matches('.positionChart input')) return
  // The field shows whole degrees. While it is edited it holds the exact number.
  e.target.value=cameraText(e.target.parentElement.dataset.angle)
  e.target.select()
})
cameraPanel.addEventListener('input',e=>{
  if (e.target.matches('.positionChart input')) e.target.editedScene=cur.s
})
cameraPanel.addEventListener('focusout',e=>{
  if (!e.target.matches('.positionChart input')) return
  const key=e.target.parentElement.dataset.angle
  const text=e.target.value.trim().replace(',','.').replace(/°$/,'')
  const edited=e.target.editedScene===cur.s
  delete e.target.editedScene
  if (edited && text && Number.isFinite(Number(text))) {
    const value=cameraDegrees(key,Number(text))
    if (Math.abs(cameraDegrees(key,value-cur.s[key]))>.00001) {
      record()
      cur.s[key]=value
      axes()
      updateFramePreview()
    }
  }
  updateCameraPanel(cur.s)
})
cameraPanel.addEventListener('keydown',e=>{
  if (!e.target.matches('.positionChart input')) return
  if (e.key==='Enter') return e.target.blur()
  const step={ArrowUp:1,ArrowDown:-1}[e.key]
  if (!step) return
  e.preventDefault()
  const key=e.target.parentElement.dataset.angle
  // To the next round number: 10°, with Shift 1°, with Alt (Option) 0.1°.
  const size=e.shiftKey?1:e.altKey?.1:10, now=cur.s[key]/size, near=1e-6
  const next=cameraDegrees(key,+((step>0?Math.floor(now+near)+1:Math.ceil(now-near)-1)*size).toFixed(1))
  if (next===cur.s[key]) return
  delete e.target.editedScene
  if (!e.repeat) record()
  cur.s[key]=next
  e.target.value=cameraText(key)
  e.target.select()
  axes()
  motionDraw()
  markDirty()
})
