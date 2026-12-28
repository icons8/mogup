import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
// The editor sets up every part of a thing with a screen. This is the loop of the renderer itself, on the parts the models really have.
const read = name => readFileSync(new URL('../../' + name, import.meta.url), 'utf8').replaceAll('\r\n', '\n')
const cut = (text, a, b) => { const i = text.indexOf(a), j = text.indexOf(b, i); assert.ok(i >= 0 && j > i, a); return text.slice(i, j) }
const source = read('src/renderer.js'), surfaces = read('src/surfaces.js')
const {products, buildProduct, setUp, underGlass, glassSlot} = Function(`
  const rad = Math.PI / 180, tr = key => key
  ${['assets/geometry', 'assets/products', 'assets/garments', 'products', 'stickers', 'studio-finish', 'fine-paper', 'packaging-finishes', 'any-material', 'cloth-finishes', 'catalog-finishes'].map(f => read((f.startsWith('assets/') ? '' : 'src/') + f + '.js')).join('\n')}
  ${cut(surfaces, 'const formats = {', '\n}\n')}\n}
  ${cut(surfaces, 'function isDevice', '\n}\n')}\n}
  ${cut(read('src/print-finish.js'), 'function inkOnMetal', '\n')}
  ${cut(source, 'const underGlass', '\n')}
  ${cut(source, 'const isOverlay', '\n')}
  ${cut(source, 'function surfaceCoat', '\n}\n')}\n}
  ${cut(source, 'const roundGlow', '\n')}
  ${cut(source, 'const glossCurve', '\n')}
  const grain = {}, sampler = {}, masked = false, highlight = null, stock = false, polymer = false
  function setUp(o, g) {
    const worn = capWears(o) ? capItem(o) : null
    ${cut(source, 'const whole = o, bodyStock = stock', '\n  }\n  // Use the nearest facing screen')}
    return g.surfaces
  }
  return {products, buildProduct, setUp, underGlass, glassSlot}`)()
const flat = ['phone', 'laptop', 'tablet', 'web'] // drawn from a size, without a model in products.js
const screens = [...flat, ...Object.keys(products).filter(k => products[k].device || products[k].lightBox || ['badgeClip', 'badgeEvent'].includes(k))]
function parts(kind) {
  const slots = flat.includes(kind) ? [] : buildProduct(products[kind]).children.flatMap(c => [c.material].flat().flatMap(m => [m.slot, m.renderSlot])).filter(Number.isFinite)
  const mats = []
  for (const slot of [0, 1, 2, 3, ...slots]) mats[slot] ??= new Proxy({}, {get: (m, name) => (key, ...value) => { m[name + ' ' + key] = value }})
  return mats
}
const item = (kind, more) => ({kind, color: '#f0f0f0', cap: '#202020', ring: '#404040', gloss: 40, shine: 40, metal: 0, scale: 1, height: 2, layers: {}, ...more})
test('every part of every screen gets its material, with and without a casing of its own', () => {
  let cutouts = 0
  for (const kind of screens) {
    const mats = parts(kind), dress = more => setUp(item(kind, more), {mats, clear: [], molded: [], capPart: [], cap: '', surfaces: []})
    const plain = dress(), worn = dress({capLook: {surfaceFinishId: 'shell.enamel'}})
    // The overlays (5, 8, 9) have programs of their own.
    mats.forEach((m, slot) => { if (![5, 8, 9].includes(slot)) for (const all of [plain, worn]) assert.ok(all[slot] && Number.isFinite(all[slot].rough) && all[slot].tint.length === 3, `${kind}: part ${slot}`) })
    if (!mats[glassSlot]) continue
    cutouts++
    // The camera cutout is of the black under the glass, whatever the casing wears.
    assert.deepEqual(plain[glassSlot], plain[underGlass(kind)], kind)
    assert.deepEqual(worn[glassSlot], plain[glassSlot], kind)
  }
  assert.ok(cutouts >= 8, `${cutouts} screens with a camera cutout`)
})
