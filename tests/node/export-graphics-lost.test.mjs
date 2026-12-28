import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import english from '../../qa/english.cjs'
const source = readFileSync(new URL('../../src/export.js', import.meta.url), 'utf8')

// The export window on a graphics card that can die at an exact moment. As in the browser,
// blank canvases still give files of the right size, and the page is told only later.
function bench({names = ['One'], rt = false, dieAt, request, zipPart = 2e9, blender = {}}) {
  const gpu = {dead: false}, downloads = [], painted = [], known = new Map()
  const at = (place, name) => { if (dieAt?.[0] === place && dieAt[1] === name) gpu.dead = true }
  const element = () => ({hidden: false, textContent: '', value: '', dataset: {}, validity: {}, classList: {toggle() {}},
    setAttribute() {}, scrollIntoView() {}, isConnected: true, querySelector: find, querySelectorAll: () => []})
  function find(selector) {
    if (!known.has(selector)) known.set(selector, element())
    return known.get(selector)
  }
  const boxes = names.map(() => ({checked: true, scrollIntoView() {}}))
  find('#export').querySelectorAll = selector => selector === '.export-list input' ? boxes :
    selector === '.exportPixels' ? names.map(element) : []
  find('#exportRT').checked = rt
  const png = (canvas, picture) => {
    const head = Buffer.alloc(40)
    head.writeUInt32BE(canvas.width, 16)
    head.writeUInt32BE(canvas.height, 20)
    return new Blob([head, picture], {type: 'image/png'})
  }
  const document = {createElement(tag) {
    if (tag === 'a') return {click() { downloads.push({name: this.download, blob: this.href}) }}
    const canvas = {width: 0, height: 0, picture: '', getContext: () => ({
      fillRect() {}, clearRect() {}, drawImage: img => { canvas.picture = img.picture },
      getImageData: () => ({data: [0, 0, 0, canvas.blanked ? 0 : 255]})}),
    toBlob(done, type) {
      at('beforeBlob', canvas.shot)
      canvas.blanked = gpu.dead
      const blob = new Blob([png(canvas, gpu.dead ? 'blank' : canvas.picture)], {type})
      at('afterBlob', canvas.shot)
      setTimeout(() => done(blob))
    }}
    return canvas
  }}
  const list = names.map(name => ({s: {name, w: 400, h: 300, bg: 1, items: []}}))
  const globals = {
    tr: english.tr, page: 'editor', boardShown: () => false, project: {name: 'Series'}, frames: () => list, cur: list[0], stopRT() {},
    motionBefore: () => null, motionAfter() {},
    thumb: () => '', esc: s => s, modal() {}, $: find, dlg: {open: true, addEventListener() {}, close() {}}, rtMode: null,
    draftBeforeRender: async () => { painted.push('draft') },
    inkDeviceEdge: 16384, document, models: [], uploads: new Map(), requireWrapExport() {}, activeTreatment: () => null,
    fontJobs: () => [], fontsReady: async () => {}, sceneFontNotes: () => [],
    cyclesMaterialFallbacks: () => [], materialFallbackText: () => '', draw() {}, previousExport: null, shadowPlate: null,
    URL: {createObjectURL: blob => blob, revokeObjectURL() {}}, console: {error() {}}, setTimeout: (f) => setImmediate(f),
    render: {unavailable: ask => !!ask && gpu.dead},
    paint(shot, canvas) {
      at('beforePaint', shot.name)
      painted.push(shot.name)
      canvas.shot = shot.name
      canvas.picture = gpu.dead ? 'blank' : 'picture of ' + shot.name
    },
    surface: () => ({canvas: document.createElement('canvas')}),
    createImageBitmap: async () => ({width: 400, height: 300, picture: 'cycles', close() {}}),
    blenderMissing: async () => { await blender.wait; return !!blender.missing }, blenderLink: () => '',
    addEventListener: (_, back) => { blender.back = back }, removeEventListener() {},
    finalScene: shot => ({shot}),
    async renderCycles({shot}) {
      at('duringCycles', shot.name)
      if (blender.gone) throw Error('No Blender', {cause: 'blender'})
      return {png: {picture: shot, bytes: Buffer.from(await png({width: shot.w, height: shot.h}, 'cycles').arrayBuffer())}}
    },
    Uint8Array: Object.assign(function (...a) { return new Uint8Array(...a) }, {fromBase64: x => x.bytes}),
  }
  const {exportShot, downloadDone} = Function(...Object.keys(globals), source.replace('const zipPart = 2e9', 'const zipPart = ' + zipPart) +'\nreturn {exportShot, downloadDone}')(...Object.values(globals))
  const status = () => find('[role=status]').textContent
  const pick = name => find('#export').onclick({target: {closest: s => s === '[data-export]' ? {dataset: {export: name}} : null}})
  return {downloads, painted, status, start: find('[data-export=start]'), rt: on => { find('#exportRT').checked = on; find('#export').onchange() },
    link: () => !find('#exportBlender').hidden, restart: () => !find('#exportRestart').hidden, downloadDone, pick, run: format => {
    if (request) return exportShot(request)
    exportShot()
    if (format) pick(format)
    return pick('start')
  }}
}
const stopped = /graphics card stopped/i

for (const place of ['beforePaint', 'beforeBlob', 'afterBlob']) {
  test('graphics lost ' + place + ': no file, and the window says why', async () => {
    const b = bench({dieAt: [place, 'One']})
    await b.run()
    assert.deepEqual(b.downloads, [])
    assert.match(b.status(), stopped)
    assert.doesNotMatch(b.status(), /File ready/)
    assert.equal(b.restart(), true)
  })
  test('graphics lost ' + place + ': the agent gets an error, never a file name', async () => {
    const b = bench({dieAt: [place, 'One'], request: {format: 'png'}})
    await assert.rejects(async () => b.run(), stopped)
    assert.deepEqual(b.downloads, [])
  })
  test('graphics lost ' + place + ' in a series: finished frames stay, the rest is named and not rendered', async () => {
    const b = bench({names: ['One', 'Two', 'Three'], dieAt: [place, 'Two']})
    await b.run()
    assert.equal(b.downloads.length, 1)
    const zip = await b.downloads[0].blob.text()
    assert.match(zip, /picture of One/)
    assert.doesNotMatch(zip, /blank|picture of T/)
    assert.deepEqual(b.painted, ['draft', 'One', 'Two'])
    assert.match(b.status(), /Not saved: Two, Three\. .*graphics card stopped/i)
  })
}
test('a healthy export saves the picture', async () => {
  const b = bench({})
  await b.run()
  assert.match(await b.downloads[0].blob.text(), /picture of One/)
  // The person may cancel the save dialog or pick another folder: the window knows neither.
  assert.equal(b.status(), 'File ready · One.png')
  assert.equal(b.restart(), false)
})
test('the app tells whether the file was saved or canceled in the save dialog', async () => {
  const b = bench({})
  await b.run()
  const [first] = b.downloads
  b.downloadDone(first.blob, false)
  assert.equal(b.status(), 'Not saved · One.png')
  await b.run()
  assert.equal(b.status(), 'File ready · One.png')
  // An answer about the canceled file must not touch the next one.
  b.downloadDone(first.blob, false)
  assert.equal(b.status(), 'File ready · One.png')
  b.downloadDone(b.downloads[1].blob, true)
  assert.equal(b.status(), 'Saved · One.png')
})
test('one canceled ZIP of a series is named next to the saved one', async () => {
  const b = bench({names: ['One', 'Two'], zipPart: 100})
  await b.run()
  assert.equal(b.downloads.length, 2)
  b.downloadDone(b.downloads[1].blob, false)
  assert.equal(b.status(), 'File ready · Series - 1.zip · Not saved · Series - 2.zip')
  b.downloadDone(b.downloads[0].blob, true)
  assert.equal(b.status(), 'Saved · Series - 1.zip · Not saved · Series - 2.zip')
})
test('a late answer does not replace what the window says after another choice', async () => {
  const b = bench({})
  await b.run()
  b.pick('jpg')
  b.downloadDone(b.downloads[0].blob, true)
  assert.equal(b.status(), 'One.jpg')
})
test('a ray traced JPG is saved only while its own canvas still has the picture', async () => {
  const good = bench({rt: true})
  await good.run('jpg')
  assert.match(await good.downloads[0].blob.text(), /cycles/)
  const blank = bench({rt: true, dieAt: ['beforeBlob', undefined]})
  await blank.run('jpg')
  assert.equal(blank.downloads.length, 0)
  assert.equal(blank.status(), english.tr('export.graphicsStopped'))
})
test('a ray traced PNG that Cycles finished is saved even if the graphics card stopped meanwhile', async () => {
  const b = bench({rt: true, dieAt: ['duringCycles', 'One']})
  await b.run()
  assert.match(await b.downloads[0].blob.text(), /cycles/)
})
test('without Blender Download is off with ray tracing, and the window says why', async () => {
  for (const names of [['One'], ['One', 'Two']]) {
    const blender = {missing: true}, b = bench({names, rt: true, blender}), reason = english.tr('export.rayTracingNeedsBlender')
    const file = names[1] ? 'Series.zip' : 'One.png', look = () => new Promise(setImmediate)
    // Pressed before the answer came: the same reason, not a silent end.
    blender.gone = true
    await b.run()
    assert.deepEqual([b.start.disabled, b.status(), b.link(), b.downloads.length], [true, reason, true, 0])
    b.rt(false)
    await look()
    assert.deepEqual([b.start.disabled, b.status(), b.link()], [false, file, false])
    b.rt(true)
    await look()
    assert.deepEqual([b.start.disabled, b.status()], [true, reason])
    // The person has installed it and comes back to the window.
    blender.missing = blender.gone = false
    await blender.back()
    assert.deepEqual([b.start.disabled, b.status(), b.link()], [false, file, false])
  }
})
test('a late answer about Blender leaves the result of an ordinary export', async () => {
  let answer
  const blender = {missing: true, wait: new Promise(done => { answer = done })}, b = bench({rt: true, blender})
  const run = b.run()
  await run
  b.rt(false)
  await b.pick('start')
  answer()
  await new Promise(setImmediate)
  b.downloadDone(b.downloads.at(-1).blob, false)
  assert.equal(b.status(), 'Not saved · One.png')
})
