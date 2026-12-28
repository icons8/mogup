// Dimensions in millimetres. Only the editor normalises size for initial framing.
function productSize(p) {
  if (p.shape === 'folder' && p.open) return [p.size[0] * 2 + p.spine, p.size[1]]
  if (p.shape === 'tote') {
    const [length, width, span] = p.strap
    return [p.size[0], p.size[1] - 29 + (length + width + span * (1 - Math.PI / 2)) / 2]
  }
  if (p.shape === 'keyring') return [p.size[0], p.hole[0] + ({heart: 20.4, soft: 20.2}[p.style] || 15.4) + 21.7]
  if (p.size) return [p.size[0], p.size[1] + (p.lift || p.cord?.rise || 0)]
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
// These two street posters stand behind glass. The city board and the billboards do not.
// The insert of a badge lies under clear plastic. A lanyard has no insert.
const hasBadgeFilm = p => p?.shape === 'badge' && p.style !== 'lanyard', glossyBadge = kind => hasBadgeFilm(products[kind])
const glazedSign = kind => kind === 'cityLight' || kind === 'pillar'
// Follow the exact display outline and keep its UVs as the only picking surface.
// The glass of a laptop lid also covers the black border: group.userData.pane is its outline and height.
function displayGlass(group, thickness) {
  const screen = group.children[0], depth = screen.geometry.parameters.depth, pane = group.userData?.pane
  const cover = new T.Mesh(pane?.geometry || screen.geometry, {slot: 8, side: 0})
  cover.scale.z = thickness / depth
  cover.position.copy(screen.position)
  if (pane) {
    cover.position.y = pane.y
    // Where the picture is on the pane, from its top left corner.
    const [a, b] = [screen, cover].map(m => (m.geometry.computeBoundingBox(), m.geometry.boundingBox.clone().translate(m.position)))
    const w = b.max.x - b.min.x, h = b.max.y - b.min.y
    cover.userData.picture = [(a.min.x - b.min.x) / w, (b.max.y - a.max.y) / h, (a.max.x - b.min.x) / w, (b.max.y - a.min.y) / h]
  }
  cover.position.z += (depth * screen.scale.z + thickness) / 2
  cover.layers.disable(0)
  if (screen.userData.lid) cover.userData.lid = true
  group.add(cover)
}
// The film of a badge ends inside the rounded edge of the insert, so it throws no shadow on the holder.
function badgeFilm(group, k) {
  displayGlass(group, .01 * k)
  group.children.at(-1).scale.x = group.children.at(-1).scale.y = .98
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
  gray: ['Esc', 'micOff:F1', 'mute:F2', 'quiet:F3', 'loud:F4', 'light:F5', 'dim:F6', 'sun:F7', 'screen:F8', 'Home:F9',
    'End:F10', 'PgUp:F11', 'PgDn:F12', 'power:', 'Del>', ...digitKeys, 'Backspace>', 'Tab', ...letterKeys.slice(0, 13),
    'Caps', ...letterKeys.slice(13, 24), 'Enter>', 'Shift', ...letterKeys.slice(24), 'Shift>',
    'Ctrl', 'Fn', 'Start', 'Alt', '', 'Alt', 'menu:', 'openLeft:', 'openUp:', 'openDown:', 'openRight:'],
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
    openUp: 'M-1.5 .7L0 -.7L1.5 .7', openDown: 'M-1.5 -.7L0 .7L1.5 -.7',
    screen: box(-1.9, -1.3, 3.8, 2.3) + 'M-.8 1.7H.8', menu: box(-1.4, -1.4, 2.8, 2.8) + 'M-.7 -.5H.7M-.7 .4H.7',
    power: 'M-.8 -1.1a1.45 1.45 0 1 0 1.6 0M0 -1.7V-.1',
  }
})()
// Paint the picture for one keyboard. Only the browser calls it, the font is the Inter of the editor.
// Light labels on dark keys, dark ones on light keys.
function keyInk(keys) {
  const {r, g, b} = new T.Color(keys)
  return .2126 * r + .7152 * g + .0722 * b > .2 ? '#1d1d1f' : '#ecedef'
}
function paintKeyLegends(legends, ink, width = 3072) {
  if (legends.room) return paintShopRoom(legends)
  const {set, caps, box: [[left, right], [front, rear]]} = legends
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
    if (set === 'gray') {
      if (word) {
        if (keyIcons[name]) keyIcon(name, -.8, -.3)
        else text(name, -1.4, -.3, 2.6, 'center', 500)
        text(word, X - 1.2, Y - 2, 1.7, 'right', 500)
      } else if (word === '') keyIcon(name, 0, 0, .28)
      else if (name && w > 18) name.endsWith('>') ? text(name.slice(0, -1), X - 3, 0, 2.9, 'right', 500) : text(name, 3 - X, 0, 2.9, 'left', 500)
      else if (name) text(name, 0, 0, 2.9, 'center', 500)
      else if (label.length === 2) {
        text(label[0], 0, -2.9, 3.7)
        text(label[1], 0, 2.7, 3.9)
      } else text(label, 0, 0, 4.6)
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
// wedge makes the base thinner to the front by so many mm. With a detailColor of its own only the keys and the trackpad
// take it, the border of the screen, the ports and the feet stay black.
function buildLaptop(p, k, {group, add, solid}, {ink, trim, detail: tone, body}) {
  const detail = p.detailColor ? {...tone, renderSlot: 10} : tone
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
  group.userData.pane = {y: y * k, geometry: deviceScreen(w - 2 * p.glass, h - 2 * p.glass, d, Math.max(p.radius - p.glass, 3), k, true)}
  const [camW, camH, camTop] = p.camera
  const cutout = deviceOutline(camW, camH, p.cameraRadius ?? camH / 2, {soft: false}), cutTop = camTop - p.screenTop
  plate(detail, [[[cutout, 0]]], {end: true}, [0, floor + h - camTop, d / 2 + .05])
  // Over the black border the glass has its own glare, so the cutout catches it only where it covers the picture.
  // That part lies on the whole cutout: side by side with the border the picture would show in the seam.
  if (cutTop > -camH / 2) {
    const below = v => v < cutTop
    const part = cutout.filter(([, v], i) => below(v) || below(cutout.at(i - 1)[1]) || below(cutout[(i + 1) % cutout.length][1]))
    plate({...detail, renderSlot: glassSlot}, [[[part.map(([u, v]) => [u, Math.min(v, cutTop)]), 0]]], {end: true}, [0, floor + h - camTop, d / 2 + .09])
  }
  // The rear edge of the lid reaches into the cut of the base and covers the hinge.
  if (p.lip) solid(2 * cut - 1.4, 1.2, p.lip, 0, floor + .62, p.lip / 2 - d / 2 + .6, .5, trim)
  if (typeof stickerSheet === 'function' && canSticker({kind: p.id})) stickerSheet(group, shell, p.radius * k, .22 * k)
  for (const part of group.children) part.userData.lid = true
  group.userData.hinge = [0, axisY * k, axisZ * k]
  // The closed lid leans to the front together with the top of the base.
  if (p.wedge) group.userData.lean = Math.atan(p.wedge / h) * 180 / Math.PI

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
  const middle = rear + h / 2, deep = 1.3
  // Lower the top of the base to the front. The slope under the sides stays level, the sides in between get thinner.
  const lean = (geo, z) => {
    if (!p.wedge) return geo
    const {position} = geo.attributes, level = p.edge.at(-1)[1]
    for (let i = 0; i < position.count; i++) {
      const part = Math.max(0, Math.min(1, (position.getY(i) / k + z - level) / (H - deep - level)))
      position.setY(i, position.getY(i) - p.wedge * k * part * (.5 + position.getZ(i) / k / h))
    }
    geo.computeVertexNormals()
    return geo
  }
  const lay = (part, mat, z = 0) => {
    const geo = part.build(k)
    geo.rotateX(-Math.PI / 2)
    return add(lean(geo, z), mat, 0, foot + z, middle)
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
  const keys = deviceMesh()
  const bed = p.lightWell ? deviceMesh() : keys
  bed.sweep([[[well, H], [well, H - deep]], [[well, H - deep]]], {end: true})
  if (p.lightWell) lay(bed, trim)
  // keys: another layout, {set of labels, line pitch, height of the top row, rows of key widths}.
  const unit = 19, line = p.keys?.line ?? 18.5, first = p.keys?.top ?? 16.5, left = -7.25 * unit, caps = []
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
  const rows = p.keys?.rows || [[1.5, ...one(13)], [...one(13), 1.5], [1.5, ...one(13)], [1.75, ...one(11), 1.75],
    [2.25, ...one(10), 2.25], [1, 1, 1, 1.25, 5, 1.25, 1]]
  rows.forEach((row, j) => {
    let x = 0
    const shift = j ? (16.5 - first) / 2 : 0
    for (const span of row) {
      cap(x, j, span, j ? 16.5 : first, shift)
      x += span
    }
    // Arrows: half caps, left and right at the bottom, up and down in one column. In another layout left and right are full.
    const side = p.keys ? 0 : -1
    if (j === 5) for (const [i, s] of [[0, side], [1, 1], [1, -1], [2, side]]) cap(x + i, j, 1, s ? 7.8 : 16.5, shift + s * 4.35)
  })
  lay(keys, tone)
  group.userData.legends = keyLegends(k, p.keys?.set || 'aluminum', caps, [0, foot + H - .03, middle])
  lean(group.userData.legends.geometry, H - .03)

  // A fine line around the trackpad.
  const [padW, padH, padTop] = p.trackpad
  const pad = deviceMesh().sweep([[[deviceOutline(padW, padH, 3.5, flat), .03], [deviceOutline(padW - .7, padH - .7, 3.15, flat), .03]]],
    {at: [0, h / 2 - padTop - padH / 2, 0]})
  // Or the whole trackpad in the color of the keys.
  if (p.padFill) lay(deviceMesh().sweep([[[deviceOutline(padW - .7, padH - .7, 3.15, flat), .03]]],
    {end: true, at: [0, h / 2 - padTop - padH / 2, 0]}), tone, H)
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
  // Ports [side, offset from the middle to the front, width, height, height of the center, corner radius] lie on the
  // straight part of the side.
  for (const [side, offset, pw, ph, height = p.portHeight, corner = ph / 2] of p.ports) {
    const mesh = plate(detail, [[[deviceOutline(pw, ph, corner, {soft: false, steps: 5}), 0]]], {end: true},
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
  const black = {...detail, renderSlot: 10}, front = {...detail, renderSlot: glassSlot}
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
  add(deviceMesh().sweep([[[outline(glass), d / 2 - .12], [outline(glass + .1), d / 2 - .03]]], {end: true}).build(k), front, 0, y)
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
  flat('front', front, camW, camH, camX, y - camTop, .05, undefined, 10)
  flat('front', optics, 2 * eye, 2 * eye, camX + eyeX, y - camTop, .09, undefined, 6)
  flat('front', front, eye, eye, camX + eyeX, y - camTop, .12, undefined, 5)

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
// A part of a grid as a mesh of its own. The normals stay those of the whole grid, so no seam shows between two materials.
function gridPart(g, cols, [c0, c1], [r0, r1], map) {
  const c = cols + 1, w = c1 - c0 + 1, points = [], normals = [], coords = [], index = [], {position, normal, uv} = g.attributes
  for (let j = r0; j <= r1; j++) for (let i = c0; i <= c1; i++) {
    const n = j * c + i, at = [position.getX(n), position.getY(n), position.getZ(n)]
    points.push(...at)
    normals.push(normal.getX(n), normal.getY(n), normal.getZ(n))
    coords.push(...(map ? map(at, i, j) : [uv.getX(n), uv.getY(n)]))
    if (i < c1 && j < r1) { const a = (j - r0) * w + i - c0; index.push(a, a + 1, a + w + 1, a, a + w + 1, a + w) }
  }
  return meshOf(1, points, normals, coords, index)
}
// A moulded piece: a flat outline with rounded edges on both faces, as one grid from the middle of the front to the middle of the back.
// {round}: radii of the front and back edge, {draft}: how much the back is narrower, {dome}: how far the front swells.
function mouldedSlab(k, {size: [w, h, d], corner, round: [front, back], draft = 0, dome = 0, opening: [a, b]}) {
  const {PI, sin, cos, hypot} = Math, oval = !corner, turn = 12
  // Clockwise from the top. The corners get all the points, a straight side needs none between its ends.
  const cols = oval ? 96 : 4 * (turn + 1)
  function outline(i, inset) {
    if (oval) {
      const t = 2 * PI * i / cols, n = hypot(sin(t) * h, cos(t) * w)
      return [sin(t) * (w / 2 - inset * h / n), cos(t) * (h / 2 - inset * w / n)]
    }
    const q = Math.floor(i % cols / (turn + 1)), t = PI / 2 * (q + i % (turn + 1) / turn)
    const x = (w / 2 - corner) * (q < 2 ? 1 : -1), y = (h / 2 - corner) * (q === 1 || q === 2 ? -1 : 1)
    const e = Math.max(0, corner - inset), cut = Math.max(0, inset - corner)
    return [x + e * sin(t) - Math.sign(x) * cut, y + e * cos(t) - Math.sign(y) * cut]
  }
  const rows = [0, .35, .7].map((s) => [front, d / 2 - dome * s * s, s])
  for (let i = 0; i <= 6; i++) rows.push([front * (1 - sin(PI * i / 12)), d / 2 - dome - front * (1 - cos(PI * i / 12)), 1])
  const face = 3, side = rows.length
  for (let i = 0; i <= 6; i++) rows.push([draft + back * (1 - cos(PI * i / 12)), back - d / 2 - back * sin(PI * i / 12), 1])
  const reverse = rows.length - 1
  rows.push([draft + back, -d / 2, .5], [draft + back, -d / 2, 0])
  const g = gridMesh(k, cols, rows.length - 1, (u, v, i, j) => {
    const [inset, z, s] = rows[j], [x, y] = outline(i, inset)
    return [s * x, s * y, z]
  }, true)
  const {normal, position} = g.attributes, last = position.count - cols - 1
  for (let i = 0; i <= cols; i++) { normal.setXYZ(i, 0, 0, 1); normal.setXYZ(last + i, 0, 0, -1) }
  return [[0, 0, face], [3, face, reverse], [4, reverse, rows.length - 1]].map(([slot, from, to]) => {
    const part = gridPart(g, cols, [0, cols], [from, to], slot !== 3 && (([x, y]) => [.5 + (slot ? -x : x) / a / k, .5 + y / b / k]))
    part.parameters = {width: a * k, height: b * k, depth: d * k}
    return [slot, part]
  })
}
// A silicone key tag: a flat outline with soft edges, a riveted strap and a split ring in the plane of the tag.
// {round}: radius of the edges, {bricks}: raised blocks [x, y, width, height], {strap}: [half width at the rivet, at the ring, length above the eye].
function softTag(k, p, add, {ink, trim, detail, body, back}) {
  const {PI, sin, cos, hypot, sqrt, min, max} = Math, [w, h, d] = p.size, eye = p.hole[0], r = p.round
  // Tight bends get more points than straight sides, and every sharp corner gets one.
  const at = tracedOutline(p.outline, 1440), fine = Array.from({length: 1440}, (_, i) => at(i / 1440)), reach = [0]
  fine.forEach(([x, y], i) => {
    const [x1, y1] = fine.at(i - 1), [x2, y2] = fine[(i + 1) % 1440], a = [x - x1, y - y1], b = [x2 - x, y2 - y]
    reach.push(reach[i] + hypot(...b) + 5 * Math.abs(Math.atan2(a[0] * b[1] - a[1] * b[0], a[0] * b[0] + a[1] * b[1])))
  })
  const picked = new Set(Array.from({length: 192}, (_, i) => reach.findIndex((v) => v > (i + .5) / 192 * reach[1440]) - 1))
  const points = [...picked].map((i) => fine[i]), cols = points.length
  const inward = points.map(([x, y], i) => {
    const [x1, y1] = points.at(i - 1), [x2, y2] = points[(i + 1) % cols], l1 = hypot(x - x1, y - y1), l2 = hypot(x2 - x, y2 - y)
    const a = [(y - y1) / l1, (x1 - x) / l1], b = [(y2 - y) / l2, (x - x2) / l2], s = 1 / max(.3, 1 + a[0] * b[0] + a[1] * b[1])
    return [s * (a[0] + b[0]), s * (a[1] + b[1])]
  })
  const line = (inset) => points.map(([x, y], i) => [x + inset * inward[i][0], y + inset * inward[i][1]])
  const rows = Array.from({length: 7}, (_, i) => [r * (1 - sin(PI * i / 12)), d / 2 - r * (1 - cos(PI * i / 12))])
  rows.push(...rows.map(([inset, z]) => [inset, -z]).reverse())
  const lines = rows.map(([inset, z]) => line(inset).map((q) => [...q, z]))
  const edge = gridMesh(k, cols, rows.length - 1, (u, v, i, j) => lines[j][i % cols], true), {normal} = edge.attributes
  for (let i = 0; i <= cols; i++) { normal.setXYZ(i, 0, 0, 1); normal.setXYZ(normal.count - 1 - i, 0, 0, -1) }
  add(edge, body)
  const flat = line(r).reverse(), triangles = fillOutline(flat)
  for (const side of [1, -1]) {
    const g = meshOf(k, flat.flatMap((q) => [...q, side * d / 2]), flat.flatMap(() => [0, 0, side]),
      flat.flatMap(([x, y]) => [.5 + side * x / w, y / h]), triangles.flatMap((t) => side > 0 ? t : [...t].reverse()))
    g.parameters = {width: w * k, height: h * k, depth: d * k}
    // The mesh of the artwork is centred like the other tags.
    g.translate(0, -h / 2 * k, 0)
    add(g, side > 0 ? ink : back, 0, h / 2)
  }
  if (p.bricks) {
    const at = [], normals = [], index = [], high = .45, slope = .25
    for (const [x, y, bw, bh] of p.bricks) {
      const corner = (i, s) => [x + (i === 1 || i === 2 ? bw - s : s), y + (i > 1 ? bh - s : s), d / 2 + (s ? high : 0)]
      const quad = (list, n) => { const f = at.length / 3; for (const q of list) { at.push(...q); normals.push(...n) } index.push(f, f + 1, f + 2, f, f + 2, f + 3) }
      quad([0, 1, 2, 3].map((i) => corner(i, slope)), [0, 0, 1])
      for (let i = 0; i < 4; i++) {
        const j = (i + 1) % 4, l = hypot(high, slope), n = [[0, -1], [1, 0], [0, 1], [-1, 0]][i]
        quad([corner(i, 0), corner(j, 0), corner(j, slope), corner(i, slope)], [n[0] * high / l, n[1] * high / l, slope / l])
      }
    }
    add(meshOf(k, at, normals, at.flatMap((_, i) => i % 3 ? [] : [0, 0]), index), body)
  }
  // The strap goes up the front, over the ring and down the back.
  const [low, high, rise] = p.strap, t = .8, bend = d / 2 + t / 2, end = 3.4, straight = rise + end, total = 2 * straight + PI * bend
  const stops = [0, .04, .15, .35, .65, 1].map((v) => v * low)
  stops.push(low * 1.8, straight)
  for (let i = 1; i <= 5; i++) stops.push(straight + PI * bend * i / 10)
  const path = [...stops, ...stops.slice(0, -1).map((s) => total - s).reverse()]
  add(gridMesh(k, 12, path.length - 1, (u, v, i, j) => {
    const s = path[j], near = min(s, total - s), a = min(PI, max(0, (s - straight) / bend)), over = s > straight + PI * bend ? s - straight - PI * bend : 0
    const y = eye - end + min(s, straight) + bend * sin(a) - over, half = min(low + (high - low) * min(1, near / rise), sqrt(max(1e-4, low ** 2 - max(0, low - near) ** 2)))
    const c = [[1, .5], [1, 1], [.5, 1], [-.5, 1], [-1, 1], [-1, .5], [-1, -.5], [-1, -1], [-.5, -1], [.5, -1], [1, -1], [1, -.5]][i % 12]
    const x = -c[0] * (Math.abs(c[0]) === 1 && Math.abs(c[1]) === 1 ? half - min(.2, half / 2) : half), out = bend + c[1] * (Math.abs(c[0]) === 1 && Math.abs(c[1]) < 1 ? .5 : 1) * t / 2
    return [x, y + (out - bend) * sin(a), out * cos(a)]
  }, true), detail)
  for (const side of [1, -1]) {
    const rivet = new T.LatheGeometry([[2.1, 0], [2.1, .2], [2, .38], [1.8, .45], [1.2, .45], [1, .3], [0, .3]].map(([x, y]) => new T.Vector2(x * k, y * k)), 32)
    rivet.rotateX(side * PI / 2)
    add(rivet, detail, 0, eye, side * (bend + t / 2 - .02))
  }
  const wire = .75, R = 15.8 - wire, centre = eye + rise + bend - t / 2 - wire + R
  add(gridMesh(k, 10, 144, (u, v, i, j) => {
    const a = PI * (3.82 * j / 144 + .59), q = -2 * PI * (i % 10) / 10, n = R + wire * cos(q)
    return [n * cos(a), centre + n * sin(a), (j / 144 - .5) * 2.4 + wire * sin(q)]
  }, true), trim)
}
// A laminated tube that stands on its cap: round at the shoulder, flat at the crimp. The perimeter stays that of the sleeve.
function creamTube(k, p, add, turn, {ink, trim, body}) {
  const {PI, sin, cos, sqrt, hypot} = Math, [, H] = p.size, {diameter, foot, crimp, print: [lo, hi]} = p.tube, cols = 96, length = PI * diameter
  const around = (a, b) => PI * (3 * (a + b) - sqrt((3 * a + b) * (a + 3 * b)))
  const end = H - crimp, rows = [foot, foot + 2, lo], thin = .55
  for (let i = 1; i < 14; i++) rows.push(lo + (hi - lo) * i / 14)
  rows.push(hi, (hi + end) / 2, end)
  const section = rows.map((y) => {
    const s = (y - foot) / (end - foot), b = thin + (diameter / 2 - thin) * (1 - s ** 1.25)
    let low = b, high = length / 4 + 1
    for (let i = 0; i < 30; i++) { const a = (low + high) / 2; if (around(a, b) < length) low = a; else high = a }
    const line = [0]
    const at = (i) => { const t = 2 * PI * i / cols - PI; return [low * sin(t), y, b * cos(t)] }
    for (let i = 1; i <= cols; i++) { const [x, , z] = at(i), [x0, , z0] = at(i - 1); line.push(line[i - 1] + hypot(x - x0, z - z0)) }
    return {at, line, a: low}
  })
  const g = gridMesh(k, cols, rows.length - 1, (u, v, i, j) => section[j].at(i % cols), true), n = cols / 4, [first, last] = [2, rows.length - 3]
  const front = gridPart(g, cols, [n, 3 * n], [first, last], (q, i, j) => {
    const {line} = section[j]
    return [(line[i] - line[n]) / (line[3 * n] - line[n]), (rows[j] - lo) / (hi - lo)]
  })
  front.parameters = {width: length / 2 * k, height: (hi - lo) * k, depth: diameter * k}
  front.translate(0, -(lo + hi) / 2 * k, 0)
  add(front, ink, 0, (lo + hi) / 2)
  const rest = (c, r) => add(gridPart(g, cols, c, r), body)
  rest([0, cols], [0, first]); rest([0, n], [first, last]); rest([3 * n, cols], [first, last]); rest([0, cols], [last, rows.length - 1])
  // Fine upright ribs of the hot crimp.
  const ribs = 44, half = 4 * ribs, wide = section.at(-1).a, shut = [[end, 1], [H - .25, 1], [H, .6], [H, 0]]
  add(gridMesh(k, 2 * half, shut.length - 1, (u, v, i, j) => {
    const side = i % (2 * half) < half ? -1 : 1, t = i % half / half, [y, s] = shut[j], edge = Math.min(1, 20 * Math.min(t, 1 - t))
    return [side * wide * (2 * t - 1), y, side * s * (thin * edge + (j ? .12 * edge * cos(2 * PI * ribs * t) : 0))]
  }, true), body)
  turn(p.tube.cap, trim)
}
// A silicone sleeve of an earbud case: rounded all over, with the groove where its lid opens, a loop and a snap hook.
function budsSleeve(k, p, add, {ink, trim, body, back}) {
  const {PI, sin, cos, max} = Math, [w, h, d] = p.size, {round: [across, deep], corner, seam} = p.sleeve, turn = 14, cols = 4 * (turn + 1)
  const arc = Array.from({length: 17}, (_, i) => PI * i / 32), [a, b] = p.opening, lo = p.printY - b / 2, hi = p.printY + b / 2
  const rows = [[0, across, deep, 0], ...arc.map((t) => [across * (1 - cos(t)), across * (1 - sin(t)), deep * (1 - sin(t)), 1]), [lo, 0, 0, 1], [hi, 0, 0, 1]]
  rows.push(...[[-.45, 0], [-.3, .15], [-.22, .7], [.22, .7], [.3, .15], [.45, 0]].map(([y, s]) => [seam + y, s, s, 1]))
  rows.push(...arc.map((t) => [h - across * (1 - sin(t)), across * (1 - cos(t)), deep * (1 - cos(t)), 1]), [h, across, deep, 0])
  const g = gridMesh(k, cols, rows.length - 1, (u, v, i, j) => {
    const [y, iw, id, s] = rows[j], q = Math.floor(i % cols / (turn + 1)), t = PI / 2 * (q - 2 + i % (turn + 1) / turn)
    const W = w / 2 - iw, D = d / 2 - id, r = max(.4, corner - Math.min(iw, id))
    return [s * ((q > 1 ? 1 : -1) * (W - r) + r * sin(t)), y, s * ((q === 1 || q === 2 ? 1 : -1) * (D - r) + r * cos(t))]
  }, true), {normal} = g.attributes
  for (let i = 0; i <= cols; i++) { normal.setXYZ(i, 0, -1, 0); normal.setXYZ(normal.count - 1 - i, 0, 1, 0) }
  const c = 2 * turn + 1, end = rows.length - 1, r = arc.length + 1
  for (const [side, from, mat] of [[1, c, ink], [-1, cols - 1, back]]) {
    const face = gridPart(g, cols, [from, from + 1], [r, r + 1], ([x, y]) => [.5 + side * x / a / k, .5 + (y / k - p.printY) / b])
    face.parameters = {width: a * k, height: b * k, depth: d * k}
    face.translate(0, -p.printY * k, 0)
    add(face, mat, 0, p.printY)
  }
  const rest = (c, r) => add(gridPart(g, cols, c, r), body)
  rest([0, cols], [0, r]); rest([0, c], [r, r + 1]); rest([c + 1, cols - 1], [r, r + 1]); rest([0, cols], [r + 1, end])
  const [x, y] = p.loop.at, {radius, thick} = p.loop, [cw, ch, wire] = p.hook, turned = p.loop.turn * PI / 180
  const eye = add(new T.TorusGeometry(radius * k, thick * k, 12, 40), body, x, y)
  eye.scale.z = 1.25
  // The hook hangs in the loop by its narrow end.
  const s = cw / 2 - wire / 2, top = y + radius - thick - wire / 2 - .1, foot = top - ch + wire, n = s * .62
  const path = [[0, top], [n * .75, top - n * .3], [n * 1.02, top - n], [s * .86, (top + foot) / 2], [s, foot + s], [s * .72, foot + s * .3], [0, foot],
    [-s * .72, foot + s * .3], [-s, foot + s], [-s * .86, (top + foot) / 2], [-n * 1.02, top - n], [-n * .75, top - n * .3]]
  // It leans out until its foot stands on the ground.
  const lean = p.loop.lean * PI / 180
  add(sweep(k, {path: path.map(([q, y]) => [x + q * cos(turned) * cos(lean) - (top - y) * sin(lean), top - (top - y) * cos(lean) - q * cos(turned) * sin(lean), q * sin(turned)]), section: [wire / 2], closed: true, sides: 14, steps: 6}), trim)
}
// The head of a lotion pump: a ribbed skirt and a lever that narrows into the spout. Heights are counted from the foot of the skirt.
// The turned part between them is the profile of the cap.
function pumpHead(k, {skirt: [R, ribbed, ribs], lever, spout}, H, add, {trim, detail}) {
  const {PI, sin, cos, sign, abs} = Math, cols = 4 * ribs
  add(gridMesh(k, cols, 5, (u, v, i, j) => {
    const [r, y] = [[R - .5, 0], [R - .1, .15], [R, .5], [R, ribbed - .5], [R - .1, ribbed - .1], [R - .6, ribbed]][j], a = 2 * PI * u
    const n = r - (j > 1 && j < 4 ? [0, .12, .24, .12][i % 4] : .12)
    return [n * sin(a), H + y, n * cos(a)]
  }, true), trim)
  // Stations of the lever: [distance from the axis, half width, underside, top].
  const power = (v) => sign(v) * abs(v) ** (2 / 3)
  const g = gridMesh(k, 28, lever.length - 1, (u, v, i, j) => {
    const [s, w, low, high] = lever[j], a = 2 * PI * (i % 28) / 28
    return [-s, H + (low + high) / 2 + (high - low) / 2 * power(sin(a)), w * power(cos(a))]
  }, true), {normal} = g.attributes
  for (let i = 0; i <= 28; i++) { normal.setXYZ(i, 1, 0, 0); normal.setXYZ(normal.count - 1 - i, -1, 0, 0) }
  add(g, trim)
  const [x, y, wide, high] = spout
  add(new T.RoundedBoxGeometry(.3 * k, high * k, wide * k, 2, .12 * k), detail, -x, H + y)
}
// The soft and translucent products. Print faces take slot 0, the rest of the translucent body slot 3 and a printed back slot 4.
function softProduct(p, k, add, turn, mats) {
  const {ink, trim, body, back} = mats
  if (p.shape === 'keyring') return softTag(k, p, add, mats)
  if (p.shape === 'tube') return creamTube(k, p, add, turn, mats)
  if (p.shape === 'sleeve') return budsSleeve(k, p, add, mats)
  if (p.shape === 'band') {
    const [, h, t] = p.size, R = p.size[0] / 2, [lo, hi] = p.print, r = Math.min(lo, t / 2), {PI, sin, cos} = Math
    const arc = (x, y, from) => [0, 1, 2, 3, 4, 5].map((i) => { const a = from + PI * i / 10; return [x + r * cos(a), y + r * sin(a)] })
    turn([[R, lo], [R, hi]], ink, 144)
    turn([...arc(R - r, h - r, 0), ...arc(R - t + r, h - r, PI / 2)], body, 144).geometry.normalizeNormals()
    turn([...arc(R - t + r, r, PI), ...arc(R - r, r, 1.5 * PI)], body, 144).geometry.normalizeNormals()
    // The second print runs round the inside. Its middle is seen through the band from the front.
    const inside = new T.LatheGeometry([[R - t, h - r], [R - t, r]].map(([x, y]) => new T.Vector2(x * k, y * k)), 144), {uv} = inside.attributes
    for (let i = 0; i < uv.count; i++) uv.setXY(i, 1 - uv.getX(i), 1 - uv.getY(i))
    return add(inside, back)
  }
  const [w, h, d] = p.size, stick = p.stick, out = stick?.out || 0
  for (const [slot, g] of mouldedSlab(k, {...p, size: [w, h - out, d]})) add(g, {slot, side: 0}, 0, (h + out) / 2)
  if (stick) {
    const length = out + stick.inside, r = stick.width / 2, {PI, sin, cos} = Math, arc = [0, 1, 2, 3, 4].map((i) => PI * i / 8)
    turn([[0, 0], ...arc.map((a) => [r - .5 + .5 * sin(a), .5 - .5 * cos(a)]), [r, length - .5], [0, length]], trim, 32)
  }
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
function flaskLid({add, turn}, {cap, dome, button}, H, k, {trim, detail, body}, lid) {
  const {PI, sin, cos} = Math
  const arc = (r, y, n, from, to, steps) => Array.from({length: steps + 1}, (_, i) => {
    const a = PI / 180 * (from + (to - from) * i / steps)
    return [r + n * cos(a), y + n * sin(a)]
  })
  const outside = cap.profile.map(([r, y]) => [r, H + y]), mat = cap.slot === 'body' ? body : trim
  if (lid) {
    const points = [...lidInside(lid, H, outside[0][1]), ...outside.slice(1)], thread = lid.plug && threadOf(lid, H)
    if (thread) {
      const rows = threadRows(points, thread)
      cutThread(turn(rows.points, mat).geometry, rows, thread, k)
    } else turn(points, mat)
  } else turn(outside, mat)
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
function dropper(turn, {skirt, bulb, tube, collar, ribs}, {radius, height}, rim, rubber, glass, lid) {
  const [low, high] = skirt, bevel = .6, top = rim + height
  const arc = (r, y, size, from, to, n) => Array.from({length: n + 1}, (_, i) => {
    const a = Math.PI / 180 * (from + (to - from) * i / n)
    return [r + size * Math.cos(a), y + size * Math.sin(a)]
  })
  const inner = tube[0] + .4, foot = collar ? low + collar[1] : low
  // Off the bottle the closure is hollow, and the tube goes up to its ceiling.
  const room = lid && lidInside(lid, rim, low), start = room ? [lid.hollow[0] + .2, foot] : [inner, foot]
  if (collar) turn([...(room || [[inner, low]]), ...arc(collar[0] - .4, low + .4, .4, -90, 0, 3), ...arc(collar[0] - .4, foot - .4, .4, 0, 90, 3), [radius - .3, foot]], rubber)
  const side = turn([...(room && !collar ? room : [start]), ...arc(radius - .4, foot + .4, .4, -90, 0, 2), [radius, high - bevel]], rubber, ribs ? ribs * 4 : 96)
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
    [nose + (r - nose) * .8, tip + taper * .85], [r, tip + taper], [r, lid ? rim + lid.hollow[1] : low + 1]], glass, 48)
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
// Stationery folded from sheets. Each function draws with the tools of foldedPack and returns the surface of the print.
// One half of a leaf of an open booklet: its middle line from the fold to the free edge, by the length of the paper.
function bookletLeaf({ opening: [a], bend: { leaves, pitch, arch, peak }, board }, i) {
  const { hypot, exp, min } = Math, half = a / 2, part = (i / (leaves - 1)) ** 1.2
  const height = x => { const q = x / half / peak; return board / 2 + i * pitch + arch * part * q * exp(1 - q) }
  // Every leaf keeps its width, so the upper ones end a little earlier.
  const n = 80, sums = [0], step = half / n
  for (let j = 1; j <= n; j++) sums.push(sums[j - 1] + hypot(step, height(j * step) - height((j - 1) * step)))
  const place = s => {
    let j = 1
    while (j < n && sums[j] < s) j++
    const x = (j - 1 + min(1, (s - sums[j - 1]) / (sums[j] - sums[j - 1]))) * step
    return [x, height(x)]
  }
  const length = x => { const j = min(n - 1, Math.floor(x / step)); return sums[j] + (sums[j + 1] - sums[j]) * (x / step - j) }
  const slope = x => { const q = x / half / peak; return Math.atan(arch * part * (1 - q) * exp(1 - q) / half / peak) }
  return { place, length, slope }
}
// The outline of a sticker: a circle, or a rectangle with corners of p.radius.
const roundSticker = ({ cut, opening: [w, h], radius = Math.min(w, h) / 2 }) => !cut && w === h && radius >= w / 2
// Other shapes in p.cut, counter-clockwise from the middle. {oval}, {petals: [count, radius of a petal]},
// {teeth: [count, depth]} or {wave: height}: straight sides, the top and the bottom rise in the middle.
function stickerOutline({ cut: { oval, petals, teeth, wave }, opening: [w, h] }) {
  const { PI, cos, sin, sqrt } = Math, ring = (n, reach) => Array.from({ length: n }, (_, i) => {
    const a = 2 * PI * i / n, r = reach ? reach(a, i) : 1
    return reach ? [r * cos(a), r * sin(a)] : [w / 2 * cos(a), h / 2 * sin(a)]
  })
  if (oval) return ring(88)
  if (teeth) return ring(teeth[0] * 2, (a, i) => w / 2 - i % 2 * teeth[1])
  if (petals) {
    // Points of a petal sit evenly on its own arc, and one of them is the notch.
    const [count, r] = petals, c = w / 2 - r, half = PI / count, notch = c * cos(half) + sqrt(r * r - (c * sin(half)) ** 2)
    const open = Math.atan2(notch * sin(half), notch * cos(half) - c), steps = Math.max(16, Math.ceil(160 / count))
    return Array.from({ length: count * steps }, (_, i) => {
      const a = 2 * half * Math.floor(i / steps), b = a + open * (2 * (i % steps) / steps - 1)
      return [c * cos(a) + r * cos(b), c * sin(a) + r * sin(b)]
    })
  }
  const edge = Array.from({ length: 33 }, (_, i) => [w * (i / 32 - .5), wave * cos(PI * (i / 32 - .5)) ** 2 + h / 2 - wave])
  return [...edge.map(([x, y]) => [x, -y]), ...edge.reverse()]
}
// How far a sticker reaches from its middle in the direction of the peel.
const stickerReach = (p, [ax, ay]) => {
  if (p.cut) return Math.max(...stickerOutline(p).map(([x, y]) => ax * x + ay * y))
  const { opening: [w, h], radius = Math.min(w, h) / 2 } = p
  return (w / 2 - radius) * ax + (h / 2 - radius) * ay + radius
}
// Any outline cut into strips across the peel. Each piece is [t, its two ends, next t, its two ends]. The strips are
// narrow only where the paper can bend, so the flat part costs nothing.
function stickerStrips(outline, radius, start) {
  const all = [...new Set(outline.map(q => q[0]))], high = Math.max(...all), steps = Math.ceil((high - start) / radius * 7)
  const bends = Array.from({ length: steps }, (_, i) => start + (high - start) * i / steps)
  const rows = [...all, ...bends.filter(t => all.every(q => Math.abs(q - t) > .05))].sort((a, b) => a - b)
  return rows.slice(1).flatMap((B, i) => {
    const A = rows[i], mid = (A + B) / 2
    const cuts = outline.flatMap(([t1, s1], j) => {
      const [t2, s2] = outline[(j + 1) % outline.length], at = t => s1 + (s2 - s1) * (t - t1) / (t2 - t1)
      return (t1 - mid) * (t2 - mid) < 0 ? [[at(A), at(B)]] : []
    }).sort((q, s) => q[0] + q[1] - s[0] - s[1])
    return cuts.flatMap((q, j) => j % 2 ? [[A, cuts[j - 1][0], q[0], B, cuts[j - 1][1], q[1]]] : [])
  })
}
// Straight lines across the peel of a rectangular sticker: how far along the peel, where the line starts and ends.
function stickerLines({ opening: [w, h], radius, peel }, [ax, ay]) {
  const outline = [[1, 1], [-1, 1], [-1, -1], [1, -1]].flatMap(([x, y], i) => Array.from({ length: radius ? 11 : 1 }, (_, j) => {
    const a = Math.PI / 2 * (i + j / 10)
    return [x * (w / 2 - radius) + radius * Math.cos(a), y * (h / 2 - radius) + radius * Math.sin(a)]
  })).map(([x, y]) => [ax * x + ay * y, ay * x - ax * y])
  const all = outline.map(q => q[0]), low = Math.min(...all), long = Math.max(...all) - low
  const steps = Math.min(400, Math.max(96, Math.ceil(long / peel.radius * 5)))
  const rows = [...all, ...Array.from({ length: steps + 1 }, (_, i) => low + long * i / steps)].sort((a, b) => a - b)
    .filter((t, i, list) => !i || t - list[i - 1] > long * 1e-6)
  return rows.map(t => {
    const ends = outline.flatMap(([t1, s1], i) => {
      const [t2, s2] = outline[(i + 1) % outline.length]
      return Math.abs(t2 - t1) > 1e-9 && (t1 - t) * (t2 - t) <= long * long * 1e-14 ? [s1 + (s2 - s1) * Math.min(1, Math.max(0, (t - t1) / (t2 - t1)))] : []
    })
    return [t, Math.min(...ends), Math.max(...ends)]
  })
}
// Bags of film and foil. One block: each entry is a style of foldedShapes.
// A turned part around the Y axis from [radius, height] pairs, from the outside up to the middle. A repeated pair is a sharp edge.
const spunPart = (k, profile, y = 0, cols = 40) => gridMesh(k, cols, profile.length - 1, (u, v, i, j) => {
  const a = 2 * Math.PI * (i % cols) / cols, [r, h] = profile[j]
  return [r * Math.cos(a), y + h, -r * Math.sin(a)]
}, true)
// Reads a list of numbers at t in 0..1, so the lines of a grid fall on the creases.
const alongList = (list, t) => {
  const q = t * (list.length - 1), i = Math.min(list.length - 2, Math.floor(q + 1e-9))
  return list[i] + (list[i + 1] - list[i]) * (q - i)
}
// A block with soft edges, {n} points around and {m} from the bottom to the top. A smaller power gives sharper edges.
const softBlock = (k, n, m, [cx, cy, cz], [rx, ry, rz], pow = .45) => gridMesh(k, n, m, (u, v) => {
  const t = 2 * Math.PI * u, f = Math.PI * (v - .5), bend = q => Math.sign(q) * Math.abs(q) ** pow
  return [cx + rx * bend(Math.cos(f)) * bend(Math.cos(t)), cy + ry * bend(Math.sin(f)), cz - rz * bend(Math.cos(f)) * bend(Math.sin(t))]
}, true)
const flexiblePacks = {
  // A flat bottom bag: four panels welded along four standing seams, side gussets that fold in towards the zip, a flat base.
  // `ridges` are pressed lines across the bag [height on the film, depth, half width]. A valve and a swing tag are optional.
  flatBag(p, { ink, back, body, trim, detail, r, grid, board, unit, cross, move, smooth, add, k }) {
    const { sin, cos, PI, sqrt, abs, exp, min, max, sign, hypot } = Math
    // With a tag the page is wider than the bag: the front is in its middle and the card of the tag in the left margin.
    const [a, b] = p.opening, { seal, neck, puff, crumple, wave } = p.film, half = (p.film.wide || a) / 2, billow = half - seal
    const base = p.film.deep / 2
    const taper = s => r + (base - r) * max(0, 1 - (max(0, s) / neck) ** 1.6)
    const deep = s => [-9, -6, -3, 0, 3, 6, 9].reduce((sum, d) => sum + taper(s + d) / 7, 0)
    const tall = [r]
    for (let s = 1; s <= b; s++) tall.push(tall[s - 1] + sqrt(1 - (deep(s) - deep(s - 1)) ** 2))
    const height = s => { const i = min(b - 1, Math.floor(s)); return tall[i] + (tall[i + 1] - tall[i]) * (s - i) }
    // The whole top is one stiff sheet: both films wave together above the zip.
    const bend = (x, s) => wave * smooth((s - neck) / 26) * (sin(x / 15 + .7) + .5 * sin(x / 7.5 + s / 16))
    const relief = (x, s, side) => {
      const q = abs(x), inside = smooth((billow - q) / 1.4) * smooth((s - seal) / 1.4) * smooth((p.ridges[0][0] - s) / 2)
      const soft = smooth((billow - q) / 13) * smooth((s - seal) / 20) * smooth((neck + 6 - s) / 22)
      const belly = max(0, 1 - (q / billow) ** 4) * smooth((s - seal) / 38) * smooth((neck - s) / 60)
      const dents = .9 * sin(x / 12 + s / 30 + side) * sin(s / 17 - x / 38 + 2 * side) + .45 * sin((x + .7 * s) / 8 + 2 * side) * sin(s / 24 + 1)
      const folds = .6 * sin(x / 4.6 + .8 * sin(x / 13)) * exp(-(((neck - s - 9) / 11) ** 2)) + .4 * sin(s / 5 + sign(x)) * exp(-(((billow - q - 7) / 6) ** 2))
      const lines = p.ridges.reduce((sum, [at, high, wide]) => sum + high * exp(-(((s - at) / wide) ** 2)), 0)
      return .8 * inside + puff * belly + crumple * soft * (dents + folds) + lines * smooth((half - q) / 1.5)
    }
    const film = (x, s, side) => [side * x, height(s), side * (deep(s) + r + relief(x, s, side)) + bend(side * x, s)]
    const [low, high] = p.corners, corner = (q, R) => q < R ? R - sqrt(max(0, R * R - (R - q) ** 2)) : 0
    // At the rounded top corners the whole row draws in a little, at the bottom ones only the seam does.
    const cut = (x, s) => {
      const q = abs(x), foot = q > billow ? billow + (q - billow) * (1 - min(.94, corner(s, low) / seal)) : q, calm = billow * .5
      return foot < calm ? x : sign(x) * (calm + (foot - calm) * (half - corner(b - s, high) - calm) / (half - calm))
    }
    const columns = [...Array.from({ length: 11 }, (_, i) => (billow - 1.4) * i / 10), ...[0, .3, .65, 1].map(t => billow + seal * t)]
    const across = [...columns.slice(1).map(x => -x).reverse(), ...columns]
    const rows = [...[0, .03, .12, .28, .5, .75, 1].map(t => low * t), seal, seal + 1.4,
      ...Array.from({ length: 28 }, (_, i) => seal + 1.4 + (p.ridges[0][0] - seal - 4) * (i + 1) / 28),
      ...p.ridges.flatMap(([at, , wide]) => [-1.7, -.8, 0, .8, 1.7].map(t => at + t * wide)),
      ...[.93, .7, .45, .24, .1, .025, 0].map(t => b - high * t)]
      .sort((q, s) => q - s).filter((s, i, all) => !i || s - all[i - 1] > .02)
    const none = () => [0, 0], stand = seal * .35
    for (const side of [1, -1]) {
      grid(side > 0 ? ink : back, across.length - 1, rows.length - 1, ...[film, (x, s) => [x / a + .5, s / b]].map(place => (u, v) => {
        const s = alongList(rows, v)
        return place(cut(alongList(across, u), s), s, side)
      }))
      const inner = (x, s) => [x, height(s), side * (deep(s) - r) + bend(x, s)]
      for (const edge of [1, -1]) {
        // The inner side of the standing seam and its cut edge.
        const turn = side * edge
        grid(body, 1, rows.length - 1, (u, v) => {
          const s = alongList(rows, v)
          return inner(edge * cut(billow + seal * (turn > 0 ? 1 - u : u), s), s)
        }, none)
        grid(body, rows.length - 1, 3, (u, w) => {
          const s = alongList(rows, edge > 0 ? u : 1 - u), t = PI * (w - .5), x = edge * cut(half, s)
          const up = max(0, 1 - (b - s) / high) - max(0, 1 - s / low)
          return [x + edge * r * cos(t) * sqrt(1 - up * up), height(s) + r * cos(t) * up, side * deep(s) + r * sin(t) + bend(x, s)]
        }, none)
      }
      for (const [s, up] of [[b, 1], [0, -1]]) grid(body, across.length - 1, 3, (u, w) => {
        const x = cut(alongList(across, u), s), t = PI * (w - .5) * up
        return [x, height(s) + up * r * cos(t), side * deep(s) - r * sin(t) + bend(x, s)]
      }, none)
      // The seam under the base.
      grid(body, 8, 1, (u, v) => { const x = side * billow * (1 - 2 * u); return inner(x, stand * v) }, none)
    }
    // A side panel keeps its width: where the bag gets thinner, the panel folds in along its middle.
    const side = s => max(0, deep(s) - r), wide = side(0)
    const steps = [stand, ...Array.from({ length: 30 }, (_, i) => stand + (neck + 12 - stand) * (i + 1) / 30)]
    for (const edge of [1, -1]) grid(body, 14, steps.length - 1, (u, v) => {
      const s = alongList(steps, v), e = 1 - 2 * u, z = side(s), tuck = min(billow - 4, sqrt(max(0, wide * wide - z * z)))
      const fold = 1 - (sqrt(e * e + .006) - .0775) / .9255, belly = smooth(s / 40) * (1 - e * e) * smooth((neck - s) / 50)
      const x = billow - tuck * fold + crumple * belly * (.9 * sin(s / 13 + 3 * e + edge) + .5 * sin(s / 7 - 4 * e)) + .3
      return [edge * x, height(s), edge * e * z + bend(edge * x, s)]
    }, none)
    grid(body, 12, 6, (u, v) => {
      const x = 2 * u - 1, z = 2 * v - 1
      return [(billow + .6) * x, height(stand) + .8 * (1 - x * x) * (1 - z * z), side(stand) * z]
    }, none)
    if (p.valve) {
      // A one-way valve behind the film: a raised disc with a rim and the marks of its holes. The artwork goes over it.
      const { at, radius } = p.valve, over = [[0, .55], [.62, .55], [.78, .6], [.86, 1.15], [.93, 1.15], [1, .5], [1.1, -.35]]
      const point = (u, v) => {
        const i = min(over.length - 2, Math.floor(v * (over.length - 1))), t = v * (over.length - 1) - i, turn = -2 * PI * u
        const [R, up] = over[i].map((q, j) => q + (over[i + 1][j] - q) * t), x = R * radius * cos(turn), s = at + R * radius * sin(turn), q = film(x, s, 1)
        return [q[0], q[1], q[2] + up]
      }
      grid(ink, 40, over.length - 1, point, (u, v) => { const q = v * (over.length - 1), i = min(over.length - 2, Math.floor(q)), R = (over[i][0] + (over[i + 1][0] - over[i][0]) * (q - i)) * radius
        return [R * cos(2 * PI * u) / a + .5, (at - R * sin(2 * PI * u)) / b] })
      for (let i = 0; i < 6; i++) {
        const t = PI * (i / 3 + 1 / 6), q = film(radius * .5 * cos(t), at + radius * .5 * sin(t), 1)
        add(softBlock(k, 8, 6, [q[0], q[1], q[2] + .6], [.65, .65, .4], .9), body)
      }
    }
    if (p.tag) {
      // Two cards on one eyelet. They rest on the bag, so their plane leans on the fullest part of it.
      const { at: [x0, s0], turn, label, badge, eyelet } = p.tag, pin = film(x0, s0, 1)
      let lean = 0
      for (let s = s0 - 8; s > s0 - label[1]; s -= 4) for (const x of [-half + 1, x0, x0 + 8]) {
        const q = film(x, s, 1)
        lean = max(lean, (q[2] - pin[2] + .3) / (pin[1] - q[1]))
      }
      const down = unit([0, -1, lean]), plane = unit(cross([1, 0, 0], move([0, 0, 0], [down, -1])))
      const frame = (off, angle) => {
        const c = cos(angle), s = sin(angle), up = move([0, 0, 0], [down, -1])
        return [move(pin, [plane, off]), move([0, 0, 0], [[1, 0, 0], c], [up, s]), move([0, 0, 0], [[1, 0, 0], -s], [up, c])]
      }
      const hole = Array.from({ length: 20 }, (_, i) => -2 * PI * i / 20).map(t => [eyelet * cos(t), eyelet * sin(t)])
      const card = ([w, h, R, x, y]) => [[w - R, R - h, -1], [w - R, -R, 0], [R, -R, 1], [R, R - h, 2]].flatMap(([X, Y, q]) =>
        Array.from({ length: 5 }, (_, i) => PI / 2 * (q + i / 4)).map(t => [X + x + R * cos(t), Y + y + R * sin(t)]))
      const [w, h, , x, y] = label
      board(card(label), frame(r + .5, turn), { mat: ink, hole, map: (X, Y) => [(X - x - w / 2) / a + (.5 - half / a) / 2, (Y - y + h / 2) / b + .5] })
      board(badge.outline, frame(3 * r + .7, badge.turn), { mat: trim, hole, map: none })
      const [o, right, up] = frame(4 * r + .75, 0)
      add(gridMesh(k, 24, 8, (u, v) => {
        const t = 2 * PI * u, q = 2 * PI * v, R = eyelet + .5 + .9 * cos(q)
        return move(o, [right, R * cos(t)], [up, R * sin(t)], [plane, .5 * sin(q)])
      }, true, true), detail)
    }
    return (u, v) => film(max(-half, min(half, a * (u - .5))), b * v, 1)
  },
  // A flat bag of clear film: two sheets welded along three sides, a ribbed track and a slider that runs along it.
  sliderBag(p, { ink, back, body, trim, r, grid, smooth, add, rod, k }) {
    const { sin, cos, PI, sqrt, abs, max, exp, hypot } = Math, [W, H, D] = p.size, [a, b] = p.opening
    const { at, high, pitch, slider } = p.track, weld = p.weld / 2, w = W / 2 - weld, low = weld, R = p.corner, puff = D / 2 - r - .6 * p.sway
    const reach = y => { const q = max(0, R - (y - low)); return w - R + sqrt(max(0, R * R - q * q)) }
    // Both sheets hang together: a soft film never stands as a flat plate, its welds and its top edge wave with it.
    const bend = (x, y) => p.sway * (sin(x / 27 + .7) * (.25 + .75 * y / H) + .5 * x / w * sin(y / 24 + .4))
    // Soft creases [side, from x, y, to x, y, depth, half width]: a rounded fold that starts at a weld and fades out.
    const crease = (x, y, side) => p.creases.reduce((sum, [face, x0, y0, x1, y1, deep, wide]) => {
      if (face !== side) return sum
      const X = x1 - x0, Y = y1 - y0, long = hypot(X, Y), t = ((x - x0) * X + (y - y0) * Y) / long ** 2, d = ((x - x0) * Y - (y - y0) * X) / long / wide
      return sum + deep * smooth(t / .15 + .4) * smooth((1 - t) / .6) * (exp(-d * d) - .6 * exp(-((d - 1.9) ** 2)))
    }, 0)
    // The film stands off a little in the middle, comes together at the welds and stays almost flat at the track.
    const sheet = (x, y, side) => {
      const f = max(0, 1 - abs(x / w) ** 3) * smooth((y - low) / 34) * (1 - .85 * smooth((y - at + 38) / 32))
      const wave = .75 * sin(x / 21 + side) * sin(y / 27 + 1.4 * side) + .4 * sin((x - .6 * y) / 11 + side) * sin(y / 38)
      const near = smooth((w - abs(x)) / 9) * smooth((y - low) / 9) * smooth((at - high - y) / 9)
      return side * (r + .2 + f * (puff - .9 + wave) + near * crease(x, y, side)) + bend(x, y)
    }
    const n = 40, across = Array.from({ length: n + 1 }, (_, i) => (2 * i / n - 1) * .7 + sin(PI / 2 * (2 * i / n - 1)) * .3)
    const point = (y, side) => u => { const x = side * alongList(across, u) * reach(y); return [x, y, sheet(x, y, side)] }
    const steep = Array.from({ length: 7 }, (_, i) => low + R * (1 - cos(PI / 2 * i / 6)))
    const rows = [...steep, ...Array.from({ length: 28 }, (_, i) => low + R + (b - low - R) * (i + 1) / 28)]
    for (const side of [1, -1]) {
      const face = (u, v) => point(alongList(rows, v), side)(u)
      grid(side > 0 ? ink : body, n, rows.length - 1, face, (u, v) => { const q = face(u, v); return [side * q[0] / a + .5, q[1] / b] })
      // The lip above the artwork, with the track on it.
      grid(body, n, 6, (u, v) => point(b + (H - b) * v, side)(u))
      // The teeth of the track are only in the normals: the vertices lie on the zero line of a fine wave.
      const teeth = Math.round(2 * w / pitch)
      const rib = (y, tall, rise, tooth, cols) => grid(trim, cols, 2, (u, v) => {
        const x = side * w * (2 * u - 1), y1 = y + tall * (v - .5)
        return [x, y1, sheet(x, y1, side) + side * (.05 + rise * sin(PI * v) + tooth * sin(2 * PI * teeth * u))]
      })
      rib(at, high, .5, .22, teeth * 2)
      for (const y of [at - high * .5 - 1.6, at + high * .5 + 1.6]) rib(y, .7, .45, 0, n)
      grid(back, n, 2, (u, v) => { const [x, y, z] = point(H - .3, side)(u); return [x, y + .3 * sin(PI * (v - .5)), z + side * .3 * cos(PI * (v - .5))] })
    }
    // The welded edge, a thin bead around the sides and the bottom.
    const turn = Array.from({ length: 9 }, (_, i) => PI / 2 * i / 8), y0 = low + R
    const line = (from, to) => Array.from({ length: 11 }, (_, i) => from + (to - from) * i / 10), sideways = line(H - .4, y0 + 2)
    rod({ path: [...sideways.map(y => [-w, y]), ...turn.map(t => [-w + R - R * cos(t), y0 - R * sin(t)]), ...line(-w + R + 2, w - R - 2).map(x => [x, low]),
      ...turn.map(t => [w - R + R * sin(t), y0 - R * cos(t)]), ...sideways.reverse().map(y => [w, y])].map(([x, y]) => [x, y, bend(x, y)]), section: [weld], sides: 8, steps: 2 }, back)
    // The slider rides over both lips: a cap, two cheeks and the ribs for the finger.
    const [long, tall, deep] = slider, x0 = -w + long / 2 + 1.5, z0 = bend(x0, at)
    add(softBlock(k, 28, 12, [x0, at + .6, z0], [long / 2, tall / 2, deep / 2], .28), trim)
    for (let i = -2; i <= 2; i++) add(softBlock(k, 10, 6, [x0 + i * long * .13, at + .6, z0 + deep / 2], [long * .035, tall * .34, .7], .5), trim)
    return (u, v) => { const x = a * (u - .5), y = b * v; return [x, y, sheet(x, y, 1)] }
  },
  // A stand-up pouch with a spout welded into the middle of the top edge. A row keeps the length of the film, as in the zip pouch.
  spoutPouch(p, { ink, back, body, base, trim, detail, r, grid, smooth, add, k }) {
    const { sin, cos, PI, hypot, sqrt, abs, exp, min, max, sign, atan2 } = Math
    const [a, b] = p.opening, [flat, long, seal] = p.film, half = flat / 2, billow = half - seal, D = p.size[2]
    const [wide, weld, thick] = p.spout.base, neck = long - weld
    const deep = s => {
      const t = (s - 16) / (neck - 16)
      return (D / 2 - r) * (t < 0 ? 1 - .07 * smooth(-t * 8) : max(0, 1 - t ** 1.9))
    }
    const tall = [0]
    for (let s = 1; s <= long; s++) tall.push(tall[s - 1] + sqrt(1 - min(.9, (deep(s) - deep(s - 1)) ** 2)))
    const height = s => { const i = min(long - 1, Math.floor(s)); return tall[i] + (tall[i + 1] - tall[i]) * (s - i) }
    const rows = new Map()
    const narrow = s => {
      if (rows.has(s)) return rows.get(s)
      let width = billow, arc
      for (let turn = 0; turn < 12; turn++) {
        arc = [0]
        for (let i = 1; i <= 24; i++) arc.push(arc[i - 1] + hypot(width / 24, deep(s) * (cos(PI / 2 * i / 24) - cos(PI / 2 * (i - 1) / 24))))
        width *= billow / arc[24]
      }
      const row = { width, arc: arc.map(q => q / arc[24]) }
      rows.set(s, row)
      return row
    }
    // How far across the bulge a point of the film lies, so the artwork keeps its width.
    const along = (row, f) => {
      const i = max(1, row.arc.findIndex(q => q >= f - 1e-9)), from = row.arc[i - 1]
      return (i - 1 + (f - from) / (row.arc[i] - from)) / 24
    }
    const low = x => p.arc[0] + (p.arc[1] - p.arc[0]) * (x / half) ** 2
    // The film runs over the welded base of the spout and gathers in soft folds under it.
    const boat = (x, s) => (thick / 2) * max(0, 1 - (2 * x / wide) ** 2) ** 1.4 * (s > neck ? 1 : 1 - smooth((neck - s) / 26))
    const folds = (x, s, side) => {
      const down = neck - s, d = hypot(x, down), inside = smooth((billow - abs(x)) / 9) * smooth((s - low(x)) / 12) * smooth(down / 5)
      const fan = 1.9 * cos(5.2 * atan2(x, down + 4) + side * .35) * exp(-(((d - 25) / 17) ** 2))
      const edge = .55 * sin(s / 3.4 + side + sign(x) * .8 + .05 * abs(x)) * exp(-(((billow - abs(x) - 7) / 7) ** 2)) * smooth((s - 34) / 30)
      return inside * (fan + edge)
    }
    const film = (x, s, side) => {
      const across = narrow(s), f = along(across, min(1, abs(x) / billow)), belly = deep(s) * cos(PI / 2 * f), over = boat(x, s)
      const z = s > neck ? over : (belly + over + sqrt((belly - over) ** 2 + 6 * min(belly, over, 1))) / 2 + folds(x, s, side)
      const lift = .5 * smooth((billow - abs(x)) / 1.4) * smooth((s - low(x)) / 1.6) * smooth((neck - s) / 1.4)
      return [side * sign(x) * (f * across.width + max(0, abs(x) - billow)), height(s), side * (z + r + lift) + bend(side * x, s)]
    }
    // The welded seals are one stiff sheet: it bows a little across and waves along the cut edge, so the foil catches the light.
    const bend = (x, s) => {
      const q = max(0, abs(x) - billow) / seal, up = smooth((abs(x) - wide / 2) / 9) * max(0, s - neck) / weld
      return smooth(s / 14) * (.75 * sin(PI * min(1, hypot(q, up))) + .8 * q * sin(s / 15 + sign(x) * 1.1) + .45 * up * (1 - q) * sin(abs(x) / 5 + sign(x)))
    }
    const corner = q => q < p.corner ? p.corner - sqrt(max(0, p.corner ** 2 - (p.corner - q) ** 2)) : 0
    // Only the film outside the spout draws in at the rounded corners, so the columns stay straight along the base.
    const calm = wide / 2 + 2
    // At the bottom only the seal itself draws in: the crease beside it stays on its column.
    const cut = (x, s) => {
      const q = abs(x), foot = q > billow ? billow + (q - billow) * (1 - min(.9, corner(s) * .7 / seal)) : q
      return q <= calm ? x : sign(x) * (calm + (foot - calm) * (half - corner(long - s) - calm) / (half - calm))
    }
    const print = (x, s) => [x / a + .5, s / b]
    const columns = [...Array.from({ length: 9 }, (_, i) => wide / 2 * i / 8), calm, ...Array.from({ length: 7 }, (_, i) => calm + (billow - 1.4 - calm) * (i + 1) / 7), ...[0, .25, .5, .75, 1].map(t => billow + seal * t)]
    const across = [...columns.slice(1).map(x => -x).reverse(), ...columns]
    const body0 = 1.6, header = [neck, neck + 1.5, ...[6.9, 5.5, 4.1, 2.9, 1.9, 1.1, .5, .12, 0].map(q => long - q)]
    // Rows from the curved bottom seal to the straight top one.
    const lines = [...[0, .015, .05, .1, .17, .25, .33, .55, .78, 1].map(t => x => low(x) * t),
      ...Array.from({ length: 33 }, (_, j) => x => low(x) + body0 + (neck - 1.4 - low(x) - body0) * j / 32), ...header.map(s => () => s)]
    const row = (x, t) => {
      const q = t * (lines.length - 1), i = min(lines.length - 2, Math.floor(q + 1e-9)), A = lines[i](x)
      return A + (lines[i + 1](x) - A) * (q - i)
    }
    for (const side of [1, -1]) grid(side > 0 ? ink : back, across.length - 1, lines.length - 1, ...[film, print].map(place => (u, v) => {
      const x = alongList(across, u), s = row(x, v)
      return place(cut(x, s), s, side)
    }))
    // The cut edge of the two films, the sides and the top.
    for (const side of [1, -1]) grid(body, lines.length - 1, 2, (u, w) => {
      const s = row(half, side > 0 ? u : 1 - u), t = PI * (w - .5), [x, y] = film(cut(half, s), s, 1), up = max(0, 1 - (long - s) / p.corner)
      return [side * (x + r * cos(t) * sqrt(1 - up * up)), y + r * cos(t) * up, r * sin(t) + bend(side * cut(half, s), s)]
    })
    grid(body, across.length - 1, 2, (u, w) => {
      const at = cut(alongList(across, u), long), [x, y, z] = film(at, long, 1), shift = bend(at, long)
      return [x, y + r * sin(PI * w), (z - shift) * cos(PI * w) + shift]
    })
    // The bottom gusset rises to a fold between the two curved edges.
    for (const side of [1, -1]) grid(base, across.length - 1, 4, (u, v) => {
      const q = film(cut(alongList(across, 1 - u), 0), 0, side)
      return [q[0], smooth(v) * (.3 * smooth((half - abs(q[0])) / 9) + 13 * (q[2] / D * 2) ** 2), q[2] * (1 - v)]
    })
    // The spout with its flanges and the domed cap.
    const top = height(long), { tube, flanges, cap: [radius, high, from] } = p.spout
    const stem = [[tube, 0], ...flanges.flatMap(([R, y]) => [[tube, y - .8], [tube, y - .8], [R - .2, y - .8], [R, y - .6], [R, y + .6], [R - .2, y + .8], [tube, y + .8], [tube, y + .8]]), [tube, from + 1]]
    add(spunPart(k, stem, top, 32), detail)
    // The thread climbs one pitch a turn from the flange into the cap. Its seam is at the back.
    const [crest, pitch, start, turns] = p.spout.thread, tooth = [0, 0, .75, 1, 1, .75], coil = tooth.length
    add(gridMesh(k, 48, coil * (turns + 1), (u, v, i, j) => {
      const y = min(turns, max(0, j / coil + i / 48 - 1)), a = -PI / 2 - 2 * PI * i / 48, out = smooth(y * 4) * smooth((turns - y) * 4)
      const R = tube + .02 + (crest - tube) * tooth[j % coil] * out
      return [R * cos(a), top + start + pitch * y, R * sin(a)]
    }), detail)
    const dome = Array.from({ length: 15 }, (_, i) => PI / 2 * i / 14).map(t => [max(.01, (radius - .5) * cos(t) ** .8), 5.2 + (high - 5.2) * sin(t)])
    add(spunPart(k, [[tube, 1.2], [radius - 1.4, 0], [radius - 1.4, 0], [radius - .4, .2], [radius, .8], [radius, 4.4], [radius - .15, 4.9], ...dome], top + from, 72), trim)
    const lens = Array.from({ length: 25 }, (_, i) => wide * .45 * (i / 12 - 1))
    add(gridMesh(k, 24, 2, (u, v, i, j) => [lens[i], top + .5, max(0, boat(lens[i], long) - .5) * (1 - j)]), detail)
    return (u, v) => film(a * (u - .5), b * v, 1)
  },
  // A soft bag of translucent film: two puffed panels in a round binding, a side band with a zipper around the edge, a ribbon handle.
  zipBag(p, { ink, back, body, trim, detail, r, grid, smooth, add, k }) {
    const { sin, cos, PI, hypot, sqrt, abs, min, max } = Math
    const [a, b] = p.opening, D = p.size[2], R = p.corner, pipe = p.piping, puff = 4, w = a / 2, h = b / 2
    const mid = p.rest + 2 * pipe + h, plane = D / 2 - puff
    // The outline of a panel, clockwise from the middle of the bottom, by its length. It returns the point and its normal.
    const A = w - R, B = 2 * (h - R), arc = PI / 2 * R, whole = 4 * A + 2 * B + 4 * arc
    const legs = [[A, 0, -h, -1, 0], [arc, -A, R - h, 0], [B, -w, R - h, 0, 1], [arc, -A, h - R, 1], [2 * A, -A, h, 1, 0], [arc, A, h - R, 2], [B, w, h - R, 0, -1], [arc, A, R - h, 3], [A, A, -h, -1, 0]]
    const stops = legs.reduce((all, [long]) => [...all, all.at(-1) + long], [0])
    const outline = (s, off = 0) => {
      s = ((s % whole) + whole) % whole
      const i = max(0, stops.findIndex(q => q > s + 1e-9) - 1), [, x, y, dx, dy] = legs[i], t = s - stops[i]
      if (dy !== undefined) return [x + dx * t - dy * off, y + dy * t + dx * off]
      const turn = -PI / 2 - dx * PI / 2 - t / R
      return [x + (R + off) * cos(turn), y + (R + off) * sin(turn)]
    }
    // Even stations on the straight legs, closer ones on the corners.
    const stations = (from, to) => [from, ...stops.slice(0, -1).flatMap((s, i) => Array.from({ length: i % 2 ? 15 : 6 }, (_, j) => s + legs[i][0] * j / (i % 2 ? 15 : 6))).filter(s => s > from + .5 && s < to - .5), to]
    const round = stations(0, whole)
    // The film is soft: the edge of a panel waves a little.
    const wave = (x, y, side) => .7 * sin(x / 21 + side) * cos(y / 26 - side * .6) + .3 * sin((x + y) / 11 + 2 * side)
    const panel = (x, y, side) => {
      const f = max(0, 1 - abs(x / w) ** 3) * max(0, 1 - abs(y / h) ** 3), near = f * (1 - f) * 4
      return plane + wave(x, y, side) + puff * f ** .7 + .5 * near * sin(x / 9 + side) * sin(y / 13 + 1)
    }
    const reach = y => { const q = max(0, abs(y) - (h - R)); return A + sqrt(max(0, R * R - q * q)) }
    const across = Array.from({ length: 27 }, (_, i) => sin(PI / 2 * (i / 13 - 1)) * .35 + (i / 13 - 1) * .65)
    const up = Array.from({ length: 25 }, (_, i) => h * (sin(PI / 2 * (i / 12 - 1)) * .75 + (i / 12 - 1) * .25))
    const sheet = side => (u, v) => {
      const y = alongList(up, v), x = side * alongList(across, u) * reach(y)
      return [x, mid + y, side * panel(x, y, side)]
    }
    for (const side of [1, -1]) grid(side > 0 ? ink : body, 26, 24, sheet(side), (u, v) => {
      const y = alongList(up, v)
      return [alongList(across, u) * reach(y) / a + .5, y / b + .5]
    })
    const none = () => [0, 0]
    // The binding, a round cord welded over the edges of the film.
    for (const side of [1, -1]) grid(back, round.length - 1, 10, (u, v) => {
      const s = alongList(round, u), [x, y] = outline(s), t = 2 * PI * v
      const [X, Y] = outline(s, pipe - pipe * cos(t))
      return [X, mid + Y, side * (plane + wave(x, y, side)) + pipe * sin(t)]
    }, none)
    // A band of the side between two depths. It sags a little between the bindings.
    const band = (s, z, off = 0) => {
      const [x, y] = outline(s), f = z / plane, hold = 1 - f * f
      const [X, Y] = outline(s, pipe + off + .8 * hold * sin(s / 17) - .5 * hold)
      const t = (f + 1) / 2
      return [X, mid + Y, z + t * wave(x, y, 1) - (1 - t) * wave(x, y, -1)]
    }
    grid(body, round.length - 1, 6, (u, v) => band(alongList(round, u), plane * (1 - 2 * v)))
    const { tape, at, coil, pitch, sliders, rise, crest } = p.zip, first = A + arc * .6, last = whole - first, line = stations(first, last)
    // The tape climbs from the film to the coil, so the zipper stands above the binding along the top and the sides.
    for (const [from, to] of [[1, 0], [0, -1]]) grid(trim, line.length - 1, 3, (u, v) => {
      const q = from + (to - from) * v, t = from ? 1 - q : 1 + q
      return band(alongList(line, u), at + (from || to) * coil / 2 + (tape - coil) / 2 * q, .4 + (rise - .4) * sin(PI / 2 * t))
    }, none)
    // The coil is a round bead with a tooth every pitch: two stations for a tooth, one on its rising side and one on its falling side.
    const teeth = Math.round((last - first) / pitch)
    for (const half of [1, -1]) grid(trim, teeth * 2, 3, (u, v) => {
      const q = half > 0 ? v : 1 + v, s = first + (last - first) * u, bead = sin(PI * q / 2)
      return band(s, at + coil / 2 - coil * q / 2, rise + bead * (crest + .32 * sin(2 * PI * teeth * u + PI / 4 + (half > 0 ? 0 : PI))))
    }, none)
    // Two sliders meet on the left side: a body with shoulders, a bridge along it, a ring in the bridge and an oval pull.
    const block = (...form) => add(softBlock(k, ...form), detail)
    sliders.forEach(([y, turn, swing], i) => {
      const x = -w - 2 * pipe - rise + .7, tail = i ? 1 : -1
      block(20, 8, [x, y - tail * 1.4, at], [1.9, 3.7, 4], .62)
      block(20, 8, [x, y + tail * 1.7, at], [1.75, 3.9, 2.9], .55)
      add(gridMesh(k, 12, 8, (u, v) => {
        const t = PI * u, q = 2 * PI * v, fat = .5 * cos(q)
        return [x - 1.3 - (2 + fat) * sin(t), y + (3.6 + fat) * cos(t), at + .95 * sin(q)]
      }, false, true), detail)
      // The ring and the pull hang from the bridge: swung away from the bag, then turned to the front.
      const hang = (out, down, across) => {
        const X = -(out * cos(swing) + down * sin(swing)), Y = out * sin(swing) - down * cos(swing)
        return [x - 2.6 + X * cos(turn) - across * sin(turn), y + 1.4 + Y, at - X * sin(turn) + across * cos(turn)]
      }
      add(gridMesh(k, 20, 6, (u, v) => {
        const t = 2 * PI * u, q = 2 * PI * v, ring = 2.7 + .5 * cos(q)
        return hang(.5 * sin(q), 2.4 - ring * cos(t), -ring * sin(t))
      }, true, true), detail)
      add(gridMesh(k, 24, 6, (u, v) => {
        const t = 2 * PI * u, f = PI * (v - .5)
        return hang(-.6 * sin(f), 11.8 - 7.4 * cos(f) ** .35 * cos(t), -4.1 * cos(f) ** .35 * sin(t))
      }, true), detail)
    })
    // The ribbon of the handle: two slanted legs and a soft bend between them. It is a closed strip with a thickness, a little twisted at the bend.
    // Its ends go through the film behind the zipper.
    const { span, width, thick, at: deep } = p.ribbon, low = mid + h + 1.1, top = p.size[1] - thick / 2 - .6, soft = .16
    const drop = t => (top - low) * (hypot(t, soft) - soft) / (hypot(1, soft) - soft)
    add(gridMesh(k, 40, 12, (u, v) => {
      const t = 2 * u - 1, slope = -(drop(t + .01) - drop(t - .01)) / .02 / (span / 2), run = hypot(1, slope)
      const turn = -2 * PI * v, round = q => Math.sign(q) * abs(q) ** .4
      const twist = .5 - .5 * Math.exp(-(((t - .1) / .2) ** 2))
      const flat = width / 2 * round(cos(turn)), rise = thick / 2 * round(sin(turn))
      const lift = rise * cos(twist) + flat * sin(twist)
      return [span / 2 * t - lift * slope / run, top - drop(t) + lift / run, deep - flat * cos(twist) + rise * sin(twist)]
    }, false, true), back)
    // The welded strip it stands on, of the same film.
    const [long, broad] = p.strip
    for (const [turn, flip] of [[1, 1], [-1, -1]]) grid(body, 8, 1, (u, v) => [long * (u - .5), turn > 0 ? p.rest + .6 : 0, -flip * broad * (v - .5)], none)
    grid(body, 32, 2, (u, v) => {
      const q = 4 * u, i = min(3, Math.floor(q)), t = q - i, c = [[-1, 1], [1, 1], [1, -1], [-1, -1], [-1, 1]]
      return [long / 2 * (c[i][0] + (c[i + 1][0] - c[i][0]) * t), (p.rest + .6) * v, broad / 2 * (c[i][1] + (c[i + 1][1] - c[i][1]) * t)]
    }, none)
    return (u, v) => { const x = a * (u - .5), y = b * (v - .5); return [x, mid + y, panel(x, y, 1)] }
  },
}
const foldedShapes = {
  // A carrier bag, slightly open: side gussets with a crease, a turned-in top, an overlapping bottom, two twisted cords.
  carrier(p, { ink, back, body, trim, grid, shell, board, rect, move, unit, cross, rod }) {
    const { sin, cos, PI, sqrt, max } = Math, [W, H, D] = p.size, [a, b] = p.opening, R = 1, base = D / 2
    const { depth, foot } = p.gusset, { span, rise, radius, patch } = p.cord, inner = .35, turned = .65
    // The side wall keeps its width, so the bag gets narrower where the crease goes in.
    const crease = y => y < base ? foot * y / base : foot + (depth - foot) * (y - base) / (H - base)
    const deep = (y, q) => sqrt(base * base - crease(y) ** 2) - q
    const front = (x, y, q) => deep(y, q) + 1.5 * cos(PI * x / W) * sin(PI * y / H)
    function sleeve(q, low, high, inside, rows = 14) {
      const w = W / 2 - q, at = v => low + v * (high - low), turn = inside ? u => 1 - u : u => u
      for (const s of [1, -1]) {
        const face = inside ? body : s > 0 ? ink : back, map = (x, y) => [s * x / a + .5, y / b]
        const flat = (u, v) => [s * (2 * u - 1) * (w - R), at(v), s * front((2 * u - 1) * (w - R), at(v), q)]
        grid(face, 10, rows, (u, v) => flat(turn(u), v), (u, v) => map(flat(turn(u), v)[0], at(v)))
        for (const side of [1, -1]) {
          const corner = (t, v) => [s * side * (w - R + R * sin(t)), at(v), s * (front(w - R, at(v), q) - R + R * cos(t))]
          for (const [from, mat] of [[0, face], [PI / 4, body]]) {
            const bend = (u, v) => corner(from + (side > 0 ? turn(u) : 1 - turn(u)) * PI / 4, v)
            grid(mat, 2, rows, bend, (u, v) => map(bend(u, v)[0], at(v)))
          }
          // From the corner to the crease. Below the crease the fold runs to the corner of the bottom.
          grid(body, 2, inside ? rows : 32, (u, v) => {
            const y = at(v), t = side > 0 ? turn(u) : 1 - turn(u), z = front(w - R, y, q) - R
            return [s * side * (w - t * crease(y)), y, s * z * (1 - t * (y < base ? y / base : 1))]
          })
        }
        if (low < base) grid(body, 4, 4, (u, v) => {
          const y = max(low, v * base), z = (1 - 2 * turn(u)) * (deep(y, q) - R) * (1 - v)
          return [s * (w - crease(y)), y, s * z]
        })
      }
    }
    sleeve(0, 0, H - .3, false)
    sleeve(inner, .9, H - p.fold, true)
    sleeve(turned, H - p.fold, H - .3, true, 4)
    // The fold at the top and the lower edge of the turned part.
    const outline = (q, y) => {
      const w = W / 2 - q, z = deep(y, q), c = w - crease(y)
      return [[-w, z], [-w * .5, z], [w * .5, z], [w, z], [c, 0], [w, -z], [-w, -z], [-c, 0]]
    }
    const ring = (t, q, y) => {
      const list = outline(q, y), i = Math.min(7, Math.floor(t * 8)), f = t * 8 - i, [A, B] = [list[i], list[(i + 1) % 8]]
      return [A[0] + (B[0] - A[0]) * f, y, A[1] + (B[1] - A[1]) * f]
    }
    for (let i = 0; i < 8; i++) {
      grid(body, 1, 4, (u, v) => {
        const n = (i + u * .999999) / 8, q = turned / 2 * (1 - cos(PI * v))
        return move(ring(n, q, H - .3), [[0, 1, 0], .3 * sin(PI * v)])
      })
      grid(body, 1, 1, (u, v) => ring((i + u * .999999) / 8, inner + (turned - inner) * v, H - p.fold))
    }
    // The floor inside and two glued flaps outside.
    const w = W / 2 - .5, d = base - .5, X = [1, 0, 0], Z = [0, 0, 1]
    board(rect(-w, -d, 2 * w, 2 * d), [[0, .75, 0], X, Z])
    board([[-w + 34, -d + 34], [w - 34, -d + 34], [w, d], [-w, d]].map(([x, z]) => [x, z === d ? d : -p.lap]), [[0, .16, 0], X, Z])
    board([[-w, -d], [w, -d], [w - 34, p.lap], [-w + 34, p.lap]], [[0, .46, 0], X, Z])
    // Cords of two twisted strands. Their ends lie between the wall and a glued paper patch.
    for (const s of [1, -1]) {
      const low = H - 4 - patch[1], bow = span / 2, leg = rise - radius - bow
      const wall = (x, y) => front(x, y, turned) - .2
      shell(body, 40, 4, (u, v) => {
        const x = (.5 - u) * patch[0], y = low + v * patch[1]
        const lump = 2 * radius * Math.exp(-(((Math.abs(x) - bow) / 3.6) ** 4))
        return [s * x, y, s * (wall(x, y) - lump - .2)]
      })
      const start = low + 2, up = H + leg - start, long = 2 * up + PI * bow
      const centre = t => {
        const q = t * long, angle = Math.max(0, Math.min(PI, (q - up) / bow)), y = start + Math.min(q, up, long - q) + bow * sin(angle)
        const over = max(0, y - H) / rise, x = -bow * cos(angle)
        return [s * x, y, s * (wall(x, Math.min(y, H)) - radius - (s > 0 ? 5 : 11) * over * over)]
      }
      grid(trim, 12, 168, (u, v) => {
        const c = centre(v), t = unit([0, 1, 2].map(i => centre(Math.min(1, v + .002))[i] - centre(max(0, v - .002))[i]))
        const A = unit(move([0, 0, 1], [t, -t[2]])), B = cross(t, A), angle = 2 * PI * u
        const size = radius * (.86 + .14 * cos(2 * (angle - 2 * PI * v * long / p.cord.twist)))
        return move(c, [A, size * cos(angle)], [B, size * sin(angle)])
      })
    }
    return (u, v) => [a * (u - .5), b * v, front(a * (u - .5), b * v, 0)]
  },
  // A wallet envelope: the address side, two side flaps, the back panel over them and the top flap over the back.
  // {room} is the space for a sheet behind the address side, mm. It moves everything behind it further back.
  envelope(p, { ink, body, trim, r, shell, board, rect }) {
    const { sin, cos, PI, sqrt, max } = Math, [W, H] = p.opening, { flap, sides, back, round } = p.folds, gap = .06, room = p.room || 0
    const step = 2 * r + gap, side = (step + room) / 2, face = p.size[2] - r, map = (x, y) => [x / W + .5, y / H]
    board(rect(-W / 2 + r, r, W - 2 * r, H - 2 * r), [[0, 0, face], [1, 0, 0], [0, 1, 0]], { mat: ink, map })
    for (const s of [1, -1]) {
      const turn = [s * (W / 2 - r - room / 2), 0, face - 2 * side]
      board([[0, 2], [sides, 6], [sides, H - 6], [0, H - 2]], [turn, [-s, 0, 0], [0, 1, 0]])
      shell(body, 4, 1, (u, v) => {
        const t = PI * (s > 0 ? u : 1 - u)
        return [s * (W / 2 - side - r + side * sin(t)), 2 + v * (H - 4), face - side + side * cos(t)]
      }, 'bt')
    }
    // A strip that starts at the edge of the address side, turns around it and lies on the back.
    function strip(mat, up, long, layers, half, lift) {
      const R = (layers * step + room) / 2, bend = PI * R, y0 = up ? H - r - R : r + R
      const total = bend + long - r - R, corner = total - round
      const stops = [0, .17, .33, .5, .67, .83, 1].map(t => t * bend)
      for (let i = 1; i <= 6; i++) stops.push(bend + (corner - bend) * i / 6)
      for (let i = 1; i <= 8; i++) stops.push(corner + round * sin(PI / 2 * i / 8))
      shell(mat, room ? 24 : 1, stops.length - 1, (u, v) => {
        const n = v * (stops.length - 1), i = Math.min(stops.length - 2, Math.floor(n + 1e-9)), s = stops[i] + (stops[i + 1] - stops[i]) * (n - i)
        const t = Math.min(PI, s / R), q = max(0, s - bend), cut = max(0, s - corner)
        const x = (2 * u - 1) * (half(q / (total - bend)) - round + sqrt(max(0, round * round - cut * cut)))
        const y = R * sin(t) - q
        return [up ? x : -x, up ? y0 + y : y0 - y, face - R + R * cos(t) - lift * (q / (total - bend)) ** 2]
      }, 'rtl')
    }
    strip(body, false, back, 2, () => W / 2 - 1, 0)
    strip(trim, true, flap, 3, t => W / 2 - .6 - 5 * t, face - 3 * step - r)
    return (u, v) => [W * (u - .5), H * v, p.size[2]]
  },
  // A stapled booklet lying open in the middle. The leaves of both halves rise from the fold and fan out at the edges.
  spread(p, { ink, body, trim, detail, r, shell, rod, apart }) {
    const [a, H] = p.opening, half = a / 2, { leaves } = p.bend
    // {folds}: the leaves are parts of their own, and there are more points where they bend at the spine.
    const near = q => q * q * (1.6 - .6 * q), dense = p.folds ? q => q < .35 ? q / .35 * .015 : .015 + .985 * near((q - .35) / .65) : near
    let top
    for (let i = 0; i < leaves; i++) {
      const last = i === leaves - 1, { place } = bookletLeaf(p, i)
      const page = (s, y) => { const [x, z] = place(Math.abs(s)); return [Math.sign(s) * x, y, z] }
      const sheet = p.folds && i && !last ? apart(body, i) : body
      const mats = last ? [ink, body, body] : i ? [sheet, sheet, sheet] : [detail, detail, detail]
      for (const side of [1, -1]) shell(mats, p.folds ? 20 : 14, 1,
        (u, v) => page(side > 0 ? half * dense(u) : -half * dense(1 - u), v * H), side > 0 ? 'brt' : 'btl',
        (u, v) => [side > 0 ? .5 + dense(u) / 2 : .5 - dense(1 - u) / 2, v])
      if (last) top = page
    }
    const [wire, long] = p.staple, z = top(0, 0)[2] + r
    const staple = (y, up) => [[0, y - long / 2, up(-.6)], [0, y - long / 2 + .1, up(wire * .4)], [0, y - long / 2 + .9, up(wire)], [0, y, up(wire)],
      [0, y + long / 2 - .9, up(wire)], [0, y + long / 2 - .1, up(wire * .4)], [0, y + long / 2, up(-.6)]]
    for (const y of [H * .25, H * .75]) rod({ path: staple(y, q => z + q), section: [wire / 2], sides: 8, steps: 3 }, trim)
    // The same staples from the outside: they show on the spine of a closed booklet.
    if (p.folds) for (const y of [H * .25, H * .75]) rod({ path: staple(y, q => -q * .4), section: [wire / 2], sides: 8, steps: 3 }, { ...trim, leaf: 0 })
    return (u, v) => { const q = top((u - .5) * a, v * H); return [q[0], q[1], q[2] + r] }
  },
  // A sticker with one edge or corner peeled off. The peel is a cylinder, so the paper does not stretch.
  sticker(p, { ink, body, trim, r, shell, grid }) {
    const { sin, cos, PI, sqrt, max, min, abs, floor, hypot } = Math, [W, H] = p.opening, R = H / 2, { from, radius, angle } = p.peel, a = angle * PI / 180
    const along = [cos(a), sin(a)], across = [sin(a), -cos(a)], lines = p.cut || roundSticker(p) ? null : stickerLines(p, along)
    const flat = lines ? (u, v) => {
      const n = v * (lines.length - 1), i = min(lines.length - 2, floor(n + 1e-9)), [A, B] = [lines[i], lines[i + 1]]
      const [t, low, high] = A.map((q, j) => q + (B[j] - q) * (n - i))
      return [low + (high - low) * u, t]
    } : (u, v) => { const t = -R * cos(PI * v); return [(2 * u - 1) * sqrt(max(0, R * R - t * t)), t] }
    const lay = (s, t) => {
      const q = max(0, t - from) / radius, reach = q ? from + radius * sin(q) : t
      return [across[0] * s + along[0] * reach, R + across[1] * s + along[1] * reach, r + radius * (1 - cos(q))]
    }
    const print = (s, t) => [.5 + (across[0] * s + along[0] * t) / W, .5 + (across[1] * s + along[1] * t) / H]
    if (p.cut) {
      const drawn = stickerOutline(p).map(([x, y]) => [along[0] * x + along[1] * y, across[0] * x + across[1] * y])
      // Points closer than .05 mm along the peel share one line: a thinner strip has no room for the fibres of the paper.
      const levels = drawn.map(q => q[0]).sort((q, t) => q - t).reduce((kept, t) => t - kept.at(-1) < .05 ? kept : [...kept, t], [-Infinity])
      const rim = drawn.map(([t, s]) => [levels.findLast(level => level <= t), s])
      // The slider rolls the paper up to here. The rows stay the same on the flat sticker.
      const start = max(...rim.map(q => q[0])) - 6 * radius
      for (const [A, a1, a2, B, b1, b2] of stickerStrips(rim, radius, start)) {
        const spot = (u, v) => { const low = a1 + (b1 - a1) * v, high = a2 + (b2 - a2) * v; return [low + (high - low) * u, A + (B - A) * v] }
        shell([ink, trim, body], 1, 1, (u, v) => lay(...spot(u, v)), '', (u, v) => print(...spot(u, v)))
      }
      // The cut edge, half round like that of the other sheets.
      const cut = rim.flatMap((A, i) => {
        const B = rim[(i + 1) % rim.length], pieces = max(A[0], B[0]) > start ? Math.ceil(abs(B[0] - A[0]) / radius * 7) || 1 : 1
        return Array.from({ length: pieces }, (_, j) => A.map((c, m) => c + (B[m] - c) * j / pieces))
      }), n = cut.length
      grid(body, n, 2, (u, w) => {
        const q = u * n, i = min(n - 1, floor(q + 1e-9)), [A, B] = [cut[i], cut[(i + 1) % n]], size = hypot(B[0] - A[0], B[1] - A[1])
        const [t, s] = A.map((c, j) => c + (B[j] - c) * (q - i)), out = [-(B[1] - A[1]) / size, (B[0] - A[0]) / size]
        const bend = max(0, t - from) / radius, side = r * cos(PI * (w - .5)), up = r * sin(PI * (w - .5)), go = out[0] * side * cos(bend) - up * sin(bend)
        return lay(s, t).map((c, j) => c + (j < 2 ? across[j] * out[1] * side + along[j] * go : up * cos(bend) + out[0] * side * sin(bend)))
      })
    } else shell([ink, trim, body], 1, lines ? lines.length - 1 : 96, (u, v) => lay(...flat(u, v)), 'rl', (u, v) => print(...flat(u, v)))
    return (u, v) => {
      const x = (u - .5) * W, y = (v - .5) * H, q = lay(across[0] * x + across[1] * y, along[0] * x + along[1] * y)
      return [q[0], q[1], q[2] + r]
    }
  },
  // The tab of a badge holder with a slot for the hook of a neck strap. The slot goes right through.
  strapTab(p, { ink, detail, board }) {
    const { cos, sin, PI } = Math, [wide, high] = p.tab, [slot, tall, top] = p.slot
    const arc = (x, y, r, from, n = 10) => Array.from({ length: n + 1 }, (_, i) => [x + r * cos(from + PI / 2 * i / n), y + r * sin(from + PI / 2 * i / n)])
    const hole = (x, y, w, h, r) => [...arc(x + w / 2 - r, y + h - r, r, 0), ...arc(x - w / 2 + r, y + h - r, r, PI / 2), ...arc(x - w / 2 + r, y + r, r, PI), ...arc(x + w / 2 - r, y + r, r, PI * 1.5)]
    board([[-wide / 2, 0], [wide / 2, 0], ...arc(wide / 2 - 4, high - 4, 4, 0), ...arc(-wide / 2 + 4, high - 4, 4, PI / 2)],
      [[0, p.at, 0], [1, 0, 0], [0, 1, 0]], { mat: detail, hole: hole(0, top - tall, slot, tall, tall / 2 - .05).reverse() })
    return () => [0, 0, 0]
  },
  // A neck strap laid out as a loop. The flat strap leans at the crown, as it does when it has to turn.
  // The artwork repeats along both sides and stays upright on each of them.
  // On a badge the strap keeps a plain cloth and the artwork lies on it as a sheet of its own. The hook turns on its swivel.
  lanyard(p, { ink, back, body, trim, r, k, grid, shell, move, unit, cross, smooth, add, rod, normalAt }) {
    const { sin, cos, PI, hypot, min, max, abs, sign, floor } = Math, [wide, tile] = p.opening, { half, tiles, start, lean } = p.strap
    // Natural spacing of the outline points, then a table of lengths.
    const at = i => i < 0 ? half[0].map((q, j) => 2 * q - half[1][j]) : i < half.length ? half[i] : [-half[2 * half.length - 2 - i][0], half[2 * half.length - 2 - i][1]]
    const curve = t => {
      const i = min(half.length - 2, floor(t)), f = t - i, [A, B, C, E] = [-1, 0, 1, 2].map(d => at(i + d))
      return [0, 1].map(j => B[j] + .5 * f * (C[j] - A[j] + f * (2 * A[j] - 5 * B[j] + 4 * C[j] - E[j] + f * (3 * (B[j] - C[j]) + E[j] - A[j]))))
    }
    const n = 400, spans = half.length - 1, points = Array.from({ length: n + 1 }, (_, i) => curve(spans * i / n)), sums = [0]
    for (let i = 1; i <= n; i++) sums.push(sums[i - 1] + hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]))
    const total = sums[n]
    // Past the crown the outline goes on as its mirror image, so both halves meet without a crease.
    const point = s => {
      if (s > total) { const q = point(2 * total - s); return [-q[0], q[1]] }
      let i = 1
      while (i < n && sums[i] < s) i++
      const f = (s - sums[i - 1]) / (sums[i] - sums[i - 1])
      return [0, 1].map(j => points[i - 1][j] + (points[i][j] - points[i - 1][j]) * f)
    }
    const strap = (side, s, x) => {
      const [A, B, c] = [point(max(0, s - 1)), point(s + 1), point(s)], t = unit([B[0] - A[0], B[1] - A[1], 0])
      const out = [t[1], -t[0], 0], tilt = lean * PI / 180 * smooth((s - total * .52) / (total * .4))
      const q = move([c[0], c[1], p.strap.z + wide / 2 * sin(tilt) + side * (r + .05) * (1 - smooth((s - 75) / 60))],
        [out, side * x * cos(tilt)], [[0, 0, 1], -side * x * sin(tilt)])
      return [side * q[0], q[1], q[2]]
    }
    const piece = (side, from, to, rows, mats) => shell(mats, 2, rows, (u, v) => strap(side, from + v * (to - from), (u - .5) * wide), 'rl')
    for (const side of [1, -1]) {
      piece(side, 0, start, 4, body)
      for (let i = 0; i < tiles; i++) {
        const from = start + i * tile
        piece(side, from, from + tile, 48, p.strap.sheet ? body : [ink, back, body])
        if (!p.strap.sheet) continue
        const cloth = (u, v) => strap(side, from + v * tile, (u - .5) * wide)
        grid(ink, 2, 48, (u, v) => move(cloth(u, v), [normalAt(cloth, u, v), r + p.strap.sheet]))
      }
      piece(side, start + tiles * tile, total, Math.ceil((total - start - tiles * tile) / 3), body)
    }
    // The strap goes around the bar of the ring and into a metal crimp.
    const { eye, neck, bar, crimp } = p.hook, w = p.hook.wire, z = p.strap.z
    const turn = w + r + .1
    const wrap = v => {
      const t = v * 3
      if (t < 1 || t > 2) {
        const q = t < 1 ? t : 3 - t
        return [crimp[0] + 1 + (bar - crimp[0] - 1) * q, (t < 1 ? 1 : -1) * (.6 + (turn - .6) * smooth(q))]
      }
      return [bar - turn * sin(PI * (t - 1)), turn * cos(PI * (t - 1))]
    }
    shell(body, 1, 30, (u, v) => { const [y, d] = wrap(1 - v); return [(.5 - u) * wide, y, z + d] }, 'rl')
    const box = new T.RoundedBoxGeometry((wide + 3) * k, (crimp[1] - crimp[0]) * k, crimp[2] * k, 3, .7 * k)
    add(box, trim)
    box.translate(0, (crimp[0] + crimp[1]) / 2 * k, z * k)
    const angle = (p.hook.turn || 0) * PI / 180
    const turned = ([x, y, q]) => angle ? [x * cos(angle) + (q - z) * sin(angle), y, z + (q - z) * cos(angle) - x * sin(angle)] : [x, y, q]
    const wire = (path, size = w, place = q => q) => rod({ path: path.map(([x, y]) => place([x, y, z])), section: [size], sides: 14, steps: 5 }, trim)
    const [ew, eh] = eye, side = ew / 2 + w
    // The hook, its spring gate, the housing with a thumb lever, the swivel and the ring.
    wire([[side - 1.6, eh + 4], [side - .2, eh - 2], [side, eh * .55], [side * .92, eh * .28], [side * .6, w * 1.6], [0, w],
      [-side * .6, w * 1.6], [-side * .92, eh * .28], [-side, eh * .5], [-side, eh * .6]], w, turned)
    wire([[-side, eh * .56], [-side + .3, eh * .8], [-side + 1.6, eh + 4]], w * .74, turned)
    const loft = (rows, sides = 28) => {
      const list = [[0, rows[0][1], 0], ...rows, [0, rows.at(-1)[1], 0]], last = list.length - 1
      for (let i = 0; i < last; i++) grid(trim, sides, 1, (u, v) => {
        const [A, B] = [list[i], list[i + 1]], q = A.map((c, j) => c + (B[j] - c) * v), t = 2 * PI * u, power = c => sign(c) * abs(c) ** .6
        return turned([q[0] * power(cos(-t)), q[1], z + q[2] * power(sin(-t))])
      })
    }
    loft([[side - .6, eh + .6, 1.4], [side + .5, eh + 1.6, 2.1], [side + .3, eh + 5, 2.4], [neck[0] + .4, neck[1] - 1, 2.6], [neck[0] - .2, neck[1] - .3, 2.3]])
    loft([[neck[0] - .5, neck[1], 3.2], [neck[0], neck[1] + .5, 3.7], [neck[0], neck[1] + 3.7, 3.7], [neck[0] - .5, neck[1] + 4.2, 3.2]])
    loft([[2, neck[1] + 4, 2], [2, neck[1] + 5.6, 2], [1.6, neck[1] + 6, 1.6]])
    rod({ path: [[side - 1, eh + 5, z], [side + 2.6, eh + 5.4, z], [side + 4.6, eh + 5.6, z]].map(turned), section: [1.7, 1.2], sides: 14 }, trim)
    const reach = wide / 2 + .7 + w, mid = neck[1] + 2.1
    wire([[-neck[0] + 1, mid], [-reach * .72, mid + 1.4], [-reach * .97, mid + 6], [-reach, bar - 2.6], [-reach + .8, bar - .6], [-reach + 2.8, bar],
      [0, bar], [reach - 2.8, bar], [reach - .8, bar - .6], [reach, bar - 2.6], [reach * .97, mid + 6], [reach * .72, mid + 1.4], [neck[0] - 1, mid]])
    return (u, v) => move(strap(1, start + v * tile, (u - .5) * wide), [[0, 0, 1], r])
  },
  ...flexiblePacks,
}
// Print and packaging: a glued magazine, a picture frame, a swing tag and a plastic card.
Object.assign(foldedShapes, {
  // The glued spine of a magazine shows no staples. Everything else is the open brochure.
  magazine: (p, tools) => foldedShapes.spread({ ...p, staple: [0, 0] }, { ...tools, rod() {} }),

  // Four mitred bars, a backing board and the sheet under the lip. The glass is a part of its own, see pictureGlass.
  // {frame}: width of the bar, bevel, height of the sheet over the wall. {mat}: opening, thickness.
  frame(p, { ink, trim, detail, body, grid }) {
    const [W, H, D] = p.size, [a, b] = p.opening, [wide, bevel, sheet] = p.frame, middle = H / 2
    // The first trim is always matte, so beside a mat of board the frame takes the second one.
    const bars = p.mat ? detail : trim, board = trim
    // A ring of four strips between two rectangles {off} mm inside this outline.
    const ring = (mat, w, h, [from, low], [to, high]) => {
      for (let i = 0; i < 4; i++) grid(mat, 1, 1, (u, v) => {
        const off = from + (to - from) * v, x = w / 2 - off, y = h / 2 - off
        const [A, B] = [[-x, -y], [x, -y], [x, y], [-x, y], [-x, -y]].slice(i, i + 2)
        return [A[0] + (B[0] - A[0]) * u, middle + A[1] + (B[1] - A[1]) * u, low + (high - low) * v]
      })
    }
    const bar = [[wide - 4, 4], [wide - 4, 0], [0, 0], [0, D - bevel], [bevel, D], [wide - bevel, D], [wide, D - bevel], [wide, sheet]]
    for (let i = 1; i < bar.length; i++) ring(bars, W, H, bar[i - 1], bar[i])
    const back = [W, H].map(q => q / 2 - wide + 4)
    grid(body, 1, 1, (u, v) => [(1 - 2 * u) * back[0], middle + (2 * v - 1) * back[1], 4])
    if (p.mat) {
      const [w, h, thick] = p.mat, cut = [w, h].map((q, i) => (p.size[i] - q) / 2 - wide)
      // The mat is wider at the sides than at the top or the other way round, so its strips are not mitred.
      const [x, y] = [w / 2 + thick, h / 2 + thick], [X, Y] = [w / 2 + cut[0], h / 2 + cut[1]], z = sheet + thick
      for (const [x0, x1, y0, y1] of [[-X, X, -Y, -y], [-X, X, y, Y], [-X, -x, -y, y], [x, X, -y, y]])
        grid(board, 1, 1, (u, v) => [x0 + (x1 - x0) * u, middle + y0 + (y1 - y0) * v, z])
      ring(board, w + 2 * thick, h + 2 * thick, [0, z], [thick, sheet])
    }
    grid(ink, 1, 1, (u, v) => [(u - .5) * a, middle + (v - .5) * b, sheet])
    return (u, v) => [(u - .5) * a, middle + (v - .5) * b, sheet]
  },

  // Two plies of board, the front one takes the artwork, and a cord through the hole with its ends in a knot.
  swingTag(p, { ink, trim, body, r, board, rod }) {
    const { cos, sin, PI } = Math, [a, b] = p.opening, [hole, down] = p.hole, [wire, rise] = p.cord, c = wire / 2, z0 = 2 * c + .1
    const eye = Array.from({ length: 32 }, (_, i) => [hole / 2 * cos(PI * i / 16), b - down - hole / 2 * sin(PI * i / 16)])
    const outline = [[-a / 2, 0], [a / 2, 0], [a / 2, b], [-a / 2, b]]
    board(outline, [[0, 0, z0 + 3 * r], [1, 0, 0], [0, 1, 0]], { mat: ink, hole: eye, map: (x, y) => [x / a + .5, y / b] })
    board(outline, [[0, 0, z0 + r], [-1, 0, 0], [0, 1, 0]], { mat: body, hole: eye, map: (x, y) => [x / a + .5, y / b] })
    const top = b - down + hole / 2, mid = z0 + 2 * r, over = 2 * r + c + .08, end = top + rise
    rod({ path: [[0, end - 1.2, mid], [-2.6, end - 6, mid + .3], [-7.5, end - rise * .3, mid + 1.2], [-8.2, end - rise * .55, mid + over],
      [-4.4, top + 9, mid + over], [-1.3, top + 2.4, mid + over], [-.35, top - .1, mid + over * .8], [0, top - c - .06, mid], [.35, top - .1, mid - over * .8],
      [1.3, top + 2.4, mid - over], [4.4, top + 9, mid - over], [8.2, end - rise * .55, mid - over], [7.5, end - rise * .3, mid - .6],
      [2.6, end - 6, mid - .3], [0, end - 1.2, mid]], section: [c], sides: 10, steps: 5 }, trim)
    // An overhand knot of the same cord and its two short ends.
    const s = wire * .62, knot = Array.from({ length: 19 }, (_, i) => {
      const t = -.35 + (2 * PI + .7) * i / 18
      return [s * (sin(t) + 2 * sin(2 * t)) * .8, end + s * (1.4 - cos(t) + 2 * cos(2 * t)) * .8, mid - s * sin(3 * t)]
    })
    rod({ path: knot, section: [c], sides: 10, steps: 3 }, trim)
    for (const q of [1, -1]) rod({ path: [[q * .5, end + 1, mid], [q * 1.4, end + 5, mid + q * .5], [q * 2.6, end + 9, mid + q * .4], [q * 3, end + 13, mid]],
      section: [c], sides: 10, steps: 4 }, trim)
    return (u, v) => [(u - .5) * a, v * b, z0 + 4 * r]
  },

  // A card with round corners and a fine edge. {chip}: centre from the left and the top edge, size, corner radius.
  plastic(p, { ink, body, trim, detail, grid }) {
    const { cos, sin, PI, sqrt, max } = Math, [W, H, D] = p.size, R = p.corner, e = .1, n = 8
    const rows = q => [...Array.from({ length: n + 1 }, (_, i) => R - (R - q) * cos(PI / 2 * i / n)), ...Array.from({ length: n + 1 }, (_, i) => H - R + (R - q) * sin(PI / 2 * i / n))]
    const list = rows(e), end = list.length - 1, at = v => { const i = Math.min(end - 1, Math.floor(v * end + 1e-9)); return list[i] + (list[i + 1] - list[i]) * (v * end - i) }
    const half = y => { const q = max(0, R - y, y - H + R); return W / 2 - R + sqrt(max(0, (R - e) ** 2 - q * q)) }
    for (const [mat, side] of [[ink, 1], [body, -1]])
      grid(mat, 1, end, (u, v) => { const y = at(v); return [side * (2 * u - 1) * half(y), y, side > 0 ? D : 0] }, (u, v) => { const y = at(v); return [.5 + (2 * u - 1) * half(y) / W, y / H] })
    const line = [[e, 0], [e * .3, e * .3], [0, e], [0, D - e], [e * .3, D - e * .3], [e, D]]
    const round = [[W / 2 - R, R, -90], [W / 2 - R, H - R, 0], [R - W / 2, H - R, 90], [R - W / 2, R, 180]]
    round.forEach(([x, y, from], i) => {
      const point = (off, t) => [x + (R - off) * cos((from + 90 * t) * PI / 180), y + (R - off) * sin((from + 90 * t) * PI / 180)]
      const side = v => { const j = Math.min(4, Math.floor(v * 5 + 1e-9)), f = v * 5 - j; return line[j].map((q, m) => q + (line[j + 1][m] - q) * f) }
      grid(body, n, 5, (u, v) => { const [off, z] = side(v); return [...point(off, u), z] })
      const [x1, y1, from1] = round[(i + 1) % 4]
      grid(body, 1, 5, (u, v) => {
        const [off, z] = side(v), A = point(off, 1), g = from1 * PI / 180, B = [x1 + (R - off) * cos(g), y1 + (R - off) * sin(g)]
        return [A[0] + (B[0] - A[0]) * u, A[1] + (B[1] - A[1]) * u, z]
      })
    })
    if (p.chip) {
      const [left, down, w, h, q] = p.chip, x0 = left - W / 2, y0 = H - down, gap = .22, high = (h - 3 * gap) / 4, bar = w * .3
      // A plate with round corners. {round} says which of its ends have them.
      const plate = (mat, x, y, w, h, z, left, right, low = 0, up = 0) => {
        const cut = [low, up].map(c => c ? Array.from({ length: 7 }, (_, i) => PI / 2 * i / 6) : [])
        const list = [...cut[0].map(a => [q * (1 - cos(a)), q * (1 - sin(a))]), ...low ? [] : [[0, 0]], ...up ? [] : [[h, 0]], ...cut[1].map(a => [h - q + q * sin(a), q * (1 - cos(a))])]
        grid(mat, 1, list.length - 1, (u, v) => {
          const m = v * (list.length - 1), i = Math.min(list.length - 2, Math.floor(m + 1e-9)), [Y, c] = list[i].map((o, j) => o + (list[i + 1][j] - o) * (m - i))
          const from = x + (left ? c : 0), to = x + w - (right ? c : 0)
          return [from + (to - from) * u, y + Y, z]
        })
      }
      plate(detail, x0 - w / 2, y0 - h / 2, w, h, D + .025, true, true, 1, 1)
      const side = (w - bar) / 2 - gap
      for (let i = 0; i < 4; i++) for (const s of [-1, 1])
        plate(trim, s < 0 ? x0 - w / 2 : x0 + bar / 2 + gap, y0 - h / 2 + i * (high + gap), side, high, D + .05, s < 0, s > 0, i === 0, i === 3)
      plate(trim, x0 - bar / 2, y0 - h / 2, bar, h, D + .05, false, false)
    }
    return (u, v) => [(u - .5) * W, v * H, D]
  },
})
// The sheet of glass in a frame. Like the glass of a screen it is clear and does not take the pointer.
// It lies on the sheet, under the mat too: from any higher its shadow would darken the artwork.
function pictureGlass({ size: [W, H], frame: [wide, , sheet] }, k) {
  const glass = new T.Mesh(new T.RoundedBoxGeometry((W - 2 * wide) * k, (H - 2 * wide) * k, .4 * k, 1, 0), { slot: 8, side: 0 })
  glass.position.set(0, H / 2 * k, sheet * k)
  glass.layers.disable(0)
  return glass
}
function foldedPack(p, k, group, [ink, trim, detail, body]) {
  const { sin, cos, tan, PI, hypot, sqrt, abs, min, max, atan2, floor } = Math
  const [W, H, D] = p.size, [a, b] = p.opening, r = p.board / 2, back = p.strap?.sheet ? body : { slot: 4, side: 0 }
  const centre = p.printY ?? b / 2, X = [1, 0, 0], Y = [0, 1, 0], Z = [0, 0, 1]
  const hardware = [], base = { ...body, renderSlot: baseSlot }, bins = new Map([ink, back, body, trim, detail, base].map(mat => [mat, { position: [], normal: [], uv: [], index: [] }]))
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
  // One material, or a list of them for the outer side, the inner side and the cut edges.
  function shell(mats, cols, rows, point, free = 'brtl', map) {
    const [outer, inner, mat] = Array.isArray(mats) ? mats : [mats, mats, mats]
    const at = (u, v, s) => move(point(u, v), [normalAt(point, u, v), s])
    grid(outer, cols, rows, (u, v) => at(u, v, r), map)
    grid(inner, cols, rows, (u, v) => at(1 - u, v, -r))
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

  const folds = foldedShapes[p.make || p.style] // A soft bag is a pouch to the editor, whatever builds it.
  if (folds) {
    const slots = { ink, back, body, trim, detail }
    surface = folds(p, { ...slots, base, r, grid, shell, board, rect, move, unit, cross, smooth, normalAt,
      add: (geo, mat) => hardware.push(new T.Mesh(geo, mat)), rod: (part, mat) => hardware.push(new T.Mesh(sweep(k, part), mat)), k,
      // A bin of its own for one leaf: {leaf} is its number.
      apart: (mat, leaf) => { const own = { ...mat, leaf }; bins.set(own, { position: [], normal: [], uv: [], index: [] }); return own } })
  } else if (p.style === 'pillow') {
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
      return half - corner(long - s, 9) - corner(s, 5) - 2.6 * smooth(1 - abs(s - notch) / 2.4)
    }
    const film = (x, s, lift, side) => { const [X, z] = section(s)(x); return [side * X, height(s), side * (z + r + lift)] }
    const low = x => p.arc[0] + (p.arc[1] - p.arc[0]) * (x / half) ** 2
    const print = (x, s) => [x / a + .5, s / b]
    surface = (u, v) => film(a * (u - .5), b * v, 0, 1)
    const zipLow = zip - 6, sideEdge = []
    // The header rows meet the notch and the rounded corners. The cut edge repeats the rows of the panels.
    const header = [zipLow + 21, notch - 3.8, ...[-2.4, -1.8, -1.2, -.6, 0, .6, 1.2, 1.8, 2.4].map(q => notch + q), ...[11, 9, 7, 5.4, 4, 2.9, 2, 1.3, .7, .3, .1, 0].map(q => long - q)]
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
      zone(16, (x, v) => low(x) * v * v)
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
      // At the lower corner the edge turns down and closes flush with the gusset.
      const fall = max(0, 1 - s / 5), out = r * cos(t) * min(1, .2 + s / .5)
      return [side * (at[0] + out * sqrt(1 - rise * rise - fall * fall)), at[1] + out * (rise - fall), side * (r + lift) * sin(t)]
    })
    const top = reach(long)
    grid(body, 1, 4, (u, w) => [(.5 - u) * 2 * top, height(long) + r * cos(PI * (w - .5)), -r * sin(PI * (w - .5)) * -1])
    // The bottom gusset rises to a fold between the two curved edges.
    for (const side of [1, -1]) grid(base, 44, 4, (u, v) => {
      const q = film((1 - 2 * u) * reach(0), 0, 0, side)
      return [q[0], smooth(v) * (.3 * smooth((half - abs(q[0])) / 9) + 14 * (q[2] / D * 2) ** 2), q[2] * (1 - v)]
    })
  }
  for (const [mat, { position, normal, uv, index }] of bins) {
    if (!index.length) continue
    const g = new T.CylinderGeometry(1, 1, 1, 3, 1, true), Attribute = g.attributes.position.constructor
    g.clearGroups()
    for (const [name, data] of Object.entries({ position, normal, uv }))
      g.setAttribute(name, new Attribute(new Float32Array(data), name === 'uv' ? 2 : 3))
    g.setIndex(index)
    g.parameters = { width: a * k, height: b * k, depth: D * k }
    if (mat === ink) g.userData.surface = (u, v) => new T.Vector3(...surface(u, v)).multiplyScalar(k)
    const mesh = new T.Mesh(g, mat)
    mesh.position.y = centre * k
    if (mat.leaf) hardware.push(mesh)
    else group.add(mesh)
  }
  // The printed side comes first: frames and sizes of artwork are taken from it.
  for (const mesh of hardware) group.add(mesh)
}

// The neck strap of a badge: the Lanyard model on the slot of its holder, h is the height of the frame.
// Badges get it from a switch in the Object panel (o.strap). Set newBadgeStrap to true and new badges come with it.
const newBadgeStrap = false
const strapSlot = 11
const steelSlot = 12 // Bare steel under the lid of a metal bottle.
const glassSlot = 14 // Black parts under the front glass of a phone, a tablet or a laptop: they catch the glare as the picture beside them.
const baseSlot = 13 // The bottom of a pouch: the color of its body in the light under it, or it reads as a hole.
const canStrap = kind => products[kind]?.shape === 'badge' && !!products[kind].lift
const hasStrap = o => !!o?.strap && canStrap(o.kind)
const partsOf = o => hasStrap(o) ? [...parts[o.kind], 'Strap'] : parts[o?.kind]
// The library view of a badge. With the strap the camera steps back to the hook and a good piece of the strap.
function badgeView(p, strap) {
  const k = productScale(p), h = productSize(p)[1], top = p.size[1] + 150, zoom = strap ? 4.92 / k / (top + 12) : 1
  return { zoom, py: ((strap ? top / 2 : h / 2) * k - 1.8) * zoom / 4.92 }
}
const partColor = part => ['color', 'cap', 'ring', 'strapColor'][part]
function badgeStrap(group, k, h, z, { trim, detail }) {
  const cloth = { slot: strapSlot, side: 0 }, ink = { slot: 5, side: 0 }, lanyard = products.lanyardHook
  const tab = [26, 12.5], slot = [14, 5.8, 9], tile = 70, sheet = .12, badge = group.children.length
  foldedPack({ size: [...tab, 1.6], opening: tab, board: 1.6, printY: 0, style: 'strapTab', at: h - 1, tab, slot },
    k, group, [ink, trim, detail, detail])
  const tabParts = group.children.length
  const spec = { ...lanyard, opening: [20, tile], printY: 0, hook: { ...lanyard.hook, turn: 45 },
    strap: { ...lanyard.strap, tiles: 6, start: 20, sheet } }
  const strap = new T.Group()
  foldedPack(spec, k, strap, [ink, trim, trim, cloth])
  // The wire of the hook touches the upper edge of the slot, which is round and .8 mm lower in the middle of the tab.
  const y = h - 1 + slot[2] - 2 * lanyard.hook.wire - .85
  for (const part of [...strap.children]) {
    part.position.y += y * k
    part.position.z += (z - lanyard.strap.z) * k
    group.add(part)
  }
  for (const part of group.children.slice(tabParts - 1)) if (part.material.slot === 5) {
    // Where the first repeat lies, row by row from its lower edge: a selection frame follows the bend.
    const rows = 48, { position } = part.geometry.attributes
    group.userData.sheet = { w: 20 * k, h: tile * k, rows: Array.from({ length: rows + 1 }, (_, j) => [0, 2].map(i =>
      [0, 1, 2].map(axis => position.array[(j * 3 + i) * 3 + axis] + part.position.getComponent(axis)))) }
  }
  group.userData.strap = true
  group.userData.badge = badge
}
// An envelope and a sticker have a shape of their own (board), so they are not a plain sheet of paper.
const plainSheet = p => p?.shape === 'card' && !p.board
// New cards and flyers carry their paper: {paper: mm, sheets, twist}. Saved ones without it keep the old model.
const newPaper = kind => !plainSheet(products[kind]) ? {} :
  {paper: products[kind].id.startsWith('card') ? .38 : kind === 'posterA2' ? .2 : .15, sheets: 1, twist: 0}
function paperStack(o) {
  if (!plainSheet(products[o?.kind]) || !(o.paper > 0)) return null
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
  function vertex(x, y, z, nx, ny, nz, u, v, a = x, b = y) {
    position.push(x, y, z)
    normal.push(nx, ny, nz)
    uv.push(u, v)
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
      // The fibres run on from the front over the bevel and down the edge; the paper parts at the back.
      const run = t => t === z ? 0 : bevel / q + (t === -z ? d - 2 * bevel + bevel / q : z - bevel - t)
      const at = (p, inset, z) => {
        const x = inset ? p.ix : p.x, y = inset ? p.iy : p.y, out = run(z) - (inset ? 0 : bevel)
        return vertex(x, y, z, p.nx * flat, p.ny * flat, up, (side < 2 ? p.y / h : p.x / w) + .5, z / d + .5, x + p.nx * out, y + p.ny * out)
      }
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
// Everything that opens has one field, {fold}: 0 is closed, {max} is fully open. It is there once a person sets it.
// Saved objects without it keep the old model. {rest} is the closed model in the parts that move, {frames} tells
// how the place at x of a part stands. Both get the object too. If its other fields matter, {pose} names them,
// so the mesh is built again. A new thing that opens takes one line here and a list of parts.
const openings = {
  folder: {max: 180, half: 110, unit: '°', rest: kind => foldRest(products[kind]), frames: (kind, angle) => foldFrames(products[kind], angle)},
  // Halfway, so that the artwork on the lid still shows.
  mailer: opensInParts(180, 40, '°', mailerParts),
  lid: opensInParts(180, 40, '°', giftParts),
  tuck: opensInParts(180, 110, '°', tuckParts),
  drawer: opensInParts(100, 50, '%', trayParts),
  sleeve: opensInParts(100, 50, '%', trayParts),
  box: opensInParts(100, 50, '%', liftParts),
  envelope: {...opensInParts(180, 110, '°', envelopeParts), sheet: true, pose: o => '/' + pulled(o)},
}
// Boxes and envelopes go by their style, folders by shape, the rest by kind. The built-in models are not in the catalogue.
// A sketch of the agent has no kind of its own, so all of it goes by what it is.
function openingName(p) {
  if (p?.shape === 'box' || p?.style === 'envelope') return p.style
  if (p?.shape === 'folder') return 'folder'
  if (!p?.id.startsWith('draft')) return ''
  return p.style === 'sticker' || p.style === 'spread' ? p.style : p.shape === 'book' ? 'cover' : p.profile && p.cap ? 'capOff' : ''
}
const openingFor = (kind, p) => p?.pieces ? assemblyOf(p)?.opening || null : [kind, openingName(p)].filter(n => Object.hasOwn(openings, n)).map(n => openings[n])[0] || null
const openingOf = o => openingFor(o?.kind, products[o?.kind])
const canFold = o => !!openingOf(o)
const folded = o => canFold(o) && Number.isFinite(o.fold) ? Math.min(openingOf(o).max, Math.max(0, o.fold)) : null
// How far the sheet is out of an envelope, 0-100%. Only a fully open flap lets it pass.
const pulled = o => openingOf(o)?.sheet && folded(o) === openingOf(o).max && Number.isFinite(o.pull) ? Math.min(100, Math.max(0, o.pull)) : 0
// {start}: where the saved model stands when it is not closed.
const foldAngle = o => folded(o) ?? openingOf(o)?.start ?? (products[o.kind]?.open ? 180 : 0)
// {controls}: parts with names of their own, each on its own slider. {apart} is kept only while they are not equally far open.
const apartOf = o => {
  const controls = folded(o) !== null && openingOf(o).controls, at = o.apart
  return controls && Array.isArray(at) && at.length === controls.length && at.every(Number.isFinite) ? at.map((v, i) => Math.min(controls[i].max, Math.max(0, v))) : null
}
const partPlaces = o => apartOf(o) ?? openingOf(o)?.controls?.map(({max}) => foldAngle(o) / openingOf(o).max * max) ?? null
// {"Drawer": 100, "Doors": "open"} as [number of the control, place]. Null when a name or a place does not fit.
function readParts(raw, controls) {
  if (!controls || !raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const list = Object.entries(raw).map(([name, value]) => {
    const i = controls.findIndex(c => c.name.toLowerCase() === name.trim().toLowerCase()), max = controls[i]?.max
    const at = value === 'closed' ? 0 : value === 'partly' ? Math.round(max / 2) : value === 'open' ? max : value
    return Number.isFinite(at) && at >= 0 && at <= max ? [i, at] : null
  })
  return list.length && !list.includes(null) ? list : null
}
const isFolder = o => products[o?.kind]?.shape === 'folder'
// A new folder comes partly open.
const newFold = 110
// The turn a standing folder needs at its angle: both covers of a pocket folder face the front,
// the other folder keeps the cover with its artwork there.
function foldYaw(o) {
  if (!isFolder(o)) return 0
  const a = foldAngle(o), half = Math.min(a, 180 - a) / 2
  return products[o.kind].open ? -half : a + half
}
// Models with a mesh of their own instead of the one all objects of the kind share.
const ownMesh = o => !!paperStack(o) || folded(o) !== null
// The width of paper that bends on each side of the spine of an open folder, mm. The pockets begin next to it.
const foldBend = .5
// Cuts the triangles along lines x = const, so a flat sheet can bend there. The print stays where it is.
function sliceAcross(geo, lines) {
  const names = ['position', 'normal', 'uv'], out = [[], [], []], groups = [], {position, normal, uv} = geo.attributes
  const corner = i => [position.getX(i), position.getY(i), position.getZ(i), normal.getX(i), normal.getY(i), normal.getZ(i), uv.getX(i), uv.getY(i)]
  const keep = (points, line, side) => points.flatMap((a, i) => {
    const b = points[(i + 1) % points.length], p = (a[0] - line) * side, q = (b[0] - line) * side
    return [...(p >= 0 ? [a] : []), ...(p * q < 0 ? [a.map((v, j) => v + (b[j] - v) * p / (p - q))] : [])]
  })
  const ends = [-1e9, ...lines, 1e9]
  for (const {start, count, materialIndex} of geo.groups) {
    const first = out[0].length / 3
    for (let i = start; i < start + count; i += 3) for (let j = 1; j < ends.length; j++) {
      const points = keep(keep([0, 1, 2].map(n => corner(i + n)), ends[j - 1], 1), ends[j], -1)
      for (let n = 2; n < points.length; n++) for (const v of [points[0], points[n - 1], points[n]]) {
        out[0].push(...v.slice(0, 3))
        out[1].push(...v.slice(3, 6))
        out[2].push(...v.slice(6))
      }
    }
    groups.push([first, out[0].length / 3 - first, materialIndex])
  }
  names.forEach((name, i) => geo.setAttribute(name, new position.constructor(new Float32Array(out[i]), i < 2 ? 3 : 2)))
  geo.clearGroups()
  for (const g of groups) geo.addGroup(...g)
  return geo
}
// The folder before it is folded, its parts in the axes of the object. Artwork, clicks and saved anchors use
// these coordinates at every angle: an open folder lies flat here, a closed one is closed.
const foldRests = new WeakMap()
function foldRest(p) {
  if (foldRests.has(p)) return foldRests.get(p)
  const k = productScale(p), [w, h, d] = p.size, model = buildProduct(p), rest = new T.Group()
  const parts = [...model.children]
  if (p.open) {
    const steps = 8, lines = Array.from({length: steps + 1}, (_, i) => p.spine / 2 + foldBend * i / steps)
    sliceAcross(parts[0].geometry, [...lines.map(x => -x).reverse(), ...lines].map(x => x * k))
    // The bottom and the sides of a pocket are thinner than a pixel. Lit apart from the front they break into dashes on a turned cover.
    for (const {geometry: {attributes: {normal}}} of parts.slice(2))
      for (let i = 0; i < normal.count; i++) if (normal.getY(i) < -.3 || Math.abs(normal.getX(i)) > .3) normal.setXYZ(i, 0, 0, 1)
  } else {
    // This folder has no pockets. The old closed model has one between its covers, where nobody sees it.
    parts.length = 3
    const [, back, spine] = parts, body = back.material, far = -p.spine - d
    const add = (geo, mat, x, y, z) => {
      const mesh = new T.Mesh(geo, mat)
      mesh.position.set(x * k, y * k, z * k)
      parts.push(mesh)
    }
    // The solid spine becomes a strip of the same paper with the same outer side.
    spine.geometry = new T.RoundedBoxGeometry(d * k, h * k, (p.spine + d) * k, 1, 0)
    spine.position.x = (d - w) / 2 * k
    // Round corners close the gaps that open at the two folds. They are no side for artwork.
    for (const z of [0, far]) add(new T.CylinderGeometry(d * k * .49, d * k * .49, h * k, 16).toNonIndexed(), {...body, renderSlot: body.slot}, (d - w) / 2, h / 2, z)
  }
  for (const part of parts) {
    part.updateMatrix()
    rest.add(new T.Mesh(part.geometry.clone().applyMatrix4(part.matrix), part.material))
  }
  foldRests.set(p, rest)
  return rest
}
// How the paper at x of one part stands at this angle: a turn and a shift from the folder before it is folded.
// One cover stays in its place and the other one turns, like a book on a table. The whole stays centred.
function foldFrames(p, angle) {
  const k = productScale(p), [w, , d] = p.size.map(v => v * k), spine = p.spine * k, bend = foldBend * k, id = new T.Group().matrix
  const turn = (a, from, to) => id.clone().makeRotationY(a).setPosition(to.x, 0, to.z).multiply(id.clone().makeTranslation(-from.x, 0, -from.z))
  let place, reach
  if (p.open) {
    const half = (180 - angle) / 2 * Math.PI / 180, edge = spine / 2 + bend
    place = (child, x) => {
      let left = edge - x, a = 0, at = {x: edge, z: 0}
      if (left <= 0) return id
      for (const [length, bow] of [[bend, half], [spine, 0], [bend, half], [Infinity, 0]]) {
        const go = Math.min(left, length), next = a + bow * go / length || a, r = length / bow
        at = bow ? {x: at.x - r * (Math.sin(next) - Math.sin(a)), z: at.z + r * (Math.cos(a) - Math.cos(next))}
          : {x: at.x - go * Math.cos(a), z: at.z + go * Math.sin(a)}
        a = next
        if (!(left -= go)) break
      }
      return turn(a, {x, z: 0}, at)
    }
    reach = [[0, -w - spine / 2, 0], [0, -edge, 0], [0, 0, 0], [0, w + spine / 2, 0]]
  } else {
    const a = -angle * Math.PI / 180, low = {x: (d - w) / 2, z: -spine - d}, high = {x: low.x, z: 0}
    const strip = turn(a / 2, low, low), up = new T.Vector3(high.x, 0, 0).applyMatrix4(strip), cover = turn(a, high, up)
    place = child => [cover, id, strip, cover, id][child]
    reach = [[0, -w / 2, 0], [0, w / 2, 0], [1, -w / 2, low.z], [1, w / 2, low.z]]
  }
  // Turned about this point a standing folder stays where it is. At the end of the slider the depth is the one of the old model.
  const ends = reach.map(([child, x, z]) => new T.Vector3(x, 0, z).applyMatrix4(place(child, x)))
  const mid = key => ends.reduce(([low, high], v) => [Math.min(low, v[key]), Math.max(high, v[key])], [Infinity, -Infinity]).reduce((a, b) => a + b) / 2
  const middle = id.clone().makeTranslation(-mid('x'), 0, (p.open ? 0 : -(spine + d) / 2) - mid('z'))
  return (child, x) => middle.clone().multiply(place(child, x))
}
// Takes a copy of flat geometry to the folded folder. {child} tells the part of every vertex.
function foldGeometry(flat, frame, child) {
  const geo = flat.clone(), {position, normal} = geo.attributes, v = new T.Vector3()
  for (let i = 0; i < position.count; i++) {
    const m = frame(child(i), position.getX(i), position.getY(i))
    position.setXYZ(i, ...v.fromBufferAttribute(position, i).applyMatrix4(m).toArray())
    normal.setXYZ(i, ...v.fromBufferAttribute(normal, i).transformDirection(m).toArray())
  }
  return geo
}
function buildOpened(o) {
  const {rest: whole, frames} = openingOf(o), rest = whole(o.kind, o), frame = frames(o.kind, folded(o), o), group = new T.Group()
  group.name = o.kind
  rest.children.forEach((part, child) => {
    const mesh = new T.Mesh(foldGeometry(part.geometry, frame, () => child), part.material)
    // Only parts that stay in place can have a pose of their own.
    mesh.position.copy(part.position)
    mesh.quaternion.copy(part.quaternion)
    group.add(mesh)
  })
  const {geometry} = group.children[0], {width, height, depth} = geometry.parameters
  geometry.fold = {rest, frame, patches: new Map()}
  // A copied geometry shares its data with the others of this kind, and each of them may stand another way.
  geometry.userData = {...geometry.userData}
  // The wall of a round object finds the place of its artwork by the profile.
  if (geometry.userData.profile) return group
  const cover = rest.moves && new T.Box3().setFromBufferAttribute(rest.children[0].geometry.attributes.position)
  geometry.userData.surface = (u, v) => {
    // Bent paper knows its own surface.
    const p = rest.surface?.(u, v)
    if (p) return p.applyMatrix4(frame(rest.front?.(p.x, p.y) ?? 0, p.x, p.y))
    const x = (u - .5) * width, y = v * height
    return new T.Vector3(x, y, rest.face ?? (cover ? cover.max.z : depth / 2)).applyMatrix4(frame(rest.front?.(x, y) ?? 0, x))
  }
  return group
}

// Things that open in rigid parts. The outer sides are the triangles of the closed model, cut where the parts
// come apart, so a closed box looks as before. The cuts get the thickness of the board, and the inside gets walls.
// Lengths are millimetres. A corner is [x, y, z, normal, u, v], a triangle is {mat, v: three corners}.
// Materials: 0-5 the six sides as in the closed model, then trim, detail and the bare board.
const boardMat = 8, axisNames = ['X', 'Y', 'Z']
function looseTriangles(mesh, unit) {
  mesh.updateMatrix()
  const geo = mesh.geometry.clone().applyMatrix4(mesh.matrix), {position, normal, uv} = geo.attributes, many = Array.isArray(mesh.material)
  const at = i => geo.index ? geo.index.array[i] : i
  return (many ? geo.groups : [{start: 0, count: geo.index?.count ?? position.count}]).flatMap(({start, count, materialIndex}) =>
    Array.from({length: count / 3}, (_, n) => ({mat: many ? materialIndex : 5 + mesh.material.slot, v: [0, 1, 2].map(j => {
      const i = at(start + n * 3 + j)
      return [position.getX(i) / unit, position.getY(i) / unit, position.getZ(i) / unit, normal.getX(i), normal.getY(i), normal.getZ(i), uv.getX(i), uv.getY(i)]
    })})))
}
// Cuts triangles at a plane across an axis: what is below it and what is above.
function cutTriangles(list, axis, at) {
  const sides = [[], []]
  for (const {mat, v} of list) {
    const far = v.map(c => c[axis] - at)
    if (Math.max(...far) <= 1e-6) sides[0].push({mat, v})
    else if (Math.min(...far) >= -1e-6) sides[1].push({mat, v})
    else sides.forEach((side, i) => {
      const sign = i ? 1 : -1, points = v.flatMap((a, j) => {
        const b = v[(j + 1) % 3], p = far[j] * sign, q = far[(j + 1) % 3] * sign
        return [...(p >= 0 ? [a] : []), ...(p * q < 0 ? [a.map((c, n) => c + (b[n] - c) * p / (p - q))] : [])]
      })
      for (let n = 2; n < points.length; n++) side.push({mat, v: [points[0], points[n - 1], points[n]]})
    })
  }
  return sides
}
// The part of the triangles between these limits, [axis, from, to], and the rest.
function cutOut(list, ...limits) {
  const rest = []
  for (const [axis, from, to] of limits) for (const [at, keep] of [[from, 1], [to, 0]]) {
    if (!Number.isFinite(at)) continue
    const sides = cutTriangles(list, axis, at)
    rest.push(...sides[1 - keep])
    list = sides[keep]
  }
  return [list, rest]
}
// A flat face across an axis. The outline goes round in the next two axes; with {inner} it is a ring.
function flatFace(axis, at, facing, outline, inner, mat = boardMat) {
  const b = (axis + 1) % 3, c = (axis + 2) % 3, low = [0, 1].map(i => Math.min(...outline.map(p => p[i])))
  const size = [0, 1].map(i => Math.max(...outline.map(p => p[i])) - low[i])
  const corner = p => {
    const v = [0, 0, 0, 0, 0, 0, ...p.map((x, i) => (x - low[i]) / size[i])]
    v[axis] = at; v[b] = p[0]; v[c] = p[1]; v[3 + axis] = facing
    return v
  }
  const list = []
  const add = (...points) => {
    const [p, q, r] = points
    if (Math.abs((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])) > 1e-9) list.push({mat, v: (facing > 0 ? points : points.reverse()).map(corner)})
  }
  outline.forEach((p, i) => {
    const j = (i + 1) % outline.length, q = outline[j]
    if (inner) { add(p, q, inner[j]); add(p, inner[j], inner[i]) }
    else if (i && j) add(outline[0], p, q)
  })
  return list
}
const square = ([a, b], [c, d]) => [[a, c], [b, c], [b, d], [a, d]]
const roundSquare = ([a, b], [c, d], r) => [[b - r, c + r, -90], [b - r, d - r, 0], [a + r, d - r, 90], [a + r, c + r, 180]].flatMap(([x, y, from]) =>
  [0, 22.5, 45, 67.5, 90].map(step => [x + r * Math.cos((from + step) * Math.PI / 180), y + r * Math.sin((from + step) * Math.PI / 180)]))
const within = (outline, ...ranges) => outline.map(p => p.map((x, i) => Math.min(ranges[i][1], Math.max(ranges[i][0], x))))
// The six sides of a block, or the walls of a hollow seen from inside. {open} are the sides that are not there.
const blockFaces = (low, high, facing, ...open) => [0, 1, 2].flatMap(axis => [-1, 1].flatMap(sign => {
  const [b, c] = [(axis + 1) % 3, (axis + 2) % 3]
  return open.some(([a, s]) => a === axis && s === sign) ? [] :
    flatFace(axis, (sign < 0 ? low : high)[axis], sign * facing, square([low[b], high[b]], [low[c], high[c]]))
}))
const hollow = (low, high, ...open) => blockFaces(low, high, -1, ...open)
// A piece of board with this outline between two planes across an axis.
function board(axis, from, to, outline) {
  const b = (axis + 1) % 3, c = (axis + 2) % 3
  return [...flatFace(axis, from, -1, outline), ...flatFace(axis, to, 1, outline), ...outline.flatMap((p, i) => {
    const q = outline[(i + 1) % outline.length], length = Math.hypot(q[0] - p[0], q[1] - p[1])
    const [k, l, m, n] = [[p, from, 0, 0], [q, from, 1, 0], [q, to, 1, 1], [p, to, 0, 1]].map(([s, at, u, v]) => {
      const w = [0, 0, 0, 0, 0, 0, u, v]
      w[axis] = at; w[b] = s[0]; w[c] = s[1]; w[3 + b] = (q[1] - p[1]) / length; w[3 + c] = (p[0] - q[0]) / length
      return w
    })
    return [{mat: boardMat, v: [k, l, m]}, {mat: boardMat, v: [k, m, n]}]
  })]
}
// The round fold that closes the gap where a lid turns.
const foldLine = (axis, [y, z], r, from, to) => board(axis, from, to,
  Array.from({length: 16}, (_, i) => [y + r * Math.cos(i * Math.PI / 8), z + r * Math.sin(i * Math.PI / 8)]))
const shiftBy = (x, y, z) => new T.Group().matrix.clone().makeTranslation(x, y, z)
const turnAround = (axis, [x, y, z], degrees) => shiftBy(x, y, z)
  .multiply(new T.Group().matrix.clone()['makeRotation' + axisNames[axis]](degrees * Math.PI / 180)).multiply(shiftBy(-x, -y, -z))

// A copy of the geometry with these triangles in place of its own.
function trianglesGeometry(base, faces, k) {
  const geo = base.clone(), sorted = [...faces].sort((a, b) => a.mat - b.mat), attribute = geo.attributes.position.constructor
  const corners = sorted.flatMap(t => t.v), take = (from, to, by = 1) => new Float32Array(corners.flatMap(c => c.slice(from, to).map(x => x * by)))
  geo.setIndex(null)
  geo.clearGroups()
  for (const [name, data, size] of [['position', take(0, 3, k), 3], ['normal', take(3, 6), 3], ['uv', take(6, 8), 2]]) geo.setAttribute(name, new attribute(data, size))
  sorted.forEach(({mat}, i) => {
    const last = geo.groups.at(-1)
    if (last?.materialIndex === mat) last.count += 3
    else geo.addGroup(i * 3, 3, mat)
  })
  return geo
}
function opensInParts(max, half, unit, parts) {
  const rests = new Map(), scale = kind => products[kind] ? productScale(products[kind]) : 1
  const rest = kind => {
    // A saved sketch may come back with the same name and another size.
    const known = rests.get(kind)
    if (known && known.of === products[kind]) return known
    const k = scale(kind), model = buildObject(kind), group = new T.Group(), first = model.children[0]
    const {pieces, front, face, surface} = parts(products[kind], model.children.map(mesh => looseTriangles(mesh, k)))
    const sides = Array.isArray(first.material) ? first.material : Array(6).fill(first.material)
    const materials = [...sides, ...[1, 2, 3].map(slot => ({slot, side: 0, renderSlot: slot}))]
    // The sides of a box are for artwork, its inside takes only what a person puts there.
    const full = pieces.filter(piece => piece.faces.length)
    for (const {faces} of full) group.add(new T.Mesh(trianglesGeometry(first.geometry, faces, k), materials))
    group.of = products[kind]
    if (face) group.face = face * k
    group.moves = full.map(piece => piece.move)
    if (surface) group.surface = (u, v) => surface(u, v).multiplyScalar(k)
    group.front = front && ((x, y) => { const child = full.indexOf(front(x / k, y / k)); return child < 0 ? 0 : child })
    rests.set(kind, group)
    return group
  }
  const frames = (kind, angle, o) => {
    const k = scale(kind), known = new Map(), places = rest(kind).moves.map(move => {
      if (!known.has(move)) {
        const toUnits = m => { for (const i of [12, 13, 14]) m.elements[i] *= k; return m }
        const m = move ? move(angle, o) : shiftBy(0, 0, 0)
        // Paper that bows has another place at every point.
        known.set(move, typeof m === 'function' ? (x = 0, y = 0) => toUnits(m(x / k, y / k)) : (m => () => m)(toUnits(m)))
      }
      return known.get(move)
    })
    return (child, x, y) => places[child](x, y)
  }
  return {max, half, unit, rest, frames, parts: true}
}
// The two shells of a carton without their walls inside, the strip behind the seam and the drawn lines.
function cartonShells(p, meshes, board) {
  // A small box has thinner walls.
  const [w, h, d] = p.size, round = Math.max(p.radius || 0, .4), t = Math.max(Math.min(board, Math.min(w, h, d) * .1), round + .4), e = (round + t) / 2, gap = Math.min(1, d * .012)
  const shells = meshes.slice(0, 2).map(list => cutOut(list, [0, e - w / 2, w / 2 - e], [1, e, h - e], [2, e - d / 2, d / 2 - e])[1])
  const upright = p.style === 'drawer' || p.style === 'sleeve', axis = upright ? 0 : 1, seam = upright ? w / 2 - p.seam : h - p.seam
  if (p.snug && !upright) return {shells: [...shells, []], w, h, d, t, r: round}
  const low = [e - w / 2, e, e - d / 2], high = [w / 2 - e, h - e, d / 2 - e]
  low[axis] = seam - gap * 1.5
  high[axis] = Math.min(high[axis], seam + gap * 1.5)
  // The lines lie in the plane of the board, where they show in patches. A hair further out they are whole.
  const sides = [[-w / 2, w / 2], [0, h], [-d / 2, d / 2]], out = v => v.map((x, i) => i > 2 ? x : x + .03 * ((x > sides[i][1] - .01) - (x < sides[i][0] + .01)))
  const lines = meshes.slice(3).flat().map(f => ({...f, v: f.v.map(out)}))
  shells[0].push(...blockFaces(low, high, 1, [axis, -1], [axis, 1]).map(f => ({...f, mat: 6})), ...lines)
  return {shells, w, h, d, t, r: round}
}
// A tongue on the free edge of a lid. It stands square to the lid and gives way while it would cut into the wall.
const tongueMove = (lid, at, reach, drop, length) => angle => {
  const a = angle * Math.PI / 180, room = Math.max(0, reach * (1 - Math.cos(a)) - drop * Math.sin(a)) / length
  const lean = room >= 1 ? angle : Math.min(angle, Math.asin(room) * 180 / Math.PI)
  const to = new T.Vector3(...at).applyMatrix4(lid(angle))
  return turnAround(0, to.toArray(), -lean).multiply(shiftBy(to.x - at[0], to.y - at[1], to.z - at[2]))
}
// The flap turns up on the edge of the address side and its fold unrolls. The mouth of the pocket opens after it,
// and a sheet of A4 folded in three slides out. The sheet needs more room than the closed model has.
function envelopeParts(p) {
  const room = .45, r = p.board / 2, step = p.board + .06, [w, h] = p.opening, face = p.size[2] - r
  const R = (3 * step + room) / 2, y0 = h - r - R, z0 = face - R
  const [ink, body, trim] = buildProduct({...p, room}).children.map(mesh => looseTriangles(mesh, productScale(p)))
  const turn = angle => shiftBy(0, 0, -.02 * angle / 180).multiply(turnAround(0, [0, y0, z0], angle))
  // The fold is a row of narrow strips. The flap takes them along one after another, the rest stay flat on the edge.
  const stops = [0, .17, .33, .5, .67, .83, 1], fold = stops.slice(1).map(() => []), flap = []
  for (const t of trim) {
    const [y, z] = [1, 2].map(i => t.v.reduce((sum, c) => sum + c[i], 0) / 3), at = Math.atan2(y - y0, z - z0) / Math.PI
    if (y < y0) flap.push(t)
    else fold[Math.max(0, stops.findIndex(s => s > at) - 1)].push(t)
  }
  // The back panel bows out in the middle, as far as the flap above it lets it.
  const back = body.filter(t => t.v.every(c => c[2] < face - 2 * step - room + r + .01)), walls = body.filter(t => !back.includes(t))
  const half = w / 2 - p.folds.sides
  const bow = angle => {
    const a = angle * Math.PI / 180
    const free = a < 1.5 ? R * Math.cos(a) + (R * Math.sin(a) - .12) * Math.tan(a) - R - .06 : 3, deep = Math.min(3, Math.max(0, free * .7))
    const at = (x, y) => Math.abs(x) < half && y > 0 ? -deep * (1 + Math.cos(Math.PI * x / half)) / 2 * (y / h) ** 2 : 0
    return (x, y) => {
      const tilt = [[at(x + .1, y) - at(x - .1, y), 1], [at(x, y + .1) - at(x, y - .1), 0]].map(([d, i]) => [Math.atan(d / .2), i])
      return shiftBy(0, 0, at(x, y)).multiply(turnAround(1, [x, y, 0], -tilt[0][0] * 180 / Math.PI)).multiply(turnAround(0, [x, y, 0], tilt[1][0] * 180 / Math.PI))
    }
  }
  // Three layers with a fold below and one above. The last layer ends a little short, as in a letter folded by hand.
  const [wide, tall] = [w - 10, h * .9], low = 2, out = (tall - 2) / 100, thick = .09, layer = .105, front = face - r - .13
  const plate = (i, from, to) => board(2, front - i * layer - thick, front - i * layer, square([-wide / 2, wide / 2], [from, to]))
  const crease = (y, i) => foldLine(0, [y, front - (i + 1) * layer + (layer - thick) / 2], (layer + thick) / 2, -wide / 2, wide / 2)
  const edge = (layer + thick) / 2
  const sheet = [...plate(0, low + edge, low + tall), ...plate(1, low + edge, low + tall - edge), ...plate(2, low + 1.5, low + tall - edge),
    ...crease(low + edge, 0), ...crease(low + tall - edge, 1)].map(f => ({...f, mat: 7}))
  return {face: p.size[2], pieces: [
    {faces: ink}, {faces: walls}, {faces: back, move: bow}, {faces: flap, move: turn},
    ...fold.map((faces, i) => ({faces, move: angle => turn(Math.max(0, angle - 180 * (1 - stops[i + 1])))})),
    {faces: sheet, move: (angle, o) => shiftBy(0, pulled(o) * out, 0)},
  ]}
}
// The front panel turns up on its upper edge, with ears at the sides and a tongue below.
function mailerParts(p, meshes) {
  const {shells, w, h, d, t, r} = cartonShells(p, meshes, 3), z = d / 2 - t, top = h - r, thick = t * .6, x = w / 2 - t
  const lid = angle => turnAround(0, [0, top, d / 2 - r], -angle)
  const [covers, walls] = [0, 1].map(i => shells.map(list => cutOut(list, [2, z, Infinity], [1, -Infinity, top])[i]))
  const outline = roundSquare([-w / 2, w / 2], [0, h], r), long = Math.min(d * .55, h * .4), deep = Math.min(d * .6, h * .4, 40)
  const reach = top - t - .2, end = Math.sqrt(reach ** 2 - (deep + t - r) ** 2) - 2, slant = deep * .25
  const ear = side => board(0, ...[side * (x - .3), side * (x - .3 - thick)].sort((a, b) => a - b),
    [[top - end, z], [top - end + slant, z - deep], [top - t - 2 - slant, z - deep], [top - t - 2, z]])
  const inside = x - thick - 1.3, tongue = [[z, -inside], [z, inside], [z - long, inside - long * .2], [z - long, long * .2 - inside]]
  const front = {faces: covers[0], move: lid}
  return {front: (_, y) => y < top ? front : null, pieces: [
    ...walls.map(faces => ({faces})), front, {faces: covers[1], move: lid},
    {faces: [...hollow([-x, t, t - d / 2], [x, h - t, z], [2, 1]), ...flatFace(2, z, 1, outline, within(outline, [-x, x], [t, h - t])),
      ...flatFace(1, top, -1, square([z, d / 2], [-w / 2, w / 2])), ...foldLine(0, [top, d / 2 - r], r * .97, .2 - w / 2, w / 2 - .2)]},
    {faces: [...flatFace(2, z, -1, within(outline, [-w / 2, w / 2], [0, top])), ...flatFace(1, top, 1, square([z, d / 2], [-w / 2, w / 2]))], move: lid},
    {faces: ear(-1), move: lid}, {faces: ear(1), move: lid},
    {faces: board(1, t + .2, t + .2 + thick, tongue), move: tongueMove(lid, [0, t + .2, z], reach, t - r, long)},
  ]}
}
// The front panel turns like the cover of a book. The flap with the magnet goes with it.
function giftParts(p, meshes) {
  const {shells, w, h, d, t, r} = cartonShells(p, meshes, 2), z = d / 2 - t, edge = r - w / 2, x = w / 2 - t
  const lid = angle => turnAround(1, [edge, 0, d / 2 - r], -angle)
  const cut = shells.map(list => {
    const [cover, rest] = cutOut(list, [2, z, Infinity], [0, edge, Infinity]), [flap, walls] = cutOut(rest, [0, x, Infinity], [2, -z, Infinity])
    return {cover: [...cover, ...flap], walls}
  })
  const front = {faces: cut[0].cover, move: lid}, outline = roundSquare([-w / 2, w / 2], [0, h], r), rim = within(outline, [-w / 2, x], [0, h])
  return {front: x => x > edge ? front : null, pieces: [
    ...cut.map(({walls}) => ({faces: walls})), front, {faces: cut[1].cover, move: lid},
    {faces: [...hollow([t - w / 2, t, -z], [x - t, h - t, z], [2, 1]), ...flatFace(2, z, 1, rim, within(rim, [t - w / 2, x - t], [t, h - t])),
      ...flatFace(0, x, 1, square([0, h], [-z, z])), ...flatFace(2, -z, 1, square([x, w / 2], [0, h])),
      ...flatFace(0, edge, 1, square([0, h], [z, d / 2])), ...foldLine(1, [d / 2 - r, edge], r * .97, .2, h - .2)]},
    {faces: [...flatFace(2, z, -1, within(outline, [edge, x], [0, h])), ...flatFace(0, edge, -1, square([0, h], [z, d / 2]))], move: lid},
    {faces: [...flatFace(0, x, -1, square([0, h], [-z, z])), ...flatFace(2, -z, -1, square([x, w / 2], [0, h]))], move: lid},
  ]}
}

// Things with a lid: 0 is on, 100 is off and next to the body on the floor. In between the lid goes up along the
// neck, then aside and down. Millimetres, heights from the rim of the closed model. {neck} is what the lid hides:
// radius, height over the rim, wall. {thread} is cut on the neck or on the {plug} of a stopper: from, to, pitch, depth.
// {plug} and {hollow}, the room in a lid: radius, depth. {rim} rounds a paper edge inwards. {side} is where the lid
// goes. {hang}: the swept parts from this one on hang from the lid and lie down around {pivot}.
const lids = {
  mirage: {neck: [17.6, 17, 3.6], thread: [2.5, 14.5, 4, 1.3], hollow: [19.4, 20]},
  nalgene: {neck: [27.6, 15, 1.8], thread: [2, 13, 4.5, 1.8], hollow: [29.9, 17.5]},
  officina: {plug: [15.2, 11]},
  ampoule: {neck: [17.4, 14, 1.8], thread: [2, 12.5, 3.4, 1.1], hollow: [19, 17]},
  dropperRound: {thread: [-9.5, -1.5, 3, 1.1], hollow: [10.3, .4]},
  dropperHeavy: {thread: [-10.5, -1.5, 3, 1.1], hollow: [9.5, .4]},
  cupLatte: {rim: [[42.3, -.15], [41.6, -.6], [41.15, -1.4], [40.95, -2.5]]},
  flaskCord: {neck: [20.8, 15, .8], thread: [2, 13, 3.6, .9], hollow: [22, 18], side: [-.9, .43], hang: 1, pivot: [-28, 244.7]},
  flaskHook: {plug: [15, 14], thread: [-12, -2, 3.4, .9], hang: 2, pivot: [22, 226]},
  flaskStrainer: {neck: [29.4, 9, 1.8], thread: [1.5, 7.8, 3.6, .9], hollow: [30.7, 11.5], flange: true},
  creamJar: {neck: [24.84, 10.1, 4.8], thread: [1.2, 9, 4.23, 1.2], hollow: [26.6, 10.16]},
  balmStick: {neck: [13.2, 11.6, 1.2], thread: [2, 10, 2.6, .8], hollow: [14.2, 35.8]},
}
lids.ampouleSatin = lids.ampouleRibs = lids.ampoule
// A sketch gets its neck from its own numbers. A cap wider than the mouth goes over a neck, a narrower one is a stopper.
function lidOf(p) {
  if (!p?.id.startsWith('draft') || !p.cap) return lids[p?.id]
  const [R, H] = p.profile.at(-1), { radius, height: h } = p.cap
  if (p.shape === 'cup') return {}
  if (radius < R * .97) {
    const deep = Math.min(14, H * .2), room = Math.min(R, ...p.profile.filter(q => q[1] > H - deep).map(q => q[0]), radiusAt(p.profile, H - deep)) - p.wall - .3
    return room < 1.5 ? {} : { plug: [Math.min(room, radius), deep] }
  }
  const room = radius - Math.min(2, Math.max(.4, radius * .08)), n = Math.min(R - .5, room - 1.6), up = Math.min(16, h * .62)
  if (h < 4 || n < 2) return {}
  const neck = { neck: [n, up, Math.min(p.wall, n * .3)], hollow: [room, Math.min(h - 1.2, up + 2)] }
  return up < 4 ? neck : { ...neck, thread: [up * .15, up - 1.2, Math.min(4.5, Math.max(1.2, up * .28)), Math.min(1.3, n * .06, room - n - .2)] }
}
// Glass is drawn in the order of its triangles. A wall turned from the outside in has to start with the inside.
function insideFirst({index: {array}}, rows) {
  const old = array.slice(), step = (rows - 1) * 6, turns = old.length / step
  for (let row = 0, at = 0; row < rows - 1; row++) for (let i = 0; i < turns; i++, at += 6) {
    const from = i * step + (rows - 2 - row) * 6
    array.set(old.subarray(from, from + 6), at)
  }
}
// Rows for a thread on the straight stretch of an outline that holds it.
function threadRows(points, [from, to, pitch]) {
  const i = points.findIndex((a, j) => points[j + 1] && a[1] <= from && points[j + 1][1] >= to), rows = Math.ceil((to - from) / pitch * 10)
  return {points: [...points.slice(0, i + 1), ...Array.from({length: rows + 1}, (_, j) => {
    const y = from + (to - from) * j / rows
    return [radiusAt([points[i], points[i + 1]], y), y]
  }), ...points.slice(i + 1)], first: i + 1, last: i + 1 + rows}
}
// Raises a right-hand thread on these rows of a turned part. It runs out at both ends.
function cutThread(geo, {points, first, last}, [from, to, pitch, depth], k) {
  const {position, normal, uv} = geo.attributes, ease = v => { const x = Math.min(1, Math.max(0, v)); return x * x * (3 - 2 * x) }
  const rise = (y, a) => depth * ease((Math.cos(2 * Math.PI * ((y - from) / pitch - a)) + .35) / .9) * ease((y - from) / pitch * 1.6) * ease((to - y) / pitch * 1.6)
  for (let i = 0; i < position.count; i++) {
    const row = i % points.length
    if (row < first || row > last) continue
    const [r, y] = points[row], a = uv.getX(i), s = Math.sin(a * 2 * Math.PI), c = Math.cos(a * 2 * Math.PI), radius = r + rise(y, a), e = 1e-3
    const up = (rise(y + e, a) - rise(y - e, a)) / (2 * e), round = (rise(y, a + e) - rise(y, a - e)) / (4 * Math.PI * e * radius), l = Math.hypot(1, up, round)
    position.setXYZ(i, radius * s * k, y * k, radius * c * k)
    normal.setXYZ(i, (s - round * c) / l, -up / l, (c + round * s) / l)
  }
}
const threadOf = ({thread: t}, H) => t && [H + t[0], H + t[1], t[2], t[3]]
// The underside of a lid from the axis to its foot. The closed model has a flat disk there.
function lidInside({hollow, plug}, H, foot = H) {
  if (plug) return [[0, H - plug[1]], [plug[0] - 1, H - plug[1]], [plug[0] - .3, H - plug[1] + .3], [plug[0], H - plug[1] + 1], [plug[0], foot - .05], [plug[0] + .05, foot]]
  if (hollow) return [[0, H + hollow[1]], [hollow[0] - .05, H + hollow[1]], [hollow[0], H + hollow[1] - .05], [hollow[0], foot + .3], [hollow[0] + .2, foot]]
  return [[0, foot]]
}
// The built-in bottle has no neck and no inside. They come under the cap, and the cap becomes hollow.
function openBottle() {
  const model = buildObject('bottle'), [body, , plate, core] = model.children, T2 = 3.57, wall = .062
  const turned = points => new T.LatheGeometry(points.map(([x, y]) => new T.Vector2(x, y)), 128)
  const replace = (mesh, points) => { mesh.geometry = turned(points); mesh.position.set(0, 0, 0) }
  replace(plate, [[.46, 3.115], [.522, 3.115], [.525, 3.118], [.525, 3.162], [.522, 3.165], [.46, 3.165]])
  replace(core, [[0, 3.63], [.499, 3.63], [.5, 3.629], [.5, 3.171], [.501, 3.17], [.531, 3.17], [.532, 3.171], [.532, 3.659], [.531, 3.66], [0, 3.66]])
  model.children.slice(3).forEach(part => { part.userData.moves = 'cap' })
  const outline = body.geometry.userData.profile, thread = [3.24, 3.49, .095, .027]
  const rows = threadRows([[.48, 3.18], [.458, 3.185], [.455, 3.19], [.455, T2 - .02], [.449, T2 - .005], [.44, T2], [.425, T2], [.418, T2 - .008], [.418, 3.18],
    ...outline.filter(([r, y]) => r > .4 && y > .2 && y < 3.1).reverse().map(([r, y]) => [r - wall, y]), [.75, .17], [.73, .15], [.7, .14], [0, .14]], thread)
  const neck = new T.Mesh(turned(rows.points), {slot: 3, side: 0})
  cutThread(neck.geometry, rows, thread, 1)
  insideFirst(neck.geometry, rows.points.length)
  model.add(neck)
  return model
}
const shiftTo = ({x, y, z}) => shiftBy(x, y, z)
const softStep = v => { const x = Math.min(1, Math.max(0, v)); return x * x * (3 - 2 * x) }
const lidRests = new Map()
function lidRest(kind, o) {
  const p = products[kind], spec = p && o && typeof vialFinishes === 'object' && vialFinishes[kind] ? vessel(o) : p
  const key = [kind, spec?.wall, spec?.base].join('/'), known = lidRests.get(key)
  if (known && known.of === p) return known
  const k = p ? productScale(p) : 1, lid = p ? lidOf(p) : {}, rest = new T.Group(), spots = {body: [], cap: [], hang: []}
  const model = p ? buildProduct({...spec, print: printWindow(kind).wall, opened: true}) : openBottle()
  rest.moves = []
  for (const part of [...model.children]) {
    const {moves} = part.userData, {position} = part.geometry.attributes
    part.updateMatrix()
    for (let i = 0; i < position.count; i++) spots[moves || 'body'].push(new T.Vector3().fromBufferAttribute(position, i).applyMatrix4(part.matrix))
    // What stays keeps the axes it has in the closed model.
    rest.add(moves ? new T.Mesh(part.geometry.clone().applyMatrix4(part.matrix), part.material) : part)
    rest.moves.push(moves)
  }
  Object.assign(rest, {of: p, spots, top: Math.max(...spots.body.map(v => v.y)), lay: new T.Group().quaternion.clone()})
  const [x, z] = lid.side || [.9, .43]
  rest.side = new T.Vector3(x, 0, z).normalize()
  if (p?.dropper) {
    // A pipette lies on the edge of its closure and the tip of its tube, with the tip towards the viewer.
    const {skirt: [low], tube, collar} = p.dropper, tilt = Math.atan(((collar?.[0] ?? p.cap.radius) - tube[0] * .42) / (low - tube[1]))
    rest.lay.setFromUnitVectors(new T.Vector3(0, -1, 0), new T.Vector3(Math.cos(1.1) * Math.cos(tilt), -Math.sin(tilt), Math.sin(1.1) * Math.cos(tilt)))
  }
  if (lid.hang) {
    const pivot = [lid.pivot[0] * k, lid.pivot[1] * k, 0], floor = Math.min(...spots.cap.map(v => v.y)), v = new T.Vector3()
    const lowest = m => Math.min(...spots.hang.map(q => v.copy(q).applyMatrix4(m).y)) - floor
    if (p.id === 'flaskCord') {
      const turn = e => turnAround(1, pivot, -37 * e).multiply(turnAround(0, pivot, -90 * e)), up = -lowest(turn(1))
      rest.hang = e => shiftBy(0, up * e, 0).multiply(turn(e))
    } else {
      let angle = 0
      while (angle < 90 && lowest(turnAround(2, pivot, angle)) < 0) angle += .25
      rest.hang = e => turnAround(2, pivot, angle * e)
    }
  }
  lidRests.set(key, rest)
  return rest
}
// Where the lid is. It comes down to the floor under the body, whatever way the body lies.
function lidFrames(kind, value, o) {
  const rest = lidRest(kind, o), {body, cap} = rest.spots, k = products[kind] ? productScale(products[kind]) : .025, rad = Math.PI / 180
  const t = value / 100, aside = softStep((t - .5) / .275), down = softStep((t - .75) / .25), pose = new T.Group(), lid = new T.Group()
  pose.rotation.set((o?.pitch || 0) * rad, 0, (o?.roll || 0) * rad, 'YXZ')
  pose.scale.set(o?.scale ?? 1, o?.height ?? 1, o?.scale ?? 1)
  pose.updateMatrix()
  const lift = (rest.top + 8 * k - Math.min(...cap.map(v => v.y))) * softStep(t * 2), middle = new T.Box3().setFromPoints(cap).getCenter(new T.Vector3())
  lid.scale.copy(pose.scale)
  lid.quaternion.copy(pose.quaternion)
  const from = lid.position.copy(middle).setY(middle.y + lift).applyMatrix4(pose.matrix).clone()
  if (t > .5) {
    const stand = body.map(v => v.clone().applyMatrix4(pose.matrix)), laid = cap.map(v => v.clone().sub(middle).multiply(pose.scale).applyQuaternion(rest.lay))
    // Off a body that lies the lid goes on from the mouth, off one that stands to its side.
    const axis = new T.Vector3(0, 1, 0).applyQuaternion(pose.quaternion).setY(0), lies = axis.length() > .35, way = lies ? axis.normalize() : rest.side
    const to = lies ? new T.Vector3(0, rest.top, 0).applyMatrix4(pose.matrix).setY(0) : new T.Vector3()
    const reach = (list, d) => list.reduce((most, v) => Math.max(most, v.dot(d)), -Infinity), up = new T.Vector3(0, -1, 0)
    // Room for the eye too: a lid in front of a wide body would seem to touch it.
    to.addScaledVector(way, (reach(stand, way) - to.dot(way)) * 1.2 + 12 * k * pose.scale.x + reach(laid, way.clone().negate()))
    to.y = reach(laid, up) - reach(stand, up)
    lid.position.set(from.x + (to.x - from.x) * aside, from.y + (to.y - from.y) * down, from.z + (to.z - from.z) * aside)
    lid.quaternion.slerp(rest.lay, aside)
  }
  lid.updateMatrix()
  const place = pose.matrix.clone().invert().multiply(lid.matrix).multiply(shiftTo(middle.negate()))
  const places = {cap: place, hang: rest.hang && place.clone().multiply(rest.hang(softStep(t * 2 - 1)))}, still = shiftBy(0, 0, 0)
  return child => places[rest.moves[child]] || still
}

// Covers that turn like a page: around the wire of a notebook or at the spine of a brochure.
const coverRests = new Map()
function coverRest(kind) {
  const p = products[kind], known = coverRests.get(kind)
  if (known && known.of === p) return known
  const rest = new T.Group(), model = buildObject(kind)
  for (const part of model.children) {
    part.updateMatrix()
    rest.add(new T.Mesh(part.geometry.clone().applyMatrix4(part.matrix), part.material))
  }
  const k = p ? productScale(p) : 1, [w, , d] = p ? p.size.map(v => v * k) : [2.2, 3.56, .29], t = Math.min(1.9 * k, d * .12)
  const ring = model.children.findLast(part => part.geometry.type === 'TorusGeometry')
  // A wire takes the cover down to the table. At a spine it has to bend a little further.
  Object.assign(rest, {of: p, moves: rest.children.map((_, i) => i ? undefined : 'cover'), hinge:ring ? [ring.position.x, 0, 0] : [-w / 2, 0, d / 2 - t], end: ring ? 180 : 180 + Math.asin((d - 2 * t) / w) * 180 / Math.PI})
  coverRests.set(kind, rest)
  return rest
}
function coverFrames(kind, angle) {
  const {hinge, end} = coverRest(kind), still = shiftBy(0, 0, 0), cover = turnAround(1, hinge, -angle * end / 180)
  return child => child ? still : cover
}
// {same}: the parts are those of the closed model, artwork stays where it is.
const lidOpening = {max: 100, half: 50, unit: '%', parts: true, same: true, rest: lidRest, frames: lidFrames,
  pose: o => '/' + [o.pitch || o.roll ? [o.pitch || 0, o.roll || 0, o.height / o.scale] : '', o.wallScale || '', o.baseScale || ''].join('/')}
const coverOpening = {max: 180, half: 140, unit: '°', parts: true, same: true, rest: coverRest, frames: coverFrames}
for (const kind of [...Object.keys(lids), 'bottle']) openings[kind] = lidOpening
for (const kind of ['noteWire', 'bookletA5', 'book']) openings[kind] = coverOpening
Object.assign(openings, {capOff: lidOpening, cover: coverOpening})

// A twist-off jar shows its neck, a magazine turns its cover like a book.
lids.jarGlass = {neck: [38.8, 10, 2.4], thread: [1.6, 8.8, 3.4, 1.5], hollow: [40.5, 10.1]}
Object.assign(openings, {jarGlass: lidOpening, magazineA4: coverOpening})
// The lid of a pizza box turns up on its rear edge. Its ears and its front flap go inside the walls. The front wall is
// folded over twice, with a cut for a finger in its upper edge. The lid ends at the fold of its flap, behind that wall.
function pizzaParts(p, meshes) {
  const {shells, w, h, d, t, r} = cartonShells(p, meshes.slice(0, 3), p.sheet), z = d / 2 - t, top = h - r, x = w / 2 - t, thick = t * .9
  const lid = angle => turnAround(0, [0, top, d / 2 - r], -angle), front = 2 * t + .6, notch = 10
  const [covers, walls] = [0, 1].map(i => shells.map(list => cutOut(list, [2, z, Infinity], [1, front, top])[i]))
  const cut = list => cutOut(list, [0, -notch, notch], [1, -Infinity, front + .01], [2, d / 2 - notch, Infinity])[1]
  const edge = square([z, d / 2], [-w / 2, w / 2])
  const outline = roundSquare([-w / 2, w / 2], [0, h], r), deep = (z + d / 2 - t) * .93, reach = top - front - .2
  const end = Math.sqrt(reach ** 2 - (deep + t - r) ** 2) - 2
  const arc = (y, z, r, from, to, n = 10) => Array.from({length: n + 1}, (_, i) => {
    const a = (from + (to - from) * i / n) * Math.PI / 180
    return [y + r * Math.cos(a), z + r * Math.sin(a)]
  })
  // Pieces of board start at the point from which the whole outline is in view.
  const ccw = list => list.reduce((s, [a, b], i) => s + a * list[(i + 1) % list.length][1] - b * list[(i + 1) % list.length][0], 0) > 0 ? list : [list[0], ...list.slice(1).reverse()]
  const soft = deep * .5, low = z - deep
  const ear = side => board(0, ...[side * (x - .3), side * (x - .3 - thick)].sort((a, b) => a - b), ccw([[top - end, z],
    ...arc(top - end + soft, low + soft, soft, 180, 270), ...arc(top - t - 2 - soft, low + soft, soft, 270, 360), [top - t - 2, z]]))
  const wide = x - thick - 1.3, flap = [front + .2, front + .2 + thick], tongue = [-1, 1].flatMap(s => board(1, ...flap, ccw([[z, s * notch], ...Array.from({length: 13}, (_, i) => {
    const a = Math.PI / 2 * i / 12
    return [z - deep * Math.sin(a), s * (wide - deep + deep * Math.cos(a))]
  }), [low, s * notch]])))
  const fill = [-1, 1].flatMap(s => board(1, 0, front, ccw([[d / 2 - notch, s * notch], [d / 2, s * notch], ...arc(d / 2, 0, notch, s * 90, s * 180).slice(1)])))
  const under = board(1, ...flap, ccw([[low, 0], [low, -notch], ...arc(z, 0, notch, -90, -270, 16), [low, notch]]))
  const lap = s => board(1, h - t - .2 - thick, h - t - .2, ccw([[1.6 - z, s * (x - .2)], [z - 3, s * (x - .2)], [z - 8, s * (x - 42)], [6 - z, s * (x - 42)]]))
  const cover = {faces: covers[0], move: lid}
  return {front: (_, y) => y > front && y < top ? cover : null, pieces: [
    {faces: cut(walls[0])}, {faces: walls[1]}, cover, {faces: covers[1], move: lid},
    {faces: [...cut([...flatFace(1, front, 1, edge), ...hollow([-x, front, t - d / 2], [x, h - t, z], [2, 1]), ...flatFace(2, z, 1, outline, within(outline, [-x, x], [front, h - t]))]), ...fill,
      ...lap(-1), ...lap(1), ...flatFace(1, top, -1, edge), ...foldLine(0, [top, d / 2 - r], r * .97, .2 - w / 2, w / 2 - .2)]},
    {faces: [...flatFace(2, z, -1, within(outline, [-w / 2, w / 2], [front, top])), ...flatFace(1, front, -1, edge), ...flatFace(1, top, 1, edge)], move: lid},
    {faces: ear(-1), move: lid}, {faces: ear(1), move: lid},
    {faces: [...tongue, ...under], move: tongueMove(lid, [0, front + .2, z], reach, t - r, deep)},
  ]}
}
openings.pizza = opensInParts(180, 40, '°', pizzaParts)
// The envelope of a greeting card holds the card, not a folded letter.
openings.envelopeA7 = {...openings.envelope, ...opensInParts(180, 110, '°', p => {
  const parts = envelopeParts(p), sheet = parts.pieces.at(-1), z = p.size[2] - p.board - .13, [w, h] = p.sheet
  sheet.faces = board(2, z - .35, z, square([-w / 2, w / 2], [2, 2 + h])).map(f => ({...f, mat: 7}))
  return parts
})}

// The top turns back on its rear edge with the tongue in front. The dust flaps lie under it and spread after it.
function tuckParts(p, meshes) {
  const {shells, w, h, d, t, r} = cartonShells(p, meshes, 1.2), top = h - t, back = r - d / 2, x = w / 2 - t, z = d / 2 - t, thick = t * .5
  const lid = angle => turnAround(0, [0, h - r, back], -angle)
  const [covers, walls] = [0, 1].map(i => shells.map(list => cutOut(list, [1, top, Infinity], [2, back, Infinity])[i]))
  const outline = roundSquare([-d / 2, d / 2], [-w / 2, w / 2], r), long = Math.min(d * .25, h * .4, 22), a = x - 1, near = z - .2
  const tongue = [[-a, top], [long * .25 - a, top - long], [a - long * .25, top - long], [a, top]]
  const flap = Math.min(w * .38, d * .45, h * .4), from = 1 - z, to = z - thick - 1.5, slant = Math.min(flap, to - from) * .15
  const plan = side => [[from, side * x], [to, side * x], [to - slant, side * (x - flap)], [from + slant, side * (x - flap)]]
  const dust = side => ({faces: board(1, top - .2 - thick, top - .2, side > 0 ? plan(1).reverse() : plan(-1)),
    move: angle => turnAround(2, [side * x, top, 0], -side * Math.min(1, Math.max(0, angle - 80) / 80) * 115)})
  const front = {faces: covers[1], move: lid}
  return {front: (_, y) => y > top ? front : null, pieces: [
    ...walls.map(faces => ({faces})), {faces: covers[0], move: lid}, front,
    {faces: [...hollow([-x, t, -z], [x, top, z], [1, 1]), ...flatFace(1, top, 1, outline, within(outline, [-z, z], [-x, x])),
      ...flatFace(2, back, 1, square([-w / 2, w / 2], [top, h])), ...foldLine(0, [h - r, back], r * .97, .2 - w / 2, w / 2 - .2)]},
    {faces: [...flatFace(1, top, -1, within(outline, [back, d / 2], [-w / 2, w / 2])), ...flatFace(2, back, -1, square([-w / 2, w / 2], [top, h]))], move: lid},
    dust(-1), dust(1),
    {faces: board(2, near - thick, near, tongue), move: tongueMove(lid, [0, top, near], near - back, t - r, long)},
  ]}
}
// The tray slides out to the left. A drawer has its end closed, a sleeve lets the tray through.
function trayParts(p, meshes) {
  const through = p.style === 'sleeve', {shells, w, h, d, t} = cartonShells(p, meshes, 1.5), c = t + .15, y = h - c, z = d / 2 - c
  const slide = share => shiftBy(-share / 100 * w * .85, 0, 0), ends = [[0, -Infinity, 0], ...through ? [[0, 0, Infinity]] : []]
  const taken = [], walls = shells.map(list => ends.reduce((rest, end) => {
    const [tray, sleeve] = cutOut(rest, end, [1, c, y], [2, -z, z])
    taken.push(...tray)
    return sleeve
  }, list))
  const wall = Math.min(1.2, d * .1), right = through ? w / 2 : w / 2 - t - .2, open = [[2, 1], [0, -1], ...through ? [[0, 1]] : []]
  const low = [wall - w / 2, c + wall, wall - z], high = [right - wall, y - wall, z]
  return {pieces: [
    ...walls.map(faces => ({faces})), {faces: taken, move: slide},
    {faces: hollow([-w / 2, t, t - d / 2], [through ? w / 2 : w / 2 - t, h - t, d / 2 - t], ...open.slice(1))},
    {faces: [...blockFaces([-w / 2, c, -z], [right, y, z], 1, ...open), ...hollow(low, high, [2, 1]),
      ...flatFace(2, z, 1, square([-w / 2, right], [c, y]), square([low[0], high[0]], [low[1], high[1]]))], move: slide},
  ]}
}
// The built-in box, in the units of the scene. Its lid lifts, goes to the side and stands on the floor.
function liftParts(_, [base, lid, neck]) {
  const size = i => Math.max(...lid.flatMap(f => f.v.map(v => v[i]))), h = size(1), w = size(0), d = size(2)
  const seam = Math.min(...lid.flatMap(f => f.v.map(v => v[1]))), rim = .055
  const inside = gap => [[0, gap - w, w - gap], [2, gap - d, d - gap]], [x, z] = [w - .066, d - .066]
  const part = (share, from, to) => Math.min(1, Math.max(0, (share - from) / (to - from)))
  const lift = share => shiftBy(part(share, 50, 75) * (w * 2 + .3), part(share, 0, 50) * .6 - part(share, 75, 100) * (.6 + seam), 0)
  const top = {faces: cutOut(lid, ...inside(.03), [1, -Infinity, seam + .01])[1], move: lift}
  return {front: (_, y) => y > seam ? top : null, pieces: [
    {faces: cutOut(base, ...inside(.056), [1, h / 2, Infinity])[1]}, top,
    {faces: cutOut(cutOut(neck, ...inside(.066), [1, seam, Infinity])[1], ...inside(.066), [1, -Infinity, seam])[1]},
    {faces: hollow([-x, .045, -z], [x, seam + rim, z], [1, 1])},
    {faces: hollow([.03 - w, seam, .03 - d], [w - .03, h - .035, d - .03], [1, -1]), move: lift},
  ]}
}

// Paper that bends. {rest} is the whole model with its parts in the axes of the object, {surface} is its printed side.
const bentRests = new Map()
function bentRest(kind, change) {
  const p = products[kind], known = bentRests.get(kind)
  if (known && known.of === p) return known
  const rest = new T.Group(), {children} = buildProduct({...p, ...change(p)}), {surface} = children[0].geometry.userData
  for (const part of children) {
    part.updateMatrix()
    rest.add(new T.Mesh(part.geometry.clone().applyMatrix4(part.matrix), part.material))
  }
  Object.assign(rest, {of: p, surface})
  bentRests.set(kind, rest)
  return rest
}
// A stapled booklet. Each leaf bends round the staples, the outer ones wider, and the bow of an open page goes away.
// The right half stays on the table and the left one, with the front cover under it, comes down on top.
function bookletFrames(kind, angle) {
  const p = products[kind], k = productScale(p), {leaves, pitch} = p.bend, half = p.opening[0] / 2, r = p.board / 2
  const w = (180 - angle) / 180, {sin, cos, PI, min, max, abs, sign} = Math, middle = r + .03, tuck = .5 * (1 - min(1, w * 5))
  // The leaves of an open booklet fan out. In a booklet that closes they lie on each other, so no light shows between
  // them: {held} takes the air out of the stack and gives the leaves of a half one bow, a flatter one on the table.
  const held = min(1, w * 6), air = (pitch - p.board - .01) * held, step = (pitch - air) * w * PI / 2, tables = new Map()
  const top = bookletLeaf(p, leaves - 1), fold = (middle + (leaves - 1) * (pitch - air)) * PI / 2
  const table = (i, lifted) => tables.get(lifted ? ~i : i) || (() => {
    // The inner leaves have less of a way round the fold. A little off their width keeps the closed edges flush.
    const leaf = bookletLeaf(p, i), fit = 1 - i * step / half, arc = fold - i * step
    const turn = s => {
      const open = leaf.slope(leaf.place(s)[0]), bow = open + ((lifted ? .65 : .3) * top.slope(top.place(s)[0]) - open) * held
      return [open, (1 - w) * bow + w * PI / 2 * min(1, s / arc)]
    }
    // How far the bent line has gone away from the open one: small steps in the fold, long ones after it.
    const at = [...Array.from({length: 40}, (_, j) => arc * j / 40), ...Array.from({length: 121}, (_, j) => arc + (half - arc) * j / 120)], off = [[0, 0]]
    for (let j = 1; j < at.length; j++) {
      const ds = at[j] - at[j - 1], [open, bent] = turn((at[j] + at[j - 1]) / 2), [x, z] = off[j - 1]
      off.push([x + (cos(bent) - cos(open)) * ds, z + (sin(bent) - sin(open)) * ds])
    }
    const spot = x => {
      const s = min(half, leaf.length(abs(x)) * fit), [px, pz] = leaf.place(s), [open, bent] = turn(s)
      const j = max(1, at.findIndex(q => q >= s - 1e-9)), f = (s - at[j - 1]) / (at[j] - at[j - 1])
      const [dx, dz] = [0, 1].map(n => off[j - 1][n] + (off[j][n] - off[j - 1][n]) * f), side = sign(x)
      return {from: [side * leaf.place(leaf.length(abs(x)))[0], leaf.place(leaf.length(abs(x)))[1]], to: [side * (px + dx), pz + dz - i * air], turn: side * (bent - open)}
    }
    tables.set(lifted ? ~i : i, spot)
    return spot
  })()
  const spotOf = (i, x) => table(i, x < 0)(x)
  const lean = -w * PI / 2, laid = ([x, z]) => [x * cos(lean) - z * sin(lean), x * sin(lean) + z * cos(lean)]
  const ends = [-half, -1e-6, half].flatMap(x => [0, leaves - 1].map(i => laid(spotOf(i, x).to)))
  const across = ends.map(q => q[0]), shift = [-(min(...across) + max(...across)) / 2,
    r - min(...[half, ...Array.from({length: 17}, (_, j) => (j - 8) * fold / 6)].map(x => laid(spotOf(0, x).to)[1]))]
  const part = bentRest(kind, () => ({folds: true})).children.map(({material: {slot, leaf}}) => leaf ?? (slot === 2 ? 0 : leaves - 1))
  const pins = bentRest(kind, () => ({folds: true})).children.map(({material: {slot, leaf}}) => slot === 1 ? leaf === 0 ? 2 : 1 : 0)
  const known = new Map()
  const place = (child, x) => {
    const {from, to, turn} = pins[child] ? {...spotOf(part[child], 0), turn: 0} : spotOf(part[child], x / k)
    // The outer staples hide in the paper of a booklet that lies open.
    if (pins[child] === 2) to[1] += tuck
    const [px, pz] = laid(to), a = turn + lean, move = new T.Group().matrix.clone().makeRotationY(-a)
    return move.setPosition((px + shift[0]) * k, 0, (pz + shift[1]) * k).multiply(shiftBy(-from[0] * k, 0, -from[1] * k))
  }
  // Many points of a leaf share their x.
  return (child, x) => {
    const key = child + '/' + (pins[child] ? '' : x)
    if (!known.has(key)) known.set(key, place(child, x))
    return known.get(key)
  }
}
// A sticker that peels from one edge or corner. The bent part is a cylinder with a straight end, so the paper keeps its length.
const flatSticker = kind => bentRest(kind, p => ({peel: {...p.peel, from: 1e3}}))
function peelOf(kind, value) {
  // The numbers of the 60 mm sticker, with a peel in proportion on the others.
  const p = products[kind], {from, radius, angle} = p.peel, t = value / 50 - 1, a = angle * Math.PI / 180, size = radius / 6.5
  const along = [Math.cos(a), Math.sin(a)], reach = stickerReach(p, along)
  return {from: t < 0 ? from + (reach - from) * -t : from - 18 * size * t, radius: t < 0 ? radius * (1 - t) : radius + size * t, along, most: 2.94}
}
function stickerFrames(kind, value) {
  const p = products[kind], k = productScale(p), {from, radius, along: [ax, ay], most} = peelOf(kind, value), R = p.opening[1] / 2, r = p.board / 2
  const axis = new T.Vector3(ay, -ax, 0), still = shiftBy(0, 0, 0)
  return (child, x, y) => {
    const t = ax * x / k + ay * (y / k - R), q = Math.min(most, Math.max(0, t - from) / radius)
    if (!q) return still
    const rest = Math.max(0, t - from - radius * most), reach = from + radius * Math.sin(q) + rest * Math.cos(q) - t
    const rise = r + radius * (1 - Math.cos(q)) + rest * Math.sin(q)
    // The turn goes round the middle of the paper at this place.
    const turn = new T.Group().matrix.clone().makeRotationAxis(axis, q), foot = new T.Vector3(x, y, r * k)
    return turn.setPosition(x + ax * reach * k, y + ay * reach * k, rise * k).multiply(shiftBy(-foot.x, -foot.y, -foot.z))
  }
}
// Artwork of a sticker that never moved is anchored to the bent paper. This lays it on the flat one.
function layPrints(o) {
  const p = products[o.kind], k = productScale(p), {from, radius, along: [ax, ay]} = peelOf(o.kind, 50), R = p.opening[1] / 2, r = p.board / 2
  const frame = stickerFrames(o.kind, 50)
  for (const {anchor} of Object.values(o.layers || {})) {
    if (!anchor) continue
    const [x, y, z] = anchor.origin.map(q => q / k), t = ax * x + ay * (y - R), up = z - r
    const q = t > from || up > radius ? Math.atan2(t - from, radius - up) : 0
    if (!(q > 0)) continue
    const move = from + radius * q - t, back = frame(0, (x + ax * move) * k, (y + ay * move) * k).clone().invert()
    anchor.origin = new T.Vector3(...anchor.origin).applyMatrix4(back).toArray()
    for (const name of ['normal', 'right', 'down']) anchor[name] = new T.Vector3(...anchor[name]).transformDirection(back).toArray()
  }
}
openings.brochureOpen = {max: 180, half: 110, unit: '°', parts: true, same: true, start: 180, rest: kind => bentRest(kind, () => ({folds: true})), frames: bookletFrames}
openings.magazineOpen = openings.brochureOpen
// {names} tells which words the panel uses, {adopt} takes artwork over from the saved model.
openings.stickerRound = {max: 100, half: 50, unit: '%', parts: true, start: 50, names: 'peel', adopt: layPrints, rest: flatSticker, frames: stickerFrames}
Object.assign(openings, {spread: openings.brochureOpen, sticker: openings.stickerRound})
for (const kind of ['stickerSquare', 'stickerOval', 'stickerScallop', 'stickerCloud', 'stickerPlaque', 'stickerSeal']) openings[kind] = openings.stickerRound

// Things the agent puts together from plain pieces: blocks, boxes with one side open and turned bodies. Some of the
// pieces turn round a line or slide along an axis, all with one slider. {pieces} and {moves} are data of the sketch.
// Their millimetres start at the left lower back corner: x goes right, y goes up, z goes to the viewer.
const boxSides = {left: [0, -1], right: [0, 1], bottom: [1, -1], top: [1, 1], back: [2, -1], front: [2, 1]}
const turnAxes = ['x', 'y', 'z']
// {has} tells if a point is in the material, {front} is the highest z of the piece at x, y.
function blockPiece({at, size, wall, open, radius = 0}) {
  const low = at, high = at.map((v, i) => v + size[i]), [axis, sign] = boxSides[open] || [], sides = [0, 1, 2]
  const r = Math.min(radius, Math.min(...size) * .48), inner = open && {low: low.map(v => v + wall), high: high.map(v => v - wall)}
  if (open) sign > 0 ? inner.high[axis] = high[axis] : inner.low[axis] = low[axis]
  const inside = (p, a, b) => sides.every(i => p[i] >= a[i] && p[i] <= b[i])
  return {low, high, has: p => inside(p, low, high) && !(open && inside(p, inner.low, inner.high)),
    front: open === 'front' ? null : (x, y) => x >= low[0] && x <= high[0] && y >= low[1] && y <= high[1] ? high[2] : null,
    faces() {
      // An open side is cut off a longer block, so its edge is square.
      const long = [low, high].map(v => [...v])
      if (open) long[+(sign > 0)][axis] += sign * (r + 1)
      const [a, b] = long, mesh = new T.Mesh(new T.RoundedBoxGeometry(...sides.map(i => b[i] - a[i]), r ? 3 : 1, r), Array(6).fill({slot: 3}))
      mesh.position.set(...sides.map(i => (a[i] + b[i]) / 2))
      const faces = looseTriangles(mesh, 1)
      if (!open) return faces
      const ranges = [1, 2].map(step => (axis + step) % 3), sizes = ranges.map(i => [low[i], high[i]])
      const edge = r ? roundSquare(...sizes, r) : square(...sizes), plane = (sign > 0 ? high : low)[axis]
      return [...cutOut(faces, sign > 0 ? [axis, -Infinity, plane] : [axis, plane, Infinity])[0],
        ...flatFace(axis, plane, sign, edge, within(edge, ...ranges.map(i => [inner.low[i], inner.high[i]]))), ...hollow(inner.low, inner.high, [axis, sign])]
    }}
}
// {profile} goes round the section, [radius, distance along the axis], from the axis and back to it.
function turnedPiece({at, axis: name, profile}) {
  const axis = turnAxes.indexOf(name), [b, c] = [(axis + 1) % 3, (axis + 2) % 3], R = Math.max(...profile.map(q => q[0]))
  const ends = profile.map(q => q[1]), low = at.map(v => v - R), high = at.map(v => v + R)
  low[axis] = at[axis] + Math.min(...ends)
  high[axis] = at[axis] + Math.max(...ends)
  const crossings = far => profile.slice(1).flatMap(([r, l], i) => {
    const [r0, l0] = profile[i]
    return l0 > far !== l > far ? [r0 + (r - r0) * (far - l0) / (l - l0)] : []
  })
  const top = Math.max(0, ...profile.slice(1).flatMap(([r, l], i) => [[r, l], profile[i]].every(q => q[1] === Math.max(...ends)) ? [r, profile[i][0]] : []))
  const has = p => crossings(p[axis] - at[axis]).filter(r => r > Math.hypot(p[b] - at[b], p[c] - at[c])).length % 2 === 1
  const front = (x, y) => {
    if (axis === 2) return Math.hypot(x - at[0], y - at[1]) <= top ? high[2] : null
    const [along, across] = axis ? [y - at[1], x - at[0]] : [x - at[0], y - at[1]], r = Math.max(-1, ...crossings(along))
    return Math.abs(across) < r ? at[2] + Math.sqrt(r * r - across * across) : null
  }
  return {low, high, has, front, round: true, faces() {
    const steps = 72, normals = profile.slice(1).map(([r, l], i) => {
      const [x, y] = [l - profile[i][1], profile[i][0] - r], length = Math.hypot(x, y)
      return [x / length, y / length]
    })
    // Neighbours with nearly the same slope are one curved wall, others meet in an edge.
    const soft = (i, j) => {
      const n = normals[i], m = normals[j]
      if (!m || n[0] * m[0] + n[1] * m[1] < .8) return n
      const sum = [n[0] + m[0], n[1] + m[1]], length = Math.hypot(...sum)
      return sum.map(v => v / length)
    }
    const corner = ([r, l], [across, along], step) => {
      const v = Array(8).fill(0), [cos, sin] = [Math.cos, Math.sin].map(f => f(step * 2 * Math.PI / steps))
      v[axis] = at[axis] + l; v[b] = at[b] + r * cos; v[c] = at[c] + r * sin
      v[3 + axis] = along; v[3 + b] = across * cos; v[3 + c] = across * sin
      return v
    }
    return normals.flatMap((_, i) => Array.from({length: steps}, (_, step) => {
      const ends = [[profile[i], soft(i, i - 1)], [profile[i + 1], soft(i, i + 1)]]
      const [p, q, s, t] = [[0, step], [1, step], [1, step + 1], [0, step + 1]].map(([end, n]) => corner(...ends[end], n))
      return [...profile[i + 1][0] ? [[p, s, q]] : [], ...profile[i][0] ? [[p, t, s]] : []].map(v => ({mat: boardMat, v}))
    }).flat())
  }}
}
const assemblies = new WeakMap()
// The triangles of every piece, the way each one moves, and where artwork lies. Null when the pieces cannot open like that.
function assemblyOf(p) {
  if (assemblies.has(p)) return assemblies.get(p)
  const [w, h, d] = p.size, shift = [-w / 2, 0, -d / 2], put = at => at.map((v, i) => v + shift[i])
  const solids = p.pieces.map(q => ({...(q.form === 'box' ? blockPiece : turnedPiece)({...q, at: put(q.at)}), tone: q.tone}))
  // Artwork lies on the plain fronts that nothing covers. The first part is the widest one: a new logo goes there.
  const fronts = solids.flatMap((s, i) => {
    if (!s.front) return []
    const n = 16, cells = Array.from({length: n * n}, (_, j) => [0, 1].map(a => s.low[a] + (s.high[a] - s.low[a]) * ((a ? Math.floor(j / n) : j % n) + .5) / n))
    const own = cells.filter(q => s.front(...q) !== null), free = own.filter(q => !solids.some((o, j) => j !== i && (o.front?.(...q) ?? -Infinity) > s.front(...q)))
    const area = (s.high[0] - s.low[0]) * (s.high[1] - s.low[1]) * free.length / n / n
    return free.length * 2 > own.length && area > w * h * .02 ? [{s, free, area: area * (s.round && s.tone !== 'main' ? .1 : s.tone === 'main' ? 1 : .2)}] : []
  }).sort((a, b) => b.area - a.area)
  if (!fronts.length) return assemblies.set(p, null), null
  const carrier = fronts[0].s, printed = new Set(fronts.filter((f, i) => !i || f.s.tone === 'main').map(f => f.s))
  const motion = ({turn, slide}, sign) => {
    if (turn) return part => turnAround(turnAxes.indexOf(turn.axis), put(turn.at), sign * turn.degrees * part)
    const way = turnAxes.map(axis => axis === slide.axis ? sign * slide.by : 0)
    return part => shiftBy(...way.map(v => v * part))
  }
  // Points all through the material, a little under its surface.
  const probes = s => {
    const n = 9, line = i => Array.from({length: n}, (_, j) => s.low[i] + (s.high[i] - s.low[i]) * [.004, ...Array.from({length: n - 2}, (_, m) => (m + 1) / (n - 1)), .996][j])
    const [xs, ys, zs] = [0, 1, 2].map(line)
    return xs.flatMap(x => ys.flatMap(y => zs.map(z => [x, y, z]))).filter(s.has)
  }
  const moving = new Set(p.moves.flatMap(m => m.pieces)), still = solids.filter((_, i) => !moving.has(i)), rest = still.flatMap(probes)
  const share = (points, within, m) => points.length && points.filter(q => {
    const v = m ? new T.Vector3(...q).applyMatrix4(m).toArray() : q
    return within(v)
  }).length / points.length
  const inAny = list => q => list.some(s => s.has(q)), moves = []
  for (const m of p.moves) {
    const parts = m.pieces.map(i => solids[i]), own = parts.flatMap(probes)
    // A piece that is drawn inside a solid block has no room to move out of. Pins and the like may sit in it.
    const nested = share(own, inAny(still)), room = parts.map(s => s.high.reduce((v, high, i) => v * (high - s.low[i]), 1))
    if (!own.length || parts.some((s, i) => room[i] > Math.max(...room) * .1 && share(probes(s), inAny(still)) > .5)) return assemblies.set(p, null), null
    // The agent gives no direction. The right one does not run into the rest or into the floor, and it leads outwards.
    const ways = [1, -1].map(sign => {
      const go = motion(m, sign), steps = [.25, .5, .75, 1]
      const hit = Math.max(0, steps.reduce((sum, part) => {
        const to = go(part), back = to.clone().invert()
        return sum + share(own, q => q[1] < -.5 || inAny(still)(q), to) + share(rest, inAny(parts), back)
      }, 0) / steps.length - nested)
      const middle = own.reduce((sum, q) => sum.add(new T.Vector3(...q)), new T.Vector3()).multiplyScalar(1 / own.length).applyMatrix4(go(.5))
      return {go, hit, out: middle.distanceTo(new T.Vector3(0, h / 2, 0)) + (middle.y + middle.z) * .01}
    }).sort((a, b) => Math.abs(a.hit - b.hit) > .02 ? a.hit - b.hit : b.out - a.out)
    if (ways[0].hit > .35) return assemblies.set(p, null), null
    moves.push(ways[0].go)
  }
  // Degrees when all of it turns by the same angle, otherwise a percent.
  const scaleOf = list => {
    const degrees = list.map(m => m.turn?.degrees), turns = degrees.every(v => v && v === degrees[0])
    return {max: turns ? degrees[0] : 100, unit: turns ? '°' : '%'}
  }
  const {max, unit} = scaleOf(p.moves), names = p.moves.map(m => m.name), groups = names.every(Boolean) ? [...new Set(names)] : []
  const controls = groups.length > 1 ? groups.map(name => ({name, ...scaleOf(p.moves.filter(m => m.name === name))})) : undefined
  const travel = moves.map((go, i) => (amount, o) => {
    const at = controls && o && apartOf(o), g = groups.indexOf(names[i])
    return go(at ? at[g] / controls[g].max : amount / max)
  })
  const parts = [carrier, ...solids.filter(s => s !== carrier)].map(s => {
    const i = p.moves.findIndex(m => m.pieces.includes(solids.indexOf(s))), print = printed.has(s)
    const slot = {trim: 6, detail: 7}[s.tone]
    const faces = s.faces().map(({mat, v}) => {
      const ink = print && (s.round ? carrierFacing(v) : mat === 4)
      return {mat: ink ? 4 : slot ?? (mat === 4 ? boardMat : mat), v: ink ? v.map(c => [...c.slice(0, 6), c[0] / w + .5, c[1] / h]) : v}
    })
    return {faces, move: travel[i]}
  })
  const order = [carrier, ...solids.filter(s => s !== carrier)]
  const over = (x, y) => [...printed].reduce((best, s) => {
    const z = s.front(x, y)
    return z !== null && (!best || z > best.z) ? {z, s} : best
  }, null)
  const front = (x, y) => parts[order.indexOf(over(x, y)?.s ?? carrier)]
  const middle = [0, 1].map(i => (carrier.low[i] + carrier.high[i]) / 2)
  const surface = (u, v) => {
    const x = (u - .5) * w, y = v * h
    return new T.Vector3(x, y, over(x, y)?.z ?? (carrier.round ? carrier.front(...middle) : carrier.high[2]) ?? carrier.high[2])
  }
  const result = {parts, front, surface, max, logo: logoSpot(fronts[0], p),
    opening: {...opensInParts(max, Math.round(max / 2), unit, () => ({pieces: parts, front, surface})), same: true,
      ...controls && {controls, pose: o => apartOf(o) ? '/' + apartOf(o).join(',') : ''}}}
  assemblies.set(p, result)
  return result
}
// The side of a turned piece that looks at the viewer.
const carrierFacing = v => v.every(c => c[5] > -.01) && v.some(c => c[5] > .2)
// The logo keeps clear of knobs and of everything else in front of the piece.
function logoSpot({s, free}, {size: [w, h]}) {
  const wide = s.high[0] - s.low[0], tall = s.high[1] - s.low[1], [n, m] = [wide / 16, tall / 16]
  const spots = [[.5, .5, 1], [.5, .7, .7], [.5, .3, .7], [.3, .5, .6], [.7, .5, .6]].map(([x, y, part]) => {
    const side = Math.min(wide, tall * 1.4) * .24 * part, at = [s.low[0] + wide * x, s.low[1] + tall * y]
    const cells = Math.ceil(side * 2 / n) * Math.ceil(side / m), clear = free.filter(q => Math.abs(q[0] - at[0]) < side && Math.abs(q[1] - at[1]) < side * .5).length
    return {at, part, clear: Math.min(1, clear / Math.max(1, cells * .7))}
  })
  const {at, part} = spots.find(q => q.clear === 1) || spots.sort((a, b) => b.clear - a.clear)[0]
  return {x: Math.round(1152 * at[0] / h), y: Math.round(1152 * (1 - at[1] / h)), scale: +(Math.min(1, Math.min(wide, tall * 1.4) / Math.min(w, h)) * part).toFixed(2)}
}

const foldOf = m => m?.children[0]?.geometry?.fold
// The parts of a model as artwork is laid out on them.
const flatParts = m => foldOf(m)?.rest || m
// From a point laid out on a part to where it stands in the model.
const foldPoint = (m, child, p) => { const fold = foldOf(m); return fold ? p.applyMatrix4(fold.frame(child, p.x, p.y)) : p }
// From the model to the axes in which the paper at x, y of this part is flat.
const unfoldFrame = (m, child, x, y) => foldOf(m)?.frame(child, x, y).clone().invert() || new T.Group().matrix
// The place of a hit on its triangle before the folder was folded.
function unfoldHit(m, child, face, point) {
  const fold = foldOf(m)
  if (!fold) return
  const [now, flat] = [m, fold.rest].map(g => [0, 1, 2].map(i => {
    const {geometry: {index, attributes: {position}}, matrix} = g.children[child]
    return new T.Vector3().fromBufferAttribute(position, index ? index.array[face * 3 + i] : face * 3 + i).applyMatrix4(matrix)
  }))
  const [a, b] = [1, 2].map(i => now[i].clone().sub(now[0])), q = point.clone().sub(now[0])
  const aa = a.dot(a), ab = a.dot(b), bb = b.dot(b), qa = q.dot(a), qb = q.dot(b), area = aa * bb - ab * ab
  const [u, v] = [(bb * qa - ab * qb) / area, (aa * qb - ab * qa) / area]
  const [e, f] = [1, 2].map(i => flat[i].clone().sub(flat[0]))
  return {point: flat[0].clone().addScaledVector(e, u).addScaledVector(f, v), normal: e.clone().cross(f).normalize()}
}
// Screens, signs, a stand and a cap. Their files name one of the builders below in "build". All numbers are millimetres.
// A closed counterclockwise outline moved inwards by d.
function insetOutline(points, d) {
  const n = points.length, normal = (a, b) => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]); return l > 1e-6 && [(a[1] - b[1]) / l, (b[0] - a[0]) / l] }
  return points.map((q, i) => {
    let a, b
    for (let j = 1; !a && j < n; j++) a = normal(points[(i + n - j) % n], q)
    for (let j = 1; !b && j < n; j++) b = normal(q, points[(i + j) % n])
    const s = d / Math.max(.35, 1 + a[0] * b[0] + a[1] * b[1])
    return [q[0] + s * (a[0] + b[0]), q[1] + s * (a[1] + b[1])]
  })
}
// A smooth line through a few points. An open one keeps its ends.
function smoothOutline(points, steps = 4, closed = true) {
  const n = points.length, at = i => closed ? points[(i + n) % n] : points[Math.max(0, Math.min(n - 1, i))]
  const line = Array.from({length: closed ? n : n - 1}, (_, i) => Array.from({length: steps}, (_, j) => {
    const [a, b, c, d] = [-1, 0, 1, 2].map(m => at(i + m)), t = j / steps
    return b.map((v, m) => v + t / 2 * (c[m] - a[m] + t * (2 * a[m] - 5 * v + 4 * c[m] - d[m] + t * (3 * (v - c[m]) + d[m] - a[m]))))
  })).flat()
  return closed ? line : [...line, points[n - 1]]
}
const roundOutline = (r, n = 40) => Array.from({length: n}, (_, i) => [r * Math.cos(2 * Math.PI * i / n), r * Math.sin(2 * Math.PI * i / n)])
const quarterTurn = Math.PI / 2
// Parts placed at a point and turned around x and y: bars with a soft edge, plates with a hole, rods, flat spots, bolts.
function thingParts(k, add) {
  const put = (geo, mat, at = [0, 0, 0], [x, y] = [0, 0]) => { const mesh = add(geo, mat, ...at); mesh.rotation.set(x, y, 0); return mesh }
  // The outline runs along local z from -t / 2 to t / 2, both ends are closed and their edges are rounded by r.
  function bar(outline, t, r, mat, at, turn, hole) {
    const z = t / 2, one = insetOutline(outline, .3 * r), two = insetOutline(outline, r), part = deviceMesh()
    const rows = [[two, -z], [one, .3 * r - z], [outline, r - z], [outline, z - r], [one, z - .3 * r], [two, z]]
    if (hole) {
      const back = hole.slice().reverse()
      part.sweep([[[two, z]]], {end: true, hole}).sweep([rows]).sweep([[[back, -z], [back, z]]])
      // The far face is the same face mirrored and turned around.
      const [x, y] = turn, flip = line => line.map(([u, v]) => [-u, v]).reverse()
      put(deviceMesh().sweep([[[flip(two), 0]]], {end: true, hole: flip(hole)}).build(k), mat,
        [at[0] - z * Math.sin(y), at[1] + z * Math.sin(x) * Math.cos(y), at[2] - z * Math.cos(x) * Math.cos(y)], [x, y + Math.PI])
      return put(part.build(k), mat, at, turn)
    }
    return put(part.sweep([rows], {start: true, end: true}).build(k), mat, at, turn)
  }
  const spot = (outline, mat, at, turn) => put(deviceMesh().sweep([[[outline, 0]]], {end: true}).build(k), mat, at, turn)
  // A hexagon head on a washer. s is the size of the key.
  function bolt(s, mat, at, turn) {
    const hex = d => roundOutline((s / 2 - d) / Math.cos(Math.PI / 6), 6), w = s * .14, h = w + s * .6
    put(deviceMesh().sweep([[[roundOutline(s, 28), 0], [roundOutline(s, 28), w * .7], [roundOutline(s * .96, 28), w]]], {end: true})
      .sweep([[[hex(0), w], [hex(0), h - s * .06]], [[hex(0), h - s * .06], [hex(s * .06), h]]], {end: true}).build(k), mat, at, turn)
  }
  return {put, bar, spot, bolt}
}
const pillOutline = (w, h, r = Math.min(w, h) / 2, steps = 5) => deviceOutline(w, h, r, {soft: false, steps})
function filmOver(picture, add, k) {
  displayGlass({children: [picture], add: mesh => { const film = add(mesh.geometry, mesh.material); film.position.copy(mesh.position); film.scale.copy(mesh.scale); film.layers.disable(0) }}, .26 * k)
}
// A desktop display: a thin panel on a hinge, a leaning plate with a round cut for cables and a foot plate.
function buildDisplay(p, k, {add, solid}, {ink, trim, detail}) {
  const [, h, depth] = p.size, [a, b] = p.opening, {put, bar, spot} = thingParts(k, add)
  const [w, height, thick, radius] = p.panel, y = h - height / 2, front = depth / 2 - p.panelAt, z = front - thick / 2
  const picture = add(deviceScreen(a, b, 1, p.screenRadius, k), ink, 0, y, front - .42)
  const outline = inset => deviceOutline(w - 2 * inset, height - 2 * inset, radius - inset)
  put(deviceMesh().sweep([[...p.edge.map(([inset, d]) => [outline(inset), d - thick / 2]),
    ...p.edge.slice().reverse().map(([inset, d]) => [outline(inset / 2), (thick - d) / 2])]], {start: true, end: true}).build(k), trim, [0, y, z])
  spot(outline(p.border), detail, [0, y, front + .02])
  filmOver(picture, add, k)
  for (const [x, v] of p.ports) spot(pillOutline(3, 9), detail, [w / 2 - x, y - height / 2 + v, front - thick - .03], [0, Math.PI])
  const [wide, sheet, foot, footThick] = p.stand, [hingeY, hingeZ, hingeR] = p.pivot, [baseY, baseZ] = [p.feet + footThick / 2, -p.standAt]
  const lean = Math.atan2(hingeZ - baseZ, hingeY - baseY), long = Math.hypot(hingeZ - baseZ, hingeY - baseY), middle = (hingeY + baseY) / 2
  bar(pillOutline(wide, long, 1, 2), sheet, .8, trim, [0, middle, (hingeZ + baseZ) / 2], [lean, 0],
    roundOutline(p.cut, 48).map(([u, v]) => [u, v + (y - height / 2 - middle) / Math.cos(lean)]))
  bar(roundOutline(hingeR), wide, 1, trim, [0, hingeY, hingeZ], [0, quarterTurn])
  solid(wide * .6, hingeR * 1.4, front - thick - hingeZ, 0, hingeY, (front - thick + hingeZ) / 2, 1, trim)
  bar(pillOutline(wide, foot, 3), footThick, 1, trim, [0, baseY, 0], [-quarterTurn, 0])
  for (const s of [-1, 1]) solid(wide - 12, p.feet + .5, 9, 0, p.feet / 2 + .25, s * (foot / 2 - 9), .4, detail)
}
// A watch on a closed soft strap. Outlines and section are read from the drawing: [x,y] from the corner of the case, one quarter.
function buildWatch(p, k, {add}, {ink, trim, detail, body}) {
  const [, h, d] = p.size, [a, b] = p.opening, w = p.caseWidth, {put, bar, spot} = thingParts(k, add)
  const y = h / 2 + p.lift, z = p.caseAt, back = z - d / 2
  const whole = points => {
    const down = points.map(([x, v]) => [w / 2 - x, h / 2 - v]).reverse(), up = down.slice().reverse(), cut = (list, s, t) => list.slice(0, -1).map(([x, v]) => [s * x, t * v])
    return smoothOutline([...cut(up, 1, 1), ...cut(down, -1, 1), ...cut(up, -1, -1), ...cut(down, 1, -1)])
  }
  const outline = whole(p.corner), at = ([inset, v]) => [inset ? insetOutline(outline, inset) : outline, v]
  const drawn = whole(p.screenCorner), [wide, tall] = [0, 1].map(i => 2 * Math.max(...drawn.map(q => q[i])))
  const screen = deviceMesh().sweep([[[drawn.map(([x, v]) => [x * a / wide, v * b / tall]), .5]]], {end: true}).build(k)
  screen.parameters.depth = k
  const picture = add(screen, ink, 0, y, z + d / 2 - .46), lens = p.edge.findIndex(q => q[1] >= p.glassAt)
  add(deviceMesh().sweep([p.edge.slice(0, lens + 1).map(at)], {start: true}).build(k), trim, 0, y, back)
  add(deviceMesh().sweep([p.edge.slice(lens).map(at)], {end: true}).build(k), detail, 0, y, back)
  filmOver(picture, add, k)
  const [domeR, domeH] = p.dome
  put(deviceMesh().sweep([[[1, 0], [.97, .25], [.88, .5], [.7, .75], [.45, .92], [.2, 1]].map(([r, v]) => [roundOutline(domeR * r), v * domeH])], {end: true}).build(k), detail, [0, y, back + .02], [0, Math.PI])
  // The crown with fine teeth and a dark ring, the button nearly level with the side, the openings.
  const [crownY, crownZ, crownR, out] = p.crown, right = [0, quarterTurn], x = w / 2
  const teeth = (r, deep) => roundOutline(1, 144).map(([u, v], i) => [u, v].map(q => q * (r - (i % 4 < 2 ? 0 : deep))))
  put(deviceMesh().sweep([[[teeth(crownR - .4, 0), -.8], [teeth(crownR - .4, 0), .3]], [[teeth(crownR - .4, 0), .3], [teeth(crownR, .16), .45], [teeth(crownR, .16), out - .4], [teeth(crownR - .3, .05), out - .1], [teeth(crownR - .7, 0), out]]], {end: true}).build(k), trim, [x, y + crownY, back + crownZ], right)
  put(deviceMesh().sweep([[[roundOutline(crownR * .66), 0]]], {end: true, hole: roundOutline(crownR * .59)}).build(k), detail, [x + out + .02, y + crownY, back + crownZ], right)
  const [buttonY, buttonZ, long, wideB] = p.button
  spot(pillOutline(wideB + .3, long + .3), detail, [x - .02, y + buttonY, back + buttonZ], right)
  bar(pillOutline(wideB, long), .8, .25, trim, [x - .1, y + buttonY, back + buttonZ], right)
  for (const [side, v, tallHole, wideHole] of p.holes) spot(pillOutline(wideHole, tallHole), detail, [side * (x + .02), y + v, back + d / 2], [0, side * quarterTurn])
  // Two halves of the strap follow the side view [y,z] from the case. They are wide and thick at the case, flat and round at the end.
  const [[root, narrow], [thick, thin]] = p.strap.section, ends = [.01, .12, .24, .36, .48, .6, .72, .84, .93, 1], n = 28
  for (const line of p.strap.lines) {
    const path = smoothOutline(line, 6, false), run = [0]
    for (let i = 1; i < path.length; i++) run.push(run[i - 1] + Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]))
    const total = run.at(-1), round = narrow / 2
    const rows = [...run.filter(s => s < total - round - .5), ...ends.map(e => total - round * (1 - Math.sin(e * quarterTurn)))]
    const point = s => { const i = Math.max(1, run.findIndex(r => r >= s - 1e-6)), t = (s - run[i - 1]) / (run[i] - run[i - 1]); return path[i].map((v, m) => path[i - 1][m] + (v - path[i - 1][m]) * t) }
    const frame = s => { const c = point(s), q = point(Math.min(total, s + .5)), o = point(Math.max(0, s - .5)), l = Math.hypot(q[0] - o[0], q[1] - o[1]); return [c, (q[1] - o[1]) / l, (o[0] - q[0]) / l] }
    add(gridMesh(k, n, rows.length, (u, v, i, j) => {
      const last = j === rows.length, s = rows[Math.min(j, rows.length - 1)], [c, ny, nz] = frame(s), near = 1 - Math.min(1, s / 26), soft = near * near * (3 - 2 * near)
      const tip = Math.max(0, 1 - (total - s) / round), W = (narrow + (root - narrow) * soft) * Math.sqrt(Math.max(.0004, 1 - tip * tip)) * (last ? .01 : 1)
      const deep = (thin + (thick - thin) * soft) * (last ? .01 : Math.min(1, .45 + (total - s) / 1.2))
      const [e, f] = pillOutline(W, deep, Math.min(W, deep) * .48, 6)[i % n]
      return [e, y + c[0] + f * ny, z + c[1] + f * nz]
    }, true), body)
    if (line !== p.strap.lines.at(-1)) continue
    // Holes of the outer half and the pin that holds it.
    p.strap.holes.forEach((from, i) => {
      const [c, ny, nz] = frame(total - from), place = [0, y + c[0] + ny * (thin / 2 + .06), z + c[1] + nz * (thin / 2 + .06)], turn = [Math.atan2(-ny, nz), 0]
      if (i) spot(pillOutline(4.6, 3.2), detail, place, turn)
      else bar(roundOutline(3.6), 1, .4, trim, place, turn)
    })
  }
}
// A round tray sign: a shallow case with two printed faces and an even edge all the way round, on two arms with a wall plate.
function buildRoundSign(p, k, {add, solid}, {ink, trim, detail}) {
  const r = p.opening[0] / 2, y = r + p.fold, z = p.panel / 2, {bar, spot, bolt} = thingParts(k, add), disc = roundOutline(r, 128)
  const face = spot(disc, ink, [0, y, z])
  face.geometry.userData.surface = (u, v) => new T.Vector3((u - .5) * 2 * r * k, (y + (v - .5) * 2 * r) * k, z * k)
  spot(disc, ink, [0, y, -z], [0, Math.PI])
  const rim = roundOutline(r + p.fold, 128)
  add(deviceMesh().sweep([[[disc, -z], [roundOutline(r + p.fold * .7, 128), p.fold * .3 - z], [rim, p.fold - z]], [[rim, p.fold - z], [rim, z - p.fold]], [[rim, z - p.fold], [roundOutline(r + p.fold * .7, 128), z - p.fold * .3], [disc, z]]]).build(k), trim, 0, y, 0)
  const [reach, arm, spread, plate, plateH, plateT] = p.bracket, right = r + reach
  for (const s of [-1, 1]) {
    const v = s * spread, x = Math.sqrt(r * r - (spread + arm / 2) ** 2) - 2
    solid(right - x, arm, arm, (right + x) / 2, y + v, 0, 1.5, trim)
    for (const side of [-1, 1]) bolt(11, detail, [right - plateT, y + s * (plateH / 2 - 14), side * (plate / 2 - 14)], [0, -quarterTurn])
  }
  bar(pillOutline(plate, plateH, 4), plateT, 1, trim, [right - plateT / 2, y, 0], [0, quarterTurn])
}
// A pavement board: two poster frames that lean on a hinge. Everything is laid out on one frame, then put on both sides.
function buildPavementBoard(p, k, {add, solid}, {ink, trim, detail}) {
  const [w, h] = p.size, [a, b] = p.opening, [frameH, leg, deep, top] = p.frame, {put} = thingParts(k, add)
  const lean = Math.asin((p.size[2] / 2 - top) / leg), [c, s] = [Math.cos(lean), Math.sin(lean)], up = leg * c + deep * s, wideAt = (w - a) / 2
  const place = (x, v, z, side) => [side * x, up + v * c + z * s, side * (top - v * s + z * c)]
  const both = (geo, mat, x, v, z) => [1, -1].map(side => put(geo, mat, place(x, v, z, side), [-side * lean, side < 0 ? Math.PI : 0]))
  const outline = inset => deviceOutline(w - 2 * inset, frameH - 2 * inset, Math.max(.5, p.radius - inset), {soft: false, steps: 6})
  const low = p.section.at(-1)[1], sheet = deviceScreen(a + 2, b + 2, 0, .5, k)
  const uv = sheet.attributes.uv
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * (a + 2) - 1) / a, (uv.getY(i) * (b + 2) - 1) / b)
  sheet.parameters = {width: a * k, height: b * k, depth: 0}
  sheet.userData.surface = (u, v) => new T.Vector3(...place((u - .5) * a, -frameH / 2 + (v - .5) * b, low + .1, 1).map(q => q * k))
  both(sheet, ink, 0, -frameH / 2, low + .1)
  both(deviceMesh().sweep([[[outline(wideAt), 5 - deep], [outline(wideAt), -deep]], [[outline(wideAt), -deep], [outline(.8), -deep]], [[outline(.8), -deep], [outline(0), .8 - deep], ...p.section.map(([inset, z]) => [outline(inset), z])]], {start: true}).build(k), trim, 0, -frameH / 2, 0)
  // Rounded corner pieces sit a little above the profile.
  const corner = pillOutline(1, 1, .5, 8).slice(0, 9), arm = p.corner, half = [w / 2 - p.radius, frameH / 2 - p.radius]
  const bend = inset => {
    const q = Math.max(.5, p.radius - inset), x = w / 2 - inset, v = frameH / 2 - inset
    return [[x, v - arm + inset], [x, v - q], ...corner.map(([e, f]) => [x - q + 2 * q * e, v - q + 2 * q * f]).slice(1, -1), [x - q, v], [x - arm + inset, v]]
  }
  const raised = [[-.7, -deep + 2], ...p.section.map(([inset, z], i) => [inset + [-.7, -.7, -.5, 0][Math.min(i, 3)], z + [0, .5, .7][Math.min(i, 2)]])]
  for (const [mx, my] of [[1, 1], [-1, 1], [-1, -1], [1, -1]]) {
    const rows = raised.map(([inset, z]) => bend(inset).map(([x, v]) => [mx * x, my * v, z])), turn = mx * my > 0
    const point = (i, j) => rows[j][turn ? i : rows[0].length - 1 - i], n = rows[0].length + 1
    both(gridMesh(k, n, rows.length - 1, (u, v, i, j) => { const q = point(Math.max(0, Math.min(n - 2, i - 1)), j); return i % n ? q : [q[0] * .9998, q[1] * .9998, q[2] - 1.2] }), trim, 0, -frameH / 2, 0)
  }
  // Legs continue the sides of the frame and end in plastic feet.
  const [legW, legD] = p.leg, x = w / 2 - wideAt / 2
  const post = new T.RoundedBoxGeometry(legW * k, (leg - frameH + 30) * k, legD * k, 2, 1.5 * k), shoe = new T.RoundedBoxGeometry((legW + 2) * k, 26 * k, (legD + 2) * k, 2, 2 * k)
  for (const e of [-1, 1]) {
    both(post, trim, e * x, -(leg - 4 + frameH - 30) / 2, -deep / 2)
    both(shoe, detail, e * x, 13 - leg, -deep / 2)
    // A folding stay: two flat bars that meet on a rivet.
    const [, sy, sz] = place(0, -p.stay, -deep, 1)
    for (const side of [-1, 1]) solid(2, 15, sz + 16, e * (x - 6 - (side > 0 ? 2.2 : 0)), sy, side * (sz / 2 - 6), .8, trim)
    solid(8, 9, 9, e * (x - 7), sy, 0, 3, detail)
  }
  thingParts(k, add).bar(roundOutline(p.hingeRadius, 28), w - 2 * wideAt, 1, trim, [0, h - p.hingeRadius, 0], [0, quarterTurn])
}
// A roll-up banner: the sheet comes out of an aluminium case and hangs on a top rail that a pole holds from behind.
function buildRollUp(p, k, {add, solid}, {ink, trim, detail}) {
  const [w, h] = p.size, [a, b] = p.opening, {put, bar, spot} = thingParts(k, add), [caseW, cap, foot] = p.case
  const [sheetY, sheetZ, bow] = p.sheet, at = (u, v) => [(u - .5) * a, sheetY + v * b, sheetZ - bow * (2 * u - 1) ** 2 * Math.sin(Math.PI * v) ** 2]
  const face = gridMesh(k, 16, 16, at)
  face.parameters = {width: a * k, height: b * k, depth: 0}
  face.userData.surface = (u, v) => new T.Vector3(...at(u, v).map(q => q * k))
  add(face, ink)
  add(gridMesh(k, 16, 16, (u, v) => { const q = at(1 - u, v); return [q[0], q[1], q[2] - .5] }), trim)
  // The section of the case [z,y], its end plates with screws, and two turned feet.
  const section = smoothOutline(p.section.map(([z, y]) => [-z, y]).reverse(), 5), side = [0, quarterTurn]
  bar(section, caseW - 2 * cap, .4, trim, [0, 0, 0], side)
  const slot = Math.max(...p.section.map(q => q[1]))
  solid(caseW - 2 * cap, 1.2, 7, 0, slot + .3, sheetZ, .5, detail)
  for (const s of [-1, 1]) {
    bar(insetOutline(section, -1.4), cap, 1, detail, [s * (caseW - cap) / 2, 0, 0], side)
    for (const [z, y] of p.screws) bar(roundOutline(3.4, 20), 1.6, .5, trim, [s * caseW / 2, y, z], side)
    const [footAt, footW, footT] = foot
    bar(pillOutline(footW, p.size[2], 10), footT, 1.5, trim, [s * footAt, footT / 2, 0], [-quarterTurn, 0])
    for (const e of [-1, 1]) solid(footW + 1.5, footT + 1, 20, s * footAt, footT / 2 + .5, e * (p.size[2] / 2 - 11), 3, detail)
  }
  const [railH, railD] = p.rail, railY = h - 4 - railH / 2
  bar(pillOutline(railD, railH, railD * .42), a + 8, .6, trim, [0, railY, sheetZ], side)
  for (const s of [-1, 1]) bar(pillOutline(railD + 1.6, railH + 1.6, railD * .45), 5, 1, detail, [s * (a / 2 + 6), railY, sheetZ], side)
  // The pole of three tubes and its hook.
  const [poleZ, poleR] = p.pole, from = slot - 6, long = (railY - from) / 3
  for (let i = 0; i < 3; i++) bar(roundOutline(poleR - i * .7, 28), long + (i < 2 ? 0 : 1), .4, trim, [0, from + long * (i + .5), poleZ], [-quarterTurn, 0])
  bar(roundOutline(poleR + 4, 28), 9, 1, detail, [0, slot + 2, poleZ], [-quarterTurn, 0])
  solid(16, 30, 15, 0, railY - 11, poleZ, 3, detail)
  solid(16, 6, sheetZ - poleZ + railD / 2 + 4, 0, h - 3, (sheetZ + poleZ + railD / 2 + 4) / 2 - 2, 2, detail)
}
// A six-panel cap. Angles start at the front seam, y at the lower edge of the crown. Every stitch is a small raised lens.
function buildCap(p, k, {add}, {ink, trim, detail, body}) {
  const {height: H, half, front, back, power: [nf, ns, nb], cloth, rise} = p.crown, {reach, from, thick} = p.brim, rad = Math.PI / 180
  const [wide, tall] = p.opening, [archA, archH] = p.arch, low = p.printY - thick, turn = a => ((a + 180) % 360 + 360) % 360 - 180
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
  const unit = v => { const l = Math.hypot(...v) || 1; return v.map(q => q / l) }, mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t)
  const ease = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t) }
  // The crown: an ellipse in plan, a fuller curve over the forehead than over the neck. Seams lie in a groove, the back has soft folds.
  const skin = (a, y, inside = 0) => {
    const s = Math.sin(a * rad), c = Math.cos(a * rad), n = (c > 0 ? nf : nb) * c * c + ns * s * s, up = Math.min(.999995, Math.max(0, y / H))
    const f = (1 - up ** n) ** (1 / n), seam = Math.abs(((a % 60) + 90) % 60 - 30), rear = ease(75, 130, Math.abs(turn(a)))
    const push = f * ((Math.abs(turn(a)) < 30 ? -.3 : -.9) * Math.exp(-((seam / .8) ** 2)) + .9 * Math.sin(seam * 3 * rad)) + rear * 3.2 * up * (1 - up) * (Math.sin(y / 11 + a * .055) + .6 * Math.sin(y / 17 - a * .09)) - inside
    return [(half * f + push) * s, y - inside * up, ((c > 0 ? front : back) * f + push) * c]
  }
  const lookOut = (a, y) => { const o = skin(a, y), e = y > H - 1 ? -.05 : .3; return unit(cross(mix(o, skin(a + .4, y), 1).map((v, i) => v - o[i]), skin(a, y + e).map((v, i) => (v - o[i]) * Math.sign(e)))) }
  const curve = a => Math.abs(turn(a)) < from ? rise * (1 - (Math.sin(turn(a) * rad) / Math.sin(from * rad)) ** 2) : 0
  const hem = (a, grow = 0) => { const d = Math.abs(turn(a - 180)) / (archA + grow * .6); return d < 1 ? grow + archH * (1 - d ** 2.6) ** (1 / 2.6) : curve(a) + grow }
  // Rows of the artwork are level and evenly spaced over the front, its columns are true distances from the seam.
  const climb = [[low - tall / 2, 0]]
  for (let y = climb[0][0] + .5; climb.at(-1)[1] < tall; y += .5) climb.push([y, climb.at(-1)[1] + Math.hypot(...skin(3, y).map((v, i) => v - skin(3, y - .5)[i]))])
  const heightAt = v => { const i = Math.max(1, climb.findIndex(q => q[1] >= v * tall - 1e-6)), [a, b] = [climb[i - 1], climb[i]]; return a[0] + (b[0] - a[0]) * (v * tall - a[1]) / (b[1] - a[1]) }
  const bottom = heightAt(0), top = heightAt(1), known = new Map()
  const angleAt = (y, s) => {
    y = Math.max(bottom, Math.min(top, y))
    if (!known.has(y)) { const run = [0]; for (let a = .5; a <= 59; a += .5) run.push(run.at(-1) + Math.hypot(...skin(a, y).map((v, i) => v - skin(a - .5, y)[i]))); known.set(y, run) }
    const run = known.get(y), i = run.findIndex(r => r >= Math.abs(s) - 1e-9), j = Math.max(1, i)
    return Math.sign(s) * (j - 1 + (Math.abs(s) - run[j - 1]) / (run[j] - run[j - 1])) / 2
  }
  const edge = 32, frontal = [0, 1, 2, 7, 13, 19.5, 26, edge, 38, 44, 50, 55, 58, 59, 60], plain = [0, 1, 2, 6, 12, 18, 24, 30, 36, 42, 48, 54, 58, 59, 60]
  const rear = [0, 1, 2, 6, 11, 15.5, 19.3, 22.2, 24.2, 25.4, 25.9, archA, 28, 33, 40, 48, 55, 58, 59, 60], mirror = list => list.map(a => 60 - a).reverse()
  const cols = [frontal, plain, mirror(rear), rear, plain, mirror(frontal)].flatMap((list, i) => list.map(a => ({a: a + 60 * i, mid: 60 * i + 30})))
  const prints = 7, rows = [0, 1.2, 4, 9, 15, 21].map(y => y * bottom / 27)
  for (let i = 0; i <= prints; i++) rows.push(heightAt(i / prints))
  for (const f of [.12, .24, .36, .48, .59, .69, .78, .855, .915, .955, .98, .993, .9985, .99995]) rows.push(top + (H - top) * f)
  const first = 6, inner = [20, 17, 14, 11, 8, 5, 2, 0]
  const place = (col, y) => {
    const t = turn(col.a), side = Math.abs(t) || 0, sign = col.mid > 180 ? -1 : 1, own = angleAt(y, wide / 2)
    const a = side > 60 ? col.a : sign * (side <= edge ? Math.abs(angleAt(y, side / edge * wide / 2)) : own + (side - edge) * (60 - own) / (60 - edge))
    const join = bottom + (88 - bottom) * ease(70, 125, side), h = hem(a)
    return [a, y >= join ? y : h + (join - h) * y / join]
  }
  const points = [], flat = [], layers = [...inner.map(r => [r, cloth]), [0, cloth * .5], ...rows.map((_, r) => [r, 0])]
  layers.forEach(([r, inside], j) => cols.forEach(col => {
    const [a, y] = place(col, rows[r]), q = skin(a, y, inside), round = j === inner.length ? .5 : r === 0 && inside ? .1 : 0
    points.push(q[0], q[1] - round, q[2])
    const plan = Math.hypot(q[0], q[2])
    flat.push(plan * turn(a - col.mid) * rad, y + Math.max(0, 1 - plan / half) * 45)
  }))
  const line = cols.length, crown = [], picture = []
  for (let j = 0; j + 1 < layers.length; j++) for (let i = 0; i < line; i++) {
    const a = j * line + i, b = j * line + (i + 1) % line, c = a + line, d = b + line, row = j - inner.length - 1
    if (cols[i].a === cols[(i + 1) % line].a || i === line - 1) continue
    const art = row >= first && row < first + prints && [i, i + 1].every(n => Math.abs(turn(cols[n].a)) <= edge)
    ;(art ? picture : crown).push(a, b, d, a, d, c)
  }
  const normals = garmentNormals(points, [...crown, ...picture])
  const part = (list, slot, uvOf) => {
    const used = [...new Set(list)], at = new Map(used.map((v, i) => [v, i])), pick = (from, n) => used.flatMap(v => Array.from(from.slice(n * v, n * v + n)))
    const g = garmentMesh(pick(points, 3), pick(normals, 3), used.flatMap(uvOf), list.map(v => at.get(v)), pick(flat, 2), k, low)
    add(g, slot, 0, p.printY)
    return g
  }
  part(crown, body, v => [flat[2 * v] / 100, flat[2 * v + 1] / 100])
  const face = part(picture, ink, v => { const t = turn(cols[v % line].a), row = Math.floor(v / line) - inner.length - 1 - first; return [.5 + t / edge / 2, row / prints] })
  face.parameters = {width: wide * k, height: tall * k, depth: p.size[2] * k}
  face.userData.surface = (u, v) => { const y = heightAt(Math.max(0, Math.min(1, v))), q = skin(angleAt(y, (u - .5) * wide), y); return new T.Vector3(q[0] * k, (q[1] + thick) * k, q[2] * k) }
  // The brim: from the edge of the crown to a rounded front line, a little curved across.
  const tip = front + reach, base = front * Math.cos(from * rad)
  const brim = (s, t) => {
    const a = s * from, q = skin(a, curve(a)), e = 2 / p.brim.power, b = s * Math.PI / 2, w = half * Math.sin(from * rad) + (p.brim.half - half * Math.sin(from * rad)) * (1 - Math.abs(s) ** 8)
    const x = w * Math.sign(b) * Math.abs(Math.sin(b)) ** e, z = base + 1 + (tip - base - 1) * Math.max(0, Math.cos(b)) ** e, o = [q[0] * .985, q[2] - 1.5 * Math.cos(a * rad)]
    const X = o[0] + (x - o[0]) * t, Z = o[1] + (z - o[1]) * t
    return [X, (rise - 2.5 * t) * Math.max(0, 1 - (X / (half * Math.sin(from * rad))) ** 2) + thick * Math.abs(s) ** 14, Z]
  }
  const section = [[0, 0], [.2, 0], [.4, 0], [.6, 0], [.8, 0], [.94, 0], [.985, .12], [1, .4], [1, .7], [.985, .92], [.94, 1], [.5, 1], [0, 1]], bow = 60
  const sheet = (geo, cloth) => { geo.userData.clothMM = Float32Array.from(cloth); return geo }
  const visor = [], visorCloth = []
  for (let j = 0; j < section.length; j++) for (let i = 0; i <= bow; i++) { const q = brim(2 * i / bow - 1, section[j][0]); visor.push([q[0], q[1] + thick * (1 - section[j][1]), q[2]]); visorCloth.push(q[0], q[2]) }
  add(sheet(gridMesh(k, bow, section.length - 1, (u, v, i, j) => visor[(section.length - 1 - j) * (bow + 1) + i]), Array.from({length: section.length}, (_, j) => visorCloth.slice(0, 2 * bow + 2)).flat()), body)
  // Stitches along lines of [point, outward direction].
  const knots = [], ties = []
  const sew = (path, step = 3.8, long = 2.8, broad = .26, high = .16) => {
    const run = [0]
    for (let i = 1; i < path.length; i++) run.push(run[i - 1] + Math.hypot(...path[i][0].map((v, m) => v - path[i - 1][0][m])))
    let i = 1
    const at = s => { while (i < run.length - 1 && run[i] < s) i++; const t = (s - run[i - 1]) / (run[i] - run[i - 1] || 1); return [mix(path[i - 1][0], path[i][0], t), unit(mix(path[i - 1][1], path[i][1], t))] }
    for (let s = .4; s + long < run.at(-1); s += step) {
      const [a] = at(s), [m, n] = at(s + long / 2), [b] = at(s + long), across = unit(cross(n, b.map((v, j) => v - a[j]))), start = knots.length / 3, on = (q, d, h) => q.map((v, j) => v + across[j] * d + n[j] * h + (j === 1 ? thick : 0))
      knots.push(...on(a, -broad, .04), ...on(a, broad, .04), ...on(b, broad, .04), ...on(b, -broad, .04), ...on(m, 0, high))
      ties.push(start + 1, start, start + 4, start + 2, start + 1, start + 4, start + 3, start + 2, start + 4, start, start + 3, start + 4)
    }
  }
  // The front seam stays plain: the artwork crosses it.
  for (let seam = 1; seam < 6; seam++) for (const side of [-1, 1]) {
    const path = []
    for (let i = 0; i <= 70; i++) {
      const h = hem(seam * 60, 4), y = h + (H - .25 - h) * Math.sin(i / 70 * quarterTurn), r = Math.hypot(...[0, 2].map(m => skin(seam * 60, y)[m]))
      if (r < 9) break
      const a = seam * 60 + side * 2.6 / r / rad
      path.push([skin(a, y), lookOut(a, y)])
    }
    sew(path)
  }
  const round = []
  for (let a = 0; a <= 360; a += Math.abs(Math.abs(turn(a - 180)) - archA - 2.4) < 1.5 ? .1 : 1) { const y = hem(a, 4); round.push([skin(a, y), lookOut(a, y)]) }
  sew(round)
  for (let row = 0; row < p.brim.rows; row++) {
    const t = .955 - row * .118, path = [], end = 1 - .015 * (row + 1)
    for (let i = 0; i <= 90; i++) { const q = brim((2 * i / 90 - 1) * end, t); path.push([q, [0, 1, 0]]) }
    sew(path, 4, 3)
  }
  const thread = Array.from({length: knots.length / 3 * 2}, (_, i) => i % 2)
  add(garmentMesh(knots, garmentNormals(knots, ties), thread, ties, thread, k), trim)
  // Rings and domes sit on the cloth: [radius, height] turned around the outward direction.
  const disc = (o, n, profile, slot, count = 16) => {
    const e = unit(cross([.01, 1, .02], n)), f = cross(n, e), g = gridMesh(k, count, profile.length - 1, (u, v, i, j) => { const a = 2 * Math.PI * i / count, [r, h] = profile[j]; return o.map((q, m) => q + r * (Math.cos(a) * e[m] + Math.sin(a) * f[m]) + h * n[m] + (m === 1 ? thick : 0)) }, true)
    if (slot === body) g.userData.clothMM = Float32Array.from({length: 2 * g.attributes.position.count}, (_, i) => profile[Math.floor(i / 2 / (count + 1))][0] * [Math.cos, Math.sin][i % 2](2 * Math.PI * (Math.floor(i / 2) % (count + 1)) / count))
    add(g, slot)
  }
  for (let i = 0; i < 6; i++) {
    const a = 30 + 60 * i, y = H * .74, o = skin(a, y), n = lookOut(a, y)
    disc(o, n, [[3.8, -.3], [3.6, .25], [3, .5], [2.2, .5], [1.6, .25], [1.5, -.2]], trim)
    disc(o, n, [[1.7, .12], [.01, .12]], detail, 12)
  }
  disc([0, H - .9, 0], [0, 1, 0], [[7.6, 0], [8, 1], [7.7, 2.4], [6.6, 3.6], [4.6, 4.5], [2.2, 4.9], [.02, 5]], body, 28)
  // The snap closure: two plastic strips that overlap, pegs on one and ringed holes in the other.
  const strap = (a, y, out) => { const q = skin(a, 6), l = Math.hypot(q[0], q[2]); const f = 1 - (cloth + 1.2 - out) / l, chord = -back * Math.cos(archA * rad); return [q[0] * f, y, q[2] * f < chord ? (q[2] * f + chord) / 2 : q[2] * f] }
  for (const [start, end, out] of [[180 - archA - 4, 188, 1.5], [180 + archA + 4, 170, 0]]) {
    const n = 18, girth = pillOutline(1, 1, .3, 2)
    const sign = Math.sign(end - start), cut = t => { const d = Math.max(0, 1 - Math.abs(end - start) * (1 - t) * 1.65 / 7.5); return Math.sqrt(Math.max(.0004, 1 - d * d)) }
    const taper = i => i > n - 6 ? 1 - 7.5 / 1.65 / Math.abs(end - start) * (1 - Math.sin((i - n + 6) / 6 * quarterTurn)) : i / (n - 6) * (1 - 7.5 / 1.65 / Math.abs(end - start))
    add(gridMesh(k, girth.length, n, (u, v, i, j) => { const t = taper(j), [e, f] = girth[(sign < 0 ? i : girth.length - i) % girth.length], q = strap(start + (end - start) * t, 10.5 + f * 15 * cut(t) + thick, out + e * 1.4); return q }, true), detail)
  }
  for (let i = 0; i < 13; i++) {
    const a = 180 - archA + 4 + i * 4.1, o = strap(a, 10.5, a < 189 ? 2.2 : .7), n = unit([o[0], 0, o[2]])
    disc(o, n, a < 189 ? [[2.3, -.1], [2.2, .5], [1.6, .9], [.02, 1.05]] : [[2.4, -.1], [2.2, .4], [1.7, .4], [1.5, -.1]], detail, 10)
  }
}
// The room behind a shop window is one flat picture in two layers, so turning the shop still shows depth.
// The far layer is the back wall, folded forward at its four sides up to the window frame. The near layer has a clear background.
// Both lie on one sheet in mm: the far layer at the top, the near one under it. x starts in the middle, y at the ground.
function shopRoom(k, [w, h, low, deep, gap], z) {
  const left = -w / 2, right = w / 2, X = right + deep, shift = h - low + deep, bottom = low - deep - (h - low), top = h + deep
  const far = (x, y, d = 0) => [x, y, z + d], position = [], uv = [], index = []
  const quads = [
    [[left, low], [right, low], [right, h], [left, h], far],
    [[-X, low], [left, low], [left, h], [-X, h], (x, y) => far(left, y, left - x)],
    [[right, low], [X, low], [X, h], [right, h], (x, y) => far(right, y, x - right)],
    [[left, low - deep], [right, low - deep], [right, low], [left, low], (x, y) => far(x, low, low - y)],
    [[left, h], [right, h], [right, top], [left, top], (x, y) => far(x, h, y - h)],
    [[left, bottom], [right, bottom], [right, low - deep], [left, low - deep], (x, y) => far(x, y + shift, gap)],
  ]
  for (const [a, b, c, d, place] of quads) {
    const at = position.length / 3
    for (const [x, y] of [a, b, c, d]) {
      position.push(...place(x, y).map(n => n * k))
      uv.push((x + X) / (2 * X), (y - bottom) / (top - bottom))
    }
    index.push(at, at + 1, at + 2, at, at + 2, at + 3)
  }
  const geo = new T.CylinderGeometry(1, 1, 1, 3, 1), Attribute = geo.attributes.position.constructor
  geo.clearGroups()
  for (const [name, values, size] of [['position', position, 3], ['normal', position.map(() => 0), 3], ['uv', uv, 2]]) geo.setAttribute(name, new Attribute(new Float32Array(values), size))
  geo.setIndex(index)
  geo.computeVertexNormals()
  geo.parameters = {width: w * k, height: (h - low) * k, depth: deep * k}
  const mesh = new T.Mesh(geo, {slot: 9, side: 0})
  mesh.layers.disable(0)
  mesh.userData.legends = {room: [w, h, low, deep]}
  return mesh
}
// Paint both layers. Only the browser calls it. All shapes are plain, there is no text and no brand.
function paintShopRoom({room: [w, h, low, deep]}, width = 2048) {
  const X = w / 2 + deep, shift = h - low + deep, top = h + deep, bottom = low - deep - (h - low), u = width / (2 * X)
  const ctx = surface(width, Math.round((top - bottom) * u))
  const layer = down => ctx.setTransform(u, 0, 0, -u, X * u, (top + down) * u)
  const fade = (x0, y0, x1, y1, ...colors) => {
    const g = ctx.createLinearGradient(x0, y0, x1, y1)
    colors.forEach((c, i) => g.addColorStop(i / (colors.length - 1), c))
    return g
  }
  const box = (x0, y0, x1, y1, fill) => {
    ctx.fillStyle = fill
    ctx.fillRect(x0, y0, x1 - x0, y1 - y0)
  }
  const glow = (x, y, r, color) => {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r)
    g.addColorStop(0, color)
    g.addColorStop(1, color.replace(/[\d.]+\)$/, '0)'))
    box(x - r, y - r, x + r, y + r, g)
  }
  // The far layer: ceiling, wall, floor, an opening to the next room and shelves.
  layer(0)
  const floor = low + 520, wall = [-X, floor, X, h]
  box(-X, h, X, top, fade(0, h, 0, top, '#cfc4b3', '#e4dccf'))
  box(...wall, fade(0, floor, 0, h, '#c9bba6', '#ded3c3', '#d3c6b3'))
  for (const s of [-1, 1]) box(s * w / 2, floor, s * X, h, fade(s * w / 2, 0, s * X, 0, 'rgba(92,72,52,.22)', 'rgba(92,72,52,.05)'))
  glow(1350, 2150, 900, 'rgba(255,240,212,.6)')
  glow(-1450, 2500, 1000, 'rgba(255,240,212,.45)')
  box(-X, low - deep, X, floor, fade(0, floor, 0, low - deep, '#8d7a64', '#a89379', '#b7a48b'))
  box(-X, floor, X, floor + 70, '#bfae97')
  box(-480, floor, 420, 2130, '#ece3d6')
  box(-420, floor, 360, 2070, fade(-420, 0, 360, 0, '#8f7f6c', '#a99885', '#b5a591'))
  box(-420, floor - 90, 360, floor, fade(0, floor - 90, 0, floor, '#93806a', '#7d6b57'))
  // Shelves with a few plain vases, each with a soft shadow on the wall.
  const vase = (x, y, r, tall, neck, color, dark) => {
    ctx.beginPath()
    ctx.moveTo(x - r * .6, y)
    ctx.bezierCurveTo(x - r * 1.25, y + tall * .3, x - r * 1.05, y + tall * .62, x - neck, y + tall * .78)
    ctx.lineTo(x - neck, y + tall)
    ctx.lineTo(x + neck, y + tall)
    ctx.lineTo(x + neck, y + tall * .78)
    ctx.bezierCurveTo(x + r * 1.05, y + tall * .62, x + r * 1.25, y + tall * .3, x + r * .6, y)
    ctx.fillStyle = fade(x - r, 0, x + r, 0, color, color, dark)
    ctx.fill()
  }
  const [from, to] = [-2120, -780]
  for (const y of [1130, 1560, 1990]) {
    Object.assign(ctx, {shadowColor: 'rgba(70,50,32,.55)', shadowBlur: 95 * u, shadowOffsetY: 60 * u})
    box(from, y - 40, to, y, '#8a6748')
    ctx.shadowColor = 'transparent'
    box(from, y - 40, to, y, fade(0, y - 40, 0, y, '#8a6748', '#a67f5b'))
    box(from, y - 5, to, y, '#c39b75')
  }
  vase(-1900, 1130, 95, 250, 40, '#efe8dc', '#c3b6a3')
  vase(-1640, 1130, 70, 170, 34, '#b77a5a', '#8b5a41')
  vase(-1080, 1130, 110, 210, 60, '#8d9a86', '#69745f')
  vase(-1760, 1560, 75, 290, 26, '#7d8a90', '#5b666b')
  vase(-1330, 1560, 100, 190, 52, '#efe8dc', '#c3b6a3')
  vase(-1000, 1560, 62, 240, 24, '#c9a27c', '#9b7753')
  vase(-1880, 1990, 105, 200, 56, '#c9a27c', '#9b7753')
  vase(-1210, 1990, 82, 270, 30, '#efe8dc', '#c3b6a3')
  vase(-960, 1990, 60, 160, 30, '#8d9a86', '#69745f')
  // The near layer: a counter with two lamps above it and a plant.
  layer(shift)
  const [cl, cr, up] = [720, 2060, 1130]
  box(cl, low, cr, up - 60, fade(cl, 0, cr, 0, '#a37d59', '#b98f69', '#a07a57'))
  for (let x = cl + 67; x < cr - 10; x += 67) box(x, low, x + 9, up - 60, 'rgba(70,46,28,.42)')
  box(cl, up - 150, cr, up - 60, fade(0, up - 60, 0, up - 150, 'rgba(60,38,22,.5)', 'rgba(60,38,22,0)'))
  box(cl - 45, up - 60, cr + 45, up, fade(0, up - 60, 0, up, '#d8cfc1', '#f3ede3'))
  for (const x of [1050, 1720]) {
    box(x - 4, 2150, x + 4, h, '#4a4039')
    ctx.beginPath()
    ctx.moveTo(x - 170, 1960)
    ctx.bezierCurveTo(x - 160, 2100, x - 70, 2165, x, 2165)
    ctx.bezierCurveTo(x + 70, 2165, x + 160, 2100, x + 170, 1960)
    ctx.fillStyle = fade(x - 170, 0, x + 170, 0, '#f1e9dc', '#ded2c0', '#b9aa95')
    ctx.fill()
    box(x - 170, 1948, x + 170, 1962, '#fff6e2')
  }
  const leaf = (x, y, angle, long, wide, light, dark) => {
    ctx.save()
    ctx.translate(x, y)
    ctx.rotate(angle)
    for (const [s, color] of [[-1, light], [1, dark]]) {
      ctx.beginPath()
      ctx.moveTo(0, 0)
      ctx.bezierCurveTo(s * wide, long * .3, s * wide * .8, long * .75, 0, long)
      ctx.fillStyle = color
      ctx.fill()
    }
    ctx.restore()
  }
  const plant = -2010
  for (const [a, l, n, c, d] of [[1.05, 620, 85, '#5d7258', '#4b5e48'], [-1, 560, 80, '#5d7258', '#4b5e48'], [.66, 830, 95, '#6b8263', '#566b50'],
    [-.6, 800, 95, '#6b8263', '#566b50'], [.3, 980, 100, '#7a916f', '#61775a'], [-.24, 940, 100, '#7a916f', '#61775a'], [.03, 1090, 95, '#88a07b', '#6b8263']]) leaf(plant, 820, a, l, n, c, d)
  ctx.beginPath()
  ctx.moveTo(plant - 190, 860)
  ctx.lineTo(plant + 190, 860)
  ctx.lineTo(plant + 140, low)
  ctx.lineTo(plant - 140, low)
  ctx.fillStyle = fade(plant - 190, 0, plant + 190, 0, '#f0e9dd', '#e2d8c9', '#b9ab97')
  ctx.fill()
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  return ctx
}
// A shop front: a piece of wall with a framed window and a door, a picture of a room behind the glass and a light box above.
// Every pane is a part of its own, so a sticker placed on the glass stays sharp and ends at the frame.
function buildShopFront(p, k, {group, add, solid}, {ink, trim, detail, body}) {
  const [W, H, D] = p.size, [a, b] = p.opening, [w, h] = p.window, {bar, bolt} = thingParts(k, add), block = (w, h, d, x, y, z, r, mat) => solid(w, h, d, x, y, z, r, mat, 1)
  const [boxW, boxH, boxD, rim, boxY] = p.lightBox, front = D / 2, back = front - boxD, wall = back - 30
  // Two points at every corner keep the long sides flat.
  const crisp = (points, r = 4) => points.flatMap((q, i) => [points.at(i - 1), points[(i + 1) % points.length]].map(n => {
    const l = Math.hypot(n[0] - q[0], n[1] - q[1])
    return q.map((v, m) => v + (n[m] - v) * r / l)
  }))
  // The light box: a rim around a sheet of acrylic that lies a little deeper.
  const face = add(deviceScreen(a, b, 0, 1, k), ink, 0, boxY, front - 9)
  // New artwork on the other parts takes its size from this height: the window, not the low sign.
  face.geometry.parameters.height = h * k
  face.geometry.userData.surface = (u, v) => new T.Vector3((u - .5) * a * k, (boxY + (v - .5) * b) * k, (front - 9) * k)
  const edge = inset => pillOutline(boxW - 2 * inset, boxH - 2 * inset, Math.max(1, 5 - inset), 4)
  add(deviceMesh().sweep([[[edge(0), back], [edge(0), front - 3]], [[edge(0), front - 3], [edge(1), front - .8], [edge(3), front]],
    [[edge(3), front], [edge(rim), front]], [[edge(rim), front], [edge(rim), front - 10]]], {start: true}).build(k), body, 0, boxY)
  for (const s of [-1, 1]) for (const e of [-1, 1]) {
    const x = s * boxW * .36, y = boxY + e * boxH / 2
    block(70, 6, boxD * .6 + 30, x, y + e * 3, wall + (boxD * .6 + 30) / 2, 1, detail)
    block(70, 74, 6, x, y + e * 37, wall + 3, 1, detail)
    bolt(16, detail, [x, y + e * 46, wall + 6], [0, 0])
  }
  // The wall runs around the window down to the ground. It is as deep as the niche with the picture and closed at the back.
  const [base, near, plate] = p.room, rear = -front + plate
  bar(crisp([[w / 2, 0], [W / 2, 0], [W / 2, H], [-W / 2, H], [-W / 2, 0], [-w / 2, 0], [-w / 2, h], [w / 2, h]]), wall + front, 4, trim, [0, 0, (wall - front) / 2], [0, 0])
  block(w + 8, h + 4, plate - 5, 0, h / 2 + 2, rear - plate / 2 - 1.5, 0, trim)
  // The frame: posts over the full height, rails between them, panels under the windows.
  const [depth, recess] = p.frame, z = wall - recess - depth / 2, [top, over, head, low, under, foot] = p.rails
  for (const [x, t] of p.posts) block(t, h, depth, x, h / 2, z, 0, detail)
  const spans = p.posts.slice(1).map(([x, t], i) => [p.posts[i][0] + p.posts[i][1] / 2, x - t / 2])
  const rail = ([l, r], y0, y1, d = depth, at = z) => block(r - l, y1 - y0, d, (l + r) / 2, (y0 + y1) / 2, at, 0, detail)
  const pane = ([l, r], y0, y1) => add(deviceScreen(r - l, y1 - y0, 0, .5, k), {slot: 8, side: 0}, (l + r) / 2, (y0 + y1) / 2, z)
  const [sillH, sillD] = p.sill
  spans.forEach((span, i) => {
    rail(span, top, h)
    if (i === 1) return
    pane(span, low, top)
    rail(span, under, low)
    rail(span, foot, under, depth - 40)
    rail(span, 0, foot)
    rail(span, low - sillH, low, sillD + 10, z + depth / 2 + sillD / 2 - 5)
  })
  // The door leaf has a small gap at the sides and below, a stop closes the one on top: the live shadows broke it into dashes. Its middle rail continues the line of the sill.
  const opening = spans[1], [stile, header, kick, threshold] = p.door, leaf = [opening[0] + 4, opening[1] - 4], glass = [leaf[0] + stile, leaf[1] - stile], leafD = 65
  pane(opening, over, top)
  rail(opening, head, over)
  rail(opening, 0, threshold)
  for (const x of [[leaf[0], glass[0]], [glass[1], leaf[1]]]) rail(x, threshold + 5, head - 4, leafD)
  rail(leaf, head - 4, head, leafD)
  rail(glass, head - 4 - header, head - 4, leafD)
  rail(glass, under, low, leafD)
  rail(glass, kick, under, leafD - 40)
  rail(glass, threshold + 5, kick, leafD)
  pane(glass, low, head - 4 - header)
  const [gripD, gripH, gripY] = p.handle, gripX = leaf[0] + stile / 2, gripZ = z + leafD / 2 + 50, steel = {...detail, renderSlot: steelSlot}
  bar(roundOutline(gripD / 2, 20), gripH, 2, steel, [gripX, gripY, gripZ], [quarterTurn, 0])
  for (const e of [-1, 1]) bar(roundOutline(8, 14), 52, .5, steel, [gripX, gripY + e * gripH * .36, gripZ - 25], [0, 0])
  group.userData.legends = shopRoom(k, [w - 2, h - 1, base, z - depth / 2 - rear, near], rear)
}
const thingBuilders = {display: buildDisplay, watch: buildWatch, roundSign: buildRoundSign, pavement: buildPavementBoard, rollUp: buildRollUp, cap: buildCap, shopFront: buildShopFront}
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
  if (thingBuilders[p.build]) thingBuilders[p.build](p, k, {group, add, solid}, {ink, trim, detail, body})
  else if (p.hinge) buildLaptop(p, k, {group, add, solid}, {ink, trim, detail, body})
  else if (p.rearEdge) buildHandheld(p, k, {group, add}, {ink, trim, detail, body})
  else if (p.pieces) {
    const {parts, surface} = assemblyOf(p), base = new T.RoundedBoxGeometry(...p.size.map(v => v * k), 1, 0)
    const materials = [body, body, body, body, ink, body, ...[trim, detail, body].map(m => ({...m, renderSlot: m.slot}))]
    for (const {faces} of parts) add(trianglesGeometry(base, faces, k), materials)
    group.children[0].geometry.userData = {surface: (u, v) => surface(u, v).multiplyScalar(k)}
  }
  else if (p.profile) {
    const q = p.profile,
      [R, H] = q.at(-1),
      [lo, hi] = p.print
    const a = [radiusAt(q, lo), lo],
      b = [radiusAt(q, hi), hi]
    const wall = [a, ...q.filter((v) => v[1] > lo && v[1] < hi), b]
    // A lid that can come off shows what is under it: the neck, the thread and the rim.
    const lid = p.opened && lidOf(p), thread = lid && threadOf(lid, H)
    if (thread && !lid.neck && !lid.plug) {
      // The neck is in the outline already, under the pipette. It only gets the thread.
      const rows = threadRows(wall, thread)
      cutThread(turn(rows.points, ink).geometry, rows, thread, k)
    } else turn(wall, ink)
    const bottom = [[0, 0], ...q.filter((v) => v[1] < lo), a]
    if (p.shape === 'pen') {
      const tip = penTip(q)
      const join = bottom.findIndex(([, y]) => y === tip[1])
      turn(bottom.slice(0, join + 1), trim)
      if (join < bottom.length - 1) turn(bottom.slice(join), body)
      ring(tip[1], tip[0] + 0.1, 0.1, detail)
    } else turn(bottom, body)
    const top = [b, ...q.filter((v) => v[1] > hi)], painted = lid && p.material === 'metal' ? top.length + 1 : Infinity
    if (p.wall) {
      const t = p.wall,
        inner = (r) => Math.max(0.1, r - t)
      // Sheet metal turns outwards into its rolled rim: the inner wall bends over to the top edge in one curve.
      let turnAt = p.curl ? H - p.curl : H - t * 0.3
      if (lid?.neck) {
        const [n, up, wall] = lid.neck, T2 = H + up
        top.push([n + .4, H], [n, H + .4], [n, T2 - .5], [n - .15, T2 - .15], [n - Math.min(.6, wall / 2), T2], [n - wall + .3, T2], [n - wall, T2 - .3])
        turnAt = H - 1
      } else if (lid?.rim) {
        top.push(...lid.rim.map(([r, y]) => [r, H + y]))
        turnAt = H - 4.5
      } else if (p.curl) {
        const side = inner(radiusAt(q, turnAt)), steps = 12
        for (let i = 1; i <= steps; i++) {
          const a = Math.PI / 2 * i / steps
          top.push([side + (R - side) * (1 - Math.sin(a)), turnAt + p.curl * Math.cos(a)])
        }
      } else top.push([R - t * 0.4, H], [inner(R), turnAt])
      for (const [r, y] of q.slice().reverse()) if (y < turnAt && y > p.base + t) top.push([inner(r), y])
      const floor = inner(radiusAt(q, p.base))
      top.push([floor, p.base + t * 0.35], [Math.max(0.01, floor - t * 0.3), p.base], [0, p.base])
    } else top.push([0, H])
    // The paint of a metal bottle ends under the lid. The neck and the inside are bare steel.
    const steel = top.splice(painted)
    const neck = (points, mat) => {
      const rows = thread && lid.neck ? threadRows(points, thread) : {points}, {geometry} = turn(rows.points, mat)
      if (rows.last) cutThread(geometry, rows, thread, k)
      if (lid) insideFirst(geometry, rows.points.length)
    }
    if (steel.length) turn(top, body)
    else neck(top, body)
    if (p.rim) ring(H - p.rim / 2, R + p.rim * 0.4, p.rim / 2)
    for (const [y, r, t] of p.bands || []) ring(y, r, t)
    const still = group.children.length
    if (p.cap) {
      const { radius: r, height: h, ribs: n } = p.cap
      const bevel = Math.min(h * 0.16, r * 0.06)
      if (p.cap.profile) flaskLid({add, turn}, p, H, k, {trim, detail, body}, lid)
      else if (p.dropper) dropper(turn, p.dropper, p.cap, H, trim, detail, lid)
      else if (p.shape === 'cup') {
        turn(
          [
            ...(lid ? [[0, H + h * 0.73 - .7], [r * 0.68, H + h * 0.73 - .7], [r * 0.72, H + h - .8], [r * 0.85, H + h - .8],
              [r * 0.895, H + h * 0.8], [r * 0.9, H + h * 0.3], [r * 0.9, H + .05]] : []),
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
        // The opening stands a hair above the lid: level with it, the lid showed through in ragged pieces.
        const slot = solid(r * 0.33, h * 0.04, r * 0.087, 0, H + h * 0.99, r * 0.8, h * 0.017, detail)
        slot.rotation.y = 0.12
      } else {
        const inside = lid ? lidInside(lid, H) : [[0, H]]
        const cap = turn(
          [
            ...inside,
            ...(inside.at(-1)[0] < r - bevel ? [[r - bevel, H]] : []),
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
    const lidEnd = group.children.length
    if (p.strainer) {
      const {radius: r, from} = p.strainer
      add(strainer(k, p.strainer), detail)
      turn([[0, from], [r - 3, from], [r - 1.5, from + .4], [r - .4, from + 1.5], [r, from + 3]], detail)
    }
    // Extra lathe parts and swept hardware. Their heights are counted from the foot, like those of the profile.
    const hardware = group.children.length
    for (const part of p.turned || []) turn(part.profile, {trim, detail, body}[part.slot])
    const swept = group.children.length
    if (p.pump) pumpHead(k, p.pump, H, add, {trim, detail})
    for (const part of p.sweeps || []) add(sweep(k, part), {trim, detail, body}[part.slot])
    if (lid) {
      group.children.forEach((part, i) => {
        if (i >= still && i < lidEnd || i >= hardware) part.userData.moves = i >= swept + (lid.hang ?? Infinity) ? 'hang' : 'cap'
      })
      if (steel.length) neck([top.at(-1), ...steel], {...body, renderSlot: steelSlot})
      if (lid.flange) {
        // The strainer hangs by a flange on the rim.
        const {radius: r, wall: t, to} = p.strainer, n = lid.neck[0], T2 = H + lid.neck[1]
        turn([[r, to], [r, T2], [n - .2, T2], [n, T2 + .2], [n, T2 + 1], [n - .2, T2 + 1.2], [r - t + .2, T2 + 1.2], [r - t, T2 + 1], [r - t, to]], detail)
      }
    }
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
  } else if (['bar', 'pop', 'band', 'tube', 'sleeve'].includes(p.shape) || p.style === 'soft') {
    softProduct(p, k, add, turn, {ink, trim, detail, body, back: {slot: 4, side: 0}})
  } else if (p.board) {
    foldedPack(p, k, group, [ink, trim, detail, body])
    if (p.style === 'frame') group.add(pictureGlass(p, k))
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
      if (p.strapped) {
        badgeStrap(group, k, h, -.4, { trim, detail })
        if (hasBadgeFilm(p)) badgeFilm(group, k)
        group.updateMatrixWorld()
        return group
      }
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
      // {flush}: a magazine is trimmed together with its cover.
      if (p.flush) solid(w - .3, h - .3, d - t * 2, 0, y, 0, .1, detail)
      else solid(w - 3, h - 4, d - t * 2, 0, y, 0, 0.7, detail)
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
      const horizontal = p.style !== 'drawer' && p.style !== 'sleeve'
      // A {snug} box with a hinged lid is one closed body: its lid opens on a fold and needs no seam around the walls.
      const whole = p.snug && horizontal, seam = whole ? 0 : p.seam, gap = whole ? 0 : Math.min(1, d * 0.012)
      // Split the carton at the real closure and keep the design continuous across the seam.
      group.remove(plane)
      front[5] = {slot: 4, side: 0}
      for (const upper of whole ? [false] : [false, true]) {
        const W = horizontal ? w : upper ? seam : w - seam,
          H = horizontal ? (upper ? seam : h - seam) : h
        const X = horizontal ? 0 : upper ? (w - W) / 2 : -seam / 2,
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
      if (!whole) solid(w - gap * 3, h - gap * 3, d - gap * 3, 0, h / 2, 0, gap, trim)
      const line = gap * 0.68,
        side = -w / 2 + line * 0.5
      if (whole) {
        // Nothing is drawn on it.
      } else if (p.style === 'drawer') {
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
      } else if (p.style === 'pizza') {
        // The lid lies on the side walls and goes down behind the front wall, which has a cut for a finger.
        const z = d / 2 - 1.6, front = 2 * p.sheet + .6
        for (const s of [-1, 1]) solid(.3, h - 2 - front, .3, s * (w / 2 - .1), (h - 2 + front) / 2, z, .1, trim)
        solid(w - 3, .3, .3, 0, front - .15, d / 2 - .1, .1, trim)
        solid(20, .3, 9, 0, .1, d / 2 - 5, 4.4, trim)
      } else {
        solid(w * 0.94, line, line, 0, h - line * 0.5, -d * 0.45, 0.2, trim)
        for (const x of [-w * 0.46, w * 0.46])
          solid(line, line, d * 0.41, x, h - line * 0.5, d * 0.21, 0.1, trim)
      }
    }
  }
  // The closed lid leaves .14 mm above the keycaps.
  if (['phone', 'tablet', 'laptop'].includes(p.device)) displayGlass(group, (p.device === 'laptop' ? .11 : .26) * k)
  if (hasBadgeFilm(p)) badgeFilm(group, k)
  // The frame rises above the poster by a hundredth of the depth: the pane stays inside it.
  if (glazedSign(p.id)) displayGlass(group, p.size[2] * .008 * k)
  // Last in the list, so saved placements keep the number of their part.
  if (group.userData.legends) {
    group.add(group.userData.legends)
    delete group.userData.legends
  }
  group.updateMatrixWorld()
  return group
}

const inRange = (n, low, high) => Number.isFinite(n) && n >= low && n <= high
// Sketches whose model is built from a few numbers of the agent. {trim} is what the person named: the letter side, the
// sticker, the page or the insert. {size} is how much room the model takes. Each returns null for numbers it cannot build.
const sketchForms = {
  envelope(p, [w, h], { folds }) {
    const { flap = h * .23, sides = Math.min(15, w * .1) } = folds || {}
    if (!inRange(w, 90, 500) || !inRange(h, 60, 400) || !inRange(flap, 12, h * .8) || !inRange(sides, 5, w * .3)) return null
    return { size: [w, h, .9], opening: [w, h], board: .14, folds: { flap, sides, back: h - .5, round: Math.min(7, flap * .28) },
      parts: ['Paper', 'Flap', 'Sheet'], trimColor: p.color, detailColor: '#ffffff', logo: { scale: .8 } }
  },
  sticker(p, [w, h]) {
    const small = Math.min(w, h)
    if (!inRange(small, 15, 1000) || !inRange(Math.max(w, h), 15, small * 6)) return null
    const round = w === h && p.radius >= w * .49, radius = round ? w / 2 : p.radius
    const long = round ? w * 19 / 60 : small * .42, k = long / 19, flat = { opening: [w, h], radius }
    return { ...flat, trim: [w, h, .16], size: round ? [58, 58, 14].map(v => v * k) : [w, h, 14 * k], board: .16,
      peel: { from: stickerReach(flat, [Math.SQRT1_2, Math.SQRT1_2]) - long, radius: 6.5 * k, angle: 45 },
      parts: ['Sticker', 'Back'], trimColor: '#dcd8cc', logo: round ? { x: -70, y: 640, scale: .95 } : { scale: .8 } }
  },
  assembly(p, size, { pieces, moves, opens }) {
    const some = (list, low, high) => Array.isArray(list) && list.length >= low && list.length <= high
    const triple = (a, low, high) => some(a, 3, 3) && a.every((v, i) => inRange(v, low(size[i]), high(size[i])))
    const place = a => triple(a, n => -n * .3, n => n * 1.3), tones = ['main', 'trim', 'detail']
    if (Math.max(...size) > Math.min(...size) * 60 || !some(pieces, 2, 24) || !some(moves, 1, 4)) return null
    const read = pieces.map(q => {
      if (!q || !place(q.at) || !tones.includes(q.tone ?? 'main')) return null
      const at = [...q.at], tone = q.tone ?? 'main'
      if (q.form === 'box') {
        if (!triple(q.size, () => .3, n => n * 1.3)) return null
        const small = Math.min(...q.size), radius = q.radius ?? +Math.min(1, small * .1).toFixed(2), piece = { form: 'box', at, size: [...q.size], radius, tone }
        if (!inRange(radius, 0, small / 2)) return null
        if (q.open === undefined) return piece
        if (!Object.hasOwn(boxSides, q.open) || !inRange(q.wall, .3, small * .45)) return null
        return { ...piece, open: q.open, wall: q.wall, radius: Math.min(radius, q.wall * .9) }
      }
      if (q.form !== 'round' || !turnAxes.includes(q.axis) || !some(q.profile, 2, 24)) return null
      const reach = Math.max(...size) * 1.3
      if (!q.profile.every(v => some(v, 2, 2) && inRange(v[0], 0, reach / 2) && inRange(v[1], 0, reach))) return null
      const profile = q.profile.map(v => [...v]).filter((v, i, all) => !i || v[0] !== all[i - 1][0] || v[1] !== all[i - 1][1])
      if (profile[0][0]) profile.unshift([0, profile[0][1]])
      if (profile.at(-1)[0]) profile.push([0, profile.at(-1)[1]])
      // The section goes round once, from the lower end out and up, and never crosses itself.
      const side = (a, b, c) => Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])), last = profile.length - 1
      const crossed = profile.slice(1).some((b, i) => profile.slice(1).some((d, j) => j > i + 1 && side(profile[i], b, profile[j]) * side(profile[i], b, d) < 0 &&
        side(profile[j], d, profile[i]) * side(profile[j], d, b) < 0))
      const area = profile.reduce((sum, v, i) => { const n = profile[i < last ? i + 1 : 0]; return sum + v[0] * n[1] - n[0] * v[1] }, 0)
      if (crossed || Math.abs(area) < .1 || profile.length > 26) return null
      return { form: 'round', at, axis: q.axis, profile: area < 0 ? profile.reverse() : profile, tone }
    })
    if (read.includes(null)) return null
    // Together the pieces take the named size, so the model is as large as the person asked.
    const solids = read.map(q => (q.form === 'box' ? blockPiece : turnedPiece)(q))
    // A piece that is all inside a solid block, or level with its face, would never be seen or would flicker.
    if (solids.some(s => solids.some((o, j) => o !== s && read[j].form === 'box' && !read[j].open && size.every((_, i) => s.low[i] >= o.low[i] - .01 && s.high[i] <= o.high[i] + .01)))) return null
    const ends = size.map((n, i) => [Math.min(...solids.map(s => s.low[i])) / n, Math.max(...solids.map(s => s.high[i])) / n])
    if (ends.some(([low, high]) => low < -.3 || low > .02 || high < .98 || high > 1.3) || ends[1][0] < -.002) return null
    // A name may come with a number, "Drawer 2". The first spelling counts for the parts that share it.
    const names = moves.map(m => typeof m?.name === 'string' ? m.name.replace(/[^\p{L}\p{N} ]/gu, '').replace(/ +/g, ' ').trim().slice(0, 24).trim() : '')
    const nameOf = i => names.find(n => n.toLowerCase() === names[i].toLowerCase())
    const taken = new Set(), ways = moves.map((m, at) => {
      if (!m || !some(m.pieces, 1, read.length) || !m.turn === !m.slide) return null
      for (const i of m.pieces) {
        if (!Number.isInteger(i) || !read[i] || taken.has(i)) return null
        taken.add(i)
      }
      const { turn, slide } = m, { axis } = turn || slide, list = { ...nameOf(at) && { name: nameOf(at) }, pieces: [...m.pieces] }
      if (!turnAxes.includes(axis)) return null
      if (turn) return place(turn.at) && inRange(turn.degrees, 5, 180) ? { ...list, turn: { axis, at: [...turn.at], degrees: turn.degrees } } : null
      const long = size[turnAxes.indexOf(axis)]
      return inRange(slide.by, long * .05, long * 1.5) ? { ...list, slide: { axis, by: slide.by } } : null
    })
    if (ways.includes(null) || taken.size === read.length) return null
    const used = Math.max(...read.map(q => tones.indexOf(q.tone))), name = typeof opens === 'string' ? opens.replace(/[^\p{L} ]/gu, '').trim().slice(0, 24) : ''
    const made = { size, pieces: read, moves: ways, ...name && { opens: name }, parts: ['Body', 'Trim', 'Details'].slice(0, used + 1),
      material: p.material === 'glass' ? 'plastic' : p.material, trimColor: p.color, detailColor: '#2c2c2e' }
    const whole = assemblyOf(made)
    return whole && { ...made, logo: whole.logo }
  },
  badge(p, [w, h]) {
    if (!inRange(w, 40, 200) || !inRange(h, 40, 300)) return null
    return { trim: [w, h, 1.6], opening: [w, h], size: [w + 4, h + 4, 1.6], radius: 1.5, count: 1, lift: 25,
      trimColor: '#aaaeb7', detailColor: '#202633' }
  },
  book(p, [w, h, d], { binding }) {
    if (!inRange(w, 40, 1000) || !inRange(h, 40, 1000)) return null
    if (binding !== 'staple') return ['perfect', 'hard', 'wire'].includes(binding) && inRange(d, binding === 'wire' ? 6 : 1.5, binding === 'wire' ? 40 : 80) &&
      d < w * .5 ? { binding, size: [w, h, d] } : null
    if (!inRange(d, .8, 6) || h < 60) return null
    const leaves = Math.min(12, Math.max(3, Math.round(d / .4))), arch = 7 * w / 148.5
    return { binding, trim: [w, h, d], style: 'spread', size: [w * 592 / 297, h, 1.5 * leaves / 7 + arch], opening: [w * 2, h], board: .14,
      bend: { leaves, pitch: .2, arch, peak: .3 }, staple: [.55, 12], parts: ['Pages', 'Staples', 'Cover'],
      trimColor: '#8f9299', detailColor: p.color, logo: { x: Math.round(576 * w / h), scale: .72 * Math.min(1, 1.417 * w / h) } }
  },
}
// How a new sketch stands: "closed", "partly", "open", a number on its own slider, or {fold, pull, strap, openParts} and the liquid in a glass vessel. Kept as numbers.
// Undefined when nothing is asked, null when the sketch cannot stand like that.
function readStart(raw, p) {
  if (raw === undefined || raw === null) return
  const way = openingFor(p.id, p), whole = typeof raw === 'object'
  if (whole && (Array.isArray(raw) || !Object.keys(raw).every(key => ['fold', 'pull', 'strap', 'openParts', 'liquid', 'liquidLevel', 'liquidColor', 'liquidDispersion'].includes(key)))) return null
  const { pull, strap, fold, openParts, liquid, liquidLevel, liquidColor, liquidDispersion } = whole ? raw : { fold: raw }, start = {}
  if ([liquid, liquidLevel, liquidColor, liquidDispersion].some(v => v !== undefined)) {
    if (p.material !== 'glass' || !holdsLiquid(p) || ![undefined, true, false].includes(liquid)) return null
    if ([liquidLevel, liquidDispersion].some(v => v !== undefined && !inRange(v, 0, 100)) || liquidColor !== undefined && !/^#[0-9a-f]{6}$/i.test(liquidColor)) return null
    if (liquid !== false) for (const [key, v] of Object.entries({ liquid: true, liquidLevel, liquidColor, liquidDispersion })) if (v !== undefined) start[key] = v
  }
  if (strap !== undefined) {
    if (typeof strap !== 'boolean' || p.shape !== 'badge') return null
    if (strap) start.strap = true
  }
  const angle = { closed: 0, partly: way?.half, open: way?.max }[fold] ?? fold
  if (angle !== undefined && !(angle === 0 && !way)) {
    if (!way || !inRange(angle, 0, way.max)) return null
    start.fold = angle
  }
  if (pull !== undefined && pull !== 0) {
    if (!way?.sheet || !inRange(pull, 0, 100) || (start.fold ?? way.max) !== way.max) return null
    Object.assign(start, { fold: way.max, pull })
  }
  if (openParts !== undefined) {
    const places = readParts(openParts, way?.controls)
    if (!places) return null
    start.openParts = Object.fromEntries(places.map(([i, at]) => [way.controls[i].name, at]))
  }
  return Object.keys(start).length ? start : undefined
}
const sketchShelves = { cup: 'drink', bottle: 'bottle', card: 'print', folder: 'office', box: 'package', book: 'print', badge: 'print', assembly: 'package' }
// Agent responses are untrusted. Reconstruct a bounded set of numeric parameters only. A saved sketch reads back the same.
function readDesign(raw, id = 'draft' + crypto.randomUUID().replaceAll('-', '')) {
  if (
    !raw ||
    !/^draft[0-9a-f]{32}$/.test(id) ||
    !Object.hasOwn(sketchShelves, raw.shape)
  )
    return null
  const { shape } = raw
  const hex = (value) => /^#[0-9a-f]{6}$/i.test(value) ? value : undefined
  const text = (value) => (typeof value === 'string' ? value.slice(0, 480) : '')
  const mm = (n, high = 3000) => Number.isFinite(n) && n >= 0.05 && n <= high
  const p = {
    id,
    name:
      text(raw.name)
        .replace(/[^\p{L}\d ×().,-]/gu, '')
        .trim()
        .slice(0, 45) || 'My sketch',
    category: sketchShelves[shape],
    shape,
    aliases: [],
    ref: text(raw.ref) || 'Sketch from a description',
    measured: text(raw.measured) || 'Approximate dimensions.',
    estimated: text(raw.estimated) || 'Proportions are inferred from the description.',
    source: /^https:\/\/[\w.-]+\//.test(text(raw.source)) ? text(raw.source) : '',
    material: ['glass', 'ceramic', 'metal', 'paper', 'plastic', 'wax'].includes(raw.material)
      ? raw.material
      : shape === 'badge' ? 'plastic' : 'paper',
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
      p.cap = { radius: cap.radius, height: cap.height, color: hex(cap.color) || '#484845', ribs: 0 }
    }
  } else {
    const { spine, seam, style } = raw, size = raw.trim || raw.size
    if (
      !Array.isArray(size) ||
      size.length !== 3 ||
      !size.every((x) => mm(x)) ||
      Math.min(...size.slice(0, 2)) < 5
    )
      return null
    p.size = size
    p.radius = mm(raw.radius, Math.min(size[0], size[1]) / 2) ? raw.radius : 0
    const form = shape === 'card' ? (style === 'envelope' || style === 'sticker') && style : ['book', 'badge', 'assembly'].includes(shape) && shape
    if (form) {
      const made = sketchForms[form](p, size, raw)
      if (!made) return null
      Object.assign(p, form === style && { style }, made)
    }
    if (shape === 'folder') {
      // A folder without pockets needs no height for them.
      const pocket = raw.pocket ?? (raw.open === true ? undefined : size[1] / 3)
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
      Object.assign(p, { style, seam }, raw.snug === true && { snug: true })
    }
  }
  for (const key of ['trimColor', 'detailColor']) if (hex(raw[key])) p[key] = raw[key]
  const start = readStart(raw.start, p)
  if (start === null) return null
  if (start) p.start = start
  return p
}
// The overall dimensions a person would name: diameter and height with the cap, or width, height and depth. A new box: its base, then its height.
function designDimensions(p) {
  if (p.profile) return [Math.max(...p.profile.map((v) => v[0])) * 2, p.profile.at(-1)[1] + (p.cap?.height || 0)]
  if (p.style === 'sticker' && roundSticker(p)) return [p.opening[0]]
  if (p.snug && p.style === 'tuck') return [p.size[0], p.size[2], p.size[1]]
  return p.shape === 'box' || p.shape === 'assembly' ? p.size : (p.trim || p.size).slice(0, 2)
}
// The lengths in one message, in mm. "22 × 31 cm" gives both numbers in cm. A number without a unit takes the unit used
// elsewhere in the message, or bare: 1 for mm, 10 for cm. Links, item numbers, volumes, weights, angles and percents are skipped.
// Centimetres typed in Russian arrive from englishRequest as _sm.
function statedLengths(text, bare = 1) {
  const units = { mm: 1, cm: 10, sm: 10, m: 1000, in: 25.4, inch: 25.4, inches: 25.4, '"': 25.4, '″': 25.4 }
  const found = [...String(text).replace(/https?:\/\/\S+|Ø|\b[hwdl](?=\d)/gi, ' ').replace(/(?<=\d)x(?=\d)/gi, ' x ').matchAll(
    /(?<![\p{L}\d_#][.,-]?|\d[.,])(?<!\d\s*[x×*]\s*-)(\d+(?:[.,]\d+)?)(?!\d|[.,]\d)\s*(?:_?(mm|[cs]m|m|inches|inch|in(?!\s+(?:the|a|an|total|height|width|depth|diameter|length)\b))(?![\p{L}\d])|(["″]))?(\s*[x×*]\s*(?=\d))?(?!\s*(?:_?(?:ml|cl|l|lit\w*|oz|ounces?|g|gr|kg|gsm|lbs?|deg\w*|pcs|pieces|items|frames?|pages?)(?![\p{L}\d])|[%°]))/giu)]
  let unit
  const read = found.reverse().map(([, digits, word, mark, chained]) => {
    unit = units[(word || mark || '').toLowerCase()] || (chained && unit)
    return [Number(digits.replace(',', '.')), unit]
  }).reverse()
  const common = read.find((v) => v[1])?.[1] || bare
  return read.map(([n, own]) => n * (own || common))
}
const nearLength = (a, b) => Math.abs(a - b) <= Math.max(0.5, b * 0.01)
// Every dimension needs its own number: a height alone does not also give an equal diameter.
function dimensionsStated(sizes, messages) {
  return [1, 10].some((bare) => {
    const said = messages.map((text) => statedLengths(text, bare))
    return sizes.every((n) => said.some((list) => list.filter((v) => nearLength(v, n)).length >= sizes.filter((v) => nearLength(v, n)).length))
  })
}
// The three numbers of a box in the order of the person's words: the base, then the height. The third number is the
// height unless they name another one or give the order of the letters. The numbers of the model are never replaced, only put in place.
function boxAsStated(size, messages) {
  const number = String.raw`\d+(?:[.,]\d+)?\s*(?:_?(?:mm|[cs]m|m|inches|inch|in)\b|["″])?`
  // "W × H × D" names the order. Russian letters arrive from englishRequest as _d and _sh, and the one for the height as "in".
  const label = String.raw`\b(_\w+|[hwdl]|in|height|high|width|wide|depth|deep|length|long)\b`
  for (const text of messages) {
    const order = text.match(RegExp(Array(3).fill(label).join(String.raw`\s*(?:[x×*,]|by|on)\s*`), 'i')), message = order ? text.replace(order[0], ' ') : text
    // The Russian "by" arrives from englishRequest as "on", also in "logo 60 on 40 mm on 2 sides": only a triple with the numbers of the box counts.
    const triples = message.match(RegExp(Array(3).fill(number).join(String.raw`\s*(?:[x×*]|by|on)\s*`), 'gi')) || []
    const high = message.match(RegExp(String.raw`(${number})\s*-?\s*(?:high|tall|in height)\b|\b(?:height|high|tall|h)\s*(?:(?:of )?(?:the )?box\s*)?(?:is|of|[:=—–-])?\s*(${number})`, 'i'))
    const third = order ? order.slice(1).findIndex((v) => /^(?:h|height|high|in)$/i.test(v)) : 2
    for (const bare of [1, 10]) {
      const unit = [' cm', ' mm'].find((v) => RegExp(v.trim(), 'i').test(message)) || '', read = (words) => statedLengths(words, bare)
      const said = triples.map(read).find((v) => v.length === 3 && v.toSorted((a, b) => a - b).every((n, i) => nearLength(n, size.toSorted((a, b) => a - b)[i])))
      const h = high ? read((high[1] || high[2]) + (/[a-z"″]/i.test(high[1] || high[2]) ? '' : unit))[0] : said ? said.at(third) : null
      const from = said || size, at = from.findLastIndex((n) => h !== null && nearLength(n, h))
      if (at >= 0) return [...from.toSpliced(at, 1), from[at]]
    }
  }
}
// The person named the body of a bottle and its cap apart, or the height without the cap.
function capApart(design, messages) {
  const [wide, full] = designDimensions(design), { height } = design.cap
  return dimensionsStated([wide, full - height, height], messages) || (dimensionsStated([wide, full - height], messages) &&
    messages.some((text) => /\b(?:without|excluding|not (?:including|counting)) (?:the |its |a |_ucheta )?(?:cap|lid|stopper|_probki)\b/i.test(text)))
}
// A height a person names for a bottle with a cap goes to the top of the cap. A body as high as that gets shorter.
function capAsStated(raw, design, messages) {
  const [wide, full] = designDimensions(design), { radius, height } = design.cap, body = full - height
  if (dimensionsStated([wide, full], messages) || !dimensionsStated([wide, body], messages) || capApart(design, messages)) return design
  const high = Math.min(height, body * 0.33), k = (body - high) / body
  return readDesign({
    ...raw,
    profile: raw.profile.map(([r, y], i, all) => [r, i === all.length - 1 ? body - high : y * k]),
    print: raw.print.map((y) => y * k),
    ...(raw.handle && { handle: { ...raw.handle, path: raw.handle.path.map(([x, y]) => [x, y * k]) } }),
    cap: { ...raw.cap, radius, height: high },
  }) || design
}
// A new model needs a real object behind it. Every way to add a draft goes through this check; saved models use readDesign.
// text: the person's messages, the newest first, files: how many of their pictures and drawing pages the agent received, search: whether the agent could open web pages.
// Without search a link proves nothing, so the dimensions must come from the person.
function sourcedDesign(raw, { text = [], files = 0, search = false } = {}) {
  let design = readDesign(raw)
  if (!design) return { missing: 'shape' }
  const messages = [text].flat().map(String)
  if (design.cap) design = capAsStated(raw, design, messages)
  if (design.shape === 'box') {
    // A carton stands on its base, every other box lies on its back, so its height is the third number of the model.
    const placed = boxAsStated(design.size, messages), size = placed && (design.style === 'tuck' ? [placed[0], placed[2], placed[1]] : placed)
    if (size) design = readDesign({ ...raw, trim: undefined, size, seam: Math.min(raw.seam, size[0] / 2, size[1] / 2) }) || design
    design.snug = true
  }
  // Kraft has one color. An agent that names it and sends no color would get the color of the next sample.
  if (!/^#[0-9a-f]{6}$/i.test(raw.color) && /\bkraft\b/i.test([raw.name, raw.ref, raw.measured, raw.estimated, ...messages.slice(0, 1)].join(' '))) design.color = '#bf925f'
  // The flap of a tuck-end box closes flat with the top. A seam lower down the walls would make a separate lid of it.
  if (design.style === 'tuck') design.seam = Math.min(design.seam, 2)
  // The walls of a box that opens are as thick as its corners are round.
  if (design.shape === 'box') design.radius = Math.min(design.radius, 3, Math.min(...design.size) * .04)
  if (search && design.source) return { design, from: 'page' }
  design.source = ''
  if (dimensionsStated(designDimensions(design), messages) || (design.cap && capApart(design, messages))) return { design, from: 'text' }
  if (files > 0 && raw.given === 'file' && /\d/.test(raw.measured)) return { design, from: 'file' }
  return { missing: 'source' }
}
