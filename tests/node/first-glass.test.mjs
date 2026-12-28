import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
// Shaders are built in the background. Until then the other cards are drawn, and a card never waits for a build.
const read = name => readFileSync(new URL('../../' + name, import.meta.url), 'utf8').replaceAll('\r\n', '\n')
const cut = (text, a, b) => text.slice(text.indexOf(a), text.indexOf(b, text.indexOf(a)))
const big = '#version 300 es\nuniform highp sampler2D light_iblDFG;\nuniform mediump samplerCube light_iblSpecular;\nlayout(std140) uniform FrameUniforms { vec4 a; };\n' + '//'.padEnd(12000, '-')
const small = '#version 300 es\nvoid main(){}'

function fakeContext(parallel = true) {
  const gl = { ACTIVE_UNIFORMS: 5, SAMPLER_2D: 6, INVALID_INDEX: -1, SIGNALED: 1, built: false, caught: 1, log: [],
    deleteSync() {}, fenceSync: () => ({}), getSyncParameter: () => gl.caught,
    getExtension: () => parallel ? { COMPLETION_STATUS_KHR: 7 } : null, flush() {},
    shaderSource(s, text) { s.text = text },
    getProgramParameter: (p, what) => what === 7 ? gl.built : (gl.log.push('status'), what === 5 ? 2 : true),
    getActiveUniform: (p, i) => ({ name: ['light_iblDFG', 'light_iblSpecular'][i], size: 1 }),
    getUniformBlockIndex: (p, name) => (gl.log.push('block'), name === 'FrameUniforms' ? 3 : -1),
    getUniformLocation: (p, name) => (gl.log.push('location'), { real: name }) }
  for (const name of ['attachShader', 'linkProgram', 'deleteProgram', 'detachShader', 'useProgram', 'uniformBlockBinding', 'uniform1i', 'drawElements'])
    gl[name] = (...a) => { gl.log.push([name, ...a.filter(x => typeof x !== 'object' || x?.real).map(x => x?.real || x)].join(' ')) }
  return gl
}
const make = Function('gl', cut(read('src/renderer.js'), 'function backgroundPrograms', 'async function initialize') + '\nreturn backgroundPrograms(gl)')
// What Filament does: the build, the first draw, and any draw after it.
function build(gl, text) {
  const p = { name: text.length }, s = {}
  gl.shaderSource(s, text)
  gl.attachShader(p, s)
  gl.linkProgram(p)
  p.first = () => {
    gl.getProgramParameter(p, 1)
    gl.detachShader(p, s)
    const block = gl.getUniformBlockIndex(p, 'FrameUniforms')
    if (block !== -1) gl.uniformBlockBinding(p, block, 9)
    assert.equal(gl.getUniformBlockIndex(p, 'BonesUniforms'), -1)
    gl.useProgram(p)
    const names = Array.from({ length: gl.getProgramParameter(p, 5) }, (_, i) => gl.getActiveUniform(p, i).name)
    assert.deepEqual(names, ['light_iblDFG', 'light_iblSpecular'])
    names.forEach((name, i) => gl.uniform1i(gl.getUniformLocation(p, name), i + 4))
  }
  p.draw = () => { gl.useProgram(p); gl.drawElements(4) }
  return p
}
const ready = ['detachShader', 'uniformBlockBinding 3 9', 'uniform1i light_iblDFG 4', 'uniform1i light_iblSpecular 5']

test('a trial draw leaves out the program being built and gives it everything once it is ready', () => {
  const gl = fakeContext(), attempt = make(gl), p = build(gl, big)
  gl.log.length = 0
  const done = attempt(() => { p.first(); p.draw() })
  assert.deepEqual(gl.log, [])
  assert.equal(done(), false)
  gl.built = true
  gl.caught = 0
  assert.equal(done(), false)
  gl.caught = 1
  assert.equal(done(), true)
  assert.equal(attempt(p.draw), undefined)
  for (const call of ready) assert.ok(gl.log.includes(call), call)
  assert.equal(gl.log.at(-1), 'drawElements 4')
  gl.log.length = 0
  p.draw()
  assert.deepEqual(gl.log, ['drawElements 4'])
})

test('a program ready in the middle of a trial draw stays out of it to the end', () => {
  const gl = fakeContext(), attempt = make(gl), p = build(gl, big)
  gl.log.length = 0
  const done = attempt(() => { p.first(); gl.built = true; p.draw() })
  assert.deepEqual(gl.log, [])
  assert.equal(done(), true)
})

test('any other draw is whole: it waits for the program', () => {
  const gl = fakeContext(), attempt = make(gl), p = build(gl, big)
  attempt(p.first)
  gl.log.length = 0
  p.draw()
  for (const call of ready) assert.ok(gl.log.includes(call), call)
  assert.equal(gl.log.at(-1), 'drawElements 4')
})

test('small programs and a browser without background building draw as before', () => {
  const gl = fakeContext(), attempt = make(gl), p = build(gl, small)
  assert.equal(attempt(p.draw), undefined)
  assert.equal(gl.log.at(-1), 'drawElements 4')
  const old = fakeContext(false), whole = make(old), q = build(old, big)
  assert.equal(whole(q.draw), undefined)
  assert.equal(old.log.at(-1), 'drawElements 4')
})

test('a card whose shaders are being built lets the others go first', () => {
  const later = [], drawn = [], timers = []
  let built = false, seen
  const cards = [0, 1, 2, 3].map(i => ({ dataset: { preview: i } }))
  const shelf = { isConnected: true, querySelectorAll: () => cards }
  const flow = Function('requestAnimationFrame', 'cancelAnimationFrame', 'setTimeout', 'clearTimeout', 'addEventListener', 'IntersectionObserver', 'render', 'dlg', 'page', 'samples', 'paint', 'document', `
    ${cut(read('src/flow.js'), 'let shelfObserver', 'function shelfImage')}
    return loadShelf`)(
    f => later.push(f), () => {}, (f, ms) => timers.push([f, ms]), () => {}, () => {},
    class { constructor(f) { seen = f } observe() {} unobserve() {} disconnect() {} },
    { attempt() {} }, { open: false }, 'projects', [], () => {}, {})
  flow({ querySelector: () => shelf }, cards.map((_, i) => () => {
    if (i % 2 === 0 && !built) return () => built
    drawn.push(i)
    return 'picture ' + i
  }))
  seen(cards.map(target => ({ target, isIntersecting: true })))
  const run = () => { while (later.length) later.shift()() }
  run()
  assert.deepEqual(drawn, [1, 3])
  assert.equal(cards[0].src, undefined)
  timers.shift()[0]()
  run()
  assert.deepEqual(drawn, [1, 3])
  built = true
  timers.shift()[0]()
  run()
  assert.deepEqual(drawn, [1, 3, 0, 2])
  assert.deepEqual(cards.map(c => c.src), [0, 1, 2, 3].map(i => 'picture ' + i))
})
