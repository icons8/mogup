// Lids that come off and covers that turn: closed they are the old model, at any place the parts stay rigid,
// above the floor and clear of each other, and what the lid hid has no holes.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const read = f => readFileSync(new URL('../../'+f, import.meta.url), 'utf8')
const grab = (f, name) => read(f).match(new RegExp(`function ${name}\\([\\s\\S]*?\\n}`))[0]
const {T, buildObject, products, openings, lids, openingOf, folded} = Function('window', [
  ...['assets/geometry.js', 'assets/garments.js', 'assets/products.js', 'src/products.js'].map(read),
  ...['printWindow', 'printScale', 'buildObject'].map(n => grab('src/studio.js', n)),
  `const rad = Math.PI/180, tau = Math.PI*2, retiredModels = {}, formats = {}`,
  read('src/pilot-scenes.js').split('function materialSample')[0],
  `  return {T, buildObject, products, openings, lids, openingOf, folded}`,
].join('\n'))(globalThis)

const box = parts => parts.reduce((b, part) => {
  part.updateMatrix()
  part.geometry.computeBoundingBox()
  return corners(part).reduce((all, v) => all.expandByPoint(v), b)
}, new T.Box3())
const corners = part => {
  const a = part.geometry.attributes.position
  return Array.from({length: a.count}, (_, i) => new T.Vector3().fromBufferAttribute(a, i).applyMatrix4(part.matrix))
}
const flat = b => [...b.min.toArray(), ...b.max.toArray()]
const near = (a, b, by, why) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < by, `${why}: ${a} / ${b}`))
const bottles = [...Object.keys(lids), 'bottle'], covers = ['noteWire', 'bookletA5', 'magazineA4', 'book']

for (const kind of [...bottles, ...covers]) test(kind + ' opens', () => {
  const plain = buildObject(kind), {max, half} = openingOf({kind}), {moves} = openingOf({kind}).rest(kind, {kind})
  assert.equal(folded({kind}), null)
  assert.equal(plain.children[0].geometry.fold, undefined, 'a saved object keeps the old model')
  assert.equal(folded({kind, fold: max * 9}), max)
  near(flat(box(buildObject(kind, {kind, fold: 0}).children)), flat(box(plain.children)), .004, 'closed is the size of the old model')
  const closed = buildObject(kind, {kind, fold: 0}), still = (m, moved) => m.children.filter((_, i) => !moves[i] === !moved)
  assert.ok(moves.some(Boolean) && !moves.every(Boolean), 'one part moves and one stays')
  // Artwork follows the number of the part and its print coordinates.
  assert.deepEqual([...closed.children[0].geometry.attributes.uv.array.slice(0, 2)].map(Math.fround), [...plain.children[0].geometry.attributes.uv.array.slice(0, 2)].map(Math.fround))
  const places = []
  for (const fold of [0, max * .2, half, max * .75, max]) {
    const m = buildObject(kind, {kind, fold})
    assert.equal(m.children.length, closed.children.length)
    still(m, false).forEach((part, i) => assert.deepEqual(flat(box([part])), flat(box([still(closed, false)[i]])), 'the body stays'))
    m.children.forEach((part, child) => {
      const now = corners(part), was = corners(closed.children[child])
      assert.ok(now.every(p => [p.x, p.y, p.z].every(Number.isFinite)))
      for (let i = 1; i < now.length; i += 7) assert.ok(Math.abs(now[i].distanceTo(now[0]) - was[i].distanceTo(was[0])) < .003, 'the parts do not bend')
    })
    const moved = box(still(m, true))
    if (bottles.includes(kind)) assert.ok(moved.min.y > -.003, `under the floor at ${fold}: ${moved.min.y}`)
    places.push(flat(moved))
  }
  assert.ok(places.every((p, i) => !i || p.some((v, j) => Math.abs(v - places[i - 1][j]) > .02)), 'every step of the slider moves something')
})

for (const kind of bottles) test('the lid of ' + kind + ' comes off clear of the body and ends on the floor', () => {
  const at = fold => {
    const m = buildObject(kind, {kind, fold}), {moves} = openingOf({kind}).rest(kind, {kind})
    return ['cap', undefined].map(name => box(m.children.filter((_, i) => moves[i] === name)))
  }
  const [half, body] = at(50), [off] = at(100)
  // A pipette and a stopper reach into the neck, the foot of the lid still has to be over the rim.
  assert.ok(half.min.y > body.max.y + .05, 'half way the lid is over the neck')
  assert.ok(Math.abs(off.min.y - body.min.y) < .004, 'the lid is on the floor')
  assert.ok(!off.intersectsBox(body), 'the lid lies next to the body')
})

// Every edge of a turned part is shared by two faces, unless it is on the outline end that another part covers.
test('the open bottle has a wall with an inside', () => {
  for (const kind of bottles) {
    const m = buildObject(kind, {kind, fold: 100}), {moves} = openingOf({kind}).rest(kind, {kind})
    m.updateMatrixWorld(true)
    const body = m.children.filter((_, i) => !moves[i]), top = box(body).max.y, foot = box(body).min.y
    // A line from above, next to the axis, goes through the mouth and ends inside on the floor of the body.
    const ray = new T.Raycaster(new T.Vector3(.013, top + 1, .017), new T.Vector3(0, -1, 0))
    const hit = ray.intersectObjects(body, true)[0]
    assert.ok(hit, kind + ' has a hole through it')
    assert.ok(hit.point.y < top - (top - foot) * (kind === 'flaskStrainer' ? .02 : .5), `${kind} is shut at ${hit.point.y} of ${top}`)
    assert.ok(hit.face.normal.y > .5, kind + ' shows the back of its floor')
  }
})

test('a cover turns from the front to the other side of the spine', () => {
  for (const kind of covers) {
    const [shut, half, open] = [0, 140, 180].map(fold => box([buildObject(kind, {kind, fold}).children[0]]))
    assert.ok(shut.max.x > .9 && open.max.x < shut.min.x + .2, kind)
    assert.ok(half.max.z > shut.max.z + 1, 'half way the cover stands up')
  }
})

test('the wall behind the neck is drawn before the neck, on every side', () => {
  for (const kind of bottles.filter(kind => lids[kind]?.neck || kind === 'bottle')) {
    const {children} = buildObject(kind, {kind, fold: 100}), {moves} = openingOf({kind}).rest(kind, {kind})
    const top = part => box([part]).max.y
    const {geometry: {index: {array}, attributes: {position}}} = children.filter((part, i) => !moves[i] && part.material.slot === 3).reduce((a, b) => top(b) > top(a) + 1e-6 ? b : a)
    const reach = Array.from({length: array.length / 3}, (_, i) => Math.max(...[0, 1, 2].map(j => position.getY(array[i * 3 + j])))), high = Math.max(...reach)
    const first = reach.findIndex(y => y > high - 1e-6), radius = i => Math.hypot(position.getX(array[i * 3]), position.getZ(array[i * 3]))
    assert.ok(first > 0 && radius(first) < radius(reach.findLastIndex(y => y > high - 1e-6)), kind)
  }
})

test('the paint of a metal bottle ends under its lid', () => {
  for (const kind of bottles) {
    const parts = m => m.children.filter(part => part.material.renderSlot === 12), open = buildObject(kind, {kind, fold: 100}), steel = parts(open)
    assert.equal(parts(buildObject(kind)).length, 0, 'closed as before')
    assert.equal(steel.length, products[kind]?.material === 'metal' ? 1 : 0, kind)
    if (!steel.length) continue
    const {moves} = openingOf({kind}).rest(kind, {kind}), rim = Math.max(...corners(buildObject(kind).children[2]).map(v => v.y))
    const paint = box(open.children.filter((part, i) => !moves[i] && part.material.slot === 3 && part !== steel[0]))
    assert.ok(Math.abs(paint.max.y - rim) < .01, `${kind}: paint up to ${paint.max.y}, rim ${rim}`)
    assert.ok(box(steel).max.y > rim - .01 && box(steel).min.y < rim / 2, 'steel at the mouth and inside')
  }
})

test('a lying bottle puts its lid on the floor it lies on', () => {
  const kind = 'mirage', o = {kind, fold: 100, pitch: 90, scale: 1, height: 1}, {moves} = openingOf(o).rest(kind, o)
  const m = buildObject(kind, o), lying = parts => { const turn = new T.Group(); turn.rotation.set(Math.PI/2, 0, 0, 'YXZ'); turn.updateMatrix(); return parts.reduce((b, p) => corners(p).reduce((all, v) => all.expandByPoint(v.applyMatrix4(turn.matrix)), b), new T.Box3()) }
  const [lid, body] = [true, false].map(on => lying(m.children.filter((_, i) => !!moves[i] === on)))
  assert.ok(Math.abs(lid.min.y - body.min.y) < .004)
  assert.ok(!lid.intersectsBox(body))
})
