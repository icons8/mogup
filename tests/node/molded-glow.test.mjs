import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const read = name => readFileSync(new URL('../../' + name, import.meta.url), 'utf8')
const renderer = read('src/renderer.js'), polymer = read('./assets/polymer.mat')
const body = name => { const from = renderer.indexOf(`  function ${name}(`); return renderer.slice(from, renderer.indexOf('\n  }\n', from) + 4) }

// A 40 x 20 x 40 block, its sides halved the way the editor does it.
function block(w = 40, h = 20, d = 40) {
  const positions = [], normals = [], uvs = [], indices = []
  for (const [a, b, c, size] of [[0, 1, 2, [w, h, d]], [1, 2, 0, [h, d, w]], [2, 0, 1, [d, w, h]]]) for (const side of [-1, 1]) {
    const n = positions.length / 3
    for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const p = [0, 0, 0], q = [0, 0, 0]
      p[a] = u * size[0] / 2; p[b] = v * size[1] / 2; p[c] = side * size[2] / 2; q[c] = side
      positions.push(...p); normals.push(...q); uvs.push(0, 0)
    }
    indices.push(...(side > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]).map(i => n + i))
  }
  const groups = [[0, indices.length, 3]]
  new Function('softPart', body('refineMolded') + 'return refineMolded')(() => true)('soapBar', positions, normals, uvs, indices, groups)
  assert.equal(groups[0][1], indices.length)
  const loss = new Function(body('formGlow') + 'return formGlow')()(positions, normals, indices)(positions, normals, indices)
  return (x, y, z) => {
    let best = 0, far = Infinity
    for (let i = 0; i < positions.length / 3; i++) { const s = Math.hypot(positions[3 * i] - x, positions[3 * i + 1] - y, positions[3 * i + 2] - z); if (s < far) { far = s; best = i } }
    return loss[best]
  }
}
test('light leaves a molded body at its corners and edges, not in the middle of a side', () => {
  const glow = block(), middle = glow(0, 10, 0), edge = glow(20, 10, 0), corner = glow(20, 10, 20)
  assert.ok(middle < .1, `middle ${middle}`)
  assert.ok(edge > middle + .4, `edge ${edge}`)
  assert.ok(corner >= edge, `corner ${corner}`)
})
test('light also comes through the round sides of a soft body, and both renders get the same numbers', () => {
  // The exposure dims an emission with alpha 1 to nothing: the light of the sides was in the shader and not in the picture.
  assert.match(polymer, /if\(wide>0\.\)\{[\s\S]*?m\.emissive\.a\),0\.\);\s*m\.emissive\.rgb\+=wide\*rounded/)
  const round = new Function(renderer.match(/^  const roundGlow = .*$/m)[0] + '\nreturn roundGlow')()
  assert.deepEqual(Object.keys(round).sort(), ['ampouleRibs', 'balmStick', 'creamJar', 'lollipop', 'pumpBottle', 'wristband'])
  for (const wide of Object.values(round)) assert.ok(wide > -1 && wide < 1 && wide !== 0)
  assert.match(renderer, /setFloatParameter\('glow',glow\)/)
  assert.match(renderer, /o\.polyGlow&&\{glow,thin:/)
  // A saved project has no polyGlow: its number is 0 and the render gets none.
  assert.match(renderer, /const glow=o\.polyGlow\?1\+\(roundGlow\[o\.kind\]\|\|0\):0/)
})
test('the final render keeps the depth of a soft body under a half clear mark and takes the extra lamp off its color', () => {
  const cycles = read('./pilot/cycles.py')
  assert.match(cycles, /bare=1\.-Term\(tree,tex\.outputs\['Alpha'\]\)/)
  assert.match(cycles, /\(\(shade-printed\)\*bare\+printed\)/)
  assert.match(cycles, /for key in lamp_keys:/)
})
test('the shader reads the rim the way the engine stores it: every second coordinate is flipped', () => {
  assert.match(polymer, /1\.-getUV1\(\)\.y/)
})
test('every soft plastic of the library asks for the soft material, the ribbed vial and the keyrings too', () => {
  const flow = read('src/flow.js'), pilots = read('src/pilot-scenes.js')
  assert.match(flow, /\n  choosePolymer\(o\)\n/)
  assert.doesNotMatch(flow, /if \(p\.polymer\) choosePolymer/)
  assert.match(pilots, /products\.ampouleRibs=\{[^\n]*polymer:2/)
  assert.match(pilots, /finish==='ribs'\) \{[\s\S]*?choosePolymer\(o\)\n  \}/)
})
test('a pale round body stays one even color, in the editor and in the render', () => {
  assert.match(polymer, /rich=.*smoothstep\(\.15,\.5,/)
  assert.match(read('./pilot/cycles.py'), /rich=min\(1\.,max\(0\.,\(1-min\(tone\)\/peak-\.15\)\/\.35\)\)/)
})
test('in the render a cream print on soft plastic stays cream under the lamp, a half clear or dark one keeps its look', () => {
  const cycles = read('./pilot/cycles.py')
  assert.match(cycles, /pale=Term\(tree,tex\.outputs\['Alpha'\]\)\.op\('POWER',8\.\)\*Term\(tree,tex\.outputs\['Color'\]\)\.dot\(/)
  assert.match(cycles, /printed=1\.\+\(dim\*GLOW_INK-1\.\)\*pale/)
})
test('the artwork of a neck strap gets as many rows as columns per unit of cloth, within the same pixel budget', () => {
  const stickers = read('src/stickers.js'), cut = name => stickers.match(new RegExp(`function ${name}\\([\\s\\S]*?\\n}`))[0]
  const ctx = {translate() {}, scale(x, y) { this.sx = x; this.sy = y }}
  const print = new Function('ctx', `const surface = (w, h) => Object.assign(ctx, {w, h}), textureSize = () => [1536, 864], inkDeviceEdge = Infinity
    const inkSize = (size, k) => size.map(v => Math.floor(v * k)), finishProof = () => {}
    ${cut('stickerWidth')}\n${cut('stickerPrint')}\nreturn stickerPrint`)(ctx)
  const o = {scale: 1, height: 1}
  print(o, [], {w: 20, h: 70, rows: [[], []]}, false)
  assert.ok(Math.abs(ctx.sx / ctx.sy - 1) < .01 && ctx.h > 1800, [ctx.w, ctx.h].join())
  assert.ok(ctx.w * ctx.h <= 1536 * 864 * 1.01)
  print(o, [], {w: 20, h: 12}, false)
  assert.deepEqual([ctx.w, ctx.h], [1536, 864])
})
