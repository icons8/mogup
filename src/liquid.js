// Liquid inside glass vessels. A project without `liquid` keeps the empty vessel it had.
const liquidDefaults = {liquidLevel: 70, liquidColor: '#ffffff'}
const liquidSpec = o => vialFinishes[o.kind] ? vessel(o) : products[o.kind]
const holdsLiquid = spec => !!(spec?.profile && spec.wall && spec.base && ['bottle', 'cup'].includes(spec.shape))
const takesLiquid = o => !!o?.glass && holdsLiquid(liquidSpec(o))
const holdsWater = o => !!o?.liquid && takesLiquid(o)
// A jar with a wide neck is an open glass under its lid. The final renderer needs telling only when
// the jar is full: an empty one is closer to the 3D view with its real shoulder traced.
const wideJar = spec => spec.shape === 'bottle' && !!spec.cap && !spec.strainer && !spec.dropper && spec.profile.at(-1)[0] > .88 * Math.max(...spec.profile.map(p => p[0]))
const openGlass = (spec, fresh) => spec.shape === 'cup' && !spec.cap || !!fresh && wideJar(spec)
// The slope of a jar and of a dropper bottle bends light even when they are empty. It takes long to
// build, so it stays out of the plain glass and these vessels always use the material of the liquid.
const wetVessel = o => takesLiquid(o) && (!!o.liquid || !!liquidSpec(o).dropper || wideJar(liquidSpec(o)))
const liquidLevel = o => Math.min(100, Math.max(0, Number.isFinite(o.liquidLevel) ? o.liquidLevel : liquidDefaults.liquidLevel))
// Radius and height of the room inside, in millimetres, from the floor to the rim.
function liquidRoom(spec) {
  const {profile, wall, base} = spec, H = profile.at(-1)[1]
  const inner = y => Math.max(.1, radiusAt(profile, y) - wall)
  const cover = spec.dropper ? Math.min(...spec.dropper.skirt) : H
  // Full is just under the closure, or a finger below the rim of an open glass.
  const top = Math.min(cover, H) - (spec.cap ? .02 : .05) * H
  return {inner, base, H, top}
}
const liquidSamples = new Map()
// Points spread evenly through the room by volume, and the volume under each height.
function liquidSample(spec) {
  const key = JSON.stringify([spec.profile, spec.wall, spec.base])
  if (liquidSamples.has(key)) return liquidSamples.get(key)
  const {inner, base, H} = liquidRoom(spec), n = 256, count = 2048, sum = [0], fract = v => v - Math.floor(v)
  for (let i = 0; i < n; i++) sum.push(sum[i] + inner(base + (H - base) * (i + .5) / n) ** 2)
  const under = y => {
    const at = Math.min(n, Math.max(0, (y - base) / (H - base) * n)), i = Math.min(n - 1, Math.floor(at))
    return (sum[i] + (sum[i + 1] - sum[i]) * (at - i)) / sum[n]
  }
  const points = []
  for (let i = 0, row = 0; i < count; i++) {
    const v = (i + .5) / count * sum[n]
    while (sum[row + 1] < v) row++
    const y = base + (H - base) * (row + (v - sum[row]) / (sum[row + 1] - sum[row])) / n
    const r = inner(y) * Math.sqrt(fract(i * .7548777)), a = 2 * Math.PI * fract(i * .5698403)
    points.push([r * Math.cos(a), y, r * Math.sin(a)])
  }
  const known = {points, under}
  liquidSamples.set(key, known)
  return known
}
// The surface stays level in the world and the volume stays the same however the vessel is turned.
// `level` is the height of the surface over the origin of the model.
function liquidPool(o, spec, model) {
  if (!o.liquid || !holdsLiquid(spec)) return null
  const {inner, base, H, top} = liquidRoom(spec), k = productScale(spec), rise = base + (top - base) * liquidLevel(o) / 100
  if (rise <= base) return null
  const up = new T.Vector3(0, 1, 0).applyQuaternion(model.quaternion.clone().invert())
  const x = up.x * k * o.scale, y = up.y * k * o.height, z = up.z * k * o.scale
  let level = rise * y
  if (up.y < .99999) {
    const {points, under} = liquidSample(spec), heights = points.map(p => p[0] * x + p[1] * y + p[2] * z).sort((a, b) => a - b)
    level = heights[Math.min(heights.length - 1, Math.round(under(rise) * heights.length))]
    // What does not fit under the rim of a tilted glass is gone.
    if (!spec.cap) level = Math.min(level, H * y - inner(H) * Math.hypot(x, z))
  }
  // The picked color is the one seen through the full width.
  const widest = Math.max(...spec.profile.map(p => p[0] - spec.wall)) * k * o.scale
  const color = new T.Color(o.liquidColor || liquidDefaults.liquidColor).toArray()
  // A tilted surface crosses several radii, so it takes the widest.
  return {level, radius: up.y < .999 ? widest : inner(rise) * k * o.scale,
    stain: color.map(v => -Math.log(Math.max(v, .004)) / (2 * widest))}
}
// What the final renderer needs to show a vessel the way the 3D view does: the background 2.4 radii
// behind the wall (`offset` in glass.mat), the light on the floor and at the foot, the plain rim and
// the clear block of an open glass. Heights are along the axis, `floor` is a height and a radius.
// An empty vessel of an older project (`fresh` is false) keeps the render it always had.
function vesselLens(o, spec, model, fresh) {
  const wet = liquidPool(o, spec, model)
  if (!o.glass || !holdsLiquid(spec) || !(fresh || wet)) return null
  const {inner, base, H} = liquidRoom(spec), k = productScale(spec), up = k * o.height, open = spec.shape === 'cup' && !spec.cap || !!wet && fresh && wideJar(spec)
  const axis = new T.Vector3(0, 1, 0).applyQuaternion(model.quaternion)
  // A thin bottom is lost in the liquid, see shellRay.
  const thin = wet && base < spec.wall * 2
  return {reach: 2.4 * Math.max(...spec.profile.map(p => p[0])) * k * o.scale, origin: model.position.toArray(), axis: axis.toArray(),
    heel: (open ? Math.min(base, spec.wall * 2.7) : base) * up,
    ...(thin ? {} : {floor: [base * up, inner(base) * k * o.scale]}),
    block: base * up, ...(open ? {rim: [H * up, spec.wall * k * o.scale]} : {})}
}
// 1 for each triangle that faces the room inside. The foot, the bottom and the shoulder outside
// share the unprinted surface with the inner wall, and no liquid touches them.
function liquidWalls(o, spec, model, geometry, matrix) {
  const {inner, base} = liquidRoom(spec), k = productScale(spec), {position} = geometry.attributes
  const index = geometry.index?.array, count = index?.length ?? position.count
  const size = new T.Vector3(k * o.scale, k * o.height, k * o.scale), back = model.quaternion.clone().invert()
  const walls = new Float32Array(count / 3), p = new T.Vector3(), at = new T.Vector3()
  for (let i = 0; i < walls.length; i++) {
    at.set(0, 0, 0)
    for (let j = 0; j < 3; j++) at.add(p.fromBufferAttribute(position, index ? index[i * 3 + j] : i * 3 + j))
    at.divideScalar(3).applyMatrix4(matrix).sub(model.position).applyQuaternion(back).divide(size)
    walls[i] = +(at.y > base / 2 && Math.hypot(at.x, at.z) < inner(at.y) + spec.wall / 2)
  }
  return walls
}
// The surface itself for the final renderer: a flat fan in world coordinates. Its edge goes
// a little into the wall, so no gap opens between them.
function liquidSurface(o, spec, model, level) {
  const {inner, base, H} = liquidRoom(spec), k = productScale(spec), n = 128
  const world = p => new T.Vector3(p[0] * k * o.scale, p[1] * k * o.height, p[2] * k * o.scale).applyQuaternion(model.quaternion)
  const back = model.quaternion.clone().invert(), y = level
  const holds = (x, z) => {
    const p = new T.Vector3(x, y, z).applyQuaternion(back).divide(new T.Vector3(k * o.scale, k * o.height, k * o.scale))
    return p.y > base - spec.wall * .04 && p.y < H && Math.hypot(p.x, p.z) < inner(p.y) + spec.wall * .04
  }
  // The middle of what the surface cuts, from the points of the room near it.
  const heights = liquidSample(spec).points.map(world), near = heights.sort((a, b) => Math.abs(a.y - y) - Math.abs(b.y - y)).slice(0, 48)
  let cx = near.reduce((s, p) => s + p.x, 0) / near.length, cz = near.reduce((s, p) => s + p.z, 0) / near.length
  if (Math.abs(new T.Vector3(0, 1, 0).applyQuaternion(model.quaternion).y) > .9999) cx = cz = 0
  if (!holds(cx, cz)) return null
  const reach = 2 * Math.max(H * o.height, ...spec.profile.map(p => p[0] * o.scale)) * k, position = [cx, y, cz], index = []
  for (let i = 0; i < n; i++) {
    const a = 2 * Math.PI * i / n
    let lo = 0, hi = reach
    for (let j = 0; j < 24; j++) {
      const r = (lo + hi) / 2
      if (holds(cx + r * Math.cos(a), cz + r * Math.sin(a))) lo = r
      else hi = r
    }
    position.push(cx + lo * Math.cos(a), y, cz + lo * Math.sin(a))
    index.push(0, (i + 1) % n + 1, i + 1)
  }
  const {x: mx, y: my, z: mz} = model.position
  return {position: position.map((v, i) => v + [mx, my, mz][i % 3]), index}
}
