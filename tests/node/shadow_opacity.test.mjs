import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'

const read = f => fs.readFileSync(new URL('../../' + f, import.meta.url), 'utf8')
const cut = (text, name) => text.match(new RegExp(`^function ${name}\\(.*?^}`, 'ms'))[0]
const flow = read('src/flow.js'), studio = read('src/studio.js')

const page = () => {
  const c = vm.createContext({revision:0, projects:[], designs:[], userStyles:[], savedChatDrafts:() => [],
    brief:null, caseDrafts:[], caseChanged:() => false, brandKits:[], kitDraft:null})
  vm.runInContext([cut(flow, 'keepOldShadow'), cut(flow, 'studioRecord'), cut(read('src/shoot.js'), 'shootKey'),
    studio.match(/^const plusDarker = .*$/m)[0], studio.match(/^const shadowOpacity = .*$/m)[0]].join('\n'), c)
  return c
}
const open = (c, p) => {
  c.p = p
  vm.runInContext('keepOldShadow(p)', c)
  return p
}
const project = extra => ({kind:'case', opened:1, ...extra,
  frames:[{s:{ground:'#dddddb'}, history:[{s:{ground:'#fff'}}, {s:{}, shoot:{source:{}}}]}]})
const shadows = p => p.frames.flatMap(f => [f.s, ...f.history.flatMap(v => [v.s, v.shoot?.source])]).filter(Boolean).map(s => !!s.oldShadow)

test('the shadow is Plus Darker at 40 %', () => {
  const c = page()
  assert.equal(vm.runInContext('shadowOpacity', c), .4)
  assert.equal(vm.runInContext('plusDarker({})', c), true)
  assert.equal(vm.runInContext('plusDarker({tintShadows:false})', c), false)
  assert.equal(vm.runInContext('plusDarker({oldShadow:true})', c), false)
})
test('a project saved before keeps its shadow in every version', () =>
  assert.deepEqual(shadows(open(page(), project())), [true, true, true, true]))
test('a project saved now opens with the new shadow, a frame added to an old one too', () => {
  const c = page(), old = open(c, project())
  old.frames.push({s:{ground:'#fff'}, history:[]})
  const again = p => {
    c.projects = [p]
    return structuredClone(JSON.parse(JSON.stringify(vm.runInContext('studioRecord()', c).projects[0])))
  }
  assert.deepEqual(shadows(open(c, again(project()))), [false, false, false, false])
  assert.deepEqual(shadows(open(c, again(old))), [true, true, true, true, false])
})
test('the demo case nobody opened gets the new shadow, an opened one keeps its own', () => {
  assert.deepEqual(shadows(open(page(), project({kind:undefined, brand:'Demo', opened:undefined}))), [false, false, false, false])
  assert.deepEqual(shadows(open(page(), project({kind:undefined, brand:'Demo', opened:5}))), [true, true, true, true])
})
test('the mark does not put a generated picture out of date', () => {
  const c = page()
  assert.equal(vm.runInContext('shootKey({bg:6,oldShadow:true}) === shootKey({bg:6})', c), true)
})
