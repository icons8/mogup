// Layers over one another on one side: Render HQ gets each at its own depth, in the order of the editor.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const read = f => readFileSync(new URL('../../' + f, import.meta.url), 'utf8'), studio = read('src/studio.js'), flow = read('src/flow.js'), final = read('src/final.js')
const cut = name => studio.match(new RegExp(`function ${name}\\([\\s\\S]*?\\n}`))[0]
const {T, buildObject, flowNet, flowPatch, finalModel} = Function('window', [
  ...['assets/geometry.js', 'assets/garments.js', 'assets/products.js', 'src/products.js'].map(read),
  'const rad = Math.PI/180, flatModel = () => true', read('src/surfaces.js').match(/const formats = \{[\s\S]*?\n\}/)[0],
  flow.match(/const renamedModels[\s\S]*?\n(?=const retired)/)?.[0], flow.match(/const retiredModels = .*/)[0],
  studio.match(/const printScale *=.*/)?.[0] || cut('printScale'), cut('printWindow'), cut('buildObject'), read('src/surface-flow.js'),
  'const vialFinishes = {}, finePaperSpan = () => [1, 1], softboxGlare = () => null, varnished = () => false, capWears = () => false, screenGlare = () => false, screenGloss = () => null, print = () => ({canvas: {toDataURL: () => ","}})',
  final.slice(final.indexOf('function binary('), final.indexOf('// The backdrop with the shadow')),
  'return {T, buildObject, flowNet, flowPatch, finalModel}'].join('\n'))(globalThis)

const floats = s => new Float32Array(Uint8Array.from(atob(s), c => c.charCodeAt(0)).buffer)
const canvas = name => ({toDataURL: () => 'data:,'+name})
// A flat side of a sheet with its artwork, as makeDecal in renderer.js gives it.
function side(z, order) {
  const geo = new T.CylinderGeometry(1, 1, 1, 4).toNonIndexed(), n = Math.sign(z)
  const Attribute = geo.attributes.position.constructor
  geo.setAttribute('position', new Attribute(new Float32Array([-2, 0, z, 2, 0, z, 2, 3, z, -2, 3, z]), 3))
  geo.setAttribute('normal', new Attribute(new Float32Array([0, 0, n, 0, 0, n, 0, 0, n, 0, 0, n]), 3))
  geo.setAttribute('uv', new Attribute(new Float32Array(8), 2))
  return {geo, order, indices: [0, 1, 2, 0, 2, 3], uvs: new Float32Array(8), canvas: canvas('layer'+order)}
}
function meshes(decals, {scale = 1, paper, sheets = 1, depth = .02} = {}) {
  const geo = buildObject('box', {kind: 'box', layers: {}, scale: 1, height: 1}).children[0].geometry
  geo.parameters = {depth}
  const model = new T.Group()
  for (let i = 0; i < sheets; i++) model.add(Object.assign(new T.Mesh(geo, {slot: 0})))
  model.scale.setScalar(scale)
  model.updateMatrixWorld(true)
  Object.assign(model, {item: {kind: 'box'}, gpu: {surfaces: [{rough: .5}], decals: new Map(decals), paper}})
  const {meshes, surfaces} = finalModel(model, 100, {})
  return meshes.filter(m => surfaces[m.groups[0][2]].decal).map(m => ({p: floats(m.p), name: surfaces[m.groups[0][2]].label}))
}
const zs = list => list.map(m => +m.p[2].toFixed(5))

test('the lowest layer stays, every next one is higher, on the front and on the back', () => {
  for (const n of [1, -1]) {
    const z = zs(meshes([0, 1, 2].map(i => ['print'+i, side(n*.011, i)]))).map(v => v*n)
    assert.equal(z[0], .011)
    assert.ok(z[1]-z[0] > .001 && z[2]-z[1] > .001, z.join())
    assert.ok(z[2] < .015, 'no layer leaves the side: '+z)
  }
})
test('the order is that of the editor, not the one in which the layers were last changed', () => {
  const list = meshes([['print1', side(.011, 1)], ['logo', side(.011, 0)]])
  assert.deepEqual(list.map(m => m.name), ['layer1', 'layer0'])
  assert.ok(list[0].p[2] > list[1].p[2])
})
test('a single layer on each side stays to the last digit', () => {
  // A sheet as thin as the distance between two layers.
  const front = side(.0013, 0), back = side(-.0013, 1)
  const list = meshes([['logo', front], ['print0', back]])
  assert.deepEqual([...list[0].p], [...front.geo.attributes.position.array])
  assert.deepEqual([...list[1].p], [...back.geo.attributes.position.array])
})
test('the distance grows with the object', () => {
  const gap = scale => { const [a, b] = meshes([['logo', side(.011, 0)], ['print0', side(.011, 1)]], {scale}); return b.p[2]-a.p[2] }
  assert.ok(Math.abs(gap(3)/gap(1)-3) < .01)
})
test('in a stack of thin sheets no layer comes through the sheet above it', () => {
  const depth = .0006, z = zs(meshes([0, 1, 2].map(i => ['print'+i, side(.4*depth, i)]), {paper: {shape: 'a'}, sheets: 3, depth}))
  assert.ok(z[0] < z[1] && z[1] < z[2] && z[2] < depth, z.join())
})
test('artwork over the edge of a carton stays closed above another layer', () => {
  for (const kind of ['boxGift', 'boxMailer', 'boxTuck', 'boxDrawer', 'boxSleeve', 'box']) for (const fold of [undefined, 0]) {
    const o = {kind, layers: {}, scale: 1, height: 1, ...fold !== undefined && {fold}}, m = buildObject(kind, o)
    Object.assign(m, {name: kind, item: o, gpu: {decals: new Map()}})
    m.children.forEach(c => c.updateMatrix())
    const sides = flowNet(m).sides, pieces = (key, order) => sides.flatMap((s, i) => {
      const patch = flowPatch(m, s, true)
      return patch ? [[key+'~'+s.id, {...patch, order: order+i, canvas: canvas(key)}]] : []
    })
    const list = meshes([...pieces('logo', 0), ...pieces('print0', 99)]), half = list.length/2
    const base = new Map(), spot = p => p.map(x => Math.round(x*1e4)).join()
    let edges = 0
    for (let k = 0; k < half; k++) {
      const low = list[k].p, high = list[k+half].p
      for (let i = 0; i < low.length; i += 3) {
        const key = spot([...low.slice(i, i+3)]), at = [...high.slice(i, i+3)]
        assert.ok(Math.hypot(...at.map((v, j) => v-low[i+j])) > .0011, kind+' the upper layer is higher')
        const other = base.get(key)
        if (other && other.k !== k) { edges++; assert.ok(Math.hypot(...at.map((v, j) => v-other.at[j])) < 2e-4, `${kind} ${fold}: the edge is open`) }
        base.set(key, {k, at})
      }
    }
    assert.ok(edges, kind)
  }
})
test('Render HQ gets the artwork on the strap of a badge whole', () => {
  for (const kind of ['badgeEvent', 'badgeClip']) {
    const o = {kind, strap: true, layers: {}, scale: 1, height: 1}, model = buildObject(kind, o)
    const strap = model.children.find(c => c.material.slot === 5), indexed = strap.geometry
    model.updateMatrixWorld(true)
    Object.assign(model, {item: o, gpu: {surfaces: Array.from({length: 14}, () => ({rough: .5})), stickerCanvas: canvas('art'), decals: new Map()}})
    // Other artwork sheets come without an index: their corners go in a row.
    for (const geometry of [indexed, indexed.toNonIndexed()]) {
      strap.geometry = geometry
      const part = finalModel(model, 100, {}).meshes.find(m => m.groups[0][2] === 5)
      const ids = [...new Uint32Array(floats(part.index).buffer)], corners = geometry.attributes.position.count
      assert.ok(ids.every(i => i < corners), kind+': a corner outside of the sheet')
      assert.equal(ids.join(), (geometry.index ? [...geometry.index.array] : [...Array(corners).keys()]).join(), kind)
      assert.deepEqual(part.groups, [[0, ids.length, 5]])
    }
    assert.ok(indexed.index, kind)
  }
})
test('the neck strap of a badge keeps its color in Fast and Render HQ, and its hook drops a shadow', () => {
  for (const kind of ['badgeEvent', 'badgeClip']) for (const strap of [true, false]) {
    const model = buildObject(kind, {kind, strap, layers: {}, scale: 1, height: 1})
    model.updateMatrixWorld(true)
    Object.assign(model, {item: {kind, strap, layers: {}, scale: 1, height: 1}, gpu: {surfaces: Array.from({length: 14}, () => ({rough: .5})), decals: new Map()}})
    const marked = finalModel(model, 100, {}).surfaces.flatMap((m, i) => m.strap ? [i] : [])
    assert.deepEqual(marked, strap ? [1, 11] : [], kind)
  }
  const cycles = read('pilot/cycles.py')
  assert.match(cycles, /if m\.get\('strap'\) and m\.get\('metal',0\)<\.1:[\s\S]*?inp\['Coat Weight'\]\.default_value=0\n/)
  assert.match(cycles, /\.03 if hooked else \.01\+rig\['softness'\]/)
})
