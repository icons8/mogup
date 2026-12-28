import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const read = name => readFileSync(new URL('../../' + name, import.meta.url), 'utf8')
// The editor files are plain browser scripts. Only the checks run here: they do not touch the frame.
const {actions, ru} = Function('tr', `${read('src/romanize.js')}\n${read('src/russian-requests.js')}\n${read('src/scene-actions.js')}
  const letters = {}
  for (let i = 0x410; i < 0x450; i++) letters[romanize(String.fromCharCode(i))] ??= String.fromCharCode(i)
  const ru = text => text.replace(/SCH|SH|CH|ZH|YU|YA|[A-Z]/g, part => letters[part] ?? part)
  return {actions: MogupSceneActions, ru}`)(key => key)
const plan = (name, args, query = 'change it', point = null) => actions.check([{name, args}], query, point)

test('every command is described to the assistant and has a closed schema', () => {
  assert.equal(actions.tools.length, 18)
  for (const {name, description, inputSchema} of actions.tools) {
    assert(description && inputSchema.additionalProperties === false, name)
    assert(actions.instructions.includes(name + ' {'), name)
    assert.throws(() => plan(name, {path: 'C:/file.png'}, 'final render, export, save, discard'), /checkTheParameters/, name)
  }
})
test('values outside the sliders and unknown commands are refused', () => {
  assert.equal(plan('scene_set_light', {power: 120, keyHeight: 30}).length, 1)
  assert.throws(() => plan('scene_set_light', {power: 999}), /checkTheParameters/)
  assert.throws(() => plan('scene_set_light', {}), /checkTheParameters/)
  assert.throws(() => plan('scene_set_light', {keyColor: 'red'}), /checkTheParameters/)
  assert.throws(() => plan('constructor', {}), /unknownCommand/)
  assert.throws(() => actions.check([], 'x'), /checkTheListOfCommands/)
  assert.throws(() => actions.check([{name: 'scene_set_light', args: {power: 90}, run: 1}], 'x'), /unknownCommand/)
})
test('one bad command refuses the whole plan', () => {
  assert.throws(() => actions.check([{name: 'scene_set_light', args: {power: 90}}, {name: 'scene_set_style', args: {style: 5}}], 'x'), /checkTheParameters/)
})
test('RT, the final, export, saving and discarding need the words of the person', () => {
  const cases = [
    ['scene_set_render', {mode: 'rt32'}, 'turn on RT'],
    ['scene_final', {}, 'make the final render'],
    ['scene_export', {format: 'png'}, 'export PNG'],
    ['scene_save_frame', {to: 'drafts'}, 'save this frame to drafts'],
    ['scene_discard_frame', {}, 'discard the frame']
  ]
  for (const [name, args, query] of cases) {
    assert.equal(plan(name, args, query).length, 1, name)
    assert.throws(() => plan(name, args, 'make it look nicer'), /OnRequest|specifyTheRayTracingMode/, name)
  }
  assert.throws(() => plan('scene_export', {format: 'png'}, "don't export anything yet"), /exportOnRequest/)
  assert.throws(() => plan('scene_discard_frame', {}, 'do not discard the frame'), /discardOnRequest/)
  assert.throws(() => plan('scene_save_frame', {to: 'drafts'}, "don't save the frame"), /saveOnRequest/)
})
test('ordinary edits and refusals do not open saving, discarding or the final', () => {
  const no = {
    discard: ["don't save the frame yet", 'do not save', 'without saving', 'remove the frame treatment', 'remove text from frame', 'delete the logo', 'discard the changes to the light', "don't discard the frame"],
    save: ['keep it soft', 'save this version', 'save the view of this frame', 'keep the light'],
    final: ['make the render brighter', 'this is the final text', 'make it look final', 'make a rendering of glass softer']
  }
  const yes = {
    discard: ['discard the frame', 'throw it away', 'delete this unsaved draft and open the library', 'Remove the frame.'],
    save: ['save', 'Save it', 'save this frame to the case Alpha', 'put it in my drafts', 'save to drafts'],
    final: ['make the final render', 'Studio Final please', 'run the final', 'make a render and download it', 'start the render with 64 samples']
  }
  const noRu = {
    discard: ['POKA NE SOHRANYAJ', 'UDALI LOGOTIP', 'UDALI TEKST S KADRA', 'NE VYBRASYVAJ KADR'],
    save: ['SOHRANI VERSIYU KADRA', 'SOHRANI MYAGKIJ SVET', 'NE SOHRANYAJ KADR'],
    final: ['SDELAJ RENDER YARCHE', 'FINALNYJ TEKST TAKOJ']
  }
  const yesRu = {
    discard: ['VYBROSI KADR', 'UDALI ETOT KADR'],
    save: ['SOHRANI', 'SOHRANI KADR V KEJS ALFA', 'POLOZHI KADR V CHERNOVIKI'],
    final: ['SDELAJ FINALNYJ RENDER', 'ZAPUSTI RENDER', 'SDELAJ FINAL I SKACHAJ']
  }
  for (const [kind, lines] of Object.entries(no)) for (const line of lines) assert(!actions.asked(kind, line), kind + ': ' + line)
  for (const [kind, lines] of Object.entries(yes)) for (const line of lines) assert(actions.asked(kind, line), kind + ': ' + line)
  for (const [kind, lines] of Object.entries(noRu)) for (const line of lines) assert(!actions.asked(kind, ru(line)), kind + ': ' + line)
  for (const [kind, lines] of Object.entries(yesRu)) for (const line of lines) assert(actions.asked(kind, ru(line)), kind + ': ' + line)
})
test('a scene edit after a command is refused, because it would change the wrong frame', () => {
  const light = {name: 'scene_set_light', args: {power: 90}}
  for (const args of [{action: 'open', frame: 2}, {action: 'duplicate'}]) assert.throws(() => actions.check([{name: 'scene_frame', args}, light], 'x'), /sceneEditsGoFirst/)
  assert.throws(() => actions.check([{name: 'scene_history', args: {action: 'undo'}}, light], 'x'), /sceneEditsGoFirst/)
  assert.equal(actions.check([light, {name: 'scene_history', args: {action: 'save_version'}}], 'x').length, 2)
})
test('the same words work in Russian', () => {
  assert(actions.asked('export', ru('SKACHAJ PNG')))
  assert(actions.asked('save', ru('SOHRANI KADR V CHERNOVIKI')))
  assert(!actions.asked('save', ru('SDELAJ SVET MYAGCHE')))
  assert(!actions.asked('discard', ru('OTKROJ NOVYJ KADR')))
})
test('a board is exported by the words of the person, in both languages', () => {
  for (const text of ['put these mockups on a board and save it as a PDF', ru('SOBERI SETKU IZ ETIH MOKAPOV, KVADRAT, TEMNYJ FON, SOHRANI V PDF')])
    assert.equal(plan('scene_export_board', {format: 'pdf'}, text).length, 1, text)
  assert.throws(() => plan('scene_export_board', {format: 'pdf'}, ru('SOBERI SETKU, NE SOHRANYAJ V FAJL')), /exportOnRequest/)
  assert.throws(() => plan('scene_export_board', {format: 'pdf'}, 'make a board, do not save the file'), /exportOnRequest/)
  assert.throws(() => plan('scene_set_board', {swap: [1]}), /checkTheParameters/)
  assert.throws(() => plan('scene_set_board', {format: 'square'}, 'x', {x: 1}), /clearThePointToChange/)
})
test('discarding runs alone, and a point limits commands to one object', () => {
  assert.throws(() => actions.check([{name: 'scene_discard_frame'}, {name: 'scene_history', args: {action: 'undo'}}], 'discard the frame'), /runThisCommandAlone/)
  assert.throws(() => plan('scene_set_light', {power: 90}, 'x', {x: 1}), /clearThePointToChange/)
})
test('the nutrition values are described in the order the label prints them', () => {
  const [, order] = read('src/back-label.js').match(/const \[([\w,]+)\]=d\.facts/)
  assert.equal(order, 'kcal,fat,carbs,protein,portion')
  assert.match(actions.tools.find(t => t.name === 'scene_set_back_label').description, /\[kcal, fat g, carbohydrate g, protein g, serving/)
})
