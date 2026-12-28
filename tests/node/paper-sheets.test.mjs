import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

const read = file => readFileSync(new URL('../../' + file, import.meta.url), 'utf8')
const {products, newPaper, paperStack, sheetBends, sheetBent, buildPaper, paperTop, productScale, T} = Function(`
  const flexibleSheet = kind => ['sheetA3','sheetA4','sheetA5','sheetA6'].includes(kind)
  ${read('assets/geometry.js')}
  ${read('assets/garments.js')}
  ${read('assets/products.js')}
  ${read('src/products.js')}
  return {products, newPaper, paperStack, sheetBends, sheetBent, buildPaper, paperTop, productScale, T}
`)()
const near = (a, b, what) => assert.ok(Math.abs(a - b) < 1e-5, `${what}: ${a} instead of ${b}`)

test('new cards are 0.38 mm, flyers 0.15 mm, and other products have no paper', () => {
  for (const kind of ['card90', 'cardEuro', 'cardUS', 'cardSquare', 'cardPortrait']) assert.equal(newPaper(kind).paper, .38, kind)
  for (const kind of ['flyerDL', 'sheetA3', 'sheetA4', 'sheetA5', 'sheetA6']) assert.equal(newPaper(kind).paper, .15, kind)
  assert.equal(newPaper('posterA2').paper, .2)
  assert.deepEqual(newPaper('boxTuck'), {})
})

test('a flat print from the first screen carries the same paper as a new one, ready sets keep the old model', () => {
  const flow = read('src/flow.js'), old = p => ({items: [{kind: p.id}]})
  const loop = /^for \(const p of Object\.values\(products\)\) \{\n.*?^\}/ms.exec(flow)[0]
  const samples = Function('products', 'newPaper', 'productScene', 'samples', loop + '\nreturn samples')(products, newPaper, old, [])
  assert.deepEqual(samples.map(s => s.items[0]), Object.keys(products).map(kind => ({kind, ...newPaper(kind)})))
  assert.ok(samples.filter(s => paperStack(s.items[0])?.sheets === 1).length >= 11)
  // Sets take their objects straight from productScene.
  const parts = [/^function productScene\(.*?^}/ms, /^function deskSet\(.*?^}/ms].map(part => part.exec(flow)[0])
  for (const code of [...parts, read('src/stationery-sets.js')]) assert.doesNotMatch(code, /newPaper|\bsheets:/)
})

test('a saved card without paper keeps the old model, wrong numbers stay in range', () => {
  assert.equal(paperStack({kind: 'card90'}), null)
  assert.equal(paperStack({kind: 'boxTuck', paper: 1}), null)
  assert.deepEqual(paperStack({kind: 'card90', paper: 90, sheets: 1e6, twist: NaN}), {mm: 5, sheets: 100, twist: 0})
  assert.deepEqual(paperStack({kind: 'card90', paper: .38, sheets: 2.6, twist: -1.5}), {mm: .38, sheets: 3, twist: -1.5})
})

test('the bend works with one sheet, and a stack keeps its values', () => {
  const o = {kind: 'sheetA4', bendX: 90, ...newPaper('sheetA4')}
  assert.ok(sheetBends(o) && sheetBent(o))
  o.sheets = 10
  assert.ok(!sheetBends(o) && !sheetBent(o))
  assert.equal(o.bendX, 90)
  o.sheets = 1
  assert.ok(sheetBends(o) && sheetBent(o))
  assert.ok(sheetBends({kind: 'sheetA4'}) && !sheetBends({kind: 'card90'}))
})

test('a sheet is closed, has its real size and a bevel, and the print covers all of it', () => {
  for (const kind of ['cardUS', 'cardEuro', 'sheetA4']) {
    const o = {kind, ...newPaper(kind)}, k = productScale(products[kind]), [w, h] = products[kind].size
    const geo = buildPaper(o).children[0].geometry, {position, normal, uv} = geo.attributes, index = geo.index.array
    geo.computeBoundingBox()
    const {min, max} = geo.boundingBox
    near(max.x - min.x, w * k, kind + ' width')
    near(max.y - min.y, h * k, kind + ' height')
    near(max.z - min.z, o.paper * k, kind + ' thickness')
    near(geo.userData.bevel, Math.min(.1, o.paper / 4) * k, kind + ' bevel')
    const P = i => new T.Vector3(position.getX(i), position.getY(i), position.getZ(i))
    let volume = 0
    for (let i = 0; i < index.length; i += 3) {
      const [a, b, c] = [0, 1, 2].map(j => P(index[i + j])), n = b.clone().sub(a).cross(c.clone().sub(a))
      volume += a.dot(b.clone().cross(c)) / 6
      assert.ok(n.x * normal.getX(index[i]) + n.y * normal.getY(index[i]) + n.z * normal.getZ(index[i]) > 0, kind + ' winding')
    }
    // A hole or a flipped wall would change the volume.
    const full = w * h * o.paper * k ** 3
    assert.ok(volume > full * .98 && volume < full, `${kind} volume ${volume / full}`)
    const face = geo.groups.find(g => g.materialIndex === 4)
    for (let i = face.start; i < face.start + face.count; i++) {
      near(uv.getX(index[i]), position.getX(index[i]) / (w * k) + .5, 'u')
      near(uv.getY(index[i]), position.getY(index[i]) / (h * k) + .5, 'v')
    }
  }
})

test('the lowest sheet stays in place while the stack grows and twists', () => {
  const lowest = o => {
    const top = paperTop(o), sheet = buildPaper(o).children.at(-1)
    top.updateMatrix()
    return top.matrix.clone().multiply(sheet.matrix).elements
  }
  const base = lowest({kind: 'cardUS', ...newPaper('cardUS')})
  for (const [sheets, twist] of [[30, 3], [100, -5], [2, .5]]) {
    const o = {kind: 'cardUS', paper: .38, sheets, twist}
    lowest(o).forEach((v, i) => near(v, base[i], `${sheets} sheets, matrix ${i}`))
    assert.equal(buildPaper(o).children.length, sheets)
    assert.equal(new Set(buildPaper(o).children.map(m => m.geometry)).size, 1)
  }
})
