let activeExports = 0
// PNG and JPEG are already compressed. Store the blobs directly in a UTF-8 ZIP.
async function exportZip(files, cancelled) {
  const table = Uint32Array.from({ length: 256 }, (_, x) => {
    for (let i = 0; i < 8; i++) x = (x >>> 1) ^ (x & 1 ? 0xedb88320 : 0)
    return x
  })
  const encoder = new TextEncoder()
  const body = [], directory = []
  const now = new Date()
  let offset = 0, size = 0
  for (const file of files) {
    const name = encoder.encode(file.name)
    const bytes = new Uint8Array(await file.blob.arrayBuffer())
    if (cancelled()) return
    let crc = -1
    for (let i = 0; i < bytes.length; i++) crc = (crc >>> 8) ^ table[(crc ^ bytes[i]) & 255]

    const local = new DataView(new ArrayBuffer(30))
    local.setUint32(0, 0x04034b50, true)
    local.setUint16(4, 20, true)
    local.setUint16(6, 0x800, true)
    local.setUint16(10, (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1), true)
    local.setUint16(12, ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate(), true)
    local.setUint32(14, ~crc, true)
    local.setUint32(18, bytes.length, true)
    local.setUint32(22, bytes.length, true)
    local.setUint16(26, name.length, true)
    body.push(local, name, file.blob)

    const entry = new DataView(new ArrayBuffer(46))
    entry.setUint32(0, 0x02014b50, true)
    entry.setUint16(4, 20, true)
    new Uint8Array(entry.buffer).set(new Uint8Array(local.buffer, 4), 6)
    entry.setUint32(42, offset, true)
    directory.push(entry, name)
    offset += local.byteLength + name.length + bytes.length
    size += entry.byteLength + name.length
  }
  if (files.length >= 65535 || offset + size >= 0xffffffff)
    throw new Error(tr('export.theSeriesIsTooLarge'))
  const end = new DataView(new ArrayBuffer(22))
  end.setUint32(0, 0x06054b50, true)
  end.setUint16(8, files.length, true)
  end.setUint16(10, files.length, true)
  end.setUint32(12, size, true)
  end.setUint32(16, offset, true)
  return new Blob([...body, ...directory, end], { type: 'application/zip' })
}

function exportName(name) {
  const clean = name.replace(/[<>:"/\\|?*\x00-\x1f\u202a-\u202e\u2066-\u2069]/g, '_').replace(/^[. ]+|[. ]+$/g, '')
  return /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(clean) ? '_' + clean : clean || 'mogup'
}

// The scene keeps its own frame size. Only the file grows: an enlarged frame holds several
// full-size canvases (4 bytes per pixel each) at once, so memory sets the limit, not the
// texture size of the graphics card, which only ever draws tiles.
const exportEdges = { live: 8192, rt: 4096 }
function exportLimit(rt, memory, deviceEdge = Infinity) {
  const edge = rt ? exportEdges.rt : memory && memory <= 4 ? 4096 : exportEdges.live
  return Math.min(edge, deviceEdge)
}
function exportSize({ w, h }, long) {
  if (!long) return { w, h }
  const k = long / Math.max(w, h)
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) }
}
// The desktop app tells what became of a file: saved, or canceled in the save dialog. A browser says nothing.
const sentFiles = new Map()
function downloadDone(url, kept) {
  sentFiles.get(url)?.(kept)
  sentFiles.delete(url)
}
// The items stay shared with the frame, so the loaded models still belong to them.
function enlarged(shot, size) {
  if (size.w === shot.w && size.h === shot.h) return shot
  const big = { ...shot, ...size }, treatment = activeTreatment(shot)
  if (treatment) big.treatment = { ...treatment, key: shootKey(big) }
  return big
}
// A browser out of memory leaves a large canvas blank and reports nothing.
function claimCanvas(canvas, w, h) {
  canvas.width = w
  canvas.height = h
  const c = canvas.getContext('2d')
  c.fillRect(w - 1, h - 1, 1, 1)
  if (c.getImageData(w - 1, h - 1, 1, 1).data[3] !== 255) throw Error(tr('export.notEnoughMemory'))
  c.clearRect(w - 1, h - 1, 1, 1)
}
// Every canvas is blank once the graphics process dies, and its file still has the right size.
// Call this after reading a picture, before it is saved or sent anywhere.
function requireGraphics() {
  if (render.unavailable(true)) throw Error(tr('app.gpuUnavailableShowingTheLast'))
}
async function pngSize(blob) {
  const head = new DataView(await blob.slice(16, 24).arrayBuffer())
  return { w: head.getUint32(0), h: head.getUint32(4) }
}
const zipPart = 2e9

function exportShot(request) {
  if (!request && boardShown()) return exportBoard()
  const editor = page === 'editor'
  const folio = !editor && project.folio
  const list = frames().filter((f) => !folio || f.show)
  if (!list.length) return toast(tr('export.addFramesFromTheGrid'))
  stopRT()
  const shots = list.map((f) => ({ shot: folio ? portfolioShot(f) : f.s, name: f.s.name }))
  const cards = shots.map(({ shot: s, name }, i) =>
    `<label class="frame" title="${esc(name)}">
      <input type="checkbox" ${!editor || list[i] === cur ? 'checked' : ''}>
      <img alt="" src="${thumb(s)}">
      <span class="clip"><strong>${esc(name)}</strong>
        <small><span class="exportPixels"></span>${folio && portfolioVersion(list[i]) >= 0 ? ' · № ' + (portfolioVersion(list[i]) + 1) : ''}</small>
      </span>
    </label>`).join('')
  modal(tr('export.export')+' · ' + project.name, `
    <div id="export" class="stack">
      <fieldset class="stack">
        <div class="spread">
          <strong>${folio ? tr('export.portfolio') : tr('export.workingFrames')}</strong>
          <div class="group" ${list.length === 1 ? 'hidden' : ''}>
            ${editor ? '<button data-export="current">'+tr('export.currentOnly')+'</button>' : ''}
            <button data-export="all">${tr('export.selectAll')}</button>
            <button data-export="none">${tr('export.deselectAll')}</button>
          </div>
        </div>
        <div class="export-list">${cards}</div>
        <div class="spread exportFormat">
          <strong>${tr('export.format')}</strong>
          <div class="seg">
            <button data-export="png">PNG</button>
            <button data-export="jpg">JPG</button>
            <button data-export="alpha">${tr('export.pngTransparentBackground')}</button>
          </div>
        </div>
        <div class="spread exportFormat">
          <strong>${tr('export.size')}</strong>
          <div class="group">
            <div class="seg">
              <button data-long="">${tr('export.asInFrame')}</button>
              <button data-long="4096">4096 px</button>
              <button data-long="8192">8192 px</button>
            </div>
            <label class="exportLong">${tr('export.longSidePx')}<input type="number" id="exportLong" min="240" step="1" value="${request?.longSide || ''}"></label>
          </div>
        </div>
        <small id="exportEnlarged" role="note" hidden>${tr('export.generatedPicturesOnlyStretch')}</small>
        <label class="spread check">Ray tracing<input type="checkbox" id="exportRT" ${request?.rt || !request && rtMode==='cycles'?'checked':''}></label>
        <label class="spread check" id="exportCatcherRow" hidden>${tr('export.keepObjectShadows')}<input type="checkbox" id="exportCatcher" ${request?.shadows===false?'':'checked'}></label>
        <small id="exportAlphaGlass" hidden>${tr('export.glassKeepsItsHighlightsAnd')}</small>
        <small id="exportMaterialNotice" role="note" hidden></small>
        <small id="exportFontNotice" role="note" hidden></small>
      </fieldset>
      <div class="spread">
        <div class="stack">
          <small role="status"></small>
          <small id="exportBlender" hidden>${blenderLink()}</small>
          <progress hidden aria-label="${tr('export.exportingFrames')}"></progress>
        </div>
        <button data-do="saveAndRestart" class="outline" id="exportRestart" hidden>${tr('app.saveAndRestart')}</button>
        <button data-do="close" class="outline" id="exportDone" hidden>${tr('export.done')}</button>
        <button data-export="cancel" class="outline" hidden>${tr('export.cancel')}</button>
        <button data-export="start" class="primary"></button>
      </div>
    </div>`)

  const root = $('#export')
  const controls = root.querySelector('fieldset')
  const boxes = [...root.querySelectorAll('.export-list input')]
  const rt = $('#exportRT')
  const status = root.querySelector('[role=status]')
  const progress = root.querySelector('progress')
  const start = root.querySelector('[data-export=start]')
  const done = $('#exportDone')
  const restart = $('#exportRestart')
  const longSide = $('#exportLong')
  const cancel = root.querySelector('[data-export=cancel]')
  let format = request?.format || 'png', filename, selected, job, showSent, noBlender = false, checks = 0
  const cancelled = () => job.signal.aborted || !dlg.open || !root.isConnected
  // Without Blender ray tracing cannot start. Say it before Download is pressed, and look again when the person comes back.
  async function checkBlender() {
    if (request || !rt.checked) return
    const check = ++checks, missing = await blenderMissing()
    if (check !== checks || !rt.checked || missing === noBlender || start.hidden || !root.isConnected) return
    noBlender = missing
    update()
  }
  addEventListener('focus', checkBlender)
  dlg.addEventListener('close', () => {
    removeEventListener('focus', checkBlender)
    job?.abort()
  }, { once:true })

  function fontNotice() {
    const note = $('#exportFontNotice')
    note.textContent = sceneFontNotes(shots.filter((_, i) => boxes[i].checked).map(({ shot }) => shot)).join(' ')
    note.hidden = !note.textContent
  }
  if (fontJobs(shots.map(({ shot }) => shot), true).length) fontsReady(shots.map(({ shot }) => shot)).then(() => {
    if (!root.isConnected) return
    root.querySelectorAll('.export-list img').forEach((img, i) => { img.src = thumb(shots[i].shot) })
    fontNotice()
  })
  function update() {
    showSent = null
    done.hidden = true
    const checked = shots.filter((_, i) => boxes[i].checked)
    const count = checked.length
    const limit = exportLimit(rt.checked, navigator.deviceMemory, inkDeviceEdge)
    const long = longSide.valueAsNumber || 0
    const badLong = longSide.validity.badInput || longSide.value !== '' && !(Number.isInteger(long) && long >= 240)
    const sizeOf = shot => exportSize(shot, badLong ? 0 : long)
    longSide.max = limit
    root.querySelectorAll('.exportPixels').forEach((el, i) => {
      const { w, h } = sizeOf(shots[i].shot)
      el.textContent = `${w} × ${h} px`
    })
    const tooLarge = checked.find(({ shot }) => { const { w, h } = sizeOf(shot); return Math.max(w, h) > limit })
    root.querySelector('#exportEnlarged').hidden = format === 'alpha' || !checked.some(({ shot }) => {
      const picture = activeTreatment(shot) && uploads.get(shot.treatment.id), { w, h } = sizeOf(shot)
      return picture && w > shot.w && Math.min(w / picture.width, h / picture.height) > 1.05
    })
    const fallbacks=rt.checked?cyclesMaterialFallbacks(checked.map(({shot})=>shot).filter(shot=>!activeTreatment(shot))):[]
    const notice=root.querySelector('#exportMaterialNotice');notice.hidden=!fallbacks.length;notice.textContent=materialFallbackText(fallbacks)
    fontNotice()
    const needBg = format === 'jpg' && checked.some(({ shot }) => shot.bg === null && !activeTreatment(shot))
    root.querySelector('#exportAlphaGlass').hidden = format !== 'alpha' || !checked.some(({shot})=>shot.items.some(o=>o.glass&&!o.hidden))
    root.querySelector('#exportCatcherRow').hidden = format !== 'alpha' || rt.checked && !checked.some(({shot}) => plusDarker(shot))
    const cutout = format === 'alpha' && checked.some(({shot}) => activeTreatment(shot))
    const needBlender = noBlender && rt.checked && checked.some(({ shot }) => !activeTreatment(shot))
    root.querySelector('#exportBlender').hidden = !needBlender
    const ext = format === 'jpg' ? '.jpg' : '.png'
    const digits = Math.max(2, String(count).length)
    selected = checked.map(({ shot, name }, i) => ({
      shot,
      size: sizeOf(shot),
      name: (count > 1 ? String(i + 1).padStart(digits, '0') + ' - ' : '') + exportName(name) + ext,
    }))
    filename = count > 1 ? exportName(project.name) + '.zip' : selected[0]?.name
    const before = motionBefore(controls)
    for (const button of controls.querySelectorAll('.seg button')) {
      const on = 'long' in button.dataset ? button.dataset.long === longSide.value : button.dataset.export === format
      button.classList.toggle('on', on)
      button.setAttribute('aria-pressed', on)
    }
    motionAfter(controls, before)
    status.textContent = badLong || tooLarge ? rt.checked ? tr('export.rtSizeLimit', { limit }) : tr('export.sizeLimit', { limit }) :
      needBlender ? tr('export.rayTracingNeedsBlender') :
      needBg ? tr('export.jpgRequiresABackgroundOn') :
      cutout ? tr('export.frameTreatmentsAreNotIncluded') : filename || tr('export.selectAtLeastOneFrame')
    start.textContent = tr('export.download',{count}) + (count > 1 ? ' · ZIP' : '')
    start.disabled = !count || needBg || badLong || !!tooLarge || needBlender
  }

  async function download() {
    activeExports++
    showSent = null
    job = new AbortController()
    controls.disabled = start.hidden = done.hidden = true
    progress.hidden = cancel.hidden = false
    progress.max = selected.length
    progress.value = 0
    const canvas = document.createElement('canvas')
    const mime = format === 'jpg' ? 'image/jpeg' : 'image/png'
    const saved = [], failed = []
    let files = [], bytes = 0
    async function renderFrame({ shot: frame, size }, label) {
      const shot = enlarged(frame, size)
      let blob, sheet = canvas
      const traced = rt.checked && !activeTreatment(shot)
      if (traced) {
        const data = finalScene(shot, shot.w, 32, format === 'alpha', false, root.querySelector('#exportCatcher').checked)
        data.singlePass = true
        const result = await renderCycles(data, job.signal, msg => {
          if (msg.status) status.textContent = label + ' · ' + msg.status
        })
        blob = new Blob([Uint8Array.fromBase64(result.png)], {type:'image/png'})
        if (format === 'jpg') {
          const img = await createImageBitmap(blob)
          // Its own canvas: the one of the frames may be blank already, and the finished picture is good.
          sheet = surface(1, 1).canvas
          claimCanvas(sheet, img.width, img.height)
          sheet.getContext('2d').drawImage(img, 0, 0)
          img.close()
        }
      } else {
        claimCanvas(canvas, shot.w, shot.h)
        paint(shot, canvas, shot.w, format === 'alpha', true, false, true, false, root.querySelector('#exportCatcher').checked)
        requireGraphics()
        if(!activeTreatment(shot) || format==='alpha')requireWrapExport(shot,models)
      }
      if (cancelled()) return
      if (!blob || format === 'jpg') blob = await new Promise((resolve) => sheet.toBlob(resolve, mime, 0.95))
      if (cancelled()) return
      if (!traced) requireGraphics()
      // A JPG is opaque, so an empty corner means the canvas was blanked before it became a file.
      else if (format === 'jpg' && !sheet.getContext('2d').getImageData(0, 0, 1, 1).data[3]) throw Error(tr('export.graphicsStopped'))
      const real = blob?.type !== mime ? {} : format === 'jpg' ? { w: sheet.width, h: sheet.height } : await pngSize(blob)
      if (real.w !== size.w || real.h !== size.h) throw new Error(tr('export.couldNotSaveTryAgain',{name:shot.name}))
      return blob
    }
    async function save(last) {
      let name = filename
      if (selected.length > 1) {
        status.textContent = tr('export.creatingZip')
        if (!last || saved.length) name = filename.replace(/\.zip$/, ' - ' + (saved.length + 1) + '.zip')
      }
      const result = selected.length === 1 ? files[0].blob : await exportZip(files, cancelled)
      if (cancelled()) return
      const link = document.createElement('a')
      link.href = URL.createObjectURL(result)
      link.download = name
      const file = { name }
      sentFiles.set(link.href, kept => {
        file.kept = kept
        if (saved.includes(file)) showSent?.()
      })
      link.click()
      setTimeout(() => URL.revokeObjectURL(link.href), 30000)
      saved.push(file)
      files = []
      bytes = 0
    }
    try {
      await draftBeforeRender()
      if (fontJobs(selected.map(entry => entry.shot), true).length) status.textContent = tr('fonts.waiting')
      await Promise.race([fontsReady(selected.map(entry => entry.shot)), new Promise(done => job.signal.addEventListener('abort', done, { once: true }))])
      if (cancelled()) return
      fontNotice()
      for (const [i, entry] of selected.entries()) {
        const label = tr('export.frameOf',{number:i + 1,total:selected.length})
        status.textContent = label + ' · ' + entry.shot.name
        await new Promise((resolve) => setTimeout(resolve, 25))
        if (cancelled()) return
        // One frame that does not fit must not take the finished ones with it.
        let blob
        try { blob = await renderFrame(entry, label) }
        catch (error) {
          if (cancelled()) return
          const lost = render.unavailable(true)
          if (lost) error = Error(tr('export.graphicsStopped'))
          noBlender = error.cause === 'blender'
          if (selected.length === 1) throw error
          console.error(error)
          // Without graphics the frames that follow would be blank too.
          for (const { shot } of lost ? selected.slice(i) : [entry]) failed.push({ name: shot.name, reason: error.message })
          if (lost) break
        }
        if (cancelled()) return
        if (blob) {
          if (files.length && bytes + blob.size > zipPart) await save(false)
          if (cancelled()) return
          files.push({ name: entry.name, blob })
          bytes += blob.size
        }
        progress.value = i + 1
      }
      if (files.length) await save(true)
      if (cancelled()) return
      const missing = failed.length ? tr('export.framesNotSaved', { names: failed.map(f => f.name).join(', '), reason: failed.at(-1).reason }) : ''
      if (!saved.length) throw Error(missing, { cause: noBlender ? 'blender' : undefined })
      const names = saved.map(file => file.name).join(', ') + (missing && ' · ' + missing)
      showSent = () => {
        const parts = [[true, tr('export.saved')], [undefined, tr('export.sentToDownloads')], [false, tr('export.notSaved')]].flatMap(([kept, text]) => {
          const group = saved.filter(file => file.kept === kept)
          return group.length ? text + ' · ' + group.map(file => file.name).join(', ') : []
        })
        status.textContent = [...parts, ...(missing ? [missing] : [])].join(' · ')
      }
      showSent()
      start.textContent = tr('export.downloadAgain')
      done.hidden = false
      if (request) { dlg.close(); return names }
    } catch (error) {
      if (cancelled()) return
      if (request) throw error
      console.error(error)
      noBlender = error.cause === 'blender'
      if (noBlender) update()
      else status.textContent = error.message || tr('export.couldNotFinishTheExport')
    } finally {
      activeExports--
      controls.disabled = start.hidden = false
      restart.hidden = !render.unavailable(true)
      cancel.hidden = progress.hidden = true
      if (job.signal.aborted) status.textContent = tr('export.exportCanceled')
      // Hundreds of megabytes of full-size layers would otherwise stay until the next export.
      canvas.width = canvas.height = 0
      previousExport = null
      shadowPlate = document.createElement('canvas').getContext('2d')
      draw()
    }
  }

  longSide.oninput = update
  root.onchange = () => {
    update()
    checkBlender()
  }
  root.onclick = (event) => {
    const size = event.target.closest('[data-long]')
    if (size) {
      longSide.value = size.dataset.long
      return update()
    }
    const action = event.target.closest('[data-export]')?.dataset.export
    if (!action) return
    if (action === 'start') return download()
    if (action === 'cancel') {
      job.abort()
      status.textContent = tr('export.cancelingExport')
      return
    }
    if (['png', 'jpg', 'alpha'].includes(action)) format = action
    else boxes.forEach((box, i) => box.checked = action === 'all' || (action === 'current' && list[i] === cur))
    update()
  }
  if (request?.all) boxes.forEach(box=>box.checked=true)
  if (request?.frames) boxes.forEach((box,i)=>box.checked=request.frames.includes(list[i]))
  update()
  if (request && !start.disabled) return download()
  checkBlender()
  if (editor) boxes[list.indexOf(cur)].scrollIntoView({ block: 'nearest' })
}
