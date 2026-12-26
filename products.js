// Dimensions in millimetres. Only the editor normalises size for initial framing.
function productSize(p) {
  if (p.shape === 'folder' && p.open) return [p.size[0] * 2 + p.spine, p.size[1]]
  if (p.shape === 'tote') {
    const [length, width, span] = p.strap
    return [p.size[0], p.size[1] - 29 + (length + width + span * (1 - Math.PI / 2)) / 2]
  }
  if (p.shape === 'keyring') return [p.size[0], p.hole[0] + (p.style === 'heart' ? 20.4 : 15.4) + 21.7]
  if (p.size) return [p.size[0], p.size[1] + (p.lift || 0)]
  const radius = Math.max(...p.profile.map((a) => a[0]), p.cap?.radius || 0)
  const reach = p.handle ? Math.max(...p.handle.path.map((a) => a[0])) + p.handle.radius : radius
  return [radius + reach, p.profile.at(-1)[1] + (p.cap?.height || 0)]
}
function productScale(p) {
  const [w, h] = productSize(p)
  return Math.min(4.65 / w, 3.56 / h)
}
// The meshes built in studio.js have no parameters in millimetres: this is the size of one scene unit in each.
const builtInMillimetres = {can:33, bottle:35, box:45, book:59, cup:40.6, tag:19.4,
  web:79.4, phone:40, laptop:78, tablet:66.7, billboard:1111, city:500, poster:164.7}
// Scene units per millimetre at scale 1. Objects of a frame are in proportion when scale × modelScale is the same.
const modelScale = kind => products[kind] ? productScale(products[kind]) : 1 / (builtInMillimetres[kind] || 35)
// Billboards, city lights and vehicles: taller than 1.4 m or wider than 1.9 m. The size alone decides, not the category.
const isOutdoor = kind => modelScale(kind) < 1 / 400
// They are measured against each other only. Without peers there is nothing to measure by.
function sceneUnit(items, kind) {
  const units = items.filter(o => !o.hidden && isOutdoor(o.kind) === isOutdoor(kind))
    .map(o => o.scale * modelScale(o.kind)).sort((a, b) => a - b)
  return units[(units.length - 1) >> 1]
}
// The part of the scale that comes from the real size. Relief, weave and grain keep their millimetres in it.
function fitScale(o, fit) {
  if (fit === 1) delete o.fit
  else o.fit = fit
  return fit
}
const ownScale = (o, value = o.scale) => Math.abs(value || 1) / (o.fit || 1)
// Millimetres of the object in one scene unit. A size given by hand makes the object itself larger.
const itemMillimetres = o => 1 / (modelScale(o.kind) * (o.fit || 1))
// The largest object of a new scene keeps scale 1.
function realSizes(items) {
  for (const o of items) {
    const unit = Math.min(...items.filter(v => isOutdoor(v.kind) === isOutdoor(o.kind)).map(v => modelScale(v.kind)))
    o.scale = o.height = fitScale(o, unit / modelScale(o.kind))
  }
}
function radiusAt(profile, y) {
  const i = Math.max(
    1,
    profile.findIndex((a) => a[1] >= y),
  )
  const [a, b] = profile[i - 1],
    [c, d] = profile[i]
  return a + ((c - a) * (y - b)) / (d - b || 1)
}
function penTip(profile) {
  return profile.find(([, y]) => y >= 2)
}
// A closed outline traced clockwise in mm, as a function of u in 0..1. A turn over 35° is a corner and stays sharp,
// the other points are joined smoothly. Corners fall on whole steps of count, so the mesh does not cut them off.
function tracedOutline(points, count) {
  const at = (i) => points.at(i % points.length), { hypot, atan2, sin, cos, abs, max, round } = Math
  const heading = (i) => atan2(at(i + 1)[1] - at(i)[1], at(i + 1)[0] - at(i)[0])
  const gap = (i) => hypot(at(i + 1)[0] - at(i)[0], at(i + 1)[1] - at(i)[1])
  const turn = (i) => { const a = heading(i) - heading(i - 1 + points.length); return atan2(sin(a), cos(a)) }
  const isCorner = points.map((_, i) => abs(turn(i)) > .61)
  const first = max(0, isCorner.indexOf(true)), runs = []
  for (let i = first; i < first + points.length; i++) {
    if (i === first || isCorner[i % points.length]) runs.push({ from: i, length: 0, gaps: [] })
    const run = runs.at(-1)
    run.gaps.push(gap(i))
    run.length += gap(i)
  }
  const total = runs.reduce((n, r) => n + r.length, 0)
  for (const run of runs) run.steps = max(1, round(run.length / total * count))
  runs.reduce((a, b) => b.length > a.length ? b : a).steps += count - runs.reduce((n, r) => n + r.steps, 0)
  const tangent = (i, leaving) => {
    if (isCorner[i % points.length]) { const a = heading(leaving ? i : i - 1 + points.length); return [cos(a), sin(a)] }
    const a = heading(i - 1 + points.length) + turn(i) * gap(i - 1 + points.length) / (gap(i - 1 + points.length) + gap(i))
    return [cos(a), sin(a)]
  }
  return (u) => {
    let step = (u - Math.floor(u)) * count, j = 0
    while (j < runs.length - 1 && step >= runs[j].steps) step -= runs[j++].steps
    const run = runs[j]
    let rest = step / run.steps * run.length, n = 0
    while (n < run.gaps.length - 1 && rest > run.gaps[n]) rest -= run.gaps[n++]
    const i = run.from + n, g = run.gaps[n], t = rest / g, a = tangent(i, true), b = tangent(i + 1, false)
    return [0, 1].map((c) => (1 + 2 * t) * (1 - t) ** 2 * at(i)[c] + t * (1 - t) ** 2 * g * a[c] +
      t * t * (3 - 2 * t) * at(i + 1)[c] - t * t * (1 - t) * g * b[c])
  }
}
// Replace the centre quad of each rounded face, preserving its UVs and outer bevel.
function punchBinding(geo, left, right, rows, halfHeight) {
  const {position, normal, uv} = geo.attributes
  const points = [], normals = [], coords = []
  const z = geo.parameters.depth / 2
  function quad(a, b, c, d, n, map) {
    for (const p of [a,b,c, a,c,d]) {
      points.push(...p)
      normals.push(...n)
      coords.push(...map(...p))
    }
  }
  const groups = geo.groups.slice()
  geo.clearGroups()
  for (const {start, count, materialIndex} of groups) {
    const first = points.length / 3
    const copy = (a,b) => {
      points.push(...position.array.subarray(3*a, 3*b))
      normals.push(...normal.array.subarray(3*a, 3*b))
      coords.push(...uv.array.subarray(2*a, 2*b))
    }
    if (materialIndex < 4) copy(start, start + count)
    else {
      const i = start + count / 2 - 3
      copy(start, i)
      copy(i + 6, start + count)
      const sign = materialIndex === 4 ? 1 : -1
      const x = Math.abs(position.getX(i)), y = position.getY(i)
      const u = sign * (.5 - uv.getX(i)) / x, v = (uv.getY(i) - .5) / y
      const strip = (a,b,c,d) => {
        if (sign < 0) [a,b] = [b,a]
        const t = z * sign
        quad([a,c,t],[b,c,t],[b,d,t],[a,d,t],[0,0,sign],(x,y) => [.5 + x*u, .5 + y*v])
      }
      strip(-x,left,-y,y)
      strip(right,x,-y,y)
      let bottom = -y
      for (const row of rows) {
        strip(left,right,bottom,row-halfHeight)
        bottom = row+halfHeight
      }
      strip(left,right,bottom,y)
    }
    geo.addGroup(first, points.length / 3 - first, materialIndex)
  }
  const first = points.length / 3
  for (const row of rows) {
    const bottom = row-halfHeight, top = row+halfHeight
    for (const s of [-1,1]) {
      const x = s > 0 ? left : right, y = s > 0 ? bottom : top, t = z*s
      quad([x,bottom,-t],[x,top,-t],[x,top,t],[x,bottom,t],[s,0,0],(x,y,z) => [y,z])
      quad([left,y,t],[right,y,t],[right,y,-t],[left,y,-t],[0,s,0],(x,y,z) => [x,z])
    }
  }
  geo.addGroup(first, points.length / 3 - first, 0)
  for (const [name,values] of Object.entries({position:points, normal:normals, uv:coords}))
    geo.setAttribute(name, new position.constructor(new Float32Array(values), name === 'uv' ? 2 : 3))
  return geo
}
// Follow the exact display outline and keep its UVs as the only picking surface.
function displayGlass(group, thickness) {
  const screen = group.children[0], depth = screen.geometry.parameters.depth
  const cover = new T.Mesh(screen.geometry, {slot: 8, side: 0})
  cover.scale.z = thickness / depth
  cover.position.copy(screen.position)
  cover.position.z += (depth * screen.scale.z + thickness) / 2
  cover.layers.disable(0)
  if (screen.userData.lid) cover.userData.lid = true
  group.add(cover)
}
// Devices follow dimensional drawings, in mm. An outline is a closed list of points, counterclockwise as seen from +z.
// The corner of a metal case is a superellipse that starts 1.5 radii before the corner, small parts take a plain arc.
// front and back are extra points [x,y] on the lower and the upper edge, for cuts in the edge.
function deviceOutline(w, h, r, {steps = 8, soft = true, front = [], back = []} = {}) {
  const reach = Math.min(r * (soft ? 1.5 : 1), w / 2, h / 2), power = soft ? .63 : 1
  const X = w / 2 - reach, Y = h / 2 - reach, points = []
  for (let corner = 0; corner < 4; corner++) {
    const [c, s] = [[1, 0], [0, 1], [-1, 0], [0, -1]][corner]
    for (let i = 0; i <= steps; i++) {
      const t = Math.PI / 2 * i / steps
      const x = reach * (i < steps ? Math.cos(t) ** power : 0), y = reach * Math.sin(t) ** power
      points.push([(c - s) * X + c * x - s * y, (c + s) * Y + s * x + c * y])
    }
    if (corner === 0) for (const [u, v] of back) points.push([u, Math.min(h / 2, v)])
    if (corner === 2) for (const [u, v] of front) points.push([u, Math.max(-h / 2, v)])
  }
  return points
}
// Triangles of a flat outline with one optional hole, both counterclockwise, as indices into [...outline, ...hole].
function fillOutline(outline, hole) {
  const points = [...outline, ...(hole || [])]
  const cross = (a, b, c) => (points[b][0] - points[a][0]) * (points[c][1] - points[a][1]) -
    (points[b][1] - points[a][1]) * (points[c][0] - points[a][0])
  const ring = outline.map((_, i) => i), triangles = []
  if (hole) {
    // Join the hole to the nearest point of the outline that sees it.
    const inner = hole.map((_, i) => outline.length + i).reverse()
    const edges = [ring.slice(), inner].flatMap(a => a.map((v, i) => [v, a[(i + 1) % a.length]]))
    let best, near = Infinity
    for (const a of ring) for (const b of inner) {
      const gap = Math.hypot(points[a][0] - points[b][0], points[a][1] - points[b][1])
      if (gap < near && !edges.some(([c, d]) => cross(a, b, c) * cross(a, b, d) < 0 && cross(c, d, a) * cross(c, d, b) < 0))
        [best, near] = [[a, b], gap]
    }
    const at = inner.indexOf(best[1])
    ring.splice(ring.indexOf(best[0]) + 1, 0, ...inner.slice(at), ...inner.slice(0, at + 1), best[0])
  }
  while (ring.length > 2) {
    const n = ring.length
    const turn = i => cross(ring[(i + n - 1) % n], ring[i], ring[(i + 1) % n])
    let ear = ring.findIndex((b, i) => {
      if (turn(i) < 1e-7) return false
      const corner = [ring[(i + n - 1) % n], b, ring[(i + 1) % n]]
      return !ring.some(p => !corner.some(q => points[q][0] === points[p][0] && points[q][1] === points[p][1]) &&
        corner.every((q, j) => cross(q, corner[(j + 1) % 3], p) > -1e-9))
    })
    if (ear >= 0) triangles.push([ring[(ear + n - 1) % n], ring[ear], ring[(ear + 1) % n]])
    else ear = Math.max(0, ring.findIndex((_, i) => Math.abs(turn(i)) < 1e-7))
    ring.splice(ear, 1)
  }
  return triangles
}
// Collects swept parts of one material and returns them as one mesh.
function deviceMesh() {
  const points = [], triangles = []
  return {
    // Join matching outlines [points,z] in order. Each run is smooth, a new run starts a sharp edge.
    // start and end close the first and the last outline, hole cuts the end.
    sweep(runs, {start = false, end = false, hole, at = [0, 0, 0]} = {}) {
      const put = ([outline, z]) => {
        const first = points.length
        for (const [x, y] of outline) points.push([x + at[0], y + at[1], z + at[2]])
        return first
      }
      runs.forEach((run, r) => {
        const n = run[0][0].length, rows = run.map(put)
        for (let j = 1; j < rows.length; j++) for (let i = 0; i < n; i++) {
          const a = rows[j-1] + i, b = rows[j-1] + (i + 1) % n, c = rows[j] + (i + 1) % n, d = rows[j] + i
          triangles.push([a, b, c], [a, c, d])
        }
        if (start && !r) for (const t of fillOutline(run[0][0])) triangles.push(t.map(i => rows[0] + i).reverse())
        if (end && r === runs.length - 1) {
          const inner = hole && put([hole, run.at(-1)[1]])
          for (const t of fillOutline(run.at(-1)[0], hole))
            triangles.push(t.map(i => i < n ? rows.at(-1) + i : inner + i - n))
        }
      })
      return this
    },
    // Planar UVs over the whole part. They lean along z, so the sides have a direction too.
    build(k) {
      const v = (i, j) => new T.Vector3(...points[i]).sub(new T.Vector3(...points[j]))
      const kept = triangles.filter(([a, b, c]) => v(b, a).cross(v(c, a)).length() > 1e-7)
      const used = [...new Set(kept.flat())], order = new Map(used.map((i, j) => [i, j]))
      const list = used.map(i => points[i])
      const [x, y, z] = [0, 1, 2].map(axis => {
        const all = list.map(q => q[axis])
        return [Math.min(...all), Math.max(...all)]
      })
      const w = x[1] - x[0], h = y[1] - y[0]
      const geo = new T.CylinderGeometry(1, 1, 1, 3, 1)
      const Attribute = geo.attributes.position.constructor
      const set = (name, values, size) => geo.setAttribute(name, new Attribute(new Float32Array(values), size))
      geo.clearGroups()
      geo.setIndex(kept.flat().map(i => order.get(i)))
      set('position', list.flatMap(q => q.map(n => n * k)), 3)
      set('normal', list.flatMap(() => [0, 0, 1]), 3)
      set('uv', list.flatMap(q => [(q[0] - x[0] + q[2] - z[1]) / w, (q[1] - y[0] + (q[2] - z[1]) * .37) / h]), 2)
      geo.computeVertexNormals()
      geo.parameters = {width: w * k, height: h * k, depth: (z[1] - z[0]) * k}
      return geo
    },
  }
}
// The picture lies on the front face of a plate as thick as the device. Only that face is drawn.
function deviceScreen(w, h, d, r, k, soft = false) {
  const geo = deviceMesh().sweep([[[deviceOutline(w, h, r, {soft}), d / 2]]], {end: true}).build(k)
  geo.parameters.depth = d * k
  return geo
}
// Flat labels on the keycaps, in slot 9. Each cap gets one rectangle of its own, all share one picture of the keyboard.
// caps are [x, y, width, height] in mm as seen from above, y goes to the rear edge. The order follows keyLabels.
function keyLegends(k, set, caps, at) {
  const plain = {soft: false, steps: 1}, part = deviceMesh()
  for (const [x, y, w, h] of caps) part.sweep([[[deviceOutline(w, h, .01, plain), 0]]], {end: true, at: [x, y, 0]})
  const geo = part.build(k)
  geo.rotateX(-Math.PI / 2)
  const legends = new T.Mesh(geo, {slot: 9, side: 0})
  legends.position.set(...at.map(n => n * k))
  legends.layers.disable(0)
  const range = i => [Math.min(...caps.map(c => c[i] - c[i + 2] / 2)), Math.max(...caps.map(c => c[i] + c[i + 2] / 2))]
  legends.userData.legends = {set, caps, box: [range(0), range(1)]}
  return legends
}
const letterKeys = [...'QWERTYUIOP', '{[', '}]', '|\\', ...'ASDFGHJKL', ':;', '"\'', ...'ZXCVBNM', '<,', '>.', '?/']
const digitKeys = ['~`', '!1', '@2', '#3', '$4', '%5', '^6', '&7', '*8', '(9', ')0', '_-', '+=']
// US English layouts, key by key from the rear left. A word before a colon names a small drawing.
const keyLabels = {
  aluminum: ['esc', 'dim:F1', 'sun:F2', 'windows:F3', 'search:F4', 'mic:F5', 'moon:F6', 'rewind:F7', 'play:F8', 'forward:F9',
    'mute:F10', 'quiet:F11', 'loud:F12', 'touch:', ...digitKeys, 'erase:', 'tab:', ...letterKeys.slice(0, 13),
    'caps:', ...letterKeys.slice(13, 24), 'return:', 'shift:', ...letterKeys.slice(24), 'shiftRight:',
    'globe:fn', 'control:control', 'option:option', 'command:command', '', 'commandRight:command', 'optionRight:option',
    'left:', 'up:', 'down:', 'right:'],
  black: ['Esc', 'mute:F1', 'less:F2', 'more:F3', 'micOff:F4', 'dimLess:F5', 'dimMore:F6', 'screens:F7', 'Mode:F8', 'PrtSc:F9',
    'snip:F10', 'copies:F11', 'star:F12', 'Delete>', ...digitKeys, 'Backspace>', 'Tab', ...letterKeys.slice(0, 13),
    'CapsLock', ...letterKeys.slice(13, 24), 'Enter>', 'Shift', ...letterKeys.slice(24), 'Shift>',
    'Ctrl', 'Fn', 'Start', 'Alt', 'light:', 'Alt', 'Ctrl', 'openLeft:', 'openUpDown:', 'openRight:'],
}
// Line drawings in mm around their center, y goes down. A leading * fills the shape.
const keyIcons = (() => {
  const ray = (r, q, n = 8) => Array.from({length: n}, (_, i) => {
    const a = i * 2 * Math.PI / n, p = m => (m * Math.cos(a)).toFixed(2) + ' ' + (m * Math.sin(a)).toFixed(2)
    return 'M' + p(r) + 'L' + p(q)
  }).join('')
  const ring = (r, x = 0, y = 0) => `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`
  const box = (x, y, w, h) => `M${x} ${y}h${w}v${h}h${-w}Z`
  const speaker = 'M-2 -.55h.9L.1 -1.45V1.45L-1.1 .55H-2Z', mic = 'M-.55 -1a.55 .55 0 0 1 1.1 0V.1a.55 .55 0 0 1 -1.1 0ZM-1.15 -.1a1.15 1.15 0 0 0 2.3 0M0 1.05V1.75M-.7 1.75H.7'
  const arrow = 'M0 -1.6L1.7 .1H.8V'
  return {
    dim: ring(.6) + ray(1.05, 1.3), sun: ring(.75) + ray(1.2, 1.75),
    windows: box(-2.1, -1.4, 2.2, 1.2) + box(-2.1, .3, 2.2, 1.1) + box(.7, -1.4, 1.4, 2.8),
    search: ring(1.05, -.3, -.3) + 'M.5 .5L1.55 1.55', mic,
    moon: 'M-.45 -1.5A1.55 1.55 0 1 0 1.5 .55A1.35 1.35 0 0 1 -.45 -1.5Z',
    rewind: 'M-.1 -1.1V1.1L-2.1 0ZM2.1 -1.1V1.1L.1 0Z', forward: 'M.1 -1.1V1.1L2.1 0ZM-2.1 -1.1V1.1L-.1 0Z',
    play: 'M-2 -1.2V1.2L.2 0ZM1 -1.2V1.2M1.9 -1.2V1.2',
    mute: speaker + 'M-1.9 -1.7L1.5 1.7', quiet: speaker + 'M.8 -.7a1 1 0 0 1 0 1.4',
    loud: speaker + 'M.8 -.7a1 1 0 0 1 0 1.4M1.4 -1.2a1.7 1.7 0 0 1 0 2.4',
    less: speaker + 'M1 0H2.4', more: speaker + 'M1 0H2.4M1.7 -.7V.7', micOff: mic + 'M-1.6 -1.6L1.6 1.6',
    dimLess: 'M1.7 0H3' + ring(.6, -.6) + ray(1, 1.45).replace(/([ML])(\S+)/g, (_, c, x) => c + (x - .6).toFixed(2)),
    dimMore: 'M1.7 0H3M2.35 -.65V.65' + ring(.6, -.6) + ray(1, 1.45).replace(/([ML])(\S+)/g, (_, c, x) => c + (x - .6).toFixed(2)),
    screens: box(-2.3, -1.1, 1.8, 1.6) + 'M-2.7 1.1H-.1' + box(.5, -1.1, 2.1, 2.2),
    snip: 'M-1.9 -1.2h.8M-.5 -1.2h.8M-1.9 -1.2v.7M-1.9 .2v.9h.8M.2 -.4L2 1.3M2 -.4L.2 1.3',
    copies: box(-1.9, -1.3, 2.4, 1.6) + 'M1.1 -.4H1.9V1.3H-.6V.8',
    star: 'M0 -1.6L.47 -.5L1.6 -.45L.72 .28L1 1.4L0 .75L-1 1.4L-.72 .28L-1.6 -.45L-.47 -.5Z',
    touch: ring(5.6),
    tab: 'M-1.9 0H1.1M.1 -1L1.1 0L.1 1M1.8 -1.2V1.2', caps: arrow + '1.1H-.8V.1H-1.7ZM-.8 1.75H.8', shift: arrow + '1.5H-.8V.1H-1.7Z',
    erase: 'M-2.1 0L-.8 -1.3H2V1.3H-.8ZM0 -.55L1.1 .55M1.1 -.55L0 .55', return: 'M1.8 -1.3V.4H-1.8M-.8 -.6L-1.8 .4L-.8 1.4',
    globe: ring(1.6) + 'M-1.6 0H1.6M0 -1.6V1.6M0 -1.6a1.1 1.75 0 0 0 0 3.2a1.1 1.75 0 0 0 0 -3.2',
    control: 'M-1.3 .5L0 -.8L1.3 .5', option: 'M-1.8 -1.1H-.7L.7 1.1H1.8M.5 -1.1H1.8',
    command: [[1, 1], [-1, 1], [-1, -1], [1, -1]].map(([x, y]) =>
      `M${x * .65} ${y * .65}H${x * 1.2}A.55 .55 0 1 ${x * y > 0 ? 1 : 0} ${x * .65} ${y * 1.2}Z`).join('') + box(-.65, -.65, 1.3, 1.3),
    left: '*M1 -1.25V1.25L-1.2 0Z', right: '*M-1 -1.25V1.25L1.2 0Z', up: '*M-1.25 1H1.25L0 -1.2Z', down: '*M-1.25 -1H1.25L0 1.2Z',
    openLeft: 'M1 -1.5L-1 0L1 1.5', openRight: 'M-1 -1.5L1 0L-1 1.5',
    openUpDown: 'M-1.5 -3L0 -4.8L1.5 -3M-1.5 3L0 4.8L1.5 3',
    light: 'M' + ray(1.1, 1.9, 12).split('M').filter((_, i) => i > 6 || i === 1).join('M'),
  }
})()
// Paint the picture for one keyboard. Only the browser calls it, the font is the Inter of the editor.
// Light labels on dark keys, dark ones on light keys.
function keyInk(keys) {
  const {r, g, b} = new T.Color(keys)
  return .2126 * r + .7152 * g + .0722 * b > .2 ? '#1d1d1f' : '#ecedef'
}
function paintKeyLegends({set, caps, box: [[left, right], [front, rear]]}, ink, width = 3072) {
  const u = width / (right - left), ctx = surface(width, Math.round((rear - front) * u))
  const black = set === 'black'
  ctx.fillStyle = ctx.strokeStyle = ink
  ctx.lineJoin = ctx.lineCap = 'round'
  const text = (value, x, y, size, align = 'center', weight = 400) => {
    // Set the type larger and scale it down, tiny font sizes lose their spacing.
    ctx.font = `${weight} 100px Inter, Arial, sans-serif`
    ctx.textAlign = align
    ctx.save()
    ctx.translate(x, y)
    ctx.scale(size / 100, size / 100)
    ctx.fillText(value, 0, 36)
    ctx.restore()
  }
  const keyIcon = (name, x, y, line = .24) => {
    const path = keyIcons[name], shape = new Path2D(path.replace('*', ''))
    ctx.save()
    ctx.translate(x, y)
    ctx.lineWidth = line
    path[0] === '*' ? ctx.fill(shape) : ctx.stroke(shape)
    ctx.restore()
  }
  caps.forEach(([x, y, w, h], i) => {
    const label = keyLabels[set][i]
    if (!label) return
    ctx.setTransform(u, 0, 0, u, (x - left) * u, (rear - y) * u)
    const [name, word] = label.length > 2 || label === 'Fn' ? label.split(':') : [], X = w / 2, Y = h / 2
    if (black) {
      if (word) {
        if (keyIcons[name]) keyIcon(name, 0, -2)
        else text(name, 0, -2, 2.5, 'center', 500)
        text(word, 0, 2.6, 2.1, 'center', 500)
      } else if (name === 'light') keyIcon(name, 3.6 - X, Y - 2.6)
      else if (word === '') keyIcon(name, 0, 0, .34)
      else if (name) name.endsWith('>') ? text(name.slice(0, -1), X - 1.8, 3.2 - Y, 3.2, 'right') : text(name, 1.8 - X, 3.2 - Y, 3.2, 'left')
      else if (label.length === 2) {
        text(label[0], 4.4 - X, 3.4 - Y, 4)
        text(label[1], 4.4 - X, Y - 4.2, 4.6)
      } else text(label, 4.4 - X, 3.7 - Y, 5)
      return
    }
    if (name === 'touch') keyIcon(name, 0, 0, .12)
    else if (/^F\d/.test(word)) {
      keyIcon(name, 0, -2.4)
      text(word, 0, 4.1, 2.5)
    } else if (name === 'esc') text(name, 2.6 - X, 4.6, 3.2, 'left')
    else if (['left', 'right', 'up', 'down'].includes(name)) keyIcon(name, 0, 0)
    else if (word === '') {
      const end = /erase|return|Right/.test(name), drawing = name.replace('Right', '')
      keyIcon(drawing, (end ? 1 : -1) * (X - 4.2), 3.9)
      if (name === 'caps') {
        ctx.beginPath()
        ctx.arc(3.2 - X, -4.6, .4, 0, 7)
        ctx.fill()
      }
    } else if (name === 'globe') {
      keyIcon(name, 4 - X, 4)
      text(word, X - 2.4, 4, 3.1, 'right')
    } else if (word) {
      const end = name.endsWith('Right')
      keyIcon(name.replace('Right', ''), (end ? 1 : -1) * (X - 4), -3.6)
      text(word, 0, 4, 3)
    } else if (label.length === 2) {
      const digit = /\d/.test(label[1])
      text(label[0], 0, -3.5, digit ? 3.7 : 4.4)
      text(label[1], 0, 3.1, digit ? 5.3 : 4.6)
    } else text(label, 0, 0, 5.4)
    // The ridges for the index fingers.
    if (label === 'F' || label === 'J') {
      ctx.lineWidth = .22
      ctx.globalAlpha = .4
      ctx.stroke(new Path2D('M-1.7 6.2H1.7'))
      ctx.globalAlpha = 1
    }
  })
  return ctx
}
// A laptop from its drawing, open at a right angle. The lid turns around the hinge axis:
// hinge is [distance from the outer face, distance from the rear edge, half width of the cut in the base, its depth].
function buildLaptop(p, k, {group, add, solid}, {ink, trim, detail, body}) {
  const [w, h, d] = p.size, [a, b] = p.opening
  const [axisDown, axisIn, cut, cutDepth] = p.hinge
  const foot = p.foot, top = foot + p.baseHeight
  const axisY = foot + p.baseHeight + p.gap + d - axisDown, axisZ = axisDown - d / 2
  const floor = axisY - axisIn, y = floor + h / 2, rear = axisZ - axisIn
  const outline = (inset, options) => deviceOutline(w - 2 * inset, h - 2 * inset, Math.max(p.radius - inset, 3), options)
  const plate = (mat, runs, options, at) => add(deviceMesh().sweep(runs, options).build(k), mat, ...at)

  // The lid: a metal tray with a rounded outer edge around a sheet of dark glass.
  const screenY = floor + h - p.screenTop - b / 2
  const screen = add(deviceScreen(a, b, d, p.screenRadius, k), ink, 0, screenY, .4825 * d)
  screen.scale.z = .035
  const round = p.lidRound, rim = d - .2, arc = [0, 1, 2, 3, 4].map(i => Math.PI / 8 * i)
  const shell = plate(trim, [
    [...arc.map(t => [outline(round * (1 - Math.sin(t))), -d / 2 + round * (1 - Math.cos(t))]), [outline(0), rim - d / 2 - .25],
      [outline(.25), rim - d / 2]],
    [[outline(.25), rim - d / 2], [outline(p.glass), rim - d / 2]],
  ], {start: true}, [0, y, 0])
  shell.userData.shadowPart = 'lid'
  // The size of the plain back drives the sticker sheet.
  shell.geometry.parameters = {width: w * k, height: h * k, depth: d * k}
  plate(detail, [[[outline(p.glass), rim - d / 2 - .1], [outline(p.glass), d / 2 - .12], [outline(p.glass + .12), d / 2 - .03]]],
    {end: true}, [0, y, 0])
  const [camW, camH, camTop] = p.camera
  plate(detail, [[[deviceOutline(camW, camH, p.cameraRadius ?? camH / 2, {soft: false}), 0]]], {end: true},
    [0, floor + h - camTop, d / 2 + .05])
  // The rear edge of the lid reaches into the cut of the base and covers the hinge.
  if (p.lip) solid(2 * cut - 1.4, 1.2, p.lip, 0, floor + .62, p.lip / 2 - d / 2 + .6, .5, trim)
  if (typeof stickerSheet === 'function' && canSticker({kind: p.id})) stickerSheet(group, shell, p.radius * k, .22 * k)
  for (const part of group.children) part.userData.lid = true
  group.userData.hinge = [0, axisY * k, axisZ * k]

  // The base lies on its back in the sweep: y runs to the rear, z runs up.
  const slot = h / 2 - cutDepth
  const [scoopW, scoopIn, scoopDown] = p.scoop
  const ring = (inset, z) => {
    const sink = Math.max(0, Math.min(1, (z - p.baseHeight) / scoopDown + 1)) ** .5 * scoopIn
    const push = [0, .3, .62, .86, 1], side = push.map((t, i) => [scoopW / 2 - i * scoopIn * .15, sink * t - h / 2])
    return [outline(inset, {
      back: [[cut, h], [cut, h], [cut, slot], [cut, slot], [-cut, slot], [-cut, slot], [-cut, h], [-cut, h]],
      front: [...side.map(([x, v]) => [-x, v]), ...side.reverse()],
    }), z]
  }
  const H = p.baseHeight, flat = {soft: false, steps: 3}
  const [wellW, wellH, wellTop] = p.keyboard
  const well = deviceOutline(wellW, wellH, 3.4, flat).map(([x, v]) => [x, v + h / 2 - wellTop - wellH / 2])
  const middle = rear + h / 2
  const lay = (part, mat, z = 0) => {
    const geo = part.build(k)
    geo.rotateX(-Math.PI / 2)
    return add(geo, mat, 0, foot + z, middle)
  }
  const deck = lay(deviceMesh().sweep([[
    ...p.edge.map(([inset, z]) => ring(inset, z)),
    ...[1, .85, .6, .3].map(t => ring(0, H - t * scoopDown)),
    ring(0, H - .3), ring(.1, H - .09), ring(.35, H),
  ]], {start: true, end: true, hole: well}), trim)
  deck.userData.shadowPart = 'deck'
  // The shadow starts at the desk, under the feet.
  deck.geometry.computeBoundingBox()
  deck.geometry.boundingBox.min.y -= foot * k
  // Every cap stands on the floor of one well, level with the deck. The floor is dark or has the color of the case.
  const deep = 1.3, keys = deviceMesh()
  const bed = p.lightWell ? deviceMesh() : keys
  bed.sweep([[[well, H], [well, H - deep]], [[well, H - deep]]], {end: true})
  if (p.lightWell) lay(bed, trim)
  const unit = 19, line = 18.5, left = -7.25 * unit, caps = []
  const cap = (x, row, span, tall = 16.5, shift = 0) => {
    const cw = span * unit - 2.1, sides = {soft: false, steps: 2}
    const at = [left + (x + span / 2) * unit, h / 2 - wellTop - wellH / 2 + (2.5 - row) * line + shift, 0]
    caps.push([at[0], at[1], cw - .8, tall - .8])
    keys.sweep([[
      [deviceOutline(cw, tall, 1.5, sides), H - deep],
      [deviceOutline(cw, tall, 1.5, sides), H - .32],
      [deviceOutline(cw - .5, tall - .5, 1.25, sides), H - .08],
    ]], {end: true, at})
  }
  const one = n => Array(n).fill(1)
  const rows = [[1.5, ...one(13)], [...one(13), 1.5], [1.5, ...one(13)], [1.75, ...one(11), 1.75],
    [2.25, ...one(10), 2.25], [1, 1, 1, 1.25, 5, 1.25, 1]]
  rows.forEach((row, j) => {
    let x = 0
    for (const span of row) {
      cap(x, j, span)
      x += span
    }
    // Arrows: half caps, left and right at the bottom, up and down in one column.
    if (j === 5) for (const [i, s] of [[0, -1], [1, 1], [1, -1], [2, -1]]) cap(x + i, j, 1, 7.8, s * 4.35)
  })
  lay(keys, detail)
  group.userData.legends = keyLegends(k, 'aluminum', caps, [0, foot + H - .03, middle])

  // A fine line around the trackpad.
  const [padW, padH, padTop] = p.trackpad
  const pad = deviceMesh().sweep([[[deviceOutline(padW, padH, 3.5, flat), .03], [deviceOutline(padW - .7, padH - .7, 3.15, flat), .03]]],
    {at: [0, h / 2 - padTop - padH / 2, 0]})
  if (p.speakers) {
    const [gw, gh, gx, gtop] = p.speakers, step = 1.6, dot = .45
    for (const side of [-1, 1]) for (let i = 0; i < Math.round(gw / step); i++) for (let j = 0; j < Math.round(gh / step); j++) {
      const x = side * (w / 2 - gx - gw / 2) + (i + .5) * step - gw / 2, v = h / 2 - gtop - (j + .5) * step
      pad.sweep([[[[[-dot, -dot], [dot, -dot], [dot, dot], [-dot, dot]], .03]]], {end: true, at: [x, v, 0]})
    }
  }
  lay(pad, detail, H)

  if (cut) {
    const barrel = new T.CylinderGeometry(2.3 * k, 2.3 * k, (2 * cut - 1.2) * k, 16)
    add(barrel, detail, 0, axisY, axisZ - .1).rotation.z = Math.PI / 2
    // Sleeves in the color of the case on both ends of the hinge.
    if (p.sleeve) for (const x of [-1, 1])
      add(new T.CylinderGeometry(2.36 * k, 2.36 * k, p.sleeve * k, 16), trim, x * (cut - .5 - p.sleeve / 2), axisY, axisZ - .1)
        .rotation.z = Math.PI / 2
  }
  for (const x of [-1, 1]) for (const z of [-1, 1])
    add(new T.CylinderGeometry(p.feet[0] * k, (p.feet[0] - .7) * k, (foot + .6) * k, 32), detail,
      x * (w / 2 - p.feet[1]), (foot + .6) / 2, middle + z * (h / 2 - p.feet[1]))
  // Ports [side, offset from the middle to the front, width, height] lie on the straight part of the side.
  for (const [side, offset, pw, ph, height = p.portHeight] of p.ports) {
    const mesh = plate(detail, [[[deviceOutline(pw, ph, ph / 2, {soft: false, steps: 5}), 0]]], {end: true},
      [side * (w / 2 + .02), foot + height, middle + offset])
    mesh.rotation.y = side * Math.PI / 2
  }
  for (const [offset, length, height, inset] of p.vents || []) for (const side of [-1, 1])
    solid(1.6, 1.1, length, side * (w / 2 - inset - .5), foot + height, middle + offset, .5, detail)
}
// A phone or a tablet from its drawing. Small parts are placed on the six faces of the body, each with x to the right and
// y up as seen from outside. On the back x and y are counted from the left and from the top of the rear view.
function buildHandheld(p, k, {group, add}, {ink, trim, detail, body}) {
  const [w, h, d] = p.size, [a, b] = p.opening, y = h / 2
  const optics = {...detail, renderSlot: 7}, flash = {...body, renderSlot: 6}
  // Camera glass, the screen cutout and the border of the screen stay black whatever the frame color is.
  const black = {...detail, renderSlot: 10}
  const outline = inset => deviceOutline(w - 2 * inset, h - 2 * inset, Math.max(p.radius - inset, 1), {steps: 12})
  const screen = add(deviceScreen(a, b, d, p.screenRadius, k, true), ink, 0, y, .4825 * d)
  screen.scale.z = .035
  // The edge profiles are lists of [inset, distance from the face]. The front one ends at the glass.
  const glass = p.edge.at(-1)[0]
  const shell = add(deviceMesh().sweep([[
    ...p.rearEdge.map(([inset, z]) => [outline(inset), z - d / 2]).reverse(),
    ...p.edge.map(([inset, z]) => [outline(inset), d / 2 - z]),
  ]], {start: true}).build(k), trim, 0, y)
  shell.geometry.parameters = {width: w * k, height: h * k, depth: d * k}
  add(deviceMesh().sweep([[[outline(glass), d / 2 - .12], [outline(glass + .1), d / 2 - .03]]], {end: true}).build(k), black, 0, y)
  if (typeof stickerSheet === 'function' && canSticker({kind: p.id})) {
    stickerSheet(group, shell, p.radius * k, .22 * k)
    if (p.stickerTop) {
      // The sheet starts below a camera plateau that takes the whole width.
      const sheet = group.userData.sheet, mesh = group.children.at(-1), bottom = p.radius
      mesh.scale.y = (h - p.stickerTop - bottom) * k / sheet.h
      sheet.h *= mesh.scale.y
      sheet.y = mesh.position.y = (h - p.stickerTop + bottom) / 2 * k
    }
  }

  const faces = {
    front: [0, 0, 0, y, d / 2], rear: [0, Math.PI, 0, y, -d / 2], right: [0, Math.PI / 2, w / 2, y, 0],
    left: [0, -Math.PI / 2, -w / 2, y, 0], top: [-Math.PI / 2, 0, 0, h, 0], bottom: [Math.PI / 2, 0, 0, 0, 0],
  }
  const parts = new Map()
  const on = (face, mat) => {
    const key = face + (mat.renderSlot ?? mat.slot)
    if (!parts.has(key)) parts.set(key, [deviceMesh(), face, mat])
    return parts.get(key)[0]
  }
  const pill = (pw, ph, r = Math.min(pw, ph) / 2, steps = 6) => deviceOutline(pw, ph, r, {soft: false, steps})
  const flat = (face, mat, pw, ph, x, v, z, r, steps) => on(face, mat).sweep([[[pill(pw, ph, r, steps), z]]], {end: true, at: [x, v, 0]})
  const back = (x, v) => [x - w / 2, h / 2 - v]

  // A back panel of another tone: [x, y, width, height, corner radius].
  if (p.rearPanel) {
    const [x, v, pw, ph, r] = p.rearPanel
    on('rear', body).sweep([[[deviceOutline(pw, ph, r), .04]]], {end: true, at: [...back(x + pw / 2, v + ph / 2), 0]})
  }
  // Raised camera parts: [x, y, width, height, corner radius, slope as [outset, height] pairs, inset of a glass top].
  for (const [x, v, pw, ph, r, slope, cover] of p.cameraPlate) {
    const at = [...back(x, v), 0], z = slope.at(-1)[1]
    const steps = 12, top = outset => pill(pw + 2 * outset, ph + 2 * outset, Math.min(r + outset, (Math.min(pw, ph) + 2 * outset) / 2), steps)
    on('rear', trim).sweep([slope.map(([outset, height]) => [top(outset), height])], {end: true, at})
    if (cover) on('rear', black).sweep([[[top(-cover), z + .03]]], {end: true, at})
  }
  // Lenses: [x, y, radius, height above the back, radius of the glass, radius of the optics, base height].
  for (const [x, v, r, z, cover, eye, base = 0] of p.lenses) {
    const at = [...back(x, v), 0], circle = q => pill(2 * q, 2 * q, q, 10)
    if (r > cover) on('rear', trim).sweep([
      [[circle(r), base], [circle(r), z - .4], [circle(r - .12), z - .12], [circle(r - .4), z]],
      [[circle(r - .4), z], [circle(cover), z]], [[circle(cover), z], [circle(cover), z - .3]],
    ], {at})
    on('rear', black).sweep([[[circle(cover), z - (r > cover ? .25 : 0)]]], {end: true, at})
    if (!eye) continue
    const low = z - (r > cover ? .25 : 0)
    on('rear', optics).sweep([[[circle(eye), low + .03]]], {end: true, at})
    on('rear', black).sweep([[[circle(eye * .62), low + .06]]], {end: true, at})
    on('rear', optics).sweep([[[circle(eye * .26), low + .09]]], {end: true, at})
  }
  // Flat rear parts: [x, y, width, height, height above the back, kind].
  for (const [x, v, pw, ph, z, kind, r] of p.sensors || [])
    flat('rear', {flash, optics, dark: black, trim}[kind], pw, ph, ...back(x, v), z, r, 8)

  // Front camera: a capsule or a round hole [width, height, centre from the top, x], and its lens [radius, x].
  const [camW, camH, camTop, camX = 0] = p.frontCamera, [eye, eyeX] = p.frontLens
  flat('front', black, camW, camH, camX, y - camTop, .05, undefined, 10)
  flat('front', optics, 2 * eye, 2 * eye, camX + eyeX, y - camTop, .09, undefined, 6)
  flat('front', black, eye, eye, camX + eyeX, y - camTop, .12, undefined, 5)

  // Buttons: [face, position, length, width, height]. The position is counted from the top, on the top face from the middle.
  // A button without height is level with the case and shows as a fine line.
  for (const [face, at, length, width, out] of p.buttons) {
    const side = face === 'left' || face === 'right'
    const size = inset => side ? [width - 2 * inset, length - 2 * inset] : [length - 2 * inset, width - 2 * inset]
    const place = side ? [0, y - at] : [at, 0]
    flat(face, detail, ...size(-.18), ...place, .02)
    if (out) on(face, trim).sweep([[[pill(...size(0)), 0], [pill(...size(0)), out - .25], [pill(...size(.08)), out - .08], [pill(...size(.28)), out]]],
      {end: true, at: [...place, 0]})
    else flat(face, trim, ...size(0), ...place, .04)
  }
  // Openings: [face, x, width, height], and rows of round holes: [face, first x, last x, count, diameter].
  for (const [face, x, pw, ph] of p.ports) flat(face, detail, pw, ph, x, 0, .02, undefined, 5)
  for (const [face, from, to, count, size] of p.holes || []) for (let i = 0; i < count; i++)
    flat(face, detail, size, size, from + (to - from) * i / (count - 1), 0, .02, undefined, 3)

  for (const [part, face, mat] of parts.values()) {
    const [rx, ry, ...at] = faces[face]
    add(part.build(k), mat, ...at).rotation.set(rx, ry, 0)
  }
}
// Clothes. assets/garments.js keeps a light mesh of the worn garment with its cut-pattern coordinates, and small grids for
// ribs, seams, collars, hoods and cords. Here the mesh is smoothed once, lined inside and given its print area.
function garmentNumbers(text, Type) {
  const raw = atob(text), bytes = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i)
  return new Type(bytes.buffer)
}
function garmentNormals(points, tris) {
  const n = new Float32Array(points.length)
  for (let i = 0; i < tris.length; i += 3) {
    const [a, b, c] = [3 * tris[i], 3 * tris[i + 1], 3 * tris[i + 2]]
    const u = [0, 1, 2].map((j) => points[b + j] - points[a + j]), v = [0, 1, 2].map((j) => points[c + j] - points[a + j])
    for (let j = 0; j < 3; j++) {
      const area = u[(j + 1) % 3] * v[(j + 2) % 3] - u[(j + 2) % 3] * v[(j + 1) % 3]
      n[a + j] += area; n[b + j] += area; n[c + j] += area
    }
  }
  for (let i = 0; i < n.length; i += 3) {
    const l = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1
    n[i] /= l; n[i + 1] /= l; n[i + 2] /= l
  }
  return n
}
// One triangle becomes four. New points follow the curve set by the normals at both ends, so folds stay round.
function garmentRefine(points, draft, tris) {
  const normals = garmentNormals(points, tris), p = Array.from(points), d = Array.from(draft), middle = new Map(), out = []
  const between = (a, b) => {
    const key = a < b ? a * 65536 + b : b * 65536 + a
    if (!middle.has(key)) {
      const lean = (i) => [0, 1, 2].reduce((s, j) => s + (points[3 * b + j] - points[3 * a + j]) * normals[3 * i + j], 0)
      const s = lean(a), t = lean(b)
      middle.set(key, p.length / 3)
      for (let j = 0; j < 3; j++) p.push((points[3 * a + j] + points[3 * b + j]) / 2 - (s * normals[3 * a + j] - t * normals[3 * b + j]) / 8)
      for (let j = 0; j < 2; j++) d.push((draft[2 * a + j] + draft[2 * b + j]) / 2)
    }
    return middle.get(key)
  }
  for (let i = 0; i < tris.length; i += 3) {
    const [a, b, c] = tris.subarray(i, i + 3), x = between(a, b), y = between(b, c), z = between(c, a)
    out.push(a, x, z, x, b, y, z, y, c, x, y, z)
  }
  return { points: p, draft: d, tris: out, normals, middle }
}
function garmentMesh(points, normals, uvs, tris, cloth, k, y = 0) {
  const g = new T.CylinderGeometry(1, 1, 1, 3, 1, true), Attribute = g.attributes.position.constructor
  const place = Float32Array.from(points, (v, i) => (v - (i % 3 === 1 ? y : 0)) * k)
  for (const [name, values, n] of [['position', place, 3], ['normal', normals, 3], ['uv', uvs, 2]])
    g.setAttribute(name, new Attribute(Float32Array.from(values), n))
  g.setIndex(Array.from(tris))
  g.clearGroups()
  g.userData.clothMM = Float32Array.from(cloth)
  return g
}
// A grid of points with a smooth surface through it. ridges: knitted ribs across the closed direction, thick: cloth thickness.
function garmentGrid({ rows, cols, closed, ridges, thick, depth, points, fine = 1 }) {
  const { max, round, cos, PI, hypot, floor } = Math, line = closed ? cols : cols + 1
  const at = (r, c, j) => points[3 * (max(0, r > rows ? rows : r) * line + (closed ? (c + cols) % cols : c < 0 ? 0 : c > cols ? cols : c)) + j]
  const curve = (a, b, c, d, t) => b + .5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * b - a - 3 * c + d)))
  const sample = (u, v) => {
    const x = u * cols, y = v * rows, c = Math.min(floor(x), cols - 1), r = Math.min(floor(y), rows - 1)
    return [0, 1, 2].map((j) => curve(...[-1, 0, 1, 2].map((i) =>
      curve(at(r + i, c - 1, j), at(r + i, c, j), at(r + i, c + 1, j), at(r + i, c + 2, j), x - c)), y - r))
  }
  const w = max(cols * fine, ridges * 4), h = max(1, rows * fine)
  const out = [], uv = [], cloth = [], tris = []
  const sheet = []
  for (let r = 0; r <= h; r++) for (let c = 0; c <= w; c++) sheet.push(...sample(c / w, r / h))
  const grid = (width, height, flip) => {
    const list = []
    for (let r = 0; r < height; r++) for (let c = 0; c < width; c++) {
      const a = r * (width + 1) + c, b = a + 1, d = a + width + 1, e = d + 1
      list.push(...(flip ? [a, b, d, b, e, d] : [a, d, b, b, d, e]))
    }
    return list
  }
  const weld = (n, width, height) => {
    if (closed) for (let r = 0; r <= height; r++) {
      const a = 3 * r * (width + 1), b = a + 3 * width, s = [0, 1, 2].map((j) => n[a + j] + n[b + j]), l = hypot(...s) || 1
      for (let j = 0; j < 3; j++) n[a + j] = n[b + j] = s[j] / l
    }
    return n
  }
  const face = weld(garmentNormals(sheet, grid(w, h)), w, h)
  // Around the thickness: the outer rows, a rounded edge, the inner rows back, a rounded edge.
  const course = []
  for (let r = 0; r <= h; r++) course.push([r, 0, 0])
  if (thick) {
    course.push([h, .5, 1])
    for (let r = h; r >= 0; r--) course.push([r, 1, 0])
    course.push([0, .5, -1], [0, 0, 0])
  }
  course.forEach(([r, down, edge], n) => {
    for (let c = 0; c <= w; c++) {
      const i = 3 * (r * (w + 1) + c), next = 3 * ((edge < 0 ? 1 : r - 1) * (w + 1) + c)
      const rib = ridges && !edge ? (1 - 2 * down) * depth * cos(2 * PI * ridges * c / w) : 0
      const away = edge ? [0, 1, 2].map((j) => sheet[i + j] - sheet[next + j]) : [0, 0, 0], l = hypot(...away) || 1
      for (let j = 0; j < 3; j++) out.push(sheet[i + j] + face[i + j] * (rib - down * thick) + away[j] / l * thick * .4)
      uv.push(c / w, n / (course.length - 1))
      const dist = (o) => hypot(...[0, 1, 2].map((j) => out[out.length - 3 + j] - out[o + j]))
      const here = out.length / 3 - 1
      cloth.push(c ? cloth[2 * (here - 1)] + dist(3 * (here - 1)) : 0, n ? cloth[2 * (here - w - 1) + 1] - dist(3 * (here - w - 1)) : 0)
    }
  })
  tris.push(...grid(w, course.length - 1))
  if (thick && !closed) for (const c of [0, w]) for (let r = 0; r < h; r++) {
    const [a, b] = [r, r + 1].map((n) => n * (w + 1) + c), [d, e] = [r, r + 1].map((n) => (2 * h + 2 - n) * (w + 1) + c)
    tris.push(...(c ? [a, b, d, b, e, d] : [a, d, b, b, d, e]))
  }
  const normals = weld(garmentNormals(out, tris), w, course.length - 1)
  if (thick) for (let c = 0; c <= w; c++) {
    const a = 3 * c, b = 3 * ((course.length - 1) * (w + 1) + c), s = [0, 1, 2].map((j) => normals[a + j] + normals[b + j]), l = hypot(...s) || 1
    for (let j = 0; j < 3; j++) normals[a + j] = normals[b + j] = s[j] / l
  }
  return { points: out, normals, uv, tris, cloth }
}
function garment(p, k, add, slots) {
  const data = garmentMeshes[p.id], unit = 1 / 32
  const read = (text) => Float32Array.from(garmentNumbers(text, Int16Array), (v) => v * unit)
  const points = read(data.points), draft = read(data.draft), tris = garmentNumbers(data.tris, Uint16Array)
  const [width, height] = p.opening, [left, bottom] = data.field, centre = p.printY
  const fine = garmentRefine(points, draft, tris), normals = garmentNormals(fine.points, fine.tris)
  const map = (d) => [(d[0] - left) / width, (d[1] - bottom) / height]
  // Only the vertices used by one material.
  const part = (list, slot) => {
    const index = new Map(), xyz = [], n = [], uv = [], cloth = []
    const out = list.map((i) => {
      if (!index.has(i)) {
        index.set(i, index.size)
        const d = [fine.draft[2 * i], fine.draft[2 * i + 1]]
        xyz.push(...fine.points.slice(3 * i, 3 * i + 3)); n.push(...normals.subarray(3 * i, 3 * i + 3))
        cloth.push(...d); uv.push(...map(d))
      }
      return index.get(i)
    })
    const g = garmentMesh(xyz, n, uv, out, cloth, k, centre)
    g.parameters = { width: width * k, height: height * k, depth: p.size[2] * k }
    add(g, slot, 0, centre)
    return g
  }
  const printed = data.print * 3
  const face = part(fine.tris.slice(0, printed * 4), slots.ink)
  part(fine.tris.slice(printed * 4), slots.body)
  // Where a point of the artwork lies on the chest.
  face.userData.surface = (u, v) => {
    const x = left + u * width, y = bottom + v * height
    let best = -Infinity, found
    for (let i = 0; i < printed * 4; i += 3) {
      const t = fine.tris.slice(i, i + 3), [a, b, c] = t.map((n) => [fine.draft[2 * n] - x, fine.draft[2 * n + 1] - y])
      const s = [b[0] * c[1] - b[1] * c[0], c[0] * a[1] - c[1] * a[0], a[0] * b[1] - a[1] * b[0]], total = s[0] + s[1] + s[2]
      const low = Math.min(...s) / total
      if (low > best) { best = low; found = [t, s.map((n) => n / total)] }
      if (low >= 0) break
    }
    const [t, s] = found
    return new T.Vector3(...[0, 1, 2].map((j) => k * t.reduce((sum, n, i) => sum + s[i] * fine.points[3 * n + j], 0)))
  }
  // The inside and the cut edges.
  const thick = 2.4, flat = fine.normals, count = points.length / 3
  const xyz = Array.from(points, (v, i) => v - flat[i] * thick), n = Array.from(flat, (v) => -v), cloth = Array.from(draft), inside = []
  for (let i = 0; i < tris.length; i += 3) inside.push(tris[i], tris[i + 2], tris[i + 1])
  const edges = new Set()
  for (let i = 0; i < tris.length; i += 3) for (let j = 0; j < 3; j++) edges.add(tris[i + j] * 65536 + tris[i + (j + 1) % 3])
  for (const key of edges) {
    const a = Math.floor(key / 65536), b = key % 65536
    if (edges.has(b * 65536 + a)) continue
    const m = fine.middle.get(Math.min(a, b) * 65536 + Math.max(a, b)), first = xyz.length / 3
    const u = [0, 1, 2].map((j) => points[3 * b + j] - points[3 * a + j]), f = [0, 1, 2].map((j) => flat[3 * a + j])
    const out = [0, 1, 2].map((j) => u[(j + 1) % 3] * f[(j + 2) % 3] - u[(j + 2) % 3] * f[(j + 1) % 3]), l = Math.hypot(...out) || 1
    for (const [list, i] of [[fine.points, a], [fine.points, m], [fine.points, b], [xyz, a], [xyz, b]]) {
      xyz.push(list[3 * i], list[3 * i + 1], list[3 * i + 2])
      n.push(...out.map((v) => v / l))
      cloth.push(fine.draft[2 * i], fine.draft[2 * i + 1])
    }
    inside.push(first, first + 3, first + 1, first + 3, first + 4, first + 1, first + 1, first + 4, first + 2)
  }
  add(garmentMesh(xyz, n, new Float32Array(xyz.length / 3 * 2), inside, cloth, k), slots.body)
  for (const spec of data.grids) {
    const g = garmentGrid({ ...spec, points: read(spec.points) })
    add(garmentMesh(g.points, g.normals, g.uv, g.tris, g.cloth, k), [slots.ink, slots.trim, slots.detail, slots.body][spec.slot])
  }
}
// An indexed mesh from flat lists in millimetres, for shapes the stock primitives cannot give.
function meshOf(k, points, normals, coords, index) {
  const g = new T.CylinderGeometry(1, 1, 1, 3, 1, true), Attribute = g.attributes.position.constructor
  g.clearGroups()
  g.setAttribute('position', new Attribute(new Float32Array(points.map((v) => v * k)), 3))
  g.setAttribute('normal', new Attribute(new Float32Array(normals), 3))
  g.setAttribute('uv', new Attribute(new Float32Array(coords), 2))
  g.setIndex(index)
  return g
}
// A grid over u and v in 0..1; the front looks along dU × dV. Closed directions share their normals at the join.
function gridMesh(k, cols, rows, point, closedU = false, closedV = false) {
  const points = [], coords = [], index = [], c = cols + 1
  for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) {
    points.push(...point(i / cols, j / rows, i, j))
    coords.push(i / cols, j / rows)
    if (i < cols && j < rows) { const a = j * c + i; index.push(a, a + 1, a + c + 1, a, a + c + 1, a + c) }
  }
  const g = meshOf(k, points, points, coords, index)
  g.computeVertexNormals()
  const n = g.attributes.normal
  const join = (a, b) => {
    const v = [n.getX(a) + n.getX(b), n.getY(a) + n.getY(b), n.getZ(a) + n.getZ(b)], l = Math.hypot(...v) || 1
    for (const i of [a, b]) n.setXYZ(i, v[0] / l, v[1] / l, v[2] / l)
  }
  if (closedU) for (let j = 0; j <= rows; j++) join(j * c, j * c + cols)
  if (closedV) for (let i = 0; i <= cols; i++) join(i, rows * c + i)
  return g
}
// The printed wall with long rounded panels pressed into it. Edges of the mesh follow the panel outline,
// so a light mesh keeps the outline round. Coordinates of the print stay those of the plain wall.
function pressedWall(q, {count, from, to, width, depth, edge}, k) {
  const {PI, cos, sin, hypot, min, max, round} = Math, tau = 2 * PI
  const H = q.at(-1)[1], low = q[0][1], R = radiusAt(q, (from + to) / 2), r = width / 2, half = PI * R / count
  const bottom = from + r, top = to - r, steps = 12
  const press = (a, y) => {
    const sector = tau / count, s = R * (a - round(a / sector) * sector)
    const d = hypot(s, y - max(bottom, min(top, y))) - r
    return d <= -edge / 2 ? 1 : d >= edge / 2 ? 0 : .5 - .5 * sin(PI * d / edge)
  }
  const at = (a, y) => { const n = radiusAt(q, y) - depth * press(a, y); return [n * sin(a), y, n * cos(a)] }
  const points = [], normals = [], coords = [], index = []
  const push = (a, y) => {
    const e = 1e-4, h = .002, A = at(a - e, y), B = at(a + e, y), C = at(a, max(low, y - h)), D = at(a, min(H, y + h))
    const u = B.map((v, i) => v - A[i]), v = D.map((w, i) => w - C[i])
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = hypot(...n)
    points.push(...at(a, y))
    normals.push(...n.map((w) => w / l))
    coords.push(a / tau, (y - low) / (H - low))
    return points.length / 3 - 1
  }
  const face = (...t) => {
    const [a, b, c] = t.map((i) => points.slice(3 * i, 3 * i + 3))
    const u = b.map((v, i) => v - a[i]), v = c.map((w, i) => w - a[i])
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
    if (hypot(...n) < 1e-7) return
    const m = normals.slice(3 * t[0], 3 * t[0] + 3)
    index.push(...(n[0] * m[0] + n[1] * m[1] + n[2] * m[2] < 0 ? [t[0], t[2], t[1]] : t))
  }
  const weave = (rows) => {
    for (let j = 1; j < rows.length; j++) for (let i = 1; i < rows[j].length; i++) {
      const [a, b, c, d] = [rows[j - 1][i - 1], rows[j - 1][i], rows[j][i], rows[j][i - 1]]
      face(a, b, c)
      face(a, c, d)
    }
  }
  // Plain wall below and above, on the same columns as the panel sectors.
  const columns = [0]
  for (let j = 0; j < count; j++) {
    const c = tau * j / count, s = Array.from({length: steps / 2}, (_, i) => half / R * Math.tan(PI / 4 * (i + 1) / (steps / 2)))
    columns.push(...s.map((v) => c + v), ...s.slice(0, -1).reverse().map((v) => c + tau / count - v), c + tau / count)
  }
  const plain = (ys) => weave(ys.map((y) => columns.map((a) => push(a, y))))
  plain([...q.map((v) => v[1]).filter((y) => y < bottom - half - .01), bottom - half])
  plain([top + half, ...q.map((v) => v[1]).filter((y) => y > top + half + .01)])
  const inner = r - edge / 2, levels = [0, inner / 2, ...[0, .2, .4, .6, .8, 1].map((v) => inner + edge * v)]
  for (let j = 0; j < count; j++) for (const side of [1, -1]) {
    const centre = tau * (side < 0 && !j ? 1 : j / count), rays = []
    for (const [y, start] of [[top, 0], [bottom, steps]]) for (let i = 0; i <= steps; i++) {
      const t = PI / 2 * (1 - (start + i) / steps), x = i + start === 0 || i + start === 2 * steps ? 0 : cos(t)
      rays.push([y, x, sin(t)])
    }
    weave([...levels, -1, -2].map((g) => rays.map(([y, x, z]) => {
      const box = half / max(x, Math.abs(z)), n = g === -1 ? (box + levels.at(-1)) / 2 : g === -2 ? box : g
      return push(centre + side * n * x / R, y + n * z)
    })))
  }
  return meshOf(k, points, normals, coords, index)
}
// A vertical capsule raised from the front of the bottle: each step of the section is [growth of the outline, z].
function pad(k, width, height, y, section) {
  const r = width / 2, half = height / 2 - r
  return gridMesh(k, 48, section.length - 1, (u, v, i, j) => {
    const a = 2 * Math.PI * i / 48, [grow, z] = section[j], n = Math.max(0, r + grow)
    const s = Math.sin(a), up = Math.abs(s) < 1e-9 ? 0 : Math.sign(s)
    return [n * Math.cos(a), y + n * s + up * half, z]
  }, true)
}
// A closed tube with rows of real slots, for loose tea and fruit.
function strainer(k, {radius, wall, from, to, slots: [count, rows, open, share]}) {
  const {PI, sin, cos} = Math, points = [], normals = [], index = [], cols = count * 4, inner = radius - wall, floor = from + 3
  const angle = (i) => 2 * PI * (Math.floor(i / 4) + [0, .5 - open / 2, .5, .5 + open / 2][i % 4]) / count
  const quad = (list, n) => {
    const first = points.length / 3
    for (const [i, v] of list.entries()) { points.push(...v); normals.push(...(typeof n === 'function' ? n(v, i) : n)) }
    index.push(first, first + 1, first + 2, first, first + 2, first + 3)
  }
  const at = (a, r, y) => [r * sin(a), y, r * cos(a)]
  const pitch = (to - floor) / rows, gap = pitch * (1 - share) / 2, ys = [floor]
  for (let j = 0; j < rows; j++) ys.push(floor + pitch * j + gap, floor + pitch * (j + 1) - gap)
  ys.push(to)
  for (let j = 1; j < ys.length; j++) for (let i = 0; i < cols; i++) {
    const a = angle(i), b = angle(i + 1), low = ys[j - 1], high = ys[j], cut = j % 2 === 0 && (i % 4 === 1 || i % 4 === 2)
    if (!cut) {
      quad([at(a, radius, low), at(b, radius, low), at(b, radius, high), at(a, radius, high)], ([x, , z]) => [x / radius, 0, z / radius])
      quad([at(b, inner, low), at(a, inner, low), at(a, inner, high), at(b, inner, high)], ([x, , z]) => [-x / inner, 0, -z / inner])
      continue
    }
    if (i % 4 === 1) quad([at(a, radius, low), at(a, inner, low), at(a, inner, high), at(a, radius, high)], [cos(a), 0, -sin(a)])
    else quad([at(b, inner, low), at(b, radius, low), at(b, radius, high), at(b, inner, high)], [-cos(b), 0, sin(b)])
    quad([at(a, radius, low), at(b, radius, low), at(b, inner, low), at(a, inner, low)], [0, 1, 0])
    quad([at(a, inner, high), at(b, inner, high), at(b, radius, high), at(a, radius, high)], [0, -1, 0])
  }
  return meshOf(k, points, normals, points.slice(0, points.length / 3 * 2).map(() => 0), index)
}
// A rod, cord, loop or lug swept along a smooth path through the given points [x,y,z]. section holds the half widths:
// across the path in the side view, then along z. square rounds a box instead of an ellipse. Open ends are rounded off.
function sweep(k, {path, section: [wide, deep = wide], closed = false, square = 2, sides = 12, steps = 5}) {
  const {cos, sin, abs, sign, hypot, PI} = Math, count = path.length, spans = closed ? count : count - 1
  const mix = (a, b, f) => a.map((v, i) => v + (b[i] - v) * f), sub = (a, b) => a.map((v, i) => v - b[i])
  const dot = (a, b) => a.reduce((n, v, i) => n + v * b[i], 0), unit = (a) => { const l = hypot(...a) || 1; return a.map((v) => v / l) }
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
  const at = (i) => closed ? path[(i + count) % count] : i < 0 ? sub(path[0].map((v) => 2 * v), path[1]) :
    i >= count ? sub(path[count - 1].map((v) => 2 * v), path[count - 2]) : path[i]
  // Centripetal spacing keeps uneven points free of loops and overshoot.
  const sample = (t) => {
    const j = Math.min(spans - 1, Math.floor(t)), p = [-1, 0, 1, 2].map((d) => at(j + d)), n = [0]
    for (let i = 1; i < 4; i++) n.push(n[i - 1] + Math.sqrt(hypot(...sub(p[i], p[i - 1]))))
    const u = n[1] + (t - j) * (n[2] - n[1]), between = (a, b, i, l) => mix(a, b, (u - n[i]) / (n[l] - n[i]))
    const [a, b, c] = [0, 1, 2].map((i) => between(p[i], p[i + 1], i, i + 1))
    return between(between(a, b, 0, 2), between(b, c, 1, 3), 1, 2)
  }
  const total = spans * steps, centre = Array.from({length: total + 1}, (_, i) => sample(i / steps))
  const along = centre.map((_, i) => unit(sub(centre[closed && i === total ? 1 : Math.min(total, i + 1)],
    centre[closed && !i ? total - 1 : Math.max(0, i - 1)])))
  // Carry the frame along the path without twist; a closed path spreads the rest over its length.
  const side = abs(along[0][2]) < .9 ? [0, 0, 1] : [0, 1, 0]
  const across = [unit(sub(side, along[0].map((v) => v * dot(side, along[0]))))]
  for (let i = 1; i <= total; i++) across.push(unit(sub(across[i - 1], along[i].map((v) => v * dot(across[i - 1], along[i])))))
  const out = closed ? Math.atan2(dot(cross(across[total], across[0]), along[0]), dot(across[total], across[0])) : 0
  const rows = centre.map((_, i) => [i, 1, 0]), round = [15, 35, 60, 90].map((a) => a * PI / 180)
  if (!closed) {
    rows.unshift(...round.map((a) => [0, cos(a), -sin(a)]).reverse())
    rows.push(...round.map((a) => [total, cos(a), sin(a)]))
  }
  const power = (v) => abs(v) < 1e-9 ? 0 : sign(v) * abs(v) ** (2 / square), end = Math.min(wide, deep) * .6
  return gridMesh(k, sides, rows.length - 1, (u, v, i, j) => {
    const [row, size, push] = rows[j], a = 2 * PI * (i % sides) / sides, twist = out * row / total, t = along[row]
    const b = across[row].map((w, m) => w * cos(twist) + cross(t, across[row])[m] * sin(twist)), n = cross(b, t)
    return centre[row].map((w, m) => w + push * end * t[m] + size * (n[m] * wide * power(cos(a)) + b[m] * deep * power(sin(a))))
  }, true, closed)
}
// A drinking lid: a turned base, an optional clear dome over a spout, and a push button in its own recess.
function flaskLid({add, turn}, {cap, dome, button}, H, k, {trim, detail, body}) {
  const {PI, sin, cos} = Math
  const arc = (r, y, n, from, to, steps) => Array.from({length: steps + 1}, (_, i) => {
    const a = PI / 180 * (from + (to - from) * i / steps)
    return [r + n * cos(a), y + n * sin(a)]
  })
  turn(cap.profile.map(([r, y]) => [r, H + y]), cap.slot === 'body' ? body : trim)
  if (dome) {
    const {radius: r, from, to, wall: t, round, spout: [sr, sh]} = dome, low = H + from, high = H + to
    turn([[r - t, low], [r - .3, low], [r, low + .3], ...arc(r - round, high - round, round, 0, 90, 14), [0, high],
    ], body)
    turn([[0, high - t], ...arc(r - round, high - round, round - t, 90, 0, 14), [r - t, low]], body)
    turn([[sr, low - 1], ...arc(sr - 2, low + sh - 2, 2, 0, 90, 5), [0, low + sh]], trim)
  }
  if (button) {
    const {y, width, height, z} = button
    add(pad(k, width + 5, height + 5, H + y, [[0, z - 5], [0, z - .5], [-.15, z - .15], [-.5, z], [-1.3, z], [-1.6, z - .1],
      [-1.75, z - .4], [-1.75, z - 5]]), trim)
    add(pad(k, width, height, H + y, [[0, z - 5], [0, z - .2], [-.25, z + .35], [-.7, z + .7], [-1.3, z + .8], [-width / 2, z + .8]]), detail)
  }
}
// A screw closure with a rubber bulb. The cap height is measured from the bottle rim to the top of the bulb;
// the skirt hides the neck and the glass tube hangs from it into the bottle.
function dropper(turn, {skirt, bulb, tube, collar, ribs}, {radius, height}, rim, rubber, glass) {
  const [low, high] = skirt, bevel = .6, top = rim + height
  const arc = (r, y, size, from, to, n) => Array.from({length: n + 1}, (_, i) => {
    const a = Math.PI / 180 * (from + (to - from) * i / n)
    return [r + size * Math.cos(a), y + size * Math.sin(a)]
  })
  const inner = tube[0] + .4, foot = collar ? low + collar[1] : low
  if (collar) turn([[inner, low], ...arc(collar[0] - .4, low + .4, .4, -90, 0, 3), ...arc(collar[0] - .4, foot - .4, .4, 0, 90, 3), [radius - .3, foot]], rubber)
  const side = turn([[inner, foot], ...arc(radius - .4, foot + .4, .4, -90, 0, 2), [radius, high - bevel]], rubber, ribs ? ribs * 4 : 96)
  if (ribs) {
    const g = side.geometry, {position, uv} = g.attributes
    for (let i = 0; i < position.count; i++) {
      const m = 1 - .012 * (1 + Math.cos(uv.getX(i) * Math.PI * 2 * ribs))
      position.setX(i, m * position.getX(i))
      position.setZ(i, m * position.getZ(i))
    }
    g.computeVertexNormals()
  }
  // The bulb grows out of the closure through a small fillet and ends in a hemisphere.
  const [wide, narrow] = bulb
  turn([...arc(radius - bevel, high - bevel, bevel, 0, 90, 4), ...arc(wide + .8, high + .8, .8, 270, 180, 4),
    ...arc(0, top - narrow, narrow, 0, 90, 14).map(([r, y]) => [Math.max(0, r), y])], rubber)
  const [r, tip, taper] = tube, nose = r * .42
  turn([[0, tip], [nose - .3, tip], [nose, tip + .3], [nose, tip + taper * .3], [nose + (r - nose) * .25, tip + taper * .5],
    [nose + (r - nose) * .8, tip + taper * .85], [r, tip + taper], [r, low + 1]], glass, 48)
}
// Ear clipping of a small outline traced counter-clockwise. A hole traced clockwise is joined at its nearest corner.
function triangulate(outline, hole = []) {
  let points = [...outline]
  if (hole.length) {
    let best = Infinity, from, to
    for (let i = 0; i < outline.length; i++) for (let j = 0; j < hole.length; j++) {
      const gap = Math.hypot(outline[i][0] - hole[j][0], outline[i][1] - hole[j][1])
      if (gap < best) [best, from, to] = [gap, i, j]
    }
    const loop = [...hole.slice(to), ...hole.slice(0, to + 1)]
    points = [...outline.slice(0, from + 1), ...loop, ...outline.slice(from)]
  }
  const area = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
  const left = points.map((_, i) => i), index = []
  while (left.length > 2) {
    const n = left.length
    const ear = left.findIndex((b, i) => {
      const [A, B, C] = [left.at(i - 1), b, left[(i + 1) % n]].map(j => points[j])
      return area(A, B, C) > 1e-7 && left.every(j => {
        const q = points[j]
        return [A, B, C].some(o => o[0] === q[0] && o[1] === q[1]) ||
          area(A, B, q) < 0 || area(B, C, q) < 0 || area(C, A, q) < 0
      })
    })
    const i = Math.max(0, ear)
    if (ear >= 0) index.push(left.at(i - 1), left[i], left[(i + 1) % n])
    left.splice(i, 1)
  }
  return { points, index }
}
// Folded board and film in millimetres. A panel is a sheet of the board thickness with a round edge, placed by its
// middle plane. Two panels that share a crease line meet in one soft fold at any angle.
function foldedPack(p, k, group, [ink, , , body]) {
  const { sin, cos, tan, PI, hypot, sqrt, abs, min, max, atan2, floor } = Math
  const [W, H, D] = p.size, [a, b] = p.opening, r = p.board / 2, back = { slot: 4, side: 0 }
  const centre = p.printY ?? b / 2, X = [1, 0, 0], Y = [0, 1, 0], Z = [0, 0, 1]
  const bins = new Map([ink, back, body].map(mat => [mat, { position: [], normal: [], uv: [], index: [] }]))
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
  const sub = (a, b) => a.map((q, i) => q - b[i]), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
  const unit = a => { const n = hypot(...a) || 1; return a.map(q => q / n) }
  const move = (o, ...steps) => steps.reduce((q, [axis, s]) => q.map((c, i) => c + axis[i] * s), o)
  const mix = (a, b, t) => a.map((q, i) => q + (b[i] - q) * t)
  const smooth = t => { t = max(0, min(1, t)); return t * t * (3 - 2 * t) }
  function push(bin, point, normal, uv) {
    bin.position.push(point[0] * k, (point[1] - centre) * k, point[2] * k)
    bin.normal.push(...normal)
    bin.uv.push(...uv)
  }
  // The outward side of a bent sheet has u to the right and v up.
  function normalAt(point, u, v) {
    for (const inset of [0, .02, .1]) {
      const U = max(inset, min(1 - inset, u)), V = max(inset, min(1 - inset, v)), e = 1e-3
      const n = cross(sub(point(min(1, U + e), V), point(max(0, U - e), V)), sub(point(U, min(1, V + e)), point(U, max(0, V - e))))
      if (hypot(...n) > 1e-7) return unit(n)
    }
    return Y
  }
  function grid(mat, cols, rows, point, map = (u, v) => [u, v]) {
    const bin = bins.get(mat), first = bin.position.length / 3
    for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) {
      const u = i / cols, v = j / rows, n = first + j * (cols + 1) + i
      push(bin, point(u, v), normalAt(point, u, v), map(u, v))
      if (i && j) bin.index.push(n - cols - 2, n - cols - 1, n, n - cols - 2, n, n - 1)
    }
  }
  // A bent sheet with its thickness. Free edges are listed as b, r, t and l.
  function shell(mat, cols, rows, point, free = 'brtl') {
    const at = (u, v, s) => move(point(u, v), [normalAt(point, u, v), s])
    grid(mat, cols, rows, (u, v) => at(u, v, r))
    grid(mat, cols, rows, (u, v) => at(1 - u, v, -r))
    const paths = { b: t => [t, 0], r: t => [1, t], t: t => [1 - t, 1], l: t => [0, 1 - t] }
    const outward = (path, t) =>
      unit(cross(sub(point(...path(min(1, t + 1e-3))), point(...path(max(0, t - 1e-3)))), normalAt(point, ...path(t))))
    for (const side of free) {
      const path = paths[side], next = 'brtl'['brtl'.indexOf(side) + 1 & 3]
      grid(mat, side === 'b' || side === 't' ? cols : rows, 4, (t, w) => {
        const n = normalAt(point, ...path(t)), s = PI * (w - .5)
        return move(point(...path(t)), [outward(path, t), r * cos(s)], [n, r * sin(s)])
      })
      // Two free edges meet in a rounded corner.
      if (free.includes(next)) {
        const q = point(...path(1)), n = normalAt(point, ...path(1)), [A, B] = [outward(path, 1), outward(paths[next], 0)]
        grid(mat, 3, 4, (t, w) => {
          const s = PI * (w - .5)
          return move(q, [unit(move([0, 0, 0], [A, 1 - t], [B, t])), r * cos(s)], [n, r * sin(s)])
        })
      }
    }
  }
  // A flat panel. frame = [origin, right, up] of its middle plane; the outer face looks along right × up.
  function board(outline, [origin, right, up], { mat = body, map = (x, y) => [x / W + .5, y / H], hole, plain } = {}) {
    const n = cross(right, up), place = ([x, y], s) => move(origin, [right, x], [up, y], [n, s])
    for (const [side, bin, part] of [[1, bins.get(mat), outline], [1, bins.get(body), plain], [-1, bins.get(body), plain ? [...outline.slice(0, 2), ...plain.slice(2)] : outline]]) {
      if (!part) continue
      const { points, index } = triangulate(part, hole), first = bin.position.length / 3
      for (const q of points) push(bin, place(q, side * r), n.map(c => c * side), map(...q))
      for (let i = 0; i < index.length; i += 3)
        bin.index.push(first + index[i], first + index[i + (side > 0 ? 1 : 2)], first + index[i + (side > 0 ? 2 : 1)])
    }
    const bin = bins.get(body)
    const border = plain ? [...outline.slice(0, 2), ...plain.slice(2)] : outline
    for (const loop of hole ? [border, hole] : [border]) {
      const size = loop.length, heading = i => atan2(loop[(i + 1) % size][1] - loop[i][1], loop[(i + 1) % size][0] - loop[i][0]) - PI / 2
      const path = loop.flatMap((q, i) => {
        const from = heading((i + size - 1) % size), turn = atan2(sin(heading(i) - from), cos(heading(i) - from))
        if (abs(turn) < .61) return [[q, from + turn / 2]]
        return turn < 0 ? [[q, from], [q, from + turn, true]] : [0, 1, 2, 3].map(j => [q, from + turn * j / 3])
      })
      path.push([...path[0].slice(0, 2)])
      path.forEach(([q, angle, cut], i) => {
        const edge = [0, 1, 2].map(j => right[j] * cos(angle) + up[j] * sin(angle)), c = place(q, 0)
        for (let j = 0; j < 5; j++) {
          const s = PI * (j / 4 - .5), normal = [0, 1, 2].map(m => edge[m] * cos(s) + n[m] * sin(s)), m = bin.position.length / 3
          push(bin, move(c, [normal, r]), normal, map(...q))
          if (i && j && !cut) bin.index.push(m - 6, m - 1, m, m - 6, m, m - 5)
        }
      })
    }
  }
  const rect = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]]
  // Upright panels around a plan that starts at the front left corner and goes to the right. The last one ends 0.8 mm
  // short of the corner, so the glue flap shows there as on a real carton.
  function walls(plan, heights, face = () => ({}), seam = plan.length - 1) {
    const high = i => heights?.[i % plan.length] ?? p.body ?? H
    const frames = plan.map(([x, z], i) => {
      const [x1, z1] = plan[(i + 1) % plan.length], wide = hypot(x1 - x, z1 - z), last = i === seam
      const frame = [[x, 0, z], [(x1 - x) / wide, 0, (z1 - z) / wide], Y], end = wide - (last ? .8 + r : 0)
      // Side walls end under the slanted lid, so the edge of the lid stays visible.
      const top = high(i) - (p.style === 'slope' && i % 2 ? 3.4 * r : r), slope = (high(i + 1) - high(i)) / wide
      const tall = p.style === 'slope' && i === 2, roof = [[end, top + slope * end], [0, top]]
      // The print of a high back wall is as tall as the front one. The rest of the wall stays plain.
      board([[0, r], [end, r], ...tall ? [[end, b], [0, b]] : roof], frame, { ...face(i, wide), plain: tall && [[0, b], [end, b], ...roof] })
      if (last) {
        const inner = move(frame[0], [cross(frame[1], Y), -2 * r])
        board([[wide - 12, r], [wide - r, r], [wide - r, top + slope * wide - r], [wide - 12, top + slope * (wide - 12) - r]], [inner, frame[1], Y])
      }
      return frame
    })
    board(plan.map(([x, z]) => [x, z]).reverse(), [[0, r, 0], X, Z])
    return frames
  }
  const w = W / 2 - r, d = D / 2 - r, corners = [[-w, d], [w, d], [w, -d], [-w, -d]]
  // Print covers the whole outer face up to the folds. It reads left to right on the back too.
  const faces = (i, wide) => i % 2 ? {} : { mat: i ? back : ink, map: (x, y) => [(x - wide / 2) / a + .5, y / b] }
  let surface = (u, v) => [a * (u - .5), b * v, D / 2]
  const mirrored = half => [...half, ...half.toReversed().map(([x, y]) => [-x, y])]

  // A dieline curve is stored as a few points. Fill it in smoothly and keep the corners sharp.
  const curved = loop => {
    const at = i => loop[(i + loop.length) % loop.length], step = i => sub([...at(i + 1), 0], [...at(i), 0])
    const slope = i => {
      const [A, B] = [step(i - 1), step(i)].map(q => [q, hypot(...q)])
      if (abs(atan2(A[0][0] * B[0][1] - A[0][1] * B[0][0], A[0][0] * B[0][0] + A[0][1] * B[0][1])) > .61) return null
      return unit(A[0].map((c, j) => c / A[1] * B[1] + B[0][j] / B[1] * A[1]))
    }
    return loop.flatMap((q, i) => {
      const from = slope(i), to = slope((i + 1) % loop.length), chord = step(i), long = hypot(...chord)
      if (!from && !to) return [q]
      const [a, b] = [from || unit(chord), to || unit(chord)]
      return [0, .25, .5, .75].map(t => [0, 1].map(j => q[j] + chord[j] * t * t * (3 - 2 * t) +
        long * (a[j] * t * (1 - t) ** 2 - b[j] * t * t * (1 - t))))
    })
  }

  if (p.style === 'pillow') {
    // Both panels bend into an arc of their own length. The end flaps follow the curved creases and close the ends.
    let half = 1
    for (let i = 0; i < 30; i++) half *= D / 2 / a * 2 * half / (1 - cos(half))
    const R = a / 2 / half, wide = R * sin(half), flat = a * a / 8 / p.sag + p.sag / 2, end = half - 1.2 / R
    const nose = [[R * sin(end), R * (cos(end) - cos(half))], [wide, 0]]
    // Half of the lens section: the arc and, from |s| = 1 to 2, half of the soft side fold.
    const section = s => {
      const t = abs(s), q = max(0, t - 1) / 2
      const at = t <= 1 ? [R * sin(end * t), R * (cos(end * t) - cos(half))] :
        [(1 - q) ** 2 * nose[0][0] + 2 * q * (1 - q) * wide + q * q * nose[0][0], ((1 - q) ** 2 - q * q) * nose[0][1]]
      return [Math.sign(s) * at[0], at[1]]
    }
    const crease = x => { const f = x / wide * a / 2; return sqrt(flat * flat - f * f) - (flat - p.sag) - .42 }
    const fold = z => min(r, z * .8)
    const wall = (s, v, side) => {
      const [x, z] = section(s), y = crease(x) + fold(z)
      return [side * x, y + v * (H - 2 * y), side * z]
    }
    surface = (u, v) => {
      const t = (2 * u - 1) * half, x = R * sin(t)
      return [x, v * H, R * (cos(t) - cos(half))]
    }
    for (const side of [1, -1]) {
      const mat = side > 0 ? ink : back
      grid(mat, 48, 1, (u, v) => wall(2 * u - 1, v, side),
        (u, v) => [(2 * u - 1) * end / half / 2 + .5, wall(2 * u - 1, v, side)[1] / H])
      for (const s of [-1, 1]) {
        const lap = side < 0 && s > 0
        // The front panel ends at one side fold. Its cut edge stands on the glued flap.
        grid(body, 4, 1, (u, v) => {
          const q = wall(s < 0 ? u - 2 : 1 + u, v, side)
          return lap ? move(q, [[-1, 0, 0], .3 * sin(PI * u)]) : q
        })
      }
      for (const top of [true, false]) {
        const flip = (x, y, z) => [x, top ? H - y : y, z]
        const s = u => (top ? 1 : -1) * (4 * u - 2)
        grid(body, 64, 4, (u, v) => {
          const [x, z] = section(s(u)), y = crease(x), f = fold(z), q = top ? v : 1 - v
          return flip(side * x, y + f * (1 - q) ** 2, side * (z - f * q * q))
        })
      }
    }
    for (const top of [true, false]) {
      const flip = (x, y, z) => [x, top ? H - y : y, z]
      grid(body, 64, 2, (u, v) => {
        const [x, z] = section(4 * u - 2), q = (z - fold(z)) * (1 - 2 * v)
        return flip(x, crease(x), top ? q : -q)
      })
    }
    // The outer flap lies on the inner one, with a thumb notch at its free edge.
    const flap = 1.86, cut = u => .03 + .77 * smooth(min(u, 1 - u) * 14)
    const rim = u => {
      const [x, z] = section((2 * u - 1) * flap / 2 * 1.02), notch = p.notch
      return [x, z, max(0, z - 1.6 - max(0, min(1, (notch[0] / 2 - abs(x)) / .6)) * (notch[1] + (notch[2] - notch[1]) * max(0, 1 - abs(x) * 2 / notch[0])))]
    }
    const over = (u, v) => { const [x, z, e] = rim(u), f = z - fold(z); return [x, H - crease(x) + cut(u) * smooth(v * 5), f - v * (f + e)] }
    grid(body, 96, 10, over)
    grid(body, 96, 1, (u, v) => { const q = over(1 - u, 1); return [q[0], q[1] - cut(1 - u) * (1 - v), q[2]] })
  } else if (p.style === 'hex') {
    const deep = D / 2 - r, s = 2 * deep * tan(PI / 6), side = a / 3
    const plan = [[-s / 2, deep], [s / 2, deep], [s, 0], [s / 2, -deep], [-s / 2, -deep], [-s, 0]]
    const frames = walls(plan, null, i => {
      const front = i < 2 || i === 5, n = front ? (i + 1) % 6 : i - 2
      return { mat: front ? ink : back, map: (x, y) => [(n + x / s) / 3, y / b] }
    }, 4)
    surface = (u, v) => {
      const n = max(0, min(2, floor(u * 3))), [o, right] = frames[(n + 5) % 6]
      return move(o, [right, (u * 3 - n) * s], [Y, v * H], [cross(right, Y), r])
    }
    // Six lobed flaps lie over each other in a pinwheel.
    const rows = p.petal, last = rows.at(-1)[0], scale = s / side
    const tilt = (i, j) => {
      const [A, B] = [rows[max(0, i - 1)], rows[min(rows.length - 1, i + 1)]]
      return (B[j] - A[j]) / (B[0] - A[0])
    }
    const edgeAt = (y, i, j) => {
      const [A, B] = [rows[i - 1], rows[i]], long = B[0] - A[0], t = (y - A[0]) / long
      return A[j] + (B[j] - A[j]) * t * t * (3 - 2 * t) + long * t * (1 - t) * (tilt(i - 1, j) * (1 - t) - tilt(i, j) * t)
    }
    for (const [origin, right] of frames) {
      const inward = cross(Y, right)
      shell(body, 8, 30, (u, v) => {
        const y = last * (1 - (1 - v) ** 1.5), i = max(1, rows.findIndex(q => q[0] >= y - 1e-9))
        const l = edgeAt(y, i, 1), x = l + (edgeAt(y, i, 2) - l) * u
        const angle = atan2(x - side / 2, max(1, deep / scale - y)) / (PI / 3)
        return move([origin[0], H - r, origin[2]], [right, x * scale], [inward, y * scale], [Y, (2.3 * r * angle - 1.6 * y / last) * smooth(y / 9)])
      }, 'rtl')
    }
  } else if (p.style === 'gable') {
    const base = p.body, { fold, neck, outline, slot, gusset, slit } = p.grip
    walls(corners, null, faces)
    const lean = d - r, rise = sqrt(fold * fold - lean * lean), y = base - r
    const hole = Array.from({ length: 41 }, (_, i) => [-slot[0] / 2 * cos(PI * i / 40), slot[1] - fold + slot[2] * sin(PI * i / 40)])
    for (const s of [1, -1]) {
      const right = [s, 0, 0]
      board([[-w + r, 0], [w - r, 0], [neck, fold], [-neck, fold]], [[0, y, s * d], right, [0, rise / fold, -s * lean / fold]])
      board(curved(mirrored(outline)).map(([x, v]) => [x, v - fold]), [[0, y + rise, s * r], right, Y], { hole })
      // The end flap stands outside the roof. The ears of the handle pass through its slit and lock it.
      const up = unit([-s * p.grip.lean[0], p.grip.lean[1], 0])
      board(curved(mirrored(gusset)), [[s * w, y, 0], [0, 0, -s], up], { hole: [[-2 * r - .4, slit[0]], [-2 * r - .4, slit[1]], [2 * r + .4, slit[1]], [2 * r + .4, slit[0]]] })
    }
  } else if (p.style === 'tetra') {
    // A regular base and three equal faces. The middle planes lie half a board inside the outer size.
    const deep = a * sqrt(3) / 2, area = a * deep / 2, inner = H * area / (area + 3 * a * b / 2), m = 1 - r / inner
    const [A, B, C, top] = [[-a / 2, 0, deep / 3], [a / 2, 0, deep / 3], [0, 0, -deep * 2 / 3], [0, H, 0]]
      .map(([x, y, z]) => [x * m, inner + (y - inner) * m, z * m])
    const face = (from, to, options, gap = 0) => {
      const right = unit(sub(to, from)), long = hypot(...sub(to, from)), side = sub(top, from), x = dot(side, right)
      const up = unit(move(side, [right, -x])), high = dot(side, up)
      const panel = [[gap, 0], [long, 0], [x, high]]
      if (gap) board([[r, r], [long / 3, r], [x, high - 3]], [move(from, [cross(right, up), -2 * r]), right, up])
      board(panel, [from, right, up], { ...options, map: (x, y) => [(x - long / 2) / a + .5, (y + (b - high) / 3) / b] })
      return (u, v) => move(from, [right, long / 2 + (u - .5) * a], [up, v * b - (b - high) / 3], [cross(right, up), r])
    }
    surface = face(A, B, { mat: ink })
    face(B, C, { mat: back })
    face(C, A, {}, 1.4)
    board([[A[0], A[2]], [C[0], C[2]], [B[0], B[2]]], [[0, r, 0], X, Z])
  } else if (p.style === 'milk') {
    walls(corners, null, faces)
    const base = p.body - r, lean = d - r, slope = p.slope, rise = sqrt(slope * slope - lean * lean)
    for (const s of [1, -1]) {
      board(rect(-w, 0, 2 * w, slope), [[0, base, s * d], [s, 0, 0], [0, rise / slope, -s * lean / slope]])
      board(rect(-w, 0, 2 * w, p.fin), [[0, base + rise, s * r], [s, 0, 0], Y])
      // The end panel folds in under the roof. Its tip reaches the ridge.
      const reach = sqrt(slope * slope - rise * rise)
      board([[-d + r, 0], [d - r, 0], [0, slope - 2 * r]], [[s * w, base, 0], [0, 0, -s], unit([-s * reach, rise, 0])])
    }
  } else if (p.style === 'slope') {
    const low = b
    walls(corners, [low, low, H, H], faces)
    // The lid opens from the low front edge and tucks in behind the high one.
    const drop = H - low, long = hypot(2 * d, drop), up = [0, drop / long, -2 * d / long]
    board(rect(-w, 0, 2 * w, long - 2 * r - .5), [[0, low - r, d], X, up])
    board(rect(-w + r, 4, 2 * w - 2 * r, long - 6), [[0, low - 3.2 * r, d], X, up])
  } else {
    // A pouch of two film panels. Each row keeps the length of the film, so a deeper belly makes the bag narrower.
    const [flat, long, seal] = p.film, half = flat / 2, billow = half - seal, [zip, notch] = p.zip
    const deep = s => (D / 2 - r - .7) * (1 - smooth((s - long * .08) / (zip - 4 - long * .08))) * (1 - .06 * (1 - smooth(s / 30)))
    const tall = [0]
    for (let s = 1; s <= long; s++) tall.push(tall[s - 1] + sqrt(1 - (deep(s) - deep(s - 1)) ** 2))
    const height = s => { const i = min(long - 1, floor(s)); return tall[i] + (tall[i + 1] - tall[i]) * (s - i) }
    const sections = new Map()
    function section(s) {
      if (sections.has(s)) return sections.get(s)
      const z = deep(s), n = 48
      let wide = billow, sums
      for (let turn = 0; turn < 12; turn++) {
        sums = [0]
        for (let i = 1; i <= n; i++) sums.push(sums[i - 1] + hypot(wide / n, z * (cos(PI / 2 * i / n) - cos(PI / 2 * (i - 1) / n))))
        wide *= billow / sums[n]
      }
      const result = x => {
        const f = min(abs(x), billow) * sums[n] / billow, i = max(1, sums.findIndex(q => q >= f - 1e-9))
        const q = (i - 1 + (f - sums[i - 1]) / (sums[i] - sums[i - 1])) / n
        return [Math.sign(x) * (q * wide + max(0, abs(x) - billow)), z * cos(PI / 2 * q)]
      }
      sections.set(s, result)
      return result
    }
    // Rounded corners and a small tear notch in both side seals.
    const reach = s => {
      const corner = (q, r) => q < r ? r - sqrt(max(0, r * r - (r - q) ** 2)) : 0
      return half - corner(long - s, 9) - corner(s, 5) - max(0, 1 - abs(s - notch) / 1.7) * 2.6
    }
    const film = (x, s, lift, side) => { const [X, z] = section(s)(x); return [side * X, height(s), side * (z + r + lift)] }
    const low = x => p.arc[0] + (p.arc[1] - p.arc[0]) * (x / half) ** 2
    const print = (x, s) => [x / a + .5, s / b]
    surface = (u, v) => film(a * (u - .5), b * v, 0, 1)
    const zipLow = zip - 6, sideEdge = []
    // The header rows meet the notch and the rounded corners. The cut edge repeats the rows of the panels.
    const header = [zipLow + 21, notch - 3.8, notch - 1.7, notch, notch + 1.7, ...[11, 9, 7, 5.4, 4, 2.9, 2, 1.3, .7, .3, .1, 0].map(q => long - q)]
    for (const side of [1, -1]) {
      const mat = side > 0 ? ink : back
      const part = (cols, rows, at) => grid(mat, cols, rows, (u, v) => film(...at(u, v), side), (u, v) => print(...at(u, v)))
      const zone = (rows, at, lift = () => 0) => {
        part(44, rows, (u, v) => {
          const x = (2 * u - 1) * half, s = at(x, v)
          return [(2 * u - 1) * reach(s), s, lift(v, s)]
        })
        if (side > 0) for (let j = 0; j <= rows; j++) sideEdge.push([at(half, j / rows), lift(j / rows, at(half, j / rows))])
      }
      // The curved bottom seal, the body, the zip with two press lines and the flat header.
      zone(10, (x, v) => low(x) * v * v)
      zone(1, (x, v) => low(x) + 1.6 * v, v => .7 * v)
      zone(26, (x, v) => low(x) + 1.6 + (zipLow - low(x) - 1.6) * v, v => .7)
      zone(28, (x, v) => zipLow + 21 * v, (v, s) => .7 * (1 - smooth(v * 6)) + .9 * (Math.exp(-(((s - zip) / 1.1) ** 2)) + Math.exp(-(((s - zip - p.zip[2]) / 1.1) ** 2))))
      zone(header.length - 1, (x, v) => {
        const q = v * (header.length - 1), i = min(header.length - 2, floor(q + 1e-9))
        return header[i] + (header[i + 1] - header[i]) * (q - i)
      })
    }
    const last = sideEdge.length - 1
    for (const side of [1, -1]) grid(body, last, 4, (u, w) => {
      const q = u * last, i = min(last - 1, floor(q + 1e-9)), t = PI * (w - .5)
      const [s, lift] = sideEdge[i].map((n, j) => n + (sideEdge[i + 1][j] - n) * (q - i)), at = film(reach(s), s, 0, 1), rise = max(0, 1 - (long - s) / 9)
      return [side * (at[0] + r * cos(t) * sqrt(1 - rise * rise)), at[1] + r * cos(t) * rise, side * (r + lift) * sin(t)]
    })
    const top = reach(long)
    grid(body, 1, 4, (u, w) => [(.5 - u) * 2 * top, height(long) + r * cos(PI * (w - .5)), -r * sin(PI * (w - .5)) * -1])
    // The bottom gusset rises to a fold between the two curved edges.
    for (const side of [1, -1]) grid(body, 44, 4, (u, v) => {
      const q = film((2 * u - 1) * reach(0), 0, 0, side)
      return [q[0], .3 + 14 * smooth(v) * (q[2] / D * 2) ** 2, q[2] * (1 - v)]
    })
  }
  for (const [mat, { position, normal, uv, index }] of bins) {
    const g = new T.CylinderGeometry(1, 1, 1, 3, 1, true), Attribute = g.attributes.position.constructor
    g.clearGroups()
    for (const [name, data] of Object.entries({ position, normal, uv }))
      g.setAttribute(name, new Attribute(new Float32Array(data), name === 'uv' ? 2 : 3))
    g.setIndex(index)
    g.parameters = { width: a * k, height: b * k, depth: D * k }
    if (mat === ink) g.userData.surface = (u, v) => new T.Vector3(...surface(u, v)).multiplyScalar(k)
    const mesh = new T.Mesh(g, mat)
    mesh.position.y = centre * k
    group.add(mesh)
  }
}

// New cards and flyers carry their paper: {paper: mm, sheets, twist}. Saved ones without it keep the old model.
const newPaper = kind => products[kind]?.shape !== 'card' ? {} :
  {paper: products[kind].id.startsWith('card') ? .38 : kind === 'posterA2' ? .2 : .15, sheets: 1, twist: 0}
function paperStack(o) {
  if (products[o?.kind]?.shape !== 'card' || !(o.paper > 0)) return null
  return {mm: Math.min(5, Math.max(.05, o.paper)), sheets: Math.min(100, Math.max(1, Math.round(o.sheets) || 1)), twist: +o.twist || 0}
}
// Only one square-cornered sheet bends. A stack keeps the values for the time it is one sheet again.
function sheetBends(o) {
  const stack = paperStack(o)
  return stack ? stack.sheets === 1 && !products[o.kind].radius : flexibleSheet(o?.kind)
}
const sheetBent = o => !!(o.bendX || o.bendY || o.waveX || o.waveY) && !(paperStack(o)?.sheets > 1)
// A sheet with bevelled edges, centred. The print covers the whole sheet, its bevel included.
// n is the number of steps across the sheet, or around each rounded corner.
function paperGeometry(w, h, d, radius, bevel, n, grain) {
  const position = [], normal = [], uv = [], fine = [], index = [], walls = [[], [], [], []]
  function vertex(x, y, z, nx, ny, nz, u, v) {
    position.push(x, y, z)
    normal.push(nx, ny, nz)
    uv.push(u, v)
    // The fibres lie along the surface, as in paperChart.
    const side = Math.abs(nx) > .8, a = side ? z : x, b = Math.abs(ny) > .8 ? z : y
    fine.push(a * grain, b * grain)
    return position.length / 3 - 1
  }
  // Outer points of the outline with their direction, and the same points at the edge of the flat face.
  const edges = [], W = w / 2, H = h / 2
  if (radius) {
    const ring = []
    for (const [sx, sy, from] of [[1, 1, 0], [-1, 1, 1], [-1, -1, 2], [1, -1, 3]])
      for (let i = 0; i <= n; i++) {
        const a = (from + i / n) * Math.PI / 2, nx = Math.cos(a), ny = Math.sin(a)
        const x = sx * (W - radius), y = sy * (H - radius)
        ring.push({nx, ny, x: x + radius * nx, y: y + radius * ny, ix: x + (radius - bevel) * nx, iy: y + (radius - bevel) * ny})
      }
    ring.forEach((a, i) => edges.push([a, ring[(i + 1) % ring.length]]))
  } else for (const [nx, ny] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
    const point = t => ({nx, ny, x: nx * W - ny * t * w, y: ny * H + nx * t * h,
      ix: nx * (W - bevel) - ny * t * (w - 2 * bevel), iy: ny * (H - bevel) + nx * t * (h - 2 * bevel)})
    for (let i = 0; i < n; i++) edges.push([point(i / n - .5), point((i + 1) / n - .5)])
  }
  const groups = []
  function face(s) {
    const start = index.length, flat = (x, y) => vertex(x, y, s * d / 2, 0, 0, s, s * x / w + .5, y / h + .5)
    if (radius) {
      const middle = flat(0, 0), ids = edges.map(([a]) => flat(a.ix, a.iy))
      ids.forEach((a, i) => {
        const b = ids[(i + 1) % ids.length]
        index.push(middle, ...(s > 0 ? [a, b] : [b, a]))
      })
    } else for (let y = 0; y <= n; y++) for (let x = 0; x <= n; x++) {
      const i = flat(s * (x / n - .5) * (w - 2 * bevel), (y / n - .5) * (h - 2 * bevel))
      if (x && y) index.push(i - n - 2, i - n - 1, i, i - n - 2, i, i - 1)
    }
    groups.push([start, index.length - start, s > 0 ? 4 : 5])
  }
  face(1)
  for (const edge of edges) {
    const [a, b] = edge, x = a.nx + b.nx, y = a.ny + b.ny
    walls[Math.abs(x) > Math.abs(y) ? x > 0 ? 0 : 1 : y > 0 ? 2 : 3].push(edge)
  }
  walls.forEach((list, side) => {
    const start = index.length, q = Math.SQRT1_2, z = d / 2
    for (const [a, b] of list) for (const [inTop, inLow, top, low, flat, up] of
      [[1, 0, z, z - bevel, q, q], [0, 0, z - bevel, bevel - z, 1, 0], [0, 1, bevel - z, -z, q, -q]]) {
      const at = (p, inset, z) => vertex(inset ? p.ix : p.x, inset ? p.iy : p.y, z, p.nx * flat, p.ny * flat, up,
        (side < 2 ? p.y / h : p.x / w) + .5, z / d + .5)
      const [i, j, k, l] = [at(a, inLow, low), at(b, inLow, low), at(b, inTop, top), at(a, inTop, top)]
      index.push(i, j, k, i, k, l)
    }
    groups.push([start, index.length - start, side])
  })
  face(-1)
  const geo = new (Object.getPrototypeOf(T.CylinderGeometry))(), Attribute = new T.CylinderGeometry(1, 1, 1, 3).attributes.position.constructor
  for (const [name, data, size] of [['position', position, 3], ['normal', normal, 3], ['uv', uv, 2], ['fineUV', fine, 2]])
    geo.setAttribute(name, new Attribute(new Float32Array(data), size))
  geo.setIndex(index)
  for (const g of groups) geo.addGroup(...g)
  geo.parameters = {width: w, height: h, depth: d}
  geo.userData.bevel = bevel
  return geo
}
// The model stands in the axes of its top sheet, the one that carries the artwork. The others follow behind it.
function buildPaper(o) {
  const p = products[o.kind], {mm, sheets, twist} = paperStack(o), k = productScale(p), [w, h] = p.size
  const group = new T.Group(), [ink, body] = [0, 3].map(slot => ({slot, side: 0}))
  group.name = p.id
  const sheet = paperGeometry(w * k, h * k, mm * k, (p.radius || 0) * k, Math.min(.1, mm / 4) * k,
    p.radius ? sheets > 30 ? 8 : 16 : sheetBends(o) ? 48 : 1, 1 / (12 * k))
  for (let i = 0; i < sheets; i++) {
    const mesh = new T.Mesh(sheet, [body, body, body, body, ink, body])
    mesh.position.set(0, h * k / 2, -i * mm * k)
    mesh.rotation.z = -i * twist * Math.PI / 180
    mesh.updateMatrix()
    group.add(mesh)
  }
  return group
}
// Where the top sheet lies in the object: the back of the lowest sheet stays put.
function paperTop(o) {
  const {mm, sheets, twist} = paperStack(o), p = products[o.kind], k = productScale(p), top = new T.Group()
  top.rotation.z = (sheets - 1) * twist * Math.PI / 180
  const middle = new T.Vector3(0, p.size[1] * k / 2, 0)
  top.position.copy(middle).sub(middle.applyQuaternion(top.quaternion))
  top.position.z = ((sheets - .5) * mm - p.size[2] / 2) * k
  top.updateMatrix()
  return top
}
function buildProduct(p, k = productScale(p)) {
  const group = new T.Group()
  group.name = p.id
  const [ink, trim, detail, body] = [0, 1, 2, 3].map((slot) => ({ slot, side: 0 }))
  function add(geo, mat, x = 0, y = 0, z = 0) {
    const mesh = new T.Mesh(geo, mat)
    mesh.position.set(x * k, y * k, z * k)
    group.add(mesh)
    return mesh
  }
  function solid(w, h, d, x, y, z, r, mat = body, segments = 3) {
    const round = Math.max(0, Math.min(r, w * 0.48, h * 0.48, d * 0.48))
    return add(new T.RoundedBoxGeometry(w * k, h * k, d * k, round ? segments : 1, round * k), mat, x, y, z)
  }
  function turn(profile, mat, segments = 96) {
    const g = new T.LatheGeometry(
      profile.map(([r, y]) => new T.Vector2(k * r, k * y)),
      segments,
    )
    const mesh = add(g, mat)
    mesh.rotation.y = Math.PI
    if (mat === ink) {
      g.userData.profile = profile.map(([r, y]) => [r * k, y * k])
      const { position, uv } = g.attributes
      for (let i = 0; i < uv.count; i++)
        uv.setY(i, (position.getY(i) / k - p.print[0]) / (p.print[1] - p.print[0]))
    }
    return mesh
  }
  function ring(y, r, t, mat = detail) {
    const mesh = add(new T.TorusGeometry((r - t) * k, t * k, 12, 96), mat, 0, y)
    mesh.rotation.x = Math.PI / 2
  }
  if (p.hinge) buildLaptop(p, k, {group, add, solid}, {ink, trim, detail, body})
  else if (p.rearEdge) buildHandheld(p, k, {group, add}, {ink, trim, detail, body})
  else if (p.profile) {
    const q = p.profile,
      [R, H] = q.at(-1),
      [lo, hi] = p.print
    const a = [radiusAt(q, lo), lo],
      b = [radiusAt(q, hi), hi]
    const wall = [a, ...q.filter((v) => v[1] > lo && v[1] < hi), b]
    if (p.panels) {
      const mesh = add(pressedWall(wall, p.panels, k), ink)
      mesh.rotation.y = Math.PI
      mesh.geometry.userData.profile = wall.map(([r, y]) => [r * k, y * k])
    } else turn(wall, ink)
    const bottom = [[0, 0], ...q.filter((v) => v[1] < lo), a]
    if (p.shape === 'pen') {
      const tip = penTip(q)
      const join = bottom.findIndex(([, y]) => y === tip[1])
      turn(bottom.slice(0, join + 1), trim)
      if (join < bottom.length - 1) turn(bottom.slice(join), body)
      ring(tip[1], tip[0] + 0.1, 0.1, detail)
    } else turn(bottom, body)
    const top = [b, ...q.filter((v) => v[1] > hi)]
    if (p.wall) {
      const t = p.wall,
        inner = (r) => Math.max(0.1, r - t)
      top.push([R - t * 0.4, H], [inner(R), H - t * 0.3])
      for (const [r, y] of q.slice().reverse()) if (y < H - t * 0.3 && y > p.base + t) top.push([inner(r), y])
      const floor = inner(radiusAt(q, p.base))
      top.push([floor, p.base + t * 0.35], [Math.max(0.01, floor - t * 0.3), p.base], [0, p.base])
    } else top.push([0, H])
    turn(top, body)
    if (p.rim) ring(H - p.rim / 2, R + p.rim * 0.4, p.rim / 2)
    for (const [y, r, t] of p.bands || []) ring(y, r, t)
    if (p.cap) {
      const { radius: r, height: h, ribs: n } = p.cap
      const bevel = Math.min(h * 0.16, r * 0.06)
      if (p.cap.profile) flaskLid({add, turn}, p, H, k, {trim, detail, body})
      else if (p.dropper) dropper(turn, p.dropper, p.cap, H, trim, detail)
      else if (p.shape === 'cup') {
        turn(
          [
            [r * 0.9, H],
            [r, H],
            [r, H + h * 0.28],
            [r * 0.95, H + h * 0.35],
            [r * 0.91, H + h * 0.85],
            [r * 0.86, H + h],
            [r * 0.74, H + h],
            [r * 0.7, H + h * 0.73],
            [0, H + h * 0.73],
          ],
          trim,
        )
        ring(H + h * 0.29, r, h * 0.053, trim)
        const slot = solid(r * 0.33, h * 0.04, r * 0.087, 0, H + h * 0.98, r * 0.8, h * 0.017, detail)
        slot.rotation.y = 0.12
      } else {
        const cap = turn(
          [
            [0, H],
            [r - bevel, H],
            [r, H + bevel],
            [r, H + h - bevel],
            [r - bevel * 0.32, H + h - bevel * 0.14],
            [r - bevel, H + h],
            ...(p.cap.metal?[[r - 2*bevel,H+h]]:[]),
            [0, H + h],
          ],
          trim,
          Math.max(96, 4 * n || 0),
        )
        if (n) {
          const g = cap.geometry,
            { position, uv } = g.attributes
          for (let i = 0; i < uv.count; i++) {
            const m = 1 + 0.009 * Math.cos(uv.getX(i) * Math.PI * 2 * n)
            position.setX(i, m * position.getX(i))
            position.setZ(i, m * position.getZ(i))
          }
          g.computeVertexNormals()
        }
      }
    }
    if (p.strainer) {
      const {radius: r, from} = p.strainer
      add(strainer(k, p.strainer), detail)
      turn([[0, from], [r - 3, from], [r - 1.5, from + .4], [r - .4, from + 1.5], [r, from + 3]], detail)
    }
    // Extra lathe parts and swept hardware. Their heights are counted from the foot, like those of the profile.
    for (const part of p.turned || []) turn(part.profile, {trim, detail, body}[part.slot])
    for (const part of p.sweeps || []) add(sweep(k, part), {trim, detail, body}[part.slot])
    if (p.handle) {
      // Sweep a circular section along the measured centreline in the side projection.
      const { path, radius } = p.handle,
        steps = (path.length - 1) * 6,
        sides = 24
      const g = new T.CylinderGeometry(1, 1, 1, sides, steps, true)
      const sample = (t) => {
        const u = Math.max(0, Math.min(steps, t)) / 6,
          j = Math.floor(u),
          f = u - j
        const at = (i) => path[Math.min(path.length - 1, Math.max(0, j + i))]
        return [0, 1].map((axis) => {
          const [a, b, c, d] = [-1, 0, 1, 2].map((i) => at(i)[axis])
          return b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * b - a - 3 * c + d)))
        })
      }
      for (let i = 0; i <= steps; i++) {
        const [x, y] = sample(i),
          [ax, ay] = sample(i - 0.1),
          [bx, by] = sample(i + 0.1)
        const angle = Math.atan2(by - ay, bx - ax)
        for (let j = 0; j <= sides; j++) {
          const a = (2 * Math.PI * j) / sides,
            t = radius * Math.cos(a)
          g.attributes.position.setXYZ(
            i * (sides + 1) + j,
            k * (x - t * Math.sin(angle)),
            k * (y + t * Math.cos(angle)),
            -k * radius * Math.sin(a),
          )
        }
      }
      g.computeVertexNormals()
      g.userData.handle = true
      add(g, body)
    }
    if (p.clip) {
      const { from, to, width, depth } = p.clip,
        z = radiusAt(q, (from + to) / 2)
      solid(width, to - from, depth, 0, (from + to) / 2, -z - depth, depth * 0.4, trim)
      solid(width, width, depth * 2, 0, to - width / 2, -z, width * 0.25, trim)
    }
  } else if (p.shape === 'garment') {
    garment(p, k, add, { ink, trim, detail, body })
  } else if (p.board) {
    foldedPack(p, k, group, [ink, trim, detail, body])
  } else if (p.shape === 'keyring' || p.shape === 'tote') {
    const [w, h, d] = p.size, [a, b] = p.opening
    const centre = p.printY ?? h / 2, back = { slot: 4, side: 0 }
    const { sin, cos, PI, sqrt, abs } = Math
    // Reuse the indexed UV grid of an open cylinder. Surface coordinates are in millimetres.
    function patch(mat, cols, rows, point, map) {
      const g = new T.CylinderGeometry(1, 1, 1, cols, rows, true)
      const { position, uv } = g.attributes
      const clothMM=p.shape==='tote'?new Float32Array(position.count*2):null
      let hasDraft=false
      for (let i = 0; i < position.count; i++) {
        const u = (i % (cols + 1)) / cols, v = 1 - Math.floor(i / (cols + 1)) / rows
        const q=point(u,v), [x,y,z]=q
        if(clothMM&&q.draft) {hasDraft=true;clothMM.set(q.draft,2*i)}
        position.setXYZ(i, x * k, (y - centre) * k, z * k)
        if (map) uv.setXY(i, ...map(x, y))
      }
      if(clothMM){
        // Cut-pattern coordinates retain phase across adjoining front and back sections.
        // Side/bottom gussets and straps have their own seam: unwrap by local arc length.
        if(!hasDraft){
          const pos=position.array,c=cols+1,dist=(i,j)=>Math.hypot(pos[3*i]-pos[3*j],pos[3*i+1]-pos[3*j+1],pos[3*i+2]-pos[3*j+2])/k
          for(let row=0;row<=rows;row++)for(let col=0;col<=cols;col++){
            const i=row*c+col
            clothMM[2*i]=col?clothMM[2*(i-1)]+dist(i,i-1):0
            clothMM[2*i+1]=row?clothMM[2*(i-c)+1]-dist(i,i-c):0
          }
        }
        g.userData.clothMM=clothMM;g.userData.clothGrid=[cols,rows]
      }
      g.computeVertexNormals()
      g.parameters = { width: a * k, height: b * k, depth: d * k }
      add(g, mat, 0, centre)
      return g
    }
    if (p.shape === 'keyring') {
      const [eye, diameter] = p.hole, radius = diameter / 2
      const round = p.style === 'round', heart = p.style === 'heart'
      const count = 144, traced = p.outline && tracedOutline(p.outline, count)
      // Clockwise outlines. Connect corresponding rays to the eyelet, leaving a real through-hole.
      function outline(u) {
        if (traced) return traced(u)
        const t = 2 * PI * u
        if (round) return [w / 2 * sin(t), h / 2 * (1 + cos(t))]
        const sign = sin(t) < 0 ? -1 : 1
        if (heart) {
          const f = Math.acos(cos(t)) / PI
          if (f <= .5) {
            const angle = (1 - 2 * f) * 2.64
            return [sign * w / 4 * (1 + cos(angle) - (1 + cos(2.64)) * (1 - 2 * f) ** 8), h * (.74 + .26 * sin(angle))]
          }
          const q = (1 - f) * 2
          return [sign * w / 2 * q * (1.5 - .5 * q ** 2), h * .74 * q]
        }
        const diamond = z => z / (sqrt(z * z + .018) + sqrt(1 - z * z + .018)) * (sqrt(1.018) + sqrt(.018))
        return [w / 2 * diamond(sin(t)), h / 2 * (1 + diamond(cos(t)))]
      }
      function edge(u, inset) {
        const [x, y] = outline(u)
        const [x1, y1] = outline(u - .0001), [x2, y2] = outline(u + .0001)
        if (traced) {
          // Shift both sides of a corner by the same distance.
          const l1 = Math.hypot(x - x1, y - y1), l2 = Math.hypot(x2 - x, y2 - y)
          const n1 = [(y - y1) / l1, (x1 - x) / l1], n2 = [(y2 - y) / l2, (x - x2) / l2]
          const s = inset / Math.max(.3, 1 + n1[0] * n2[0] + n1[1] * n2[1])
          return [x + s * (n1[0] + n2[0]), y + s * (n1[1] + n2[1])]
        }
        const s = inset / Math.hypot(x2 - x1, y2 - y1)
        if (heart && abs(x) < .001) return [0, y + (y > eye ? -1.85 : 1.43) * inset]
        return [x + s * (y2 - y1), y - s * (x2 - x1)]
      }
      const bevel = round ? .8 : .36
      for (const side of [1, -1]) {
        const mat = side > 0 ? ink : back, z = side * d / 2
        const uv = (x, y) => [.5 + side * x / a, .5 + (y - centre) / b]
        if (round) {
          // Inlaid disc for the specified 30 mm engraving field.
          const disc = new T.CylinderGeometry(a / 2 * k, a / 2 * k, .04 * k, count)
          disc.rotateX(PI / 2)
          const { position, uv: coords } = disc.attributes
          for (let i = 0; i < position.count; i++)
            coords.setXY(i, ...uv(position.getX(i) / k, centre + position.getY(i) / k))
          disc.parameters = { width: a * k, height: b * k, depth: d * k }
          add(disc, mat, 0, centre, z)
        }
        patch(round ? body : mat, count, 1, (u, v) => {
          const [x, y] = edge(u * side, bevel)
          const t = v + (1 - v) * radius / Math.hypot(x, y - eye)
          return [x * t, eye + (y - eye) * t, z]
        }, round ? null : uv)
        if (!heart && !traced) {
          for (const inset of round ? [1.4] : [1.7, 2.65])
            patch(detail, count, 1, (u, v) => [...edge(u * side, inset - v * .4), z + side * .04])
        }
        patch(body, count, 5, (u, v) => [
          ...edge(u * side, bevel * (1 - sin(v * PI / 2))),
          z - side * bevel * (1 - cos(v * PI / 2)),
        ])
      }
      patch(detail, count, 1, (u, v) => [...outline(u), (.5 - v) * (d - 2 * bevel)])
      patch(trim, count, 1, (u, v) => {
        const [x, y] = edge(u, bevel)
        const t = radius / Math.hypot(x, y - eye)
        return [x * t, eye + (y - eye) * t, (v - .5) * d]
      })
      const link = heart ? 10.2 : 7.7
      const connector = add(new T.TorusGeometry(link * k, .54 * k, 10, 72), trim, 0, eye + link)
      connector.rotation.y = PI / 2 - .14
      // A split ring with overlapping turns, threaded through the small link.
      const cy = eye + 2 * link - 2.6 + 11.8
      patch(trim, 144, 10, (u, v) => {
        const t = PI * (3.82 * u + .15), r = 11.8 + .7 * cos(2 * PI * v)
        return [r * cos(t), cy + r * sin(t), (u - .5) * 2.7 + .7 * sin(2 * PI * v)]
      })
    } else {
      const [length, width, span] = p.strap
      const low = centre - b / 2, high = centre + b / 2, hem = p.band || 0
      // Draft in flat panel coordinates. Turn in the lower corners and gather fabric at the straps.
      function panel(x, y, side) {
        const u = x * 2 / w, v = y / h, edge = 1 - u * u
        const tuck = (hem ? 54 : 8) * Math.exp(-y / (hem ? 79 : 30))
        const crease = sin(18 * u + 3 * v + side) + .5 * sin(32 * u - 6 * v)
        const wave = 2.3 * sin(6 * u + 4 * v + side) + crease * (1 + 2 * v ** 4 + 2 * u ** 4)
        const z = hem ? d / 2 * (1 - .22 * v ** 3) + wave :
          2 + edge * (d / 2 - 2 + wave) * (.2 + .8 * (1 - Math.exp(-y / 56)))
        const result=[
          x - u * tuck + 2 * sin(9 * v + side * .5) * sin(PI * v),
          y - v ** 5 * (7 + 5 * cos(2 * PI * x / span) + 2 * sin(9 * u + side)) +
            (1 - v) ** 9 * (2 + 2 * sin(7 * u)),
          side * z,
        ]; result.draft=[side*x,y];return result
      }
      const print = (u, v, side) => panel(side * a * (u - .5), low + b * v, side)
      for (const side of [1, -1]) {
        const face = patch(side > 0 ? ink : back, 64, 44, (u, v) => print(u, v, side))
        face.userData.surface = (u, v) => new T.Vector3(...print(u, v, side)).multiplyScalar(k)
        const strip = (mat, l, r, y, top, cols, rows) => patch(mat, cols, rows,
          (u, v) => panel(side * (l + u * (r - l)), y + v * (top - y), side))
        for (const s of [-1, 1]) {
          const l = s < 0 ? -w / 2 : a / 2
          strip(body, l, l + (w - a) / 2, low, high, 4, 44)
        }
        strip(body, -w / 2, w / 2, high, h, 72, 6)
        strip(body, -w / 2, w / 2, hem, low, 72, 6)
        if (hem) strip(trim, -w / 2, w / 2, 0, hem, 72, 16)
        patch(body, 72, 48, (u, v) => {
          const q = panel(side * (.5 - u) * w, h * v, side)
          q[2] -= side * 1.2
          return q
        })
        patch(body, 72, 1, (u, v) => {
          const q = panel(side * (u - .5) * w, h, side)
          q[2] -= side * 1.2 * v
          return q
        })
        function seam(x, y, endX, endY, offset = .5) {
          const angle = Math.atan2(endY - y, endX - x)
          patch(detail, Math.max(4, Math.ceil(Math.hypot(endY - y, endX - x) / 5)), 1, (u, v) => {
            const q = panel(side * (x + (endX - x) * u - (v - .5) * sin(angle)),
              y + (endY - y) * u + (v - .5) * cos(angle), side)
            q[2] += offset * side
            return q
          })
        }
        for (const y of [h - 6, h - 30, hem ? hem + 2 : 6]) seam(-w / 2, y, w / 2, y)
        for (const s of [-1, 1]) {
          const x = s * (w / 2 - 5)
          seam(x, 5, x, h - 5)
          const m = s * span / 2, r = width / 2 - 3
          seam(m - r, h - 28, m + r, h - 6, 1)
          seam(m - r, h - 6, m + r, h - 28, 1)
        }
        // A broad folded tape swept up two straight legs and around the crown.
        const radius = span / 2, leg = (length - PI * radius) / 2
        patch(trim, 16, 84, (u, v) => {
          const t = length * v
          const theta = Math.max(0, Math.min(PI, (t - leg) / radius))
          const section = 2 * PI * u
          const dx = width / 2 * Math.sign(cos(section)) * abs(cos(section)) ** .42
          const dz = -1.4 * Math.sign(sin(section)) * abs(sin(section)) ** .55
          const x = -(radius - dx) * cos(theta), y = h - 29 + Math.min(t, length - t, leg) + (radius - dx) * sin(theta)
          const [X, Y, Z] = panel(x, Math.min(h, y), side)
          const f = sin(PI * v)
          return [X + 9 * f * sin(2 * PI * v + side), Y + Math.max(y - h, 0) - (side < 0 ? 9 * f : 0),
            Z * (1 - .36 * f) + dz - (hem ? 4 : 2.8) * side + 4 * f * sin(3 * PI * v)]
        })
      }
      const bridge = (x, y, t) => {
        const a = panel(x, y, -1), b = panel(x, y, 1)
        return a.map((q, i) => q + t * (b[i] - q))
      }
      for (const side of [-1, 1]) {
        for (const [min, max, mat] of [[0, hem, trim], [hem, h, body]]) {
          if (max === min) continue
          for (const inside of [false, true])
            patch(mat, 20, 48, (u, v) => {
              const y = min + v * (max - min), q = bridge(side * w / 2, y, side * (inside ? 1 : -1) > 0 ? u : 1 - u)
              q[0] -= side * ((hem ? 32 : 1) * (1 - abs(2 * u - 1)) * (y / h) ** 2 + (inside ? 1 : 0))
              return q
            })
        }
      }
      for (const inside of [false, true])
        patch(hem ? trim : body, 72, 6, (u, v) => {
          const q = bridge((u - .5) * w, 0, inside ? 1 - v : v)
          if (inside) q[1] += 1
          return q
        })
    }
  } else {
    const [fullWidth] = productSize(p),
      [, h, depth] = p.size
    const wire = p.binding === 'wire'
    const w = wire ? fullWidth - depth * 0.36 : fullWidth,
      d = wire ? depth * 0.6 : depth
    const [a, b] = p.opening || [w, h],
      y = (p.lift || 0) + h / 2
    const front = [body, body, body, body, ink, body]
    const plane = solid(a, b, d, 0, y, 0, p.radius || 0, front, p.shape==='block' ? 4 : 3)
    if (p.shape === 'block' && p.cavity) {
      // Reverse the inner interface so rays leave glass on entering the cavity.
      const inner = solid(...p.cavity, 0, y, 0, p.radius, body, 4).geometry
      const {normal} = inner.attributes
      const indices = []
      for (let i = 0; i < normal.count; i += 3) indices.push(i + 1, i, i + 2)
      inner.setIndex(indices)
      for (let i = 0; i < normal.array.length; i++) normal.array[i] *= -1
    }
    function roundFace(mesh, width, height, depth, radius) {
      // A die-cut or a screen corner can be much wider than the sheet thickness.
      const r = Math.min(radius, width / 2, height / 2) * k
      if (r) {
        mesh.geometry = new T.RoundedBoxGeometry(width * k, height * k, 2 * r, 6, r)
        mesh.geometry.scale(1, 1, (depth * k) / (2 * r))
        mesh.geometry.parameters.depth = depth * k
      }
      const g = mesh.geometry
      const { position, uv } = g.attributes
      const face = g.groups[4]
      for (let i = face.start; i < face.start + face.count; i++)
        uv.setXY(i, position.getX(i) / (width * k) + 0.5, position.getY(i) / (height * k) + 0.5)
    }
    if ((p.shape === 'card' && p.radius > d / 2) || p.device === 'web') roundFace(plane, a, b, d, p.radius)
    if (p.device && p.device !== 'web') {
      const rim = Math.min(w - a, h - b) / 2
      roundFace(plane, a, b, d, Math.max(0.3, p.radius - rim))
      plane.scale.z = 0.035
      plane.position.z = 0.4825 * d * k
      const shell = solid(w, h, d * 0.93, 0, y, -0.035 * d, 1)
      roundFace(shell, w, h, d * 0.93, p.radius)
      if (typeof stickerSheet === 'function' && canSticker({kind: p.id})) stickerSheet(group, shell, p.radius * k, .22 * k)
      if (p.device === 'laptop') shell.userData.shadowPart = 'lid'
      const bezel = solid(w - 1.4, h - 1.4, d * 0.06, 0, y, d * 0.46, 0.1, detail)
      roundFace(bezel, w - 1.4, h - 1.4, d * 0.06, p.radius - 0.7)
    } else if (p.shape === 'sign') {
      solid(w, h, d, 0, y, -d * 0.08, p.radius, body)
      for (const sign of [-1, 1]) {
        solid((w - a) / 2, h, d * 0.2, (sign * (a + w)) / 4, y, d * 0.41, p.radius, trim)
        solid(a, (h - b) / 2, d * 0.2, 0, y + (sign * (b + h)) / 4, d * 0.41, p.radius, trim)
      }
    }
    if (p.shape === 'sign') {
      const lift = p.lift,
        pole = Math.min(w * 0.085, h * 0.105)
      if (p.stand === 'pole') {
        add(
          new T.CylinderGeometry(pole * 0.64 * k, pole * 0.75 * k, lift * k, 48),
          trim,
          0,
          lift / 2,
          -d * 0.28,
        )
        solid(w * 0.73, pole * 0.6, d * 1.4, 0, lift - pole * 0.26, -d * 0.15, 1, trim)
        solid(w * 0.91, pole * 0.065, pole * 1.6, 0, lift - pole * 0.69, d * 0.62, 1, detail)
        for (let i = -3; i <= 3; i++)
          solid(pole * 0.13, pole * 0.65, pole * 1.45, i * w * 0.132, lift - pole * 0.33, d * 0.42, 1, trim)
      } else if (p.stand === 'plinth') {
        solid(w * 0.86, lift, d * 1.14, 0, lift * 0.5, 0, 3, trim)
      } else if (p.stand !== 'wall' && lift) {
        for (const x of [-w * 0.39, w * 0.39]) {
          solid(pole * 0.66, lift, d * 0.85, x, lift / 2, 0, 2, trim)
          solid(pole * 0.95, pole * 0.12, Math.max(w * 0.45, d * 1.5), x, pole * 0.06, 0, 3, detail)
        }
      }
    } else if (p.device === 'laptop') {
      const thinkPad = p.id === 'laptopThinkPad'
      if (thinkPad) solid(23, 3, .12, 0, y + (b+h) / 4, d * .5, .04, detail)
      else solid(w * 0.085, 4, 0.09, 0, y + b / 2 - 1.8, d * 0.5, 0.01, detail)
      const rise = p.baseHeight || d * 1.5
      // Reserve clearance for the keycaps within the specified closed thickness.
      const base = rise - .55
      for (const part of group.children) {
        part.position.y += rise*k
        part.userData.lid = true
      }
      if (group.userData.sheet) group.userData.sheet.y += rise*k
      group.userData.hinge = [0, (rise + d/2)*k, 0]
      const deck = solid(w, base, h, 0, base / 2, (h - d) / 2, base * 0.36, trim)
      deck.userData.shadowPart = 'deck'
      const span = thinkPad ? 27 : w * .8
      for (const x of thinkPad ? [-w*.38,w*.38] : [0]) {
        const pin = new T.CylinderGeometry(d*k*.48, d*k*.48, span*k, 32)
        add(pin, detail, x, rise + d/2).rotation.z = Math.PI/2
        solid(span, d, d*.8, x, base, 0, .4, detail)
      }
      const caps = []
      const keys = (row, widths) => {
        let x = -w * 0.43
        const unit = (w * 0.86) / widths.reduce((n, v) => n + v, 0)
        const functionRow = row === 0
        for (const size of widths) {
          const span = size * unit
          caps.push([x + span / 2, -(functionRow ? 0.07 : 0.055 + 0.086 * row) * h, span - 2.4, h * (functionRow ? 0.052 : 0.078) - .6])
          solid(
            span - 1.8,
            0.82,
            h * (functionRow ? 0.052 : 0.078),
            x + span / 2,
            base,
            (functionRow ? 0.07 : 0.055 + 0.086 * row) * h,
            0.3,
            detail,
            1,
          )
          x += span
        }
      }
      keys(0, Array(14).fill(1))
      keys(1, [...Array(13).fill(1), 1.5])
      keys(2, [1.45, ...Array(13).fill(1)])
      keys(3, [1.72, ...Array(11).fill(1), 1.74])
      keys(4, [2.2, ...Array(10).fill(1), 2.25])
      keys(5, [1, 1, 1, 1.28, 5.12, 1.28, 1, 1, 1, 1])
      if (thinkPad) group.userData.legends = keyLegends(k, 'black', caps, [0, base + .46, 0])
      solid(p.trackpad?.[0] || w * 0.39, 0.34, p.trackpad?.[1] || h * 0.355, 0, base, h * 0.742, 0.16, trim)
      solid(w * 0.21, 0.6, d * 0.39, 0, base * 0.9, h - d * 0.89, 0.23, trim)
    } else if (p.device === 'monitor') {
      solid(w * 0.13, h * 0.5, d, 0, y - h * 0.4, -d, d * 0.14, trim)
      solid(w * 0.44, h * 0.025, h * 0.32, 0, y - h * 0.645, -d, d * 0.12, trim)
    } else if (p.shape === 'badge') {
      // The insert is flush with the holder. Keep the tab and clip above the print.
      plane.position.y = h * k / 2
      roundFace(plane, a, b, d, p.radius)
      const frame = solid(w, h, d, 0, h/2, -.4, 0, detail)
      roundFace(frame, w, h, d, 3)
      const tab = p.lift - 11
      for (const side of [-1,1])
        solid(4, tab+5, 1.5, side*6, h+tab/2-2.5, -.8, .6, detail)
      solid(12, 4, 1.5, 0, h+tab-2, -.8, .6, detail)
      const loop = add(new T.TorusGeometry(5*k,.95*k,12,40), trim, 0, h+tab-2, -.8)
      loop.rotation.y = Math.PI/2
      for (const side of [-1,1]) {
        const clip = solid(11, 9, 1, 0, h+tab+6, -.8+side*1.5, .4, trim)
        clip.rotation.x = side*.21
      }
      const pivot = add(new T.CylinderGeometry(1.7*k,1.7*k,12*k,24), trim, 0, h+tab+6, -.8)
      pivot.rotation.z = Math.PI/2
    } else if (p.shape === 'card' && p.count > 1) {
      for (let j = 1; j < p.count; j++) solid(w, h, d * 0.98, 0, y, -d * j, p.radius, body)
    } else if (p.shape === 'folder' && p.open) {
      const panel = p.size[0]
      solid(p.spine, h, d * 0.7, 0, y, d * 0.48, d * 0.22, detail)
      for (const side of [-1, 1]) {
        const x = (side * (panel + p.spine)) / 2
        solid(panel - 1, p.pocket, d, x, p.pocket / 2, d * 2, d * 0.2, trim)
        solid(panel - 1, d * 2, d * 2, x, d, d, d * 0.4, trim)
        solid(d * 2, p.pocket, d * 2, side * (w / 2 - d), p.pocket / 2, d, d * 0.45, trim)
      }
    } else if (p.shape === 'folder') {
      solid(w, h, d, 0, y, -p.spine - d, p.radius, body)
      solid(p.spine, h, p.spine + d, -w / 2 + p.spine / 2, y, -p.spine / 2 - d * 0.5, d * 0.4, body)
      solid(w * 0.955, p.pocket, d, 0, p.pocket / 2, -d * 1.6, d * 0.3, trim)
    } else if (p.shape === 'book') {
      const t = Math.min(1.9, d * 0.12)
      plane.scale.z = t / d
      plane.position.z = ((d - t) * k) / 2
      solid(w - 3, h - 4, d - t * 2, 0, y, 0, 0.7, detail)
      solid(w, h, t, 0, y, -(d - t) / 2, t * 0.2)
      if (p.binding === 'wire') {
        const tube = .31, r = depth * .4 - tube, stretch = depth / (2 * (r + tube))
        const x = -w * 0.5 + r + tube - (fullWidth - w)
        const rows = []
        for (let j = 6; j < h - 4; j += 9) {
          rows.push((j - y) * k)
          const mesh = add(
            new T.TorusGeometry(r * k, tube * k, 8, 32).scale(1, stretch, 1),
            trim,
            x,
            j,
          )
          mesh.rotation.x = Math.PI / 2
        }
        // Leave room for the inner arc of the wire at both covers.
        const inner = Math.sqrt((r - tube) ** 2 - (d / (2 * stretch)) ** 2)
        for (const sheet of group.children.slice(0, 3))
          punchBinding(sheet.geometry, (x + inner - .32)*k, (x + r + .7)*k, rows, 1.29*k)
      } else solid(d * 0.4, h, d, -w * 0.5 + d * 0.2, y, 0, p.binding === 'hard' ? 1.2 : d * 0.18)
    } else if (p.shape === 'box') {
      const gap = Math.min(1, d * 0.012)
      const horizontal = p.style !== 'drawer' && p.style !== 'sleeve'
      // Split the carton at the real closure and keep the design continuous across the seam.
      group.remove(plane)
      front[5] = {slot: 4, side: 0}
      for (const upper of [false, true]) {
        const W = horizontal ? w : upper ? p.seam : w - p.seam,
          H = horizontal ? (upper ? p.seam : h - p.seam) : h
        const X = horizontal ? 0 : upper ? (w - W) / 2 : -p.seam / 2,
          Y = horizontal ? (upper ? h - H / 2 : H / 2) : h / 2
        const edge = upper ? gap / 4 : -gap / 4
        const m = solid(
          W - (horizontal ? 0 : gap / 2),
          H - (horizontal ? gap / 2 : 0),
          d,
          X + (horizontal ? 0 : edge),
          Y + (horizontal ? edge : 0),
          0,
          p.radius,
          front,
        )
        const g = m.geometry,
          { uv, position } = g.attributes
        for (const face of g.groups.slice(4)) {
          const sign = face.materialIndex === 4 ? 1 : -1
          for (let j = face.start; j < face.start + face.count; j++)
            uv.setXY(j, sign * (position.getX(j) + m.position.x) / (k*w) + 0.5, (position.getY(j) + m.position.y) / (k*h))
        }
        g.parameters.width = w * k
        g.parameters.height = h * k
      }
      solid(w - gap * 3, h - gap * 3, d - gap * 3, 0, h / 2, 0, gap, trim)
      const line = gap * 0.68,
        side = -w / 2 + line * 0.5
      if (p.style === 'drawer') {
        // Inset tray at the open end of a paperboard sleeve.
        for (const s of [-1, 1]) {
          solid(line, h * 0.94, line, side, h / 2, s * d * 0.43, 0.1, trim)
          solid(line, line, d * 0.86, side, h * (0.5 + s * 0.47), 0, 0.1, trim)
        }
        solid(line * 2, h * 0.22, d * 0.08, side + line * 0.5, h / 2, 0, line, detail)
      } else if (p.style === 'mailer') {
        for (const s of [-1, 1]) {
          solid(line, h * 0.99, line, s * side, h / 2, d * 0.25, 0.1, trim)
          solid(line, h * 0.13, d * 0.13, s * side, h * 0.8, d * 0.21, 0.2, trim)
          solid(w * 0.12, line, d * 0.08, s * w * 0.33, h - line * 0.5, d * 0.19, 0.35, trim)
        }
      } else if (p.style === 'sleeve') {
        for (const z of [-d * 0.43, d * 0.43]) solid(line, h * 0.96, line, side, h / 2, z, 0.15, trim)
        solid(w * 0.99, line, line, 0, h - line * 0.5, d * 0.36, 0.15, trim)
      } else if (p.style === 'lid') {
        solid(line, h * 0.99, line, side, h / 2, d * 0.39, 0.15, trim)
        solid(w * 0.99, line, line, 0, h - line * 0.5, d * 0.39, 0.15, trim)
      } else {
        solid(w * 0.94, line, line, 0, h - line * 0.5, -d * 0.45, 0.2, trim)
        for (const x of [-w * 0.46, w * 0.46])
          solid(line, line, d * 0.41, x, h - line * 0.5, d * 0.21, 0.1, trim)
      }
    }
  }
  // The closed lid leaves .14 mm above the keycaps.
  if (['phone', 'tablet', 'laptop'].includes(p.device)) displayGlass(group, (p.device === 'laptop' ? .11 : .26) * k)
  // Last in the list, so saved placements keep the number of their part.
  if (group.userData.legends) {
    group.add(group.userData.legends)
    delete group.userData.legends
  }
  group.updateMatrixWorld()
  return group
}

// Agent responses are untrusted. Reconstruct a bounded set of numeric parameters only.
function readDesign(raw, id = 'draft' + crypto.randomUUID().replaceAll('-', '')) {
  if (
    !raw ||
    !/^draft[0-9a-f]{32}$/.test(id) ||
    !['cup', 'bottle', 'card', 'box', 'folder'].includes(raw.shape)
  )
    return null
  const { shape } = raw
  const text = (value) => (typeof value === 'string' ? value.slice(0, 480) : '')
  const mm = (n, high = 3000) => Number.isFinite(n) && n >= 0.05 && n <= high
  const p = {
    id,
    name:
      text(raw.name)
        .replace(/[^\p{L}\d ×().,-]/gu, '')
        .trim()
        .slice(0, 45) || 'My sketch',
    category: { cup: 'drink', bottle: 'bottle', card: 'print', folder: 'office', box: 'package' }[shape],
    shape,
    aliases: [],
    ref: text(raw.ref) || 'Sketch from a description',
    measured: text(raw.measured) || 'Approximate dimensions.',
    estimated: text(raw.estimated) || 'Proportions are inferred from the description.',
    source: /^https:\/\/[\w.-]+\//.test(text(raw.source)) ? text(raw.source) : '',
    material: ['glass', 'ceramic', 'metal', 'paper', 'plastic', 'wax'].includes(raw.material)
      ? raw.material
      : 'paper',
    color: /^#[0-9a-f]{6}$/i.test(text(raw.color)) ? raw.color : '#f1f2ee',
  }
  if (shape === 'cup' || shape === 'bottle') {
    const { profile: q, print, wall, base, handle, cap } = raw
    const pair = (a) => Array.isArray(a) && a.length === 2 && a.every(Number.isFinite)
    if (
      !Array.isArray(q) ||
      q.length < 2 ||
      q.length > 48 ||
      !q.every((v, i) => pair(v) && mm(v[0], 550) && (i ? v[1] > q[i - 1][1] && v[1] <= 2000 : v[1] === 0))
    )
      return null
    const h = q.at(-1)[1],
      r = Math.max(...q.map((v) => v[0]))
    if (
      !pair(print) ||
      print[0] < 0 ||
      print[1] - print[0] < 1 ||
      print[1] > h ||
      !mm(base, h * 0.65) ||
      !mm(wall, Math.min(...q.map((v) => v[0])) * 0.65) ||
      wall > h * 0.2 ||
      h < r * 0.3 ||
      h > r * 30
    )
      return null
    Object.assign(p, { profile: q, print, wall, base })
    if (handle) {
      if (
        !mm(handle.radius, r * 0.5) ||
        !Array.isArray(handle.path) ||
        handle.path.length < 4 ||
        handle.path.length > 16 ||
        !handle.path.every((v) => pair(v) && mm(v[0], r * 3) && mm(v[1], h))
      )
        return null
      const path = handle.path.map(([x, y]) => [x, y])
      for (const end of [path[0], path.at(-1)]) end[0] = radiusAt(q, end[1]) - wall * 0.4
      p.handle = { path, radius: handle.radius }
    }
    if (cap) {
      if (!mm(cap.radius, r * 1.5) || !mm(cap.height, h * 0.5)) return null
      p.cap = { radius: cap.radius, height: cap.height, color: '#484845', ribs: 0 }
    }
  } else {
    const { size, spine, pocket, seam, style } = raw
    if (
      !Array.isArray(size) ||
      size.length !== 3 ||
      !size.every((x) => mm(x)) ||
      Math.min(...size.slice(0, 2)) < 5
    )
      return null
    p.size = size
    p.radius = mm(raw.radius, Math.min(size[0], size[1]) / 2) ? raw.radius : 0
    if (shape === 'folder') {
      if (!mm(spine, size[0] * 0.3) || !mm(pocket, size[1])) return null
      Object.assign(p, { spine, pocket, open: raw.open === true })
    }
    if (shape === 'box') {
      if (
        !['lid', 'tuck', 'drawer', 'mailer', 'sleeve'].includes(style) ||
        !mm(seam, size[+!(style === 'drawer' || style === 'sleeve')] - 1) ||
        seam <= 1 ||
        size[2] < 2
      )
        return null
      Object.assign(p, { style, seam })
    }
  }
  return p
}
// The overall dimensions a person would name: diameter and height, or width, height and depth.
function designDimensions(p) {
  if (p.profile) return [Math.max(...p.profile.map((v) => v[0])) * 2, p.profile.at(-1)[1]]
  return p.shape === 'box' ? p.size : p.size.slice(0, 2)
}
// The lengths in one message, in mm. "22 × 31 cm" gives both numbers in cm. A number without a unit takes the unit used
// elsewhere in the message, or bare: 1 for mm, 10 for cm. Links, item numbers, volumes, weights, angles and percents are skipped.
// Centimetres typed in Russian arrive from englishRequest as _sm.
function statedLengths(text, bare = 1) {
  const units = { mm: 1, cm: 10, sm: 10, m: 1000, in: 25.4, inch: 25.4, inches: 25.4, '"': 25.4, '″': 25.4 }
  const found = [...String(text).replace(/https?:\/\/\S+|Ø|\b[hwdl](?=\d)/gi, ' ').matchAll(
    /(?<![\p{L}\d_#][.,-]?|\d[.,])(?<!\d\s*[x×*]\s*-)(\d+(?:[.,]\d+)?)(?!\d|[.,]\d)\s*(?:_?(mm|[cs]m|m|inches|inch|in(?!\s+(?:the|a|an|total|height|width|depth|diameter|length)\b))(?![\p{L}\d])|(["″]))?(\s*[x×*]\s*(?=\d))?(?!\s*(?:_?(?:ml|cl|l|lit\w*|oz|ounces?|g|gr|kg|gsm|lbs?|deg\w*|pcs|pieces|items|frames?|pages?)(?![\p{L}\d])|[%°]))/giu)]
  let unit
  const read = found.reverse().map(([, digits, word, mark, chained]) => {
    unit = units[(word || mark || '').toLowerCase()] || (chained && unit)
    return [Number(digits.replace(',', '.')), unit]
  }).reverse()
  const common = read.find((v) => v[1])?.[1] || bare
  return read.map(([n, own]) => n * (own || common))
}
// Every dimension needs its own number: a height alone does not also give an equal diameter.
function dimensionsStated(sizes, messages) {
  const near = (a, b) => Math.abs(a - b) <= Math.max(0.5, b * 0.01)
  return [1, 10].some((bare) => {
    const said = messages.map((text) => statedLengths(text, bare))
    return sizes.every((n) => said.some((list) => list.filter((v) => near(v, n)).length >= sizes.filter((v) => near(v, n)).length))
  })
}
// A new model needs a real object behind it. Every way to add a draft goes through this check; saved models use readDesign.
// text: the person's messages, files: how many of their pictures and drawing pages the agent received, search: whether the agent could open web pages.
// Without search a link proves nothing, so the dimensions must come from the person.
function sourcedDesign(raw, { text = [], files = 0, search = false } = {}) {
  const design = readDesign(raw)
  if (!design) return { missing: 'shape' }
  if (search && design.source) return { design, from: 'page' }
  design.source = ''
  if (dimensionsStated(designDimensions(design), [text].flat())) return { design, from: 'text' }
  if (files > 0 && raw.given === 'file' && /\d/.test(raw.measured)) return { design, from: 'file' }
  return { missing: 'source' }
}
