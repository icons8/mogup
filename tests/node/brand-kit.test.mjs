// The roles of pictures in a brand kit: only a picture without a role is the logo.
import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import {readFileSync} from 'node:fs'
const read = name => readFileSync(new URL('../../' + name, import.meta.url), 'utf8')
function app() {
  const uploads = new Map(), brandKits = []
  const context = vm.createContext({
    formerColors: new Set(),
    uploads, brandKits, T: {}, copy: v => JSON.parse(JSON.stringify(v)), tr: key => key, english: key => key, esc: v => String(v), icon: () => '', ico: () => '', assetThumb: id => 'thumb:' + id,
    markDirty() {}, redraw() {}, dlg: {open: false}, printFonts: [], brandFont: () => '', extraKeys: o => Object.keys(o.layers).filter(k => k !== 'logo'),
    layerKeys: o => Object.keys(o.layers), isMogupMark: id => id === 'mogup', placeKeys: ['x', 'y', 'sx', 'sy'], isDevice: () => false, dimensions: () => [100, 100],
    samples: [], sets: [], variants: [], clearSampleText() {}, surface: () => ({drawImage() {}, getImageData: () => ({data: new Uint8ClampedArray(2304)})}), console,
    brandImageId(entry) {
      if (!uploads.has(entry.uploadId)) { entry.uploadId = 'asset' + uploads.size; uploads.set(entry.uploadId, entry.img) }
      return entry.uploadId
    },
  })
  vm.runInContext(read('src/kit-apply.js') + '\n' + read('src/brand-kits.js') + '\n;Object.assign(globalThis,{kitBrand,kitLogo,kitRole,kitTiles,kitAction,addKitPicture,applyBrand,kitFaceCard,open:k=>{kitPage=k}})', context)
  return context
}
const picture = name => ({img: {name}, name, thumb: 'thumb:' + name})
const kit = (...entries) => ({id: 'kit', title: 'Northline', entries, colors: []})
const frame = (logo = 'mogup', brandSlot = true) => {
  const s = {ground: '#ffffff', items: [{kind: 'cup', color: '#ffffff', logo, brandSlot, layers: {logo: {x: 0, y: 0, sx: 1, sy: 1}}}]}
  return {s, history: [{s: JSON.parse(JSON.stringify(s))}], picked: 0, selected: 0}
}
const journal = {set: (o, key, value) => { o[key] = value }}
const names = k => k.entries.map(e => e.name + (e.role ? ':' + e.role : ''))
const put = (a, k, list) => { for (const [name, role] of list) a.addKitPicture(k, picture(name), role) }

test('a pattern alone is not a logo and leaves the products as they are', () => {
  const a = app(), k = kit(), f = frame()
  put(a, k, [['waves', 'graphic']])
  a.brandKits.push(k)
  const brand = a.kitBrand(k)
  assert.equal(brand.mark, null)
  assert.equal(brand.assets.length, 1)
  assert.equal(a.applyBrand([f], brand, () => ({}), journal).kept, 1)
  assert.equal(f.s.items[0].logo, 'mogup')
  // The pattern stays in a small tile beside the cover and never stands in for the logo.
  const [cover, sides] = a.kitFaceCard(k).split('<span class="kitSides">')
  assert(!cover.includes('<img') && sides.includes('<img'))
})
test('an answer of the model that is not a list of materials is explained in words', async () => {
  const source = read('src/brand-import.js'), from = source.indexOf('async function readBrandPages'), to = source.indexOf('\nfunction reviewBrand')
  const answer = text => Function('tr', 'languageName', 'postAgent', 'hexRGB', 'cropBrand', source.slice(from, to) + '\nreturn readBrandPages')(
    key => key, () => 'English', async () => text, (...rgb) => rgb.join(), () => null)([], {})
  for (const text of ['I looked at the pages.', '', 'null', '7', '{"assets":{"page":1}}', '{"colors":"red"}'])
    await assert.rejects(answer(text), {message: 'brandImport.theModelGaveNoList'}, text)
  assert.deepEqual(await answer('```json\n{"colors":[[1,2,3]],"fonts":{"heading":"Inter"}}\n```'), {entries: [], colors: ['1,2,3'], fonts: {heading: 'Inter'}})
})
test('a logo added after a pattern is the logo', () => {
  const a = app(), k = kit(), f = frame()
  put(a, k, [['waves', 'graphic'], ['sign', 'symbol'], ['main', ''], ['dropped', '']])
  a.brandKits.push(k)
  assert.deepEqual(names(k), ['main', 'waves:graphic', 'sign:symbol', 'dropped:graphic'])
  const brand = a.kitBrand(k)
  assert.equal(a.uploads.get(brand.mark).name, 'main')
  assert.equal(brand.assets[0], brand.mark)
  a.applyBrand([f], brand, () => ({}), journal)
  assert.equal(f.s.items[0].logo, brand.mark)
})
test('a kit made before roles keeps its first picture as the logo', () => {
  const a = app(), k = kit(picture('old'), picture('second')), html = a.kitTiles(k)
  assert.equal(a.uploads.get(a.kitBrand(k).mark).name, 'old')
  assert(html.includes('thumb:old') && html.includes('data-kit-entry="1"') && !html.includes('data-kit-entry="0"'))
})
test('a symbol and a second logo have one place each', () => {
  const a = app(), k = kit()
  put(a, k, [['one', 'symbol'], ['two', 'symbol'], ['alt', 'secondary'], ['a', 'graphic'], ['b', 'graphic']])
  assert.deepEqual(names(k), ['two:symbol', 'alt:secondary', 'a:graphic', 'b:graphic'])
  assert(a.kitTiles(k).includes('kitLogo"')) // still a place for the logo
})
test('the star makes a graphic the logo, and the earlier logo stays in the kit', () => {
  const a = app(), k = kit()
  put(a, k, [['main', ''], ['waves', 'graphic']])
  a.brandKits.push(k)
  a.open(k)
  a.kitAction('kitMain', 1)
  assert.deepEqual(names(k), ['waves', 'main'])
  assert.equal(a.uploads.get(a.kitBrand(k).mark).name, 'waves')
})
test('a pattern put on a product by hand stays there when a kit goes on', () => {
  const a = app(), k = kit(), other = kit(picture('other'))
  put(a, k, [['main', ''], ['waves', 'graphic'], ['sign', 'symbol']])
  a.brandKits.push(k, other)
  const {assets: [main, waves, sign], mark} = a.kitBrand(k), p = {mark: main, brandAssets: [main, waves, sign]}
  const list = [frame(main), frame(waves, false), frame(sign, false)]
  a.applyBrand(list, a.kitBrand(k), () => p, journal)
  assert.deepEqual(list.map(f => f.s.items[0].logo), [mark, waves, sign])
  // The symbol belongs to the brand that leaves, the pattern is a picture of its own.
  const next = a.kitBrand(other)
  a.applyBrand(list, next, () => p, journal)
  assert.deepEqual(list.map(f => f.s.items[0].logo), [next.mark, waves, next.mark])
})
