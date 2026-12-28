// The film of a bag gives no shadow to what is behind it. A frosted bottle does, as in the projects saved before.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const read = f => readFileSync(new URL('../../'+f, import.meta.url), 'utf8').replaceAll('\r\n', '\n')
const {T, products, models, screenShadow} = Function('window', [
  ...['assets/geometry.js', 'assets/garments.js', 'assets/products.js', 'src/products.js'].map(read),
  // A panel of 1 by 1 for every thing: only the choice of what shades is checked here.
  'const models = [], formats = new Proxy({}, {get: () => [0, 1, 1, .1]}), shadowSoftness = () => 50',
  read('src/studio.js').match(/^const plusDarker = .*$/m)[0],
  read('src/renderer.js').match(/ {2}function screenShadow\([\s\S]*?\n {2}}/)[0],
  'return {T, products, models, screenShadow}',
].join('\n'))(globalThis)

function shade(kind) {
  const values = {}
  const thing = (name, z) => {
    const model = new T.Group()
    model.name = name
    model.position.z = z
    model.gpu = {mats: [{setFloat2Parameter: (key, value) => { values[key] = value }, setFloat3Parameter() {}}]}
    model.updateMatrixWorld()
    return model
  }
  const behind = thing('sheetA4', -.5)
  models.splice(0, models.length, thing(kind, 0), behind)
  screenShadow(behind, {})
  return values.occlusion[0]
}

test('a bottle with a strainer shades what is behind it, as a sheet does', () => {
  assert.ok(products.flaskStrainer.frost)
  assert.ok(shade('flaskStrainer') > .1)
  assert.equal(shade('flaskStrainer'), shade('sheetA4'))
})
test('a bag of film does not', () => {
  for (const kind of ['bagSlider', 'bagCosmetic']) assert.equal(shade(kind), 0, kind)
})
