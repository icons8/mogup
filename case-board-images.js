// The person's own pictures on the Board view: a file from the disk, a file dropped on the board, a picture of a brand kit.
// A picture is a record in project.board.images, see case-board.js.
const pictureName = item => uploads.get(item.id)?.filename || tr('board.image')
// The whole picture stands on its tile when something shows through it, the rest fill the tile.
// An opaque logo of a kit stands on its own paper.
function pictureRecord(id, p, kit) {
  const img = uploads.get(id), mark = boardMark(img), svg = logoSource(img)
  return { id, ...((mark.clear || svg || kit && mark.paper) && { fit: true }), ...(svg && { svg }) }
}
const picturePale = item => boardMark(uploads.get(item.id)).light > .4
const pictureGround = (item, tone) => {
  const { paper } = boardMark(uploads.get(item.id))
  return item.fit && paper ? boardHex(paper) : tone
}
// Fill covers the tile from its center, Fit shows all of the picture like an object. k of its size, from the top left.
function picturePlace(item, w, h) {
  const img = uploads.get(item.id), [x, y, iw, ih] = item.fit ? boardMark(img).crop : [0, 0, img.width, img.height]
  const k = item.fit ? Math.min(w / iw, h / ih) * boardFill : Math.max(w / iw, h / ih)
  return { k, x: (w - iw * k) / 2 - x * k, y: (h - ih * k) / 2 - y * k }
}
// Without a tone the ground stays clear, and the page shows its own.
function drawBoardPicture(c, item, tone, w, h) {
  const img = uploads.get(item.id), ground = pictureGround(item, tone), { k, x, y } = picturePlace(item, w, h)
  if (ground) { c.fillStyle = ground; c.fillRect(0, 0, w, h) }
  c.imageSmoothingQuality = 'high'
  c.drawImage(img, x, y, img.width * k, img.height * k)
}

// The change that puts new pictures on the board, one step of undo. at: the tile that gets the first of them,
// counted on the board that already has it; the tile that stood there takes the last place.
function addedPictures({ frames, seats, mark, colors }, list, at) {
  const room = list.slice(0, Math.max(0, boardMost - frames.length)), known = Math.max(0, ...frames.map(f => f.key || 0))
  const added = room.map((item, i) => ({ ...item, key: known + i + 1 })), all = [...frames, ...added]
  if (at == null || !added.length) return { frames: all }
  const first = [...frames, added[0]], order = boardOrder({ logo: !!mark, colors: !!colors.length, mockups: first.length, seats })
  if (!(at >= 0 && at < order.length)) return { frames: all }
  const change = boardSwap({ order, frames: first, seats }, at, order.indexOf(frames.length))
  return { ...change, frames: [...change.frames, ...added.slice(1)] }
}
const fitPicture = (frames, item, on) => frames.map(f => {
  if (f !== item) return f
  const { fit, ...rest } = f
  return on ? { ...rest, fit: true } : rest
})

// Why the last pictures were not added. It stays under the buttons until the next change of the board.
let boardTrouble = { of: null, text: '' }
// The same reading as everywhere else. A PDF gives its first page.
async function readBoardPicture(file) {
  const format = await importFormat(file)
  if (format !== 'PDF') return decodeArtwork(file, format)
  const doc = await loadPdf(file)
  try { return await createImageBitmap((await pdfPage(doc, 1, 4096)).canvas) } finally { doc.destroy() }
}
const pictureTrouble = error => error.name === 'PasswordException' ? tr('importRouter.removeThePdfProtectionFirst') :
  error.name === 'Error' ? error.message : tr('artwork.cannotOpenImage')
async function addBoardFiles(files, at) {
  const p = project, read = [], bad = []
  let left = 0
  for (const file of files) {
    if (boardFrames(p).length + read.length >= boardMost) { left++; continue }
    try { read.push([await readBoardPicture(file), file.name]) } catch (error) { bad.push([file.name, pictureTrouble(error)]) }
  }
  // The board can change while the files are read.
  const room = boardMost - boardFrames(p).length, taken = read.slice(0, Math.max(0, room))
  left += read.length - taken.length
  for (const [img] of read.slice(taken.length)) img.close()
  const text = bad.map(([name, reason]) => files.length > 1 ? tr('board.notAdded', { name, reason }) : reason)
  if (left) text.push(tr('board.addedSome', { count: taken.length, total: files.length, most: boardMost }))
  boardTrouble = { of: p, text: text.join(' ') }
  if (taken.length) editBoard(p, addedPictures(boardContent(p), taken.map(([img, name]) => pictureRecord(storeBrandImage(img, name), p)), at))
  showAddedPictures(p, taken.length)
}
function showAddedPictures(p, count) {
  if (project !== p || !boardShown()) return
  refreshBoard()
  const rows = $('.imageRows')
  if (count && rows) rows.scrollTop = rows.scrollHeight
}
function pickBoardPicture() {
  const p = project
  pickBrandArtwork(tr('board.board'), getId => {
    const id = getId()
    if (!id || project !== p) return
    dlg.close()
    boardTrouble = { of: null, text: '' }
    if (boardFrames(p).length < boardMost) editBoard(p, addedPictures(boardContent(p), [pictureRecord(id, p, true)]))
    showAddedPictures(p, 1)
    $('[data-picture=kit]')?.focus()
  })
}

const pictureButton = (id, glyph, text, full) => '<button type="button" class="outline" data-picture="' + id + '"' + (full ? ' disabled' : '') + '>' + icon(glyph, 15) + text + '</button>'
const pictureButtons = full => '<div class="imageAdd">' + pictureButton('upload', 'ImageUpload', tr('editing.upload'), full) + pictureButton('kit', 'SwatchBook', tr('editing.fromBrandKit'), full) + '</div>' +
  '<p class="imageTrouble" role="status">' + (boardTrouble.of === project ? esc(boardTrouble.text) : '') + '</p>'
// In the order they were added, so a swap on the board does not move the rows.
const boardPictures = content => content.frames.filter(boardPicture).sort((a, b) => a.key - b.key)
function picturesPanel(content) {
  const list = boardPictures(content), last = content.frames.length === 1 && frames().length
  return '<div class="spread imagesHead"><strong>' + tr('settings.images') + '</strong></div>' + pictureButtons(content.frames.length >= boardMost) +
    (list.length ? '<ul class="imageRows">' + list.map(item => {
      const name = esc(pictureName(item)), remove = tr('board.remove', { name })
      return '<li data-motion="picture:' + item.key + '"><span class="imageThumb"></span><span class="clip" title="' + name + '">' + name + '</span><div class="seg" role="group" aria-label="' + name + '">' +
        [['fill', !item.fit, tr('board.fill')], ['fit', !!item.fit, tr('board.fit')]].map(([id, on, label]) => '<button type="button" data-fit="' + item.key + ':' + id + '" class="' + (on ? 'on' : '') + '" aria-pressed="' + on + '">' + label + '</button>').join('') +
        '</div><button type="button" class="ico" data-remove="' + item.key + '" title="' + remove + '" aria-label="' + remove + '"' + (last ? ' disabled' : '') + '>' + icon('X', 16) + '</button></li>'
    }).join('') + '</ul>' : '')
}
// A click in the panel. Returns true when it was about a picture.
function clickBoardPicture(target) {
  const { picture, fit, remove } = target.closest('[data-picture],[data-fit],[data-remove]')?.dataset || {}
  if (picture === 'kit') pickBoardPicture()
  if (picture === 'upload') {
    const input = Object.assign(document.createElement('input'), { type: 'file', accept: 'image/*,.svg,.heic,.heif,.tif,.tiff,.pdf', multiple: true })
    input.onchange = async () => { await addBoardFiles([...input.files]); $('[data-picture=upload]')?.focus() }
    input.click()
  }
  if (fit || remove) {
    const content = boardContent(project), list = boardPictures(content), item = list.find(f => f.key === parseInt(fit || remove))
    if (!item) return true
    if (fit) changeBoard({ frames: fitPicture(content.frames, item, fit.endsWith(':fit')) })
    else {
      changeBoard({ frames: content.frames.filter(f => f !== item) })
      const rows = document.querySelectorAll('[data-remove]')
      ;(rows[Math.min(list.indexOf(item), rows.length - 1)] || $('[data-picture=upload]'))?.focus()
    }
  }
  return !!(picture || fit || remove)
}

// A file over the Board view. The board already has the new tile, empty and last; a file over another tile
// takes that place, and the tile that stood there goes to the empty one.
let dropPlace = null, dropWait
function bindBoardDrop(root) {
  dropPlace = null
  clearTimeout(dropWait)
  if (!boardShown()) { root.ondragover = root.ondrop = null; return }
  const out = () => { clearTimeout(dropWait); if (dropPlace !== null && boardShown()) refreshBoard(); dropPlace = null }
  // By the place of the tile, not by where it is on its way there.
  const within = (el, e) => {
    const r = el.offsetParent.getBoundingClientRect(), x = e.clientX - r.left - el.offsetLeft, y = e.clientY - r.top - el.offsetTop
    return x >= 0 && x <= el.offsetWidth && y >= 0 && y <= el.offsetHeight
  }
  root.ondragover = e => {
    if (!boardShown() || !e.dataTransfer.types.includes('Files')) return
    e.preventDefault()
    const content = boardContent(project), stage = root.querySelector('.boardStage')
    if (content.frames.length >= boardMost) { e.dataTransfer.dropEffect = 'none'; return }
    e.dataTransfer.dropEffect = 'copy'
    if (!stage) return
    clearTimeout(dropWait)
    // The event repeats while the file is over the page. Silence means it left.
    dropWait = setTimeout(out, 700)
    const next = boardWithHole(content), hole = next.tiles.findIndex(tile => tile.type === 'hole')
    if (dropPlace === null) {
      boardWork?.abort()
      swapHTML(stage, boardSheet(next))
      const faces = [...stage.querySelectorAll('.boardFace')]
      next.tiles.forEach((tile, i) => { if (next.shots[tile.index] && !boardOwn(next.shots[tile.index])) faces[i].classList.add('whole') })
      putKeptMockups(next, faces)
      putFlatTiles(next, faces)
      boardGrounds(next).then(tones => tones.forEach((tone, i) => { if (tone) faces[i].style.setProperty('--ground', tone) }))
    }
    const tiles = [...stage.querySelectorAll('.boardTile')], at = tiles.findIndex(el => within(el, e))
    dropPlace = at < 0 ? hole : at
    tiles.forEach((el, i) => el.classList.toggle('dropHere', i === dropPlace && i !== hole))
  }
  root.ondrop = e => {
    const files = [...e.dataTransfer.files], at = dropPlace
    if (!boardShown() || !files.length) return
    e.preventDefault()
    clearTimeout(dropWait)
    // The empty tile stays until the files are read.
    addBoardFiles(files, at).finally(() => { if (dropPlace !== null) out() })
  }
}
// Each small picture stands on the ground of its tile.
function paintPictureRows(content, tones) {
  const thumbs = document.querySelectorAll('.imageThumb')
  boardPictures(content).forEach((item, n) => {
    const i = content.tiles.findIndex(tile => tile.type === 'image' && content.frames[tile.index] === item)
    if (!thumbs[n]) return
    if (tones) thumbs[n].style.setProperty('--ground', tones[i])
    else putTile(thumbs[n], ...tilePixels(thumbs[n]), c => drawBoardPicture(c, item, null, ...tilePixels(thumbs[n])))
  })
}
function boardWithHole(content) {
  const mockups = content.frames.length + 1
  const tiles = boardTiles({ format: content.format, logo: !!content.mark, colors: !!content.colors.length, mockups, seats: content.seats })
    .map(tile => tile.index === mockups - 1 ? { ...tile, type: 'hole' } : tile.type === 'mockup' && !content.shots[tile.index] ? { ...tile, type: 'image' } : tile)
  return { ...content, tiles }
}
