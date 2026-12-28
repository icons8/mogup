import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'

const read = f => fs.readFileSync(new URL('../../' + f, import.meta.url), 'utf8')
const cut = (text, name) => text.match(new RegExp(`^( *)function ${name}\\(.*?^\\1}`, 'ms'))[0]
const shoot = read('src/shoot.js'), app = read('src/app.js')
// How 0.3.0 made the key of a picture.
const oldKey = ({name, treatment, takeOff, overlay, oldLeaves, style, prompt, original, ...scene}) => JSON.stringify(scene)

function editor(s) {
  const field = {setAttribute() {}, replaceWith() {}, select() {}, closest: () => null}
  const tile = {setAttribute() {}, replaceWith() {}, querySelector: () => ({})}
  const c = vm.createContext({
    uploads: new Map([['a', {}], ['b', {}]]), renamedModels: {oldCup: 'cup'}, replacedScreens: {}, thumbnails: new Map(), field,
    kinds: {cup: 'Mug'}, samples: [], sets: [], variants: [], english: k => k, englishName: v => v, isFrameDraft: () => false, temporary: null,
    tr: k => k, $: () => tile, document: {createElement: () => field}, builtInName: v => v, standalone: () => false, markDirty() {}, redraw() {}, fail(t) { throw Error(t) }
  })
  const start = app.indexOf("  if (key === 'rename' || key === 'renameFrame') {"), end = app.indexOf("  if (key === 'saveInfo') {", start)
  vm.runInContext([cut(shoot, 'shootKey'), cut(shoot, 'activeTreatment'), shoot.match(/^function upgradeShootKey\(.*?^}/ms)?.[0] || '',
    cut(read('src/flow.js'), 'upgradeFoliage'), cut(read('src/export.js'), 'enlarged'), read('src/kit-names.js'),
    app.match(/^const shownFrameName = .*$/m)[0], cut(read('src/scene-actions.js'), 'useFrame'),
    `function byHand(name) { const key = 'renameFrame', action = key, f = cur; ${app.slice(start, end)} }`].join('\n'), c)
  const picture = (id, scene) => ({...scene, treatment: {id, mix: 100, key: oldKey(scene)}})
  c.cur = {s: picture('b', s), undo: [{s: picture('a', s)}], redo: [{s: picture('a', s)}], history: [{s: picture('a', s)}, {s: picture('b', s)}]}
  c.project = {frames: [c.cur]}
  c.frames = () => c.project.frames
  c.run = code => vm.runInContext(code, c)
  c.shown = () => c.run('[cur.s,...[...cur.undo,...cur.redo,...cur.history].map(v=>v.s)].map(s=>activeTreatment(s)?.id||null)').join()
  c.open = () => c.run('[cur.s,...cur.history.map(v=>v.s)].forEach(upgradeFoliage)')
  return c
}
const scene = extra => ({name: '', w: 300, h: 200, mode: 'studio', bg: 6, angle: 5, items: [{kind: 'cup', color: '#fff', text: 'say "ownName":true'}], ...extra})
const all = 'b,a,a,a,b'

test('a frame renamed by hand keeps its picture in every version and undo step', () => {
  const c = editor(scene())
  c.run('byHand("frame")')
  c.field.value = 'Hero'
  c.field.onblur()
  assert.deepEqual([c.cur.s.name, c.cur.s.ownName, c.cur.history[0].s.name], ['Hero', true, 'Hero'])
  assert.equal(c.shown(), all)
})
test('a frame renamed by the agent keeps its picture in every version and undo step', () => {
  const c = editor(scene())
  c.run('useFrame({action:"rename",name:"Hero"})')
  assert.equal(c.cur.s.ownName, true)
  assert.equal(c.shown(), all)
})
test('a name given by a brand keeps the picture', () => {
  const c = editor(scene())
  c.run('nameFrames([cur],"Mogup",()=>project,{set:(o,k,v)=>{o[k]=v}})')
  assert.equal(c.cur.s.autoName, 'Mogup Mug')
  assert.equal(c.shown(), all)
})
test('a renamed frame is exported from its picture at another size', () => {
  const c = editor(scene())
  c.run('useFrame({action:"rename",name:"Hero"})')
  assert.equal(c.run('activeTreatment(enlarged(cur.s,{w:600,h:400}))?.id'), 'b')
})
for (const mark of [{ownName: true}, {autoName: 'Mogup Mug'}, {autoName: 'Mogup Mug', ownName: true}]) {
  const names = Object.keys(mark).join(' and ')
  test('a 0.3.0 picture made after the frame got ' + names + ' stays', () => {
    const c = editor(scene(mark))
    c.open()
    assert.equal(c.run('[cur.s,...cur.history.map(v=>v.s)].map(s=>activeTreatment(s)?.id).join()'), 'b,a,b')
    const once = c.cur.s.treatment.key
    c.open()
    assert.equal(c.cur.s.treatment.key, once, 'opened again')
  })
  test('a 0.3.0 picture taken off by ' + names + ' comes back', () => {
    const c = editor(scene())
    for (const {s} of [c.cur, ...c.cur.history]) Object.assign(s, mark)
    assert.notEqual(oldKey(c.cur.s), c.cur.s.treatment.key)
    c.open()
    assert.equal(c.shown(), all)
  })
}
test('a renamed model and a renamed frame together keep the picture', () => {
  const c = editor(scene({ownName: true, items: [{kind: 'oldCup'}]}))
  c.open()
  assert.equal(c.run('activeTreatment(cur.s)?.id'), 'b')
})
test('a renamed frame with a real change still shows 3D', () => {
  for (const mark of [{}, {ownName: true}]) for (const edit of [s => { s.angle = 40 }, s => { s.items[0].color = '#f00' }]) {
    const c = editor(scene(mark))
    c.cur.s = structuredClone({...c.cur.s, ownName: true})
    edit(c.cur.s)
    c.open()
    assert.equal(c.run('activeTreatment(cur.s)'), null)
  }
})
