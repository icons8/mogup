import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
// The bottom of a pouch is a part of its own, so it can keep the color of the pack where no light gets.
const read = name => readFileSync(new URL('../../' + name, import.meta.url), 'utf8')
const {T, buildProduct, products} = Function(`${read('assets/geometry.js')}\n${read('assets/products.js')}\n${read('src/products.js')}\nreturn {T, buildProduct, products}`)()

for (const kind of ['packPouch', 'pouchSpout']) test(`${kind} has a bottom that looks down and spans the pack`, () => {
  const group = buildProduct(products[kind]), below = group.children.filter(m => m.material.renderSlot === 13)
  assert.ok(below.length)
  group.updateMatrixWorld(true)
  const all = new T.Box3().setFromObject(group), base = new T.Box3()
  for (const m of below) {
    base.expandByObject(m)
    const n = m.geometry.attributes.normal
    let down = 0
    for (let i = 0; i < n.count; i++) down += n.getY(i) < 0
    assert.ok(down > n.count * .9, `${down} of ${n.count}`)
  }
  assert.ok(base.max.x - base.min.x > (all.max.x - all.min.x) * .7)
  assert.ok(base.min.y - all.min.y < (all.max.y - all.min.y) * .03)
})
