import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
const read = name => readFileSync(new URL('../../' + name, import.meta.url), 'utf8')
const { svgPath, roundBox, pdfFile, pdfPath, boardNeighbor } = new Function(
  read('src/board-svg.js') + read('src/case-board-export.js') + read('src/case-board-view.js') + '\nreturn { svgPath, roundBox, pdfFile, pdfPath, boardNeighbor }')()
const near = (a, b) => assert.ok(a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) < 1e-3), a + ' is not ' + b)
const last = path => path.at(-1).slice(-2)

test('a path becomes absolute moves, lines and curves', () => {
  assert.deepEqual(svgPath('m1 2 3 4h5v-6z'), [['M', 1, 2], ['L', 4, 6], ['L', 9, 6], ['L', 9, 0], ['Z']])
  // After Z the pen stands where the figure began.
  assert.deepEqual(svgPath('M10 10h5zl1 1').at(-1), ['L', 11, 11])
  // S mirrors the handle of the curve before it, T that of the Q before it.
  assert.deepEqual(svgPath('M0 0C0 5 5 10 10 10S20 5 20 0').at(-1), ['C', 15, 10, 20, 5, 20, 0])
  near(svgPath('M0 0Q5 10 10 0T20 0').at(-1).slice(1), [10 + 10 / 3, -20 / 3, 20 - 10 / 3, -20 / 3, 20, 0])
  assert.throws(() => svgPath('L1 1'))
  assert.throws(() => svgPath('M1'))
})
test('an arc keeps its circle, also with its flags written together', () => {
  const half = svgPath('M0 0A5 5 0 0 1 10 0')
  assert.equal(half.length, 3)
  near(half[1].slice(-2), [5, -5])
  near(last(half), [10, 0])
  near(svgPath('M0 0a5 5 0 0110 0').flat().filter(Number.isFinite), half.flat().filter(Number.isFinite))
  near(last(svgPath('M0 0a5 5 0 01.5.5')), [.5, .5])
})
test('a tile with round corners touches its four sides', () => {
  const points = roundBox(10, 20, 100, 50, 8, 8).flatMap(([, ...p]) => p), xs = points.filter((_, i) => i % 2 === 0), ys = points.filter((_, i) => i % 2)
  assert.deepEqual([Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)], [10, 110, 20, 70])
  assert.equal(pdfPath([['M', 1, 2], ['L', 3, 4.123456], ['Z']]), '1 2 m\n3 4.1235 l\nh')
})
test('every object of the PDF stands where its table says', async () => {
  const blob = pdfFile([{ dict: '/Type /Catalog /Pages 2 0 R' }, { dict: '/Type /Pages /Kids [3 0 R] /Count 1' }, { dict: '/Type /Page' }, { dict: '', data: new Uint8Array([0, 200, 255]) }])
  const text = Buffer.from(await blob.arrayBuffer()).toString('latin1'), start = +text.match(/startxref\n(\d+)/)[1], lines = text.slice(start).split('\n')
  assert.equal(blob.type, 'application/pdf')
  assert.deepEqual(lines.slice(0, 2), ['xref', '0 5'])
  for (let i = 1; i < 5; i++) {
    assert.equal(lines[i + 2].length, 19)
    assert.ok(text.slice(parseInt(lines[i + 2])).startsWith(i + ' 0 obj\n'), 'object ' + i)
  }
  assert.match(text, /\/Length 3>>\nstream\n\x00\xc8\xff\nendstream/)
})
test('an arrow finds the neighbor with the longest common edge', () => {
  const tiles = [{ x: 0, y: 0, w: .5, h: 1 }, { x: .5, y: 0, w: .5, h: .3 }, { x: .5, y: .3, w: .5, h: .7 }]
  assert.equal(boardNeighbor(tiles, 0, 'ArrowRight'), 2)
  assert.equal(boardNeighbor(tiles, 1, 'ArrowDown'), 2)
  assert.equal(boardNeighbor(tiles, 1, 'ArrowLeft'), 0)
  assert.equal(boardNeighbor(tiles, 0, 'ArrowLeft'), -1)
})
