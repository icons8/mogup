// The envelope that opens: closed it is the old model, the flap turns clear of the pocket, and a sheet comes out of it.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const read = f => readFileSync(new URL('../../'+f, import.meta.url), 'utf8')
const grab = (f, name) => read(f).match(new RegExp(`function ${name}\\([\\s\\S]*?\\n}`))[0]
const {T, buildObject, products, productScale, openingOf, setFold, setPull} = Function('window', [
  ...['assets/geometry.js', 'assets/garments.js', 'assets/products.js', 'src/products.js'].map(read),
  ...['printWindow', 'printScale', 'buildObject', 'movePrints', 'setFold'].map(n => grab('src/studio.js', n)),
  read('src/studio.js').match(/const setPull = .*/)[0],
  grab('src/surface-decals.js', 'canPlaceOnFace'),
  `const rad = Math.PI/180, tau = Math.PI*2, retiredModels = {}, formats = {}, models = []
  let obj = 0
  const flatModel = () => false, isDevice = o => !!products[o.kind]?.device
  const restHeight = () => 0, settle = (s, o) => o`,
  read('src/surface-flow.js'), 'return {T, buildObject, products, productScale, openingOf, setFold, setPull}',
].join('\n'))(globalThis)

const kind = 'envelopeDL', k = productScale(products[kind]), FLAP = 3, SHEET = 10
const make = o => { const m = buildObject(o.kind || kind, {kind, ...o}); m.updateMatrixWorld(true); return m }
const box = part => new T.Box3().setFromObject(part)
const mm = b => [...b.min.toArray(), ...b.max.toArray()].map(v => v / k)
const triangles = part => {
  const a = part.geometry.attributes.position
  return Array.from({length: a.count / 3}, (_, i) => [0, 1, 2].map(j => new T.Vector3().fromBufferAttribute(a, i * 3 + j).divideScalar(k)))
}
// Where an edge of one triangle goes through another. Paper that only touches does not count.
const through = (a, b) => {
  const n = b[1].clone().sub(b[0]).cross(b[2].clone().sub(b[0]))
  if (n.length() < 1e-9) return false
  n.normalize()
  return a.some((p, i) => {
    const q = a[(i + 1) % 3], d = n.dot(p) - n.dot(b[0]), e = n.dot(q) - n.dot(b[0])
    if (d * e >= 0 || Math.min(Math.abs(d), Math.abs(e)) < .004) return false
    const at = p.clone().lerp(q, d / (d - e))
    return b.every((c, j) => b[(j + 1) % 3].clone().sub(c).cross(at.clone().sub(c)).dot(n) > 0)
  })
}
const cuts = (one, two) => {
  const [a, b] = [one, two].map(part => triangles(part).map(t => [t, new T.Box3().setFromPoints(t)]))
  return a.some(([t, tb]) => b.some(([u, ub]) => tb.intersectsBox(ub) && (through(t, u) || through(u, t))))
}

test('a closed envelope keeps the old model and its size', () => {
  const plain = buildObject(kind)
  assert.equal(plain.children.length, 3)
  const [old, now] = [plain, make({fold: 0})].map(m => mm(box(m)))
  // Room for the sheet goes behind, so the front and the outline stay.
  for (const i of [0, 1, 3, 4, 5]) assert.ok(Math.abs(old[i] - now[i]) < .06, `${old} / ${now}`)
  assert.ok(old[2] - now[2] < .5)
  assert.deepEqual(mm(box(make({fold: 0, pull: 100}))), now, 'the sheet cannot leave a closed envelope')
})

for (const kind of ['envelopeDL', 'envelopeA7']) test(kind + ': the paper of the envelope and the sheet never cut into each other', () => {
  for (const o of [0, 20, 45, 60, 70, 80, 90, 110, 150, 180].map(fold => ({fold})).concat([25, 50, 75, 100].map(pull => ({fold: 180, pull})))) {
    const parts = make({kind, ...o}).children
    assert.equal(parts.length, 11, 'parts keep their numbers')
    for (const c of parts) assert.ok([...c.geometry.attributes.position.array].every(Number.isFinite))
    for (let i = 0; i < SHEET; i++) assert.ok(!cuts(parts[SHEET], parts[i]), `${JSON.stringify(o)}: the sheet is in part ${i}`)
    // At the fold the flap and the walls are one piece of paper.
    assert.ok(!cuts(parts[FLAP], parts[2]), `${JSON.stringify(o)}: the flap is in the back`)
  }
})

test('the sheet is a folded A4 page that hides inside and comes almost all the way out', () => {
  const at = pull => mm(box(make({fold: 180, pull}).children[SHEET])), inside = at(0), [w, h, d] = products[kind].size
  assert.ok(Math.abs(inside[3] - inside[0] - 210) < .1 && Math.abs(inside[4] - inside[1] - 99) < .3)
  assert.ok(inside[5] - inside[2] > .25, 'three layers of paper')
  assert.ok(inside[0] > -w / 2 && inside[3] < w / 2 && inside[1] > 0 && inside[4] < h)
  const out = (at(100)[4] - h) / 99
  assert.ok(out > .85 && out < .97, `${out} of the sheet is outside, the rest holds it in the pocket`)
  assert.ok(at(50)[4] > at(25)[4] + 20)
})

test('the slider of the sheet opens the flap, and the flap takes the sheet back', () => {
  const o = {kind, ring: '#3b3937', layers: {}}, {max, half} = openingOf(o)
  setPull({}, o, 60)
  assert.deepEqual([o.fold, o.pull, o.ring], [max, 60, '#ffffff'])
  setFold({}, o, half)
  assert.deepEqual([o.fold, 'pull' in o], [half, false])
  setPull({}, o, 0)
  assert.deepEqual([o.fold, 'pull' in o], [half, false])
  const own = {kind, ring: '#dc413a', layers: {}}
  setPull({}, own, 100)
  assert.equal(own.ring, '#dc413a', 'a color of the person stays')
})

// Saved artwork names a part of the closed model. It must land on the part that shows the same side.
test('artwork of a closed envelope stays on its side when it opens', () => {
  const face = products[kind].size[2] * k, print = (x, y, z, n) => ({anchor: {child: 0, normal: [0, 0, n], origin: [x * k, y * k, z]}})
  const back = box(buildObject(kind)).min.z, o = {kind, layers: {logo: print(0, 98, back, -1), headline: print(0, 12, face, 1), print1: print(0, 50, back, -1)}}
  setFold({}, o, 110)
  const {logo, headline, print1} = o.layers
  assert.equal(logo.anchor.child, FLAP)
  assert.equal(headline.anchor.child, 0)
  assert.equal(print1.anchor.child, 2)
  const outside = box(make({fold: 0}).children[2]).min.z
  assert.ok(Math.abs(print1.anchor.origin[2] - outside) < .001, 'on the paper, not above it')
})

test('artwork of a closed box finds its part too', () => {
  const box = {kind: 'boxTuck'}, m = buildObject('boxTuck'), top = new T.Box3().setFromObject(m).max.y
  box.layers = {logo: {anchor: {child: 0, normal: [0, 1, 0], origin: [0, top, 0]}}}
  setFold({}, box, openingOf(box).half)
  assert.ok(Number.isInteger(box.layers.logo.anchor.child))
})
