import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
// AGENT.md promises that file names stay on the computer. One canary name is on everything that can be called after a file,
// the real chat code runs, and the requests to the model are read as they leave.
const read = name => readFileSync(new URL('../../' + name, import.meta.url), 'utf8').replaceAll('\r\n', '\n')
const slice = (source, from, to) => {
  const start = source.indexOf(from), end = source.indexOf(to, start)
  assert(start >= 0 && end > start, from)
  return source.slice(start, end)
}
const line = (source, from) => slice(source, from, '\n')
const whole = (source, from) => slice(source, from, '\n}\n') + '\n}'
const agent = read('src/agent.js'), app = read('src/app.js'), kits = read('src/kit-apply.js'), studio = read('src/studio.js')
const canary = 'canary-7f3', file = canary + '.png'

// Any part of the page: every property and every call gives it again.
const page = () => new Proxy(function() {}, {get: (_, key) => key === Symbol.toPrimitive ? () => '' : key === 'value' ? '' : key === 'then' ? undefined : page(), set: () => true, apply: () => page()})
const quiet = `conversation setDraft showAttachments showChatPoint markDirty saveLater sendState toast redraw refreshBoard record focusCreate runChatQueue
  draw clearSampleText setMaterialColor placeNewItems selectFrame saveStudio update metalOf shadowSoftness shadowFade environmentId noRT canFold
  openingOf takesLiquid litScreen canStrap hasStrap isOrtho sheetBends printFont printInk supportsBackLabel finalProblem holoRecipe askedFold
  promptText isFolder partColor selectedStyle noImagesReason sceneArtwork isModelRequest closeDialog fitSticker faceSticker pageImage printToCamera
  applyHDRI modelCanGenerate usingCodex activeTreatment`.split(/\s+/)

function mogup() {
  const picture = (name, more) => ({filename: name, width: 100, height: 80, close() {}, ...more})
  const mark = picture(file), loose = picture(file), uploads = new Map([['mark', mark], ['loose', loose]])
  const layer = more => ({x: 0, y: 0, sx: 1, sy: 1, angle: 0, ...more})
  const can = () => ({kind: 'can', logo: 'mark', caption: canary, print1: 'loose', x: 0, y: 0, z: 0, color: '#ffffff',
    fromKit: {fields: {}, texts: {caption: {text: 'Sample'}}}, layers: {logo: layer(), caption: layer({sampleText: canary}), print1: layer({sticker: true})}})
  const frame = (name, more) => ({s: {name, bg: 0, w: 1280, h: 960, items: [can()], ...more}, show: true, saved: [], undo: [], redo: [], history: [], chat: []})
  const project = {kind: 'case', name: canary, mark: 'mark', brandAssets: ['mark'], colors: ['#112233'],
    frames: [frame(canary + ' Can', {autoName: canary + ' Can'}), frame('Morning light', {ownName: true})],
    board: {images: [{id: 'loose', tile: 0}]}}
  project.frames[1].tile = 1
  const requests = [], answers = [], log = []
  const state = {project, projects: [project, {kind: 'draft', name: file, frames: [frame(file)]}, {kind: 'case', name: 'Other', frames: []}], uploads, cur: project.frames[0], page: 'editor', obj: 0, part: 0, selected: 'print1',
    brandKits: [{title: file, entries: [{name: file, img: mark, uploadId: 'mark'}]},
      {title: canary, pdf: {name: canary + '.pdf'}, entries: [{name: 'Round symbol', page: 1, img: picture('Round symbol')}, {name: 'Wordmark', page: 1, img: picture('Wordmark')}], contacts: {}}],
    studioMaps: {studio: {name: 'Studio'}, own1: {name: canary, ph: false}}, chatOwner: {}, log, requests,
    brief: null, temporary: null, shooting: false, placingChatPoint: false, drag: null, gesture: null, frameVisit: 1, expanded: false, services: {}, accounts: {}, effort: 'low',
    connections: [{provider: 'local'}, {provider: 'claude', model: 'opus'}], modelIndex: 1, dlg: {open: false}, bgNames: ['White'], photoStyles: [], userStyles: [], looks: {}, effects: {},
    rtMode: '', composer: true, photo: {clientWidth: 1, clientHeight: 1}, frameBox: {x: 0, y: 0}, models: [], neutralScene: s => s, products: {can: {}}, kinds: {can: 'Can'}, retiredModels: {}, cameraOrigin: {}, selectedFace: null, litPart: null, bgTab: '',
    samples: [{name: 'Can', items: [{kind: 'can'}]}], sets: [], variants: [], chat: page(), $: page(), window: {dispatchEvent() {}}, document: page(), modelGuide: '', copy: structuredClone, bound: (v, a, b) => Math.max(a, Math.min(b, v)),
    tr: (key, values = {}) => key + Object.values(values).map(v => ' ' + v).join(''), english: key => key, englishName: name => name, builtInName: name => name, englishRequest: text => text, languageName: () => 'English', inEnglish: run => run(),
    standalone: () => false, boardShown: () => state.page === 'board', frames: () => project.frames, kit: () => (project.kit ??= []), current: () => state.cur.s.items[state.obj], extraKeys: o => Object.keys(o.layers).filter(k => /^print/.test(k)),
    promptKinds: () => [], printScale: () => 1, partsOf: () => ['Body', 'Back'], portfolioShot: f => f.s, holdFloor: () => ({apply() {}}),transform: (x, y) => ({x, y, sx: 1, sy: 1, angle: 0}),partPlaces: () => [], screenGlare: () => 0, strapTone: () => '', finishCards: () => [], canSticker: () => true, userLightPresets: {names: () => []}, searchesWeb: () => false,
    temporaryTargets: () => state.projects.filter(p => p.kind === 'case'), brandImageId: e => e.uploadId, storeBrandImage: (img, name) => { img.filename = name; const id = 'new' + uploads.size; uploads.set(id, img); return id },
    logoSource: () => '', editorPatchInstructions: '', mogupMarks: new Map(), thread: () => state.cur.chat, patchLabels: () => ({}), mugFocus: 1, exportBoard: async () => canary + ' board.png',
    importFormat: async () => 'PNG', decodeArtwork: async f => { if (f.broken) throw Error('Could not read ' + f.name); return picture(f.name) },
    surface: () => ({drawImage() {}, getImageData: (x, y, w, h) => ({data: new Uint8ClampedArray(w * h * 4).fill(255)})}),
    postAgent: async body => { requests.push(body); return JSON.stringify(answers.shift() ?? {reply: 'ok'}) }}
  for (const name of quiet) state[name] ??= () => undefined
  const api = Function('state', `with (state) { return (() => {
    ${['src/romanize.js', 'src/russian-requests.js', 'src/kit-names.js', 'src/case-board.js', 'src/case-board-images.js', 'src/case-board-agent.js', 'src/agent-context.js', 'src/scene-actions.js', 'src/agent-scene.js'].map(read).join('\n').replaceAll("'use strict'", '')}
    ${line(kits, 'const kitRole=')}\n${line(kits, 'const kitTextFree=')}\n${line(studio, 'const printImage =')}\n${line(studio, 'const layerKeys =')}
    ${line(read('src/flow.js'), 'const isFrameDraft =')}\n${whole(read('src/export.js'), 'function exportName(')}\n${whole(read('src/brand-import.js'), 'function brandChoices(')}
    ${whole(app, 'function layerName(')}\n${whole(agent, 'function commentSelection(')}\n${whole(agent, 'function agentJSON(')}\n${whole(agent, 'function checkedPatch(')}\n${whole(agent, 'async function askAgent(')}
    // The camera needs the models.
    showWhole = () => {}
    return {askAgent, commentSelection, mogupContext, checkedPatch, agentKitEntry, tools: MogupSceneActions, boardCommands}
  })() }`)(state)
  // One message of the person and the answer of the model.
  const say = async (query, answer, media = []) => {
    state.chatOwner.media = media
    if (answer) answers.push(answer)
    const from = requests.length
    state.$ = selector => selector === '#question' ? {value: query} : page()
    await api.askAgent()
    assert(requests.length > from, 'the request was sent: ' + query)
    const text = state.cur.chat.findLast(m => m.role === 'assistant').text
    assert.doesNotMatch(text, /is not defined|couldNotReachTheAgent/, 'the page of this test is complete')
    return text
  }
  return {...api, state, say, project, uploads, seen: () => JSON.parse(api.mogupContext()), last: () => requests.at(-1),
    clean: () => requests.forEach((body, i) => assert(!body.includes(canary), 'request ' + (i + 1) + ': …' + body.slice(Math.max(0, body.indexOf(canary) - 160), body.indexOf(canary) + 40)))}
}
const tool = (name, args) => ({execute: true, reply: 'Done', tools: [{name, args}]})

test('the state has numbers and roles for a board picture, a sticker, a logo, kits from a picture and a PDF, cases and drafts', async () => {
  const m = mogup()
  await m.say('make it warmer')
  m.clean()
  const seen = m.seen()
  assert.deepEqual(seen.logos, ['logo 1'])
  assert.deepEqual(seen.can.stickerImages, ['picture 1 (logo 1)'])
  assert.match(seen.can.board.tiles.join(), /picture 1 \(fi/)
  assert.deepEqual(seen.brandKits, [{kit: 1, variants: [{number: 1}]}, {kit: 2, variants: [{number: 1, name: 'Round symbol'}, {number: 2, name: 'Wordmark'}]}])
  assert.deepEqual(seen.cases.map(c => c.case), [1, 2])
  assert.deepEqual(seen.scene.objects[0].layers.map(l => l.name), ['picture', 'logo', 'Brand name'])
})
test('the role of a kit picture is told', () => {
  const m = mogup()
  m.state.brandKits[0].entries[0].role = 'pattern'
  assert.deepEqual(m.seen().logos, ['logo 1 (pattern)'])
  assert.deepEqual(m.seen().can.stickerImages, ['picture 1 (logo 1, pattern)'])
})
test('what the person typed is told: a frame, a text on an object', () => {
  const m = mogup()
  Object.assign(m.project.frames[0].s.items[0], {caption: 'Summer sale'})
  assert.deepEqual(m.seen().frames, ['Can', 'Morning light'])
  assert.equal(m.seen().scene.objects[0].text, 'Summer sale')
})
test('an attachment and a file that cannot be read leave no name, in this request and in the history of the next ones', async () => {
  const m = mogup(), good = {name: file, frames: ['AAAA'], photo: {name: file}}
  await m.say('what is this?', {reply: 'A logo'}, [good])
  const failed = await m.say('put it on the board', tool('scene_board_picture', {attachment: 1}), [{...good, photo: {name: file, broken: true}}])
  assert(failed.includes(file), 'the person sees the name of the file')
  await m.say('and now?')
  assert.match(m.last(), /Could not read attachment 1/)
  m.clean()
})
test('answers of the tools leave no name in the history', async () => {
  const m = mogup()
  const saved = await m.say('export the board as PNG', tool('scene_export_board', {format: 'png'}))
  assert(saved.includes(canary), 'the person sees the name of the file')
  await m.say('thanks')
  assert.match(m.last(), /sentToDownloads (?:case|kit) \d board\.png/)
  m.clean()
})
test('a line of a kit dragged to another object leaves no name, a sample and a typed line are told', () => {
  const m = mogup(), o = m.project.frames[0].s.items[0], line = more => ({x: 0, y: 0, sx: 1, sy: 1, angle: 0, ...more})
  // surface-move.js keeps sampleText and drops samplePose; the record in fromKit stays on the first object.
  Object.assign(o, {print2: canary, print3: 'To mog', print4: 'Summer sale'})
  Object.assign(o.layers, {print2: line({sampleText: canary}), print3: line({sampleText: 'To mog', samplePose: {}}), print4: line({sampleText: 'To mog'})})
  assert(!m.mogupContext().includes(canary))
  const layers = m.seen().scene.objects[0].layers
  assert.deepEqual(['print2', 'print3', 'print4'].map(key => layers.find(l => l.key === key).text), ['Brand name', 'To mog', 'Summer sale'])
})
test('an answer without the kept copy leaves no name either', async () => {
  const m = mogup()
  m.state.cur.chat.push({role: 'user', text: 'which kits do I have?'}, {role: 'assistant', text: `Two: ${file} and ${canary}. The case is ${canary}.`})
  await m.say('use the first one')
  m.clean()
})
test('the label of a selected picture has no file name', async () => {
  const m = mogup()
  m.commentSelection()
  assert(m.state.chatOwner.point.label.endsWith(file), 'the person sees the name of the file')
  await m.say('make this bigger')
  m.clean()
  assert.match(m.last(), /1\. Can · Back · picture/)
})
test('a sticker, a logo, a kit and a board picture are chosen by number, and by the name in the words of the person', async () => {
  for (const image of [1, 'picture 1', file, canary]) {
    const m = mogup()
    await m.say('add a sticker', tool('scene_add_sticker', {object: 1, image}))
    assert.equal(m.state.cur.s.items[0].print1, 'loose')
    const added = m.state.cur.s.items[0].layers
    assert.equal(Object.keys(added).length, 4, 'sticker ' + image)
  }
  for (const args of [{kit: 1}, {kit: 1, variant: 1}, {kit: 'kit 1'}, {kit: file}, {logo: 1}, {logo: 'logo 1'}, {logo: file}]) {
    const m = mogup()
    m.state.cur.s.items[0].logo = 'loose'
    await m.say('put the logo on it', tool('scene_set_brand', {object: 1, ...args}))
    assert.equal(m.state.cur.s.items[0].logo, 'mark', JSON.stringify(args))
    m.clean()
  }
  for (const picture of [1, 'picture 1', file]) {
    const m = mogup()
    await m.say('take the picture off the board', tool('scene_board_picture', {picture, remove: true}))
    assert.equal(m.project.board.images, undefined,'picture ' + picture)
  }
  const m = mogup()
  assert.equal(m.agentKitEntry({kit: 2, variant: 2}).name, 'Wordmark')
  assert.equal(m.agentKitEntry({kit: canary + '.pdf', variant: 'wordmark'}).name, 'Wordmark')
  assert.throws(() => m.agentKitEntry({kit: 9}), /chooseAnUnambiguousBrandKit/)
  assert.throws(() => m.agentKitEntry({kit: 'kit 9'}), /chooseAnUnambiguousBrandKit/)
  assert.throws(() => m.agentKitEntry({kit: 2}), /chooseAnUnambiguousBrandKit/)
  assert.equal(m.checkedPatch({logo: 1}).logo, 1)
  assert.equal(m.checkedPatch({logo: file}).logo, 1)
  assert.equal(m.checkedPatch({hdri: canary}).hdri, 'own1')
})
test('a name that fits two things is refused, not guessed', () => {
  const m = mogup()
  m.state.brandKits[1].title = file
  assert.throws(() => m.agentKitEntry({kit: file, variant: 1}), /chooseAnUnambiguousBrandKit/)
})
test('the commands themselves have no name', () => {
  assert(!JSON.stringify(mogup().tools.tools).includes(canary))
})
