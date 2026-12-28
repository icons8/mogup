// Models that the agent describes in numbers: every kind that opens, at every place of its slider, and the numbers
// that are refused.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const read = f => readFileSync(new URL('../../'+f, import.meta.url), 'utf8')
const grab = (f, name) => read(f).match(new RegExp(`function ${name}\\([\\s\\S]*?\\n}`))[0]
const {T, buildObject, products, productScale, openingOf, foldAngle, partPlaces, apartOf, setParts, setFold, readDesign, sourcedDesign, designDimensions} = Function('window', [
  ...['assets/geometry.js', 'assets/garments.js', 'assets/products.js', 'src/products.js'].map(read),
  ...['printWindow', 'printScale', 'buildObject'].map(n => grab('src/studio.js', n)),
  grab('src/surface-decals.js', 'canPlaceOnFace'),
  `const rad = Math.PI/180, tau = Math.PI*2, retiredModels = {}, formats = {}, models = []
  let obj = 0
  const flatModel = () => false, isDevice = o => !!products[o.kind]?.device`,
  read('src/surface-flow.js'), 'const restHeight = () => 0, settle = () => {}', ...['setParts', 'setFold'].map(n => grab('src/studio.js', n)),
  'return {T, buildObject, products, productScale, openingOf, foldAngle, partPlaces, apartOf, setParts, setFold, readDesign, sourcedDesign, designDimensions}',
].join('\n'))(globalThis)

const tube = (r, h) => [[r * .94, 0], [r, 2], [r, h]]
const box = (style, size = [200, 150, 80], more = {}) => ({shape: 'box', style, size, seam: 8, ...more})
// What the agent sends, how far it opens and whether it has a sheet.
const kinds = {
  mailer: [box('mailer'), 180], lid: [box('lid'), 180], drawer: [box('drawer'), 100], sleeve: [box('sleeve'), 100], tuck: [box('tuck', [60, 160, 40]), 180],
  folder: [{shape: 'folder', size: [215, 305, .8], spine: 6}, 180],
  pockets: [{shape: 'folder', size: [215, 305, .8], spine: 6, pocket: 90, open: true}, 180],
  envelope: [{shape: 'card', style: 'envelope', size: [162, 114, 1]}, 180],
  booklet: [{shape: 'book', binding: 'staple', size: [210, 210, 2]}, 180],
  book: [{shape: 'book', binding: 'hard', size: [130, 200, 22]}, 180],
  soft: [{shape: 'book', binding: 'perfect', size: [120, 190, 12]}, 180],
  notebook: [{shape: 'book', binding: 'wire', size: [148, 210, 14]}, 180],
  round: [{shape: 'card', style: 'sticker', size: [80, 80, .2], radius: 40}, 100],
  square: [{shape: 'card', style: 'sticker', size: [100, 70, .2], radius: 6}, 100],
  sharp: [{shape: 'card', style: 'sticker', size: [50, 90, .2]}, 100],
  bottle: [{shape: 'bottle', material: 'glass', profile: [[28, 0], [30, 3], [30, 110], [14, 130], [14, 145]], print: [15, 100], wall: 2, base: 4, cap: {radius: 16, height: 18}}, 100],
  jar: [{shape: 'bottle', material: 'glass', profile: tube(35, 60), print: [8, 50], wall: 3, base: 5, cap: {radius: 36, height: 16}}, 100],
  flask: [{shape: 'bottle', material: 'glass', profile: [[30, 0], [32, 3], [32, 80], [12, 100], [12, 118]], print: [15, 70], wall: 2, base: 4, cap: {radius: 9, height: 14}}, 100],
}
// Things put together from pieces: a chest, a nightstand with a drawer above two doors and a round tin.
const block = (at, size, more = {}) => ({form: 'box', at, size, ...more})
const chest = {shape: 'assembly', size: [300, 200, 180], opens: 'Lid', pieces: [
  block([0, 0, 0], [300, 150, 176], {open: 'top', wall: 8}), block([0, 150, 0], [300, 50, 176], {open: 'bottom', wall: 8}), block([135, 135, 176], [30, 30, 4], {tone: 'detail'}),
], moves: [{pieces: [1, 2], turn: {axis: 'x', at: [0, 150, 0], degrees: 110}}]}
const nightstand = {shape: 'assembly', size: [400, 500, 350], pieces: [
  block([0, 0, 0], [400, 500, 328], {open: 'front', wall: 16}), block([16, 240, 16], [368, 16, 306]), block([20, 300, 30], [360, 170, 298], {open: 'top', wall: 10}),
  block([4, 262, 328], [392, 234, 8]), {form: 'round', at: [200, 380, 335], axis: 'z', profile: [[10, 0], [10, 15]], tone: 'trim'},
  block([4, 4, 328], [194, 252, 8]), block([202, 4, 328], [194, 252, 8]),
], moves: [{pieces: [2, 3, 4], slide: {axis: 'z', by: 220}}, {pieces: [5], turn: {axis: 'y', at: [4, 0, 328], degrees: 95}}, {pieces: [6], turn: {axis: 'y', at: [396, 0, 328], degrees: 95}}]}
const tin = {shape: 'assembly', material: 'metal', size: [100, 80, 100], pieces: [
  {form: 'round', at: [50, 0, 50], axis: 'y', profile: [[48, 0], [50, 2], [50, 60], [48.5, 60], [48.5, 2], [0, 2]]},
  {form: 'round', at: [50, 60, 50], axis: 'y', profile: [[0, 20], [48, 20], [50, 18], [50, 0], [48.5, 0], [48.5, 18.5], [0, 18.5]]},
], moves: [{pieces: [1], turn: {axis: 'x', at: [0, 60, 0], degrees: 120}}]}
Object.assign(kinds, {chest: [chest, 110], nightstand: [nightstand, 100], tin: [tin, 120]})
let next = 0
const make = raw => {
  const p = readDesign({name: 'New thing', ...raw}, 'draft' + String(++next).padStart(32, '0'))
  if (p) products[p.id] = p
  return p
}
const size = m => {
  m.updateMatrixWorld(true)
  for (const {geometry: {attributes: {position, normal}}} of m.children) assert.ok([position, normal].every(q => q.array.every(Number.isFinite)), 'every number of the mesh is finite')
  return new T.Box3().setFromObject(m, true)
}
const opens = (p, why, steps = [0, .3, .5, .8, 1]) => {
  const kind = p.id, way = openingOf({kind}), plain = size(buildObject(kind)), places = steps.map(part => size(buildObject(kind, {kind, fold: way.max * part})))
  assert.ok(places.every((b, i) => !i || !b.equals(places[i - 1])), why + ': every step of the slider moves something')
  const reach = plain.getSize(new T.Vector3()).length()
  for (const b of places) assert.ok(b.getSize(new T.Vector3()).length() < reach * 4, why + ': nothing flies off')
  return {plain, places}
}
for (const [name, [raw, max]] of Object.entries(kinds)) test(name + ' opens', () => {
  const p = make(raw)
  assert.ok(p, 'the numbers are accepted')
  assert.equal(openingOf({kind: p.id})?.max, max)
  assert.deepEqual(readDesign(JSON.parse(JSON.stringify(p)), p.id), p, 'a saved project gives the same model')
  opens(p, name)
  for (const [word, fold] of [['closed', 0], ['partly', openingOf({kind: p.id}).half], ['open', max], [max * .4, max * .4]])
    assert.deepEqual(make({...raw, start: word}).start, {fold}, word)
  for (const start of ['ajar', -1, max + 1, NaN, '50', [50], {fold: 10, code: 'x'}, {strap: true}, {fold: 'wide'}]) assert.equal(make({...raw, start}), null, JSON.stringify(start))
})
test('strange proportions give a whole model', () => {
  const boxes = ['mailer', 'lid', 'drawer', 'sleeve', 'tuck'].flatMap(style => [[20, 20, 20], [30, 200, 25], [400, 60, 40], [300, 300, 20], [40, 60, 400], [900, 600, 500]]
    .flatMap(s => [4, 1000].map(seam => box(style, s, {seam: Math.min(seam, Math.min(...s) * .4), radius: .5}))))
  const paper = [
    ...[[90, 60], [500, 90], [120, 400], [324, 229]].map(s => ({shape: 'card', style: 'envelope', size: [...s, 1]})),
    ...[[15, 15], [1000, 1000], [30, 180], [180, 30]].flatMap(s => [0, 7, 500].map(r => ({shape: 'card', style: 'sticker', size: [...s, .2], radius: Math.min(r, s[0] / 2, s[1] / 2)}))),
    ...[[60, 60, 1], [400, 100, 5], [100, 400, 2], [297, 420, 6]].map(s => ({shape: 'book', binding: 'staple', size: s})),
    ...['hard', 'perfect', 'wire'].flatMap(binding => [[60, 60, 8], [300, 80, 30], [90, 400, 12], [400, 400, 40]].map(s => ({shape: 'book', binding, size: s}))),
    ...[[30, 300, 1], [600, 100, 1]].flatMap(s => [true, false].map(open => ({shape: 'folder', size: s, spine: 3, pocket: s[1] / 3, open}))),
  ]
  const lids = [[4, 30, 3, 8], [4, 30, 5, 8], [60, 40, 62, 20], [60, 40, 40, 20], [20, 300, 21, 100], [15, 90, 15, 2]].flatMap(([r, h, cap, high]) => ['bottle', 'cup'].map(shape =>
    ({shape, material: 'glass', profile: tube(r, h), print: [h * .2, h * .8], wall: Math.min(2, r * .3), base: 3, cap: {radius: cap, height: high}})))
  for (const raw of [...boxes, ...paper, ...lids]) {
    const p = make(raw), why = JSON.stringify(raw)
    assert.ok(p, why)
    opens(p, why, [0, .5, 1])
    delete products[p.id]
  }
})
test('the model has the size a person asked for', () => {
  const measure = raw => {
    const p = make(raw), k = productScale(p), v = size(buildObject(p.id)).getSize(new T.Vector3()).divideScalar(k)
    return [p, v.x, v.y]
  }
  for (const [name, wide, high] of [['mailer', 200, 150], ['envelope', 162, 114], ['book', 130, 200], ['booklet', 420, 210], ['tuck', 60, 160]]) {
    const [p, x, y] = measure(kinds[name][0])
    assert.ok(Math.abs(x - wide) < wide * .02 && Math.abs(y - high) < high * .02, `${name}: ${x} × ${y}`)
    assert.deepEqual(designDimensions(p).slice(0, 2), kinds[name][0].size.slice(0, 2))
  }
  assert.deepEqual(designDimensions(make(kinds.round[0])), [80])
  const said = (name, text) => sourcedDesign({name, ...kinds[name][0]}, {text}).from
  assert.equal(said('round', 'a round sticker 80 mm'), 'text')
  assert.equal(said('booklet', 'a brochure 210 × 210 mm'), 'text')
  assert.equal(said('envelope', 'an envelope 162 × 114 mm'), 'text')
  assert.equal(said('envelope', 'an envelope'), undefined, 'without dimensions or a page it is refused')
})
test('a new box has no seam around its walls and lies on its base', () => {
  const text = 'a box 240 × 160 × 90 mm'
  const layout = Function('products', 'productScale', 'scene', `const designs = [], tones = {}, samples = [], productScene = () => scene
    const styleSample = () => {}, setMaterialColor = styleSample, startFinePaper = styleSample, standDesign = styleSample
    ${grab('src/flow.js', 'layBox')}\n${grab('src/flow.js', 'addDesign')}\nreturn addDesign`)
  for (const style of ['mailer', 'lid', 'tuck']) {
    const {design: p} = sourcedDesign({name: 'Box', shape: 'box', style, size: [240, 160, 90], seam: 3}, {text})
    const o = {}, scene = {items: [o]}, k = productScale(p)
    layout({}, productScale, scene)(p)
    products[p.id] = p
    const model = buildObject(p.id)
    assert.equal(model.children.length, 1, `${style}: one closed body`)
    const turned = new T.Group()
    turned.add(model)
    turned.rotation.x = (o.pitch || 0) * Math.PI / 180
    turned.updateMatrixWorld(true)
    const v = new T.Box3().setFromObject(turned, true).getSize(new T.Vector3()).divideScalar(k)
    assert.deepEqual([v.x, v.y, v.z].map(Math.round), [240, 90, 160], style)
    opens(p, style, [0, .5, 1])
    // The boxes of the library and of saved projects keep their two parts.
    const old = make({shape: 'box', style, size: [240, 160, 90], seam: 3})
    assert.ok(buildObject(old.id).children.length > 2 && !('snug' in old))
  }
})
test('a badge wears its strap from the start', () => {
  const badge = {shape: 'badge', size: [90, 130, 2]}, p = make({...badge, start: {strap: true}})
  assert.deepEqual([p.start, p.opening, p.material], [{strap: true}, [90, 130], 'plastic'])
  assert.deepEqual(readDesign(JSON.parse(JSON.stringify(p)), p.id), p)
  assert.equal(make({...badge, start: {strap: false}}).start, undefined)
  for (const start of ['open', {fold: 50}, {strap: 1}]) assert.equal(make({...badge, start}), null)
  size(buildObject(p.id, {kind: p.id, strap: true}))
})
test('a sheet comes out only of an open envelope', () => {
  const envelope = kinds.envelope[0], start = raw => make({...envelope, start: raw})?.start
  assert.deepEqual([start({pull: 60}), start({fold: 'open', pull: 100})], [{fold: 180, pull: 60}, {fold: 180, pull: 100}])
  for (const bad of [{fold: 90, pull: 50}, {fold: 'closed', pull: 50}, {pull: 101}, {pull: '5'}]) assert.equal(make({...envelope, start: bad}), null, JSON.stringify(bad))
  assert.equal(make({...kinds.mailer[0], start: {pull: 50}}), null)
})
test('bad numbers are refused', () => {
  const bad = [
    {shape: 'chair', size: [100, 100, 100]}, {shape: 'constructor', size: [100, 100, 100]},
    {shape: 'card', style: 'envelope', size: [50, 40, 1]}, {shape: 'card', style: 'envelope', size: [1000, 100, 1]},
    {shape: 'card', style: 'envelope', size: [200, 100, 1], folds: {flap: 95}}, {shape: 'card', style: 'envelope', size: [200, 100, 1], folds: {flap: 'x'}},
    {shape: 'card', style: 'envelope', size: [200, 100, 1], folds: {sides: 100}}, {shape: 'card', style: 'envelope', size: ['200', 100, 1]},
    {shape: 'card', style: 'sticker', size: [5, 5, .2]}, {shape: 'card', style: 'sticker', size: [20, 900, .2]},
    {shape: 'book', size: [100, 150, 10]}, {shape: 'book', binding: 'glue', size: [100, 150, 10]}, {shape: 'book', binding: 'hard', size: [100, 150, 90]},
    {shape: 'book', binding: 'wire', size: [100, 150, 2]}, {shape: 'book', binding: 'staple', size: [100, 150, 20]}, {shape: 'book', binding: 'hard', size: [100, NaN, 10]},
    {shape: 'badge', size: [10, 10, 1]}, {shape: 'badge', size: [90, 900, 1]}, {shape: 'badge', size: [90, 130]},
    {shape: 'folder', size: [200, 300, 1], spine: 5, open: true}, {shape: 'folder', size: [200, 300, 1], spine: 5, pocket: 'low'}, {shape: 'folder', size: [200, 300, 1]},
    box('drawer', [200, 150, 80], {seam: -1}), box('hinge'), box('mailer', [200, Infinity, 80]),
  ]
  for (const raw of bad) assert.equal(make(raw), null, JSON.stringify(raw))
})
test('things made of pieces open outwards and keep their print', () => {
  // The box around a thing, in the millimetres of the sketch.
  const reach = (p, fold) => {
    const m = buildObject(p.id, {kind: p.id, fold}), bounds = new T.Box3().setFromObject(m, true), k = productScale(p)
    return {m, k, min: bounds.min.divideScalar(k), max: bounds.max.divideScalar(k)}
  }
  const near = (a, b) => assert.ok(Math.abs(a - b) < .6, `${a}, not ${b}`)
  const [a, b, c] = [chest, nightstand, tin].map(make)
  assert.deepEqual([a.opens, b.opens, a.parts, c.parts], ['Lid', undefined, ['Body', 'Trim', 'Details'], ['Body']])
  for (const [p, [w, h, d]] of [[a, chest.size], [b, nightstand.size], [c, tin.size]]) {
    const {min, max} = reach(p, 0)
    for (const [got, want] of [[min.x, -w / 2], [max.x, w / 2], [min.y, 0], [max.y, h], [min.z, -d / 2], [max.z, d / 2]]) near(got, want)
    assert.equal(p.color, readDesign(p, p.id).color)
  }
  assert.ok(reach(a, 55).max.y > 300, 'the lid of the chest goes up')
  assert.ok(reach(c, 60).max.y > 130, 'so does the lid of the tin')
  near(reach(b, 100).max.z, 175 + 220)
  assert.ok(reach(b, 100).min.y >= -.01 && reach(b, 100).min.z >= -175.6, 'nothing goes through the floor or the back')
  // The logo is on the front of the drawer and goes out with it.
  for (const fold of [0, 100]) {
    const {m, k} = reach(b, fold), at = m.children[0].geometry.userData.surface(.5, 1 - b.logo.y / 1152)
    near(at.z / k, 161 + fold * 2.2)
    assert.ok(at.y / k > 262 && at.y / k < 496)
  }
  // Every triangle looks the way its corners say.
  for (const p of [a, b, c]) for (const {geometry: {attributes: {position, normal}}} of buildObject(p.id, {kind: p.id, fold: 0}).children)
    for (let i = 0; i < position.count; i += 3) {
      const [p0, p1, p2, n] = [position, position, position, normal].map((q, j) => new T.Vector3().fromBufferAttribute(q, i + j % 3)), side = p1.sub(p0).cross(p2.sub(p0))
      assert.ok(side.length() < 1e-9 || side.dot(n) > 0)
    }
  assert.deepEqual([chest, tin].map(raw => make({...raw, start: 'partly'}).start.fold), [55, 60])
  assert.equal(sourcedDesign({name: 'Tea chest', ...chest}, {text: 'a tea chest 300 × 200 × 180 mm with a hinged lid'}).from, 'text')
  assert.equal(sourcedDesign({name: 'Tea chest', ...chest}, {text: 'a tea chest with a hinged lid'}).from, undefined)
})
const named = (...names) => ({...nightstand, moves: nightstand.moves.map((m, i) => ({name: names[i], ...m}))})
test('parts with their own names open one by one', () => {
  const p = make(named('Drawer', 'Doors', 'doors')), way = openingOf({kind: p.id}), scene = {items: []}
  assert.deepEqual(way.controls, [{name: 'Drawer', max: 100, unit: '%'}, {name: 'Doors', max: 95, unit: '°'}])
  assert.deepEqual(readDesign(JSON.parse(JSON.stringify(p)), p.id), p)
  // How far the drawer and the doors reach out of the front, in the millimetres of the sketch.
  const front = o => {
    const m = buildObject(p.id, o), reach = [0, 0], point = new T.Vector3(), k = productScale(p)
    m.updateMatrixWorld(true)
    m.traverse(q => {
      const at = q.geometry?.attributes.position
      for (let i = 0; at && i < at.count; i++) {
        point.fromBufferAttribute(at, i).applyMatrix4(q.matrixWorld)
        const row = point.y / k > 258 ? 0 : 1
        reach[row] = Math.max(reach[row], Math.round(point.z / k - 175))
      }
    })
    return reach
  }
  const o = {kind: p.id}, shut = front({...o, fold: 0})
  setParts(scene, o, [[0, 100]])
  assert.deepEqual([partPlaces(o), foldAngle(o) > 0 && foldAngle(o) < 100], [[100, 0], true])
  assert.deepEqual(front(o), [shut[0] + 220, shut[1]], 'only the drawer goes out')
  assert.notEqual(way.pose(o), way.pose({...o, apart: [50, 0]}))
  setParts(scene, o, [[0, 0], [1, 95]])
  const [drawer, doors] = front(o)
  assert.ok(drawer === shut[0] && doors > shut[1] + 150, 'only the doors swing')
  // All of them fully open is the common place again, and the common slider moves every part.
  setParts(scene, o, [[0, 100]])
  assert.deepEqual([o.fold, 'apart' in o], [100, false])
  setParts(scene, o, [[1, 0]])
  setFold(scene, o, 50)
  assert.deepEqual([apartOf(o), partPlaces(o)], [null, [50, 47.5]])
  // A damaged project falls back to the common place.
  for (const apart of [[1], ['1', 2], 'x', [NaN, 0]]) assert.equal(apartOf({...o, apart}), null)
  for (const [openParts, want] of [[{Drawer: 100}, {Drawer: 100}], [{drawer: 'open', DOORS: 'partly'}, {Drawer: 100, Doors: 48}], [{Doors: 95}, {Doors: 95}]]) {
    const start = make({...named('Drawer', 'Doors', 'Doors'), start: {openParts}}).start
    assert.deepEqual(start, {openParts: want})
  }
  for (const openParts of [{}, [], 'open', null, {Shelf: 10}, {Drawer: 101}, {Doors: 96}, {Drawer: -1}, {Drawer: '50'}, {Drawer: NaN}, {constructor: 1}])
    assert.equal(make({...named('Drawer', 'Doors', 'Doors'), start: {openParts}}), null, JSON.stringify(openParts))
  // One name for all of it, or a part without a name, is one slider as before.
  for (const raw of [nightstand, named('All', 'All', 'all'), named('Drawer', '', 'Doors'), named('Drawer', '<>', 7)]) {
    assert.equal(openingOf({kind: make(raw).id}).controls, undefined)
    assert.equal(make({...raw, start: {openParts: {Drawer: 100}}}), null)
  }
  const long = 'A very long name of a door that goes on'
  assert.deepEqual(make(named('"Drawer" <1>', long, 'Doors')).moves.map(m => m.name), ['Drawer 1', long.slice(0, 24).trim(), 'Doors'])
})
test('bad pieces are refused', () => {
  const piece = (i, more, from = chest) => ({...from, pieces: from.pieces.map((q, j) => j === i ? {...q, ...more} : q)}), moves = (...list) => ({...chest, moves: list})
  const turn = {axis: 'x', at: [0, 150, 0], degrees: 110}
  const bad = {
    'no pieces': {...chest, pieces: undefined}, 'one piece': {...chest, pieces: [chest.pieces[0]]}, 'too many': {...chest, pieces: Array(25).fill(chest.pieces[0])}, 'code': {...chest, pieces: 'alert(1)'},
    'a null piece': {...chest, pieces: [null, ...chest.pieces]}, 'another form': piece(0, {form: 'mesh'}), 'text for a number': piece(0, {at: ['0', 0, 0]}), 'NaN': piece(0, {size: [NaN, 150, 176]}),
    'far away': piece(2, {at: [135, 135, 900]}), 'under the floor': piece(0, {at: [0, -20, 0]}), 'a negative size': piece(0, {size: [-300, 150, 176]}), 'no wall': piece(0, {wall: undefined}),
    'a thick wall': piece(0, {wall: 90}), 'a side that is not there': piece(0, {open: 'constructor'}), 'a round block': piece(2, {radius: 9}), 'another tone': piece(2, {tone: 'gold'}),
    'smaller than its size': {...chest, size: [600, 200, 180]}, 'a crossed section': piece(1, {profile: [[0, 0], [50, 20], [50, 0], [0, 20]]}, tin), 'a negative radius': piece(1, {profile: [[-5, 0], [50, 20]]}, tin),
    'no moves': moves(), 'too many moves': moves(...Array(5).fill(chest.moves[0])), 'nothing moves': moves({pieces: [], turn}), 'a piece that is not there': moves({pieces: [7], turn}),
    'a piece in two moves': moves({pieces: [1], turn}, {pieces: [1, 2], turn}), 'everything moves': moves({pieces: [0, 1, 2], turn}), 'turn and slide': moves({pieces: [1], turn, slide: {axis: 'z', by: 50}}),
    'neither': moves({pieces: [1, 2]}), 'another axis': moves({pieces: [1, 2], turn: {...turn, axis: 'w'}}), 'too far': moves({pieces: [1, 2], turn: {...turn, degrees: 270}}), 'no way': moves({pieces: [1, 2], slide: {axis: 'z', by: 0}}),
    'a drawer in a solid block': {...nightstand, pieces: nightstand.pieces.map((q, i) => i ? q : {...q, open: undefined, wall: undefined})},
    'a knob level with its front': piece(4, {at: [200, 380, 331], profile: [[8, 0], [8, 5]]}, nightstand),
    'a start past the end': {...chest, start: 150},
  }
  for (const [name, raw] of Object.entries(bad)) assert.equal(make(raw), null, name)
  const {pieces, moves: [move]} = make({...chest, opens: '<b>Lid</b>', extra: 1, pieces: chest.pieces.map(q => ({...q, script: 'x'}))})
  assert.ok(pieces.every(q => !('script' in q)) && Object.keys(move).join() === 'pieces,turn')
})
test('every example given to the agent can be built', () => {
  const lines = read('.agents/skills/mogup-model/SKILL.md').split('## Reply in the editor chat')[1].split('\n').filter(line => /^- .*"shape":/.test(line))
  assert.equal(lines.length, 12)
  for (const line of lines) {
    const raw = line.includes('{"shape"') ? JSON.parse(line.slice(line.indexOf('{'))) : {}
    if (!raw.shape) for (const [, key, value] of line.matchAll(/"(\w+)":("[^"]*"|\[[^\]]*\]|\{[^}]*\}|\d+(?:\.\d+)?)/g)) raw[key] ??= JSON.parse(value)
    if (raw.shape === 'bottle') Object.assign(raw, {profile: kinds.bottle[0].profile, print: [15, 100], wall: 2, base: 4})
    for (const start of raw.shape === 'badge' ? [undefined, {strap: true}] : [undefined, 'closed', 'partly', 'open']) assert.ok(make({...raw, start}), line)
  }
})
test('an old sketch reads as before', () => {
  const card = make({shape: 'card', style: 'fold', size: [90, 50, .4]}), old = make({...kinds.jar[0]})
  assert.deepEqual([card.style, card.board, card.start, openingOf({kind: card.id})], [undefined, undefined, undefined, null])
  assert.equal(old.cap.color, '#484845')
  assert.equal(foldAngle({kind: old.id}), 0)
})
