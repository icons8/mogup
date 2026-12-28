import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import english from '../../qa/english.cjs'
const source = readFileSync(new URL('../../src/agent-scene.js', import.meta.url), 'utf8')
const from = source.indexOf('async function checkScenePreview')
assert(from > 0)

// The real end of a chat edit. The model has no vision unless the test gives it an answer.
async function edit(plan, look) {
  const done = [], cur = {s: {name: 'Mug', items: [{color: '#fff'}, {color: '#fff'}]}}
  const state = {cur, tr: english.tr, copy: structuredClone, inspectScene: look, session: {active: () => true, request: look ? {} : null},
    editSceneCopy: s => { s.items[0].color = '#00f' }, MogupSceneActions: {edit: () => ({})}, holoRecipe: () => false, newAgentScene: () => structuredClone(cur.s),
    frame: s => ({s}), nothing() {}}
  await Function('state', `const {cur,tr,copy,inspectScene,session,editSceneCopy,MogupSceneActions,holoRecipe,newAgentScene,frame,nothing}=state
    const page='editor',project={},frames=()=>[cur],record=nothing,redraw=nothing,markDirty=nothing,selectFrame=nothing
    const placeNewItems=nothing,promptText=nothing,askedFold=nothing
    MogupSceneActions.putStyle=nothing
    let obj=0,part,selected,selectedFace,litPart,bgTab
    ${source.slice(from)}
    return (plan,done)=>stageAgentScene(plan,'',session,nothing,done,null,[])`)(state)(plan, done)
  return done
}
const note = english.tr('agentScene.thisModelCannotSee')

test('a finished edit by a model without vision does not look like a failure', async () => {
  assert.deepEqual(await edit({edits: [{object: 1, patch: {}}, {object: 2, patch: {}}]}), ['Frame updated'])
  assert.doesNotMatch(note, /not available|error|fail/i)
})
test('the person still learns that nobody looked, when it matters', async () => {
  for (const plan of [{review: true, patch: {}}, {layout: 'row'}, {pocket: {}}]) assert.deepEqual(await edit(plan), ['Frame updated', note], JSON.stringify(plan))
  assert.equal((await edit({create: ['mug', 'pen']})).at(-1), note)
})
test('a model with vision reports its check as before', async () => {
  assert.deepEqual(await edit({edits: [{}, {}]}, async () => 'Render checked'), ['Frame updated', 'Render checked'])
  assert.deepEqual(await edit({edits: [{}, {}]}, async () => { throw Error() }), ['Frame updated', 'The automatic render check did not finish'])
})
