// Export of the Board view: one picture as PNG or JPG, or one PDF page.

// A file of numbered objects. The first is the catalog, the second the list of pages, the third the page.
function pdfFile(objects) {
  const text = new TextEncoder(), parts = [], places = []
  let size = 0
  const add = value => { const bytes = typeof value === 'string' ? text.encode(value) : value; parts.push(bytes); size += bytes.length }
  add('%PDF-1.4\n')
  // Bytes above 127 on the second line tell other programs that the file is not text.
  add(new Uint8Array([37, 226, 227, 207, 211, 10]))
  objects.forEach(({ dict, data }, i) => {
    places.push(size)
    add(i + 1 + ' 0 obj\n')
    if (data) { add('<<' + dict + ' /Length ' + data.length + '>>\nstream\n'); add(data); add('\nendstream') } else add('<<' + dict + '>>')
    add('\nendobj\n')
  })
  const start = size
  add('xref\n0 ' + (objects.length + 1) + '\n0000000000 65535 f \n' + places.map(v => String(v).padStart(10, '0') + ' 00000 n \n').join('') +
    'trailer\n<</Size ' + (objects.length + 1) + ' /Root 1 0 R>>\nstartxref\n' + start + '\n%%EOF\n')
  return new Blob(parts, { type: 'application/pdf' })
}
const pdfNumber = v => String(+v.toFixed(4))
const pdfPath = path => path.map(([op, ...p]) => [...p.map(pdfNumber), { M: 'm', L: 'l', C: 'c', Z: 'h' }[op]].join(' ')).join('\n')
const pdfColor = (rgb, op) => rgb.map(v => pdfNumber(v / 255)).join(' ') + ' ' + op
const pdfMatrix = m => m.map(v => String(+v.toFixed(6))).join(' ') + ' cm'
async function deflated(bytes) {
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer())
}
const logoSource = img => img.svg || brandKits.flatMap(kit => kit.entries || []).find(entry => entry.svg && (entry.img === img || uploads.get(entry.uploadId) === img))?.svg

// The long side of the page in points, 20 inches.
const boardPagePoints = 1440
// The same board on a page: the logo, the colors and an SVG as shapes, the mockups and photos as pictures of long pixels across the page.
async function boardPdf(content, long, { signal, onTile, limit } = {}) {
  const { w, h } = boardSize(content.format, long), rects = boardRects(content.tiles, w, h), tones = await boardGrounds(content, signal)
  if (!tones) return
  const k = boardPagePoints / w, images = [], alphas = new Map(), ops = []
  const fade = value => {
    const key = pdfNumber(value)
    if (!alphas.has(key)) alphas.set(key, 'G' + alphas.size)
    return '/' + alphas.get(key) + ' gs'
  }
  const picture = (data, width, height, filter) => {
    images.push({ dict: '/Type /XObject /Subtype /Image /Width ' + width + ' /Height ' + height + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /' + filter, data })
    // A picture stands on its bottom edge, the page here counts from the top.
    ops.push('q ' + pdfMatrix([width, 0, 0, -height, 0, height]) + ' /P' + (images.length - 1) + ' Do Q')
  }
  // From here one unit is one pixel of the picture, from the top left.
  ops.push(pdfMatrix([k, 0, 0, -k, 0, h * k]), pdfColor(boardRgb(boardSheets[content.ground].sheet), 'rg'), '0 0 ' + w + ' ' + h + ' re f')
  for (const [i, tile] of content.tiles.entries()) {
    onTile?.(i, content.tiles.length)
    await nextTask(25)
    if (signal?.aborted) return
    const rect = rects[i], corner = Math.min(w, h) * boardRadius, edge = pdfPath(roundBox(0, 0, rect.w, rect.h, corner, corner)), hair = tileHair(content, tile)
    ops.push('q', pdfMatrix([1, 0, 0, 1, rect.x, rect.y]), edge, 'W n')
    const item = tile.type === 'image' && content.frames[tile.index], art = item ? uploads.get(item.id) : tile.type === 'logo' && content.mark
    const shapes = art && logoShapes(art, item?.svg || logoSource(art))
    if (tile.type === 'colors') for (const cell of stripCells(content.colors, content.strip, rect.w, rect.h)) {
      // Every cell runs on under the ones after it, so no gap shows between two.
      const left = Math.round(cell.x * rect.w), top = Math.round(cell.y * rect.h)
      ops.push(pdfColor(boardRgb(cell.color), 'rg'), left + ' ' + top + ' ' + (rect.w - left) + ' ' + (rect.h - top) + ' re f')
    } else if (shapes) {
      const mark = boardMark(art), place = item ? picturePlace(item, rect.w, rect.h) : logoPlace(mark.crop, rect.w, rect.h)
      ops.push(pdfColor(boardRgb(item ? pictureGround(item, tones[i]) : logoGround(mark, content.colors)), 'rg'), '0 0 ' + rect.w + ' ' + rect.h + ' re f', 'q', pdfMatrix([place.k, 0, 0, place.k, place.x, place.y]))
      for (const { m, path, clips, fill, stroke } of shapes) {
        ops.push('q')
        // A clip has a matrix of its own, so its points go into the pixels of the logo.
        for (const clip of clips) ops.push(pdfPath(clip.path.map(([op, ...p]) => [op, ...p.map((v, n) => n % 2 ? clip.m[1] * p[n - 1] + clip.m[3] * v + clip.m[5] : clip.m[0] * v + clip.m[2] * p[n + 1] + clip.m[4])])), clip.even ? 'W* n' : 'W n')
        ops.push(pdfMatrix(m))
        if (fill) ops.push(fade(fill.alpha), pdfColor(fill.rgb, 'rg'), pdfPath(path), fill.even ? 'f*' : 'f')
        if (stroke) ops.push(fade(stroke.alpha), pdfColor(stroke.rgb, 'RG'), pdfNumber(stroke.width) + ' w ' + stroke.cap + ' J ' + stroke.join + ' j ' + pdfNumber(Math.max(1, stroke.miter)) + ' M [' + stroke.dash.map(pdfNumber).join(' ') + '] 0 d', pdfPath(path), 'S')
        ops.push('Q')
      }
      ops.push('Q')
    } else {
      const canvas = document.createElement('canvas')
      try {
        claimCanvas(canvas, rect.w, rect.h)
        const c = canvas.getContext('2d')
        drawBoardTile(c, content, tile, tones[i], rect.w, rect.h, { exporting: true, limit })
        if (tile.type === 'logo' || item?.fit && (boardMark(art).clear || boardMark(art).paper)) {
          // Sharp edges of a logo do not survive JPEG.
          const { data } = c.getImageData(0, 0, rect.w, rect.h), rgb = new Uint8Array(rect.w * rect.h * 3)
          for (let from = 0, to = 0; from < data.length; from += 4) { rgb[to++] = data[from]; rgb[to++] = data[from + 1]; rgb[to++] = data[from + 2] }
          picture(await deflated(rgb), rect.w, rect.h, 'FlateDecode')
        } else {
          const blob = await new Promise(done => canvas.toBlob(done, 'image/jpeg', .95))
          requireGraphics()
          if (blob?.type !== 'image/jpeg') throw Error(tr('export.notEnoughMemory'))
          picture(new Uint8Array(await blob.arrayBuffer()), rect.w, rect.h, 'DCTDecode')
        }
      } finally { canvas.width = canvas.height = 0 }
      if (signal?.aborted) return
    }
    ops.push(fade(parseInt(hair.slice(7), 16) / 255), pdfColor(boardRgb(hair), 'RG'), pdfNumber(2 * Math.max(1, Math.min(w, h) / 760)) + ' w', edge, 'S', 'Q')
  }
  const states = [...alphas].map(([value, name]) => '/' + name + ' <</ca ' + value + ' /CA ' + value + '>>').join(' ')
  return pdfFile([
    { dict: '/Type /Catalog /Pages 2 0 R' },
    { dict: '/Type /Pages /Kids [3 0 R] /Count 1' },
    { dict: '/Type /Page /Parent 2 0 R /MediaBox [0 0 ' + pdfNumber(w * k) + ' ' + pdfNumber(h * k) + '] /Contents 4 0 R /Resources <</ExtGState <<' + states + '>> /XObject <<' + images.map((_, i) => '/P' + i + ' ' + (i + 5) + ' 0 R').join(' ') + '>>>>' },
    { dict: '/Filter /FlateDecode', data: await deflated(new TextEncoder().encode(ops.join('\n'))) },
    ...images,
  ])
}

let boardFileType = 'png'
// request: a format and a long side. The window opens, saves that file at once and returns its name.
function exportBoard(request) {
  const content = boardContent(project), [w, h] = boardFormats[content.format]
  if (!content.tiles.length) return toast(tr('board.chooseMockup'))
  stopRT()
  const pick = (name, value, text) => '<button type="button" data-' + name + '="' + value + '">' + text + '</button>'
  modal(tr('export.export') + ' · ' + project.name, `
    <div id="export" class="stack">
      <fieldset class="stack">
        <div class="spread"><strong>${tr('board.board')}</strong><small id="boardPixels"></small></div>
        <div class="boardFile" style="--w:${w};--h:${h}"><canvas role="img" aria-label="${tr('board.board')}"></canvas></div>
        <div class="spread exportFormat"><strong>${tr('export.format')}</strong>
          <div class="seg">${pick('type', 'png', 'PNG') + pick('type', 'jpg', 'JPG') + pick('type', 'pdf', 'PDF')}</div></div>
        <div class="spread exportFormat" id="boardSizes"><strong>${tr('export.size')}</strong>
          <div class="group"><div class="seg">${[2048, 4096, 8192].map(v => pick('long', v, v + ' px')).join('')}</div>
            <label class="exportLong">${tr('export.longSidePx')}<input type="number" id="exportLong" min="240" step="1" value="4096"></label></div></div>
      </fieldset>
      <div class="spread">
        <div class="stack"><small role="status"></small><progress hidden aria-label="${tr('board.exporting')}"></progress></div>
        <button data-do="saveAndRestart" class="outline" id="exportRestart" hidden>${tr('app.saveAndRestart')}</button>
        <button data-do="close" class="outline" id="exportDone" hidden>${tr('export.done')}</button>
        <button type="button" data-step="cancel" class="outline" hidden>${tr('export.cancel')}</button>
        <button type="button" data-step="start" class="primary"></button>
      </div>
    </div>`)
  const root = $('#export'), controls = root.querySelector('fieldset'), status = root.querySelector('[role=status]'), progress = root.querySelector('progress')
  const start = root.querySelector('[data-step=start]'), cancel = root.querySelector('[data-step=cancel]'), done = $('#exportDone'), restart = $('#exportRestart'), field = $('#exportLong')
  const limit = exportLimit(false, navigator.deviceMemory, inkDeviceEdge), closed = new AbortController()
  let job, long = 4096
  field.max = limit
  dlg.addEventListener('close', () => { closed.abort(); job?.abort() }, { once: true })
  // The tiles that stand on the screen are ready, so the preview costs nothing.
  const preview = drawBoard(root.querySelector('canvas'), content, 960, { signal: closed.signal, screen: tile => boardScreens.get(content.shots[tile.index])?.tile?.canvas }).catch(error => console.error(error))
  const name = () => exportName(tr('board.fileName', { name: project.name })) + '.' + boardFileType
  function update() {
    const pdf = boardFileType === 'pdf', bad = !pdf && !(Number.isInteger(long) && long >= 240 && long <= limit), size = boardSize(content.format, long)
    const drawn = controls.querySelector('.on'), before = drawn && motionBefore(controls), height = controls.offsetHeight
    done.hidden = true
    $('#boardSizes').hidden = pdf
    $('#boardPixels').textContent = pdf ? tr('board.onePage') : bad ? '' : size.w + ' × ' + size.h + ' px'
    for (const button of controls.querySelectorAll('.seg button')) {
      const on = button.dataset.type ? button.dataset.type === boardFileType : +button.dataset.long === long
      button.classList.toggle('on', on)
      button.setAttribute('aria-pressed', on)
    }
    motionAfter(controls, before)
    if (drawn) unfoldFrom(controls, height)
    status.textContent = bad ? tr('export.sizeLimit', { limit }) : name()
    start.textContent = tr('export.download', { count: 1 })
    start.disabled = bad
  }
  async function download() {
    job = new AbortController()
    const { signal } = job, file = name(), gone = () => signal.aborted || !root.isConnected
    controls.disabled = start.hidden = done.hidden = true
    progress.hidden = cancel.hidden = false
    progress.max = content.tiles.length
    progress.value = 0
    status.textContent = file
    try {
      await preview
      await draftBeforeRender()
      if (gone()) return
      // A PDF carries its mockups in the largest size of this computer.
      const blob = await boardFile(project, { long: boardFileType === 'pdf' ? Math.min(8192, limit) : long, type: boardFileType, signal, onTile: i => { progress.value = i } })
      if (gone() || !blob) return
      const link = document.createElement('a')
      link.href = URL.createObjectURL(blob)
      link.download = file
      const show = kept => { if (root.isConnected) status.textContent = tr(kept ? 'export.saved' : kept === false ? 'export.notSaved' : 'export.sentToDownloads') + ' · ' + file }
      sentFiles.set(link.href, show)
      link.click()
      setTimeout(() => URL.revokeObjectURL(link.href), 30000)
      show()
      start.textContent = tr('export.downloadAgain')
      done.hidden = false
      return file
    } catch (error) {
      if (gone()) return
      console.error(error)
      status.textContent = render.unavailable(true) ? tr('export.graphicsStopped') : error.message || tr('export.couldNotFinishTheExport')
    } finally {
      controls.disabled = start.hidden = false
      restart.hidden = !render.unavailable(true)
      cancel.hidden = progress.hidden = true
      if (signal.aborted) status.textContent = tr('export.exportCanceled')
    }
  }
  if (request) {
    boardFileType = request.format
    if (request.longSide) field.value = long = request.longSide
  }
  field.oninput = () => { long = field.valueAsNumber || 0; update() }
  root.onclick = event => {
    const { type, long: side, step } = event.target.closest('button')?.dataset || {}
    if (type) boardFileType = type
    if (side) field.value = long = +side
    if (type || side) update()
    if (step === 'start') download()
    if (step === 'cancel') { job.abort(); status.textContent = tr('export.cancelingExport') }
  }
  update()
  if (request && !start.disabled) return download()
}
