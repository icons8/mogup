import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import english from '../../qa/english.cjs'
const read = name => readFileSync(new URL('../../' + name, import.meta.url), 'utf8')
const load = globals => Function(...Object.keys(globals), read('src/export.js') + '\nreturn {exportLimit, exportSize, enlarged, claimCanvas, pngSize}')(...Object.values(globals))
const {exportLimit, exportSize, pngSize} = load({tr: english.tr})

test('the largest file follows memory, the renderer and the graphics card', () => {
  assert.equal(exportLimit(false, 16, 16384), 8192)
  assert.equal(exportLimit(false, undefined, 16384), 8192)
  assert.equal(exportLimit(false, 4, 16384), 4096)
  assert.equal(exportLimit(false, 16, 4096), 4096)
  assert.equal(exportLimit(true, 16, 16384), 4096)
})
test('the long side is exact and the other one keeps the proportions', () => {
  assert.deepEqual(exportSize({w: 1080, h: 1350}, 0), {w: 1080, h: 1350})
  assert.deepEqual(exportSize({w: 1080, h: 1350}, 8192), {w: 6554, h: 8192})
  assert.deepEqual(exportSize({w: 3000, h: 1999}, 8192), {w: 8192, h: 5459})
  assert.deepEqual(exportSize({w: 3000, h: 3000}, 4096), {w: 4096, h: 4096})
  for (let w = 240; w <= 3000; w += 97) for (let h = 240; h <= 3000; h += 89) {
    const size = exportSize({w, h}, 7001)
    assert.equal(Math.max(size.w, size.h), 7001)
  }
})
test('an enlarged frame keeps its objects and its generated picture, the scene stays as it was', () => {
  const shootKey = ({treatment, ...scene}) => JSON.stringify(scene)
  const {enlarged} = load({tr: english.tr, shootKey, activeTreatment: s => s.treatment?.key === shootKey(s) ? s.treatment : null})
  const shot = {w: 300, h: 200, items: [{kind: 'box'}]}
  shot.treatment = {id: 'a', mix: 100, key: shootKey(shot)}
  const before = JSON.stringify(shot), big = enlarged(shot, {w: 6000, h: 4000})
  assert.equal(big.items, shot.items)
  assert.equal(big.treatment.key, shootKey(big))
  assert.equal(JSON.stringify(shot), before)
  assert.equal(enlarged(shot, {w: 300, h: 200}), shot)
})
test('a canvas the browser could not hold stops the frame with a clear message', () => {
  const canvas = alpha => ({getContext: () => ({fillRect() {}, clearRect() {}, getImageData: () => ({data: [0, 0, 0, alpha]})})})
  const {claimCanvas} = load({tr: english.tr})
  claimCanvas(canvas(255), 8192, 8192)
  assert.throws(() => claimCanvas(canvas(0), 8192, 8192), /Not enough memory/)
})
test('the size of a PNG is read from the file itself', async () => {
  const head = Buffer.alloc(33)
  head.writeUInt32BE(8192, 16)
  head.writeUInt32BE(5459, 20)
  assert.deepEqual(await pngSize(new Blob([head])), {w: 8192, h: 5459})
})
test('the margin of a tile follows ambient occlusion within a limit of tiles, and in a close-up the radius shrinks', () => {
  const studio = read('src/studio.js'), start = studio.indexOf('function exportTiles')
  assert.notEqual(start, -1, 'the margin does not follow the size of the picture')
  const exportTiles = Function(studio.slice(start, studio.indexOf('function exportSubject')) + '\nreturn exportTiles')()
  // An ordinary frame keeps its tiles and its shading.
  for (const [w, h] of [[4096, 4096], [4096, 3072], [2400, 3000]]) for (const reach of [0, 230, 306])
    assert.deepEqual(exportTiles(w, h, reach), {tile: 1320, pad: 128, occlusion: 1})
  assert.deepEqual(exportTiles(4096, 4096, 310), {tile: 1068, pad: 256, occlusion: 1})
  assert.deepEqual(exportTiles(8192, 8192, 612), {tile: 1068, pad: 256, occlusion: 1})
  for (const [edge, usual, many] of [[4096, 320, 16], [8192, 640, 64]]) for (const reach of [0, 100, 360, 480, 612, 1200, 5000]) {
    const {tile, pad, occlusion} = exportTiles(edge, edge, reach), where = `reach ${reach} at ${edge} px`
    assert.ok(pad >= 128 && pad <= 256, `margin ${pad}, ${where}`)
    assert.ok(Math.abs(reach * occlusion - Math.min(reach, usual)) < 1e-6 && pad * 2.5 >= Math.min(reach, usual), `share ${occlusion}, ${where}`)
    const megapixels = (2 * (tile + 2 * pad)) ** 2 / 1e6, tiles = Math.ceil(edge / tile) ** 2
    assert.ok(tiles <= many && megapixels < 10, `${tiles} tiles of ${megapixels} MP, ${where}`)
  }
})
test('an export gives ambient occlusion its usual radius back, even after a failure', () => {
  const studio = read('src/studio.js')
  const source = studio.slice(studio.indexOf('function exportTiles'), studio.indexOf('// Project short sections of the handle'))
  const context = new Proxy({canvas: {}, getImageData: () => ({data: []})}, {get: (o, k) => o[k] ?? (() => ({addColorStop() {}})), set: () => true})
  for (const fails of [false, true]) {
    let share = 1
    const drawn = []
    const render = {canvas: {}, draw() {}, occlusionReach: () => 2000, finish() {}, scaleOcclusion(value) { share = value }}
    const sample = () => { drawn.push(share); if (fails) throw new Error('graphics lost') }
    const exportSubject = Function('render', 'camera', 'drawExportSample', 'surface', 'claimCanvas', 'reflectedLight',
      'let previousExport\n' + source + '\nreturn exportSubject')(render, {setViewOffset() {}, updateProjectionMatrix() {}}, sample, () => context, () => {}, () => null)
    const run = () => exportSubject({px: 0, py: 0, items: []}, 4096, 4096, true, false)
    if (fails) assert.throws(run, /graphics lost/)
    else run()
    assert.ok(drawn.length && drawn.every(value => value === drawn[0] && value < 1), 'tiles of one frame differ in radius')
    assert.equal(share, 1)
  }
})
test('a large export waits for a slow graphics card after every part and for a fast one now and then', () => {
  const studio = read('src/studio.js')
  const source = studio.slice(studio.indexOf('function exportTiles'), studio.indexOf('// Project short sections of the handle'))
  const context = new Proxy({canvas: {}, getImageData: () => ({data: []})}, {get: (o, k) => o[k] ?? (() => ({addColorStop() {}})), set: () => true})
  // cost: milliseconds the card needs for part i. The clock moves only while the page waits for the card.
  const parts = (edge, cost, supersample = true) => {
    let clock = 0, line = 0, longest = 0, drawn = 0
    const waits = []
    const render = {canvas: {}, draw() {}, occlusionReach: () => 0, scaleOcclusion() {}, finish() { waits.push(drawn); clock += line; line = 0 }}
    const sample = () => { line += cost(drawn++); longest = Math.max(longest, line) }
    const exportSubject = Function('render', 'camera', 'drawExportSample', 'surface', 'claimCanvas', 'reflectedLight', 'performance',
      'let previousExport\n' + source + '\nreturn exportSubject')(render, {setViewOffset() {}, updateProjectionMatrix() {}}, sample, () => context, () => {}, () => null, {now: () => clock})
    exportSubject({px: 0, py: 0, items: []}, edge, edge, supersample, false)
    return {drawn, waits, longest}
  }
  for (const [edge, count] of [[4096, 16], [8192, 49]]) {
    const every = Array.from({length: count}, (_, i) => i + 1)
    assert.deepEqual(parts(edge, () => 2000).waits, every, `a slow card at ${edge} px`)
    const fast = parts(edge, () => 20)
    assert.equal(fast.drawn, count)
    // The speed is known only after the first part, then eight parts go together.
    assert.deepEqual(fast.waits, every.filter(n => n % 8 === 1), `a fast card at ${edge} px`)
    assert.ok(parts(edge, () => 0).waits.length > 1, 'a clock that stands still')
  }
  // Light parts first, then parts 10 times heavier: the line stays far below the 15 seconds of Chromium,
  // and after one slow answer every part is waited for again.
  for (const light of [20, 60, 100, 240]) {
    const {waits, longest} = parts(8192, i => i < 20 ? light : light * 10)
    assert.ok(longest <= 5000, `${longest} ms in line after parts of ${light} ms`)
    if (light >= 60) assert.deepEqual(waits.filter(n => n > 28), Array.from({length: 21}, (_, i) => i + 29), `parts of ${light * 10} ms`)
  }
  // A picture drawn whole is read right after that, so it needs no wait of its own.
  assert.deepEqual(parts(1000, () => 2000).waits, [])
  assert.deepEqual(parts(4096, () => 2000, false).waits, [])
})
test('the wait for the graphics card reads the drawn picture and leaves Filament its framebuffer', () => {
  const renderer = read('src/renderer.js'), start = renderer.indexOf('    finish() {')
  assert.notEqual(start, -1, 'nothing waits for the graphics card')
  let bound = 'of Filament'
  const reads = []
  const gl = {READ_FRAMEBUFFER: 1, READ_FRAMEBUFFER_BINDING: 2, getParameter: () => bound, bindFramebuffer(_, buffer) { bound = buffer },
    readPixels(x, y, w, h) { reads.push([bound, w, h]) }}
  Function('gl', 'return {' + renderer.slice(start, renderer.indexOf('\n    },', start)) + '}}')(gl).finish()
  assert.deepEqual(reads, [[null, 1, 1]])
  assert.equal(bound, 'of Filament')
})
