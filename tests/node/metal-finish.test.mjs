import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
// Metal shows on every model that has its slider, and a project saved with a metal number that never showed keeps its look.
const read = name => readFileSync(new URL('../../' + name, import.meta.url), 'utf8').replaceAll('\r\n', '\n')
const cut = (text, a, b) => { const i = text.indexOf(a), j = text.indexOf(b, i); assert.ok(i >= 0 && j > i, a); return text.slice(i, j) }
const code = `
  const rad = Math.PI / 180, clearTextile = () => {}, clearPaperFinish = () => {}
  ${read('assets/geometry.js')}\n${read('assets/products.js')}\n${read('src/products.js')}
  const printedCarrier = () => false, printScale = () => 1
  ${cut(read('src/packaging-finishes.js'), 'const metalSleeps', '// Printable coated stock')}
  ${cut(read('src/any-material.js'), 'function permitsBaseMetal', '\n')}
  function resetShellFinish(o) { delete o.foil }
  // The line of the renderer that gives a surface its metal.
  const shown = (o, j = 0) => { const spec = products[o.kind], part = j === 1 ? 1 : 0, surface = {}
    ${cut(read('src/renderer.js'), 'surface.metal = ', '\n')}
    return surface.metal }
  return {products, permitsBaseMetal, setMetal, shown, metalOf, capFields, setCap, capMetal, baseFinish, foilCubeLevels}`
const {products, permitsBaseMetal, setMetal, shown, metalOf, capFields, setCap, baseFinish, foilCubeLevels} = Function(code)()
const kinds = ['can', 'bottle', 'box', 'cup', 'book', 'poster', ...Object.keys(products)]

test('Metal changes the body of every model that shows the slider', () => {
  for (const kind of kinds) {
    const o = {kind, gloss: 40, metal: 0, color: '#006048'}
    if (!permitsBaseMetal(o)) { assert.ok(products[kind].device || products[kind].lightBox, kind); continue }
    setMetal(o, 0); const none = shown(o)
    setMetal(o, 62); const some = shown(o)
    setMetal(o, 100)
    assert.ok(none < .01 && some > .6 && some < .65 && shown(o) === 1, kind + ' ' + [none, some, shown(o)])
  }
})
test('a saved project keeps its look until Metal is touched', () => {
  for (const kind of ['packPouch', 'cardBusiness', 'poster'].filter(k => products[k])) {
    const o = {kind, gloss: 40, metal: 62}
    assert.equal(shown(o), 0, kind)
    assert.equal(metalOf(o), 0, 'the slider says what is seen')
  }
  for (const kind of ['can', 'bottle', 'box']) assert.equal(shown({kind, metal: 62}), .62, kind + ' was metal before')
})
test('the cap has a metal of its own, and only after it is asked for', () => {
  const o = {kind: 'dropperRound', metal: 0, gloss: 40, shine: 40}, before = shown(o, 1)
  assert.equal(capFields(o).metal, Math.round(before * 100))
  setCap(o, 'metal', 100)
  assert.equal(shown(o, 1), 1)
  assert.equal(shown(o, 0), 0, 'the body stays')
})
test('Satin stays paint, the Metal tile is foil', () => {
  const o = {kind: 'packPouch'}
  baseFinish(o, 55, 14); assert.ok(!o.foil)
  baseFinish(o, 80, 100); assert.ok(o.foil && shown(o) === 1)
})
test('the light on foil keeps the hue of the paint at any metal', () => {
  const tint = [0, .117, .065]
  for (const metal of [.2, .62, 1]) {
    const face = foilCubeLevels(tint, metal, .1)[1].slice(0, 3), seen = [...face].map((v, k) => v * (1 + (tint[k] - 1) * metal))
    assert.ok(seen[1] > seen[0] * 2 && seen[1] > seen[2], `green at ${metal}: ${seen}`)
  }
})
