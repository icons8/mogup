// The board of a case: its logo, colors and chosen mockups on one picture, square or 4:3.
// The screen and the file use the same numbers: the gap and the corner are parts of the short side,
// and an object takes at most boardFill of the width and the height of its tile.
const boardGap = .016, boardRadius = .02, boardFill = .74
// Mockups and pictures on one board. A case nobody has touched starts with this many mockups too.
const boardMost = 12
const boardFormats = { square: [1, 1], wide: [4, 3] }
const boardSheets = { light: { sheet: '#ffffff', hair: '#0000000f' }, dark: { sheet: '#181a1c', hair: '#ffffff29' } }

// Tiles in cells: x, y, width, height. Square is 12 × 12 cells, 4:3 is 16 × 12. The key is the number of mockups.
// With a brand kit: the logo, the colors under it, then the mockups. The first mockup takes the largest tile.
const boardLayouts = {
  square: {
    1: [[0,0,4,7],[0,7,4,5], [4,0,8,12]],
    2: [[0,0,5,5],[0,5,5,3], [5,0,7,8],[0,8,12,4]],
    3: [[0,0,5,4],[0,4,5,3], [5,0,7,7],[0,7,7,5],[7,7,5,5]],
    4: [[0,0,5,4],[0,4,5,3], [5,0,7,7],[0,7,4,5],[4,7,4,5],[8,7,4,5]],
    5: [[0,0,5,3],[0,3,5,1.5], [5,0,7,8],[0,4.5,5,3.5],[0,8,4,4],[4,8,4,4],[8,8,4,4]],
    6: [[0,0,6,3],[0,3,6,2], [6,0,6,7],[0,5,6,4],[6,7,3,5],[9,7,3,5],[0,9,3,3],[3,9,3,3]],
    7: [[0,0,6,3],[0,3,6,2], [6,0,6,6],[0,5,6,4],[6,6,3,6],[9,6,3,3],[9,9,3,3],[0,9,3,3],[3,9,3,3]],
    8: [[0,0,6,3],[0,3,6,2], [6,0,6,6],[0,5,6,4],[6,6,3,3],[9,6,3,3],[6,9,3,3],[9,9,3,3],[0,9,3,3],[3,9,3,3]],
    9: [[0,0,6,3],[0,3,6,2], [6,0,6,6],[0,5,3,4],[3,8,3,4],[6,6,3,3],[9,6,3,3],[3,5,3,3],[6,9,3,3],[9,9,3,3],[0,9,3,3]],
    10:[[0,0,3,3],[0,3,3,2], [3,0,6,6],[9,0,3,4],[9,4,3,4],[9,8,3,4],[0,5,3,4],[3,6,3,3],[6,6,3,3],[3,9,3,3],[6,9,3,3],[0,9,3,3]],
    11:[[0,0,3,3],[0,3,3,2], [3,0,6,6],[0,5,3,4],[9,0,3,3],[9,3,3,3],[3,6,3,3],[6,6,3,3],[9,6,3,3],[3,9,3,3],[6,9,3,3],[9,9,3,3],[0,9,3,3]],
    12:[[0,0,3,2.5],[0,2.5,3,2], [3,0,6,6],[9,0,3,3],[9,3,3,3],[3,6,3,3],[6,6,3,3],[9,6,3,3],[3,9,3,3],[6,9,3,3],[9,9,3,3],[0,4.5,3,2.5],[0,7,3,2.5],[0,9.5,3,2.5]],
  },
  wide: {
    1: [[0,0,6,7],[0,7,6,5], [6,0,10,12]],
    2: [[0,0,7,4],[0,4,7,3], [7,0,9,12],[0,7,7,5]],
    3: [[0,0,6,4],[0,4,6,2], [6,0,10,6],[0,6,8,6],[8,6,8,6]],
    4: [[0,0,6,4],[0,4,6,2], [6,0,10,7],[0,6,6,6],[6,7,6,5],[12,7,4,5]],
    5: [[0,0,5,4],[0,4,5,2], [5,0,6,7],[5,7,6,5],[0,6,5,6],[11,0,5,6],[11,6,5,6]],
    6: [[0,0,5,4],[0,4,5,2], [5,0,7,7],[5,7,7,5],[0,6,5,6],[12,0,4,4],[12,4,4,4],[12,8,4,4]],
    7: [[0,0,5,4],[0,4,5,2], [5,0,7,7],[0,6,5,6],[5,7,4,5],[12,0,4,4],[12,4,4,4],[12,8,4,4],[9,7,3,5]],
    8: [[0,0,6,3],[0,3,6,2], [6,0,6,7],[6,7,6,5],[0,5,6,4],[12,0,4,5],[12,5,4,4],[12,9,4,3],[0,9,3,3],[3,9,3,3]],
    9: [[0,0,6,3],[0,3,6,2], [6,0,6,7],[0,5,6,4],[12,0,4,5],[12,5,4,4],[6,7,3,5],[9,7,3,5],[0,9,3,3],[12,9,4,3],[3,9,3,3]],
    10:[[0,0,6,3],[0,3,6,2], [6,0,6,7],[0,5,6,4],[6,7,3,5],[9,7,3,5],[12,0,4,3],[12,3,4,3],[12,6,4,3],[12,9,4,3],[0,9,3,3],[3,9,3,3]],
    11:[[0,0,6,3],[0,3,6,2], [6,0,6,6],[0,5,6,4],[12,0,4,5],[12,5,4,4],[12,9,4,3],[6,6,3,3],[9,6,3,3],[6,9,3,3],[9,9,3,3],[0,9,3,3],[3,9,3,3]],
    12:[[0,0,6,3],[0,3,6,2], [6,0,6,6],[12,0,4,5],[12,5,4,4],[0,5,3,4],[3,8,3,4],[12,9,4,3],[6,6,3,3],[9,6,3,3],[6,9,3,3],[9,9,3,3],[3,5,3,3],[0,9,3,3]],
  },
}
// Without a brand kit: mockups only.
const boardPlain = {
  square: {
    1: [[0,0,12,12]],
    2: [[0,0,12,7],[0,7,12,5]],
    3: [[0,0,12,8],[0,8,8,4],[8,8,4,4]],
    4: [[0,0,7,8],[7,4,5,8],[0,8,7,4],[7,0,5,4]],
    5: [[0,0,7,7],[7,4,5,8],[0,7,4,5],[7,0,5,4],[4,7,3,5]],
    6: [[0,0,7,7],[7,3,5,5],[0,7,4,5],[7,8,5,4],[7,0,5,3],[4,7,3,5]],
    7: [[0,0,7,6],[7,3,5,5],[0,6,4,6],[7,8,5,4],[7,0,5,3],[4,8,3,4],[4,6,3,2]],
    8: [[0,0,6,7],[6,7,6,5],[6,0,6,3],[0,7,3,5],[6,3,3,4],[9,3,3,4],[3,9,3,3],[3,7,3,2]],
    9: [[0,0,6,6],[6,7,6,5],[6,0,6,3],[6,3,3,4],[9,3,3,4],[3,6,3,4],[0,6,3,3],[0,9,3,3],[3,10,3,2]],
    10:[[0,0,6,6],[6,0,6,4],[6,7,3,5],[9,4,3,5],[3,6,3,4],[6,4,3,3],[9,9,3,3],[0,6,3,3],[0,9,3,3],[3,10,3,2]],
    11:[[0,0,6,6],[6,0,6,3],[6,7,3,5],[6,3,3,4],[3,6,3,4],[9,3,3,3],[9,6,3,3],[9,9,3,3],[0,6,3,3],[0,9,3,3],[3,10,3,2]],
    12:[[0,0,6,5],[6,7,3,5],[6,3,3,4],[0,5,3,4],[3,8,3,4],[6,0,4,3],[9,3,3,3],[9,6,3,3],[9,9,3,3],[0,9,3,3],[3,5,3,3],[10,0,2,3]],
  },
  wide: {
    1: [[0,0,16,12]],
    2: [[0,0,9,12],[9,0,7,12]],
    3: [[0,0,10,12],[10,0,6,7],[10,7,6,5]],
    4: [[0,0,7,12],[7,0,9,5],[7,5,6,7],[13,5,3,7]],
    5: [[0,0,6,12],[6,5,6,7],[6,0,6,5],[12,0,4,7],[12,7,4,5]],
    6: [[0,0,6,8],[6,5,6,7],[6,0,6,5],[12,0,4,7],[0,8,6,4],[12,7,4,5]],
    7: [[5,4,6,8],[0,0,5,8],[11,0,5,6],[5,0,6,4],[0,8,5,4],[11,8,5,4],[11,6,5,2]],
    8: [[0,0,5,8],[11,5,5,7],[5,4,6,5],[11,0,5,5],[5,0,6,4],[0,8,5,4],[8,9,3,3],[5,9,3,3]],
    9: [[0,0,5,7],[5,4,6,5],[0,7,5,5],[11,4,5,5],[5,0,6,4],[11,0,5,4],[11,9,5,3],[8,9,3,3],[5,9,3,3]],
    10:[[0,0,5,7],[5,0,7,4],[0,7,5,5],[5,4,4,5],[12,0,4,5],[12,5,4,4],[9,4,3,5],[8,9,4,3],[12,9,4,3],[5,9,3,3]],
    11:[[0,0,6,7],[6,7,6,5],[12,0,4,5],[6,0,6,3],[12,5,4,4],[0,7,3,5],[6,3,3,4],[9,3,3,4],[12,9,4,3],[3,9,3,3],[3,7,3,2]],
    12:[[0,0,6,6],[6,7,6,5],[12,0,4,5],[6,0,6,3],[12,5,4,4],[6,3,3,4],[9,3,3,4],[3,6,3,4],[12,9,4,3],[0,6,3,3],[0,9,3,3],[3,10,3,2]],
  },
}
// Without only one of the two, the other takes the room of both.
function boardBoxes(format, logo, colors, mockups) {
  const cols = format === 'wide' ? 16 : 12
  if (!logo && !colors) return boardPlain[format][mockups] || []
  if (!mockups) return logo && colors ? [[0,0,cols,7], [0,7,cols,5]] : [[0,0,cols,12]]
  const [first, second, ...rest] = boardLayouts[format][mockups]
  if (logo && colors) return [first, second, ...rest]
  // One mockup on a square: a wide tile above it, not a narrow one along the whole side.
  if (format === 'square' && mockups === 1) return [[0,0,12,4], [0,4,12,8]]
  return [[first[0], first[1], first[2], first[3] + second[3]], ...rest]
}
// Which tile stands on which place: 'logo', 'colors' or the number of a mockup. The logo and the colors have
// places of their own, counted among all the tiles, and the mockups take the rest in their order.
function boardOrder({ logo, colors, mockups, seats = { logo: 0, colors: 1 } }) {
  const count = mockups + !!logo + !!colors, last = count - 1
  let first = seats.logo, second = seats.colors
  // A place counts both of them, also when the kit has only one.
  if (!colors && second < first) first--
  if (!logo && first < second) second--
  first = Math.min(first, last)
  second = Math.min(second, last)
  if (logo && colors && first === second) second = first === last ? last - 1 : last
  let next = 0
  return Array.from({ length: count }, (_, i) => logo && i === first ? 'logo' : colors && i === second ? 'colors' : next++)
}
// Two tiles trade places. Returns the change for editBoard.
function boardSwap({ order, frames, seats }, a, b) {
  const next = order.slice()
  ;[next[a], next[b]] = [next[b], next[a]]
  const logo = next.indexOf('logo'), colors = next.indexOf('colors'), change = { frames: next.filter(Number.isInteger).map(i => frames[i]) }
  if (logo >= 0) change.logo = colors < 0 && logo >= seats.colors ? logo + 1 : logo
  if (colors >= 0) change.colors = logo < 0 && colors >= seats.logo ? colors + 1 : colors
  return change
}
// The tiles of a board as parts of its width and height, in the order of their places.
function boardTiles({ format = 'wide', logo = false, colors = false, mockups = 0, seats }) {
  mockups = Math.min(mockups, boardMost)
  const cols = format === 'wide' ? 16 : 12, boxes = boardBoxes(format, logo, colors, mockups)
  return boardOrder({ logo, colors, mockups, seats }).map((tile, i) => {
    const [x, y, w, h] = boxes[i]
    return { ...(Number.isInteger(tile) ? { type: 'mockup', index: tile } : { type: tile }), x: x / cols, y: y / 12, w: w / cols, h: h / 12 }
  })
}
function boardSize(format, long) {
  const [w, h] = boardFormats[format] || boardFormats.wide
  return { w: long, h: Math.round(long * h / w) }
}
// Whole pixels. The gap is the same number everywhere, along the edge too.
function boardRects(tiles, width, height) {
  const gap = Math.max(1, Math.round(Math.min(width, height) * boardGap)), near = Math.floor(gap / 2), far = gap - near
  // Two neighbors must round one line the same way.
  const edge = (part, size) => far + Math.round(part * (size - gap) + 1e-6)
  return tiles.map(({ x, y, w, h }) => {
    const left = edge(x, width) + near, top = edge(y, height) + near
    return { x: left, y: top, w: edge(x + w, width) - far - left, h: edge(y + h, height) - far - top }
  })
}

// What the case keeps: the format, the background, the color strip and the places of the logo and the colors
// in project.board, the place of a mockup in the tile of its frame. A case nobody has touched keeps nothing
// and shows its first frames. A picture of the person is a record in project.board.images: its id among the uploads,
// its place in tile, how it stands in the tile in fit, and the source of an SVG.
const boardOf = p => {
  const seat = (value, start) => Number.isInteger(value) && value >= 0 ? value : start
  return {
    format: boardFormats[p.board?.format] ? p.board.format : 'wide',
    ground: boardSheets[p.board?.ground] ? p.board.ground : 'light',
    strip: boardStrips.includes(p.board?.strip) ? p.board.strip : 'columns',
    logo: seat(p.board?.logo, 0),
    colors: seat(p.board?.colors, 1),
  }
}
// A frame of the case has a scene, a picture has none.
const boardPicture = item => !item.s
// The frames and the pictures of the board, in their order.
function boardFrames(p) {
  if (!p.board) return p.frames.filter(f => f.show).slice(0, boardMost)
  return [...p.frames, ...p.board.images || []].filter(f => Number.isFinite(f.tile)).sort((a, b) => a.tile - b.tile).slice(0, boardMost)
}
const boardSteps = new WeakMap()
const boardState = p => ({ board: p.board && { ...p.board }, frames: p.frames.filter(f => 'tile' in f).map(f => [f, f.tile]) })
function setBoardState(p, { board, frames }) {
  if (board) p.board = { ...board }
  else delete p.board
  for (const f of p.frames) delete f.tile
  for (const [f, tile] of frames) f.tile = tile
}
const sameBoard = (a, b) => JSON.stringify(a.board) === JSON.stringify(b.board) && a.frames.length === b.frames.length &&
  a.frames.every(([f, tile]) => b.frames.some(([g, other]) => f === g && tile === other))
// change: format, ground, strip, logo, colors, and frames: the frames and the pictures in the order of the board.
function editBoard(p, change) {
  const before = boardState(p), list = (change.frames || boardFrames(p)).slice(0, boardMost)
  const { frames, ...look } = change
  // A record of a picture never changes, so an earlier state keeps its own.
  const places = list.map((f, i) => [f, i]), images = places.filter(([f]) => boardPicture(f)).map(([f, tile]) => ({ ...f, tile }))
  setBoardState(p, { board: { ...boardOf(p), ...look, ...(images.length && { images }) }, frames: places.filter(([f]) => !boardPicture(f)) })
  const after = boardState(p)
  if (sameBoard(before, after)) return false
  boardSteps.set(p, { undo: [...boardSteps.get(p)?.undo || [], { before, after }].slice(-60), redo: [] })
  markDirty()
  return true
}
function undoBoard(p, redo = false) {
  const steps = boardSteps.get(p), list = steps && (redo ? steps.redo : steps.undo)
  if (!list?.length) return false
  const step = list.pop()
  // A deleted frame stays deleted, the others return to their places.
  const next = redo ? step.after : step.before
  setBoardState(p, { ...next, frames: next.frames.filter(([f]) => p.frames.includes(f)) })
  ;(redo ? steps.undo : steps.redo).push(step)
  markDirty()
  return true
}

// The part of a picture that is not empty, and the tile it needs behind it.
const boardMarks = new WeakMap()
function boardMark(img) {
  if (boardMarks.has(img)) return boardMarks.get(img)
  const k = Math.min(1, 256 / Math.max(img.width, img.height)), w = Math.max(1, Math.round(img.width * k)), h = Math.max(1, Math.round(img.height * k))
  const c = surface(w, h)
  c.drawImage(img, 0, 0, w, h)
  const { data } = c.getImageData(0, 0, w, h), sum = [0, 0, 0]
  let left = w, top = h, right = 0, bottom = 0, solid = 0, light = 0
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4
    if (data[i + 3] < 9) continue
    left = Math.min(left, x); top = Math.min(top, y); right = Math.max(right, x + 1); bottom = Math.max(bottom, y + 1)
    if (data[i + 3] > 200) {
      solid++
      for (let n = 0; n < 3; n++) sum[n] += data[i + n]
      if (paleColor(data.slice(i, i + 3))) light++
    }
  }
  const corners = [0, w - 1, (h - 1) * w, h * w - 1].map(i => [...data.slice(i * 4, i * 4 + 4)])
  const boxed = corners.every(p => p[3] > 250 && p.every((v, n) => Math.abs(v - corners[0][n]) < 13))
  const mark = {
    crop: solid ? [left / k, top / k, (right - left) / k, (bottom - top) / k] : [0, 0, img.width, img.height],
    // A logo on its own paper goes on the same paper, without a box inside a box.
    paper: boxed ? corners[0].slice(0, 3) : null,
    ink: solid ? sum.map(v => v / solid) : [0, 0, 0],
    // Something shows through the picture.
    clear: solid < w * h * .99,
    light: solid ? light / solid : 0,
  }
  boardMarks.set(img, mark)
  return mark
}
const boardRgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16))
const boardHex = rgb => '#' + rgb.map(v => Math.round(v).toString(16).padStart(2, '0')).join('')
function boardContrast(a, b) {
  const light = rgb => rgb.reduce((sum, v, i) => sum + [.2126, .7152, .0722][i] * ((v /= 255) <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4), .05)
  const [x, y] = [light(a), light(b)]
  return Math.max(x, y) / Math.min(x, y)
}
// The color of the brand its logo reads best on, or white or black when none is good enough.
function logoGround({ paper, ink }, colors) {
  if (paper) return boardHex(paper)
  const best = list => list.map(c => [c, boardContrast(boardRgb(c), ink)]).sort((a, b) => b[1] - a[1])[0]
  const own = best(colors)
  return own?.[1] >= 3 ? own[0] : best(['#ffffff', '#181a1c'])[0]
}
const boardColors = p => [...new Set((p.colors || []).filter(c => /^#[0-9a-f]{6}$/i.test(c)))].slice(0, 8)

// The colors of the brand, four ways.
const boardStrips = ['columns', 'rows', 'proportions', 'shades']
// With one color a board has two of them: the color itself and its shades.
const stripsOf = count => count === 1 ? ['columns', 'shades'] : boardStrips
function oklab(color) {
  const [r, g, b] = [...typeof color === 'string' ? boardRgb(color) : color].map(v => (v /= 255) <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4)
  const l = Math.cbrt(.4122214708 * r + .5363325363 * g + .0514459929 * b), m = Math.cbrt(.2119034982 * r + .6806995451 * g + .1073969566 * b), s = Math.cbrt(.0883024619 * r + .2817188376 * g + .6299787005 * b)
  return [.2104542553 * l + .793617785 * m - .0040720468 * s, 1.9779984951 * l - 2.428592205 * m + .4505937099 * s, .0259040371 * l + .7827717662 * m - .808675766 * s]
}
// The color with this much white in it, as color-mix(in oklab) does.
function withWhite(hex, part) {
  if (!part) return hex
  const [L, a, b] = oklab(hex).map((v, i) => v * (1 - part) + (i ? 0 : part))
  const [l, m, s] = [L + .3963377774 * a + .2158037573 * b, L - .1055613458 * a - .0638541728 * b, L - .0894841775 * a - 1.291485548 * b].map(v => v ** 3)
  return boardHex([4.0767416621 * l - 3.3077115913 * m + .2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - .3413193965 * s, -.0041960863 * l - .7034186147 * m + 1.707614701 * s]
    .map(v => Math.min(1, Math.max(0, v))).map(v => 255 * (v <= .0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - .055)))
}
const stripShares = count => count === 1 ? [100] : count === 2 ? [65, 35] : count === 3 ? [60, 25, 15] : [45, 20, ...Array(count - 2).fill(35 / (count - 2))]
// The strip as cells in parts of its tile. w and h are the sides of the tile: Proportions and Shades run along the longer one.
function stripCells(colors, kind, w, h) {
  const line = (parts, across, box = [0, 0, 1, 1]) => {
    const all = parts.reduce((sum, [, part]) => sum + part, 0)
    let from = 0
    return parts.map(([color, part]) => {
      const start = from / all, size = part / all
      from += part
      return { color, ...(across ? { x: box[0] + start * box[2], y: box[1], w: size * box[2], h: box[3] } : { x: box[0], y: box[1] + start * box[3], w: box[2], h: size * box[3] }) }
    })
  }
  const steps = color => [0, .25, .5, .75].map(part => [withWhite(color, part), 1]), wide = w >= h, n = colors.length
  if (kind === 'shades') {
    if (n === 1) return line(steps(colors[0]), wide)
    return colors.flatMap((color, i) => line(steps(color), !wide, wide ? [i / n, 0, 1 / n, 1] : [0, i / n, 1, 1 / n]))
  }
  if (kind === 'proportions') return line(colors.map((color, i) => [color, stripShares(n)[i]]), wide)
  return line(colors.map(color => [color, 1]), kind === 'columns')
}
// White or light gray.
function paleColor(rgb) {
  const [L, a, b] = oklab(rgb)
  return L > .85 && Math.hypot(a, b) < .05
}
// Nearly white, so on a light board it needs a stronger line around it.
const whitish = hex => oklab(hex)[0] > .93
const stripWhitish = (colors, kind) => kind === 'shades' || colors.some(whitish)

// The calm ground of the mockups, from light to dark. Pale objects stand on the two darker tones.
const boardTones = ['#efe7db', '#e6daca', '#dccdb8', '#d0bea5']
// pale: true or false for every tile with a mockup on a plain ground, nothing for the others.
// Every mockup gets a tone no neighbor has. Pale objects choose first; among free tones the least used one wins.
function groundTones(tiles, pale) {
  const got = [], used = [0, 0, 0, 0], line = tiles.map((_, i) => i).filter(i => pale[i] === true).concat(tiles.map((_, i) => i).filter(i => pale[i] === false))
  const beside = (a, b) => {
    const x = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), y = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y)
    return x > -1e-6 && y > -1e-6 && (x > 1e-6 || y > 1e-6)
  }
  const fill = (n, strict) => {
    if (n === line.length) return true
    const i = line[n]
    for (const tone of pale[i] ? (strict ? [3, 2] : [3, 2, 1, 0]) : [1, 2, 0, 3].sort((a, b) => used[a] - used[b])) {
      if (line.some(j => got[j] === tone && beside(tiles[i], tiles[j]))) continue
      got[i] = tone
      used[tone]++
      if (fill(n + 1, strict)) return true
      got[i] = undefined
      used[tone]--
    }
    return false
  }
  fill(0, true) || fill(0, false)
  return tiles.map((_, i) => pale[i] === undefined ? undefined : boardTones[got[i] ?? (pale[i] ? 3 : 1)])
}

// Where the objects are on the frame, 0 to 1, without shadows. Small and always of one size,
// so the screen and the file get the same camera. light: the part of them that is white or light gray.
function boardSubject(s) {
  const k = 240 / Math.max(s.w, s.h), w = Math.max(1, Math.round(s.w * k)), canvas = document.createElement('canvas')
  paint({ ...s, overlay: null, treatment: null }, canvas, w, true, false, true)
  const { width, height } = canvas, { data } = canvas.getContext('2d').getImageData(0, 0, width, height)
  let left = width, top = height, right = 0, bottom = 0, light = 0, solid = 0
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (data[(y * width + x) * 4 + 3] > 24) {
    const i = (y * width + x) * 4
    if (data[i + 3] > 200) {
      solid++
      if (paleColor(data.slice(i, i + 3))) light++
    }
    left = Math.min(left, x); top = Math.min(top, y); right = Math.max(right, x + 1); bottom = Math.max(bottom, y + 1)
  }
  return right ? { x: left / width, y: top / height, w: (right - left) / width, h: (bottom - top) / height, light: solid ? light / solid : 0 } : null
}
// A scene in the studio gets a camera of its own for the tile: the whole object in the middle.
function boardCamera(s, aspect) {
  const long = 1200, shot = { ...s, w: Math.round(aspect >= 1 ? long : long * aspect), h: Math.round(aspect >= 1 ? long / aspect : long) }
  // Far enough to see all of it, then as near as the tile allows.
  let zoom = Math.min(s.zoom, .3)
  Object.assign(shot, { px: 0, py: 0, zoom })
  for (let i = 0; i < 8; i++) {
    const box = boardSubject(shot)
    if (!box) return { ...shot, px: s.px, py: s.py, zoom: s.zoom }
    const size = Math.max(box.w, box.h), cut = box.x <= 0 || box.y <= 0 || box.x + box.w >= 1 || box.y + box.h >= 1
    if (cut && size > .5) { shot.zoom /= 2; shot.px = shot.py = 0; continue }
    shot.px += .5 - box.x - box.w / 2
    shot.py += .5 - box.y - box.h / 2
    if (!cut && Math.abs(size / boardFill - 1) < .02) break
    // The nearer the camera, the faster an object grows, so it comes closer in steps.
    const step = Math.min(cut ? 1 : 4, boardFill / size)
    shot.zoom = Math.min(8, shot.zoom * step)
    shot.px *= step
    shot.py *= step
  }
  return shot
}
// A picture keeps its own camera. The tile shows the largest part of it with the whole object;
// a part larger than 1 means the object needs more room than the picture has in these proportions.
function boardWindow(aspect, box, tile) {
  let w = Math.min(1, tile / aspect), h = Math.min(1, aspect / tile)
  if (!box) return { x: (1 - w) / 2, y: (1 - h) / 2, w, h }
  const k = Math.max(1, box.w * 1.16 / w, box.h * 1.16 / h)
  w *= k
  h *= k
  const place = (size, from, part) => size >= 1 ? (1 - size) / 2 : Math.min(1 - size, Math.max(0, from + part / 2 - size / 2))
  return { x: place(w, box.x, box.w), y: place(h, box.y, box.h), w, h }
}
const boardStamp = s => fontLoads + shootKey(s) + (activeTreatment(s)?.id || '')
// A photo or a panorama behind the scene, or a generated picture: the tile shows it as it is.
const boardOwn = s => !!activeTreatment(s) || s.bg !== null && s.mode !== 'studio'
const boardLights = new WeakMap()
// Glass, or an object that is white or light gray for the most part.
function boardPale(s) {
  if (s.items.some(o => !o.hidden && o.glass)) return true
  const stamp = boardStamp(s)
  if (boardLights.get(s)?.stamp !== stamp) boardLights.set(s, { stamp, light: boardSubject(s)?.light || 0 })
  return boardLights.get(s).light > .4
}
const boardViews = new WeakMap()
// The camera or the part of the picture of this mockup in a tile of these proportions.
function boardView(s, aspect) {
  const own = boardOwn(s), key = aspect.toFixed(3) + boardStamp(s)
  const kept = boardViews.get(s) || new Map()
  boardViews.set(s, kept)
  if (!kept.has(key)) {
    // The views of an earlier state of the scene are of no use.
    if (kept.size > 40) kept.clear()
    const part = own && boardWindow(s.w / s.h, boardSubject(s), aspect)
    // A photo behind the scene fills a tile of any shape, so with no room left the scene moves back instead.
    // A generated picture is flat: it continues mirrored.
    kept.set(key, part && (activeTreatment(s) || Math.max(part.w, part.h) <= 1) ? { part } : { camera: (({ px, py, zoom }) => ({ px, py, zoom }))(boardCamera(s, aspect)) })
  }
  return kept.get(key)
}
// Draws one mockup into its tile of w × h pixels. tone: the ground of the tile, for a scene without one of its own.
// exporting: the full models and prints, as in a file of a frame.
function drawBoardMockup(c, s, w, h, { aspect, tone, exporting = false, limit = Infinity }) {
  const { camera, part } = boardView(s, aspect), canvas = document.createElement('canvas')
  const draw = shot => {
    if (exporting) claimCanvas(canvas, shot.w, shot.h)
    paint(shot, canvas, shot.w, false, exporting, !exporting, exporting)
    if (!exporting) return
    requireGraphics()
    if (!activeTreatment(shot)) requireWrapExport(shot, models)
  }
  try {
    c.fillStyle = tone || s.ground || '#e8eaed'
    c.fillRect(0, 0, w, h)
    if (camera) {
      draw({ ...s, ...camera, ...(tone && { ground: tone }), w, h })
      return c.drawImage(canvas, 0, 0)
    }
    const k = Math.min(1, limit / Math.max(w / part.w, h / part.h))
    const size = { w: Math.max(1, Math.round(w / part.w * k)), h: Math.max(1, Math.round(h / part.h * k)) }
    draw(enlarged(s, size))
    c.imageSmoothingQuality = 'high'
    const left = Math.round(-part.x / part.w * w), top = Math.round(-part.y / part.h * h), fw = Math.round(w / part.w), fh = Math.round(h / part.h)
    const across = Math.ceil(Math.max(0, left) / fw), down = Math.ceil(Math.max(0, top) / fh)
    for (let y = -down; y <= down; y++) for (let x = -across; x <= across; x++) {
      c.save()
      c.translate(left + fw * (x + Math.abs(x % 2)), top + fh * (y + Math.abs(y % 2)))
      c.scale(x % 2 ? -1 : 1, y % 2 ? -1 : 1)
      c.drawImage(canvas, 0, 0, fw, fh)
      c.restore()
    }
  } finally {
    // A full-size layer lives only while its tile is drawn.
    canvas.width = canvas.height = 0
    if (exporting) {
      previousExport = null
      shadowPlate = document.createElement('canvas').getContext('2d')
    }
  }
}
// The logo in the middle of its tile: the part of the picture that is not empty, at k of its size.
function logoPlace(crop, w, h) {
  const [x, y, iw, ih] = crop, k = Math.min(w * .6 / iw, h * .46 / ih)
  return { k, x: (w - iw * k) / 2 - x * k, y: (h - ih * k) / 2 - y * k }
}
function drawBoardLogo(c, img, colors, w, h) {
  const mark = boardMark(img), [x, y, iw, ih] = mark.crop, { k, x: left, y: top } = logoPlace(mark.crop, w, h)
  c.fillStyle = logoGround(mark, colors)
  c.fillRect(0, 0, w, h)
  c.imageSmoothingQuality = 'high'
  c.drawImage(img, x, y, iw, ih, left + x * k, top + y * k, iw * k, ih * k)
}
function drawBoardColors(c, colors, kind, w, h) {
  for (const cell of stripCells(colors, kind, w, h)) {
    // Two neighbors round one line the same way, so no gap shows between them.
    const left = Math.round(cell.x * w), top = Math.round(cell.y * h)
    c.fillStyle = cell.color
    c.fillRect(left, top, Math.round((cell.x + cell.w) * w) - left, Math.round((cell.y + cell.h) * h) - top)
  }
}
// Everything a board is drawn from.
function boardContent(p) {
  const { format, ground, strip, logo, colors: place } = boardOf(p), mark = uploads.get(p.mark) || null, colors = boardColors(p)
  const frames = boardFrames(p).filter(f => !boardPicture(f) || uploads.has(f.id)), shots = frames.map(f => boardPicture(f) ? null : portfolioShot(f)), seats = { logo, colors: place }
  const tiles = boardTiles({ format, logo: !!mark, colors: !!colors.length, mockups: shots.length, seats }).map(tile => tile.type === 'mockup' && !shots[tile.index] ? { ...tile, type: 'image' } : tile)
  return { format, ground, strip, seats, mark, colors, frames, shots, tiles, order: tiles.map(tile => tile.index ?? tile.type) }
}
// The proportions of a tile without rounding to pixels, so the camera is the same at every size.
function tileAspect({ w, h }, format) {
  const [fw, fh] = boardFormats[format], gap = boardGap * Math.min(fw, fh)
  return (w * fw - gap) / (h * fh - gap)
}
// The line around a tile.
const tileHair = (content, tile) => content.ground === 'light' && (tile.type === 'colors' && stripWhitish(content.colors, content.strip) ||
  tile.type === 'image' && whitish(boardHex(boardMark(uploads.get(content.frames[tile.index].id)).paper || [0, 0, 0])) ||
  tile.type === 'logo' && whitish(logoGround(boardMark(content.mark), content.colors))) ? '#00000029' : boardSheets[content.ground].hair
const nextTask = (wait = 0) => new Promise(done => setTimeout(done, wait))
// The grounds of all tiles. The first look at an object takes a moment, so one at a time.
async function boardGrounds(content, signal) {
  const pale = []
  for (const tile of content.tiles) {
    const s = content.shots[tile.index]
    if (s && !boardOwn(s) && boardLights.get(s)?.stamp !== boardStamp(s)) await nextTask()
    if (signal?.aborted) return
    pale.push(tile.type === 'image' ? picturePale(content.frames[tile.index]) : s && !boardOwn(s) ? boardPale(s) : undefined)
  }
  return groundTones(content.tiles, pale)
}
function drawBoardTile(c, content, tile, tone, w, h, options = {}) {
  if (tile.type === 'logo') drawBoardLogo(c, content.mark, content.colors, w, h)
  else if (tile.type === 'colors') drawBoardColors(c, content.colors, content.strip, w, h)
  else if (tile.type === 'image') drawBoardPicture(c, content.frames[tile.index], tone, w, h)
  else drawBoardMockup(c, content.shots[tile.index], w, h, { aspect: tileAspect(tile, content.format), tone, ...options })
}
// One tile at a time on the sheet, so only one full-size mockup is in memory.
// screen: the tile as it stands on the screen already, for a small preview.
async function drawBoard(canvas, content, long, { exporting = false, signal, onTile, limit, screen } = {}) {
  const { w, h } = boardSize(content.format, long), rects = boardRects(content.tiles, w, h), tones = await boardGrounds(content, signal)
  if (!tones) return false
  claimCanvas(canvas, w, h)
  const c = canvas.getContext('2d')
  c.fillStyle = boardSheets[content.ground].sheet
  c.fillRect(0, 0, w, h)
  for (const [i, tile] of content.tiles.entries()) {
    onTile?.(i, content.tiles.length)
    await nextTask(exporting ? 25 : 0)
    if (signal?.aborted) return false
    const rect = rects[i]
    c.save()
    c.translate(rect.x, rect.y)
    c.beginPath()
    c.roundRect(0, 0, rect.w, rect.h, Math.min(w, h) * boardRadius)
    c.clip()
    const ready = screen?.(tile)
    if (ready) c.drawImage(ready, 0, 0, rect.w, rect.h)
    else drawBoardTile(c, content, tile, tones[i], rect.w, rect.h, { exporting, limit })
    c.strokeStyle = tileHair(content, tile)
    c.lineWidth = 2 * Math.max(1, Math.min(w, h) / 760)
    c.stroke()
    c.restore()
  }
  return !signal?.aborted
}
// The whole board as one PNG, JPG or PDF. Returns nothing when it was canceled.
async function boardFile(p, { long = 4096, type = 'png', signal, onTile } = {}) {
  const limit = exportLimit(false, navigator.deviceMemory, inkDeviceEdge), content = boardContent(p), canvas = document.createElement('canvas')
  if (!(Number.isInteger(long) && long >= 240 && long <= limit)) throw Error(tr('export.sizeLimit', { limit }))
  const mime = type === 'jpg' ? 'image/jpeg' : 'image/png', size = boardSize(content.format, long)
  activeExports++
  try {
    stopRT()
    await Promise.race([fontsReady(content.shots.filter(Boolean)), new Promise(done => signal?.addEventListener('abort', done, { once: true }))])
    if (signal?.aborted) return
    if (type === 'pdf') return await boardPdf(content, long, { signal, onTile, limit })
    if (!await drawBoard(canvas, content, long, { exporting: true, signal, onTile, limit })) return
    const blob = await new Promise(done => canvas.toBlob(done, mime, .95))
    if (signal?.aborted) return
    requireGraphics()
    const real = blob?.type !== mime ? {} : type === 'jpg' ? { w: canvas.width, h: canvas.height } : await pngSize(blob)
    if (real.w !== size.w || real.h !== size.h) throw Error(tr('export.couldNotSaveTryAgain', { name: p.name }))
    return blob
  } finally {
    activeExports--
    canvas.width = canvas.height = 0
    draw()
  }
}
