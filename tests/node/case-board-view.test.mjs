import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
const source = readFileSync(new URL('../../src/case-board-view.js', import.meta.url), 'utf8')
// The real mountBoard on a page of stand-ins. The timers and the size of the sheet wait for the test.
function page() {
  const timers = [], watches = [], works = [], painted = []
  class Watch { constructor(call) { this.call = call } observe(el) { this.el = el; watches.push(this) } disconnect() {} }
  class Work { constructor() { this.signal = { aborted: false }; works.push(this) } abort() { this.signal.aborted = true } }
  const mountBoard = new Function('ResizeObserver', 'AbortController', 'setTimeout', 'clearTimeout', 'painted', `
    const page = 'board', project = { boardView: true }, frames = () => [], boardContent = () => ({ tiles: [], shots: [], frames: [] })
    const bindBoardDrop = () => {}
    ${source}
    paintBoard = async (content, faces, picks, signal) => { painted.push(signal) }
    return mountBoard`)(Watch, Work, call => timers.push(call), id => { timers[id - 1] = null }, painted)
  const board = () => {
    const sheet = { isConnected: true }, area = { isConnected: true }
    return { sheet, area, querySelector: name => name === '.boardSheet' ? sheet : area, querySelectorAll: () => [] }
  }
  return { mountBoard, board, watches, painted, run: () => { for (const call of timers.splice(0)) call?.() } }
}

test('a board that left the page does not stop the drawing of the next one', () => {
  const p = page(), first = p.board(), next = p.board()
  p.mountBoard(first)
  p.watches[0].call()
  // The window changed its size, and the page was drawn again before the first board answered.
  p.run()
  p.watches[0].call()
  first.sheet.isConnected = first.area.isConnected = false
  p.mountBoard(next)
  p.watches[1].call()
  p.run()
  assert.equal(p.painted.at(-1).aborted, false)
  assert.equal(p.painted.length, 2)
})
test('a sheet that was replaced inside the same page does not draw either', () => {
  const p = page(), board = p.board()
  p.mountBoard(board)
  p.watches[0].call()
  board.sheet.isConnected = false
  p.run()
  assert.equal(p.painted.length, 0)
})
test('a change of the board and an undo take the reason under the buttons away', () => {
  const view = new Function(`
    let boardTrouble, changed = true, project = {}, drawn = 0
    const dlg = {}, editBoard = () => changed, undoBoard = () => changed
    ${source}
    refreshBoard = () => { drawn++ }
    return { step(call, works) { changed = works; boardTrouble = { of: project, text: 'Added 0 of 1' }; call === 'undo' ? undoBoardView() : changeBoard({}); return boardTrouble.text }, drawn: () => drawn }`)()
  assert.equal(view.step('undo', true), '')
  assert.equal(view.step('change', true), '')
  assert.equal(view.step('undo', false), 'Added 0 of 1', 'nothing changed, so the reason stays')
  assert.equal(view.drawn(), 2)
})
