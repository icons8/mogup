import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
// The glossy faces of a new project reflect white softboxes that stand at its light. An old project keeps its film, its band and its street posters.
const read = name => readFileSync(new URL('../../' + name, import.meta.url), 'utf8').replaceAll('\r\n', '\n')
const cut = (text, a, b) => text.slice(text.indexOf(a), text.indexOf(b, text.indexOf(a)))
const {products, buildProduct, glossyScreen, screenGloss: glossOf, screenGlare, softboxGlare, glareFrame} = Function(`
  const rad = Math.PI / 180, paperFinishRecipe = o => o.paperFinishId
  ${read('assets/geometry.js')}\n${read('assets/products.js')}\n${read('src/products.js')}
  ${cut(read('src/studio-finish.js'), 'const varnished=', '// Project both edges')}
  return {products, buildProduct, glossyScreen, screenGloss, screenGlare, softboxGlare, glareFrame}`)()
const screenGloss = (kind, rig, glare) => glossOf({kind, ...(glare != null && {glare})}, rig)
const rig = {fresh: false, axis: [.5, .6, .62], width: .65, softness: .4, key: 1, color: [1, .9, .8]}
// A light of a new project, by its azimuth and height in degrees.
const lamp = (azimuth, height) => {
  const [a, h] = [azimuth, height].map(x => x * Math.PI / 180), axis = [Math.sin(a) * Math.cos(h), Math.sin(h), Math.cos(a) * Math.cos(h)]
  return {...rig, fresh: true, axis, mirror: axis}
}
const lamps = [[50, 19], [-19, 29], [-74, 43], [-47, 39]].map(a => lamp(...a)), fresh = lamps[1]
const devices = Object.keys(products).filter(k => ['phone', 'tablet', 'laptop', 'monitor', 'watch'].includes(products[k].device)), badges = ['badgeClip', 'badgeEvent']
const laptops = Object.keys(products).filter(k => products[k].device === 'laptop'), posters = ['cityLight', 'pillar']

// The shader and the formula of the render run here as they are written, on plain numbers and vectors.
const each = f => (...a) => {
  const n = Math.max(...a.map(x => x.length || 1))
  return n > 1 ? Array.from({length: n}, (_, i) => f(...a.map(x => x.length ? x[i] : x))) : f(...a)
}
const add = each((a, b) => a + b), sub = each((a, b) => a - b), mul = each((a, b) => a * b), div = each((a, b) => a / b)
const dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0), unit = v => mul(v, 1 / Math.hypot(...v))
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const reflect = (i, n) => sub(i, mul(n, 2 * dot(n, i))), clamp = each((x, a, b) => Math.min(b, Math.max(a, x)))
const smoothstep = each((a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t) })
const mix = (a, b, t) => add(a, mul(sub(b, a), t)), fract = x => x - Math.floor(x), vec = (...a) => a.flat()
const glsl = {vec2: vec, vec3: vec, vec4: vec, dot, cross, reflect, clamp, mix, fract, smoothstep, normalize: unit, sign: Math.sign, atan: Math.atan2,
  asin: Math.asin, abs: Math.abs, min: Math.min, max: Math.max, pow: Math.pow, mat3: () => 1}
const terms = {MAXIMUM: Math.max, MINIMUM: Math.min, POWER: Math.pow, SQRT: Math.sqrt, ABSOLUTE: Math.abs, ARCTAN2: Math.atan2, ARCSINE: Math.asin, REFLECT: reflect,
  SINE: Math.sin, COSINE: Math.cos, FLOOR: Math.floor, DIVIDE: (a, b) => a / b, GREATER_THAN: (a, b) => +(a > b)}
const methods = {xyz: a => a, op:(a, name, ...b) => terms[name](a, ...b), step: (x, a, b) => smoothstep(a, b, x), mix, dot, unit, fract, vec: (_, ...a) => a}
function evaluate(text, names) {
  const t = text.match(/'[^']*'|\d+\.?\d*|\.\d+|[A-Za-z_]\w*|[^\s\w]/g)
  let i = 0
  const list = end => { const v = []; while (t[i] !== end) { v.push(sum()); if (t[i] === ',') i++ } i++; return v }
  const tail = () => {
    const k = t[i++]
    let v
    if (k === '-') return mul(tail(), -1)
    if (k === '(') { v = list(')'); if (v.length === 1) v = v[0] }
    else if (/^\.?\d/.test(k)) v = Number(k)
    else if (k[0] === "'") v = k.slice(1, -1)
    else { assert(k in names, `${k} in ${text}`); v = names[k] }
    for (;;) {
      if (t[i] === '(') { i++; v = v(...list(')')) }
      else if (t[i] === '[') { i++; v = v[list(']')[0]] }
      else if (t[i] === '.') {
        const name = t[i + 1], from = v
        i += 2
        if (typeof from === 'object' && !Array.isArray(from)) v = from[name]
        else if (t[i] === '(') v = (...a) => methods[name](from, ...a)
        else { v = [...name].map(c => from['xyzw rgba'.indexOf(c) % 5]); if (v.length === 1) v = v[0] }
      } else return v
    }
  }
  const product = () => { let v = tail(); while (t[i] === '*' || t[i] === '/') v = t[i++] === '*' ? mul(v, tail()) : div(v, tail()); return v }
  const sum = () => { let v = product(); while (t[i] === '+' || t[i] === '-') v = t[i++] === '+' ? add(v, product()) : sub(v, product()); return v }
  const v = sum()
  assert.equal(i, t.length, text)
  return v
}
// The body of a shader function: declarations, `+=`, a chain of `if` and a `return`.
function shade(body, names) {
  let skip = 0, chosen = false
  for (const line of body.replace(/\/\/.*/g, '').replace(/([{}])/g, ';$1;').split(';').map(x => x.trim()).filter(Boolean)) {
    if (line === '{') { if (skip) skip++; continue }
    if (line === '}') { if (skip) skip--; if (skip === 1) skip = 0; continue }
    if (skip || line === 'prepareMaterial(m)') continue
    const test = line.replace(/\((.*) < (.*)\)$/, '($2 > $1)').match(/^(else )?if \((.*) > (.*)\)$/)
    if (test) {
      const yes = !(test[1] && chosen) && evaluate(test[2], names) > evaluate(test[3], names)
      chosen = yes || !!test[1] && chosen
      skip = yes ? 0 : 1
      continue
    }
    if (line.startsWith('return ')) return evaluate(line.slice(7), names)
    for (const part of line.replace(/^(highp )?\w+ (?=\w+ = )/, '').split(/, (?=\w+ = )/)) {
      const [, name, more, value] = part.match(/^([\w.]+) (\+?)= (.*)$/s), found = evaluate(value, names)
      names[name] = more ? add(names[name], found) : found
    }
  }
  return names['m.baseColor']
}
const mat = read('assets/display.mat'), py = read('pilot/cycles.py')
const inside = name => { const from = mat.indexOf('{\n', mat.indexOf(name)) + 2; return mat.slice(from, mat.indexOf('\n  }\n', from)) }
const material = inside('void material('), softboxes = inside('float softboxes(')
// How soft the edge of the band is, as the render asks for it.
const soft = (half => [half, half + Number(py.match(/\(half,half\+(\.\d+)\),place,slide\)/)[1])])(screenGloss('phone17', rig, true).place[1])
// The uniforms are set by the very lines of renderer.js.
const uniforms = [...cut(read('src/renderer.js'), 'const gloss=screenGloss(o,rig), m=', 'const boxes=').matchAll(/Float4Parameter\('(panel|light)',(.*)\)\n/g)]
// Both look at a pane 1.6 wide and 1 high from `angle` degrees.
function rays([u, v], angle) {
  const a = angle * Math.PI / 180
  return [[6 * Math.sin(a), 1.2, 6 * Math.cos(a)], [(u - .5) * 1.6, v - .5, 0]]
}
// What the glass adds at `uv`: light, and how much it covers.
function editor(kind, uv, angle, light = rig, glare) {
  const [eye, p] = rays(uv, angle), gloss = screenGloss(kind, light, glare), materialParams = {}
  for (const [, name, value] of uniforms) materialParams[name] = Function('gloss', 'glossyBadge', 'o', 'rig', 'glossyScreen', 'return ' + value)(gloss, k => badges.includes(k), {kind, glare}, light, glossyScreen)
  const names = {...glsl, vec4: (...a) => a.length === 1 && !a[0].length ? Array(4).fill(a[0]) : vec(...a), materialParams,
    // Filament turns v over.
    getUV0: () => [uv[0], 1 - uv[1]], getWorldPosition: () => p, getWorldCameraPosition: () => eye, getUserWorldFromWorldMatrix: () => 1,
    dFdx: v => v.length === 2 ? [1, 0] : [1.6, 0, 0], dFdy: v => v.length === 2 ? [0, 1] : [0, 1, 0]}
  names.softboxes = r => shade(softboxes, {...names, r})
  return shade(material, names)
}
function cycles(kind, uv, angle) {
  const [from, p] = rays(uv, angle), eye = unit(sub(from, p)), n = [0, 0, 1], m = screenGloss(kind, rig, true), band = !!m.streak
  const names = {m, eye, n, u: uv[0], v: uv[1], across: [1, 0, 0], aspect: m.streak, inner: m.place?.[1], outer: m.place?.[1] + soft[1] - soft[0], place: m.place?.[0], slide: m.place?.[2], tree: 0, tuple: x => x,
    Term: (_, x) => x, node: () => ({outputs: {'Is Camera Ray': 1}}), toward: {outputs: [m.panel?.[0]]}}
  if (!band) { [names.x, names.y, names.z] = reflect(mul(eye, -1), n); [names.key, names.density, names.w, names.b] = m.panel }
  const formula = /^    (turn|u|wide|slim|fresnel|shine|d|band)=((?!node)[^;\n]*)$/gm
  for (const [, name, value] of (band ? cut(py, 'def streak', 'return shine') : cut(py, 'def screen_gloss', 'clear,light,both')).matchAll(formula)) names[name] = evaluate(value, names)
  return band ? Array(4).fill(names.shine) : [...mul(m.light, names.shine), names.shine * .5]
}
const pane = []
for (let v = .05; v < 1; v += .1) for (let u = .025; u < 1; u += .05) pane.push([u, v])
const most = c => Math.max(...c.slice(0, 3)), share = (all, f) => all.filter(f).length / all.length

// The softboxes of a new project. The shader is plain enough to run as JavaScript, one color channel at a time.
const {glareBand, glareShare} = Function('dot', 'smoothstep', 'mix',
  `const {atan2: atan, asin, abs, min, max, pow, sqrt, floor, cos, sin} = Math, clamp = (x, a, b) => min(b, max(a, x)), step = (a, x) => +(x >= a), fract = x => x - floor(x), float = x => x
  ${read('assets/glare.glsl').replace(/\/\/.*/g, '').replace(/^  (?:float|vec3) (\w+)\((.*?)\) \{/gm, (_, name, given) => `function ${name}(${given.replace(/(highp )?(float|vec[34]) /g, '')}) {`)
    .replace(/\b(const )?(highp )?(float|vec3|int) (?=\w+ = )/g, 'let ').replace(/vec3\(/g, '(')}
  return {glareBand, glareShare}`)(dot, smoothstep, mix)
const point = ([x, y, z, w]) => Object.assign([x, y, z], {x, y, z, w})
// The render builds the same out of nodes: its lines run here as they are written.
const glarePy = cut(py, 'def glare(tree,m,ink)', 'def border_glare'), edgePy = glarePy.match(/def edge\(d,wide,soft\): return (.*)/)[1]
const placePy = cut(py, 'def glare_place', 'def glare(tree,m,ink)').match(/    return (turn-.*)/)[1]
function python(lines, names) {
  for (let i = 0; i < lines.length; i++) {
    const text = lines[i].replace(/#.*/, ''), depth = text.search(/\S/), loop = text.match(/^ *for (\w+) in (.*):$/)
    if (depth < 0) continue
    if (loop) {
      let end = i + 1
      while (end < lines.length && lines[end].search(/\S/) > depth) end++
      for (const x of evaluate(loop[2], names)) { names[loop[1]] = x; python(lines.slice(i + 1, end), names) }
      i = end - 1
    } else for (const part of text.trim().split(';')) {
      const [, to, value] = part.match(/^([\w,]+)=(.*)$/) || [, '', part], found = evaluate(`(${value})`, names), keys = to.split(',')
      if (to) keys.forEach((k, j) => { names[k] = keys.length > 1 ? found[j] : found })
    }
  }
}
function render(o, light, ray, n, ink) {
  const m = glareFrame(o, light), [x, y, z] = m.from, turn = Math.atan2(x, z), body = glarePy.slice(glarePy.indexOf('    def build('))
  const [from, over] = m.sign ? [turn, 0] : evaluate(`(${placePy})`, {m, x, y, z, turn, math: {asin: Math.asin, hypot: Math.hypot}, max: Math.max, min: Math.min, abs: Math.abs})
  const names = {m, ray, normal: n, ink, turn: from, over, share: []}, out = []
  names.edge = (d, wide, soft) => evaluate(edgePy, {d, wide, soft})
  const [start, poster, ring, end] = ['x,y,z=ray', '        if sign:\n', '        else:\n', '        shine=shine.op('].map(x => { assert(body.includes(x), x); return body.indexOf(x) })
  python(body.slice(start, poster).split('\n'), names)
  python((m.sign ? body.slice(poster, ring) : body.slice(ring, end)).split('\n').slice(1), names)
  python(body.slice(end, body.indexOf('        share=[]')).split('\n'), names)
  names.share = {append: x => out.push(x)}
  python(cut(body, '        for c in ink', '        return').split('\n'), names)
  return out
}
// The ray that a pane turned by `yaw` sends on from a camera at `angle`, and how strong the softboxes are in it.
function mirrored(uv, angle, yaw = 0) {
  const [eye, p] = rays(uv, angle), a = yaw * Math.PI / 180, n = [Math.sin(a), 0, Math.cos(a)]
  return [reflect(unit(sub([p[0] * n[2], p[1], -p[0] * n[0]], eye)), n), n]
}
const strength = (o, light, uv, angle, yaw) => glareBand(...[...mirrored(uv, angle, yaw), softboxGlare(o, light)].map(point))
// What the eye sees of a light after the grade of a new project.
const graded = c => c < .08 ? 6.25 * c * c : c - .04, eyeOf = x => { const c = graded(x); return c <= .0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - .055 }

test('white covers under 30 percent of any color at the brightest place and nothing beside the softboxes', () => {
  for (let c = 0; c < 1; c += .01) {
    const a = glareShare(c, 1), part = (eyeOf(c + (1.04 - c) * a) - eyeOf(c)) / (1 - eyeOf(c))
    assert(part < .2605 && part > .259, `${c}: ${part}`)
    assert(glareShare(c, 0) < 1e-3, `${c}`)
  }
  // No light, angle or turn makes a softbox stronger than one.
  for (const light of lamps) for (const kind of [...devices, ...badges, ...posters]) for (const angle of [0, 50, 85]) for (const q of pane) {
    const x = strength({kind}, light, q, angle)
    assert(x >= 0 && x <= 1, `${kind} ${angle} ${q}: ${x}`)
  }
})
test('the glare goes with the light, the camera and the thing', () => {
  const o = {kind: 'laptopAir'}, all = (light, angle, yaw) => pane.map(q => strength(o, light, q, angle, yaw))
  const still = all(lamp(-19, 29), 10, 0), far = b => Math.max(...still.map((x, i) => Math.abs(x - b[i])))
  assert(share(still, x => x === 0) > .4 && Math.max(...still) > .9)
  for (const moved of [all(lamp(-11, 29), 10, 0), all(lamp(-19, 39), 10, 0), all(lamp(-19, 29), 18, 0), all(lamp(-19, 29), 10, 5)]) assert(far(moved) > .9)
  // The power of the lamp is not a part of it.
  assert.deepEqual(softboxGlare(o, {...lamps[0], key: 9}), softboxGlare(o, lamps[0]))
  // The ring is closed: no seam behind the set.
  for (const kind of ['laptopAir', 'phone17', ...badges]) { const n = 2 * Math.PI / softboxGlare({kind}, fresh)[2]; assert(Math.abs(n - Math.round(n)) < 1e-9, kind) }
})
test('new screens, badges and varnish reflect the softboxes, and nothing else does', () => {
  for (const kind of [...devices, ...badges, ...posters]) {
    assert.equal(softboxGlare({kind}, fresh).length, 4, kind)
    assert.equal(softboxGlare({kind}, rig), null, kind)
    assert.equal(screenGloss(kind, fresh), null, kind)
    // The old film, band and panels are gone from the glass.
    assert(pane.every(q => editor(kind, q, 35, fresh).every(x => x === 0)), kind)
  }
  assert.equal(softboxGlare({kind: 'phone17', glare: false}, fresh), null)
  // A light map that is even all over has no bright place to reflect.
  assert.equal(softboxGlare({kind: 'phone17'}, {...fresh, mirror: null}), null)
  assert.equal(softboxGlare({kind: 'mugClassic'}, fresh), null)
})
test('the editor and Cycles draw the same softboxes', () => {
  const ink = [0, .18, .9]
  for (const o of ['laptopAir', 'phone17', 'badgeEvent', 'cityLight'].map(kind => ({kind}))) for (const light of lamps) for (const angle of [0, 40, 80])
    for (const q of pane.filter((_, i) => i % 3 === 0)) for (const [ray, n] of [mirrored(q, angle), [unit([q[0] - .5, 1, q[1]]), [0, 1, 0]]]) {
      const shine = glareBand(...[ray, n, softboxGlare(o, light)].map(point)), found = render(o, light, ray, n, ink)
      ink.forEach((c, i) => assert(Math.abs(glareShare(c, shine) - found[i]) < 1e-5, `${o.kind} ${angle} ${q}: ${glareShare(c, shine)} and ${found[i]}`))
    }
})
test('in an old project a screen has the band only when asked, a badge never, and two street posters have the panels', () => {
  assert.equal(devices.length, 13)
  assert.deepEqual(Object.keys(products).filter(glossyScreen).sort(), [...devices, ...badges, ...posters].sort())
  for (const k of [...devices, 'laptop', 'phone']) assert(screenGloss(k, rig, true).streak > 0, k)
  for (const k of posters) assert(screenGloss(k, rig).panel.length === 4 && !screenGloss(k, rig).streak, k)
  for (const k of [...devices, ...badges]) assert.equal(screenGloss(k, rig), null, k)
  for (const q of pane) {
    const c = editor('phone18Pro', q, 35)
    assert(most(c) < .012 && Math.abs(most(c) - c[3]) < 1e-9, `${q}: ${c}`)
    assert(editor('badgeEvent', q, 35).every(x => x === 0))
  }
  assert(/^const neutralScene=s=>s\.colorView==='neutral'/m.test(read('src/studio-finish.js')) && read('src/studio-finish.js').includes('fresh:neutralScene(s)'))
})
test('the band of an old project is there from any side, has straight edges and leaves the rest of the picture alone', () => {
  for (const k of devices) for (const a of [0, 35, -35, 75, -75]) {
    const all = pane.map(q => editor(k, q, a, rig, true)), lit = share(all, c => most(c) > .05)
    assert(lit > .12 && lit < .5, `${k} ${a}: ${lit}`)
    assert(share(all, c => most(c) === 0) > .4, `${k} ${a}`)
  }
  // From far away the left edge of the band is one line: equal steps down move it by equal steps.
  const edge = v => { for (let u = 0; u < 1; u += .0005) if (cycles('laptopAir', [u, v], 0)[3] > .05) return u }
  const [a, b, c] = [.3, .5, .7].map(edge)
  assert(b - a > .03 && Math.abs((b - a) - (c - b)) < .01, `${a} ${b} ${c}`)
})
test('the edge of the band is soft and still an edge', () => {
  assert(soft[1] - soft[0] > .04 && soft[1] - soft[0] < .07, `${soft}`)
})
test('the glare of a screen can be off, and an old project can have the new one', () => {
  const change = [{kind: 'phone17'}, {kind: 'laptopAir', glare: true}, {kind: 'phone17', glare: false}, {kind: 'shopFront', glare: true}]
  assert.deepEqual(change.map(o => screenGlare(o, true)), [true, true, false, false])
  assert.deepEqual(change.map(o => screenGlare(o, false)), [false, true, false, false])
  for (const k of devices) {
    assert.equal(screenGloss(k, rig, false), null, k)
    // Off is a clean screen, without the old film too.
    for (const q of pane) for (const light of [rig, fresh]) assert(editor(k, q, 35, light, false).every(x => x === 0), k)
  }
  assert(read('src/final.js').includes('coat:o.glare===false?0:.35'))
})
test('the band slides with the camera', () => {
  const place = a => { const v = pane.map(q => most(editor('laptopAir', q, a, rig, true))); return v.reduce((s, x, i) => s + x * pane[i][0], 0) / v.reduce((s, x) => s + x, 0) }
  assert(Math.abs(place(-14) - place(-34)) > .02, `${place(-14)} ${place(-34)}`)
})
test('the picture of a screen gives its own light in the editor and in a render', () => {
  assert(/if \(materialParams\.glow > 0\.0\)[^}]*m\.emissive = vec4\(label/.test(read('assets/print.mat')))
  assert(read('src/renderer.js').includes("g.mats[0].setFloatParameter('glow',+rig.fresh)"))
  assert(read('src/final.js').includes('rig.fresh&&g.selfLit?{glow:true}') && py.includes("elif m.get('glow'):"))
})
test('the softboxes of a street poster close into a full circle and leave the poster between them alone', () => {
  for (const k of posters) {
    const {panel, light} = screenGloss(k, rig), turns = panel[1] * 2 * Math.PI
    assert(Math.abs(turns - Math.round(turns)) < 1e-9, k)
    assert([...panel, ...light].every(Number.isFinite), k)
    const all = pane.map(q => editor(k, q, 35)), lit = share(all, c => most(c) > .05)
    assert(lit > .02 && lit < .5, `${k}: ${lit}`)
    assert(share(all, c => most(c) < .003 && c[3] < .003) > .4, k)
  }
})
test('the editor and Cycles draw the same reflection in an old project', () => {
  for (const k of ['laptopAir', 'phone18Pro', 'watch46', ...posters]) for (const a of [0, 35, -32, 60]) for (const q of pane) {
    // A poster also has the film of a phone in the editor. The clear coat stands for it in a render.
    const film = posters.includes(k) ? editor('phone18Pro', q, a) : [0, 0, 0, 0], e = editor(k, q, a, rig, true), c = cycles(k, q, a)
    for (let i = 0; i < 4; i++) assert(Math.abs(e[i] - c[i]) <= film[i] + 1e-6, `${k} ${a} ${q}: ${e} and ${c}`)
  }
})
test('a badge in a material of another thing gets no glare its program does not know', () => {
  const plain = Function('glass', 'stock', 'fine', 'way', 'moldedSlots', read('src/renderer.js').match(/const plain = !glass.*/)[0] + ';return plain')
  assert.equal(plain(false, false, false, '', []), true)
  for (const look of [[true, false, false, '', []], [false, true, false, '', []], [false, false, true, '', []], [false, false, false, 'cloth', []], [false, false, false, 'poly', [0, 3, 4]]])
    assert.equal(plain(...look), false, JSON.stringify(look))
  for (const name of ['glass', 'polymer']) assert.doesNotMatch(read(`assets/${name}.mat`), /name: glare/)
  assert.match(read('src/renderer.js'), /g\.plain \? \[g\.mats\[0\]\]/)
  assert.match(read('src/final.js'), /if\(glare && g\.plain\) surfaces\[0\]\.glare=glare/)
})
test('the editor has a material for every part of a laptop', () => {
  const slotsFor = Function('kind', 'groups', 'products', 'backIsFlat', 'strap', 'strapSlot', 'steelSlot', 'baseSlot', 'glassSlot', 'polymer', 'cap', 'capPart', 'glass',
    `${cut(read('src/renderer.js'), 'const slots = backIsFlat(kind)', 'const mats = slots.map')} return slots`)
  for (const k of laptops) {
    const groups = buildProduct(products[k]).children.map(c => [0, 0, c.material.renderSlot ?? c.material.slot])
    const slots = slotsFor(k, groups, products, () => true, false, 11, 12, 13, 14, false, '', [], false)
    // The glass (8) and the legends of the keys (9) get their own materials after this list.
    for (const [, , slot] of groups) if (slot !== 8 && slot !== 9) assert.equal(slots[slot], slot, `${k}: part ${slot}`)
  }
})
test('the camera cutout under the front glass catches the glare, the back of the device does not', () => {
  // The camera of the ThinkPad is in a plastic bezel, off the glass.
  const cutouts = Object.keys(products).filter(k => products[k].frontCamera || products[k].device === 'laptop' && products[k].glass)
  assert(cutouts.length >= 10)
  for (const k of cutouts) {
    const p = products[k], group = buildProduct(p), parts = group.children.filter(c => c.material.renderSlot === 14)
    // A camera inside the black border lies under the glass of the lid, which has the glare already.
    const inBorder = p.device === 'laptop' && p.camera[2] + p.camera[1] / 2 <= p.screenTop
    assert.equal(parts.length > 0, !inBorder, k)
    for (const c of parts) {
      // Only the front: the part turns its face where the picture does and lies at the front face.
      assert.equal(c.rotation.y, 0, k)
      c.geometry.computeBoundingBox()
      assert(c.position.z + c.geometry.boundingBox.max.z > group.children[0].position.z, k)
      // The glass of a lid lies over its black border and has the glare there: above the picture the two would add up.
      if (p.device === 'laptop') {
        const picture = group.children[0]
        picture.geometry.computeBoundingBox()
        // The whole black cutout lies under it, or the picture shows in the seam with the border.
        const whole = group.children.find(q => q !== c && q.position.x === c.position.x && q.position.y === c.position.y && q.position.z < c.position.z)
        assert(whole, k)
        whole.geometry.computeBoundingBox()
        assert(whole.geometry.boundingBox.max.y >= c.geometry.boundingBox.max.y, k)
        assert(c.position.y + c.geometry.boundingBox.max.y < picture.position.y + picture.geometry.boundingBox.max.y + 1e-5, k)
      }
    }
  }
  assert.match(read('src/renderer.js'), /g\.mats\[glassSlot\] \? \[g\.mats\[glassSlot\]\]/)
  assert.match(read('src/final.js'), /surfaces\[glassSlot\]\.glare=glare/)
})
test('the pane covers the black border of a laptop and stays in front of the picture', () => {
  for (const k of [...laptops, ...posters]) {
    const group = buildProduct(products[k]), glass = group.children.filter(c => c.material.slot === 8)
    assert.equal(glass.length, 1, k)
    const box = m => { m.updateMatrix(); m.geometry.computeBoundingBox(); return m.geometry.boundingBox.clone().applyMatrix4(m.matrix) }
    const front = box(glass[0]), screen = box(group.children[0])
    assert(front.max.z > screen.max.z, k)
    // The bezel of the ThinkPad is plastic: the glass ends at its screen.
    if (products[k].glass) assert(front.min.x < screen.min.x && front.max.x > screen.max.x && front.min.y < screen.min.y && front.max.y > screen.max.y, k)
  }
})
