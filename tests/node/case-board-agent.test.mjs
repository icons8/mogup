import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
const read = name => readFileSync(new URL('../../' + name, import.meta.url), 'utf8')
// The commands of the assistant run on the real board and the real list of commands; the page and the files are stand-ins.
function studio(project, start = 'editor') {
  return new Function('project', 'page', `
    const uploads = new Map([['logo', picture(0)]]), log = [], window = { dispatchEvent: e => log.push('left editor') }
    function picture(alpha) { return { width: 100, height: 80, alpha, close() { log.push('closed') } } }
    const surface = (w, h) => { let img; return { drawImage: v => { img = v }, getImageData: () => {
      const data = new Uint8ClampedArray(w * h * 4).fill(90)
      for (let i = 3; i < data.length; i += 4) data[i] = img.alpha && i % (w * 4) < w * 2 ? 0 : 255
      return { data }
    } } }
    let drafts = false, temporary = null, visitedCase = null, cur = project?.frames[0]
    const markDirty = () => {}, tr = (key, values = {}) => key + Object.entries(values).map(([k, v]) => ' ' + k + '=' + v).join('')
    const dlg = { open: false }, $ = name => name === 'main' ? { classList: { remove() {} } } : null, document = { body: { classList: { contains: () => false } } }
    const redraw = () => log.push('drawn'), refreshBoard = redraw, standalone = () => drafts, portfolioShot = f => f.s, brandKits = [{ title: 'Acme', entries: [{ name: 'Mark', img: picture(1) }] }]
    const logoSource = img => img.svg, boardShown = () => page === 'board' && !!project.boardView
    const undoBoardView = redo => undoBoard(project, redo)
    const importFormat = async file => file.format, decodeArtwork = async file => { if (file.error) throw Error(file.error); return file.img }
    const storeBrandImage = (img, name) => { img.filename = name; const id = 'asset' + uploads.size; uploads.set(id, img); return id }
    const agentKitEntry = ({ kit, variant = 1 }) => brandKits.find(k => k.title === kit)?.entries[variant - 1] || fail('no kit'), brandImageId = entry => entry.uploadId ??= storeBrandImage(entry.img, entry.name)
    const fail = text => { throw Error(text) }, exported = []
    let exportBoard = async request => { exported.push(request); return 'Case board.' + request.format }
    const english = key => key, englishName = name => name, kinds = {}, samples = [], sets = [], variants = [], projects = [project], studioMaps = {}, isFrameDraft = () => false, exportName = f => f.s.name, kitRole = () => ''
    ${['src/romanize.js', 'src/russian-requests.js', 'src/kit-names.js', 'src/case-board.js', 'src/case-board-images.js', 'src/case-board-agent.js', 'src/scene-actions.js'].map(read).join('\n')}
    const run = (tools, media = [], query = 'save it as a PDF') => MogupSceneActions.execute(MogupSceneActions.check(tools.map(([name, args]) => ({ name, args })), query), { query, media })
    return { run, log, exported, picture, uploads, boardContent, boardFrames, state: boardCommands.state, undo: () => undoBoard(project), page: () => page, draft: () => { drafts = true }, noFile: () => { exportBoard = async () => {} } }
  `)(project, start)
}
const caseOf = (n, more) => ({ name: 'Case', mark: 'logo', colors: ['#112233', '#ddeeff'], frames: Array.from({ length: n }, (_, i) => ({ s: { name: 'F' + (i + 1), ownName: true }, show: true })), ...more })
const order = (b, p) => b.boardFrames(p).map(f => f.s ? f.s.name : b.uploads.get(f.id).filename)

test('a board from the words of the owner: these mockups, square, dark, PDF', async () => {
  const p = caseOf(4), b = studio(p)
  const done = await b.run([['scene_set_board', { frames: [3, 1, 4], format: 'square', background: 'dark', strip: 'shades' }], ['scene_export_board', { format: 'pdf' }]])
  assert.deepEqual(order(b, p), ['F3', 'F1', 'F4'])
  assert.equal(b.page(), 'board')
  assert.deepEqual(b.exported, [{ format: 'pdf', longSide: undefined }])
  assert.equal(done.at(-1), 'agentContext.sentToDownloads name=Case board.pdf')
  assert.deepEqual(b.state(), { open: true, format: 'square', background: 'dark', strip: 'shades', strips: ['columns', 'rows', 'proportions', 'shades'],
    tiles: ['1 logo', '2 colors', '3 frame 3 F3', '4 frame 1 F1', '5 frame 4 F4'], room: 9 })
})
test('all edits of one request are one step of undo', async () => {
  const p = caseOf(3), b = studio(p)
  await b.run([['scene_set_board', { format: 'square', swap: [1, 4] }], ['scene_set_board', { background: 'dark' }]])
  assert.equal(b.state().tiles[3], '4 logo')
  await b.run([['scene_set_board', { background: 'light', swap: [1, 2] }]])
  assert.ok(b.undo())
  assert.equal(b.state().background, 'dark')
  assert.equal(b.state().tiles[3], '4 logo')
  await b.run([['scene_history', { action: 'undo' }]])
  assert.equal(p.board, undefined)
  await assert.rejects(b.run([['scene_history', { action: 'undo' }]]), /theEditHistoryIsEmpty/)
})
test('a picture comes from an attachment of the message or a brand kit, and changes or leaves by its number', async () => {
  const p = caseOf(2), b = studio(p), media = [{ name: 'clip.mp4', photo: null }, { name: 'a.jpg', photo: { img: b.picture(0) } }]
  await b.run([['scene_board_picture', { attachment: 2, tile: 3 }], ['scene_board_picture', { kit: 'Acme' }]], media)
  assert.deepEqual(order(b, p), ['a.jpg', 'F2', 'F1', 'Mark'])
  assert.deepEqual(b.state().tiles.slice(2), ['3 picture 1 (fill)', '4 frame 2 F2', '5 frame 1 F1', '6 picture 2 (fit)'])
  await b.run([['scene_board_picture', { picture: 1, fit: 'fit' }], ['scene_set_board', { frames: [2] }]])
  assert.deepEqual(order(b, p), ['F2', 'a.jpg', 'Mark'], 'choosing frames keeps the pictures')
  assert.match(b.state().tiles[3], /picture 1 \(fit\)/)
  await b.run([['scene_board_picture', { picture: 1, remove: true }]])
  assert.deepEqual(order(b, p), ['F2', 'Mark'])
  for (const args of [{ attachment: 1 }, { attachment: 3 }]) await assert.rejects(b.run([['scene_board_picture', args]], media), /noAttachment/)
  for (const args of [{ fit: 'fit' }, { picture: 1 }, { attachment: 2, picture: 1, fit: 'fit' }, { attachment: 2, remove: true }]) await assert.rejects(b.run([['scene_board_picture', args]], media), /chooseImage/)
  await assert.rejects(b.run([['scene_board_picture', { picture: 5, remove: true }]]), /noImage/)
})
test('what does not fit is refused with a reason, and the board stays as it was', async () => {
  const p = caseOf(14), b = studio(p), media = [{ name: 'a.jpg', photo: { img: b.picture(0) } }, { name: 'b.heic', photo: { error: 'Save it as PNG or JPG.' } }]
  await assert.rejects(b.run([['scene_board_picture', { attachment: 1 }]], media), /upTo count=12/)
  assert.equal(b.uploads.size, 1, 'a picture that does not fit is not kept')
  await assert.rejects(b.run([['scene_set_board', { frames: [1, 99] }]]), /thereIsNoSuchFrame/)
  await assert.rejects(b.run([['scene_set_board', { frames: [1, 2], swap: [1, 5], format: 'square' }]]), /noTile/)
  assert.equal(p.board, undefined)
  assert.equal(b.page(), 'editor')
  await b.run([['scene_set_board', { frames: [1, 2] }]])
  await assert.rejects(b.run([['scene_board_picture', { attachment: 2 }]], media), /Save it as PNG or JPG/)
  assert.deepEqual(order(b, p), ['F1', 'F2'])
  await b.run([['scene_board_picture', { attachment: 1 }]], media)
  await assert.rejects(b.run([['scene_set_board', { frames: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] }]]), /upTo count=12/)
})
test('a board needs a saved case, and a file that was not made is not reported', async () => {
  await assert.rejects(studio(caseOf(2), 'projects').run([['scene_set_board', { format: 'square' }]]), /openCase/)
  const draft = studio(caseOf(1))
  draft.draft()
  assert.equal(draft.state(), undefined)
  await assert.rejects(draft.run([['scene_set_board', { format: 'square' }]]), /saveToCase/)
  const b = studio(caseOf(2))
  b.noFile()
  await assert.rejects(b.run([['scene_export_board', { format: 'png' }]]), /theExportDidNotFinish/)
})
test('a strip that needs colors says so', async () => {
  await assert.rejects(studio(caseOf(2, { colors: [] })).run([['scene_set_board', { strip: 'rows' }]]), /kitNote/)
  await assert.rejects(studio(caseOf(2, { colors: ['#112233'] })).run([['scene_set_board', { strip: 'rows' }]]), /noStrip/)
})
