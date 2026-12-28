// The Board view of a case. The tiles are drawn by case-board.js, the same way as in the exported file.
const boardShown = () => page === 'board' && !!project.boardView
// The drawn mockups, by their shot, so a tile that moved shows its picture at once.
const boardScreens = new WeakMap()
// boardPress: where the last press on a tile began, and whether it became a drag or was taken back.
let boardWork, boardWatch, boardBefore = null, boardScrolls = [], boardPress = null

const boardTileName = (content, tile) => tile.type === 'logo' ? tr('board.logo') : tile.type === 'colors' ? tr('board.colors') : tile.type === 'image' ? pictureName(content.frames[tile.index]) : shownFrameName(content.frames[tile.index].s)
function boardPicks(name, items, value) {
  return '<div class="seg" role="group" aria-label="' + name + '">' + items.map(([id, text]) =>
    '<button type="button" data-board="' + id + '" class="' + (id.endsWith(':' + value) ? 'on' : '') + '" aria-pressed="' + id.endsWith(':' + value) + '">' + text + '</button>').join('') + '</div>'
}
// The strip in the size of its button, from the same cells as the tile.
function stripPicture(colors, kind) {
  // Every cell runs on under the ones after it, so no gap shows between two.
  return '<svg viewBox="0 0 38 32" preserveAspectRatio="none" aria-hidden="true">' + stripCells(colors, kind, 38, 32).map(({ x, y, color }) =>
    '<rect x="' + x * 38 + '" y="' + y * 32 + '" width="' + (1 - x) * 38 + '" height="' + (1 - y) * 32 + '" fill="' + color + '"/>').join('') + '</svg>'
}
function boardPanel(content) {
  const { format, ground, colors, mark, tiles } = content, all = content.frames, chosen = all.filter(f => !boardPicture(f)), strips = stripsOf(colors.length), strip = strips.includes(content.strip) ? content.strip : 'columns'
  const names = { columns: colors.length === 1 ? tr('board.solid') : tr('board.columns'), rows: tr('board.rows'), proportions: tr('board.proportions'), shades: tr('board.shades') }
  const full = all.length >= boardMost
  const note = full ? tr('board.upTo', { count: boardMost }) : tiles.length > 1 ? tr('board.dragToSwap') : ''
  return '<div class="boardPanel" role="group" aria-label="' + tr('board.board') + '">' +
    spread('<strong>' + tr('export.format') + '</strong>', boardPicks(tr('export.format'), [['format:square', tr('board.square')], ['format:wide', '4:3']], format)) +
    spread('<strong>' + tr('shoot.background') + '</strong>', boardPicks(tr('shoot.background'), [['ground:light', tr('board.light')], ['ground:dark', tr('board.dark')]], ground)) +
    (colors.length ? spread('<strong>' + tr('board.colors') + '</strong>', '<div class="stripPicks" role="group" aria-label="' + tr('board.colors') + '">' + strips.map(kind =>
      '<button type="button" data-board="strip:' + kind + '" class="' + (stripWhitish(colors, kind) ? 'whitish' : '') + '" title="' + names[kind] + '" aria-label="' + names[kind] + '" aria-pressed="' + (kind === strip) + '">' + stripPicture(colors, kind) + '</button>').join('') + '</div>') : '') +
    (!colors.length && !mark ? '<div class="spread noKit"><p>' + tr('board.kitNote') + '</p>' + btn('brand', icon('SwatchBook', 15) + tr('brandImport.brandKit'), 'outline') + '</div>' : '') +
    '<div class="spread pickHead"><strong>' + tr('flow.mockups') + '</strong><span>' + tr('board.countOf', { count: chosen.length, total: frames().length }) + '</span></div>' +
    '<div class="boardPicks" style="--rows:' + Math.min(2, Math.ceil(frames().length / 3)) + '">' + frames().map((f, i) => {
      const on = chosen.includes(f), name = esc(shownFrameName(f.s))
      return '<label class="boardPick" title="' + name + '"><input type="checkbox" data-pick="' + i + '" aria-label="' + name + '"' + (on ? ' checked' : '') +
        (!on && full || on && all.length === 1 ? ' disabled' : '') + '></label>'
    }).join('') + '</div>' + (note ? '<p class="note">' + note + '</p>' : '') + picturesPanel(content) + '</div>'
}
function boardPage() {
  if (!frames().length && !boardFrames(project).length) return '<div class="boardEmpty" data-motion="view:board"><p>' + tr('board.noFrames') + '</p>' + btn('newFrame', icon('Plus', 15) + tr('app.newFrame'), 'primary') + pictureButtons() + '</div>'
  const content = boardContent(project)
  return '<div class="boardMode" data-motion="view:board"><div class="boardStage">' + boardSheet(content) + '</div>' + boardPanel(content) + '</div>'
}
// The same mockup or picture keeps its name on every place, so a redraw knows where it stood.
function tileMotion(content, tile) {
  const f = content.frames[tile.index]
  return tile.type === 'hole' ? '' : ' data-motion="boardTile:' + (tile.type === 'mockup' ? motionId(f) : tile.type === 'image' ? 'image' + f.key : tile.type) + '"'
}
function boardSheet(content) {
  const [w, h] = boardFormats[content.format]
  return '<div class="boardSheet ' + content.ground + '" style="--w:' + w + ';--h:' + h + '"><div class="boardTiles">' +
    content.tiles.map((tile, i) => {
      const hole = tile.type === 'hole', name = hole ? '' : esc(boardTileName(content, tile))
      return '<div class="boardTile"' + tileMotion(content, tile) + ' style="--x:' + tile.x + ';--y:' + tile.y + ';--tw:' + tile.w + ';--th:' + tile.h + '">' + (hole ? '<div class="boardFace hole"><span>' + tr('importRouter.dropTheFileAndChoose') + '</span></div>' :
        '<button type="button" class="boardFace" style="--hair:' + tileHair(content, tile) + '" title="' + name +
        '" aria-label="' + tr('board.tile', { name, number: i + 1, total: content.tiles.length }) + '" aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown"></button>') + '</div>'
    }).join('') + '</div></div>'
}
// Draws again and leaves the focus and the scroll where they were. at: the tile that keeps the focus.
function refreshBoard(at) {
  const focus = document.activeElement?.closest?.('[data-board],[data-pick],[data-picture],[data-fit]')
  boardScrolls = ['.boardPanel', '.boardPicks', '.imageRows'].map(name => [name, $(name)?.scrollTop])
  overview()
  boardScrolls = []
  if (at >= 0) $('#overview').querySelectorAll('.boardFace')[at]?.focus()
  else if (focus) {
    const [key] = ['board', 'pick', 'picture', 'fit'].filter(key => focus.dataset[key] != null)
    $('[data-' + key + '="' + focus.dataset[key] + '"]')?.focus()
  }
}
function changeBoard(change, at) {
  if (!editBoard(project, change)) return
  boardTrouble = { of: null, text: '' }
  refreshBoard(at)
}
function undoBoardView(redo) {
  if (dlg.open || !undoBoard(project, redo)) return false
  boardTrouble = { of: null, text: '' }
  refreshBoard()
  return true
}
function mountBoard(root) {
  boardWork?.abort()
  boardWatch?.disconnect()
  bindBoardDrop(root)
  const area = root.querySelector('.boardMode')
  if (!area) {
    const empty = root.querySelector('.boardEmpty')
    if (empty) empty.onclick = e => clickBoardPicture(e.target)
    return
  }
  const content = boardContent(project), tiles = [...root.querySelectorAll('.boardTile')], faces = tiles.map(el => el.firstChild), picks = [...root.querySelectorAll('.boardPick')]
  putKeptMockups(content, faces)
  picks.forEach((el, i) => {
    const kept = boardScreens.get(portfolioShot(frames()[i]))?.pick
    if (kept) el.prepend(kept.canvas)
  })
  // Before the motion compares the places.
  for (const [name, top] of boardScrolls) {
    const el = top && root.querySelector(name)
    if (el) el.scrollTop = top
  }
  tiles.forEach((el, i) => {
    el.onpointerdown = e => moveBoardTile(e, el, tiles)
    el.firstChild.onkeydown = e => stepBoardTile(e, i)
    el.firstChild.onblur = () => { if (el.isConnected) boardBefore = null }
  })
  area.onclick = e => {
    if (clickBoardPicture(e.target)) return
    const set = e.target.closest('[data-board]')?.dataset.board.split(':')
    if (set) return changeBoard({ [set[0]]: set[1] })
    // A mockup opens as in Grid. The click after a drag is not one, a key has no detail.
    const tile = content.tiles[faces.indexOf(e.target.closest('.boardFace'))]
    if (tile?.type !== 'mockup' || e.detail && (!boardPress || boardPress.moved || Math.hypot(e.clientX - boardPress.x, e.clientY - boardPress.y) >= 6)) return
    const i = frames().indexOf(content.frames[tile.index])
    if (i >= 0) run('frame:' + i)
  }
  area.onchange = e => {
    const f = frames()[e.target.dataset.pick]
    if (!f) return
    const chosen = boardFrames(project)
    // A new mockup takes the next tile, the smallest one.
    changeBoard({ frames: e.target.checked ? [...chosen, f] : chosen.filter(v => v !== f) })
  }
  const sheet = root.querySelector('.boardSheet')
  let wait
  const draw = () => {
    // The page can have a newer board by now, and this one must not stop its drawing.
    if (!sheet.isConnected) return
    boardWork?.abort()
    boardWork = new AbortController()
    paintBoard(content, faces, picks, boardWork.signal).catch(error => console.error(error))
  }
  // The first call comes at once, the next ones while the window changes its size.
  boardWatch = new ResizeObserver(() => { clearTimeout(wait); wait = setTimeout(draw, boardWork?.signal.aborted === false ? 160 : 0) })
  boardWork = null
  boardWatch.observe(sheet)
}
const boardDense = () => Math.min(devicePixelRatio || 1, 3)
const tilePixels = el => [el.clientWidth, el.clientHeight].map(v => Math.max(1, Math.round(v * boardDense())))
function putTile(el, w, h, paintTile) {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  paintTile(canvas.getContext('2d'))
  el.querySelector('canvas')?.remove()
  el.prepend(canvas)
  return canvas
}
function putKeptMockups(content, faces) {
  content.tiles.forEach((tile, i) => {
    const kept = boardScreens.get(content.shots[tile.index])?.tile
    if (kept) faces[i].append(kept.canvas)
  })
}
// The logo, the colors and the pictures. The ground under a picture comes from the page, as under a mockup.
function putFlatTiles(content, faces) {
  content.tiles.forEach((tile, i) => {
    const [w, h] = tilePixels(faces[i])
    if (['logo', 'colors', 'image'].includes(tile.type)) putTile(faces[i], w, h, c => drawBoardTile(c, content, tile, null, w, h))
  })
}
async function paintBoard(content, faces, picks, signal) {
  const keep = async (el, s, place, tone, aspect) => {
    const [w, h] = tilePixels(el), stamp = [w, h, tone, aspect.toFixed(3), boardStamp(s)].join(' '), kept = boardScreens.get(s)
    if (kept?.[place]?.stamp === stamp) {
      if (kept[place].canvas.parentNode !== el) { el.querySelector('canvas')?.remove(); el.prepend(kept[place].canvas) }
      return
    }
    // One mockup at a time: the window answers between them.
    await nextTask()
    if (signal.aborted || !el.isConnected) return
    // An ordinary screen gets twice the pixels, or the edges of an object show steps.
    const k = boardDense() < 2 ? 2 : 1, canvas = putTile(el, w * k, h * k, c => drawBoardMockup(c, s, w * k, h * k, { aspect, tone }))
    boardScreens.set(s, { ...boardScreens.get(s), [place]: { stamp, canvas } })
  }
  putFlatTiles(content, faces)
  paintPictureRows(content)
  const shots = content.shots.filter(Boolean)
  if (fontJobs(shots, true).length) await fontsReady(shots)
  if (signal.aborted) return
  const tones = await boardGrounds(content, signal)
  if (!tones) return
  tones.forEach((tone, i) => { if (tone) faces[i].style.setProperty('--ground', tone) })
  paintPictureRows(content, tones)
  for (const [i, tile] of content.tiles.entries()) {
    if (signal.aborted) return
    if (tile.type === 'mockup') await keep(faces[i], content.shots[tile.index], 'tile', tones[i], tileAspect(tile, content.format))
  }
  // A page that came after this one is not ready yet.
  if (signal.aborted) return
  $('.boardMode')?.setAttribute('data-ready', '')
  for (const [i, el] of picks.entries()) {
    if (signal.aborted) return
    const s = portfolioShot(frames()[i])
    if (!boardLights.has(s)) await nextTask()
    if (signal.aborted) return
    await keep(el, s, 'pick', boardOwn(s) ? undefined : boardTones[boardPale(s) ? 3 : 1], 4 / 3)
  }
  if (signal.aborted) return
  $('.boardMode')?.setAttribute('data-ready', 'all')
}
// The gesture of the photos in Portfolio. Two tiles trade places, the rest stay.
function moveBoardTile(e, tile, all) {
  if (!e.isPrimary || e.button) return
  const press = boardPress = { x: e.clientX, y: e.clientY, moved: false }
  if (all.length < 2) return
  let target, moved = false
  const stop = new AbortController(), signal = stop.signal
  const end = drop => {
    stop.abort()
    tile.classList.remove('lifted')
    target?.classList.remove('dropHere')
    // The tile goes to its place from the hand, so the board changes while it is still there.
    const from = moved && tile.getBoundingClientRect()
    if (drop && target && tile.isConnected) changeBoard(boardSwap(boardContent(project), all.indexOf(tile), all.indexOf(target)), all.indexOf(target))
    tile.style.translate = ''
    if (from && tile.isConnected && !stillMotion.matches) glideFrom(tile, from)
  }
  addEventListener('pointermove', ev => {
    if (ev.pointerId !== e.pointerId) return
    const x = ev.clientX - e.clientX, y = ev.clientY - e.clientY
    if (!moved && Math.hypot(x, y) < 6) return
    if (!moved) {
      moved = press.moved = true
      tile.classList.remove('gliding', 'entering')
      tile.classList.add('lifted')
      tile.setPointerCapture(e.pointerId)
    }
    tile.style.translate = x + 'px ' + y + 'px'
    const next = all.find(el => {
      const r = el.getBoundingClientRect()
      return el !== tile && ev.clientX >= r.left && ev.clientX <= r.right && ev.clientY >= r.top && ev.clientY <= r.bottom
    })
    if (next === target) return
    target?.classList.remove('dropHere')
    target = next
    target?.classList.add('dropHere')
  }, { signal })
  addEventListener('pointerup', ev => { if (ev.pointerId === e.pointerId) end(moved) }, { signal })
  addEventListener('pointercancel', ev => { if (ev.pointerId === e.pointerId) end(false) }, { signal })
  addEventListener('blur', () => end(false), { signal })
  addEventListener('keydown', ev => {
    if (ev.key !== 'Escape') return
    ev.preventDefault()
    ev.stopImmediatePropagation()
    press.moved = true
    end(false)
  }, { signal, capture: true })
}
// The neighbor on this side with the longest common edge.
function boardNeighbor(tiles, i, key) {
  const [from, size, way] = { ArrowLeft: ['x', 'w', -1], ArrowRight: ['x', 'w', 1], ArrowUp: ['y', 'h', -1], ArrowDown: ['y', 'h', 1] }[key], [cross, length] = from === 'x' ? ['y', 'h'] : ['x', 'w'], a = tiles[i]
  let best = -1, most = 1e-6
  tiles.forEach((b, j) => {
    if (Math.abs(way > 0 ? a[from] + a[size] - b[from] : b[from] + b[size] - a[from]) > 1e-6) return
    const common = Math.min(a[cross] + a[length], b[cross] + b[length]) - Math.max(a[cross], b[cross])
    if (common > most) { most = common; best = j }
  })
  return best
}
// An arrow trades the tile with its neighbor, Escape brings back the order the board had when the tile got the focus.
function stepBoardTile(e, i) {
  if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return
  const content = boardContent(project), name = content.order[i], frameOf = v => Number.isInteger(v) ? content.frames[v] : v
  if (e.key === 'Escape' && boardBefore) {
    e.preventDefault()
    const { at, ...back } = boardBefore
    boardBefore = null
    return changeBoard(back, at)
  }
  if (!/^Arrow(Left|Right|Up|Down)$/.test(e.key)) return
  e.preventDefault()
  const next = boardNeighbor(content.tiles, i, e.key)
  if (next < 0) return
  const keep = boardBefore || { frames: content.frames, ...content.seats, at: i }
  boardBefore = null
  changeBoard(boardSwap(content, i, next), next)
  boardBefore = keep
}
