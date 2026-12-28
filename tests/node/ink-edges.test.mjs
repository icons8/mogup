import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
// A small logo on a long thing keeps a smooth edge: its print and the map of its ink layer have about square steps.
const read = name => readFileSync(new URL('../../' + name, import.meta.url), 'utf8').replaceAll('\r\n', '\n')
const cut = (text, a, b) => { const i = text.indexOf(a), j = text.indexOf(b, i); assert.ok(i >= 0 && j > i, a); return text.slice(i, j) }
const {products, textureSize, pressSize, inkOnMetal, setMetal} = Function(`
  const rad = Math.PI / 180, bubbleReliefActive = () => false
  ${read('assets/geometry.js')}\n${read('assets/products.js')}\n${read('src/products.js')}
  ${['fine-paper', 'packaging-finishes', 'any-material', 'catalog-finishes'].map(f => read('src/' + f + '.js')).join('\n')}
  ${cut(read('src/studio.js'), 'let inkDeviceEdge', '// Artwork coordinates are logical')}
  const printScale = () => 1, printWindow = () => ({height: 1152 * 2048 / 864})
  ${cut(read('src/print-finish.js'), 'function surfaceLayerKeys', 'function pressMap').replace(/function pressSpan[\s\S]*?\n}/, 'const pressSpan = o => o.span')}
  return {products, textureSize, pressSize, inkOnMetal, setMetal}`)()
const item = (span, thin) => ({kind: 'penMetal', span, logo: 'x', layers: {logo: {press: {v: 1, depth: .05, ...(thin && {thin})}}}})

test('a pen spends its print along its length', () => {
  const [w, h] = textureSize('penMetal', false)
  assert.ok(h / 136 > 20, `${h} rows on 136 mm`)
  assert.ok(w * h <= 1536 * 2048, 'no more memory than before')
})
test('the ink map takes more rows on a pen only, a hoodie and a wristband open as fast as before', () => {
  assert.deepEqual(pressSize(item([34.6, 136], 1)), [1024, 2048])
  assert.deepEqual(pressSize(item([220, 12], 1)), [1024, 512])
  assert.deepEqual(pressSize(item([933, 871], 1)), [1024, 512])
  assert.deepEqual(pressSize(item([257, 95], 1)), [1024, 512])
  assert.deepEqual(pressSize(item([34.6, 136])), [1024, 512], 'an emboss made by hand keeps its map')
})
test('ink on bare metal is paint, not a mirror, and only on new frames', () => {
  assert.ok(inkOnMetal({...item([1, 1], 1), metal: 100}))
  assert.ok(!inkOnMetal({...item([1, 1]), metal: 100}), 'an older project keeps its look')
  assert.ok(!inkOnMetal({...item([1, 1], 1), metal: 0}) && !inkOnMetal({...item([1, 1], 1), metal: 100, glass: true}))
})
test('on a metal book all of the print is paint, a box, other shapes and saved projects keep their look', () => {
  const kinds = [...new Set([...Object.keys(products), 'can', 'bottle', 'box', 'cup', 'book', 'poster'])]
  const paper = k => products[k] && !!(products[k].opening || products[k].material === 'paper')
  const plain = kind => ({...item([1, 1]), kind})
  const touched = kinds.filter(k => { const o = plain(k); setMetal(o, 76); return inkOnMetal(o) })
  assert.deepEqual(touched.filter(k => !paper(k)).sort(), ['book'])
  assert.deepEqual(touched.filter(paper).sort(), kinds.filter(paper).sort())
  for (const kind of kinds) assert.ok(!inkOnMetal({...plain(kind), metal: 76}), kind + ': a saved project')
  const box = {...item([1, 1], 1), kind: 'box', metal: 76}; assert.ok(inkOnMetal(box), 'raised ink on a box stays paint')
  const o = plain('book'); setMetal(o, 14); assert.ok(!inkOnMetal(o), 'Satin is not bare metal')
})

test('ink on soft plastic of a new scene is lit, so its edge shows', () => {
  const shader = read('assets/polymer.mat')
  assert.match(shader, /if\(materialParams\.glow>0\.\) printedInk=opticalInk;/)
  assert.match(shader, /m\.emissive\.rgb\+=opticalInk\*specular\*\(card-studioCard\(/, 'only the edge catches the card, the flat ink keeps its depth')
})
test('a click on Matte, Satin or Gloss keeps the print, Metal and a new color, artwork or logo paint it again', () => {
  // The whole print goes to the graphics card when this stamp changes: a third of a second on a cup.
  const finishes = Function(`${cut(read('src/app.js'), 'const finishes = [', 'function finishChoices')}return finishes`)()
  const stamp = Function('o', 'inkOnMetal', `const fontLoads = 0, stock = false, label = undefined, darkGlassInk = new Map, liveFilm = () => false, extraKeys = () => []
    ${cut(read('src/renderer.js'), 'const stamp = JSON.stringify([\n', '// Paging a stack')}return stamp`)
  const click = (name, change) => { const [, gloss, metal] = finishes.find(f => f[0] === name)
    return stamp({...item([1, 1], 1), color: '#ffffff', ink: '#000000', art: 'a', gloss, metal, ...change}, inkOnMetal) }
  const matte = click('Matte')
  assert.equal(click('Satin'), matte)
  assert.equal(click('Gloss'), matte)
  assert.notEqual(click('Metal'), matte)
  for (const change of [{art: 'b'}, {color: '#ff0000'}, {ink: '#ff0000'}, {logo: 'y'}])
    for (const name of ['Matte', 'Satin', 'Gloss', 'Metal']) assert.notEqual(click(name, change), click(name), name + JSON.stringify(change))
})
