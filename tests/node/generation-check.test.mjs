import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import {readFileSync} from 'node:fs'
import english from '../../qa/english.cjs'

// The comparison of a generated picture with the frame, on drawn pixels. No browser, no model.
const W = 320, H = 240
const picture = (...rects) => pictureOf(W, H, rects)
function pictureOf(width, height, rects) {
  const data = new Uint8ClampedArray(width * height * 4)
  for (const [x, y, w, h, color] of rects) for (let b = y; b < y + h; b++) for (let a = x; a < x + w; a++) data.set(color, 4 * (b * width + a))
  return {width, height, data, close() {}}
}
// Half the size, every four pixels made one: small letters blur as they do in the browser.
function halved({width, data}) {
  return Uint8ClampedArray.from({length: data.length / 4}, (_, i) => {
    const p = i >> 2, w = width / 2, k = 4 * (2 * Math.floor(p / w) * width + 2 * (p % w)), at = [k, k + 4, k + 4 * width, k + 4 * width + 4]
    const alpha = at.reduce((sum, n) => sum + data[n + 3], 0)
    return i % 4 === 3 ? alpha / 4 : alpha ? at.reduce((sum, n) => sum + data[n + i % 4] * data[n + 3], 0) / alpha : 0
  })
}
// To any other width: every pixel is a blend of the nearest four, as when a picture is stretched.
function stretched({width, height, data}, w) {
  const h = Math.round(height * w / width), at = (x, y) => 4 * (Math.min(height - 1, Math.max(0, y)) * width + Math.min(width - 1, Math.max(0, x)))
  const out = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const fx = (x + .5) * width / w - .5, fy = (y + .5) * height / h - .5, a = Math.floor(fx), b = Math.floor(fy), u = fx - a, v = fy - b
    for (let j = 0; j < 4; j++) out[4 * (y * w + x) + j] = (1 - v) * ((1 - u) * data[at(a, b) + j] + u * data[at(a + 1, b) + j]) + v * ((1 - u) * data[at(a, b + 1) + j] + u * data[at(a + 1, b + 1) + j])
  }
  return out
}
const resized = (image, width = image.width) => ({width, data: !image.data || image.width === width ? image.data : image.width === 2 * width ? halved(image) : stretched(image, width)})
// The part of a picture drawn on a surface of w by h.
function cut({x, y, image: {width, data}}, w, h) {
  if (!data || !x && !y && w === width) return data
  const out = new Uint8ClampedArray(w * h * 4)
  for (let row = 0; row < h; row++) out.set(data.subarray(4 * ((row - y) * width - x), 4 * ((row - y) * width - x + w)), 4 * row * w)
  return out
}
const gray = (v, alpha = 255) => [v, v, v, alpha]
const wall = [0, 0, W, H, gray(244)], dusk = [0, 0, W, H, gray(20)], body = [110, 40, 100, 160]
const silhouette = picture([...body, gray(150)])
// Three letters of upright and level strokes.
const word = color => [0, 14, 28].flatMap(x => [[140 + x, 100, 3, 16, color], [140 + x, 100, 10, 3, color], [140 + x, 113, 10, 3, color]])

function load() {
  const context = vm.createContext({
    tr: english.tr, english: english.english, $: () => ({}), document: {addEventListener() {}}, addEventListener() {},
    Event: class {}, IntersectionObserver: class {}, HTMLElement: class {}, customElements: {define() {}}, dispatchEvent() {}, render: {unavailable: () => false}, requireGraphics() {},
    surface(w, h) {
      let from
      return {canvas: {}, drawImage(image, x, y, width) { from = {x, y, image: resized(image, width)} }, getImageData: () => ({data: cut(from, w, h)})}
    },
    createImageBitmap: async () => ({name: 'with the print'}),
  })
  context.window = context
  vm.runInContext(readFileSync(new URL('../../src/shoot.js', import.meta.url), 'utf8'), context)
  return context
}

const metal = {silhouette, reference: picture(wall, [...body, gray(150)])}
// A glint down the left side and another one across the shoulder, each fading along its length.
const fade = [170, 190, 210, 230, 250]
const glints = fade.flatMap((v, n) => [[122, 80 + 6 * n, 3, 120 - 6 * n, gray(v)], [150 + 6 * n, 54, 60 - 6 * n, 3, gray(v)]])
test('two glints on metal, far from each other, are not lettering', () => {
  assert.equal(load().matchesFraming(picture(dusk, [...body, gray(150)], ...glints), metal), true)
})
test('a word on bare metal is still found, with the glints and without', () => {
  for (const shine of [[], glints]) for (const color of [gray(15), gray(255)])
    assert.equal(load().matchesFraming(picture(dusk, [...body, gray(150)], ...shine, ...word(color)), metal), false)
})

// The liquid and the thick base of a vial. In the answer their lines are fainter than the new
// backdrop bent right beside them.
const lines = (y, v) => [[111, y, 98, 40, gray(v)], [111, y + 80, 98, 12, gray(v)]]
const bent = [80, 120, 160, 172].map(y => [111, y + 6, 98, 2, gray(30)])
const clear = picture(wall, [...body, gray(170)], ...lines(80, 90))
const vial = {silhouette, reference: clear, relit: clear}
test('a line of glass may be fainter than the backdrop bent beside it, a seam of an opaque product may not', () => {
  const {matchesFraming} = load(), answer = picture(dusk, [...body, gray(170)], ...lines(80, 150), ...bent)
  assert.equal(matchesFraming(answer, {...vial, opaque: picture()}), true)
  assert.equal(matchesFraming(answer, vial), false)
  // Without the second light a reflection cannot be told from a line of the glass.
  assert.equal(matchesFraming(answer, {...vial, relit: undefined, opaque: picture()}), false)
})
test('glass with its lines in other places is another product', () => {
  assert.equal(load().matchesFraming(picture(dusk, [...body, gray(170)], ...lines(62, 90)), {...vial, opaque: picture()}), false)
})
test('a word on glass is still found', () => {
  const reference = picture(wall, [...body, gray(170)])
  for (const color of [gray(15), gray(255)])
    assert.equal(load().matchesFraming(picture(dusk, [...body, gray(170)], ...word(color)), {silhouette, opaque: picture(), reference}), false)
})
test('another outline is refused, for glass as well', () => {
  const wide = picture(dusk, [70, 80, 180, 90, gray(170)])
  assert.equal(load().matchesFraming(wide, {...vial, opaque: picture()}), false)
  assert.equal(load().matchesFraming(wide, metal), false)
})

// A mark with a line of lettering under it, at the size of a returned image. The letters are 3 by 5 squares.
const glyphs = {A: 'xxxx.xxxxx.xx.x', C: 'xxxx..x..x..xxx', E: 'xxxx..xx.x..xxx', H: 'x.xx.xxxxx.xx.x', L: 'x..x..x..x..xxx', N: 'xx.x.xx.xx.xx.x', O: 'xxxx.xx.xx.xxxx', R: 'xx.x.xxx.x.xx.x', S: 'xxxx..xxx..xxxx', T: 'xxx.x..x..x..x.', Y: 'x.xx.x.x..x..x.'}
const lettering = (text, x, y, dot, color) => [...text].flatMap((letter, n) => [...glyphs[letter] ?? ''].flatMap((c, i) =>
  c === 'x' ? [[x + (n * 4 + i % 3) * dot, y + Math.floor(i / 3) * dot, dot, dot, color]] : []))
const large = (...rects) => pictureOf(1280, 960, rects)
const jar = [[0, 0, 1280, 960, gray(200)], [340, 200, 600, 600, gray(236)]]
const mark = [[560, 300, 160, 40, gray(20)], [560, 300, 40, 160, gray(20)], [640, 380, 80, 80, gray(20)]]
const pale = text => lettering(text, 520, 540, 7, gray(196)), small = text => lettering(text, 560, 560, 2, gray(180))
const kept = (line, ...answer) => keptIn(large(...jar, ...answer), line)
const keptIn = (image, line) => load().printInPlace(image, {silhouette: large([340, 200, 600, 600, gray(236)]), reference: large(...jar),
  drawn: large(...mark, ...line), withPrint: () => large(...jar, ...mark, ...line)})
test('a pale line the model left out or misspelled does not pass because the mark is there', () => {
  const line = pale('NORTHLINE')
  assert.equal(kept(line, ...mark, ...line), true)
  assert.equal(kept(line, ...mark), false)
  assert.equal(kept(line, ...mark, ...pale('SOYTHCANE')), false)
})
test('a small line with other letters does not pass, the right one does, a little aside or lighter too', () => {
  const text = 'NET CONTENTS THREE OTHER', line = small(text)
  assert.equal(kept(line, ...mark, ...line), true)
  assert.equal(kept(line, ...mark, ...lettering(text, 561, 560, 2, gray(190))), true)
  for (const wrong of ['NCT COHTCHTS TNRCC OTNCR', 'HCE OALTSRYE YNCAL SLRTO']) assert.equal(kept(line, ...mark, ...small(wrong)), false)
  assert.equal(kept(line, ...mark), false)
})
test('our own frame stretched to a larger size passes, the same frame with other letters does not', () => {
  const line = small('NET CONTENTS THREE OTHER'), larger = (...rects) => {
    const image = large(...jar, ...mark, ...rects)
    return {width: 2048, height: 1536, data: stretched(image, 2048)}
  }
  assert.equal(keptIn(larger(...line), line), true)
  assert.equal(keptIn(larger(...small('HCE OALTSRYE YNCAL SLRTO')), line), false)
  assert.equal(keptIn(larger(), line), false)
})
test('a dark print on a dark product passes in a darker picture too, where it is fainter, other letters and a missing line do not', () => {
  const text = 'NET CONTENTS THREE OTHER'
  // The whole picture at a part of the light: product, mark and line alike.
  const scene = (light, line) => [[0, 0, 1280, 960, gray(200 * light)], [340, 200, 600, 600, gray(105 * light)],
    ...mark.map(([x, y, w, h]) => [x, y, w, h, gray(15 * light)]), ...line ? lettering(line, 560, 560, 2, gray(45 * light)) : []]
  const ink = [...mark.map(([x, y, w, h]) => [x, y, w, h, gray(15)]), ...lettering(text, 560, 560, 2, gray(45))]
  const passes = (light, line) => load().printInPlace(large(...scene(light, line)), {silhouette: large([340, 200, 600, 600, gray(105)]),
    reference: large([0, 0, 1280, 960, gray(200)], [340, 200, 600, 600, gray(105)]), drawn: large(...ink), withPrint: () => large(...scene(1, text))})
  for (const light of [1, .5, .3]) {
    assert.equal(passes(light, text), true, `the same at ${light}`)
    for (const wrong of ['NCT COHTCHTS TNRCC OTNCR', 'HCE OALTSRYE YNCAL SLRTO', '']) assert.equal(passes(light, wrong), false, `${wrong || 'no line'} at ${light}`)
  }
})
test('a print hardly darker than the product passes as our own frame has it, other letters and a missing line do not', () => {
  const line = text => lettering(text, 520, 540, 3, gray(210)), ink = line('NORTHLINE')
  const passes = text => load().printInPlace(large(...jar, ...line(text)), {silhouette: large([340, 200, 600, 600, gray(236)]),
    reference: large(...jar), drawn: large(...ink), withPrint: () => large(...jar, ...ink)})
  assert.equal(passes('NORTHLINE'), true)
  for (const wrong of ['SOYTHCANE', '']) assert.equal(passes(wrong), false, wrong || 'no line')
})
test('a mark with a glint across it passes as our own frame has it, a missing one does not', () => {
  // The glint is as strong as the print and lies in the blank frame too.
  const body = [[0, 0, 1280, 960, gray(200)], [340, 200, 600, 600, gray(150)], [570, 280, 20, 200, gray(255)], [670, 280, 30, 200, gray(255)]]
  const printed = large(...body, ...mark.map(([x, y, w, h]) => [x, y, w, h, gray(120)]), [570, 300, 20, 160, gray(225)], [670, 300, 30, 40, gray(225)], [670, 380, 30, 80, gray(225)])
  const passes = image => load().printInPlace(image, {silhouette: large([340, 200, 600, 600, gray(236)]), reference: large(...body),
    drawn: large(...mark.map(([x, y, w, h]) => [x, y, w, h, gray(110)])), withPrint: () => printed})
  assert.equal(passes(printed), true)
  assert.equal(passes(large(...body)), false)
})
test('a mark hardly seen in a burnt out glint passes as our own frame has it, without it or a part of it the image does not', () => {
  const body = [[0, 0, 1280, 960, gray(200)], [340, 200, 600, 600, gray(150)]], stripes = [0, 1, 2, 3, 4].map(n => [560 + 32 * n, 300, 16, 160])
  // Over the whole mark, close to its edge, and over a part of the stripes only.
  for (const [shape, [x, y, w, h]] of [[mark, [556, 296, 168, 168]], [stripes, [600, 336, 72, 88]]]) for (const left of [3, 4, 5, 11]) {
    const glint = [x, y, w, h, gray(255)], print = shape.map(([x, y, w, h]) => [x, y, w, h, gray(110)])
    const under = shape.flatMap(([a, b, c, d]) => {
      const from = Math.max(a, x), top = Math.max(b, y), width = Math.min(a + c, x + w) - from, height = Math.min(b + d, y + h) - top
      return width > 0 && height > 0 ? [[from, top, width, height, gray(255 - left)]] : []
    })
    const blank = large(...body, glint), printed = large(...body, ...print, glint, ...under), lost = large(...body, ...print, glint), grain = large(...body, ...print, glint)
    for (let i = 0; i < grain.data.length; i++) if (i % 4 < 3 && (i >> 2) * 7919 % 13 % 3 === 0) grain.data[i]--
    const passes = image => load().printInPlace(image, {silhouette: large([340, 200, 600, 600, gray(236)]), reference: blank, drawn: large(...print), withPrint: () => printed})
    for (const [name, image, right] of [['the same', printed, true], ['missing', blank, false], ['lost in the glint', lost, false], ['grain in the glint', grain, false]])
      assert.equal(passes(image), right, `${name}, ${left} levels`)
  }
})
test('a dot of ink too small to compare does not hold the image', () => {
  assert.equal(kept([[800, 600, 2, 2, gray(20)]], ...mark), true)
})

// blank: the view matches, the surface does not. view: the view matches.
// share: how much of the print's own place is drawn on. like: the most similar place elsewhere.
// clean: nothing but the print is on the product. strange: other lettering. stopped: the graphics card has.
async function examine({view, print = true, blank = false, inPlace = false, share = 1, like = 0, clean = true, strange = false, stopped = false, ...asked}) {
  const context = load()
  context.render.unavailable = () => stopped
  context.requireGraphics = () => { if (stopped) throw Error('The graphics card stopped') }
  context.matchesFraming = (image, {drawn, outline}) => outline ? view : drawn ? view && clean : blank
  context.printInPlace = (image, guide, only) => only ? share : inPlace
  context.strangeLettering = () => strange
  context.artworkInk = () => ({})
  const image = {name: 'as returned', width: 1280, height: 960, close() {}}, guide = {reference: {}, artwork: print ? {w: 1600, h: 1200} : null}
  context.printLikeness = image => image === guide.reference ? 0 : like
  const take = await context.finishTake(image, guide, () => context.takeProblem(image, guide, asked))
  return [take.check, take.picture.name, take.check && context.takeAdvice(take.check, print)]
}
test('a blank product in the right view is kept for review with the real print on it', async () => {
  assert.deepEqual(await examine({view: true, printed: false}), ['surface', 'with the print', english.tr('shoot.checkTheSurface')])
})
test('marks on a product without a print get their own hint, another view does not become one', async () => {
  for (const printed of [true, false]) {
    assert.deepEqual(await examine({view: true, print: false, printed}), ['surface', 'as returned', 'Check the product for marks that are not yours'])
    assert.deepEqual(await examine({view: false, print: false, printed}), ['view', 'as returned', english.tr('shoot.checkTheView')])
    assert.deepEqual(await examine({view: false, print: false, printed, moved: true}), ['angle', 'as returned', english.tr('shoot.checkTheNewAngle')])
    assert.deepEqual(await examine({view: true, blank: true, print: false, printed}), ['', 'as returned', ''])
  }
})
test('the real print is not put over another view, nor over a print the model drew', async () => {
  assert.deepEqual(await examine({view: false, printed: false}), ['view', 'as returned', english.tr('shoot.checkTheView')])
  for (const blank of [true, false])
    assert.deepEqual(await examine({view: true, blank, printed: true}), ['artwork', 'as returned', english.tr('shoot.checkTheArtwork')])
})
test('a requested new view is called a new angle and still waits for the person', async () => {
  assert.deepEqual(await examine({view: false, printed: true, moved: true}), ['angle', 'as returned', 'New angle · check the shape and the print'])
  assert.deepEqual(await examine({view: true, printed: true, moved: true}), ['artwork', 'as returned', english.tr('shoot.checkTheArtwork')])
})
test('a print the model left out is put back and still waits for the person', async () => {
  assert.deepEqual(await examine({view: true, printed: true, share: .05, like: .6}),
    ['missing', 'with the print', english.tr('shoot.artworkPutBack')])
})
test('a print drawn elsewhere, or other lettering, never gets the real one beside it', async () => {
  for (const drawn of [{share: .05, like: .75}, {share: .05, strange: true}, {share: .5}, {share: .05, like: .6, view: false}])
    assert.equal((await examine({view: true, printed: true, ...drawn}))[1], 'as returned', JSON.stringify(drawn))
})
test('glints do not send a print at its place to review, a second print does', async () => {
  assert.equal((await examine({view: true, printed: true, inPlace: true}))[0], '')
  assert.equal((await examine({view: true, printed: true, inPlace: true, clean: false}))[0], 'surface')
  for (const clean of [true, false])
    assert.deepEqual((await examine({view: true, printed: true, inPlace: true, clean, like: .75})).slice(0, 2), ['artwork', 'as returned'])
})
test('a product carries one print: the one the model drew at its place, otherwise the real one', async () => {
  const surface = english.tr('shoot.checkTheSurface')
  for (const [asked, answer] of [
    [{printed: true, inPlace: true}, ['', 'as returned', '']],
    [{printed: true, inPlace: true, clean: false}, ['surface', 'as returned', surface]],
    [{printed: false, blank: true}, ['', 'with the print', '']],
    [{printed: false, inPlace: true}, ['', 'with the print', '']],
    [{printed: false}, ['surface', 'with the print', surface]],
    [{printed: false, inPlace: true, clean: false}, ['surface', 'with the print', surface]],
    [{printed: true, blank: true, share: NaN}, ['', 'with the print', '']],
    [{printed: true, share: .05, like: .6}, ['missing', 'with the print', english.tr('shoot.artworkPutBack')]],
  ]) assert.deepEqual(await examine({view: true, ...asked}), answer, JSON.stringify(asked))
})
test('a print the model drew goes to review when the graphics card stopped before the comparison', async () => {
  for (const clean of [true, false])
    assert.deepEqual((await examine({view: true, printed: true, inPlace: true, clean, stopped: true})).slice(0, 2), ['artwork', 'as returned'])
})
test('a print too faint to compare does not hold a frame that is otherwise the same', async () => {
  assert.deepEqual(await examine({view: true, blank: true, printed: true, share: NaN}), ['', 'with the print', ''])
  assert.deepEqual((await examine({view: true, printed: true, share: NaN})).slice(0, 2), ['artwork', 'as returned'])
})
test('a request nobody could read may be about the print, so a missing one is not put back', async () => {
  assert.deepEqual((await examine({view: true, printed: true, unread: true, share: .05, like: .6})).slice(0, 2), ['artwork', 'as returned'])
})
test('something asked for in front of a product without a print waits for the person too', async () => {
  assert.equal((await examine({view: true, blank: true, print: false, coversFront: true}))[0], 'front')
})
test('a print the person asked to change is never put back', async () => {
  // "Remove the logo" leaves a blank product, "make the logo white" one at the same place.
  for (const answer of [{blank: true, share: .05}, {inPlace: true}, {inPlace: true, clean: false}, {share: .5}, {coversFront: true}])
    assert.deepEqual(await examine({view: true, printed: true, reprinted: true, ...answer}),
      ['print', 'as returned', english.tr('shoot.checkTheNewPrint')], JSON.stringify(answer))
  assert.equal((await examine({view: false, printed: true, reprinted: true}))[0], 'view')
  assert.equal((await examine({view: false, printed: true, reprinted: true, moved: true}))[0], 'angle')
  assert.doesNotMatch(english.tr('shoot.checkTheNewPrint'), /missing|lost|put back/)
})
