import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import {readFileSync} from 'node:fs'
import english from '../../qa/english.cjs'

// The panel makes images while a dialog is open, so the first good one waits. Time is moved by hand.
// checks: what takeProblem says about each image in turn, '' is a good one.
async function waiting(checks) {
  const answers = [...checks], clock = {now: 1e6}
  let tick, busy = true, sent = 0, said, ended = false
  const canvas = () => ({width: 1280, height: 960})
  const s = {name: 'Mug', w: 1280, h: 960, mode: 'studio', bg: 0, items: [{kind: 'cup', layers: {}}]}
  const cur = {s, idea: 'Morning', takeCount: checks.length, history: [], undo: [], redo: [], picked: -1, selected: 0}
  const status = {textContent: ''}
  const context = vm.createContext({
    tr: english.tr, english: english.english, crypto, console, setTimeout, performance,
    Date: {now: () => clock.now}, setInterval: f => { tick = f; return 1 }, clearInterval() {},
    document: {activeElement: null, addEventListener() {}, querySelector: q => busy && q.includes('dialog') ? {} : null,
      querySelectorAll: q => q === '.shootProgress' ? [status] : []},
    addEventListener() {}, dispatchEvent() {}, Event: class {}, IntersectionObserver: class {}, HTMLElement: class {}, customElements: {define() {}},
    $: q => q === '#referenceFiles' ? {} : null, page: 'editor', panel: 'item', cur, project: {frames: [cur]}, projects: [], obj: 0, part: 0, selected: null, brief: null, photoStyles: [],
    drag: null, gesture: null, angleDrag: null, uploads: new Map(), customImages: new Map(), bgNames: [],
    connections: [{provider: 'codex', model: 'gpt', imageGeneration: true}], modelIndex: 0,
    copy: x => structuredClone(x), ratio: () => '4:3', isOrtho: () => false, layerKeys: () => [], esc: x => x,
    render: {unavailable: () => false}, requireGraphics() {}, createImageBitmap: async () => canvas(), fontsReady: async () => {},
    draw() {}, redraw() {}, head() {}, context() {}, inspector() {}, conversation() {}, saveLater() {}, markDirty() {}, toast() {}, toastAfterUndo: text => { said = text },
    fetch: async path => path === '/shoot/plan' ? {ok: true, json: async () => ({direction: 'Studio'})} : (sent++, {ok: true, blob: async () => ({})}),
  })
  context.window = context
  vm.runInContext(readFileSync(new URL('../../src/shoot.js', import.meta.url), 'utf8'), context)
  Object.assign(context, {modelCanGenerate: () => true, usingCodex: () => true,
    shootSettings: () => ({}), shootKey: () => 'key', roleModel: () => 'gpt', thumb: () => '',
    frameGuide: () => ({jpeg: 'guide'}), shootSubject: () => 'a mug', shootProducts: () => [],
    finishTake: async image => ({check: answers.shift(), picture: image}), takeAdvice: () => 'advice'})
  vm.runInContext("writerId = 'gpt'", context)
  const done = context.shootFrame().finally(() => { ended = true })
  while (cur.history.length < checks.length) {
    assert.ok(!ended, 'the generation ended early: ' + said)
    await new Promise(resolve => setTimeout(resolve))
  }
  const seen = []
  for (const seconds of [1, 20, 600]) { clock.now += seconds * 1000; tick(); seen.push(status.textContent) }
  const landed = !!cur.s.treatment
  busy = false
  await done
  return {seen, landed, after: !!cur.s.treatment, sent}
}

const percent = text => +text.match(/≈(\d+)%/)[1]

test('the estimate stays below 100 % while a finished image waits for the person', async () => {
  const {seen, landed, after} = await waiting([''])
  assert.deepEqual([landed, after], [false, true], 'the image waits, then goes into its frame')
  assert.ok(seen.every(text => percent(text) < 100), seen.join(' | '))
})
test('the last of several images is still the last one while it waits', async () => {
  const {seen, landed, after, sent} = await waiting(['camera', 'camera', ''])
  assert.deepEqual([landed, after, sent], [false, true, 3])
  assert.ok(seen.every(text => percent(text) < 100 && text.includes(' 3/3 ')), seen.join(' | '))
})
