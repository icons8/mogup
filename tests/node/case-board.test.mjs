import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const source = readFileSync(new URL('../../src/case-board.js', import.meta.url), 'utf8')
let marked = 0
const board = Function('markDirty', source + '\nreturn {boardTiles, boardRects, boardSize, boardOf, boardFrames, editBoard, undoBoard, boardWindow, logoGround, boardGap, boardMost, boardOrder, boardSwap, stripCells, stripsOf, stripWhitish, tileAspect, withWhite, groundTones, boardColors, boardStrips, oklab}')(() => marked++)
const kits = [[true, true], [true, false], [false, true], [false, false]]
const formats = ['square', 'wide']
const area = t => t.w * t.h

test('tiles fill the whole board without holes or overlaps for 0 to 12 mockups', () => {
  for (const format of formats) for (const [logo, colors] of kits) for (let mockups = 0; mockups <= 12; mockups++) {
    const where = `${format}, ${mockups} mockups, logo ${logo}, colors ${colors}`
    const tiles = board.boardTiles({format, logo, colors, mockups})
    assert.equal(tiles.length, mockups + logo + colors, where)
    assert.deepEqual(tiles.filter(t => t.type === 'mockup').map(t => t.index), Array.from({length: mockups}, (_, i) => i), where)
    if (!tiles.length) continue
    assert.ok(Math.abs(tiles.reduce((sum, t) => sum + area(t), 0) - 1) < 1e-9, 'area, ' + where)
    for (const [i, a] of tiles.entries()) {
      assert.ok(a.x >= 0 && a.y >= 0 && a.x + a.w <= 1 + 1e-9 && a.y + a.h <= 1 + 1e-9, 'inside, ' + where)
      for (const b of tiles.slice(i + 1)) assert.ok(Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) < 1e-9 ||
        Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) < 1e-9, 'overlap, ' + where)
    }
  }
})
test('the first mockup has the largest tile and the sizes differ', () => {
  for (const format of formats) for (const [logo, colors] of kits) for (let mockups = 1; mockups <= 12; mockups++) {
    const tiles = board.boardTiles({format, logo, colors, mockups}), shots = tiles.filter(t => t.type === 'mockup')
    const where = `${format}, ${mockups} mockups, logo ${logo}, colors ${colors}`
    assert.ok(shots.every(t => area(t) <= area(shots[0]) + 1e-9), where)
    if (tiles.length > 2) assert.ok(new Set(tiles.map(t => area(t).toFixed(6))).size > 1, where)
  }
})
test('three to five mockups stand on tiles close to a square, so none is lost in a long one', () => {
  for (const format of formats) for (const mockups of [3, 4, 5])
    for (const tile of board.boardTiles({format, logo: true, colors: true, mockups})) if (tile.type === 'mockup') {
      const aspect = board.tileAspect(tile, format)
      assert.ok(aspect > .75 && aspect < 1.75, `${format}, ${mockups} mockups: ${aspect}`)
    }
})
test('the same board always gets the same tiles, and no more than 12 mockups', () => {
  const ask = {format: 'wide', logo: true, colors: true, mockups: 12}
  assert.deepEqual(board.boardTiles(ask), board.boardTiles(ask))
  assert.equal(board.boardTiles({...ask, mockups: 40}).length, 14)
})
test('no tile is a thin strip', () => {
  for (const format of formats) for (const [logo, colors] of kits) for (let mockups = 1; mockups <= 12; mockups++) {
    const {w, h} = board.boardSize(format, 1200)
    for (const t of board.boardTiles({format, logo, colors, mockups}).filter(t => t.type === 'mockup')) {
      const ratio = t.w * w / (t.h * h)
      assert.ok(ratio > .4 && ratio < 3.1, `${ratio.toFixed(2)}, ${format}, ${mockups} mockups, logo ${logo}, colors ${colors}`)
    }
  }
})
test('the gap is the same number of pixels everywhere, at any size', () => {
  for (const format of formats) for (const mockups of [0, 1, 2, 4, 5, 7, 10, 12]) for (const long of [700, 1999, 4096, 8192]) {
    const {w, h} = board.boardSize(format, long), gap = Math.round(Math.min(w, h) * board.boardGap)
    const rects = board.boardRects(board.boardTiles({format, logo: true, colors: true, mockups}), w, h)
    const near = (list, start, size, cross, length, full) => {
      for (const a of rects) {
        assert.ok(a[start] >= gap && a[start] + a[size] <= full - gap)
        const next = rects.filter(b => b[start] >= a[start] + a[size] && Math.min(a[cross] + a[length], b[cross] + b[length]) > Math.max(a[cross], b[cross]))
        const space = Math.min(full, ...next.map(b => b[start])) - a[start] - a[size]
        assert.equal(space, gap, `${format}, ${mockups} mockups, ${long} px`)
      }
      assert.equal(Math.min(...rects.map(a => a[start])), gap)
    }
    near(rects, 'x', 'w', 'y', 'h', w)
    near(rects, 'y', 'h', 'x', 'w', h)
  }
})
const project = n => ({frames: Array.from({length: n}, (_, i) => ({s: {name: 'f' + i}, show: i !== 1}))})
test('an old case opens as it was and shows its first portfolio frames', () => {
  const p = project(15), before = JSON.stringify(p)
  assert.deepEqual(board.boardOf(p), {format: 'wide', ground: 'light', strip: 'columns', logo: 0, colors: 1})
  const list = board.boardFrames(p)
  assert.equal(list.length, 12)
  assert.ok(!list.includes(p.frames[1]))
  assert.equal(JSON.stringify(p), before)
})
test('the choice, the order and the look stay in the case, undo and redo return them', () => {
  const p = project(5), [a, b, c] = p.frames, clean = JSON.stringify(p)
  marked = 0
  assert.ok(board.editBoard(p, {frames: [c, a, b]}))
  assert.ok(board.editBoard(p, {ground: 'dark'}))
  assert.ok(!board.editBoard(p, {ground: 'dark'}), 'nothing changed, nothing to undo')
  assert.equal(marked, 2)
  // As after a save and a reload.
  const again = JSON.parse(JSON.stringify(p))
  assert.deepEqual(board.boardFrames(again).map(f => f.s.name), ['f2', 'f0', 'f1'])
  assert.deepEqual(board.boardOf(again), {format: 'wide', ground: 'dark', strip: 'columns', logo: 0, colors: 1})
  // The order of the case itself does not change the board.
  p.frames.reverse()
  assert.deepEqual(board.boardFrames(p), [c, a, b])
  p.frames.reverse()
  assert.ok(board.undoBoard(p))
  assert.equal(board.boardOf(p).ground, 'light')
  assert.ok(board.undoBoard(p))
  assert.equal(JSON.stringify(p), clean)
  assert.ok(!board.undoBoard(p))
  assert.ok(board.undoBoard(p, true) && board.undoBoard(p, true))
  assert.deepEqual(board.boardFrames(p), [c, a, b])
  assert.equal(board.boardOf(p).ground, 'dark')
  assert.ok(!board.undoBoard(p, true))
})
test('an empty choice stays empty, and undo does not bring back a deleted frame', () => {
  const p = project(4), [a, , c] = p.frames
  board.editBoard(p, {frames: [a, c]})
  board.editBoard(p, {frames: []})
  assert.deepEqual(board.boardFrames(p), [])
  p.frames.splice(0, 1)
  board.undoBoard(p)
  assert.deepEqual(board.boardFrames(p), [c])
})
test('a picture keeps the whole object in the tile', () => {
  for (const tile of [.5, .75, 1, 1.6, 2.5]) for (const aspect of [.8, 1, 1.5])
    for (const box of [{x: .3, y: .3, w: .3, h: .3}, {x: 0, y: .1, w: .95, h: .5}, {x: .7, y: 0, w: .3, h: 1}]) {
      const part = board.boardWindow(aspect, box, tile), where = JSON.stringify({tile, aspect, box, part})
      assert.ok(Math.abs(part.w * aspect / part.h - tile) < 1e-9, 'proportions ' + where)
      assert.ok(part.x <= box.x + 1e-9 && part.y <= box.y + 1e-9 && part.x + part.w >= box.x + box.w - 1e-9 && part.y + part.h >= box.y + box.h - 1e-9, where)
    }
  assert.deepEqual(board.boardWindow(1.5, {x: .4, y: .4, w: .2, h: .2}, 1.5), {x: 0, y: 0, w: 1, h: 1})
})
test('a logo stands on the brand color it reads best on', () => {
  const colors = ['#2b1420', '#22f5bd', '#f96a2c']
  assert.equal(board.logoGround({paper: null, ink: [43, 20, 32]}, colors), '#22f5bd')
  assert.equal(board.logoGround({paper: null, ink: [255, 255, 255]}, colors), '#2b1420')
  assert.equal(board.logoGround({paper: null, ink: [255, 255, 255]}, ['#ffe14d']), '#181a1c')
  assert.equal(board.logoGround({paper: null, ink: [20, 20, 20]}, []), '#ffffff')
  assert.equal(board.logoGround({paper: [250, 250, 250], ink: [0, 0, 0]}, colors), '#fafafa')
})
test('the logo stands at the top left and the colors right under it, of the same width', () => {
  for (const format of formats) for (let mockups = 0; mockups <= 12; mockups++) {
    const [logo, colors] = board.boardTiles({format, logo: true, colors: true, mockups}), where = `${format}, ${mockups} mockups`
    assert.deepEqual([logo.type, logo.x, logo.y, colors.type, colors.x], ['logo', 0, 0, 'colors', 0], where)
    assert.ok(Math.abs(colors.y - logo.h) < 1e-9 && logo.w === colors.w, where)
  }
})
test('any two tiles trade places, and the board keeps it', () => {
  for (const [logo, colors] of kits) for (const mockups of [1, 2, 5, 12]) {
    const p = project(14), order = () => {
      const {logo: a, colors: b} = board.boardOf(p), frames = board.boardFrames(p)
      return {order: board.boardOrder({logo, colors, mockups: frames.length, seats: {logo: a, colors: b}}), frames, seats: {logo: a, colors: b}}
    }
    const named = ({order, frames}) => order.map(v => Number.isInteger(v) ? frames[v].s.name : v)
    board.editBoard(p, {frames: p.frames.slice(0, mockups)})
    const count = named(order()).length
    for (let a = 0; a < count; a++) for (let b = 0; b < count; b++) if (a !== b) {
      const now = order(), want = named(now)
      ;[want[a], want[b]] = [want[b], want[a]]
      assert.ok(board.editBoard(p, board.boardSwap(now, a, b)))
      assert.deepEqual(named(order()), want, JSON.stringify({logo, colors, mockups, a, b}))
      assert.ok(board.undoBoard(p))
      assert.deepEqual(named(order()), named(now))
      board.undoBoard(p, true)
    }
  }
})
test('a logo moved to the last place stays on the board when mockups are taken off', () => {
  for (const mockups of [0, 1, 3]) for (const seats of [{logo: 13, colors: 12}, {logo: 12, colors: 13}, {logo: 13, colors: 13}]) {
    const order = board.boardOrder({logo: true, colors: true, mockups, seats})
    assert.deepEqual(order.slice().sort(), [...Array.from({length: mockups}, (_, i) => i), 'colors', 'logo'].sort())
  }
})
test('the strip fills its tile in every kind, along the longer side', () => {
  const nine = ['#2b1420', '#22f5bd', '#f96a2c', '#f5cb38', '#73c3e7', '#283772', '#faa8b6', '#ffffff']
  for (const kind of board.boardStrips) for (let n = 1; n <= 8; n++) for (const [w, h] of [[6, 2.5], [3, 5]]) {
    const cells = board.stripCells(nine.slice(0, n), kind, w, h), where = `${kind}, ${n} colors`
    assert.equal(cells.length, kind === 'shades' ? n * 4 : n, where)
    assert.ok(Math.abs(cells.reduce((sum, c) => sum + area(c), 0) - 1) < 1e-9, where)
    assert.ok(cells.every(c => /^#[0-9a-f]{6}$/.test(c.color) && c.x + c.w <= 1 + 1e-9 && c.y + c.h <= 1 + 1e-9), where)
  }
  const three = nine.slice(0, 3)
  assert.deepEqual(board.stripCells(three, 'proportions', 6, 2).map(c => +c.w.toFixed(4)), [.6, .25, .15])
  assert.deepEqual(board.stripCells(three, 'proportions', 2, 6).map(c => +c.h.toFixed(4)), [.6, .25, .15])
  assert.ok(board.stripCells(three, 'columns', 2, 6).every(c => c.h === 1))
  assert.ok(board.stripCells(three, 'rows', 6, 2).every(c => c.w === 1))
  assert.deepEqual(board.stripsOf(1), ['columns', 'shades'])
  assert.equal(board.withWhite('#000000', .5), '#636363')
  assert.ok(board.stripWhitish(['#ffffff'], 'columns') && board.stripWhitish(three, 'shades') && !board.stripWhitish(three, 'rows'))
  assert.equal(board.boardColors({colors: [...nine, '#86b89e']}).length, 8)
  assert.equal(board.boardOf({board: {strip: 'zigzag', logo: -1, colors: 'x'}, frames: []}).strip, 'columns')
})
test('neighbors never share a ground, pale objects stand on the darker tones, a photo keeps its own', () => {
  const beside = (a, b) => {
    const x = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), y = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y)
    return x > -1e-6 && y > -1e-6 && (x > 1e-6 || y > 1e-6)
  }
  for (const format of formats) for (const [logo, colors] of kits) for (let mockups = 1; mockups <= 12; mockups++) for (const every of [0, 3, 4]) {
    const tiles = board.boardTiles({format, logo, colors, mockups}), pale = tiles.map(t => t.type === 'mockup' ? !!every && t.index % every === 0 : undefined)
    const got = board.groundTones(tiles, pale), where = `${format}, ${mockups} mockups, logo ${logo}, colors ${colors}, pale ${every}`
    for (const [i, a] of tiles.entries()) {
      assert.equal(got[i] === undefined, a.type !== 'mockup', where)
      for (const [j, b] of tiles.entries()) if (i < j && got[i] && beside(a, b)) assert.notEqual(got[i], got[j], where)
    }
  }
  const tiles = board.boardTiles({format: 'wide', mockups: 3})
  assert.equal(board.oklab(board.groundTones(tiles, [true, false, undefined])[0])[0] < .87, true)
  assert.equal(board.groundTones(tiles, [true, false, undefined])[2], undefined)
})
