import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import {readFileSync} from 'node:fs'
import {webcrypto} from 'node:crypto'
import english from '../../qa/english.cjs'
import '../../src/romanize.js'
import '../../src/russian-requests.js'
const code = name => readFileSync(new URL('../../' + name, import.meta.url), 'utf8')

// A generation asked for in the chat, on a graphics card that can stop at an exact moment.
// As in the browser, the page is told about it only when it asks the card.
// framing: true, false for another view, or 'marks' for the same view with marks on the product.
function bench({dieAt, framing = true, print = true, edit, rename, meanwhile, late, request = 'Generate a frame in the studio'} = {}) {
  const gpu = {dead: false, known: false}, requests = [], toasts = []
  const at = place => { if (place === dieAt) gpu.dead = true }
  const bitmap = name => ({name, width: 1280, height: 960, closed: false, close() { this.closed = true }})
  const png = Buffer.alloc(40)
  png.writeUInt32BE(0x89504e47, 0); png.writeUInt32BE(0x0d0a1a0a, 4); png.writeUInt32BE(13, 8); png.writeUInt32BE(0x49484452, 12)
  png.writeUInt32BE(1280, 16); png.writeUInt32BE(960, 20)
  const s = {name: 'Mug', w: 1280, h: 960, mode: 'studio', bg: 0, items: [{kind: 'cup', layers: {logo: {}}}]}
  const canvas = () => {
    const c = {width: 1280, height: 960, toDataURL: () => 'data:image/jpeg,guide'}
    c.getContext = () => ({canvas: c, fillRect() {}, drawImage() {}, putImageData() {}, getImageData: () => ({data: new Uint8ClampedArray(4)})})
    return c
  }
  const context = vm.createContext({
    tr: english.tr, english: english.english, inEnglish: english.inEnglish, crypto: webcrypto, Blob, Response, AbortController, DataView, Uint8Array, setTimeout, console,
    document: {visibilityState: 'visible', createElement: canvas, querySelector: () => null, addEventListener() {}}, addEventListener() {},
    Event: class {}, IntersectionObserver: class {}, HTMLElement: class {}, customElements: {define() {}}, dispatchEvent() {}, confirm: () => true,
    russianRequests: globalThis.russianRequests,
    $: () => ({}), page: 'editor', project: {}, cur: {s, history: [], undo: [], picked: -1}, obj: 0, frameVisit: 1, mcpSceneMutationStamp: 0,
    drag: null, gesture: null, angleDrag: null, modelIndex: 0, uploads: new Map(), customImages: new Map(), bgNames: [],
    connections: [{provider: 'codex', imageGeneration: true}], modelCanGenerate: () => true, current: () => s.items[0],
    copy: x => structuredClone(x), ratio: () => '4:3', layerKeys: () => print ? ['logo'] : [],
    render: {unavailable(ask) { if (ask && gpu.dead) gpu.known = true; return gpu.known }},
    requireGraphics() { if (context.render.unavailable(true)) throw Error('The graphics card stopped.') },
    paint() {}, draw() {}, redraw() {}, markDirty() {}, saveLater() {}, toastAfterUndo: text => toasts.push(text), surface: () => canvas().getContext(),
    projects: [], libraryGroups: {restores: () => false}, temporary: null, context() {}, overview() {}, overviewAfterTyping() {}, performance, thumbnails: new Map(),
    record() { context.cur.undo.push({s: structuredClone(context.cur.s), picked: context.cur.picked}) },
    async createImageBitmap(from) { if (from instanceof Blob) return bitmap('provider'); at('composite'); return bitmap(gpu.dead ? 'blank' : 'restored') },
    async fetch(path) {
      requests.push(path); at('answer')
      if (edit) context.cur.s.angle = 5
      meanwhile?.(context)
      if (late) context.Date = {now: () => Date.now() + late}
      if (rename) Object.assign(context.cur.s, {name: 'Hero', ownName: true})
      return new Response(png, {headers: {'content-type': 'image/png'}})
    },
  })
  context.window = context
  vm.runInContext(code('src/shoot.js'), context)
  vm.runInContext(code('src/dot-generation.js'), context)
  Object.assign(context, {shootProducts: () => [], shootFloating: () => false, shootKey: () => 'key',
    // The guide is on canvases that a stopped card empties, so nothing matches it any more.
    matchesFraming(image, {outline}) {
      const matches = (framing === 'marks' ? !!outline : framing) && !gpu.dead
      at('matched')
      return matches
    },
    printInPlace: () => false,
    projectedInk() { context.requireGraphics(); return canvas() }})
  context.project.frames = [context.cur]
  context.projects.push(context.project)
  const {cur} = context, before = JSON.stringify(s)
  return {context, cur, gpu, requests, toasts, uploads: context.uploads, unchanged: () => context.cur.s === s && JSON.stringify(s) === before,
    async ask(...route) {
      const id = context.mogupGeneration.authorize(request, 1, ...route.length ? route : ['app', true]), binding = {document: 'd', revision: 1, visit: 1}
      for (;;) {
        const receipt = context.mogupGeneration.step(id, binding)
        if (!receipt.pending) return {receipt: {...receipt}, again: {...context.mogupGeneration.step(id, binding)}}
        await new Promise(resolve => setTimeout(resolve))
      }
    }}
}

for (const [dieAt, moment] of [['answer', 'before the answer'], ['matched', 'after the frame matched'], ['composite', 'while the artwork is put back']])
  test('a paid image is kept for review when the graphics card stops ' + moment, async () => {
    const b = bench({dieAt}), {receipt, again} = await b.ask()
    assert.equal(b.cur.history.length, 1, 'the image is lost: ' + receipt.error)
    const [take] = b.cur.history, image = b.uploads.get(take.s.treatment.id)
    assert.equal(take.shoot.review, true)
    assert.equal(image.name, 'provider')
    assert.equal(image.closed, false)
    assert.ok(b.unchanged() && b.cur.picked === -1 && !b.cur.undo.length, 'the frame stays as it was')
    assert.deepEqual(receipt, {ok: false, error: english.tr('shoot.checkTheArtwork')})
    assert.deepEqual(b.toasts, [receipt.error], 'the person is told, whoever asked for the image')
    assert.equal(again.ok, false, 'the same request cannot start another generation')
    assert.equal(b.requests.length, 1)
  })

test('on a working card a good image is applied', async () => {
  const b = bench(), {receipt} = await b.ask()
  assert.deepEqual(receipt, {ok: true, applied: true})
  assert.equal(b.cur.history[0].shoot.review, false)
  assert.equal(b.uploads.get(b.cur.s.treatment.id).name, 'restored')
  assert.equal(b.cur.picked, 0)
  assert.equal(b.cur.undo.length, 1)
})
test('on a working card another view is kept for review and the frame stays as it was', async () => {
  const b = bench({framing: false}), {receipt, again} = await b.ask()
  assert.equal(b.cur.history.length, 1, 'the image is lost: ' + receipt.error)
  const [take] = b.cur.history, image = b.uploads.get(take.s.treatment.id)
  assert.equal(take.shoot.review, true)
  assert.match(take.label, /^Check frame · /)
  assert.equal(image.name, 'provider')
  assert.equal(image.closed, false)
  assert.ok(b.unchanged() && b.cur.picked === -1 && !b.cur.undo.length, 'the frame stays as it was')
  assert.deepEqual(receipt, {ok: false, error: english.tr('shoot.checkTheView')})
  assert.deepEqual(b.toasts, [receipt.error])
  assert.equal(again.ok, false, 'the same request cannot start another generation')
  assert.equal(b.requests.length, 1)
})
test('glints on a product do not hold the image back', async () => {
  for (const [print, key] of [[true, 'shoot.checkTheSurface'], [false, 'shoot.checkTheProduct']])
    for (const [meanwhile, name] of [[undefined, ''], [leave['another frame'], english.tr('shoot.frameUpdated', {name: 'Mug'}) + ' · ']]) {
      const b = bench({framing: 'marks', print, meanwhile}), {receipt} = await b.ask(), hint = english.tr(key)
      assert.deepEqual(receipt, {ok: true, applied: true, hint})
      assert.equal(b.cur.history[0].shoot.review, false)
      assert.doesNotMatch(b.cur.history[0].label, /^Check frame/)
      assert.equal(b.uploads.get(b.cur.s.treatment.id).name, print ? 'restored' : 'provider', 'the real print is in its place')
      assert.ok(b.cur.picked === 0 && b.cur.undo.length === 1, 'one step back')
      assert.deepEqual(b.toasts, [name + hint])
      assert.equal(b.requests.length, 1)
    }
})
test('an image with a hand asked for is kept for review without the print over it, with marks found or not', async () => {
  for (const print of [true, false]) for (const framing of ['marks', true]) {
    const b = bench({framing, print, request: 'Generate a frame with a hand holding the mug'}), {receipt, again} = await b.ask()
    const [take] = b.cur.history, image = b.uploads.get(take.s.treatment.id)
    assert.equal(b.cur.history.length, 1)
    assert.equal(take.shoot.review, true)
    assert.match(take.label, /^Check frame · /)
    assert.equal(image.name, 'provider')
    assert.equal(image.closed, false)
    assert.ok(b.unchanged() && b.cur.picked === -1 && !b.cur.undo.length, 'the frame stays as it was')
    assert.deepEqual(receipt, {ok: false, error: english.tr('shoot.checkTheFront')})
    assert.deepEqual(b.toasts, [receipt.error])
    assert.equal(again.ok, false, 'the same request cannot start another generation')
    assert.equal(b.requests.length, 1)
  }
})
test('an image for a frame changed meanwhile is not applied and waits in its variants', async () => {
  for (const framing of [true, false, 'marks']) {
    const b = bench({edit: true, framing}), {receipt} = await b.ask(), [take] = b.cur.history
    assert.equal(b.cur.history.length, 1, 'the image is lost: ' + receipt.error)
    assert.equal(b.uploads.get(take.s.treatment.id).closed, false)
    assert.equal(take.s.angle, undefined, 'the variant is the scene that was sent')
    assert.equal(b.cur.s.angle, 5)
    assert.ok(!b.cur.s.treatment && b.cur.picked === -1 && !b.cur.undo.length, 'the frame stays as it was')
    if (framing) assert.deepEqual(receipt, {ok: true, saved: english.tr('shoot.aPreviewIsReadyIn', {name: 'Mug'})})
    assert.deepEqual(b.toasts, [receipt.saved || receipt.error])
  }
})
// The person leaves the frame while the image is made.
const other = () => ({s: {name: 'Other', w: 1280, h: 960, mode: 'studio', bg: 0, items: []}, history: [], undo: [], picked: -1})
const leave = {
  'another frame': c => { const f = other(); c.project.frames.push(f); c.cur = f; c.frameVisit++ },
  'another frame and back': c => { c.frameVisit += 2 },
  'the board': c => { c.page = 'board' },
  'another project': c => { const f = other(); c.project = {frames: [f]}; c.projects.push(c.project); c.cur = f; c.frameVisit++ },
  'a hidden window': c => { c.document.visibilityState = 'hidden' },
}
for (const [place, meanwhile] of Object.entries(leave)) {
  test('the image reaches its own frame when the person goes to ' + place, async () => {
    const b = bench({meanwhile}), {receipt} = await b.ask()
    assert.deepEqual(receipt, {ok: true, applied: true})
    assert.equal(b.uploads.get(b.cur.s.treatment.id).closed, false)
    assert.ok(b.cur.history.length === 1 && b.cur.picked === 0 && b.cur.undo.length === 1, 'one step back')
    assert.equal(b.cur.undo[0].s.treatment, undefined)
    if (b.context.cur !== b.cur) assert.ok(!b.context.cur.history.length && !b.context.cur.undo.length && !b.context.cur.s.treatment)
  })
  test('a remote agent is still refused after the person goes to ' + place, async () => {
    for (const route of [['dot'], ['app']]) {
      const b = bench({meanwhile}), {receipt} = await b.ask(...route)
      assert.equal(receipt.ok, false)
      assert.equal(b.cur.history.length + b.uploads.size, 0)
    }
  })
}
test('the image of a deleted frame goes nowhere', async () => {
  const b = bench({meanwhile: c => { const f = other(); c.project.frames = [f]; c.cur = f; c.frameVisit++ }}), {receipt} = await b.ask()
  assert.deepEqual(receipt, {ok: false, error: english.tr('dotGeneration.theFrameWasDeleted')})
  assert.equal(b.cur.history.length + b.context.cur.history.length + b.uploads.size, 0)
})
test('a deleted frame that Undo can bring back gets its image', async () => {
  const b = bench({meanwhile: c => { const f = other(); c.project.frames = [f]; c.libraryGroups.restores = v => v === b.cur; c.cur = f; c.frameVisit++ }}), {receipt} = await b.ask()
  assert.deepEqual(receipt, {ok: true, applied: true})
  assert.equal(b.cur.history.length, 1)
  assert.equal(b.context.cur.history.length, 0)
})
test('an image that takes ten minutes is applied', async () => {
  assert.deepEqual((await bench({late: 600000}).ask()).receipt, {ok: true, applied: true})
})
test('the image waits for the end of a gesture', async () => {
  const b = bench({meanwhile: c => { c.drag = {}; setTimeout(() => { c.drag = null }, 60) }}), started = Date.now()
  assert.deepEqual((await b.ask()).receipt, {ok: true, applied: true})
  assert.ok(Date.now() - started >= 55)
})
test('a request canceled by the person drops the image', async () => {
  const b = bench({meanwhile: c => c.mogupGeneration.cancelLocal()})
  assert.equal((await b.ask()).receipt.ok, false)
  assert.equal(b.cur.history.length + b.uploads.size, 0)
})
test('a frame renamed while its image is made gets the image and keeps the new name', async () => {
  const b = bench({rename: true}), {receipt} = await b.ask()
  assert.deepEqual(receipt, {ok: true, applied: true})
  assert.equal(b.cur.s.name, 'Hero')
  assert.equal(b.cur.history[0].s.name, 'Hero')
})
