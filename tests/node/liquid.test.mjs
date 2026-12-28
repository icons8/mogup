// Liquid in glass vessels: who takes it, where its surface is, and what the agent may ask for.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import vm from 'node:vm'
import {randomUUID} from 'node:crypto'
const read = f => readFileSync(new URL('../../' + f, import.meta.url), 'utf8')
const {T, products, vialFinishes, productScale, readDesign, takesLiquid, wetVessel, openGlass, wideJar, liquidSpec, liquidPool, liquidSurface, liquidRoom, liquidWalls, vesselLens, radiusAt} = Function('window', [
  ...['assets/geometry.js', 'assets/garments.js', 'assets/products.js', 'src/products.js', 'src/liquid.js'].map(read),
  read('src/pilot-scenes.js').match(/const vialFinishes=.*/)[0], read('src/pilot-scenes.js').match(/function vessel\([\s\S]*?\n}/)[0],
  `for (const kind in vialFinishes) products[kind] ??= {...products.ampoule, id: kind}
  return {T, products, vialFinishes, productScale, readDesign, takesLiquid, wetVessel, openGlass, wideJar, liquidSpec, liquidPool, liquidSurface, liquidRoom, liquidWalls, vesselLens, radiusAt}`,
].join('\n'))(globalThis)

const vessels = Object.values(products).filter(p => p.material === 'glass' && p.profile).map(p => p.id)
const item = (kind, more) => ({kind, glass: products[kind].material === 'glass', scale: 1, height: 1, ...more})
const stand = (pitch = 0, roll = 0) => {
  const m = new T.Group()
  m.rotation.set(pitch, 0, roll)
  m.position.set(.3, .5, -.2)
  m.updateMatrixWorld(true)
  return m
}

test('every glass vessel of the library takes liquid and nothing else does', () => {
  assert.equal(vessels.length, 12)
  assert.ok(Object.keys(vialFinishes).every(kind => vessels.includes(kind)))
  for (const p of Object.values(products)) assert.equal(takesLiquid(item(p.id)), vessels.includes(p.id), p.id)
  assert.equal(takesLiquid(item('ampoule', {glass: false})), false, 'an opaque finish hides what is inside')
})
test('an old project has no liquid', () => {
  for (const kind of vessels) assert.equal(liquidPool(item(kind), liquidSpec(item(kind)), stand()), null, kind)
})
test('the surface stays inside: over the floor, under the closure or the rim', () => {
  for (const kind of vessels) {
    const spec = liquidSpec(item(kind)), k = productScale(spec), {base, top} = liquidRoom(spec)
    let last = base * k
    assert.equal(liquidPool(item(kind, {liquid: true, liquidLevel: 0}), spec, stand()), null, kind)
    for (const liquidLevel of [10, 50, 100]) {
      const {level} = liquidPool(item(kind, {liquid: true, liquidLevel}), spec, stand())
      assert.ok(level > last && level <= top * k + 1e-6, kind + ' ' + liquidLevel)
      last = level
    }
  }
})
test('in the final render only the walls of the room are wet, never the foot or the shoulder outside', () => {
  for (const kind of vessels) for (const model of [stand(), stand(.4, .3)]) {
    const o = item(kind), spec = liquidSpec(o), k = productScale(spec), {profile, wall, base} = spec, H = profile.at(-1)[1]
    const y = base + (H - base) * .3, r = radiusAt(profile, y), across = (r, y, dy = 1) => [[r, y - dy, 0], [r, y + dy, 0], [r, y, .5]]
    // Outside at that height, the underside, then the inner wall and the floor.
    const faces = [across(r, y), [[0, 0, 0], [2, 0, 0], [0, 0, 2]], across(r - wall, y), [[0, base, 0], [2, base, 0], [0, base, 2]]]
    const Attribute = new T.CylinderGeometry(1, 1, 1, 3, 1).attributes.position.constructor
    const geometry = {attributes: {position: new Attribute(new Float32Array(faces.flat(2).map(v => v * k)), 3)}}
    assert.deepEqual([...liquidWalls(o, spec, model, geometry, model.matrixWorld)], [0, 0, 1, 1], kind)
  }
})
test('a tilted vessel keeps a level surface that faces up', () => {
  for (const kind of vessels) for (const model of [stand(), stand(.4, .3), stand(0, Math.PI / 2)]) {
    const o = item(kind, {liquid: true}), spec = liquidSpec(o), pool = liquidPool(o, spec, model)
    assert.ok(Number.isFinite(pool.level), kind)
    const top = liquidSurface(o, spec, model, pool.level)
    if (!top) { assert.ok(!spec.cap, kind + ' is closed and keeps its liquid'); continue }
    const p = top.position, [a, b, c] = top.index.slice(0, 3).map(i => new T.Vector3(...p.slice(i * 3, i * 3 + 3)))
    assert.ok(p.every(Number.isFinite), kind)
    assert.ok(p.every((v, i) => i % 3 !== 1 || Math.abs(v - pool.level - model.position.y) < 1e-5), kind + ' is level')
    assert.ok(b.sub(a).cross(c.sub(a)).y > 0, kind + ' faces up')
  }
})
test('white liquid takes no light, a color is reached across the full width', () => {
  const stain = liquidColor => liquidPool(item('cupGlass', {liquid: true, liquidColor}), products.cupGlass, stand()).stain
  assert.ok(stain('#ffffff').every(v => Math.abs(v) < 1e-9))
  const [r, g, b] = stain('#a0522d')
  assert.ok(r < g && g < b)
})
test('a new glass vessel of the agent stands with liquid, a wrong one is refused', () => {
  const raw = {name: 'Tumbler', shape: 'cup', material: 'glass', profile: [[31, 0], [33, 3], [39, 112]], print: [8, 100], wall: 3, base: 7}
  const make = (start, more) => readDesign({...raw, ...more, start}, 'draft' + '0'.repeat(32))
  assert.equal(make().start, undefined)
  const all = {liquid: true, liquidLevel: 40, liquidColor: '#c98a2b', liquidDispersion: 30}
  assert.deepEqual(make(all).start, all)
  assert.deepEqual(readDesign(JSON.parse(JSON.stringify(make(all))), make(all).id).start, all, 'a saved project reads back the same')
  assert.equal(make({liquid: false}).start, undefined)
  for (const bad of [{liquid: 1}, {liquid: true, liquidLevel: 101}, {liquid: true, liquidColor: 'red'}, {liquid: true, liquidDispersion: '5'}]) assert.equal(make(bad), null, JSON.stringify(bad))
  assert.equal(make({liquid: true}, {material: 'ceramic'}), null, 'nothing shows through ceramic')
})

test('Dot edits a vessel with liquid and leaves the liquid alone', () => {
  const liquid = {liquid: true, liquidLevel: 40, liquidColor: '#c98a2b', liquidDispersion: 30}
  let listener
  const call = (op, args) => listener(op, vm.runInContext(`(${JSON.stringify(args)})`, ctx))
  const ctx = vm.createContext({window: {addEventListener() {}, mogupLocalScene: {listen: f => listener = f}}, document: {visibilityState: 'visible', addEventListener() {}},
    crypto: {randomUUID}, page: 'editor', project: {}, frameVisit: 1, mcpSceneMutationStamp: 0, looks: {}, lightPreset: () => ({}), shadowSoftness: () => 50, shadowFade: () => 20, drag: false, gesture: false, angleDrag: false,
    copy: structuredClone, record() {}, redraw() {}, agentPatch: (s, o, fields) => Object.assign(o || s, fields), products,
    cur: {undo: [], s: {name: 'Frame', w: 100, h: 100, mode: 'studio', ground: '#ffffff', items: [{...item('cupGlass', liquid), color: '#abcdef', yaw: 0}]}}})
  vm.runInContext(read('src/packaging-finishes.js').match(/const metalSleeps=[\s\S]*?\nconst metalOf=.*/)[0], ctx)
  for (const file of ['mcp-contract.js', 'src/mcp-scene-editor.js']) vm.runInContext(read(file), ctx)
  const {document} = call('select', {}).value
  call('grant', {document, write: true})
  let {revision} = call('scene_summary', {}).value
  const edit = (op, patch) => {
    const r = call(op, {document, revision, requestId: randomUUID(), item: 1, patch})
    revision = r.value?.revision ?? revision
    return r
  }
  assert.ok(edit('scene_set_material', {color: '#335577'}).ok)
  assert.ok(edit('scene_set_object', {yaw: 35}).ok)
  const o = ctx.cur.s.items[0]
  assert.deepEqual([o.color, o.yaw], ['#335577', 35])
  for (const k in liquid) assert.equal(o[k], liquid[k], k)
  assert.equal(edit('scene_set_material', {liquid: false}).error, 'INVALID_ARGUMENT', 'the frozen catalog has no liquid')
})
test('the final render moves the background for new scenes and for liquid only', () => {
  for (const kind of vessels) {
    const spec = liquidSpec(item(kind)), empty = item(kind), full = item(kind, {liquid: true})
    assert.equal(vesselLens(empty, spec, stand(), false), null, kind + ': an empty vessel of an older project keeps its render')
    assert.ok(vesselLens(empty, spec, stand(), true).reach > 0, kind + ': a new scene')
    assert.ok(vesselLens(full, spec, stand(), false).reach > 0, kind + ': an older project with liquid')
    if (kind !== 'jarGlass') assert.deepEqual(vesselLens(full, spec, stand(), false), vesselLens(full, spec, stand(), true), kind + ': liquid looks the same in both')
  }
  // A full jar with a wide neck goes the way of an open glass, like the 3D view of a new scene.
  const jar = {...products.ampoule, wall: 2.6, base: 5, profile: [[42.8, 0], [42.8, 54.9], [38.8, 74]]}
  const rim = (more, fresh) => !!vesselLens(item('ampoule', more), jar, stand(), fresh)?.rim
  assert.deepEqual([rim({liquid: true}, true), rim({liquid: true}, false), rim({}, true)], [true, false, false])
  assert.equal(vesselLens(item('ampoule', {glass: false}), liquidSpec(item('ampoule')), stand(), true), null)
  assert.match(read('src/final.js'), /finalModel\(m,Math\.max\(width,height\),rig,s\.colorView==='neutral'\)/)
})
test('the render draws open glass and a glass case like the editor in new scenes only', () => {
  const final = read('src/final.js'), cycles = read('pilot/cycles.py')
  // cycles.py knows a new scene by the strength of its map.
  assert.match(final, /s\.colorView==='neutral'\?\{floorBelow:true,mapLight:\(s\.iblPower\?\?100\)\/100\}:\{\}/)
  assert.match(cycles, /def opened\(lens\): return lens\.get\('rim'\) and 'mapLight' in s and not s\.get\('alpha'\)/)
  assert.match(final, /fresh && \(cavity \|\| vesselSpec\?\.frost && !vesselSpec\.profile\) && !g\.atlas \? \{pane:/)
  // The front wall has no liquid of its own: without the level it drew the rings of a dry floor under water.
  assert.match(final, /pool \? \{level:pool\.level\+model\.position\.y,stain:pool\.stain\} : \{\}/)
  assert.match(cycles, /level=lens\.get\('level'\)/)
})
test('the editor traces the liquid of an open glass once and blurs no plain color', () => {
  const mat = read('assets/glass.mat'), renderer = read('src/renderer.js')
  // Sixteen taps of one color give that color: the ring is for a scene or a photo behind the glass.
  assert.match(mat, /if\(filled && soaked>0\. && materialParams\.sources\.x\+materialParams\.sources\.y>0\.\)/)
  // The outer wall writes depth, so the inner one goes after it. Without depth the old order stays.
  assert.match(renderer, /if \(open && gpu\.wet\) \{[^}]*setBlendOrderAt\(inst,i,transmitLight && item\.liquid \? 2 : 0\)/)
  assert.match(renderer, /m\.setDepthWrite\(!!open && transmitLight\)/)
})
test('an empty vessel with a sloped wall is drawn by the glass of the liquid, the others by the plain one', () => {
  const renderer = read('src/renderer.js'), rule = renderer.match(/const turned=.*/)[0], mouth = renderer.match(/setFloatParameter\('mouth', (.*)\)\n/)[1]
  const value = Function('item', 'spec', 'sceneTone', 'openGlass', 'wideJar', 'f', `${rule};return ${mouth}`)
  const sloped = kind => Math.abs(value(item(kind), liquidSpec(item(kind)), () => 'PBR_NEUTRAL', openGlass, wideJar)) === 2
  for (const kind of vessels) {
    assert.equal(wetVessel(item(kind)), sloped(kind), kind)
    assert.equal(wetVessel(item(kind, {liquid: true})), true, kind)
  }
  assert.deepEqual(vessels.filter(sloped), ['dropperHeavy', 'dropperRound', 'jarGlass'])
  assert.equal(wetVessel(item('jarGlass', {glass: false})), false)
  // The long calculation is compiled only into that material.
  const slope = read('assets/shell.glsl').match(/#if defined\(MOGUP_LIQUID\) \|\| defined\(MOGUP_TRACE\)\n    highp float tilt[\s\S]*?#endif/)
  assert.match(slope[0], /reflect\(ray,slope\)/)
})

test('a ray in the corner of the glass bends at the nearer of the wall and the floor', () => {
  const rule = read('assets/shell.glsl').match(/bool onFloor = (off<[\d.]+) && off<=abs\(length\(p-axis\*y\)-\(radius-\((.*?) \? materialParams\.section\.x : 0\.\)\)\);/)
  assert.ok(rule, 'by the height alone the wall bends like the floor and draws a dark dotted ring')
  assert.match(read('assets/shell.glsl'), /if\(cavity && onFloor\)[\s\S]{0,300}vec3 n = onFloor \? -axis : normalize\(p-axis\*y\)/)
})

test('the glass programs come out of the built-in text byte for byte', () => {
  const {unpack, programs} = Function(read('src/world-rim.js').match(/^const unpack = .*$/m)[0] + '\n' + read('assets/glass.js') + '\nreturn {unpack, programs: {glassData, wetGlassData}}')()
  for (const [name, text] of Object.entries(programs)) {
    const bytes = unpack(text)
    assert.ok(bytes.length > 1e5, name)
    assert.ok(Buffer.from(bytes).equals(Buffer.from(text, 'base64')), name)
  }
  assert.doesNotMatch(read('src/renderer.js'), /atob\(/)
})
