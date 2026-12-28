// The open brochure closes and the round sticker peels: without the setting both are the old models,
// and at any place of the slider the paper keeps its length and stays on the floor.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const read = f => readFileSync(new URL('../../'+f, import.meta.url), 'utf8')
const grab = (f, name) => read(f).match(new RegExp(`function ${name}\\([\\s\\S]*?\\n}`))[0]
const {T, buildObject, products, productScale, openingOf, folded, foldAngle, surfaceWorld} = Function('window', [
  ...['assets/geometry.js', 'assets/garments.js', 'assets/products.js', 'src/products.js'].map(read),
  ...['printWindow', 'printScale', 'buildObject'].map(n => grab('src/studio.js', n)),
  grab('src/surface-decals.js', 'canPlaceOnFace'), grab('src/editing.js', 'printMesh'), grab('src/editing.js', 'printedPoint'), grab('src/editing.js', 'surfaceWorld'),
  `const rad = Math.PI/180, tau = Math.PI*2, retiredModels = {}, formats = {}, models = []
  let obj = 0
  const flatModel = () => false, isDevice = o => !!products[o.kind]?.device`,
  read('src/surface-flow.js'), 'return {T, buildObject, products, productScale, openingOf, folded, foldAngle, surfaceWorld}',
].join('\n'))(globalThis)

const bounds = m => { m.updateMatrixWorld(true); const b = new T.Box3().setFromObject(m, true); return [...b.min.toArray(), ...b.max.toArray()] }
const near = (a, b, by, why) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < by, `${why}: ${a} / ${b}`))
// The largest change of length among the sides of the triangles, for sides longer than 1 mm.
const stretch = (rest, now, k) => {
  const at = (part, i) => new T.Vector3().fromBufferAttribute(part.geometry.attributes.position, i)
  let worst = 0
  rest.children.forEach((part, child) => {
    const {index, attributes} = part.geometry, count = index ? index.count : attributes.position.count
    for (let n = 0; n < count; n += 3) for (const [a, b] of [[0, 1], [1, 2], [2, 0]]) {
      const [i, j] = [a, b].map(q => index ? index.array[n + q] : n + q), flat = at(part, i).distanceTo(at(part, j))
      const bent = at(now.children[child], i).distanceTo(at(now.children[child], j))
      assert.ok(Number.isFinite(bent))
      if (flat / k > 1) worst = Math.max(worst, Math.abs(bent / flat - 1))
    }
  })
  return worst
}

for (const [kind, start, give] of [['brochureOpen', 180, .02], ['magazineOpen', 180, .02], ['stickerRound', 50, .001]]) test(kind + ' starts as the old model', () => {
  const {max} = openingOf({kind}), plain = buildObject(kind), k = productScale(products[kind])
  assert.equal(folded({kind}), null)
  assert.equal(foldAngle({kind}), start, 'the slider stands where the old model is')
  assert.equal(plain.children[0].geometry.fold, undefined, 'a saved project keeps the old model')
  assert.equal(folded({kind, fold: max * 9}), max)
  near(bounds(buildObject(kind, {kind, fold: start})), bounds(plain), .004, 'the start is the size of the old model')
  const rest = openingOf({kind}).rest(kind, {kind}), places = []
  for (const fold of [0, max * .25, max * .5, max * .75, max]) {
    const m = buildObject(kind, {kind, fold})
    assert.ok(stretch(rest, m, k) < give, fold + ': the paper does not stretch')
    places.push(bounds(m))
    // Paper stands on its lower edge here, the side it lies on is at z = 0.
    assert.ok(places.at(-1)[1] > bounds(plain)[1] - .002, 'nothing goes below the lower edge')
    // A staple is .55 mm of wire on the outside of the fold.
    assert.ok(places.at(-1)[2] > bounds(plain)[2] - .55 * k, fold + ': nothing goes under the table')
  }
  assert.ok(places.every((p, i) => !i || p.some((v, j) => Math.abs(v - places[i - 1][j]) > .02)), 'every step of the slider moves something')
})

test('a closed brochure is one page wide and shows its cover', () => {
  const kind = 'brochureOpen', p = products[kind], k = productScale(p), m = buildObject(kind, {kind, fold: 0}), size = bounds(m)
  assert.ok(Math.abs(size[3] - size[0] - p.opening[0] / 2 * k) < 3 * k)
  m.updateMatrixWorld(true)
  // The highest triangle over the middle of the page. Its material has no side here, so no ray is cast.
  const x = (size[0] + size[3]) / 2 + .0137, y = (size[1] + size[4]) / 2 + .0171, over = []
  m.children.forEach((part, child) => {
    const at = part.geometry.attributes.position, index = part.geometry.index
    for (let n = 0; n < (index ? index.count : at.count); n += 3) {
      const face = [0, 1, 2].map(j => new T.Vector3().fromBufferAttribute(at, index ? index.array[n + j] : n + j).applyMatrix4(part.matrixWorld))
      const sides = face.map((a, i) => { const b = face[(i + 1) % 3]; return Math.sign((b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x)) })
      if (Math.abs(sides[0] + sides[1] + sides[2]) === 3) over.push({child, high: Math.max(...face.map(v => v.z))})
    }
  })
  const [first] = over.sort((a, b) => b.high - a.high)
  assert.equal(m.children[first.child].material.slot, 2, 'the cover is on top')
})
test('the lifted leaves of a brochure lie on each other', () => {
  // Air between the edges of the leaves shows as a dotted line along the cover.
  const kind = 'brochureOpen', p = products[kind], k = productScale(p)
  for (const fold of [30, 60, 90, 120]) {
    const m = buildObject(kind, {kind, fold}), ends = []
    m.updateMatrixWorld(true)
    for (const part of m.children) {
      const {fold: {rest}} = m.children[0].geometry, own = rest.children[m.children.indexOf(part)].geometry.attributes.position, at = part.geometry.attributes.position
      if (part.material.slot === 1) continue
      for (let i = 0; i < own.count; i++) if (own.getX(i) < -(p.opening[0] / 2 - 2) * k) ends.push(new T.Vector3().fromBufferAttribute(at, i).setY(0))
    }
    const far = Math.max(...ends.map(a => a.distanceTo(ends[0])))
    assert.ok(ends.length && far < (p.bend.leaves * (p.board + .02) + 2.2) * k, fold + ': ' + far / k)
  }
})
test('a flat sticker has no lifted edge', () => {
  const kind = 'stickerRound', [, , , , top] = bounds(buildObject(kind, {kind, fold: 0})), [, , , , , front] = bounds(buildObject(kind, {kind, fold: 0}))
  const lifted = bounds(buildObject(kind, {kind, fold: 100}))
  assert.ok(Math.min(top, front) < .02, 'flat')
  assert.ok(Math.min(lifted[4] - lifted[1], lifted[5] - lifted[2]) > .5, 'folded back')
})
// The frame of artwork is drawn at surfaceWorld, the artwork itself lies on the triangles by their print coordinates.
for (const kind of ['brochureOpen', 'magazineOpen', ...Object.keys(products).filter(k => products[k].shape === products.stickerRound.shape && openingOf({kind: k}))]) test(kind + ' keeps the frame on its artwork', () => {
  const {max} = openingOf({kind}), scale = productScale(products[kind])
  for (const fold of [undefined, 0, max * .5, max]) {
    const m = buildObject(kind, {kind, fold}), [face] = m.children, {position, uv} = face.geometry.attributes
    m.updateMatrixWorld(true)
    let worst = 0
    for (let i = 0; i < position.count; i++) {
      const printed = new T.Vector3().fromBufferAttribute(position, i).applyMatrix4(face.matrixWorld)
      worst = Math.max(worst, printed.distanceTo(surfaceWorld(m, (uv.getX(i) - .5) * 2048, (1 - uv.getY(i)) * 1152)) / scale)
    }
    assert.ok(position.count > 3 && worst < 1, `fold ${fold}: the frame is ${worst.toFixed(2)} mm off`)
  }
})
