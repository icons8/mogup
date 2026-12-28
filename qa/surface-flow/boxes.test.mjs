// Every box that opens: closed it is the old model, and at any place of the slider its parts stay rigid and apart.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const read = f => readFileSync(new URL('../../'+f, import.meta.url), 'utf8')
const grab = (f, name) => read(f).match(new RegExp(`function ${name}\\([\\s\\S]*?\\n}`))[0]
const {T, buildObject, flowNet, products, productScale, openingOf, folded, movePrints} =Function('window', [
  ...['assets/geometry.js', 'assets/garments.js', 'assets/products.js', 'src/products.js'].map(read),
  ...['printWindow', 'printScale', 'buildObject', 'movePrints'].map(n => grab('src/studio.js', n)),
  grab('src/surface-decals.js', 'canPlaceOnFace'),
  `const rad = Math.PI/180, tau = Math.PI*2, retiredModels = {}, formats = {}, models = []
  let obj = 0
  const flatModel = () => false, isDevice = o => !!products[o.kind]?.device`,
  read('src/surface-flow.js'), 'return {T, buildObject, flowNet, products, productScale, openingOf, folded, movePrints}',
].join('\n'))(globalThis)

const bounds = m => { m.updateMatrixWorld(true); const b = new T.Box3().setFromObject(m); return [...b.min.toArray(), ...b.max.toArray()] }
const corners = part => {
  const a = part.geometry.attributes.position
  return Array.from({length: a.count}, (_, i) => new T.Vector3().fromBufferAttribute(a, i))
}
const near = (a, b, by, why) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < by, `${why}: ${a} / ${b}`))
const sides = m => { m.children.forEach(c => c.updateMatrix()); return flowNet(m).sides }

for (const kind of ['boxMailer', 'boxGift', 'boxPizza', 'boxTuck', 'boxDrawer', 'boxSleeve', 'box']) test(kind + ' opens', () => {
  const plain = buildObject(kind), {max, half} = openingOf({kind}), rest = openingOf({kind}).rest(kind, {kind}).children
  assert.equal(folded({kind}), null)
  assert.equal(plain.children[0].geometry.fold, undefined, 'a saved box keeps the old model')
  assert.equal(folded({kind, fold: max * 9}), max)
  assert.equal(folded({kind, fold: -1}), 0)
  near(bounds(buildObject(kind, {kind, fold: 0})), bounds(plain), .002, 'closed is the size of the old model')

  const old = sides(plain)
  const groups = buildObject(kind, {kind, fold: 0}).children.map(c => JSON.stringify(c.geometry.groups))
  const places = []
  for (const fold of [0, max * .2, half, max * .75, max]) {
    const m = buildObject(kind, {kind, fold})
    assert.deepEqual(m.children.map(c => JSON.stringify(c.geometry.groups)), groups, 'parts keep their numbers')
    const net = sides(m)
    assert.equal(net.length, old.length, 'as many sides for artwork as before')
    const place = s => [s.n.x, s.n.y, s.n.z, s.off, s.L, s.R, s.U, s.D]
    for (const s of old) assert.ok(net.some(n => place(n).every((v, i) => Math.abs(v - place(s)[i]) < .03)), `a side keeps its place: ${place(s)}`)
    m.children.forEach((part, child) => {
      const now = corners(part), flat = corners(rest[child])
      assert.ok(now.every(p => [p.x, p.y, p.z].every(Number.isFinite)))
      for (let i = 1; i < now.length; i++) assert.ok(Math.abs(now[i].distanceTo(now[0]) - flat[i].distanceTo(flat[0])) < .003, 'the board does not stretch')
    })
    places.push(bounds(m))
    assert.ok(places.at(-1)[1] > -.002, 'nothing goes under the floor')
  }
  assert.ok(places.every((p, i) => !i || p.some((v, j) => Math.abs(v - places[i - 1][j]) > .02)), 'every step of the slider moves something')
})

for (const kind of ['boxMailer', 'boxGift', 'boxPizza', 'boxTuck', 'boxDrawer', 'boxSleeve', 'box']) test(kind + ' keeps artwork on its side when it opens for the first time', () => {
  const cast = (m, from, to) => { m.updateMatrixWorld(true); return new T.Raycaster(from, to.clone().sub(from).normalize()).intersectObject(m, true)[0] }
  const plain = buildObject(kind), {rest} = openingOf({kind}), middle = new T.Box3().setFromObject(plain).getCenter(new T.Vector3())
  // Off the middle, away from the lines drawn on the box and from its seams.
  middle.add(new T.Vector3(.23, .17, .13))
  for (const [x, y, z] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
    const out = new T.Vector3(x, y, z), from = middle.clone().addScaledVector(out, 20)
    const hit = cast(plain, from, middle), seen = cast(rest(kind, {kind}), from, middle)
    const o = {kind, layers: {title: {}, logo: {anchor: {child: plain.children.indexOf(hit.object), normal: out.toArray(), origin: hit.point.toArray()}}}}
    movePrints(o)
    assert.equal(o.layers.logo.anchor.child, rest(kind, {kind}).children.indexOf(seen.object), `${out.toArray()}: the part a person sees there`)
    near(o.layers.logo.anchor.origin, hit.point.toArray(), .002, 'the artwork stays where it was')
  }
})

// The walls: between the outside of the box and its hollow. {open} is the axis and the side the box opens to.
const walls = {boxMailer: {board: 3, open: 2}, boxGift: {board: 2, open: 2}, boxPizza: {board: 1.5, open: 2}, boxTuck: {board: 1.2, open: 1}}
for (const [kind, {board, open}] of Object.entries(walls)) test(kind + ' turns its lid clear of the walls', () => {
  const p = products[kind], k = productScale(p), [w, h, d] = p.size, t = Math.max(board, Math.max(p.radius || 0, .4) + .4), spare = .35
  const {rest, frames, max} = openingOf({kind}), {children, moves} = rest(kind, {kind})
  const low = [-w / 2, 0, -d / 2], high = [w / 2, h, d / 2]
  high[open] -= t
  for (let angle = 5; angle <= max; angle += 5) {
    const frame = frames(kind, angle, {kind})
    children.forEach((part, child) => moves[child] && corners(part).forEach(v => {
      const at = v.applyMatrix4(frame(child)).toArray().map(x => x / k)
      const within = by => at.every((x, i) => x > low[i] + by && x < high[i] - (i === open ? Math.min(by, spare) : by))
      // Next to the fold the board of the lid and of the wall are one piece.
      const crease = kind === 'boxGift' ? [0, -w / 2, 2, d / 2] : [1, h, 2, kind === 'boxTuck' ? -d / 2 : d / 2]
      if (Math.hypot(at[crease[0]] - crease[1], at[crease[2]] - crease[3]) < t * 1.5) return
      assert.ok(!within(spare) || within(t - spare), `${kind} ${angle}: part ${child} is in a wall at ${at}`)
    }))
  }
})

test('the lid of the box ends on the floor next to it', () => {
  const m = buildObject('box', {kind: 'box', fold: 100}), [base, lid] = m.children.map(c => new T.Box3().setFromObject(c))
  assert.ok(Math.abs(lid.min.y) < .002)
  assert.ok(lid.min.x > base.max.x + .1)
})
