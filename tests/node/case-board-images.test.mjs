import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
const read = name => readFileSync(new URL('../../' + name, import.meta.url), 'utf8')
// A picture made of one color, or of what paint(x, y) returns.
const picture = (width, height, paint) => ({ width, height, paint })
const surface = (w, h) => {
  let img
  return { drawImage: v => { img = v }, getImageData: () => {
    const data = new Uint8ClampedArray(w * h * 4)
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data.set(img.paint(x / w, y / h), (y * w + x) * 4)
    return { data }
  } }
}
function studio() {
  const uploads = new Map(), app = { project: null, uploads, files: {}, shown: 0 }
  const board = new Function('app', 'uploads', 'surface', `
    const markDirty = () => {}, tr = (key, values = {}) => key + Object.entries(values).map(([k, v]) => ' ' + k + '=' + v).join('')
    const logoSource = img => img.svg, brandKits = [], $ = () => null, portfolioShot = f => f.s
    const importFormat = async file => file.format
    const decodeArtwork = async file => { if (file.error) throw Object.assign(Error(file.error), { name: file.fault || 'Error' }); return file.img }
    const storeBrandImage = (img, name) => { img.filename = name; const id = 'asset' + uploads.size; uploads.set(id, img); return id }
    const boardShown = () => false
    let project
    ${read('src/case-board.js')}
    ${read('src/case-board-images.js')}
    return { open: p => { project = p }, trouble: () => boardTrouble.text, boardFrames, boardContent, boardOf, boardSwap, boardMost, boardFill, editBoard, undoBoard, addBoardFiles, addedPictures, fitPicture, pictureRecord, picturePlace, pictureGround, picturePale, boardWithHole }`)(app, uploads, surface)
  return { ...board, uploads }
}
const photo = () => picture(4000, 3000, () => [90, 60, 40, 255])
const cutout = () => picture(1000, 1000, x => x > .2 && x < .8 ? [20, 20, 20, 255] : [0, 0, 0, 0])
const file = (name, img, more) => ({ name, img, ...more })
const caseOf = n => ({ name: 'Case', frames: Array.from({ length: n }, (_, i) => ({ s: { n: i }, show: true })) })
const names = (b, p) => b.boardFrames(p).map(f => f.s ? f.s.n : b.uploads.get(f.id).filename)

test('files join the board in their order in one step, and undo takes them off', async () => {
  const b = studio(), p = caseOf(2)
  b.open(p)
  await b.addBoardFiles([file('a.jpg', photo()), file('b.png', cutout())])
  assert.deepEqual(names(b, p), [0, 1, 'a.jpg', 'b.png'])
  assert.deepEqual(p.board.images.map(v => !!v.fit), [false, true], 'a photo fills its tile, a cutout stands in the middle')
  assert.ok(b.undoBoard(p))
  assert.equal(p.board, undefined)
  assert.ok(b.undoBoard(p, true))
  assert.deepEqual(names(b, p), [0, 1, 'a.jpg', 'b.png'])
})
test('a board has 12 mockups and pictures at most, and the rest is named', async () => {
  const b = studio(), p = caseOf(10)
  b.open(p)
  await b.addBoardFiles(['a', 'b', 'c'].map(name => file(name, photo())))
  assert.deepEqual(names(b, p).slice(-3), [9, 'a', 'b'])
  assert.equal(b.trouble(), 'board.addedSome count=2 total=3 most=12')
  assert.equal(b.uploads.size, 2, 'a picture that did not fit is not kept')
})
test('a file that cannot be read says why and leaves the board as it was', async () => {
  const b = studio(), p = caseOf(2)
  b.open(p)
  await b.addBoardFiles([file('a.heic', null, { error: 'Couldn’t open HEIC on this device. Save it as PNG or JPG.' })])
  assert.equal(b.trouble(), 'Couldn’t open HEIC on this device. Save it as PNG or JPG.')
  assert.equal(p.board, undefined)
  assert.ok(!b.undoBoard(p))
  await b.addBoardFiles([file('b.png', null, { error: 'x', fault: 'EncodingError' }), file('c.jpg', photo())])
  assert.deepEqual(names(b, p), [0, 1, 'c.jpg'])
  assert.equal(b.trouble(), 'board.notAdded name=b.png reason=artwork.cannotOpenImage')
})
test('a file dropped on a tile takes its place, and that tile goes to the last one', async () => {
  for (const kit of [false, true]) {
    const b = studio(), p = { ...caseOf(4), ...(kit && { mark: 'logo' }) }
    b.open(p)
    if (kit) b.uploads.set('logo', cutout())
    const { tiles } = b.boardWithHole(b.boardContent(p)), at = tiles.findIndex(t => t.index === 1)
    assert.equal(tiles.filter(t => t.type === 'hole').length, 1)
    await b.addBoardFiles([file('a.jpg', photo()), file('b.jpg', photo())], at)
    assert.deepEqual(names(b, p), [0, 'a.jpg', 2, 3, 1, 'b.jpg'])
  }
})
test('a dropped file can take the tile of the logo', async () => {
  const b = studio(), p = { ...caseOf(2), mark: 'logo' }
  b.open(p)
  b.uploads.set('logo', cutout())
  await b.addBoardFiles([file('a.jpg', photo())], 0)
  assert.deepEqual(b.boardContent(p).tiles.map(t => t.type), ['image', 'mockup', 'mockup', 'logo'])
})
test('a picture trades places with any tile and works without a mockup', async () => {
  const b = studio(), p = caseOf(0)
  b.open(p)
  await b.addBoardFiles([file('a.jpg', photo()), file('b.jpg', photo())])
  assert.deepEqual(b.boardContent(p).tiles.map(t => t.type), ['image', 'image'])
  b.editBoard(p, b.boardSwap(b.boardContent(p), 0, 1))
  assert.deepEqual(names(b, p), ['b.jpg', 'a.jpg'])
  b.editBoard(p, { frames: [] })
  assert.deepEqual(names(b, p), [])
  assert.ok(!('images' in p.board))
})
test('Fill and Fit change one picture and leave the earlier state alone', async () => {
  const b = studio(), p = caseOf(1)
  b.open(p)
  await b.addBoardFiles([file('a.jpg', photo())])
  const [, item] = b.boardFrames(p)
  b.editBoard(p, { frames: b.fitPicture(b.boardFrames(p), item, true) })
  assert.equal(p.board.images[0].fit, true)
  b.undoBoard(p)
  assert.ok(!('fit' in p.board.images[0]))
})
test('Fill covers the tile from the center, Fit shows all of the picture with room around it', () => {
  const b = studio(), id = 'a'
  b.uploads.set(id, photo())
  const fill = b.picturePlace({ id }, 300, 300), fit = b.picturePlace({ id, fit: true }, 300, 300)
  assert.ok(Math.abs(3000 * fill.k - 300) < 1e-9 && Math.abs(fill.x + 50) < 1e-9 && Math.abs(fill.y) < 1e-9)
  assert.ok(Math.abs(4000 * fit.k - 300 * b.boardFill) < 1e-9 && Math.abs(fit.y * 2 + 3000 * fit.k - 300) < 1e-9)
})
test('an opaque logo of a kit stands on its own paper, a pale one is known as pale', () => {
  const b = studio()
  b.uploads.set('logo', picture(400, 400, (x, y) => Math.hypot(x - .5, y - .5) < .2 ? [200, 0, 0, 255] : [255, 255, 255, 255]))
  const item = b.pictureRecord('logo', {}, true)
  assert.deepEqual(item, { id: 'logo', fit: true })
  assert.equal(b.pictureGround(item, '#e6daca'), '#ffffff')
  assert.equal(b.pictureGround({ id: 'logo' }, '#e6daca'), '#e6daca')
  assert.ok(b.picturePale(item))
  b.uploads.set('photo', photo())
  assert.ok(!b.picturePale({ id: 'photo' }))
})
test('a case without pictures keeps what it kept before', () => {
  const b = studio(), p = caseOf(3)
  b.editBoard(p, { ground: 'dark' })
  assert.deepEqual(Object.keys(p.board).sort(), ['colors', 'format', 'ground', 'logo', 'strip'])
})
test('a picture whose file is gone leaves no empty tile', () => {
  const b = studio(), p = caseOf(1)
  b.uploads.set('a', photo())
  b.editBoard(p, { frames: [...p.frames, { id: 'a', key: 1 }, { id: 'lost', key: 2 }] })
  assert.deepEqual(b.boardContent(p).tiles.map(t => t.type), ['mockup', 'image'])
})
test('a case that is added to other saved work takes its pictures along under their new names', () => {
  const source = read('src/save-recovery.js'), from = source.indexOf('function renumber('), to = source.indexOf('\n}\n', from) + 2
  const renumber = new Function(source.slice(from, to) + '\nreturn renumber')()
  const saved = { projects: [{ frames: [{ s: { bg: 1 } }], board: { format: 'wide', images: [{ id: 'asset0', tile: 2, key: 1 }, { id: 'asset4', tile: 3, key: 2, fit: true }] } }] }
  renumber(saved, new Map([['asset0', 'asset9']]), new Map())
  assert.deepEqual(saved.projects[0].board.images, [{ id: 'asset9', tile: 2, key: 1 }, { id: 'asset4', tile: 3, key: 2, fit: true }])
})
