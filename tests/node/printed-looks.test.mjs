import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const read = name => readFileSync(new URL('../../' + name, import.meta.url), 'utf8').replaceAll('\r\n', '\n')
const flow = read('src/flow.js')
test('every business card comes on a felt designer paper, without varnish or foil', () => {
  const src = flow.match(/^const cardPaper = .*\nconst businessCards = .*$/m)[0]
  const [paper, cards] = new Function(src + '\nreturn [cardPaper, businessCards]')()
  assert.deepEqual(cards.toSorted(), ['card90', 'cardEuro', 'cardPortrait', 'cardSquare', 'cardUS'])
  assert.equal(paper.spot, 0)
  assert.equal(paper.finishMap, 'paper')
  const samples = flow.match(/^const samplePapers = \{[\s\S]*?^\}/m)[0]
  assert.doesNotMatch(samples, /card(90|Euro|Square|Portrait|US)/)
  // Singles, sets and covers all pass this one place. A saved project never does.
  assert.match(flow, /\.\.\.sets,\.\.\.covers\]\)for\(const o of scene\.items\)\{\n  startFinePaper\(o\)[\s\S]{0,320}businessCards\.includes\(o\.kind\)/)
})
test('ink stands a hair above finished things only, keeps an authored relief and stays plain ink in the panel', () => {
  const print = read('src/print-finish.js')
  const products = { mugClassic:{shape:'cup'}, capSnapback:{shape:'garment'}, boxMailer:{shape:'box',style:'mailer'}, boxPizza:{shape:'box',style:'pizza'},
    packPouch:{shape:'box',style:'pouch'}, phone17:{shape:'device'}, card90:{shape:'card'}, magazineA4:{shape:'book'}, shopFront:{shape:'sign'}, soapBar:{shape:'bar'} }
  const cut = name => print.match(new RegExp('^function ' + name + '[\\s\\S]*?^}', 'm'))[0]
  const [raise, mode, conflict] = new Function('products', cut('surfaceLayerKeys') + cut('raiseInk') + cut('inkStands') + print.match(/^const pressMode=.*$/m)[0] + '\n' +
    read('src/surface-wrap.js').match(/^function wrapPressConflict[\s\S]*?^}/m)[0] + '\nreturn [raiseInk, pressMode, wrapPressConflict]')(products)
  const item = (kind, press, keys = ['logo']) => { const o = { kind, layers:{} }; for (const k of keys) { o[k] = 'x'; o.layers[k] = press ? { press } : {} } raise(o); return o }
  for (const kind of ['can', 'mugClassic', 'capSnapback', 'boxMailer']) assert.equal(item(kind).layers.logo.press.thin, 1, kind)
  assert.equal(item('mugClassic', null, ['logo', 'print1']).layers.print1.press.thin, 1)
  for (const kind of ['packPouch', 'phone17', 'card90', 'magazineA4', 'shopFront', 'soapBar', 'book']) assert.equal(item(kind).layers.logo.press, undefined, kind)
  assert.equal(item('boxPizza', null, ['logo', 'print1']).layers.logo.press, undefined)
  const own = { v:1, depth:-.6 }
  assert.equal(item('mugClassic', own).layers.logo.press, own)
  const box = item('boxMailer')
  assert.equal(mode(box.layers.logo.press), 'off')
  assert.equal(conflict(box, 'logo'), false)
  assert.equal(conflict({ layers:{ logo:{ press:own } } }, 'logo'), true)
})
test('the notebook set keeps one bright thing: the pen', () => {
  const set = flow.slice(flow.indexOf("deskSet('Notebook set'")); const rows = set.slice(0, set.indexOf('\n])'))
  assert.deepEqual([...rows.matchAll(/tones\.(\w+)/g)].map(m => m[1]), ['cream', 'paper', 'brown', 'orange'])
})
test('the varnish reflects the softboxes on new cards only, in the editor and in the final render', () => {
  const pick = read('src/packaging-finishes.js')
  const run = new Function('paperFinishEligible', 'finePaperEligible', 'paperFinishPresets',
    pick.match(/^function clearPaperFinish.*$/m)[0] + pick.match(/^function selectPaperFinish[\s\S]*?^}/m)[0] + '\nreturn selectPaperFinish')(() => true, () => true, { paperCoated:{}, paperSatin:{} })
  const card = { kind:'card90' }
  run(card, 'paperCoated'); assert.equal(card.coatBand, true)
  const finish = read('src/studio-finish.js')
  const glare = new Function('products', 'paperFinishRecipe', 'rad', 'glazedSign', 'glossyBadge', 'screenGlare', finish.match(/^const varnished=.*$/m)[0] + '\n' + finish.match(/^const glareTurn=.*$/m)[0] + '\n' +
    finish.match(/^function glareFrame[\s\S]*?^}/m)[0] + '\n' + finish.match(/^function softboxGlare[\s\S]*?^}/m)[0] + '\nreturn softboxGlare')({ card90:{} }, () => ({}), Math.PI / 180, () => false, () => false, () => false)
  const lamp = { fresh:true, axis:[0, .5, .8], mirror:[0, .5, .8] }
  assert.equal(glare(card, lamp).length, 4)
  assert.equal(glare(card, { ...lamp, fresh:false }), null)
  assert.equal(glare({ kind:'card90', paperFinishId:'paperCoated' }, lamp), null)
  run(card, 'paperSatin'); assert.equal('coatBand' in card, false)
  assert.equal(glare(card, lamp), null)
  assert.match(read('./assets/print.mat'), /name: glare,/)
  assert.match(read('src/final.js'), /surfaces\[0\]\.glare=glare/)
  assert.match(read('./pilot/cycles.py'), /white=glare\(tree,m\['glare'\]/)
})
test('some of the paper samples carry one ready finish, foil lies on a light paper, and the foil pack is loaded at the start', () => {
  const papers = new Function(flow.match(/^const samplePapers = \{[\s\S]*?^\}/m)[0] + '\nreturn samplePapers')()
  const ready = read('src/packaging-finishes.js') + read('src/catalog-finishes.js')
  for (const id of new Set(Object.values(papers))) assert.match(ready, new RegExp(`\\b${id}\\b`))
  assert.equal(Object.values(papers).filter(id => id === 'paperCoated').length, 4)
  // Ink on metal paper stays ink in Cycles, on new frames only.
  assert.match(read('src/final.js'), /if\(rig\.fresh && paperFinishEligible\(o\) && catalogRecipe\(o\) && !holoRecipe\(o\)\).*film=\[0,420,0,1\]/)
  for (const [kind, id] of Object.entries(papers)) if (id === 'chrome') assert.match(flow, new RegExp(`\\b${kind}:tones\\.(sand|paper)`))
  assert.match(read('src/editing.js'), /prepareSamples\(\), loadCatalogPack\(\)/)
})
