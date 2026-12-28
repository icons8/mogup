// A carton and its lid are one surface for artwork that runs over an edge, closed and partly open.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const read = f => readFileSync(new URL('../../' + f, import.meta.url), 'utf8'), studio = read('src/studio.js'), flow = read('src/flow.js')
const cut = name => studio.match(new RegExp(`function ${name}\\([\\s\\S]*?\\n}`))[0]
const {T, buildObject, flowNet, flowImages, mapPoint, openingOf} = Function('window', [
  ...['assets/geometry.js', 'assets/garments.js', 'assets/products.js', 'src/products.js'].map(read),
  'const rad = Math.PI/180, flatModel = () => true', read('src/surfaces.js').match(/const formats = \{[\s\S]*?\n\}/)[0],
  flow.match(/const renamedModels[\s\S]*?\n(?=const retired)/)?.[0], flow.match(/const retiredModels = .*/)[0],
  studio.match(/const printScale *=.*/)?.[0] || cut('printScale'), cut('printWindow'), cut('buildObject'), read('src/surface-flow.js'),
  'return {T, buildObject, flowNet, flowImages, mapPoint, openingOf}'].join('\n'))(globalThis)

const cartons = ['boxGift', 'boxMailer', 'boxTuck', 'boxDrawer', 'boxSleeve', 'box']
const faces = s => s.n.toArray().map(Math.round).join()
function front(kind, fold) {
  const o = {kind, layers: {}, scale: 1, height: 1, ...fold !== undefined && {fold}}, m = buildObject(kind, o)
  Object.assign(m, {name: kind, item: o})
  m.children.forEach(c => c.updateMatrix())
  const home = flowNet(m).sides.filter(s => s.atlas && faces(s) === '0,0,1').sort((a, b) => b.flat-a.flat)[0]
  return {home, images: flowImages({side: home, map: home.atlas, atlas: true})}
}
const states = kind => [['as saved'], ['closed', 0], ['partly open', openingOf({kind}).half]]

for (const kind of cartons) for (const [name, fold] of states(kind)) test(`${kind}, ${name}: artwork goes round over every edge`, () => {
  const {home, images} = front(kind, fold), [a, , , d] = home.atlas
  // Over the left, right, upper and lower edge, and on to the back.
  assert.deepEqual([...new Set(images.map(i => faces(i.side)))].sort(),
    ['-1,0,0', '0,-1,0', '0,0,-1', '0,0,1', '0,1,0', '1,0,0'])
  for (const {side, map} of images) {
    // The same size as on the front, not mirrored. Upside down only on the back, over the top or the bottom.
    const at = `${kind} ${name} ${faces(side)}`
    assert.ok(Math.abs(Math.hypot(map[0], map[1])/a-1) < 1e-3, at+' width')
    assert.ok(Math.abs(Math.hypot(map[2], map[3])/d-1) < 1e-3, at+' height '+Math.hypot(map[2], map[3])/d)
    assert.ok(map[0]*map[3]-map[1]*map[2] > 0, at+' mirrored')
    assert.ok(Math.abs(map[1]/map[0]) < 1e-3 && (map[0] > 0 || faces(side) === '0,0,-1'), at+' turned')
  }
})

test('neighbouring sides show the same point of the artwork on their common edge', () => {
  const spot = p => p.toArray().map(x => Math.round(x*1e4)).join()
  // The lid of the built-in box stands out over its wall, so its sides meet less exactly.
  for (const kind of cartons.slice(0, 5)) for (const [name, fold] of states(kind)) {
    const {home, images} = front(kind, fold), own = new Map()
    for (const t of home.tris) for (const p of t.v) own.set(spot(p), mapPoint(home.atlas, p.dot(home.ex), p.dot(home.ey)))
    for (const {side} of home.edges) {
      // Of the two ways round, the short one.
      const away = Math.min(...images.filter(i => i.side === side).map(({map}) => {
        let most = 0
        for (const t of side.tris) for (const p of t.v) {
          const q = own.get(spot(p)), r = q && mapPoint(map, p.dot(side.ex), p.dot(side.ey))
          if (q) most = Math.max(most, Math.hypot(q.x-r.x, q.y-r.y))
        }
        return most
      }))
      assert.ok(away < 6, `${kind} ${name} ${faces(side)}: ${away} of 2048`)
    }
  }
})

test('opening a lid leaves the artwork where it was', () => {
  for (const kind of cartons) {
    const places = states(kind).map(([, fold]) => front(kind, fold)).map(({home, images}) => new Map(home.edges.map(({side}) =>
      [faces(side), images.filter(i => i.side === side).map(i => mapPoint(i.map, (side.L+side.R)/2, (side.U+side.D)/2)).sort((p, q) => Math.hypot(p.x, p.y-576)-Math.hypot(q.x, q.y-576))[0]])))
    for (const now of places.slice(1)) for (const [side, p] of places[0]) {
      const q = now.get(side)
      assert.ok(Math.hypot(p.x-q.x, p.y-q.y) < 6, `${kind} ${side}: ${JSON.stringify([p, q])}`)
    }
  }
})
