// Dimensions are composition units. These are artwork formats, not measured device housings.
const formats = {
  web: ['Website screen', 4.8, 3, 0.026],
  phone: ['Phone screen', 1.8, 3.9, 0.1],
  laptop: ['Laptop', 4, 2.5, 0.07],
  tablet: ['Tablet', 2.7, 3.6, 0.11],
  billboard: ['Billboard', 5.4, 2.7, 0.066],
  city: ['City light', 2.4, 3.6, 0.09],
  poster: ['Poster', 2.55, 3.606, 0.012],
}
for (const [kind, [name]] of Object.entries(formats)) {
  kinds[kind] = name
  parts[kind] = ['Base']
}
parts.phone = parts.tablet = ['Screen', 'Body']
parts.laptop = ['Screen', 'Body', 'Trackpad']
const looks = {atelier:'Product studio',white:'White studio', workbench:'Three-point studio', rakecloth:'Raking light', sculptedge:'Rim-lit studio', gallery:'Gallery', beam:'Hard beam', cyclo:'Color cyclorama', studio: 'Soft studio', contour: 'Contour', window: 'Window', horizon: 'Horizon' }
function cascade() {
  const base = productScene(products.siteWide).items[0]
  const items = [2, 1, 3, 0, 4].map((i) => {
    const k = i - 2,
      scale = 2.35 / formats.siteWide[1]
    return {
      ...copy(base), page: i, color: [tones.cream, tones.orange, tones.pink, tones.pine, tones.yellow][i],
      deck: i + 1,
      x: 0.22 - k * k * 0.11,
      y: 1.8 - k * 1.04 - scale * formats.siteWide[2] / 2,
      z: k * 0.14,
      scale,
      height: scale,
      roll: 0,
      yaw: 0,
      pitch: 0,
    }
  })
  return shot('Screen cascade', 'siteWide', 0, 6, {
    category: 1,
    items,
    floating: true,
    angle: -3,
    elev: 0,
    zoom: 0.8,
    w: 1120,
    h: 1600,
    fov: 16,
  })
}
function packageDemo() {
  const o = item('box', 0, false)
  Object.assign(o, {
    color: tones.cream,
    logo: 'Index',
    caption: 'PAPER    /    SERIES     001',
    ink: 2,
    captionInk: 4,
    gloss: 19,
    metal: 0,
  })
  o.layers.logo.y = 285
  o.layers.caption.y = 506
  o.layers.logo.sx = o.layers.logo.sy = 1.14
  o.print1 = '01'
  o.layers.print1 = { ...transform(0, 829), sx: 3, sy: 3, ink: 2 }
  return shot('In the air', 'box', 0, 6, {
    category: 1,
    items: [o],
    look: 'horizon',
    angle: -23,
    elev: -6,
    py: -0.07,
    zoom: 0.84,
    fov: 15,
  })
}
// Original demo artwork is drawn into the same texture as a user's screenshot.
function drawSample(c, aspect, n, kind) {
  c.save()
  const w = 1000,
    h = w / aspect
  c.scale(2048 / w, 1152 / h)
  const bg = ['#fa4827', '#17171b', '#f7f6f2', '#1b1b1d', '#ff492c'][n]
  const p=products[kind]
  if (p?.category==='print' || p?.shape==='sign') {
    const [paper,ink,accent]=[
      ['#141c28','#f8eede','#ff6f35'],['#f4eedc','#192d25','#728855'],
      ['#e65f3b','#281910','#ffd8b7'],['#323cc5','#f9f7e1','#bbd2ff'],['#e3e7d7','#122624','#f46330']
    ][n]
    c.fillStyle=paper
    c.fillRect(0,0,w,h)
    const unit=Math.min(w,h)
    const label=(text,x,y,size,weight=500)=>{
      c.fillStyle=ink
      c.letterSpacing=(-.05*size)+'px'
      c.font=weight+' '+size+'px Inter,Arial'
      c.fillText(text,x,y)
    }
    const card=h<850
    const x=card?w*.77:w*.51, y=card?h*.49:h*.55
    c.save()
    c.translate(x,y)
    c.rotate(-.51)
    c.fillStyle=accent
    for(let j=0;j<7;j++){
      c.beginPath()
      c.ellipse((j-3)*unit*.084,0,unit*.049,unit*(.17+.175*Math.cos((j-3)*.46)),0,0,tau)
      c.fill()
    }
    c.restore()
    const title=card?'Forma®':['Motion','Studies','Process','Orbit','Archive'][n]
    label(title,w*.055,card?h*.48:w*.226,Math.min(unit*.245,w*.207,(card?1.38:1.51)*w/title.length),660)
    label(card?'Design Office':'Forma®   /   Design Office',w*.06,card?h*.60:w*.32,unit*.047)
    label('Volume 0'+(n+1),w*.06,h-unit*.084,unit*.037)
    label('2026',w*.81,h-unit*.084,unit*.037)
    c.restore()
    return
  }
  const outdoor = kind === 'billboard' || kind === 'city'
  const fg = n === 2 || outdoor ? '#16161a' : '#fffaf5'
  c.fillStyle = bg
  c.fillRect(0, 0, w, h)
  function word(t, x, y, size, weight = 500, spacing = -0.055) {
    c.font = weight + ' ' + size + 'px Inter,Arial'
    c.letterSpacing = spacing * size + 'px'
    c.fillStyle = fg
    c.fillText(t, x, y)
  }
  if (outdoor) {
    const tall = kind === 'city'
    const g = c.createLinearGradient(0, 0, w, h)
    g.addColorStop(0, '#c8c3f6')
    g.addColorStop(0.65, '#f5f2ee')
    g.addColorStop(1, '#f6ddc0')
    c.fillStyle = g
    c.fillRect(0, 0, w, h)
    const y = tall ? 960 : 94
    c.fillStyle = '#fff'
    const x = tall ? 500 : 96,
      r = tall ? 350 : 52
    c.beginPath()
    c.moveTo(x - r, y)
    c.quadraticCurveTo(x, y, x, y - r)
    c.quadraticCurveTo(x, y, x + r, y)
    c.quadraticCurveTo(x, y, x, y + r)
    c.quadraticCurveTo(x, y, x - r, y)
    c.fill()
    const tx = tall ? 52 : 488,
      ty = tall ? 250 : 357,
      size = tall ? 104 : 53
    word(['Space for', 'Ideas in', 'A brighter', 'Form and', 'Beyond'][n], tx, ty, size)
    word(['new ideas.', 'motion.', 'tomorrow.', 'function.', 'the grid.'][n], tx, ty + size, size)
    word('Forma®', tall ? 52 : 45, tall ? 83 : 411, tall ? 40 : 19)
    word('Graphic design office   /   2026', tall ? 52 : 45, tall ? 1405 : 443, tall ? 29 : 14)
    c.restore()
    return
  }
  word('Forma®', 42, 63, 38, 640)
  word('Independent design office', 400, 57, 19, 520, -0.02)
  word('Work              Info             ↗', 750, 57, 19, 520, -0.02)
  c.fillStyle = fg
  c.fillRect(42, 88, 916, 1.3)
  const tall = h > 900
  if (tall) {
    word('Creative', 35, 282, 176)
    word('practice.', 35, 444, 176)
  } else {
    word(['In motion', 'Selected', 'New ways', 'Research', 'Editions'][n], 34, 220, 122)
    word(['2026', 'projects', 'of seeing', '& design', 'No. 04'][n], 34, 328, 122)
  }
  // A helicoidal stack of elliptical rings, preserving negative space around the type.
  c.save()
  c.translate(tall ? 496 : 762, tall ? (h + 446) / 2 : h * 0.55)
  const scale = tall ? Math.min(2, (h - 598) / 416) : Math.min(0.86, (h - 205) / 430)
  c.scale(scale, scale)
  c.rotate(-0.89 + n * 0.52)
  for (let j = 0; j < 54; j++) {
    const a = (j / 54) * Math.PI
    c.beginPath()
    c.ellipse(0, 0, 213, 70 + 45 * Math.sin(a * 2), a, 0, tau)
    c.lineWidth = 8
    c.strokeStyle = bg
    c.stroke()
    c.lineWidth = 4
    c.strokeStyle = n === 2 ? '#fc4926' : n === 1 ? '#afaff9' : n === 3 ? '#f9ff5f' : fg
    c.stroke()
  }
  c.restore()
  word('Art direction, identity', 43, h - 74, 23)
  word('and digital experiences', 43, h - 47, 23)
  word('0' + (n + 1) + '  /  05', 853, h - 49, 22)
  c.restore()
}
function pageImage(o) {
  return uploads.get(o.pages?.[o.page])
}
function overflowRatio(o) {
  const img = pageImage(o)
  if (!img || o.pdf) return 0
  const [, w, h] = formats[o.kind]
  return ((img.height / img.width) * w) / h - 1
}
function drawPage(c, o) {
  const [, w, h] = formats[o.kind]
  const img = pageImage(o)
  if (!img) return drawSample(c, w / h, 'abcde'.indexOf(o.pages[o.page]), o.kind)
  const extra = overflowRatio(o)
  c.drawImage(img, 0, -1152 * extra * (extra > 0 ? o.scroll / 100 : 0.5), 2048, 1152 * (1 + extra))
}
function isDevice(o) {
  return ['laptop','phone','tablet','monitor'].includes(products[o.kind]?.device || o.kind)
}
// Only the label: the exact ratio with sides up to 20, or else the simplest one within 1%.
const aSeries = (w, h) => Math.abs(Math.max(w, h) / Math.min(w, h) / Math.SQRT2 - 1) < .005
function designRatio(w, h) {
  const long = Math.max(w, h), short = Math.min(w, h)
  for (const near of [.001, .01]) for (let a = 1; a <= 20; a++) {
    const b = Math.round(a * short / long)
    if (b && Math.abs(b * long / (a * short) - 1) <= near) return w < h ? b + ':' + a : a + ':' + b
  }
  return ratio({ w:Math.round(w*100),h:Math.round(h*100) })
}
function screenPanel(o) {
  const img = pageImage(o)
  const [, w, h] = formats[o.kind]
  return groupHeader('objectLayout',isDevice(o)?tr('surfaces.screen'):tr('surfaces.yourDesign'),'Image',
    img ? img.width+' × '+img.height : !isDevice(o) && aSeries(w, h) ? tr('surfaces.aSeries') : designRatio(w, h)) + section(
    btn('pages', (isDevice(o) ? icon('ImagePlus', 16) + tr('artwork.replaceScreen') : icon('ImageUpload', 16) + tr('surfaces.uploadDesigns')), 'outline'),
    o.pages?.length > 1
      ? spread(
          ico('flip:-1', 'ChevronLeft', tr('surfaces.previousDesign')),
          '<span>' + tr('surfaces.of',{n:o.page + 1,count:o.pages.length}) + '</span>',
          ico('flip:1', 'ChevronRight', tr('surfaces.nextDesign')),
        )
      : '',
    overflowRatio(o) > 0.001 ? amount('scroll', tr('surfaces.scroll'), 0, 100) : '',
    '<small class="note wrap">' +
      (img
        ? (o.deck ? tr('surfaces.wholeCascade')+' · ' : '') + esc(img.filename)
        : o.deck
          ? tr('surfaces.theFilesWillFillThe')
          : o.pages
            ? tr('surfaces.demoScrollWithTheWheel')
            : tr('surfaces.pngJpgOrWebp')) +
      '</small>',
    o.pages ? btn('clearPage', o.deck ? tr('surfaces.removeCascadeDesigns') : tr('surfaces.removeDesign'), 'muted') : '',
  ) + '</details>'
}
function screenGroup(s, o) {
  return o.deck ? s.items.filter((v) => v.deck) : [o]
}
function turnPage(delta) {
  const o = current()
  change((s) => {
    for (const p of screenGroup(s, o)) {
      if (!p.pages) continue
      p.page = (p.page + delta + p.pages.length) % p.pages.length
      p.scroll = 0
    }
  })
}

$('#pages').onchange = async (e) => {
  const files = Array.from(e.target.files)
  e.target.value = ''
  const o = current(),
    owner = cur
  if (!files.length) return
  const images = []
  try {
    const vector = await Promise.all(files.map(async (f) => await importFormat(f) === 'SVG'))
    if (
      files.length > 12 ||
      files.some((f, i) => !vector[i] && !['image/png', 'image/jpeg', 'image/webp'].includes(f.type) || f.size > 12e6)
    )
      return toast(tr('surfaces.chooseUpTo12Png'))
    let area = 0
    for (const [i, file] of files.entries()) {
      const image = await (vector[i] ? decodeArtwork(file, 'SVG') : createImageBitmap(file))
      images.push(image)
      image.filename = file.name
      area += image.width * image.height
      if (area > 64000000) throw Error('size')
    }
  } catch (error) {
    images.forEach((i) => i.close())
    return toast(
      error.message === 'size' ? tr('surfaces.chooseDesignsUpTo64') : tr('surfaces.couldNotReadTheDesign'),
    )
  }
  if (owner !== cur || o !== current() || page !== 'editor') {
    images.forEach((i) => i.close())
    return
  }
  const ids = images.map((img) => {
    const id = '\u0000asset' + uploads.size
    uploads.set(id, img)
    return id
  })
  applyScreenPages(o, ids)
}
function applyScreenPages(o, ids, reveal = false) {
  change((s) => {
    const model = reveal && canSticker(o) && models.find(m => m.item === o)
    if (model && (model.lid || model).worldToLocal(camera.position.clone()).z < 0) {
      s.cameraRoll = 0
      Object.assign(s,cameraOrigin)
      s.angle = ((o.yaw + 2340) % 360) - 180
      s.elev = bound(-(o.pitch || 0) + (o.lidAngle ?? 90) - 90, -89, 89)
      s.px = s.py = 0
    }
    for (const p of screenGroup(s, o)) {
      clearSampleText(p)
      if (isMogupMark(p.logo) || (p.logo && p.logo === project.mark)) p.logo = ''
      p.pages = ids
      p.page = ((p.deck || 0) - (o.deck || 0) + ids.length * 5) % ids.length
      p.scroll = 0
    }
    if (selected && selected !== 'object' && !o[selected]) selected = null
  })
}

// A long screenshot scrolls inside its surface. Group one wheel gesture into a single undo.
let scrolling,
  lastWheel = 0
$('#viewport').addEventListener(
  'wheel',
  (e) => {
    if (page !== 'editor' || dlg.open || drag || e.ctrlKey || e.metaKey || !e.deltaY) return
    const hit = pick(e.clientX, e.clientY)
    if (!hit || hit.slot !== 0) return
    const o = cur.s.items[hit.index]
    if (!o.pages) return
    const extra = overflowRatio(o)
    if (o.pages.length === 1 && extra <= .001) return
    e.preventDefault()
    const first = scrolling !== o || e.timeStamp - lastWheel > 210
    lastWheel = e.timeStamp
    scrolling = o
    obj = hit.index
    part = 0
    selected = null
    if (extra <= 0.001) {
      if (first && o.pages.length > 1) turnPage(Math.sign(e.deltaY))
      else if (first) redraw()
      return
    }
    const move = e.deltaY * (e.deltaMode === 1 ? 18 : e.deltaMode === 2 ? photo.clientHeight : 1)
    const height = (photo.clientHeight * cur.s.zoom * o.height * formats[o.kind][2]) / 4.92
    const next = bound(o.scroll + (100 * move) / (height * extra), 0, 100)
    if (next !== o.scroll) {
      if (first) record()
      markDirty()
      thumbnails.delete(cur.s)
      o.scroll = next
      if (first) { sidebar(); inspector() }
      const slider = $('[data-bind="scroll"]')
      if (slider) syncAmount(slider,Math.round(next))
      motionDraw()
    } else if (first) {
      scrolling = null
      redraw()
    }
  },
  { passive: false },
)
