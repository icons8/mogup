import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import {readFileSync} from 'node:fs'
import {webcrypto} from 'node:crypto'
import english from './qa/english.cjs'
const code = name => readFileSync(new URL(name, import.meta.url), 'utf8')

// A generation asked for in the chat, on a graphics card that can stop at an exact moment.
// As in the browser, the page is told about it only when it asks the card.
function bench({dieAt, framing = true, edit} = {}) {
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
    tr: english.tr, crypto: webcrypto, Blob, Response, AbortController, DataView, Uint8Array, setTimeout, console,
    document: {visibilityState: 'visible', createElement: canvas, addEventListener() {}}, addEventListener() {},
    Event: class {}, IntersectionObserver: class {}, HTMLElement: class {}, customElements: {define() {}}, dispatchEvent() {}, confirm: () => true,
    russianRequests: {includes: () => false, mogupImageProvider: () => false},
    $: () => ({}), page: 'editor', project: {}, cur: {s, history: [], undo: [], picked: -1}, obj: 0, frameVisit: 1, mcpSceneMutationStamp: 0,
    drag: null, gesture: null, angleDrag: null, modelIndex: 0, uploads: new Map(), customImages: new Map(), bgNames: [],
    connections: [{provider: 'codex', imageGeneration: true}], modelCanGenerate: () => true, current: () => s.items[0],
    copy: x => structuredClone(x), ratio: () => '4:3', layerKeys: () => ['logo'],
    render: {unavailable(ask) { if (ask && gpu.dead) gpu.known = true; return gpu.known }},
    requireGraphics() { if (context.render.unavailable(true)) throw Error('The graphics card stopped.') },
    paint() {}, draw() {}, redraw() {}, markDirty() {}, toast: text => toasts.push(text), surface: () => canvas().getContext(),
    record() { context.cur.undo.push(structuredClone(context.cur.s)) },
    async createImageBitmap(from) { if (from instanceof Blob) return bitmap('provider'); at('composite'); return bitmap(gpu.dead ? 'blank' : 'restored') },
    async fetch(path) {
      requests.push(path); at('answer')
      if (edit) context.cur.s.angle = 5
      return new Response(png, {headers: {'content-type': 'image/png'}})
    },
  })
  context.window = context
  vm.runInContext(code('shoot.js'), context)
  vm.runInContext(code('dot-generation.js'), context)
  Object.assign(context, {shootProducts: () => [], shootFloating: () => false, shootKey: () => 'key',
    // The guide is on canvases that a stopped card empties, so nothing matches it any more.
    matchesFraming() {
      const matches = framing && !gpu.dead
      at('matched')
      return matches
    },
    projectedInk() { context.requireGraphics(); return canvas() }})
  const {cur} = context, before = JSON.stringify(s)
  return {cur, gpu, requests, toasts, uploads: context.uploads, unchanged: () => context.cur.s === s && JSON.stringify(s) === before,
    async ask() {
      const id = context.mogupGeneration.authorize('Generate a frame in the studio', 1), binding = {document: 'd', revision: 1, visit: 1}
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
test('on a working card another view is refused, and so is an image for a changed frame', async () => {
  const view = bench({framing: false})
  assert.equal((await view.ask()).receipt.error, 'FRAMING_NOT_PRESERVED')
  const changed = bench({edit: true})
  assert.equal((await changed.ask()).receipt.ok, false)
  for (const b of [view, changed]) assert.equal(b.cur.history.length + b.uploads.size, 0)
})
