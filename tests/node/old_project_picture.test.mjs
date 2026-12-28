import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'

const read = f => fs.readFileSync(new URL('../../' + f, import.meta.url), 'utf8')
const cut = (text, name) => text.match(new RegExp(`^function ${name}\\(.*?^}`, 'ms'))[0]

// The project is read from storage before its pictures are.
function open(s) {
  const c = vm.createContext({s, uploads:new Map(), renamedModels:{oldCup:'cup'}, replacedScreens:{}})
  const shoot = read('src/shoot.js')
  vm.runInContext([cut(shoot, 'shootKey'), cut(shoot, 'activeTreatment'), cut(shoot, 'upgradeShootKey'), cut(read('src/flow.js'), 'upgradeFoliage')].join('\n'), c)
  vm.runInContext(`if (!s.treatment.key) s.treatment.key = shootKey(s)
    upgradeFoliage(s); uploads.set('picture', {})`, c)
  return vm.runInContext('!!activeTreatment(s)', c)
}
const scene = extra => ({mode:'studio', bg:6, items:[{kind:'cup'}], treatment:{id:'picture', mix:100}, ...extra})

test('an old project with a leaf shadow still shows its picture', () =>
  assert.equal(open(scene({leaves:true, leafModes:{studio:true}})), true))
test('an old project with a renamed model still shows its picture', () =>
  assert.equal(open(scene({items:[{kind:'oldCup'}]})), true))
test('a picture of another composition stays out of date', () =>
  assert.equal(open(scene({leaves:true, treatment:{id:'picture', key:'other'}})), false))
