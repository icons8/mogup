// Inspect the bytes first. Clipboard files and Explorer drops may have no useful MIME type.
async function importFormat(file) {
  const header = String.fromCharCode(...new Uint8Array(await file.slice(0, 1024).arrayBuffer()))
  if (header.startsWith('\x89PNG\r\n\x1a\n')) return 'PNG'
  if (header.startsWith('\xff\xd8\xff')) return 'JPEG'
  if (header.startsWith('RIFF') && header.slice(8, 12) === 'WEBP') return 'WebP'
  if (/^GIF8[79]a/.test(header)) return 'GIF'
  if (header.startsWith('BM')) return 'BMP'
  if (/^(II\*\x00|MM\x00\*)/.test(header)) return 'TIFF'
  if (header.slice(4, 8) === 'ftyp') {
    if (/avif|avis/.test(header.slice(8, 48))) return 'AVIF'
    if (/heic|heix|heif|mif1/.test(header.slice(8, 48))) return 'HEIC'
  }
  if (header.includes('%PDF-')) return 'PDF'
  if (file.type === 'image/svg+xml' || /\.svg$/i.test(file.name) || /<svg[\s>]/i.test(header)) return 'SVG'
  if (/^image\//.test(file.type)) return file.type.slice(6).toUpperCase()
  if (/\.hei[cf]$/i.test(file.name)) return 'HEIC'
  if (/\.tiff?$/i.test(file.name)) return 'TIFF'
  return tr('editing.image')
}

// A chosen file is only a link to the disk: once it is moved or changed there, a save with it fails as a whole.
async function fileInMemory(file) {
  return new File([await file.arrayBuffer()], file.name, {type:file.type})
}

// A Mac has a reader for the pictures that the browser does not open. It answers with a PNG.
async function systemArtwork(file) {
  const response = await fetch('/picture', { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: file })
  if (response.status === 413) throw Object.assign(Error(tr('importRouter.chooseAnImageUpTo2')), { large: true })
  if (!response.ok) throw Error('picture')
  return createImageBitmap(await response.blob())
}
// A larger file is a photo with more detail than a mockup shows, so the project keeps a smaller copy of it.
const heavyArtwork = 12e6, heavySide = 6000
async function decodeArtwork(file, format) {
  if (file.size > (format === 'SVG' ? heavyArtwork : 100e6)) throw Error(tr('importRouter.chooseAnImageUpTo', { count: format === 'SVG' ? 12 : 100 }))
  if (format !== 'SVG') {
    const system = /^(HEIC|HEIF|TIFF?)$/.test(format)
    const image = await createImageBitmap(file).catch(error => { if (system) return systemArtwork(file); throw error }).catch(error => {
      if (error.large) throw error
      if (system) throw Error(tr('importRouter.couldNotOpenOnThis',{format}))
      throw Error(tr('importRouter.couldNotReadTheFile'))
    })
    const { width, height } = image, k = heavySide / Math.max(width, height)
    if (width * height > 64e6) { image.close(); throw Error(tr('importRouter.chooseAnImageUpTo2')) }
    if (file.size <= heavyArtwork || k >= 1) return image
    try { return await createImageBitmap(image, { resizeWidth: Math.round(width * k), resizeHeight: Math.round(height * k), resizeQuality: 'high' }) } finally { image.close() }
  }
  // SVG runs only in the browser's isolated image decoder. Keep just the raster.
  const image = new Image()
  const url = URL.createObjectURL(file.slice(0, file.size, 'image/svg+xml'))
  try {
    image.src = url
    await image.decode()
    const {naturalWidth:w, naturalHeight:h} = image
    if (!w || !h) throw Error(tr('importRouter.couldNotDetermineTheSvg'))
    const k = 2048 / Math.max(w, h)
    const ctx = surface(Math.max(1, Math.round(w*k)), Math.max(1, Math.round(h*k)))
    ctx.drawImage(image, 0, 0, ctx.canvas.width, ctx.canvas.height)
    ctx.getImageData(0, 0, 1, 1) // Reject tainted canvases before storing or exporting.
    const bitmap = await createImageBitmap(ctx.canvas)
    // The source stays with the picture, so a PDF can carry the logo as shapes. It is only parsed there, never run.
    if (file.size <= 1e6) bitmap.svg = await file.text()
    return bitmap
  } finally {
    URL.revokeObjectURL(url)
  }
}

async function openImportRouter(file, hit = null) {
  const owner = cur, index = hit?.index ?? obj
  const target = page === 'editor' && cur.s.items[index]
  const o = target && !target.hidden ? target : null
  modal(tr('importRouter.whereShouldItGo'), '<div id="importRouter"><div class="importPreview" role="status">'+tr('importRouter.readingTheFile')+'</div>' +
    '<div class="spread"><span class="clip" title="'+esc(file.name)+'">'+esc(file.name)+'</span><small></small></div>' +
    '<div class="importChoices"></div></div>', null)
  const host = $('#importRouter'), preview = host.firstChild, choices = host.lastChild
  const active = () => dlg.open && host.isConnected
  let doc, img
  function clear() {
    doc?.destroy()
    img?.close()
    doc = img = null
    dlg.removeEventListener('close', onClose)
  }
  function onClose() { if (!active()) clear() }
  dlg.addEventListener('close', onClose)
  function fail(error) {
    clear()
    host.inert = false
    if (!active()) return
    preview.textContent = error.name === 'PasswordException' ? tr('importRouter.removeThePdfProtectionFirst') :
      error.name === 'Error' ? error.message : tr('importRouter.couldNotReadTheFile2')
    choices.replaceChildren()
    host.querySelector('select')?.remove()
  }
  function option(id, glyph, label, hint) {
    const button = document.createElement('button')
    button.dataset.import = id
    button.innerHTML = icon(glyph,19)+'<span>'+label+'<small>'+esc(hint)+'</small></span>'+icon('ChevronRight',15)
    button.onclick = () => apply(id)
    choices.append(button)
  }
  let pdf, pageNo = 1
  try {
    const format = await importFormat(file)
    if (!active()) return
    pdf = format === 'PDF'
    if (pdf && page !== 'editor') {
      clear()
      return openPdf(file)
    }
    async function showPage() {
      choices.inert = true
      const n = pageNo
      const {canvas} = await pdfPage(doc, n, 2048)
      if (!active() || n !== pageNo) return
      preview.replaceChildren(canvas)
      choices.inert = false
    }
    if (pdf) {
      preview.classList.add('pdfPreview')
      doc = await loadPdf(file)
      if (!active()) return clear()
      if (doc.numPages > 1) {
        const select = document.createElement('select')
        select.setAttribute('aria-label', tr('importRouter.pdfPageForTheDesign'))
        for (let i = 1; i <= doc.numPages; i++) select.add(new Option(tr('importRouter.pageOf',{i,numPages:doc.numPages}), i))
        select.onchange = () => { pageNo = +select.value; showPage().catch(fail) }
        host.querySelector('small').replaceWith(select)
      } else host.querySelector('small').textContent = 'PDF'
      await showPage()
    } else {
      img = await decodeArtwork(file, format)
      if (!active()) return clear()
      const k = Math.min(1, 800 / img.width, 360 / img.height)
      const ctx = surface(Math.max(1, Math.round(img.width*k)), Math.max(1, Math.round(img.height*k)))
      ctx.drawImage(img, 0, 0, ctx.canvas.width, ctx.canvas.height)
      preview.replaceChildren(ctx.canvas)
      host.querySelector('small').textContent = format+(format==='GIF' ? ' · '+tr('importRouter.firstFrame') : '')+' · '+img.width+' × '+img.height
    }
    if (!active()) return
    if (o) {
      const name = kinds[o.kind]
      if (formats[o.kind]) option('screen', 'PanelsTopLeft', isDevice(o) ? tr('importRouter.onTheScreen') : tr('importRouter.replaceDesign'),
        name + (o.deck ? ' · '+tr('importRouter.wholeCascade') : ' · '+tr('importRouter.replaceImage')))
      if (canSticker(o)) option('sticker', 'Box', hasStrap(o) ? tr('app.strapArtwork') : tr('importRouter.stickerOnTheBody'), name)
      if (!isDevice(o)) option('print', 'Layers', tr('importRouter.onTheMockup'), name+' · '+tr('importRouter.newArtwork'))
    }
    option('brand', 'SwatchBook', tr('importRouter.toTheBrandKit'), pdf ? tr('importRouter.choosePagesAndElements') : tr('importRouter.thisImageOnly'))
    if (pdf) option('scene', 'LayoutGrid', tr('importRouter.asSeparateFrames'), tr('importRouter.choosePdfPages'))
  } catch (error) { fail(error) }

  async function apply(destination) {
    if (host.inert || choices.inert) return
    host.inert = true
    try {
      if (pdf && ['brand', 'scene'].includes(destination)) {
        clear()
        return openPdf(file, null, destination)
      }
      const name = pdf ? file.name+' · '+pageNo : file.name
      if (pdf) img = await createImageBitmap(preview.firstChild)
      if (!active()) return clear()
      if (owner !== cur || (target && (page !== 'editor' || cur.s.items[index] !== target)))
        throw Error(tr('importRouter.theFrameHasChangedAdd'))
      const image = img
      img = null
      clear()
      dlg.close()
      if (destination === 'brand') {
        const title=page==='projects' ? brief?.name || name.replace(/\.[a-z0-9]+$/i,'') : project.name
        const id=page==='projects' ? null : project.imageKit
        let set=id && brandKits.find(k=>k.id===id)
        if (!set) {
          set={id:crypto.randomUUID(),title,entries:[],colors:[]}
          brandKits.push(set)
          if (page!=='projects') project.imageKit=set.id
        }
        set.entries.push({img:image,...(image.svg && {svg:image.svg}),name,thumb:preview.firstChild.toDataURL()})
        markDirty()
      }
      if (destination === 'brand' && page === 'projects') {
        if (!brief) return brandLibrary(brandKits.at(-1))
        mergeBrand('', {}, [], [{img:image, ...(image.svg && {svg:image.svg}), name, thumb:preview.firstChild.toDataURL()}])
        return
      }
      const id = storeBrandImage(image, name)
      if (destination === 'brand') {
        ;(project.brandAssets ??= []).push(id)
        kit().unshift(id)
        markDirty()
        redraw()
        return toast(tr('importRouter.imageAddedToTheBrand'))
      }
      if (destination === 'sticker') return addBodySticker(o, id, hit?.slot === 5 ? hit.uv : null)
      obj = index
      part = 0
      pop = ''
      adding = cameraMode = false
      panel = 'item'
      tool = 'select'
      if (destination === 'screen') {
        selected = 'object'
        return applyScreenPages(o, [id], true)
      }
      addPrint(id, null, hit?.slot === 0 ? hit.uv : null, hit?.anchor)
    } catch (error) { fail(error) }
  }
}

const importDrop = document.createElement('div')
importDrop.id = 'importDrop'
document.body.append(importDrop)
let dropTimeout
const onKitPage = () => page === 'projects' && !brief && !!kitPage
window.addEventListener('dragover', e => {
  if (e.defaultPrevented || !e.dataTransfer.types.includes('Files')) return
  e.preventDefault()
  if (dlg.open && !dlg.classList.contains('floating')) return
  importDrop.textContent = onKitPage() ? tr('brandImport.dropToAdd') : tr('importRouter.dropTheFileAndChoose')
  importDrop.classList.add('active')
  clearTimeout(dropTimeout)
  dropTimeout = setTimeout(() => importDrop.classList.remove('active'), 350)
})
window.addEventListener('drop', e => {
  importDrop.classList.remove('active')
  if (e.defaultPrevented || e.composedPath().includes(chat)) return
  const dt = e.dataTransfer
  if (dt.files.length) {
    e.preventDefault()
    const role = e.target.closest?.('[data-kit-role]')?.dataset.kitRole
    if (onKitPage() && !dlg.open) return importKitFiles([...dt.files], kitPage === 'all' ? null : kitPage, role)
    if ($('#sourceKit.kitCreate') && dlg.open) return importKitFiles([...dt.files], kitDraft, role)
    if (dt.files.length > 1) return toast(tr('importRouter.addOneFileAtA'))
    if (dlg.open && !dlg.classList.contains('floating')) {
      if ($('#sourceKit #siteKit')) sourceFile($('#sourceKit'), dt.files[0])
      return
    }
    const hit = page === 'editor' && e.composedPath().includes(stage) ? pick(e.clientX, e.clientY) : null
    return openImportRouter(dt.files[0], hit)
  }
  const url = (dt.getData('text/uri-list') || dt.getData('text/plain')).split(/\r?\n/).find(s=>/^https:\/\//i.test(s))
  if (url && !dlg.open) {
    e.preventDefault()
    importSource(url)
  }
})
window.addEventListener('paste', e => {
  if (e.defaultPrevented || dlg.open || e.composedPath().includes(chat) ||
      e.target.closest?.('input, textarea, select, [contenteditable]')) return
  const dt = e.clipboardData
  let file = dt.files[0]
  if (!file) {
    const text = dt.getData('text/plain').trim()
    if (!/^(?:<\?xml[^>]*>\s*)?<svg[\s>]/i.test(text)) return
    file = new File([text], tr('importRouter.clipboardSvg'), {type:'image/svg+xml'})
  }
  e.preventDefault()
  if (dt.files.length > 1) return toast(tr('importRouter.addOneFileAtA'))
  openImportRouter(file)
})
