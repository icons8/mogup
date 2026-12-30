const flavors = ['Yuzu Sencha', 'Matcha Mint', 'Peach Oolong', 'White Jasmine', 'Hojicha', 'Black Tea']
const swatches = ['#e7ee68', '#97c898', '#ffa276', '#fff2d7', '#9ca6cc', '#203e32']
const kinds = {
  can: 'Can',
  bottle: 'Bottle',
  box: 'Box',
  cup: 'Mug',
  tag: 'Keyring',
  book: 'Notebook',
}
const parts = {
  can: ['Body', 'Lid', 'Tab'],
  bottle: ['Body', 'Lid', 'Ring'],
  tag: ['Body', 'Ring'],
  box: ['Body'],
  cup: ['Body'],
  book: ['Cover', 'Spiral'],
}
function item(kind = 'can', i = 0, brand = true) {
  return {
    kind,
    color: brand ? swatches[i] : '#e1e2d9',
    art: brand,
    logo: brand ? 'mori' : '',
    layers: freshLayers('Inter'),
    caption: brand ? 'JAPANESE   •   SPARKLING TEA' : '',
    height: 1,
    locked: true,
    y: 0,
    ink: i === 5 ? 1 : 0,
    captionInk: i === 5 ? 1 : 0,
    flavor: flavors[i],
    gloss: kind === 'can' ? 72 : 42,
    metal: kind === 'can' ? 100 : // aluminum, the color is a clear lacquer over it
      kind === 'cup' || kind === 'box' ? 0 : 5,
    cap: '#e9e9e9',
    ring: '#bcbcbc',
    shine: 76,
    x: 0,
    yaw: 0,
    z: 0,
    scale: 1,
  }
}
const turnOf = o => ({ pitch: o.pitch || 0, yaw: o.yaw || 0, roll: o.roll || 0 })
// The turn an object was placed with. Reset rotation returns to it.
function keepTurn(o) {
  o.start = turnOf(o)
}
function shot(name, kind, i, bg, extra = {}) {
  const s = {
    name,
    items: [item(kind, i)],
    w: 1600,
    h: 1200,
    style: 0,
    look: 'white', // The catalogue is lit from this one, see libraryLights.
    bg,
    mode: bg === 6 ? 'studio' : 'photo',
    ground: '#deded8',
    floating: false,
    angle: 0,
    elev: 8,
    zoom: 1,
    px: 0,
    py: 0,
    fov: 30,
    blur: 0,
    ...extra,
  }
  s.items.forEach(keepTurn)
  return s
}
const $ = (s) => document.querySelector(s),
  copy = structuredClone
const kindName = kind => builtInName(kinds[kind])
// A language may shorten the names under the small library tiles.
const shortKindName = kind => dictionaries[language]?.shortNames?.[kind] || kindName(kind)
// A size on a tile stays whole: its line may break only between the name and the size.
const tileName = name => esc(name.replaceAll(' × ', '\u00a0×\u00a0'))
// The first section of Add object: what a brand identity needs most, in this order. The objects stay in their own
// sections too. The names are only for these small tiles; an empty one is the name the object has everywhere.
const popularObjects = {
  card90:'', phone17:'Smartphone', laptopAir:'Laptop', cup:'Mug', badgeEvent:'',
  sheetA4:'', penMetal:'Pen', book:'Notebook', folderClosed:'Folder', toteCanvas:'Canvas tote',
  teeClassic:'T-shirt', cupLatte:'Takeaway cup', box:'Box', bottle:'Bottle', can:'Can',
}
// The first, simple objects are not in products and have no category of their own.
const builtInCategories = {book:'office', box:'package', can:'drink', bottle:'bottle'}
const bgNames = ['Sage', 'Sand', 'Pine', 'Silver', 'Peach', 'Graphite', 'Studio','Grid']
const views = [
  ['Front', 0, 0],
  ['Right', 90, 0],
  ['Top', 0, 89.9],
  ['Left', -90, 0],
  ['Back', 180, 0],
  ['¾ right', 32, 13],
  ['¾ left', -32, 13],
  ['Elevated', -12, 47],
  ['Isometric', 45, Math.atan(Math.SQRT1_2) * 180 / Math.PI],
  ['Straight', 0, 8],
  ['Top right', 45, 60],
  ['Top left', -45, 60],
  ['Bottom', 0, -89.9],
]
const esc = (s) => String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;')
function icon(k, size = 18) {
  // Keep compact controls at their original size around a minimum 16px glyph.
  const px = Math.max(16, Math.min(Math.round(size), 32))
  const inset = size < px ? ` style="margin:${(size-px)/2}px"` : ''
  return `<svg class="uiIcon${/Left$|Right$/.test(k) ? ' turns' : ''}" aria-hidden="true" width="${px}" height="${px}" viewBox="0 0 24 24"${inset}>${icons[k]}</svg>`
}
function btn(action, text, cls = '', title = '', disabled = false) {
  return (
    '<button data-do="' +
    action +
    '" class="' +
    cls +
    '" ' +
    (title ? 'title="' + esc(title) + '" aria-label="' + esc(title) + '"' : '') +
    (disabled ? ' disabled' : '') +
    '>' +
    text +
    '</button>'
  )
}
const ico = (a, k, t, on = false, disabled = false) => btn(a, icon(k), 'ico' + (on ? ' on' : ''), t, disabled)
const section = (...els) => '<div class="block">' + els.join('') + '</div>'
const row = (...els) => '<div class="row">' + els.join('') + '</div>'
const spread = (...els) => '<div class="spread">' + els.join('') + '</div>'
const title = (t, a = '') => spread('<h3>' + t + '</h3>', a)
const sep = '<i class="sep"></i>'
const ratio = (f) => {
  const gcd = (a, b) => (b ? gcd(b, a % b) : a),
    d = gcd(f.w, f.h)
  return f.w / d + ':' + f.h / d
}
const dlg = $('dialog'),
  photo = $('#photo')
let toastId, anchor
// undo: takes the action back from the message itself. Such a message stays longer, and waits for an open window.
function toast(s, undo, action = tr('library.undoAction')) {
  const box = $('#toast')
  box.textContent = s
  if (undo) {
    const button = document.createElement('button')
    button.type = 'button'
    button.textContent = action
    button.onclick = undo
    box.append(button)
  }
  clearTimeout(toastId)
  const clear = () => {
    if (undo && dlg.open) return toastId = setTimeout(clear, 3300)
    leaveCopy(box)
    box.textContent = ''
  }
  toastId = setTimeout(clear, undo ? 10000 : 3300)
}
// A message about a finished image waits while Undo of a group action is on the screen.
// still: is there anything to tell about by then.
function toastAfterUndo(text, still) {
  if ($('#toast button')) setTimeout(toastAfterUndo, 500, text, still)
  else if (!still || still()) toast(text)
}
function modal(name, body, trigger = anchor) {
  const before = dlg.open ? motionBefore(dlg) : null
  dlg.innerHTML =
    spread('<h2>' + esc(name) + '</h2>', ico('close', 'X', tr('hdri.close'))) +
    '<div class="stack">' +
    body +
    '</div>'
  const floating =
    trigger &&
    !body.includes('id="export"') &&
    !body.includes('class="compare"')
  if (dlg.open && dlg.classList.contains('floating') !== !!floating) {
    dlg.close()
    if (before) dlg.classList.add('entering')
  }
  dlg.classList.toggle('floating', !!floating)
  if (!dlg.open) floating ? dlg.show() : dlg.showModal()
  if (floating) {
    dlg.style.left = bound(trigger.left, 10, innerWidth - dlg.offsetWidth - 10) + 'px'
    dlg.style.top =
      bound(
        trigger.bottom + 6 + dlg.offsetHeight > innerHeight - 10
          ? trigger.top - dlg.offsetHeight - 6
          : trigger.bottom + 6,
        10,
        innerHeight - dlg.offsetHeight - 10,
      ) + 'px'
    dlg.style.setProperty('--dialog-origin', (trigger.left + trigger.right) / 2 - dlg.offsetLeft + 'px ' +
      (dlg.offsetTop < trigger.top ? '100%' : '0'))
    draw()
  } else {
    dlg.style.left = ''
    dlg.style.top = ''
    dlg.style.removeProperty('--dialog-origin')
  }
  motionAfter(dlg, before)
}
// Rendering dialog thumbnails also updates the shared picking camera.
dlg.addEventListener('close', () => {
  if (page === 'editor') draw()
})
const thumbnails = new WeakMap()
// A picture made while a Google font was on its way is drawn again when it arrives.
function keptThumb(s) {
  const cached = thumbnails.get(s)
  return cached?.waiting && cached.loads !== fontLoads ? null : cached
}
// The browser shrinks a picture several times over with rough edges, so it gets one of exactly the size it is shown at.
function shrink(full, width) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = Math.round(full.height * width / full.width)
  const c = canvas.getContext('2d')
  c.imageSmoothingQuality = 'high'
  c.drawImage(full, 0, 0, canvas.width, canvas.height)
  return canvas
}
// With a place on the page, the picture is as many pixels wide as the screen shows there.
function thumb(s, large = false, place) {
  const cached = keptThumb(s)
  const fit = !large && place?.clientWidth && Math.round(Math.max(place.clientWidth, place.clientHeight * s.w / s.h) * devicePixelRatio)
  if (fit ? cached?.sizes?.[fit] : cached?.src && (cached.large || !large)) return fit ? cached.sizes[fit] : cached.src
  let canvas = document.createElement('canvas')
  const width = fit || Math.round((large ? 1440 : 550) * s.w / Math.max(s.w, s.h))
  // Drawn at twice the size or more: thin edges and fine patterns come out smooth on a small card.
  // As in motion, with the light models: the full ones take 50 times longer.
  const work = () => large ? paint(s, canvas, width) : paint(s, canvas, width * Math.max(2, Math.ceil(480 / width)), false, false, true)
  // A card of a shelf does not wait for its shaders: it gets the function that tells when to draw it again.
  const wait = place ? render.attempt(work) : void work()
  if (wait) return wait
  if (!large) canvas = shrink(canvas, width)
  const src = s.bg === null ? canvas.toDataURL() : canvas.toDataURL('image/jpeg', large ? .96 : .9)
  thumbnails.set(s, { ...cached, ...(fit ? { sizes: { ...cached?.sizes, [fit]: src } } : { src, large }),
    loads: fontLoads, waiting: layerFonts([s]).some(f => f.kind === 'google' && !googleReady(f)) })
  return src
}
function frame(s, alternatives = []) {
  return {
    s,
    history: [s, ...alternatives.map((bg) => ({ ...copy(s), bg, mode: 'photo' }))].map((v, i) => ({
      s: copy(v),
      label: i ? english('app.variant') : english('app.original'),
    })),
    picked: 0,
    selected: 0,
    undo: [],
    redo: [],
    saved: [],
    idea: '',
    show: true,
  }
}
const trio = [0, 1, 2].map((n, i) => ({
  ...item('can', n),
  x: [0, -1.78, 1.78][i],
  z: i ? -0.89 : 0.2,
  yaw: [0, -18, 18][i],
}))
const projects = [
  {
    name: 'Mori Tea',
    brand: true,
    frames: [
      frame(shot('Yuzu', 'can', 0, 6), [1, 2, 3]),
      frame(shot('Matcha', 'can', 1, 2, { angle: 18, elev: 24, w: 960, h: 1200 }), [0, 1]),
      frame(shot('Peach', 'can', 2, 1, { angle: -21, elev: 5, zoom: 1.04 }), [4, 0]),
      frame(shot('Three flavors', 'can', 0, 3, { items: trio, w: 1800, h: 1080, elev: 17, zoom: 0.88 }), [1]),
      frame(shot('Packaging', 'box', 3, 4, { angle: 26, elev: 16, w: 1200 }), [1]),
      frame(shot('Bottle', 'bottle', 1, 1, { w: 960, h: 1200 }), [2]),
      frame(shot('Mug', 'cup', 3, 0, { angle: -8, elev: 25, zoom: 1.21, px: -0.07, w: 1200 }), [3]),
    ],
  },
]
let project = projects[0],
  cur = project.frames[0],
  obj = 0,
  part = 0,
  panel = 'item',
  tool = 'select',
  selected = 'logo',
  page = 'projects'
const current = () => cur.s.items[obj],
  frames = () => project.frames
// withStyle: the step also changes the photo style, so undo has to bring the previous one back.
function record(withStyle = false) {
  mcpSceneMutationStamp++
  thumbnails.delete(cur.s)
  markDirty()
  cur.undo.push({ s: copy(cur.s), picked: cur.picked, ...(withStyle === true && { photoStyle: cur.photoStyle ?? null }) })
  if (cur.undo.length > 60) cur.undo.shift()
  cur.redo = []
  cur.picked = -1
  const undo = $('[data-do=undo]'),
    redo = $('[data-do=redo]')
  if (undo) undo.disabled = false
  if (redo) redo.disabled = true
}
// A change on blur must not replace the button receiving the next click.
function updateFramePreview() {
  thumbnails.delete(cur.s)
  draw()
}
function change(fn) {
  const held = holdFloor(cur.s)
  record()
  fn(cur.s, current())
  held.apply()
  redraw()
}
let frameVisit = 0, mcpSceneMutationStamp=0
function selectFrame(f, openShoot = false) {
  frameVisit++
  window.dispatchEvent(new Event('mogup-frame-visit'))
  pop = bgTab = ''
  takeStripOpen = false
  if (openShoot) f.shootMode = 'frame'
  adding = false
  if (page==='projects') project.opened=Date.now()
  if (temporary?.owner !== project && (page==='projects' || project.last !== f)) {
    if (!libraryGroups.undoes(project)) libraryGroups.dirtyUndo()
    saveLater()
  }
  cameraMode=false
  project.last = cur = f
  obj = part = 0
  selectedFace = null
  panel = openShoot ? 'shoot' : 'scene'
  if (openShoot) acknowledgeShoot()
  tool = 'select'
  selected = null
  page = 'editor'
  $('#panel').scrollTop = 0
  redraw()
  if (openShoot && innerWidth <= 750) $('#panel').scrollIntoView()
}
let pop = '',
  bgTab = '',
  adding = false,
  libraryTab = 'popular'
// Original path from mockl.svg. Keep the star cutouts transparent.
const mogupPath = 'M122.083 0C199.621 0 268.716 36.1432 313.443 92.5001C315.465 95.0475 319.367 95.0475 321.389 92.5001C366.116 36.1429 435.212 1.7606e-05 512.75 0H622.625C629.367 0 634.833 5.46568 634.833 12.208V573.792C634.833 580.534 629.367 586 622.625 586H468.8C466.103 586 463.917 583.814 463.917 581.117V362.449C463.917 361.272 464.161 360.107 464.277 358.936C467.709 324.321 495.238 296.792 529.853 293.36C533.878 292.961 537.167 289.72 537.167 285.675V275.908C537.167 271.863 533.878 268.622 529.853 268.223C495.238 264.791 467.709 237.263 464.277 202.648C463.878 198.623 460.637 195.333 456.592 195.333H446.825C442.78 195.333 439.539 198.623 439.14 202.648C435.708 237.263 408.18 264.791 373.565 268.223C369.54 268.622 366.25 271.863 366.25 275.908V285.675C366.25 289.72 369.54 292.961 373.565 293.36C408.18 296.792 435.708 324.321 439.14 358.936C439.256 360.105 439.5 361.268 439.5 362.443V581.117C439.5 583.814 437.314 586 434.617 586H200.217C197.52 586 195.334 583.814 195.334 581.117V362.443C195.334 361.268 195.578 360.105 195.694 358.936C199.126 324.321 226.654 296.792 261.269 293.36C265.294 292.961 268.584 289.72 268.584 285.675V275.908C268.584 271.863 265.294 268.622 261.269 268.223C226.654 264.791 199.126 237.263 195.694 202.648C195.295 198.623 192.054 195.333 188.009 195.333H178.242C174.197 195.333 170.956 198.623 170.557 202.648C167.125 237.263 139.596 264.791 104.981 268.223C100.956 268.622 97.6672 271.863 97.667 275.908V285.675C97.667 289.72 100.956 292.961 104.981 293.36C139.596 296.792 167.125 324.321 170.557 358.936C170.673 360.107 170.917 361.272 170.917 362.449V581.117C170.917 583.814 168.731 586 166.034 586H12.208C5.46579 586 0.00017553 580.534 0 573.792V12.208C0.000169631 5.46578 5.46579 0.000175525 12.208 0H122.083Z'
const mogupShape = new Path2D(mogupPath)
const mogupGreen = '#22f5bd'
const mogupOrange = '#ec7a4c', mogupBeige = '#f3e9da', mogupBrown = '#2b1420'
const mogupBlack = '\u0000warmBlack'
const mogupAccent = '\u0000warmAccent'
const mogupWhite = '\u0000warmWhite'
// Saved projects store these ids. They keep the black and white mark.
const savedMogup = ['\u0000mogupBlack', '\u0000mogupAccent', '\u0000mogupWhite']
const mogupInks = new Map([[mogupBlack, mogupBrown], [mogupAccent, mogupOrange], [mogupWhite, mogupBeige],
  [savedMogup[0], '#000000'], [savedMogup[1], '#000000'], [savedMogup[2], '#ffffff']])
function drawMogupMark(ctx, id, x, y, w, h) {
  if (!mogupInks.has(id)) return drawSwissMark(ctx, id, x, y, w, h)
  ctx.save()
  ctx.translate(x, y)
  ctx.scale(w / 635, h / 586)
  ctx.fillStyle = mogupInks.get(id)
  ctx.fill(mogupShape)
  ctx.restore()
  return true
}
for (const id of mogupInks.keys()) {
  const c = surface(1040, 960)
  drawMogupMark(c, id, 0, 0, c.canvas.width, c.canvas.height)
  c.canvas.filename = 'Mogup'
  mogupMarks.set(id, c.canvas)
}
const isMogupMark = id => mogupMarks.has(id)
const isWhiteMark = id => [mogupWhite, savedMogup[2]].includes(swissSymbols.get(id) || id)
let headerHeld = false, headWaits = false
function head() {
  // A button made again under a held pointer would lose its click, so the header waits for the release.
  if (headerHeld) return void (headWaits = true)
  const home = page === 'projects',
    library = home && !brief,
    edit = page === 'editor',
    light = document.documentElement.dataset.theme === 'light'
  const brand = btn('home', '<svg viewBox="0 0 635 586" aria-hidden="true" fill="currentColor"><path d="' + mogupPath +
    '"/></svg><span>Mogup</span>','brand row',tr('library.mogupHome'))
  const arrow=icon('ChevronRight',12)
  const path = library ? ico('collapseLibrary', 'Sidebar', libraryMenuLabel()) : home ? '' :
    arrow + (standalone() ? frameName(cur) :
      btn('rename', '<span class="clip">' + esc(projectName(project)) + '</span>' + icon('Pencil', 12),
        'rename', tr('app.renameCase',{name:projectName(project)})) +
      (edit ? arrow + btn('board', icon('Grid2X2', 15) + tr('app.frames') +
        ' <small>'+frames().length+'</small>', 'boardLink', tr('app.allProjectFrames')) : ''))
  const tools = [
    ['select', 'MousePointer2', tr('app.selectAnObjectOrArtwork')],
    ['move', 'Move', tr('app.moveAlongXYZ')],
    ['rotate', 'RotateCw', tr('app.rotateAroundXYZ')],
    ['scale', 'MoveDiagonal2', tr('app.resizeObjectS')],
    ['pan', 'Hand', tr('app.panFrameSpaceDrag')],
  ]
  const search = home && !brief?.editing
  const previous = $('#librarySearch')
  const query = previous && previous.dataset.scope === (library ? 'all' : 'case') ? previous.value : ''
  const hint = library ? tr('app.searchMockupsAndCases') : tr('app.searchMockups')
  $('header').classList.toggle('libraryHead', library)
  swapHTML($('header'),
    '<div class="breadcrumb group">' + brand + path + '</div>' +
    (search ? '<label class="librarySearch">' + icon('Search', 18) +
      '<input type="search" id="librarySearch" data-scope="' + (library ? 'all' : 'case') +
      '" placeholder="' + hint + '" aria-label="' + hint + '" value="' + esc(query) + '">' +
      '<kbd>' + (navigator.platform.includes('Mac') ? '⌘ K' : 'Ctrl K') + '</kbd></label>' : '') +
    (edit ? '<div class="group tools">' +
      tools.map(([a, k, t]) => (a === 'pan' ? sep : '') + btn('tool:' + a, icon(k, 16), 'ico' + (a === tool ? ' on' : ''), t)).join('') +
      '</div>' : '') +
    '<div class="group push">' +
    btn('saveInfo', icon(temporary ? 'Save' : 'Check', 15) + '<span class="savedLabel">'+tr('app.saved')+'</span><span id="saveState" role="status" class="' + (failure ? 'failure' : '') +
      '">' + saveLabel() + '</span>', 'session', saveTitle()) +
    (edit
      ? ico('undo', 'Undo2', tr('app.undo'), false, !cur.undo.length && !libraryGroups.undoes(project)) +
        ico('redo', 'Redo2', tr('app.redo'), false, !cur.redo.length) +
        ico('history', 'History', tr('app.frameVersions')+' · ' + cur.history.length) + sep
      : '') +
    ico('theme', light ? 'Moon' : 'Sun', light ? tr('app.darkTheme') : tr('app.lightTheme')) +
    (edit ? ico('full', 'Eye', $('main').classList.contains('full') ? tr('app.showPanels') : tr('app.hidePanels'),
      $('main').classList.contains('full')) : '') +
    (library ? btn('startCase', icon('Plus', 18) + tr('app.newCase'), 'primary') :
      home ? '' : btn('export', icon('Export', 15) + tr('export.export'), 'primary')) + '</div>')
  if (search) $('#librarySearch').oninput = overview
}
// Small pictures are drawn one at a time in the pause after an action, so the frame answers first.
const smallJobs = new Map()
const emptyPicture = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='110' height='100'/%3E"
let smallTimer
function smallPicture(id, url, draw) {
  if (draw) smallJobs.set(id, draw)
  else smallJobs.delete(id)
  if (draw) pauseSmall()
  return '<img alt="" data-small="' + id + '" src="' + (url || emptyPicture) + '">'
}
function pauseSmall(wait = 200) {
  clearTimeout(smallTimer)
  smallTimer = setTimeout(nextSmall, wait)
}
// A picture cannot be stopped halfway, so none is begun while a hand is on its way to the next click.
for (const type of ['pointermove', 'pointerdown', 'pointerup', 'wheel', 'keydown'])
  addEventListener(type, () => { if (smallTimer) pauseSmall(400) }, { capture: true, passive: true })
function nextSmall() {
  smallTimer = 0
  if (render.unavailable()) return
  const [job] = smallJobs
  if (!job && !render.latePrint()) return render.releaseSmall()
  if (pointerHeld || motionFrame) return pauseSmall()
  if (render.finishPrint()) {
    pauseSmall()
    return draw(false, false)
  }
  const [id, picture] = job
  smallJobs.delete(id)
  try {
    const images = document.querySelectorAll('[data-small="' + id + '"]')
    const url = images.length && picture(images[0])
    for (const img of images) img.src = url
  } finally {
    clearTimeout(smallTimer)
    smallTimer = setTimeout(nextSmall)
  }
}
const miniatures = new WeakMap(), drawnMiniatures = new Map()
let miniatureCount = 0
function miniature(kind, item, shown) {
  const sample = samples.find((s) => s.items[0].kind === kind)
  const key = item || sample
  const pose = { x: 0, y: 0, z: 0, yaw: item ? foldYaw(item) : 0, roll: 0, pitch: 0, height: 1, scale: 1, hidden: false }
  // The pose goes first too: a field added by the first turn must not change the order of the stamp.
  const itemsNow = () => item ? [{ ...pose, ...item, ...pose }] : sample.items
  // Compare what is drawn, not where the object stands. Undo makes new objects, so the pictures are kept by their stamp.
  const stampNow = () => item ? JSON.stringify([fontLoads, !!catalogPack, shown === undefined, itemsNow()]) : kind // a row is smaller than a tile
  if (!miniatures.has(key)) miniatures.set(key, { id: 'object-' + ++miniatureCount })
  const known = miniatures.get(key), ready = drawnMiniatures.get(stampNow())
  if (ready) known.url = ready
  return smallPicture(known.id, known.url || shown, !ready && (place => {
    const canvas = document.createElement('canvas')
    // An image that has not loaded yet has no height of its own.
    const width = Math.round(Math.min(place.clientWidth, place.clientHeight * 1.1 || Infinity) * devicePixelRatio) || 128
    const zoom = { cup: 1.35, web: .86, billboard: .8 }[kind] || 1.08
    // The open laptop reaches out of its tile at the common zoom.
    const whole = !item && kind === 'laptopAir' && { zoom: .78, px: -.087, py: -.115 }
    render.small(() => paint({ ...sample, items: itemsNow(), w: 110, h: 100, zoom, ...whole }, canvas, width * 3, true))
    known.url = shrink(canvas, width).toDataURL()
    if (drawnMiniatures.size > 200) drawnMiniatures.delete(drawnMiniatures.keys().next().value)
    drawnMiniatures.set(stampNow(), known.url)
    return known.url
  }))
}
function sidebar() {
  const scroll = $('.sceneList')?.scrollTop || 0
  const rail = $('#series')
  // An undone edit shows the last picture of the same row until its own is ready.
  const shown = rail.frame === cur ? [...rail.querySelectorAll('.sceneItem img')].map(i => i.src) : []
  rail.frame = cur
  const popular = libraryTab === 'popular'
  const items = popular ? Object.keys(popularObjects) : shelfSamples().map(s => s.items[0].kind).filter(k => {
    const group = products[k]?.category || builtInCategories[k]
    return group === libraryTab || (libraryTab === 'bottle' && group === 'drink') ||
      (k === 'cup' && ['bottle','drink'].includes(libraryTab))
  })
  const rows = cur.s.items.map((o, i) => {
    const name = o.displayName || (project.brand && o.kind === 'can' && o.flavor ? o.flavor : kindName(o.kind) + ' ' + (i + 1))
    // A name with a size may take a second line; the size and the number after it stay together there.
    const size = name.match(/ [\d.]+ × [\d.]+ \d+$/)
    const label = size ? esc(name.slice(0, size.index)) + ' ' + esc(size[0].slice(1).replaceAll(' ', '\u00a0')) : esc(name)
    return '<div class="row sceneItem' + (o.hidden ? ' off' : '') + (['item','material'].includes(panel) && i === obj ? ' on' : '') + '" data-motion="row:' + motionId(o) + '">' +
      btn('object:' + i, miniature(o.kind, o, shown.length === cur.s.items.length && shown[i]) + '<span class="clip' + (size ? ' sized' : '') + '">' + label + '</span>', '', name) +
      ico('visibility:' + i, o.hidden ? 'EyeOff' : 'Eye', (o.hidden ? tr('app.show')+' ' : tr('app.hide')+' ') + name) +
      ico('delete:' + i, 'Trash2', tr('app.delete',{name})) + '</div>'
  })
  const before = motionBefore(rail)
  rail.innerHTML =
    '<div class="sceneList" data-unfold="rows">' +
    title(tr('app.inFrame')+' ' + '<small>' + rows.length + '</small>',
      row(ico('add', 'Plus', tr('app.addObjectToFrame')), ico('collapseSeries', 'Sidebar', tr('flow.collapseMenu')))) +
    (rows.length ? rows.join('') : btn('add', icon('Plus', 14) + tr('app.addObject'), 'outline')) +
    '</div><div id="catalog">' + title(tr('app.addObject'), ico('add', 'Search', tr('app.searchObjects'))) +
    '<select id="modelGroup" aria-label="'+tr('app.objectCategory')+'">' + Object.entries({
      popular:tr('app.popularObjects'),...Object.fromEntries(Object.entries(productCategories)
        .filter(([id])=>Object.values(products).some(p=>p.category===id)).map(([id,n])=>[id,categoryName(n)]))
    }).map(([id,name])=>'<option value="'+id+'"'+(libraryTab===id?' selected':'')+'>'+name+'</option>').join('')+'</select>' +
    '<div class="products">' +
    items.map(k => btn('insert:' + k, miniature(k) + '<span>' + tileName(popular && popularObjects[k] ? builtInName(popularObjects[k]) : shortKindName(k)) + '</span>' , 'product',
      tr('app.addToFrame')+' · ' + kindName(k))).join('') +
    '</div>'+findMore()+'</div>' +
    btn('brand', icon('SwatchBook') + tr('app.projectBrand'), 'brandKit') +
    btn('brandKits', icon('FolderOpen') + tr('app.allBrandKits'), 'brandKit') + settingsEntry()
  showBrandJobs()
  $('#modelGroup').onchange = e => run('library:' + e.target.value)
  $('.sceneList').scrollTop = scroll
  motionAfter(rail, before)
  for (const button of rail.querySelectorAll('.product')) {
    button.draggable = true
    button.ondragstart = (e) => {
      e.dataTransfer.setData('application/x-mogup', button.dataset.do.split(':')[1])
      e.dataTransfer.effectAllowed = 'copy'
    }
  }
}
function currentView(s) {
  const aligned = angle => Math.abs(angle % 360) < .001
  return views.findIndex(([,a,b]) => aligned(s.angle-a) && Math.abs(s.elev-b)<.001 && aligned(s.cameraRoll || 0))
}
// The camera points along local -X. Rotate the same silhouette for each diagram.
function cameraGlyph(distance) {
  return `<g transform="translate(${distance} 0)" fill="currentColor">
    <path fill="var(--action)" opacity=".4" d="M-6 0L-23 -6V6Z"/>
    <path d="M-2 -2L-6 -4V4L-2 2Z"/><rect x="0" y="-5" width="10" height="10" rx="2"/>
  </g>`
}
function viewGlyph(i) {
  const direction = {0:152,4:-28,3:-152,1:28,2:-90,12:90,8:-40}[i]
  return `<svg class="viewGlyph" viewBox="-42 -30 84 60" aria-hidden="true">
    <path class="guide" d="${i===8?'M0 0L26 10V-21':'M-30 -15L30 15M30 -15L-30 15'}"/>
    <g transform="rotate(${direction})">${cameraGlyph(i===2||i===12 ? 19 : 28)}</g>
    <path fill="var(--action)" d="M-11 -6L0 0V12L-11 6Z"/>
    <path fill="color-mix(in srgb,var(--action),#003f30 40%)" d="M11 -6L0 0V12L11 6Z"/>
    <path fill="color-mix(in srgb,var(--action),white 50%)" d="M-11 -6L0 -12L11 -6L0 0Z"/>
  </svg>`
}
function positionChart(tilt) {
  const name = tilt ? tr('app.tilt') : tr('editing.rotation')
  const hint = tr('app.dragTheCameraAlongThe')
  return `<div class="positionChart" data-angle="${tilt?'elev':'angle'}" title="${hint}"><span>${name}</span>
    <svg viewBox="-72 -70 144 140" aria-hidden="true">
      <text y="-57">${tilt?tr('app.top'):tr('app.back')}</text><text y="66">${tilt?tr('app.bottom'):tr('app.front')}</text>
      <path class="guide" d="M0 -42V42M0 -42A42 42 0 0 1 0 42${tilt?'M0 0H42':'A42 42 0 0 1 0 -42M-42 0H42'}"/>
      <g class="positionArm">
        ${cameraGlyph(39)}
        <path d="M30 0H14L19 -4M14 0L19 4" stroke="var(--accent)" stroke-width="1.8" fill="none"/>
      </g>
      <rect x="-11" y="-11" width="22" height="22" rx="3" fill="var(--action)"/>
      <rect x="-11" y="${tilt?-11:6}" width="22" height="5" rx="2" fill="color-mix(in srgb,var(--action),white 60%)"/>
    </svg>
    <input type="text" inputmode="decimal" autocomplete="off" role="spinbutton" aria-label="${name}" aria-valuemin="${tilt?-89.9:-180}" aria-valuemax="${tilt?89.9:180}"></div>`
}
function updateCameraPanel(s) {
  const index = currentView(s), name = builtInName(views[index]?.[0] || 'Free')
  const label = $('#context [data-do="popup:camera"] span')
  if (label.textContent !== name) label.textContent = name
  const menu = $('#context .popover.camera:not(.leaving)') || $('#panel .cameraPanel')
  if (!menu) return
  const value = menu.querySelector('[data-group="cameraViews"] > summary > .groupValue')
  if (value) value.textContent = name
  menu.querySelector('.viewStatus').textContent = name + ' · ' + Math.round(s.zoom*100) + '%'
  for (const card of menu.querySelectorAll('[data-do^="view:"]')) {
    const active = card.dataset.do === 'view:'+index
    card.classList.toggle('on', active)
    card.setAttribute('aria-pressed', active)
  }
  const angle = ((s.angle % 360) + 540) % 360 - 180
  menu.querySelectorAll('.positionChart').forEach((chart,i)=>{
    const degrees = i ? s.elev : angle === -180 ? 180 : angle
    chart.querySelector('.positionArm').setAttribute('transform','rotate('+((i?0:90)-degrees)+')')
    const input = chart.querySelector('input')
    const number = Math.round(degrees) || 0
    input.setAttribute('aria-valuenow',number)
    if (input !== document.activeElement) input.value = number+'°'
  })
}
// s.projection is part of the camera: it is undoable and travels with saved views. Missing means perspective.
// The lens changes nothing in parallel lines, so its slider hides and its value waits for the perspective.
const lensRow = s => isOrtho(s) ? '' : amount('fov',tr('app.lens'),15,85,'°','cam')
function projectionSwitch(s) {
  const choice = (value,label) => btn('projection:'+value,label,(s.projection || 'perspective')===value ? 'on' : '')
    .replace('<button','<button aria-pressed="'+((s.projection || 'perspective')===value)+'"')
  return '<div class="seg projection" role="group" aria-label="'+tr('app.projection')+'">'+
    choice('perspective',tr('app.perspective'))+choice('orthographic',tr('app.orthographic'))+'</div>'
}
function angleGallery(inPanel = false) {
  const card = i => btn('view:'+i,viewGlyph(i)+builtInName(views[i][0])+(i===8?'<small>45° / 35.3°</small>':''),'viewCard')
  const saved = cur.saved.map((_,i)=>btn('saved:'+i,tr('app.my',{n:i+1}),'outline'))
  if(inPanel){
    const view=tr('app.view'),position=tr('app.cameraPosition'),savedLabel=tr('inspector.savedViews')
    return groupHeader('cameraViews',view,'Camera',builtInName(views[currentView(cur.s)]?.[0] || 'Free'))+section(projectionSwitch(cur.s),'<div class="viewCards">'+[0,4,3,1,2,12,8].map(card).join('')+'</div>',
      '<details class="moreViews">'+disclosure('Grid2X2',tr('app.moreViews'))+'<div class="viewCards">'+[5,6,7,9,10,11].map(i=>btn('view:'+i,builtInName(views[i][0]),'outline')).join('')+'</div></details>')+'</details>'+
      sceneGroup('cameraPosition',position,'Move','<div class="viewCards">'+positionChart(false)+positionChart(true)+'</div>',lensRow(cur.s),
        row(ico('fit','Scan',tr('app.resetView')),btn('cameraMode',icon('Camera',15)+(cameraMode?tr('app.exitOrbit'):tr('inspector.orbitCamera')),'outline')))+
      groupHeader('cameraSaved',savedLabel,'Save',cur.saved.length || '')+section('<small class="viewStatus"></small>',btn('saveCam',tr('app.saveView'),'primary'),
        saved.length ? '<div class="viewCards">'+saved.reverse().join('')+'</div>' : '')+'</details>'
  }
  return title(tr('app.view'),inPanel ? '' : ico('popup:camera','X',tr('app.closeViews'))) + projectionSwitch(cur.s) +
    '<div class="viewCards">' + [0,4,3,1,2,12,8].map(card).join('') + '</div>' +
    '<div class="viewHeading">' + title(tr('app.cameraPosition'),ico('fit','Scan',tr('app.resetView'))) + '</div>' +
    '<div class="viewCards">' + positionChart(false) + positionChart(true) + '</div>' +
    '<div class="viewHeading">' + title(tr('app.cameraView'),'<small class="viewStatus"></small>') + '</div>' +
    '<div class="viewCards">' + btn('saveCam',tr('app.saveView'),'primary') +
    btn('saved:'+(saved.length-1),tr('app.return'),'outline',tr('app.returnToLastSavedView'),!saved.length) + '</div>' +
    '<details class="moreViews"><summary>'+tr('app.moreViews') + (saved.length?' '+tr('app.andSaved'):'') + '</summary>' +
    '<div class="viewCards">' + saved.reverse().join('') + [5,6,7,9,10,11].map(i=>btn('view:'+i,builtInName(views[i][0]),'outline')).join('') + '</div></details>' +
    lensRow(cur.s) +
    btn('cameraMode', icon('Camera',15)+(cameraMode?tr('app.exitOrbit'):tr('app.rotateCameraOnCanvas')), 'outline', tr('app.rotateCameraAltDrag'))
}
function preview(s) {
  const c = document.createElement('canvas')
  render.small(() => paint(s, c, Math.max(1, Math.min(196, Math.round((160 * s.w) / s.h)))))
  pauseSmall()
  return s.bg === null ? c.toDataURL() : c.toDataURL('image/jpeg', 0.87)
}
// Z is up in the editor. Keep the renderer and stored project coordinates Y-up.
const axisName = { x: 'X', y: 'Z', z: 'Y' }
const orbitRadius = 51
function axes() {
  const root = $('#axis')
  if (!root) return
  updateCameraPanel(cur.s)
  swapHTML(root, cameraBall())
}
// The axes of the scene as the camera sees them, or those of an object with this turn.
function axisBasis(turn) {
  const pose = new T.Group()
  pose.rotation.set(-cur.s.elev * rad, cur.s.angle * rad, (cur.s.cameraRoll || 0) * rad, 'YXZ')
  const view = pose.quaternion.invert()
  return rotationBasis(turn ? view.multiply(turn) : view)
}
// Three thin axes with a knob at the end of each. A knob or the disc turns the camera, an axis moves
// the camera along itself. The names stay behind the knobs.
function cameraBall() {
  const radius = 27, basis = axisBasis()
  const presets = [[1,3],[2,12],[0,4]]
  const names = [], arms = [], knobs = []
  for (const i of [0,1,2].sort((a,b)=>basis[a].z-basis[b].z)) {
    const name = axisName['xyz'[i]], {x,y,z} = basis[i], length = Math.hypot(x,y)
    const u = x * radius, v = -y * radius
    const view = length < .01 && z > 0 ? presets[i][1] : presets[i][0]
    const [dx,dy] = length < .3 ? [.7,v<0 ? -.7 : .7] : [x/length,-y/length]
    names.push(`<text class="axis-${name}" x="${u+dx*10.5}" y="${v+dy*10.5+3}">${name}</text>`)
    arms.push(`<g class="axisArm axis-${name}" data-orbit="${name}"><title>${tr('app.moveCameraAlong')} ${name}</title>
      <line class="axisHit" x1="${-u}" y1="${-v}" x2="${u}" y2="${v}"/>
      <line x2="${-u}" y2="${-v}" opacity=".35"/><line x2="${u}" y2="${v}"/></g>`)
    knobs.push(`<g class="axisKnob axis-${name}" data-do="view:${view}"><title>${tr('app.dragToRotateClickFor',{view:builtInName(views[view][0])})}</title>
      <circle cx="${u}" cy="${v}" r="5.5"/><circle cx="${u}" cy="${v}" r="10" class="axisTipHit"/></g>`)
  }
  return `<svg class="cameraBall" viewBox="-42 -42 84 84">${names.join('')}${arms.join('')}${knobs.join('')}</svg>`
}
function objectAxes() {
  const basis = axisBasis(objectTurn(current()))
  const planes = [], arms = []
  for (const i of [0,1,2].sort((a,b)=>Math.abs(basis[a].z)-Math.abs(basis[b].z))) {
    const key = 'xyz'[i], name = axisName[key]
    const active = op => drag?.axis === key && drag.op === op ? ' active' : ''
    const {shape, data} = rotationRing(basis, i, orbitRadius)
    planes.push(`<g class="orbitRing axis-${name}${active('spin')}" data-handle="spin" data-axis="${key}"${data} aria-label="${tr('app.rotateObjectAround')+' '+name}">${shape}</g>`)
    const {x,y} = basis[i]
    const length = Math.hypot(x,y)
    const endOn = length < .01
    const move = tr('app.moveObjectAlong')+' '+name
    const u = x * orbitRadius, v = -y * orbitRadius
    const tip = length * orbitRadius - 10
    const arm = `<g class="axisArm axis-${name}">
      <line class="axisHit" x1="${-u}" y1="${-v}" x2="${u}" y2="${v}"/>
      <line x2="${-u}" y2="${-v}" opacity=".5"/>
      <line x2="${u}" y2="${v}"/>
      ${tip > 10 ? `<path transform="rotate(${Math.atan2(v,u)/rad})" fill="currentColor" d="M${tip} 0l-9 -4v8Z"/>` : ''}
    </g>`
    const end = `<g class="axis-${name}">
      <circle cx="${u}" cy="${v}" r="9"/>
      <text x="${u}" y="${v+3.5}">${name}</text><circle cx="${u}" cy="${v}" r="13" class="axisTipHit"/></g>`
    // Short, foreshortened handles must stay above the other arms.
    arms.push(`<g class="axisSlide${active('slide')}" data-handle="slide" data-axis="${key}" data-x="${endOn ? 0 : u}" data-y="${endOn ? 0 : v}" aria-label="${move}">${arm}${end}</g>`)
  }
  // Leave an end-on axis accessible at the centre.
  const showOrigin = basis.every(a => Math.hypot(a.x,a.y) * orbitRadius > 12)
  return `<svg class="axisDiagram transformAxes" viewBox="-64 -64 128 128">
    ${planes.join('')}${arms.join('')}
    ${showOrigin ? `<g class="axisOrigin" data-handle="move" aria-label="${tr('app.moveObject')}"><circle r="4"/><circle r="8" opacity="0"/></g>` : ''}</svg>`
}
// The light quick panel occupies the same measured column as Frame. Its
// width is not the nominal grid track on systems with permanent scrollbars.
function alignLightInspector() {
  const popup = document.querySelector('main:not(.full) #context .popover.light:not(.leaving)')
  const body = document.querySelector('#inspectorBody')
  if (!popup || !body || innerWidth <= 750) return
  const target = body.getBoundingClientRect(), origin = popup.offsetParent?.getBoundingClientRect()
  if (!origin || !target.width) return
  popup.style.left = (target.left - origin.left) + 'px'
  popup.style.width = target.width + 'px'
}
window.addEventListener('resize', alignLightInspector)

function context() {
  const s = cur.s
  const stripScroll = $('#takeStrip .takeStripList')?.scrollTop || 0
  const menu = (name, ic, label) =>
    btn(
      'popup:' + name,
      icon(ic, 15) + '<span>' + label + '</span>' + icon('ChevronDown', 12),
      pop === name ? 'on' : '',
    )
  if (typedPanel !== $('#context')) swapHTML($('#context'),
    // The panel on the left is hidden: the way back stands first in the bar over the frame.
    '<div class="dock">' + ($('main').matches('.noSeries:not(.full)') ? btn('collapseSeries', icon('Sidebar', 15), 'ico', tr('flow.expandMenu')) + sep : '') + viewSwitch() +
    (cameraMode ? btn('cameraMode',icon('X',14)+tr('app.exitOrbit'),'on') : '') +
    btn('cameraGrid', icon('GroundGrid', 15) + '<span>'+tr('app.grid')+'</span>', cameraGrid ? 'on' : '', tr('app.grid')) +
    menu('camera', 'Camera', '') +
    ico('fit', 'Scan', tr('app.fitAndResetView')) +
    sep + btn('popup:back', icon('Image',15)+'<span>'+tr('shoot.background')+'</span>',pop==='back'?'on':'',tr('shoot.background')) +
    btn('final', icon('Camera',15)+'<span>'+tr('final.final')+'</span>','',tr('final.studioFinal')) +
    btn('popup:light', icon('Sun',15)+'<span>'+tr('hdri.light')+'</span>',pop==='light'?'on':'',tr('hdri.light')) +
    '</div><div id="axis" aria-label="'+tr('app.cameraRotation')+'" title="'+tr('app.dragToRotateTheCamera')+'">' + cameraBall() + '</div>' +
    (pop
      ? '<div class="popover ' +
        pop +
        '" data-motion="popover:' + pop + '">' +
        (pop === 'camera' ? angleGallery() : pop === 'light' ? lightPanel(s) : quickBackground(s)) +
        '</div>'
      : ''))
  alignLightInspector()
  updateCameraPanel(s)
  swapHTML($('#tools'),
    takeStrip() + '<div class="group">' +
    btn('format', icon('Proportions', 15) + ratio(s), '', tr('app.frameFormat')) +
    sep +
    ico('minus', 'Minus', tr('app.zoomOut')) +
    btn('zoom', Math.round(s.zoom * 100) + '%', 'zoom', tr('app.resetZoomTo100')) +
    ico('plus', 'Plus', tr('app.zoomIn')) +
    '</div>')
  if (stripScroll && $('#takeStrip .takeStripList')) $('#takeStrip .takeStripList').scrollTop = stripScroll
  loadTakes($('#tools'))
}
function lightPanel(s) {
  if (mapTab) return environmentLibrary(s)
  return (
    title(tr('app.lightAndShadow'), ico('popup:light', 'X', tr('app.closeLightSettings'))) +
    lightPresets(s) + environmentControls(s) + lightAdjustments(s)
  )
}
function lightPresets(s) {
  return '<div class="looks">' +
    Object.entries(looks)
      .map(([k, n]) =>
        btn('look:' + k, '<i class="lightBall ' + k + '"></i>' + builtInName(n), presetLit(s) && lightPreset(s) === lighting[k] ? 'on' : ''),
      )
      .join('') +
    '</div>'
}
function lightAdjustments(s) {
  const canCast = (s.bg !== null && !s.floating) || s.items.filter((o) => !o.hidden && formats[o.kind]).length > 1
  return amount('power', tr('app.keyIntensity'), 0, 300, '%', 'cam') +
    '<details class="mapAdjust">'+disclosure('Sun',tr('app.softboxAndBounce'))+
    amount('lightCard',tr('app.highlight'),0,200,'%','cam')+amount('bankWidth',tr('hdri.width'),5,180,'%','cam')+
    (s.look==='beam'?amount('slit',tr('app.beamWidth'),10,160,'%','cam'):'')+
    amount('bounce',tr('app.bounce'),0,100,'%','cam')+
    '<label class="row color">'+tr('app.reflector')+'<input type="color" data-bind="reflector" data-target="cam" value="'+esc(s.reflector||s.ground||'#eeeeee')+'"></label></details>'+
    amount('direction', tr('app.keyRotation'), -180, 180, '°', 'cam') +
    amount('keyHeight',tr('app.keyElevation'),1,85,'°','cam')+
    studioSwatch(s,'keyColor',tr('app.lampColor'),'Key color')+btn('hdri:keyReset',tr('app.resetKeyLight'),'outline')+
    (canCast
      ? amount('shadowSharpness', tr('editing.shadowSharpness'), 0, 100, '%', 'cam') +
        (s.bg !== null && !s.floating ? amount('shadowFade', tr('app.shadowFade'), 0, 100, '%', 'cam') : '')
      : s.bg === null ? btn('transparent', tr('app.restoreBackground'), 'outline') : btn('stand', tr('app.enableFloorAndShadow'), 'outline')) +
    (s.bg !== null && !s.floating ? '<label class="spread check">'+tr('app.tintShadowsToBackground')+'<input type="checkbox" data-do="tintShadows"' +
      (s.tintShadows!==false ? ' checked' : '') + '></label>' : '')
}
function quickBackground(s) {
  return (
    title(tr('shoot.background'), ico('popup:back', 'X', tr('app.closeBackgroundSettings'))) +
    btn('glassGrid',s.bg===7?tr('app.removeGrid'):tr('app.gridForGlass'),'outline') +
    transparency(s) +
    (s.mode !== 'studio' || s.bg === null || activeTreatment(s) ? btn('colorBackground', tr('app.restoreColor'), 'outline') : '') +
    (s.bg === null ? '' : s.mode === 'studio'
      ? groundPanel(s)
      : amount('blur', tr('editing.backgroundBlur'), 0, 40, '', 'cam') +
        btn('quick:studio', tr('app.restoreStudio'), 'outline')) +
    row(
      btn('photoFile', icon('ImageUpload', 15) + tr('editing.upload'), 'outline'),
      btn('quick:photo', tr('app.allBackgrounds'), 'outline'),
    ) +
    btn('shootOpen:background', icon('Sparkles', 15) + tr('app.generateBackground'), 'outline')
  )
}
// Coalesce trackpad, pointer and native picker events. A normal draw always
// supersedes any scheduled preview (including on frame change and undo).
const viewProfiles = [
  { id:'eco', label:'Economy', drag:720, scale:1, still:1280, density:1.5 },
  { id:'balanced', label:'Balanced', drag:1280, scale:1.35, still:2048, density:2 },
  { id:'high', label:'High', drag:1800, scale:1.75, still:2560, density:2.5 },
]
let viewQuality = 'auto', autoLevel = 1, streak = 0
const intervals = []
try { viewQuality = localStorage.getItem('mogup-quality') || 'auto' } catch {}
// Sample the animation frame immediately after drawing, even if input is sparse.
function trackMotion(delta) {
  if (viewQuality !== 'auto' || document.hidden || delta > 500) return
  intervals.push(delta)
  if (intervals.length < 60) return
  const p95 = intervals.sort((a,b)=>a-b)[56]
  intervals.length = 0
  streak = p95 > 20 ? Math.min(streak,0)-1 : p95 <= 18 ? Math.max(streak,0)+1 : 0
  if (streak <= -2 || streak >= 4) {
    autoLevel = Math.max(0,Math.min(viewProfiles.length-1,autoLevel+Math.sign(streak)))
    streak = 0
  }
}
let motionFrame, settleTimer, drawnSize
const viewSize = () => $('#viewport').clientWidth + 'x' + $('#viewport').clientHeight
function motionDraw() {
  clearTimeout(settleTimer)
  if (smallJobs.size) pauseSmall()
  if (!motionFrame) motionFrame = requestAnimationFrame(time => {
    motionFrame = 0
    if (drag?.op === 'orbit' || angleDrag) axes()
    const began = performance.now()
    draw(true)
    if (viewQuality === 'auto') requestAnimationFrame(next => trackMotion(next - time))
    // On a busy computer the next move comes later than 150 ms. A live render must not start between two moves:
    // it waits for the pause of the hand, the wheel or the keys.
    const now = performance.now(), pause = rtMode ? Math.max(150, 3 * (now - began)) : 150
    settleTimer = setTimeout(() => {
      // A turn or a move goes on in the same Cycles scene. Any other edit builds a new one, so it waits for the release.
      if (rtMode && pointerHeld && rtSceneKey(cur.s) !== heldScene) return void (settleOnRelease = true)
      handStill = !!rtMode && pointerHeld
      draw()
    }, rtMode && pointerHeld ? Math.max(0, pause - (now - handAt.time)) : pause)
  })
}
// A hand that holds the button still trembles by a pixel or two. That neither puts off the pause nor ends it.
let handAt, handStill = false, heldScene
const handMoved = e => { handAt = { x: e.clientX, y: e.clientY, time: performance.now() }; handStill = false }
addEventListener('pointermove', e => {
  if (!rtMode || !pointerHeld) return
  if (Math.hypot(e.clientX - handAt.x, e.clientY - handAt.y) >= 3) handMoved(e)
  else if (handStill) e.stopImmediatePropagation()
}, true)
// While a list is open the keys belong to it: neither the shortcuts nor the window under it may take them.
addEventListener('keydown', (e) => {
  if (e.target.closest?.('select') && CSS.supports('selector(select:open)') && $('select:open')) e.stopImmediatePropagation()
}, true)
let pointerHeld = false, settleOnRelease = false
addEventListener('pointerdown', e => {
  pointerHeld = true
  handMoved(e)
  heldScene = rtMode && page === 'editor' && cur && rtSceneKey(cur.s)
  headerHeld = !!e.target.closest?.('header')
}, true)
function pointerReleased() {
  pointerHeld = headerHeld = handStill = false
  if (rtJob) sendPose(rtJob)
  if (headWaits) {
    headWaits = false
    setTimeout(head) // The click comes right after the release.
  }
  if (settleOnRelease) {
    settleOnRelease = false
    settleTimer = setTimeout(() => draw(), 0)
  }
}
addEventListener('pointerup', pointerReleased, true)
addEventListener('pointercancel', pointerReleased, true)
addEventListener('blur', pointerReleased)
function draw(motion = false, refreshTools = true) {
  if (motion !== true) {
    clearTimeout(settleTimer)
    cancelAnimationFrame(motionFrame)
    motionFrame = 0
    motion = false
  }
  if (page !== 'editor') return
  if(render?.unavailable?.()) {
    // Every draw comes here: a button made again under the pointer would lose the click.
    if($('#rtSetup [data-do=saveAndRestart]')) return
    stopRT()
    $('#rtSetup').innerHTML='<span>'+tr('app.gpuUnavailableShowingTheLast')+'</span>'+btn('saveAndRestart',tr('app.saveAndRestart'),'outline')
    return
  }
  const s = cur.s,
    area = $('#viewport'),
    w = Math.min(area.clientWidth, (area.clientHeight * s.w) / s.h)
  if (!w) return
  endGlide()
  drawnSize = viewSize()
  const profile = viewProfiles.find(p=>p.id === viewQuality) || viewProfiles[autoLevel]
  const limit = motion ? profile.drag : profile.still
  const scale = motion ? profile.scale : profile.density
  // Every pass of a still live render shares one pixel grid, even after Auto drops to Eco.
  // A moving camera is drawn at the size of the ordinary view, so it keeps up with the pointer.
  const nativeRT = rtMode && !motion &&
    s.w <= 4096 && s.h <= 4096 && s.w*s.h <= 9e6
  photo.style.width = w + 'px'
  photo.style.height = (w * s.h) / s.w + 'px'
  paint(
    backEditing() ? {...s, ...backView(current()), treatment:null} : s,
    photo,
    nativeRT ? s.w : Math.max(1, Math.round(Math.min(w * scale, limit, limit * s.w / s.h))),
    false, false, motion,
  )
  if (render.latePrint()) pauseSmall()
  if(!motion)syncDecalFaceControls() // inspector thumbnails temporarily reuse the Filament model pool
  showSelection(motion)
  if (refreshTools) showGizmos(motion)
  showChatPoint()
  area.classList.toggle('cameraMode', cameraMode)
  drawRT(motion)
  // Dragging the scene replaces the picture with 3D before the toolbar is drawn again.
  for (const button of document.querySelectorAll('.takeView button')) {
    const on = showsGeneration(s) === (button.dataset.do === 'takeView:picture')
    button.classList.toggle('on', on)
    button.setAttribute('aria-pressed', on)
  }
}
function redraw() {
  if (part && current() && !partsOf(current())?.[part]) part = 0 // Undo may take a part away.
  head()
  $('main').hidden = page !== 'editor'
  $('#overview').hidden = page === 'editor'
  chatView()
  if (page !== 'editor') {
    stopRT(); rtFrames={}
    return overview()
  }
  sidebar()
  context()
  inspector()
  draw()
}
// UI-only width of one rib, reciprocal of the historical density stored in the scene.
// The supported interval is unchanged (30–200% density), including its exact end points.
function ribScaleForUI(density) {
  return Math.round(10000/(Number.isFinite(density)?Math.max(30,Math.min(200,density)):100))
}
function ribDensityFromUI(scale) {
  if(!Number.isFinite(scale))return 100
  if(scale>=333)return 30
  return 10000/Math.max(50,scale)
}
function amount(key, label, min, max, unit = '%', target = 'item', disabled = false) {
  // Gloss of the cap is a number of the object itself, the rest of its material lies in capLook.
  if (capView && target === 'item' && key !== 'shine') target = 'cap'
  const t = target === 'item' ? current() : target === 'cap' ? capItem(current()) : target === 'overlay' ? cur.s.overlay : cur.s
  const dir=lightPreset(cur.s).direction
  const defaults={...liquidDefaults,ribOffset:0,ribHeight:45.8,keyHeight:Math.round(Math.atan2(-dir[1],Math.hypot(dir[0],dir[2]))*180/Math.PI),edgeAzimuth:145,edgeHeight:15,edgeWidth:18,edgePower:80,worldContrast:100,panelAzimuth:-65,panelHeight:20,panelWidth:45,panelPower:65,exposureEV:0,bubbleDepth:55,bubbleSize:7,glassScatter:t?.glassBlur??0,catalogSize:100,rimPower:48,rimSpread:55,probeBlur:0,wallScale:100,baseScale:100,density:100,through:100,glassTint:glassTintDefault,slit:72,ior:151,reflect:100,repeatMap:100,bounce:lightPreset(cur.s).bounce??0,
    fold:canFold(t)?foldAngle(t):0,pull:canFold(t)?pulled(t):0,...Object.fromEntries((canFold(t) && partPlaces(t) || []).map((v,i)=>['part'+i,v])),lightCard:lightPreset(cur.s).card??(lightPreset(cur.s).width?100:0),bankWidth:lightPreset(cur.s).width??65}
  const steps={paper:.05,twist:.5}
  const v = key==='exposureEV'?sceneEV(t):steps[key]?+(t[key]||0).toFixed(2):key === 'ribScale' ? ribScaleForUI(t.repeatMap) : key === 'ribHeight' ? +(Number.isFinite(t.ribHeight)?t.ribHeight:45.8).toFixed(1) : key === 'catalogRough' ? +(t.catalogRough??50).toFixed(1) : key === 'shadowSharpness' ? 100 - shadowSoftness(t) : key === 'shadowFade' ? shadowFade(t) : Math.round((key==='metal'&&target==='item'?metalOf(t):t[key]) ?? defaults[key] ?? (key === 'refraction' ? 60 : key === 'lidAngle' ? 90 : key === 'kelvin' ? 6500 : key === 'power' || key === 'iblPower' ? 100 : 0))
  return '<label class="amount">' + label + '<span><output>' + v + '</output>' + unit + '</span>' +
    '<input type="range" aria-label="' + label + '" data-target="' + target + '" data-bind="' + key +
    '" min="' + min + (['catalogRough','ribHeight'].includes(key)?'" step="0.1':key==='exposureEV'?'" step="0.25':steps[key]?'" step="'+steps[key]:'') + '" max="' + max + '" value="' + v + '" style="--p:' +
    (100 * (v - min) / (max - min)) + '%"' + (disabled ? ' disabled' : '') + '></label>'
}
function syncAmount(el, value) {
  el.value = value
  el.style.setProperty('--p', 100 * (value - el.min) / (el.max - el.min) + '%')
  el.previousElementSibling.querySelector('output').value = el.value
}
const finishes = [
  ['Matte', 6, 0],
  ['Satin', 42, 14],
  ['Gloss', 88, 0],
  ['Metal', 76, 96],
]
function finishChoices(o) {
  return (
    '<div class="finishes">' +
    finishes
      .slice(0, permitsBaseMetal(o,part) ? 4 : 3)
      .map(([label, g, m], i) =>
        btn(
          'finish:' + i,
          '<i class="finish f' + i + '" style="--paint:' + o[colorKey()] + '"></i>' + builtInName(label),
          (part ? o.shine === g && (i < 3 ? o.capLook?.metal ?? m : o.capLook?.metal) === m : !o.glass && !activeTextileId(o) && !selectedShellFinish(o) && !catalogRecipe(o) && !paperFinishRecipe(o) && o.gloss === g && (metalOf(o)||Math.min(14,o.metal)) === m) ? 'on' : '',
        ),
      )
      .join('') +
    '</div>' +
    (!part && permitsStudioGlass(o) ? btn('glass',icon('Droplet',14)+tr('materialLibrary.glass'),'outline'+(o.glass?' on':'')) : '')
  )
}
function finishPanel(o) {
  if (part > 1) return ''
  return (
    (panel==='material' ? materialGallery(o,part) : finishChoices(o) +
      (!part && canUseFilm(o) ? [
        ...(canUseShellFinish(o) ? [[['shell.enamel',tr('materialLibrary.enamel')],['shell.vinyl',tr('materialLibrary.softVinyl')]]] : []),
        ...(globalThis.MOGUP_ANGLE_COAT_V1 ? [[['film.smooth',tr('materialLibrary.pearl')],['film.mica',tr('materialLibrary.mica')]]] : [])
      ].map(row=>'<div class="seg shellFinishChoices">'+row.map(([id,label])=>btn('shellFinish:'+id,label,o.surfaceFinishId===id?'on':'')).join('')+'</div>').join('') : '')) +
    (panel==='material' ? sceneGroup('surfaceSettings',tr('inspector.finishAdjustments'),'Effects',finishAdjustments(o),pressEdge(o)) : finishAdjustments(o))
  )
}
let capView = null
function finishAdjustments(o){
  if(!part)return finishSettings(o)
  capView=capItem(o)
  try{return finishSettings(capView)}finally{capView=null}
}
function finishSettings(o){
  return (
    (activePolymer(o)?amount('polyScatter',tr('app.scattering'),0,100)+amount('polyTransmit',tr('app.lightPenetration'),0,100)+amount('polyRough',tr('app.surfaceRoughness'),8,100):'')+
    glassProfileControls(o)+
    ((panel!=='material'&&!part&&products[o.kind]?.material==='fabric'||clothOn(o)) ? '<details class="mapAdjust"'+(activeTextileId(o)?' open':'')+'>'+disclosure('Droplet',tr('app.fabricSettings'))+(panel==='material'?'':'<div class="seg" style="flex-wrap:wrap">'+btn('textile:none',tr('app.none'),activeTextileId(o)?'':'on')+Object.entries(textilePresets).filter(([id])=>textileAvailable(id)).map(([id,r])=>btn('textile:'+id,builtInName(r.name),o.textileId===id?'on':'')).join('')+'</div>')+
      (activeTextileId(o)?'<small>'+tr('app.weaveAppearsInStudio3d')+'</small>'+amount('texScale',tr('app.yarnScale'),35,240)+amount('texBump',tr('app.yarnRelief'),0,150)+amount('texSheen',tr('app.fibreSheen'),0,125)+amount('texAngle',tr('app.direction'),0,360,'°')+
      (textilePresets[o.textileId]?.length?amount('texPile',tr('app.pileLength001Mm'),8,175,'')+amount('texWidth',tr('app.fibreWidth'),18,85,' μm')+amount('texDensity',tr('app.pileDensity'),5,100)+amount('texBend',tr('editing.bend'),0,100)+amount('texJitter',tr('app.fibreSheenVariation'),0,45):''):'')+'</details>':'') +
    catalogControls(o,!part&&panel!=='material') +
    (liveFilm(o) ? amount('finishEffectPct',tr('app.opticalStrength'),0,100) : '') +
    (selectedShellFinish(o) ? amount('finishBasePct',tr('app.baseRoughness'),8,100)+
      amount('finishCoatPct',tr('app.coatWeight'),0,100)+
      (globalThis.MOGUP_OPAQUE_COAT_V1===true?amount('finishCoatRoughPct',tr('app.coatRoughness'),4,100):'') : '') +
    (!part && !activeTextileId(o) ? '<details class="mapAdjust"'+(o.finishMap==='ribs'?' open':'')+'>'+disclosure('Droplet',tr('app.textureAndVarnish'))+'<div class="seg">'+
      btn('texture:none',tr('app.smooth'))+btn('texture:paper',tr('materialLibrary.paper'))+btn('texture:ribs',tr('app.ribs'),o.finishMap==='ribs'?'on':'')+'</div>'+
      (o.finishMap==='ribs'?amount('ribScale',tr('app.ribScale'),50,333)+'<div class="seg" role="group" aria-label="'+tr('app.ribCoverage')+'">'+btn('ribMode:band',tr('app.band'),o.ribFull===true?'':'on')+btn('ribMode:full',tr('app.wholePart'),o.ribFull===true?'on':'')+'</div>'+
        (o.ribFull===true?'':amount('ribOffset',tr('app.moveLowerHigher'),-100,100)+amount('ribHeight',tr('app.bandHeight'),5,95)): '')+
      btn('bubbleRelief',tr('app.raisedCells'),o.bubbleRelief?'on':'outline')+(o.bubbleRelief?amount('bubbleSize',tr('app.cellDiameter'),2,18,' mm')+amount('bubbleDepth',tr('app.reliefInsetRaised'),-100,100):'')+
      amount('bump',o.finishMap==='ribs'?tr('app.ribDepth'):tr('studioFinish.height'),0,100)+amount('normalMap',tr('studioFinish.normals'),0,o.finishMap==='paper'?300:100)+
      (o.glass?'':amount('spot',tr('app.varnishOverPrint'),0,100))+mapButtons(o)+'</details>':'') +
    ((activePolymer(o)||selectedShellFinish(o)||activeTextileId(o)||catalogRecipe(o)||paperFinishRecipe(o) ? '' : amount(part ? 'shine' : 'gloss', tr('app.gloss'), 0, 100)) + (o.glass
        ? amount('glassBlur', tr('app.interiorBlur'), 0, 100) +
          amount('glassScatter',tr('app.glassHaze'),0,100) + (Number.isFinite(o.glassScatter)&&o.glassScatter!==o.glassBlur?'<small>'+tr('app.hazeIsAdjustedSeparatelyIn')+'</small>':'')+
          (o.maskMap ? btn('frost',tr('app.frostMask'),'outline'+(o.frost?' on':'')) : '') +
          (!part && vialFinishes[o.kind] ? amount('wallScale',tr('app.wallThickness'),30,180)+amount('baseScale',tr('app.baseThickness'),30,180) : '')+
          amount('refraction', tr('app.refraction'), 0, 100) +
          amount('ior','IOR × 100',100,210,'') + amount('reflect',tr('app.glassReflection'),0,200)+
          amount('through',tr('app.transmission'),0,100)+amount('density',tr('app.absorption'),0,200)
        : (activePolymer(o)||selectedShellFinish(o)||activeTextileId(o)||catalogRecipe(o)||paperFinishRecipe(o)||!permitsBaseMetal(o,0) ? '' : amount('metal', tr('app.metal'), 0, 100))))
  )
}
function palette(arr, color, act) {
  return (
    '<div class="swatches">' +
    arr
      .map((v, i) =>
        btn(act + ':' + i, '', 'dot' + (color === v ? ' on' : ''), v).replace(
          '<button',
          '<button style="--color:' + v + '"',
        ),
      )
      .join('') +
    '</div>'
  )
}
const colorKey = () => partColor(part)
function setMaterialColor(o,key,value) {
  if (key === 'color' && (!o.logo || isMogupMark(o.logo)) && !o.glass) {
    const { r, g, b } = new T.Color(value)
    const white = r + g + b === 3
    const dark = .2126*r + .7152*g + .0722*b < .18
    const swiss = swissMarks.find(ids => ids.includes(o.logo))
    if (swiss) {
      const [black, accent, paper] = swiss
      // Next to a wordmark the accent belongs to the numbers. Saved projects keep a coloured wordmark on white.
      o.logo = white && swiss !== swissMarks[0] ? accent : dark ? paper : black
      for (const key of extraKeys(o)) {
        const layer = o.layers[key]
        // A cover has a color of its own, the back of a card has not.
        if (layer.rear && isRearMark(o,key) && products[o.kind]?.style !== 'spread') o[key] = swissMarks[0][swiss.indexOf(o.logo)]
      }
    } else if (o.logo) {
      const saved = savedMogup.includes(o.logo), [black, accent, paper] = saved ? savedMogup : [mogupBlack, mogupAccent, mogupWhite]
      const ground = String(value).toLowerCase()
      // The lone symbol is large enough for the quieter pairs: orange on cream, cream on orange. On rubber cream is gray.
      o.logo = white || !saved && [tones.cream, tones.stock].includes(ground) ? accent
        : dark || !saved && [tones.orange, tones.brick].includes(ground) && products[o.kind]?.style !== 'soft' ? paper : black
      // The back of a card is of the same color and takes the same ink. A cover has a color of its own.
      if (!products[o.kind]?.open) for (const key of extraKeys(o))
        if (o.layers[key].rear && isRearMark(o,key)) o[key] = swissMarks[0][[black, accent, paper].indexOf(o.logo)]
    }
    // The sample text stays readable next to any Mogup mark and without one.
    const saved = swiss ? swiss !== swissMarks[0] : savedMogup.includes(o.logo)
    for (const key of extraKeys(o)) {
      const layer = o.layers[key]
      if (isSampleText(o,key) && !layer.rear) layer.samplePose.color = layer.color = sampleInk(layer.accent, value, dark, saved)
    }
  }
  if(key==='color' && isDevice(o) && !pageImage(o))delete o.pages
  if(key===(canStrap(o.kind)?'strapColor':'cap')) {
    const { r, g, b } = new T.Color(value)
    for (const k of extraKeys(o)) if (isRearMark(o,k) && !o.layers[k].rear) {
      const [black, , paper] = savedMogup.includes(o[k]) ? savedMogup : [mogupBlack, mogupAccent, mogupWhite]
      o[k] = .2126*r + .7152*g + .0722*b < .18 ? paper : black
    }
  }
  // The sample on a cover follows the color of the cover, not of the pages.
  if(key==='ring') {
    const { r, g, b } = new T.Color(value), dark = .2126*r + .7152*g + .0722*b < .18
    for (const k of extraKeys(o)) {
      const layer = o.layers[k]
      if (!layer.rear) continue
      if (isRearMark(o,k)) o[k] = dark ? swissWhite : swissBlack
      else if (isSampleText(o,k)) layer.samplePose.color = layer.color = sampleInk(layer.accent, value, dark)
    }
  }
  o[key]=value
}
// Colors come first, then the artwork layers, then the finish library.
function materials(o) {
  const col = part === 3 ? strapTone(o) : o[colorKey()],
    p = partsOf(o),
    finish = finishPanel(o)
  return section(
    title(tr('app.materials'), ico('resetMat', 'RotateCcw', tr('app.resetPartFinish'),false,part===2)),
    row(
      ...p.map((v, i) =>
        btn(
          'part:' + i,
          '<i class="ball ' +
            (i ? 'metal' : '') +
            '" style="--color:' +
            (i === 3 ? strapTone(o) : o[partColor(i)]) +
            '"></i>' +
            builtInName(v),
          'part' + (i === part ? ' on' : ''),
        ),
      ),
    ),
    '<label class="row color"><input aria-label="'+tr('app.partColor')+'" type="color" value="' +
      col +
      '" data-bind="' +
      colorKey() +
      '">' +
      hexField(col, tr('app.partColor')) +
      '<span class="push muted">' +
      icon('Pipette', 15) +
      '</span></label>',
    !part && holoRecipe(o) ? palette(holoTints, col, 'holoTint') : '',
    project.colors?.length
      ? '<small>'+tr('app.brandColors')+'</small>' + palette(project.colors, col, 'brandColor')
      : !part && holoRecipe(o) ? '' : palette(swatches, col, 'swatch'),
    !part && o.glass ? amount('glassTint', tr('app.colorStrength'), 0, 100) : '',
  ) + (!part && takesLiquid(o) ? liquidPanel(o) : '') + (canStrap(o.kind) ? strapPanel(o) : '') + (litScreen(o.kind) ? glarePanel(o) : '') + layersPanel(o) + (finish && section(finish))
}
// In Object and in Material: a click on a badge keeps the open one of the two.
function strapPanel(o) {
  return section('<label class="spread check">' + builtInName('Strap') + '<input type="checkbox" data-do="strap"' +
    (hasStrap(o) ? ' checked' : '') + '></label>',
    hasStrap(o) ? btn('bodySticker', icon('ImagePlus', 16) + tr('app.strapArtwork'), 'outline') : '')
}
// In Object and in Material, like the strap.
const glarePanel = o => section('<label class="spread check">' + tr('app.screenGlare') + '<input type="checkbox" data-do="glare"' +
  (screenGlare(o, neutralScene(cur.s)) ? ' checked' : '') + '></label>')
function liquidPanel(o) {
  const label = tr('app.liquidColor'), color = o.liquidColor || liquidDefaults.liquidColor
  return section('<label class="spread check">' + tr('app.liquid') + '<input type="checkbox" data-do="liquid"' + (o.liquid ? ' checked' : '') + '></label>',
    o.liquid ? '<label class="row color"><input aria-label="' + label + '" type="color" value="' + color + '" data-bind="liquidColor">' +
      hexField(color, label) + '<span class="push muted">' + icon('Pipette', 15) + '</span></label>' +
      amount('liquidLevel', tr('app.liquidLevel'), 0, 100) + amount('liquidDispersion', tr('app.liquidDispersion'), 0, 100) : '')
}
function layerName(o, key) {
  if (key === 'art') return tr('app.landscape')
  return printImage(o[key])?.filename || o[key]
}
async function togglePrintBackground(o, k) {
  const layer = o?.layers[k], source = o?.[k], img = uploads.get(source), owner = cur
  if (!layer || !img) return
  if (layer.backgroundCutout === source && uploads.has(layer.backgroundOriginal))
    return change(() => { o[k] = layer.backgroundOriginal })
  try {
    const ctx = surface(img.width, img.height)
    ctx.drawImage(img, 0, 0)
    const pixels = ctx.getImageData(0, 0, img.width, img.height), d = pixels.data
    const bg = Array.from(d.slice(0, 3))
    const corners = [0, img.width - 1, img.width * (img.height - 1), img.width * img.height - 1]
    const distance = i => Math.max(...bg.map((c, j) => Math.abs(d[i + j] - c)))
    if (d[3] < 250 || corners.filter(p => d[p * 4 + 3] >= 250 && distance(p * 4) <= 24).length < 3)
      return toast(tr('app.theBackgroundDoesNotLook'))
    // shortcut: removes matching colours throughout the image; complex artwork needs a mask editor.
    for (let i = 0; i < d.length; i += 4)
      d[i + 3] = Math.round(d[i + 3] * Math.min(1, Math.max(0, (distance(i) - 12) / 20)))
    const result = await createImageBitmap(pixels)
    if (cur !== owner || current() !== o || selected !== k || o[k] !== source) return result.close()
    const id = '\u0000asset' + uploads.size
    result.filename = img.filename
    uploads.set(id, result)
    change(() => { layer.backgroundOriginal = source; layer.backgroundCutout = id; o[k] = id })
  } catch { toast(tr('app.couldNotRemoveTheImage')) }
}
function layersPanel(o) {
  const editing = selected && selected !== 'object' && o[selected] && tool === 'select'
  return (
    groupHeader('artwork', tr('app.artwork'), 'Layers', layerKeys(o).length || '')+section(
    '<div class="layers">' +
    layerKeys(o)
      .map(
        (k) =>
          '<div class="row layerLine ' +
          (selected === k && tool === 'select' ? 'chosen' : '') +
          '">' +
          btn(
            'choose:' + k,
            icon(k === 'art' || printImage(o[k]) ? 'Image' : 'Type', 15) +
              '<span>' +
              (o.layers[k].sticker ? (hasStrap(o) ? builtInName('Strap') : tr('app.sticker'))+' · ' : '') + esc(layerName(o, k)) +
              '</span>',
            'layer',
            layerName(o, k),
          ) +
          (selected === k
            ? ico('deselect', 'X', tr('app.closeLayerSettings'))
            : ico('edit:' + k, 'Pencil', tr('app.editLayer'))) +
          '</div>',
      )
      .join('') +
    (editing ? printEditor(o, selected) + (uploads.has(o[selected])
      ? btn('printBackground', o.layers[selected].backgroundCutout === o[selected] ? tr('app.restoreOriginal') : tr('app.removePlainBackground'), 'outline') : '') : '') +
    (editing && (canPlaceOnFace(o,selected) || o.layers[selected].sticker) ? decalFaceControls(o,selected) : '') +
    (editing && canPlaceOnFace(o,selected) ? btn('placeFace',icon(placingLayer?'X':'Move',16)+(placingLayer?tr('app.cancelMove'):tr('app.moveToAnotherSurface')),'outline') : '') +
    (editing && canPlaceOnFace(o,selected) ? (canSurfaceWrap(o)
      ? btn('wrapAcross:y',icon('MoveHorizontal',16)+tr('app.wrapAroundTheSides'),'outline')+btn('wrapAcross:x',icon('MoveVertical',16)+tr('app.wrapOverTheTop'),'outline')
      : '<small>'+tr('app.wrappingWorksOnFlatPaper')+'</small>') : '') +
    (editing && (o.layers[selected].anchor?.wrap || o.layers[selected].along) ? btn('copyWrap',icon('Copy',16)+tr('app.duplicateSticker'),'outline')+
      '<small role="status">'+esc(wrapWarning(o,selected,models.find(m=>m.item===o)))+'</small>' : '') +
    btn('layers', icon(adding ? 'X' : 'Plus', 16) + (adding ? tr('hdri.close') : tr('app.addArtwork')), 'outline') +
    (adding ? printOptions(o) : '') +
    btn('kitPicker',icon('SwatchBook',16)+tr('inspector.addFromBrandKit'),'outline') +
    backLabelPanel(o) +
    '</div>')+'</details>'
  )
}

const backgroundName = (s) =>
  s.mode === 'studio'
    ? s.floating
      ? tr('app.noFloor')
      : tr('final.studio')
    : s.bg === null
      ? tr('app.noBackground')
      : builtInName(bgNames[s.bg]) || tr('app.customBackground')
const groundColors = ['#deded8', '#ffffff', '#2b1420', '#fbb3be', '#f3cb21', '#92c2a9', '#fb6c2c']
function floorControls(s) {
  return '<div class="seg floorMode">' +
    btn('stand', s.look === 'horizon' && s.mode === 'studio' ? tr('app.aboveFloor') : tr('app.onFloor'), !s.floating && s.bg !== null ? 'on' : '') +
    btn('float', tr('app.floating'), s.floating || s.bg === null ? 'on' : '') +
    '</div>'
}
function useGroundColor(s, color = s.ground) {
  showScene(s)
  s.mode = 'studio'
  s.bg = 6
  s.ground = color
}
function groundPanel(s) {
  return (
    section(
      floorControls(s),
      title(s.floating ? tr('app.backgroundColor') : tr('app.surfaceColor')),
      groundColor(s),
      (project.colors?.length ? palette(project.colors, s.ground, 'brandGround') : '') +
        palette(groundColors, s.ground, 'ground'),
    )
  )
}
function photoPanel(s) {
  return section(
    btn('photoFile', icon('ImageUpload') + tr('app.uploadBackground'), 'outline big'),
    title(tr('app.readyBackgrounds')),
    '<div class="papers">' +
      [...customImages.keys(), 0, 1, 2, 3, 4, 5]
        .map((i) =>
          btn(
            'paper:' + i,
            '<img alt="" src="' + paperThumb(i) + '"><span>' + esc(builtInName(bgNames[i])) + '</span>',
            s.bg === i ? 'chosen' : '',
          ),
        )
        .join('') +
      '</div>',
  )
}
const paperUrls = new Map()
function paperThumb(i) {
  if (!paperUrls.has(i)) {
    const c = surface(168, 108)
    c.drawImage(customImages.get(i) || paper(i), 0, 0, 168, 108)
    paperUrls.set(i, c.canvas.toDataURL('image/jpeg'))
  }
  return paperUrls.get(i)
}
function generatedScene(s, id) {
  const { mode, bg, blur } = s
  const original = mode === 'generate' ? s.original : { mode, bg, blur }
  return {
    ...s,
    original,
    mode: 'generate',
    bg: id,
    prompt: cur.prompts?.[id] ?? cur.demoPrompt,
  }
}
function generatedChoices() {
  const ids = [...new Set([...(cur.generated || []), ...(cur.choices || [])])]
  const s = cur.s
  if (!ids.length) return ''
  return (
    title(tr('shoot.variants'), btn('compare', tr('shoot.compare'), 'accent')) +
    '<div class="papers generated">' +
    ids
      .map((i) =>
        btn(
          'variant:' + i,
          '<img alt="" src="' + paperThumb(i) + '"><span>' + esc(builtInName(bgNames[i])) + '</span>',
          s.mode === 'generate' && s.bg === i ? 'chosen' : '',
        ),
      )
      .join('') +
    '</div>' +
    (s.mode === 'generate'
      ? btn('original', icon('Undo2', 14) + tr('shoot.restoreOriginalBackground'), 'outline') +
        amount('blur', tr('editing.backgroundBlur'), 0, 40, '', 'cam') +
        btn('saveVersion', tr('app.saveVersion'), 'outline')
      : '')
  )
}
function compareBackgrounds() {
  const s = cur.s
  const ids = [...new Set([...(cur.generated || []), ...(cur.choices || [])])]
  const card = (action, n, v) =>
    btn(
      action,
      '<img alt="" src="' + thumb(v) + '"><span>' + esc(n) + '</span>',
      'product' + (s.bg === v.bg ? ' on' : ''),
    )
  modal(
    tr('app.compareBackgrounds'),
    '<div class="compare">' +
      card('original', tr('app.original'), { ...s, ...(s.mode === 'generate' ? s.original : {}) }) +
      ids.map((i) => card('variant:' + i, builtInName(bgNames[i]), generatedScene(s, i))).join('') +
      '</div>',
  )
}
function transparency(s) {
  return '<label class="spread check">'+tr('app.transparentBackground')+'<input type="checkbox" data-do="transparent"' +
    (s.bg === null ? ' checked' : '') + '></label>'
}
// UI state only. Keep disclosures across redraws without serializing them into a scene.
const openSceneGroups = new Set(['cameraViews'])
// inspector() reads the groups back from the page, so a group on screen opens there too.
function openSceneGroup(key) {
  openSceneGroups.add(key)
  const group = document.querySelector('#panel [data-group="' + key + '"]')
  if (group) group.open = true
}
let inspectorObject=null, inspectorLayer=null
// Every row that unfolds looks the same: icon, name, current value, arrow at the right edge.
function disclosure(glyph,label,value='') {
  return '<summary>' + rowContent(glyph,label,value) + '</summary>'
}
function rowContent(glyph,label,value='') {
  return icon(glyph,16) + '<span>' + label + '</span><small class="groupValue">'+esc(value)+'</small>' + icon('ChevronDown',16)
}
function groupHeader(key,label,glyph,summaryValue='') {
  return '<details class="sceneGroup" data-group="' + key + '"' + (openSceneGroups.has(key) ? ' open' : '') + '>' +
    disclosure(glyph,label,summaryValue)
}
function sceneGroup(key,label,glyph,...content) {
  return groupHeader(key,label,glyph)+section(...content)+'</details>'
}
// The source is shown only when there is a page to open. The website is just a pixel size, so it has none.
function modelInfo(id, spec) {
  const link = spec.source && id !== 'siteWide'
    ? '<a target="_blank" rel="noopener noreferrer" href="'+esc(spec.source)+'">'+esc(spec.ref)+'</a>' : ''
  return sceneGroup('modelInfo',tr('app.aboutTheModel'),'Info','<div class="modelInfo"><p>'+esc(modelSize(id) || spec.measured)+'</p>'+link+'</div>')
}
function scenePanel(s) {
  return section(title(tr('shoot.frame')), frameName(cur), title(tr('export.format')), frameDims(s), formatTiles(s))
}
const frameFormats = [[1200,1200], [960,1200], [1600,1200], [1920,1080], [1080,1920], [2100,900]]
const isFrameSide = n => Number.isInteger(n) && n >= 240 && n <= 3000
// The exact size is typed right in the panel. A usual proportion below fills both fields with one click.
function frameDims(s) {
  const side = (key, name) => '<label title="'+name+'"><span>'+name[0]+'</span><input type="number" inputmode="numeric" min="240" max="3000" data-side="'+key+'" aria-label="'+name+'" value="'+s[key]+'"></label>'
  return '<div class="frameDims">'+side('w',tr('app.widthPx'))+'<i>×</i>'+side('h',tr('app.heightPx'))+'<small role="alert"></small></div>'
}
document.addEventListener('change', ({target}) => {
  const key = target.dataset?.side, s = cur?.s
  if (!key) return
  const n = target.valueAsNumber, wrong = !isFrameSide(n)
  target.setAttribute('aria-invalid', wrong)
  target.closest('.frameDims').querySelector('[role=alert]').textContent = wrong ? tr('app.enterWholeNumbersFrom240') : ''
  if (wrong || s[key] === n) return
  // Let Tab reach the other field first: the panel is drawn anew and the focus returns there.
  setTimeout(() => {
    const next = document.activeElement?.dataset?.side
    change(() => { s[key] = n })
    if (next) $('#panel [data-side='+next+']')?.select()
  })
})
function formatTiles(s) {
  return '<div class="formatTiles">' + frameFormats.map(([w,h]) => {
    const on = s.w===w && s.h===h
    return btn('frameSize:'+w+'x'+h, '<i class="ratioShape"><b style="aspect-ratio:'+w+'/'+h+';'+(w>=h ? 'width' : 'height')+':100%"></b></i>' +
      '<span>'+ratio({w,h})+'<small>'+w+'×'+h+'</small></span>', on ? 'on' : '', w+' × '+h+' px')
      .replace('<button','<button aria-pressed="'+on+'"')
  }).join('') + '</div>'
}
// The even gray map under a lit lamp has nothing to name or to turn: the lamp is the light here.
const evenFill = s => s.hdri === 'roomtone' && sceneKeyPower(s) > 0 && s.iblPower !== 0
function lightInspector(s) {
  return groupHeader('light',tr('inspector.lightingPresets'),'Sun',presetLit(s)?builtInName(looks[presetId(s)]):'') +
    section(lightPresets(s))+'</details>' + groupHeader('lamps',tr('inspector.lampAndShadows'),'Effects')+section(lightAdjustments(s),
    btn('hdri:default',icon('RotateCcw',14)+tr('app.resetLight'),'outline field'),
  )+'</details>' + groupHeader('hdri','HDRI','Orbit',s.iblPower===0 ? tr('hdri.off') : s.hdri && !evenFill(s) ? mapName(studioMaps[s.hdri]) || tr('hdri.original') : '')+section(environmentControls(s))+'</details>' +
    section(userLightPresets.panel(),btn('lightScheme:new',icon('Plus',15)+tr('hdri.saveLightRig'),'outline field'))
}
function groundColor(s) {
  return '<label class="row color"><input type="color" aria-label="'+tr('app.surfaceColor')+'" data-bind="ground" data-target="cam" value="' +
    s.ground + '">' + hexField(s.ground, tr('app.surfaceColor')) + '<span class="push muted">' +
    icon('Pipette', 15) + '</span></label>'
}
function inspector() {
  const root = $('#panel'),
    s = cur.s,
    o = current()
  if (root === typedPanel) return
  const old = root.dataset.panel === panel ? root.scrollTop : 0
  for (const group of root.querySelectorAll('.sceneGroup')) {
    if (group.open) openSceneGroups.add(group.dataset.group)
    else openSceneGroups.delete(group.dataset.group)
  }
  if(panel==='material' && o && ((adding && root.dataset.panel!=='material') || ((o!==inspectorObject || selected!==inspectorLayer) && selected && selected!=='object')))openSceneGroups.add('artwork')
  inspectorObject=o;inspectorLayer=selected
  root.dataset.panel = panel
  let body = ''
  if (['item','material'].includes(panel) && !o) body = section(btn('add', icon('Plus', 15) + tr('app.addObject'), 'outline'))
  if (['item','material'].includes(panel) && o) {
    body = section(
      row(
        btn(
          'objects',
          icon('Box', 18) +
            esc(o.displayName || kindName(o.kind)) +
            (s.items.length > 1 || o.kind === 'can'
              ? '<small>' + (s.items.length > 1 ? (obj + 1) + ' / ' + s.items.length : tr('app.330Ml')) + '</small>'
              : '') +
            icon('ChevronDown', 14),
          'object',
          tr('app.sceneObjects'),
        ),
      ),
    )
    if (o.hidden) body += section(btn('visibility:' + obj, icon('EyeOff') + tr('app.showObject'), 'outline'))
    else if (panel === 'material') body += logoFinishPanel(o) + materials(o)
    else {
      const spec = products[o.kind]
      if (spec) body += modelInfo(o.kind, spec)
      if (o.kind === 'laptop' || spec?.device === 'laptop') body += section(amount('lidAngle', tr('app.lidAngle'), 0, 135, '°'))
      if (canFold(o)) {
        const angle = foldAngle(o), {max, half, unit, names, controls} = openingOf(o)
        const [closed, partly, open, slide] = names === 'peel' ? [tr('app.flat'),tr('app.peeled'),tr('app.foldedBack'),tr('app.peel')]
          : [tr('app.closed'),tr('app.partlyOpen'),tr('app.open'),spec?.opens ? esc(spec.opens) : spec?.shape==='folder' ? tr('app.fold') : tr('app.opening')]
        body += section('<div class="seg">'+btn('fold:0',closed,angle===0?'on':'')+
          btn('fold:'+half,partly,angle>0&&angle<max?'on':'')+btn('fold:'+max,open,angle===max?'on':'')+'</div>',
          controls ? controls.map((c,i)=>amount('part'+i, esc(c.name), 0, c.max, c.unit)).join('') : amount('fold', slide, 0, max, unit), openingOf(o).sheet ? amount('pull', tr('app.sheet'), 0, 100) : '')
      }
      const stack = paperStack(o), off = stack?.sheets > 1, hint = off ? '<small>'+tr('app.bendWorksWithOneSheet')+'</small>' : ''
      if (stack) body += sceneGroup('sheets',tr('app.sheets'),'Layers',
        amount('paper',tr('app.thickness'),newPaper(o.kind).paper===.38?.08:.05,newPaper(o.kind).paper===.38?1.98:2,' mm'),
        amount('sheets',tr('app.sheets'),1,100,''), amount('twist',tr('app.twist'),-45,45,'°'))
      if (stack ? !spec.radius : flexibleSheet(o.kind)) body += sceneGroup('bend',tr('app.sheetBend'),'Angle', hint,
        btn('bend:flat',tr('app.flatten'),'muted','',off),
        '<div class="seg">'+
          btn('bend:front',tr('app.towardsYou'),o.bendReverse?'':'on','',off)+
          btn('bend:back',tr('app.awayFromYou'),o.bendReverse?'on':'','',off)+'</div>',
        '<div class="paperModes">'+[tr('app.across'),tr('app.along'),tr('app.spiral')].map((name,i)=>btn('bend:'+i,name,'','',off)).join('')+'</div>',
        amount('bendX',tr('app.width'),-270,270,'°','item',off), amount('bendY',tr('app.height'),-270,270,'°','item',off)
      ) + sceneGroup('wave',tr('app.wave'),'Effects', hint,
        btn('wave:off',tr('shoot.remove'),'muted','',off),
        '<div class="paperModes">'+btn('wave:x',tr('app.across'),'','',off)+btn('wave:y',tr('app.along'),'','',off)+
          btn('wave:reverse',tr('editing.reverse'),'','',off)+'</div>',
        amount('waveX',tr('app.width'),-100,100,'%','item',off), amount('waveY',tr('app.height'),-100,100,'%','item',off))
      if (formats[o.kind]) body += screenPanel(o)
      if (litScreen(o.kind)) body += glarePanel(o)
      if (canStrap(o.kind)) body += strapPanel(o)
      else if (canSticker(o)) body += section(btn('bodySticker', icon('ImagePlus', 16) + tr('app.bodySticker'), 'outline'))
    }
  }
  if (panel === 'shoot') body = shootPanel()
  if (panel === 'scene') body = scenePanel(s)
  if (panel === 'camera') body = '<div class="cameraPanel">' + angleGallery(true) + '</div>'
  if (panel === 'light') body = lightInspector(s)
  if (panel === 'overlay') body = overlayPanel(s)
  if (panel === 'bg') {
    const mode = s.mode === 'photo' ? 'photo' : s.mode === 'studio' ? 'studio' : ''
    body = section(title(tr('shoot.background')), transparency(s),
      '<div class="seg modes">' +
        btn('mode:studio', tr('final.studio'), mode==='studio'?'on':'') +
        btn('mode:photo', tr('agent.photo'), mode==='photo'?'on':'') + '</div>',
      (s.mode !== 'studio' || s.bg === null || activeTreatment(s) ? btn('colorBackground', tr('app.restoreColor'), 'outline') : ''))
    if (mode === 'studio') body += groundPanel(s)
    if (mode === 'photo') body += photoPanel(s) + section(amount('blur', tr('editing.backgroundBlur'), 0, 40, '', 'cam'))
    // Show existing choices here; creating new images belongs only to Generation.
    if (cur.generated?.length || cur.choices?.length) body += section(generatedChoices())
  }
  const tab = (key, glyph, name) => {
    const active = key === panel
    const glyphSvg = icon(glyph, 22)
    return btn('tab:' + key, glyphSvg + '<span>' + name + '</span>', active ? 'on' : '', name)
      .replace('<button', '<button aria-pressed="' + active + '"')
  }
  swapHTML(root, '<nav aria-label="'+tr('app.inspector')+'">' + tab('scene','Scan',tr('shoot.frame')) +
    tab('bg','Image',tr('shoot.background')) + tab('camera','Camera',tr('app.camera')) + tab('light','Sun',tr('hdri.light')) + tab('overlay','Effects',tr('app.effects')) +
    '<hr>' + tab('item','Box',tr('app.object')) + tab('material','Droplet',tr('editing.material')) +
    '<hr>' + tab('shoot','Sparkles',tr('app.generate')) +
    '</nav><div id="inspectorBody" data-motion="panel:' + panel + '">' + body + '</div>')
  loadTakes(root)
  if (panel === 'camera') updateCameraPanel(s)
  root.scrollTop = old
  alignLightInspector()
  showFontNote()
}
function neighbor(index, step) {
  const list = frames()
  let next = index + step
  while (project.folio && list[next] && !list[next].show) next += step
  return list[next] ? next : -1
}
const shownFrameName = s => s.ownName ? s.name : builtInName(s.name)
// The name of a project is the person's own, unless it is still the one Mogup gave.
const projectName = p => p.name === english('app.newCase') || p.frames.some(f => !f.s.ownName && f.s.name === p.name) ? builtInName(p.name) : p.name
function frameName(f, index) {
  return btn(index === undefined ? 'renameFrame' : 'renameFrame:' + index,
    '<span class="clip">' + esc(shownFrameName(f.s)) + '</span>' + icon('Pencil', 12), 'frameName',
    tr('app.renameFrame',{name:shownFrameName(f.s)}))
}
// The automatic "Original" is not a choice: until a person picks a version, or a
// generated result becomes the default, the portfolio follows the working frame.
function portfolioVersion(f) {
  return f.history?.[f.selected] && (f.coverPinned || f.selected > 0) ? f.selected : -1
}
function portfolioShot(f) {
  return f.history?.[portfolioVersion(f)]?.s || f.s
}
function setCover(f, index) {
  f.show = true
  f.selected = index
  f.coverPinned = true
  markDirty()
}
// A case opens on its board, or on the grid when all its frames are off the board and nothing else is there.
// The view picked during this visit stays while the person goes to a frame and back.
let visitedCase = null
function visitCase() {
  if (visitedCase === project) return
  visitedCase = project
  project.folio = false
  project.boardView = !frames().length || boardFrames(project).length > 0
}
// A name being typed or a tile being dragged on the page of a case is finished before a finished image redraws it.
function overviewAfterTyping() {
  const field = document.activeElement
  if (field?.matches?.('#overview :is(input,textarea)')) field.addEventListener('blur', () => setTimeout(overviewAfterTyping, 500), {once: true})
  else if (handDown) setTimeout(overviewAfterTyping, 150)
  else if (page === 'board') overview()
}
function overview() {
  const root = $('#overview')
  if (page === 'projects') {
    if (!brief) visitedCase = null
    return projectShelf(root)
  }
  const board = boardShown(), folio = project.folio && !board, empty = board && !frames().length
  const before = motionBefore(root)
  root.innerHTML =
    spread(
      row('<h1>' + frameCount(frames().filter(f => !folio || f.show).length) + '</h1>',
        '<div class="seg">' +
          btn('boardView', icon('PanelsTopLeft', 15) + tr('board.board'), board ? 'on' : '') +
          btn('grid', icon('Squares', 15) + tr('app.grid'), !folio && !board ? 'on' : '') +
          btn('folio', icon('Gallery', 15) + tr('export.portfolio'), folio ? 'on' : '') +
          '</div>'),
      row(
        folio || board || !frames().length ? '' : btn('selectFrames', icon('Scan', 15) + tr('library.select'), 'outline'),
        empty ? '' : btn('brand', icon('SwatchBook', 15) + tr('brandImport.brandKit'), 'outline'),
        folio || board || !frames().length ? '' : btn('applyKit', icon('Droplet', 15) + tr('library.applyBrandKit'), 'outline'),
        empty ? '' : btn('newFrame', icon('Plus', 15) + tr('app.newFrame'), 'primary'),
      ),
    ) + (board ? boardPage() :
    '<div class="boardTools"><p class="note boardHelp">' + (!folio ? frames().length ? tr('app.theStarPutsAFrame') : '' :
      frames().filter(f => f.show).length > 1 ? tr('library.dragToReorder') : '') + '</p></div>' +
    '<div class="board ' +
    (folio ? 'portfolio' : '') +
    '" data-motion="view:' + (folio ? 'portfolio' : 'frames') + '">' +
    frames()
      .map((f, i) => {
        if (folio) return f.show ? libraryPresentation.portfolio(f,i) : ''
        const shot=f.s
        return (
          '<div class="card' + (cur === f ? ' active' : '') + '" data-motion="card:' + motionId(f) + '">' +
          btn('frame:' + i, '<img alt="' + esc(shownFrameName(f.s)) + '" src="' + thumb(shot) + '">' +
            (shootStatus(f) ? '<span>' + shootBadge(f) + '</span>' : cur === f ? '<span>'+tr('shoot.current')+'</span>' : '')) +
          spread(
            frameName(f, i),
            row(
              ico('copy:' + i, 'Copy', tr('app.duplicateFrame',{name:shownFrameName(f.s)})),
              ico('left:' + i, 'ArrowLeft', tr('app.moveEarlier'), false, neighbor(i, -1) < 0),
              ico('right:' + i, 'ArrowRight', tr('app.moveLater'), false, neighbor(i, 1) < 0),
              ico('main:' + i, 'Star', tr('app.setAsCover'), frames().find((v) => v.show) === f),
              ico('show:' + i, f.show ? 'Eye' : 'EyeOff', f.show ? tr('app.removeFromPortfolio') : tr('app.addToPortfolio')),
            ),
          ) +
          '</div>'
        )
      })
      .join('') +
    '</div>' +
    (folio && !frames().some((f) => f.show) ? tr('app.addFramesFromTheGrid') : '')) + settingsEntry()
  libraryGroups.mount(root)
  libraryPresentation.mountPortfolio(root)
  mountBoard(root)
  motionAfter(root, before)
}
function versionName(f, i) {
  return '№ ' + (i + 1) + ' · ' + storedLabel(f.history[i].label)
}
function versionPreview(s, name) {
  return spread('<strong class="clip">' + esc(name) + '</strong>', '<small>' + s.w + ' × ' + s.h + ' px</small>') +
    '<img alt="' + esc(name) + '" src="' + thumb(s, true) + '">'
}
function history(f = cur) {
  const versions = f.history.map(({ s, idea }, i) =>
    btn('version:' + i, '<img alt="" src="' + thumb(s) + '"><span class="clip">' +
      esc(versionName(f, i)) + '<small></small></span>',
      'frame', tr('shoot.compare')+' ' + versionName(f, i) + (idea ? ' · ' + idea : ''))
  ).reverse().join('')
  modal(tr('app.versions')+' · ' + shownFrameName(f.s),
    '<div id="versions" data-frame="' + frames().indexOf(f) + '" class="stack">' +
      '<div class="versionList">' + versions + '</div>' +
      '<div class="versionCompare"><div class="stack">' + versionPreview(f.s, tr('app.workingFrame') + (f.show && portfolioVersion(f) < 0 ? ' · ' + tr('shoot.inPortfolio') : '')) +
      (page === 'editor' ? row(
        '<input id="versionName" maxlength="48" placeholder="'+tr('app.nameOptional')+'" aria-label="'+tr('app.versionName')+'">',
        btn('saveVersion', tr('app.saveVersion'), 'primary')) :
        btn('work:' + frames().indexOf(f), tr('app.openInEditor'), 'primary')) +
      '</div><div class="stack" id="versionPreview"></div></div></div>', null)
  previewVersion(f, page === 'board' ? f.selected : f.history.length - 1)
  const input = $('#versionName')
  if (input) input.onkeydown = e => {
    if (e.key === 'Enter' && !e.isComposing) run('saveVersion')
  }
}
function previewVersion(f, i) {
  const saved = f.history[i], inFolio = f.show && portfolioVersion(f) === i
  const list = $('.versionList')
  for (const b of list.children) {
    const index = Number(b.dataset.do.split(':')[1])
    const active = index === i
    b.querySelector('small').textContent = f.show && portfolioVersion(f) === index ? tr('shoot.inPortfolio') :
      f.picked === index ? tr('app.workingFrame') : backgroundName(f.history[index].s)
    b.classList.toggle('active', active)
    b.setAttribute('aria-pressed', active)
    if (active) b.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }
  $('#versionPreview').innerHTML = versionPreview(saved.s, versionName(f, i)) +
    (saved.shoot ? '<small>' + esc([saved.idea, ...(Array.isArray(saved.shoot.refs) ? saved.shoot.refs : [])].filter(Boolean).join(' · ')) + '</small>' : '') +
    (saved.shoot?.direction ? '<details class="versionPrompt"><summary>'+tr('shoot.prompt')+' · '+esc(modelLabel(saved.shoot.model))+'</summary><small>'+esc(saved.shoot.direction)+'</small></details>' : '') +
    (saved.shoot?.review ? '<small>'+tr('app.theViewOrTheSurface')+'</small>' :
    row(btn('restoreVersion:' + i, tr('app.restore'), 'outline', tr('app.replaceTheWorkingFrameWith'), f.picked === i),
        btn('pickVersion:' + i, inFolio ? icon('Check', 14) + tr('shoot.inPortfolio') : tr('shoot.inPortfolio'), 'outline',
          '', inFolio)))
}
function generate() {
  const options = [
    [0, 2, 1, 4],
    [3, 5, 1, 0],
    [1, 4, 0, 2],
  ][cur.s.style].filter((v) => v !== cur.s.bg)
  cur.choices = options.slice(0, 3)
  cur.demoPrompt = cur.idea || tr('app.demo')
  markDirty()
  inspector()
}
const cameraOrigin = {cameraX:0,cameraY:0,cameraZ:0}
const cameraKeys = ['angle', 'elev', 'cameraRoll', ...Object.keys(cameraOrigin), 'px', 'py', 'zoom', 'fov', 'projection']
function objectWidth(o) {
  let [w,h] = products[o.kind] ? productSize(products[o.kind]).map(v=>v*productScale(products[o.kind])) : formats[o.kind]?.slice(1) || [o.kind === 'cup' ? 3.2 : 2.26, 3.56]
  // Between closed and flat the two covers of a standing folder reach this far to the sides.
  if (isFolder(o) && folded(o) !== null) {
    const cover = products[o.kind].size[0] * productScale(products[o.kind])
    w = Math.max(cover, 2 * cover * Math.sin(folded(o) * rad / 2))
  }
  const a = (o.roll || 0) * rad
  return Math.abs(w * o.scale * Math.cos(a)) + Math.abs(h * o.height * Math.sin(a))
}
function fitScene(s) {
  Object.assign(s, cameraOrigin)
  const height = Math.max(1, ...s.items.map((o) => o.height))
  s.zoom = Math.min(1 / height, (1.78 * Math.max(0.74, s.w / s.h)) / s.items.length)
  if (s.items.some((o) => formats[o.kind] || products[o.kind])) {
    const span = Math.max(...s.items.map((o) => 2 * Math.abs(o.x) + objectWidth(o)))
    s.zoom = Math.min(s.zoom, (4.2 * Math.max(0.74, s.w / s.h)) / span)
  }
  s.py = (height - 1) * s.zoom * 0.34
  s.px = 0
}
function layout(s, mode) {
  const planes = s.items.some((o) => formats[o.kind] || products[o.kind])
  if (s.focusY === mugFocus) delete s.focusY
  const steps = s.items.map((o) => (planes ? objectWidth(o) + 0.25 : 2.26 * Math.max(1, o.scale)))
  let left = -steps.reduce((a, b) => a + b, 0) / 2
  s.items.forEach((o, i) => {
    o.x = left + steps[i] / 2
    left += steps[i]
    o.z = mode === 1 && i ? -0.95 : 0
    o.yaw = foldYaw(o) + (mode === 2 ? (planes ? (o.x < 0 ? 12 : -12) : i * 25 - 17) : 0)
    // Only the yaw is placed here: a tilt made by hand stays a turn.
    if (o.start) o.start = { ...o.start, yaw: o.yaw }
  })
  s.elev = mode === 0 ? 67 : 14
  s.cameraRoll = s.angle = s.px = s.py = 0
  fitScene(s)
}
const flatSheet = {bendX:0,bendY:0,bendReverse:false,waveX:0,waveY:0}
function applyFinishTexture(o,val) {
  Object.assign(o,{finishMap:val,heightMap:null,tangentMap:null,maskMap:null,
    bump:val==='paper'?55:val==='ribs'?15:0,normalMap:val==='paper'?27:val==='ribs'?68:0,spot:val==='paper'?80:0})
}
// A material picked by hand, body and cap: it goes along to another mockup. What the model came with stays behind.
function chosenLook(o) {
  const own=startScene(o.kind).items[0]
  return [0,1].map(slot=>{
    const look=materialSnapshot(o,slot), was=materialSnapshot(own,slot)
    if (slot) return o.capLook ? look : null
    return look.family!==was.family || look.id!==was.id || look.family==='base' && look.values.metal>14 && look.values.metal!==was.values.metal ? look : null
  })
}
function replaceSceneItem(o,val) {
  const next=startScene(val).items[0], look=chosenLook(o)
  clearSampleText(o)
  // Artwork keeps its look on a wall of another texture density. An empty caption has not been placed yet.
  for (const [key, layer] of Object.entries(o.layers)) {
    const was = layerStretch(o.kind, layer)
    // The new model has its own sides: artwork from a side of the old one starts in front.
    if (o.kind !== val && bringToFront(layer)) Object.assign(layer, {x: 0, y: 560})
    if (key !== 'art' && (key !== 'caption' || o.caption)) restretch(layer, was, layerStretch(val, layer))
  }
  if (isMogupMark(o.logo)) {
    if (!extraKeys(o).length && !o.caption) {
      for (const k of extraKeys(next)) {
        o.layers[k] = next.layers[k]
        o[k] = next[k]
      }
    }
    o.layers.logo = next.layers.logo
    o.logo = next.logo
    o.color = next.color
  }
  if (products[val] || products[o.kind]) {
    o.refraction=next.refraction
    o.glassBlur=next.glassBlur
    delete o.foil
    Object.assign(o,{color:next.color,metal:next.metal,gloss:next.gloss,glass:!!next.glass,cap:next.cap,ring:next.ring})
  }
  if (!canStrap(val)) {
    for (const key of Object.keys(o.layers)) if (canStrap(o.kind) && o.layers[key].sticker) {
      delete o[key]
      delete o.layers[key]
    }
    delete o.strap
    delete o.strapColor
  }
  // A folder keeps its angle. Another standing object makes room for a new folder, which comes partly open.
  const folder = isFolder(o), angle = (folder ? folded(o) : null) ?? (o.pitch || o.roll ? undefined : next.fold), was = foldYaw(o)
  const paper = finePaperEligible({kind:o.kind})
  o.kind = val
  if (isFolder(o) && angle !== undefined) o.fold = angle
  else if (folder || isFolder(o) || !canFold(o)) delete o.fold
  if (!o.pitch && !o.roll) turnBy(o, foldYaw(o) - was)
  // A sheet that was plain stays plain. A mug or a phone that becomes one comes as from the library.
  if (!paper && next.paperFinishId) startFinePaper(o)
  if (!permitsBaseMetal(o)) delete o.anyFinish
  look.forEach((l,slot)=>l&&applyMaterialSnapshot(o,slot,l))
  for (const key of ['paper','sheets','twist']) delete o[key]
  Object.assign(o,newPaper(val))
  if (!sheetBends(o)) {delete o.bendStart; for (const key of Object.keys(flatSheet)) delete o[key]}
  if (val !== 'laptop' && products[val]?.device !== 'laptop') delete o.lidAngle
  if (!openingOf(o)?.sheet) delete o.pull
  delete o.apart
  delete o.deck
  if (formats[val] && (!products[val] || (products[val].opening && products[val].category!=='merch' && !products[val].polymer))) {
    o.page ??= 0
    o.scroll = 0
  } else delete o.pages
}
function run(action) {
  if(action==='undo'||action==='redo')mcpSceneMutationStamp++
  const [key, val, frameIndex] = action.split(':'),
    i = Number(val),
    o = current(),
    s = cur.s,
    f = frames()[i]

  if (key === 'home' || key === 'confirmHomeFromCase') {
    if (key==='home' && brief?.editing && caseChanged())
      return modal(tr('library.leaveWithoutApplyingBrandEdits'),
        row(btn('close',tr('library.stay'),'outline'),
          btn('confirmHomeFromCase',tr('library.discardEdits'),'primary')),null)
    if (brief) {dlg.close();run('cancelCase')}
    return run('projects')
  }
  if (key === 'saveAndRestart') return saveAndRestart()
  // The way back to the fix once its message has been dismissed, also for a new case and a frame not saved yet.
  if (key === 'saveInfo' && failure) return showWarning()
  if (key === 'saveInfo' && temporary) return temporaryDialog(false)
  if (key === 'projects' && temporary) {
    if (temporary.owner.frames.some(f=>f.rendering)) return toast(tr('flow.waitForGenerationToFinish'))
    if (temporaryToSave()) return temporaryDialog(true)
    temporary = null
    idleScene()
  }
  if(key==='lightScheme') return userLightPresets.act(val)
  if(materialLibraryAction(key,val,o,part))return
  if (key === 'selection') return selectionAction(val)
  if (key === 'logoFinish') return logoFinishAction(val,o)
  if(key==='decalFace')return applyDecalFace(o,selected,val)
  if(key==='copyWrap')return copyWrapLayer(o,selected)
  if(key==='wrapAcross')return chooseWrap(o,selected,val)
  if (key === 'placeFace' && placingLayer?.place) { placingLayer=null; return draw() }
  if (key === 'placeFace') return chooseFace(o,selected)
  if (key === 'printBackground') return togglePrintBackground(o, selected)

  if (key.startsWith('backLabel')) return backLabelAction(key, o, s)

  if (key === 'cameraMode' || key === 'cameraGrid') {
    if (key === 'cameraMode') { cameraMode = !cameraMode; pop='' }
    else cameraGrid = !cameraGrid
    context()
    draw()
    return
  }
  if (['styleNew','styleSave','styleDrop','styleCancel','styleDelete','styleRemove','photoStyle','refPick','refDelete','refAdd','shootOpen','shootNow','shootConnect','takeCount','compareTakes','takeOriginal','shootMode','useTake','backTo3d','takeFolio','takeStrip','galleryTake','takeView','openPortfolio'].includes(key))
    return shootAction(key, val, i)
  if (key === 'brandKits') return brandLibrary()
  if (key === 'applyKit') return applyKitToCase()
  if (key === 'replaceArtwork') return replaceBrandArtwork()
  if (key === 'replaceFromKit') return replaceFromKit()
  if (key === 'replaceKit') return applyKitArtwork(i,Number(frameIndex))
  if (key === 'openKit') return openSavedKit(brandKits[i])
  if (key === 'deleteKit') return modal(tr('app.deleteTheBrandKit'), '<p>'+tr('app.theBrandKitAndIts',{title:esc(brandKits[i].title)})+'</p>'+row(btn('close',tr('hdri.cancel'),'outline'),btn('confirmDeleteKit:'+i,tr('hdri.delete'),'primary')))
  if (key === 'confirmDeleteKit') {
    const [gone] = brandKits.splice(i,1)
    if (kitPage === gone) kitPage = 'all'
    markDirty()
    dlg.close()
    return redraw()
  }
  if (/^kit(Pages|Crop|Case|Apply|Color|Remove|Main|Ways|Create|Save)$/.test(key)) return kitAction(key,i)
  if (key === 'brandImport') return importSource()
  if (key === 'brandAsset') return chooseBrandAsset(i)
  if (key === 'settings') return settings(val)
  if (key === 'haven') return havenBrowser()
  if (key === 'startCase' || key === 'editCase' || key === 'brand') return startCase(key !== 'startCase')
  if (key === 'discardCase')
    return modal(tr('app.deleteDraft'), '<p>'+tr('app.theMockupSelectionAndBrand')+'</p>' +
      row(btn('close', tr('hdri.cancel'), 'outline'), btn('deleteDraft'+(val ? ':'+val : ''), tr('hdri.delete'), 'primary')))
  if (key === 'resumeCase' || key === 'deleteDraft') {
    dlg.close()
    const [draft] = caseDrafts.splice(i || 0, 1)
    if (!draft) return
    if (key === 'resumeCase') brief = draft
    else if (draft.logoUrl) URL.revokeObjectURL(draft.logoUrl)
    markDirty()
    return redraw()
  }
  if (key === 'cancelCase') {
    page = brief.origin
    if (!brief.editing && caseChanged()) {
      caseDrafts.unshift(brief)
      markDirty()
    } else if (brief.logoUrl) URL.revokeObjectURL(brief.logoUrl)
    brief = null
    return redraw()
  }
  if (key === 'finishCase') return finishCase()
  if (key === 'reviewPicks') {
    $('#librarySearch').value = ''
    caseView($('#overview'), !$('.reviewPicks.on'))
    return $('.reviewPicks').focus({preventScroll:true})
  }
  if (key === 'pickScene') {
    if (brief.picked.has(val)) brief.picked.delete(val)
    else brief.picked.add(val)
    return refreshCase()
  }
  if (key === 'clearLogo') {
    if (brief.logoUrl) URL.revokeObjectURL(brief.logoUrl)
    brief.logoUrl = brief.logo = null
    return refreshCase()
  }
  if (key === 'caseFile') {
    $('#brandFile').dataset.role = val
    return $('#brandFile').click()
  }
  if (key === 'sample') return addBrandColor(brief.suggested[i])
  if (key === 'removeColor') {
    brief.colors.splice(i, 1)
    brief.colorSources?.splice(i,1)
    return refreshCase()
  }
  if (key === 'hdri') {
    if (val === 'local') pop = 'light'
    return mapAction(val,frameIndex)
  }
  if (key === 'popup') {
    mapTab = ''
    if (val === 'camera' && panel === 'camera' && !$('main').classList.contains('full')) {
      $('#panel').scrollTop = 0
      return $('#panel .viewCard.on, #panel .viewCard')?.focus({preventScroll:true})
    }
    if (pop !== val) {
      selected = null
      inspector()
    }
    pop = pop === val ? '' : val
    context()
    return draw()
  }
  if (key === 'tintShadows') return change(() => { s.tintShadows = s.tintShadows===false })
  if (key === 'rt') {
    setRT(val==='off'?'':val)
    return draw()
  }
  if (key === 'final') {pop='';context();return openFinal()}
  if (key === 'loadMap') return loadFinishMap(o,val)
  if (key === 'clearMap') return change(()=>{delete o[val]})
  if (key === 'texture') return change(()=>applyFinishTexture(o,val))
  if (key === 'frost') return change(()=>Object.assign(o,{frost:!o.frost,glassBlur:o.glassBlur||55}))
  if (key === 'look') return change(() => applyLightPreset(s, val))
  if (['groundContact','groundCast','localMirrors','rimBackdrop'].includes(key)) return change(()=>{s[key]=s[key]===false})
  if (['floatingRim','sidePanel','edgePanel','nightLighting'].includes(key)) return change(()=>{s[key]=!s[key]})
  if (key === 'reflections') return change(() => { s.reflections = !s.reflections })
  if (key === 'optics') return change(() => {
    if (val === 'soft') delete s.optics
    else s.optics = val === 'detail'
  })
  if (key === 'quick') {
    pop = ''
    run('tab:bg')
    return run('mode:' + val)
  }
  if (key === 'library') {
    libraryTab = val
    sidebar()
    return draw()
  }
  if (key === 'add') {
    const hint = tr('app.searchObjects2')
    modal(tr('app.addObject'), '<input type="search" aria-label="'+hint+'" placeholder="'+hint+'">' + productGrid('insert') +
      '<p role="status" hidden>'+tr('app.noMatches')+'</p>')
    const search = dlg.querySelector('input')
    search.oninput = () => {
      const query = search.value.trim().toLowerCase()
      dlg.querySelectorAll('.product').forEach((option,i) => {
        option.hidden = !matchesMockup(shelfSamples()[i],query)
      })
      dlg.querySelector('[role=status]').hidden = !!dlg.querySelector('.product:not([hidden])')
    }
    search.focus()
    return
  }
  if (key === 'visibility') {
    return change(() => {
      const item = s.items[i]
      item.hidden = !item.hidden
      if (obj === i) selected = item.hidden ? null : 'object'
    })
  }
  if (key === 'close') return dlg.close()
  if (key === 'canvasColor') {
    if (selected !== 'object') return $('#textInk')?.click()
    // One circle per part of the object: the pressed part opens in Material with its color picker.
    if (part !== i) run('part:' + i)
    if (panel !== 'material') run('tab:material')
    return $('#panel [data-bind="' + colorKey() + '"]')?.click()
  }
  if (key === 'canvasFont' || key === 'fontPicker') return fontPicker()
  if (key === 'pages') return $('#pages').click()
  if (key === 'flip') return turnPage(i)
  if (key === 'clearPage')
    return change(() => {
      for (const p of screenGroup(s, o)) {
        delete p.pages
        p.scroll = 0
      }
    })
  if (key === 'moreScenes') {
    brief.moreScenes = !brief.moreScenes
    return refreshCase()
  }
  if (key === 'mockup') return openTemporaryFrame(variants[i])
  if (key === 'collapseLibrary') {
    compactLibrary=!compactLibrary
    glide(['.librarySearch', '.shelf', 'body > #chat'], () => $('.library').classList.toggle('compact',compactLibrary))
    const control=$('[data-do=collapseLibrary]')
    control.title=libraryMenuLabel()
    control.setAttribute('aria-label',control.title)
    return
  }
  if (key === 'allCases') { allCases=!allCases; return overview() }
  if (key === 'myCases' || key === 'myDrafts') {
    $('#librarySearch').value = ''
    myCases=key==='myCases'; myDrafts=key==='myDrafts'; landing=false; folder=''; kitPage=null
    return overview()
  }
  if (key === 'clearSearch') {
    $('#librarySearch').value = ''
    overview()
    return $('#librarySearch').focus()
  }
  if (key === 'category' || key === 'folder') {
    $('#librarySearch').value = ''
    landing=false
    myCases=myDrafts=false
    kitPage=null
    folder = key === 'folder' ? val : ''
    category = folder ? folderSample(folder).category : i
    return overview()
  }
  if (key === 'featured') return openTemporaryFrame(featured[i]?.s)
  if (key === 'selectFrames') return libraryGroups.toggle()
  if (key === 'start' || key === 'set') return openTemporaryFrame((key === 'set' ? sets : samples)[i])
  if (key === 'theme') return toggleTheme()
  if (key === 'rename' || key === 'renameFrame') {
    const isFrame = key === 'renameFrame', target = f || cur
    const data = isFrame ? target.s : project
    const t = $('[data-do="' + action + '"]'), input = document.createElement('input')
    input.className = t.className
    input.maxLength = 48
    const shown = isFrame ? shownFrameName(data) : projectName(data)
    input.value = shown
    input.setAttribute('aria-label', isFrame ? tr('app.frameName') : tr('app.caseName'))
    t.replaceWith(input)
    input.select()
    input.onkeydown = (e) => {
      if (e.isComposing) return
      if (e.key === 'Escape') input.value = shown
      if (e.key === 'Enter' || e.key === 'Escape') input.blur()
    }
    input.onblur = () => {
      const name = input.value.trim()
      const data = isFrame ? target.s : project // a finished image may have replaced the scene
      if (name && name !== shown) {
        data.name = name
        if (isFrame && standalone()) project.name=name
        if (isFrame) {
          data.ownName = true
          for (const v of [...target.undo, ...target.redo, ...target.history]) Object.assign(v.s, {name, ownName:true})
          const img = input.closest('.card')?.querySelector('img')
          if (img) img.alt = name
        }
        markDirty()
      }
      t.querySelector('span').textContent = isFrame ? shownFrameName(data) : projectName(data)
      t.title = isFrame ? tr('app.renameFrame',{name:shownFrameName(data)}) : tr('app.renameCase',{name:projectName(data)})
      t.setAttribute('aria-label', t.title)
      input.replaceWith(t)
    }
    return
  }
  if (key === 'saveInfo') {
    if (brief)
      return toast(
        brief.editing
          ? tr('app.clickApplyToSaveThe')
          : tr('app.chooseMockupsAndClickCreate'),
      )
    saveStudio()
    return modal(
      tr('app.autosave'),
      '<p>' +
        (navigator.userAgent.includes('Electron/')
          ? tr('app.framesVersionsAndUploadedImages')
          : tr('app.framesVersionsAndUploadedImages2')) +
        '</p>' +
        btn('close', tr('app.gotIt'), 'primary'),
    )
  }
  if (['board', 'editor', 'projects'].includes(key)) {
    if (key === 'board' && standalone()) return
    if (key === 'board') visitCase()
    if (key === 'projects') {
      if ($('#librarySearch')) $('#librarySearch').value = ''
      kitPage=kitPageNext
      kitPageNext=null
      landing=!kitPage
      myCases=myDrafts=false
      allCases=false
      category = 0
      folder = ''
    }
    pop = ''
    page = key
    $('main').classList.remove('full')
    return redraw()
  }
  if (key === 'project' || key === 'projectShoot') {
    if (!projects[i]) return
    project = projects[i]
    missingFontsToast(frames())
    visitedCase = null
    if (!frames().length) {
      if (isFrameDraft(project)) return toast(tr('library.thisDraftHasNoFrames'))
      visitCase()
      cur = emptyLibraryDemo.frames[0]; page='board'; return redraw()
    }
    if (key === 'projectShoot') return selectFrame(frames()[frameIndex], true)
    if (isFrameDraft(project)) return selectFrame(project.last || frames()[0])
    project.opened = Date.now()
    markDirty()
    cur = frames().includes(project.last) ? project.last : frames()[0]
    obj = part = 0
    window.dispatchEvent(new Event('mogup-frame-visit'))
    return run('board')
  }
  if (key === 'cover') {
    const n = Number(frameIndex)
    if (f.history[n].shoot?.review) {
      history(f)
      return previewVersion(f, n)
    }
    setCover(f, n)
    overview()
    $('[data-do="' + action + '"]').focus()
    return
  }
  if (key === 'frame' && page === 'board' && project.folio) return history(f)
  if (key === 'frame' || key === 'work') {
    dlg.close()
    return selectFrame(f, key === 'frame' && page === 'board' && !!shootStatus(f))
  }
  if (key === 'newFrame') {
    const cards = shelfSamples().map(sample => {
      const v = caseScene('s' + samples.indexOf(sample), project, frames().length)
      return btn('make:' + v.items[0].kind, miniature(v.items[0].kind, v.items[0]) + tileName(builtInName(sample.name)), 'product')
    })
    return modal(tr('app.newFrame'), '<div class="products" id="newFrame">' + cards.join('') + '</div>', null)
  }
  if (key === 'make' || key === 'copy') {
    const v =
      key === 'copy'
        ? { ...copy((f || cur).s), name: (f || cur).s.name.slice(0, 40) + ' · '+english('hdri.copy') }
        : { ...freshScene(val, project.mark, s.w, s.h), style: project.style ?? s.style }
    markDirty()
    if (key === 'make') caseItem(v.items[0], project, frames().length)
    const next = frame(v)
    if (key === 'copy') {
      const source = f || cur
      next.photoStyle = source.photoStyle
      next.skipRefs = [...(source.skipRefs || [])]
      next.idea = source.idea
      next.shootMode = source.shootMode
      next.takeCount = source.takeCount
      next.history.push(...source.history.filter(v => v.shoot).map(v => copy(v)))
    } else nameFrames([next],caseBrandName(project),()=>project,{set:(o,k,v)=>{o[k]=v}})
    frames().push(next)
    dlg.close()
    return selectFrame(frames().at(-1))
  }
  if (key === 'undo' || key === 'redo') {
    adding = false
    // A kit has changed the whole case, and one undo takes all of it back.
    if (key === 'undo' && libraryGroups.undoes(project) && libraryGroups.undo(true)) return
    const prior = cur[key].pop()
    if (!prior) return
    const styled = 'photoStyle' in prior
    cur[key === 'undo' ? 'redo' : 'undo'].push({ s, picked: cur.picked, ...(styled && { photoStyle: cur.photoStyle ?? null }),
      ...(prior.settings && { settings: shootSettings() }) })
    if (prior.settings) useShootSettings(prior.settings)
    if (styled) {
      if (prior.photoStyle === null) delete cur.photoStyle
      else cur.photoStyle = prior.photoStyle
    }
    markDirty()
    cur.s = prior.s
    cur.picked = prior.picked
    selected = null
    obj = part = 0
    return redraw()
  }
  if (key === 'history') return history()
  if (key === 'saveVersion') {
    markDirty()
    const label = (dlg.open && $('#versionName')?.value.trim()) || english('app.manual')
    cur.history.push({ s: copy(s), label, idea: s.mode === 'generate' ? s.prompt : '' })
    cur.picked = cur.history.length - 1
    dlg.close()
    redraw()
    toast(tr('app.versionCreated',{count:cur.history.length}))
    return
  }
  if (key === 'version' || key === 'pickVersion' || key === 'restoreVersion') {
    const target = frames()[Number($('#versions').dataset.frame)]
    if (key === 'version' || target.history[i]?.shoot?.review) return previewVersion(target, i)
    if (key === 'pickVersion') {
      setCover(target, i)
      if (page === 'board') overview()
      return previewVersion(target, i)
    }
    dlg.close()
    cur = target
    if (cur.picked < 0) cur.history.push({ s: copy(cur.s), label: english('app.beforeRestoring') })
    record()
    cur.s = copy(cur.history[i].s)
    cur.picked = i
    selectFrame(cur)
    toast(tr('app.versionRestoredYouCanUndo',{n:i + 1}))
    return
  }
  if (key === 'tab' && $('main').classList.contains('full')) $('main').classList.remove('full')
  if (key === 'collapseSeries') {
    togglePanels(() => { $('main').classList.toggle('noSeries'); redraw() })
    // The button moved between the panel and the bar. Keyboard focus goes with it.
    const open = !$('main').classList.contains('noSeries')
    return [...document.querySelectorAll('[data-do=collapseSeries]')].find(b => b.offsetParent && !!b.closest('#series') === open)?.focus()
  }
  if (key === 'full') {
    pop = ''
    return togglePanels(() => { $('main').classList.toggle('full'); redraw() })
  }
  if (key === 'tool') {
    cameraMode = false
    tool = val
    if (tool !== 'pan' && o) {
      if (panel !== 'material') panel = 'item'
      if (tool !== 'select' || !selected) selected = 'object'
    }
    sidebar()
    head()
    context()
    inspector()
    return draw()
  }
  if (key === 'tab') {
    const focusTab = document.activeElement?.matches('#panel nav button')
    pop = bgTab = ''
    takeStripOpen = false
    adding = false
    panel = val
    if (panel === 'shoot') cur.shootMode = frameIndex === 'background' ? 'background' : 'frame'
    const objectTab = panel === 'item' || panel === 'material'
    if (objectTab) cameraMode = false
    selected = objectTab && current() ? 'object' : null
    sidebar()
    context()
    $('#panel').scrollTop = 0
    inspector()
    if (focusTab) $('#panel nav [data-do="tab:' + val + '"]')?.focus({ preventScroll: true })
    draw()
    if (innerWidth <= 750) $('#panel').scrollIntoView()
    return
  }
  if (key === 'deselect') {
    selected = null
    return redraw()
  }
  if (key === 'part') {
    selectedFace = null
    adding = false
    highlightMaterial(i)
    part = i
    selected = 'object'
    tool = 'select'
    head()
    context()
    inspector()
    return draw()
  }
  if (key === 'frameSize') {
    const [w, h] = val.split('x').map(Number)
    if (s.w !== w || s.h !== h) change(() => Object.assign(s, { w, h }))
    return
  }
  if (key === 'format') {
    run('tab:scene')
    return $('#panel [data-side=w]')?.select()
  }
  if (key === 'projection') {
    if ((s.projection || 'perspective') === val) return
    return change(() => { s.projection = val })
  }
  if (key === 'fit' || key === 'view')
    return change(() => {
      if (pop !== 'camera') pop = ''
      s.cameraRoll = 0
      s.angle = key === 'fit' ? 0 : views[i][1]
      s.elev = key === 'fit' ? 8 : views[i][2]
      s.fov = 30
      fitScene(s)
    })
  if (key === 'bend' && sheetBends(o)) {
    if (val === 'front' || val === 'back') {
      if (!!o.bendReverse !== (val === 'back')) change(()=>o.bendReverse = val === 'back')
      return
    }
    if (val === 'flat') return change(()=>Object.assign(o,flatSheet))
    const [bendX,bendY] = [[-110,0],[0,-110],[-145,140]][i]
    return change(()=>Object.assign(o,{bendX,bendY}))
  }
  if (key === 'fold' && canFold(o)) {
    if (foldAngle(o) === i && !apartOf(o)) return
    const whole = inFrame(s, itemBox(o))
    return change(()=>{
      setFold(s,o,i)
      if (whole) showWhole(s,[o],false)
    })
  }
  if (key === 'wave' && sheetBends(o)) {
    const {waveX=0,waveY=0} = o
    const strength = waveX || waveY || 50
    if (val === 'reverse') return change(()=>Object.assign(o,{waveX:waveY ? -waveX : -strength,waveY:-waveY}))
    return change(()=>Object.assign(o,{waveX:val==='x'?strength:0,waveY:val==='y'?strength:0}))
  }
  if (key === 'saveCam') {
    cur.saved.push(Object.fromEntries(cameraKeys.map((k) => [k, s[k]])))
    markDirty()
    context()
    draw()
    return toast(tr('agentContext.viewSaved'))
  }
  if (key === 'saved') {
    if (!cur.saved[i]) return
    if (pop !== 'camera') pop = ''
    return change(() => Object.assign(s, cameraOrigin, { cameraRoll: 0, projection: 'perspective' }, cur.saved[i]))
  }
  if (['minus', 'zoom', 'plus'].includes(key))
    return change(() => (s.zoom = key === 'zoom' ? 1 : zoomStep(s.zoom, key === 'plus')))
  if (key === 'brandColor') { litPart = null; return change(() => setMaterialColor(o,colorKey(),project.colors[i])) }
  if(key==='ribMode'&&!part&&o.finishMap==='ribs'&&['band','full'].includes(val)){
    const full=val==='full'
    if((o.ribFull===true)!==full)return change(()=>{if(full)o.ribFull=true;else delete o.ribFull})
    return
  }
  if(key==='bubbleRelief'&&!part&&!activeTextileId(o))return change(()=>{o.bubbleRelief=!o.bubbleRelief})
  const worn=part===1?capItem(o):o, tuneLook=fn=>change(()=>{if(part!==1)return fn(o);fn(worn);takeCap(o,worn)})
  if(key==='studioGlass'&&part<2&&worn.glass&&Object.hasOwn(studioGlassProfiles,val))return tuneLook(c=>chooseStudioGlass(c,val))
  if(key==='textile'&&part<2&&val==='none')return tuneLook(c=>selectTextile(c,val))
  if(['polymer','textile','shellFinish','glass','catalogFinish'].includes(key)&&part<2&&finishCards(o,part).some(r=>r.action===key+(val?':'+val:''))){
    const originalFrame=cur, slot=part
    if(key!=='catalogFinish')return change(()=>wearCard(o,slot,key,val))
    return loadCatalogPack().then(()=>{if(cur===originalFrame&&current()===o)change(()=>wearCard(o,slot,key,val))}).catch(()=>toast(tr('app.couldNotLoadTheFinish')))
  }
  if(key==='catalogSize' && part<2 && catalogRecipe(worn) && catalogRecipe(worn).mode!==8){
    const pct=Number(val);if(!catalogScaleStops.includes(pct)||catalogScale(worn)===pct)return
    return tuneLook(c=>{c.catalogSize=pct})
  }
  if(key==='holoTint' && part<2 && holoRecipe(worn) && holoTints[i])return change(()=>setMaterialColor(o,colorKey(),holoTints[i]))
  if(key==='catalogSwatch' && part<2 && catalogRecipe(worn))return change(()=>setMaterialColor(o,colorKey(),catalogRecipe(worn).swatch))
  if (key === 'finish') {
    if(!finishes[i]||i===3&&!permitsBaseMetal(o,part))return
    litPart = null
    selected = 'object'
    tool = 'select'
    const [, g, m] = finishes[i]
    return change(() => {
      if (part) capFinish(o,g,m)
      else baseFinish(o,g,m)
    })
  }
  if (key === 'swatch') { litPart = null; return change(() => setMaterialColor(o,colorKey(),swatches[i])) }
  if (key === 'resetMat')
    return change(() => {
      const origin = startScene(o.kind).items[0]
      if (!part) {
        clearTextile(o);resetShellFinish(o)
        o.glass = !!origin.glass
        if(o.physicalParts===1 && activeTextileId(origin))for(const k of clothFields)if(Object.hasOwn(origin,k))o[k]=origin[k]
        for (const key of ['refraction','glassBlur','glassScatter','bubbleSize','bubbleDepth','bubbleRelief','density','through','reflect','ior','glassTint','frost','bump','normalMap','spot',
          'heightMap','tangentMap','maskMap','finishMap','repeatMap','ribFull','ribOffset','ribHeight','baseScale','wallScale','liquid','liquidLevel','liquidColor','liquidDispersion']) {
          if (origin[key] === undefined) delete o[key]
          else o[key] = origin[key]
        }
      }
      if (part===1) delete o.capLook
      for (const k of [['color', 'gloss', 'metal'], ['cap', 'shine'], ['ring'], ['strapColor']][part]) setMaterialColor(o,k,k === 'strapColor' ? strapTone(origin) : origin[k])
    })
  if (key === 'liquid') return change(() => { if (o.liquid) delete o.liquid; else o.liquid = true })
  if (key === 'glare') return change(() => { o.glare = !screenGlare(o, neutralScene(s)) })
  if (key === 'strap') return change(() => setStrap(s, o, !hasStrap(o)))
  if (key === 'bodySticker') {
    $('#upload').dataset.role = 'bodySticker'
    return $('#upload').click()
  }
  if (key === 'choose') {
    selectLayer(val)
    return
  }
  if (
    key === 'edit' ||
    key === 'remove' ||
    key === 'resetLayer' ||
    key === 'ink' ||
    key === 'layers' ||
    key === 'kitPicker' ||
    key === 'kit' ||
    key === 'upload' ||
    key === 'write' ||
    key === 'land'
  )
    return printAction(key, val)
  if (
    key === 'overlayFile' ||
    key === 'effect' ||
    key === 'showOverlay' ||
    key === 'clearOverlay' ||
    key === 'clearOldLeaves' ||
    key === 'blend'
  )
    return overlayAction(key, val)
  if (key === 'face')
    return change(() => {
      if (o.layers[selected]?.anchor) return lookAtAnchor(s,o,o.layers[selected].anchor)
      if (o.layers[selected]?.sticker && !hasStrap(o)) return faceSticker(s, o)
      const period = printPeriod(o.kind)
      const angle = o.yaw + (period ? o.layers[selected].x * 360 / period : 0)
      s.angle = ((angle + 2340) % 360) - 180
      s.cameraRoll = 0
      s.elev = 7
      Object.assign(s, cameraOrigin)
      s.px = s.py = 0
      s.zoom = Math.min(1, s.zoom)
    })
  if (key === 'resetTurn') return change(() => resetTurn(s, o))
  if (key === 'lock') {
    const t = selected === 'object' ? o : o.layers[selected]
    if (t) {
      markDirty()
      t.locked = !t.locked
      showSelection()
    }
    return
  }
  if (key === 'colorBackground') return change(() => { useGroundColor(s); bgTab = 'studio' })
  if (key === 'transparent') return change(() => {
    if (s.bg === null) s.bg = s.opaqueBg ?? (s.mode === 'studio' ? 6 : 0)
    else {
      s.opaqueBg = s.bg
      s.bg = null
    }
  })
  if (key === 'compare') return compareBackgrounds()
  if (key === 'variant' || key === 'original') {
    dlg.close()
    bgTab = 'generate'
    if (key === 'original' && s.mode !== 'generate') return
    return change(() => Object.assign(s, key === 'original' ? s.original : generatedScene(s, i)))
  }
  if (key === 'mode') {
    if (val === 'generate') return run('shootOpen:background')
    bgTab = ''
    if (s.mode === val && s.bg === null) return run('transparent')
    if (s.mode === val) {
      inspector()
      return
    }
    return change(() => {
      if (s.mode === 'generate') {
        showScene(s)
        if (s.original) Object.assign(s, s.original)
      }
      if (s.mode === val) return
      if (s.mode === 'photo') s.lastPhoto = s.bg ?? s.opaqueBg
      s.mode = val
      s.bg = val === 'studio' ? 6 : (s.lastPhoto ?? 0)
    })
  }
  if (key === 'stand' || key === 'float') return change(() => {
    s.floating = key === 'float'
    if (!s.floating && s.bg === null) s.bg = s.opaqueBg ?? (s.mode === 'studio' ? 6 : 0)
    if (!s.floating) settleScene(s)
  })
  if (key === 'brandGround') return change(() => useGroundColor(s, project.colors[i]))
  if (key === 'ground') return change(() => useGroundColor(s, groundColors[i]))
  if (key === 'glassGrid') return change(()=>{
    if(s.bg===7) return useGroundColor(s)
    showScene(s)
    Object.assign(s,{bg:7,mode:'photo',blur:0})
  })
  if (key === 'paper')
    return change(() => {
      s.bg = i
    })
  if (key === 'photoFile') {
    if (pop) closePop()
    $('#upload').dataset.role = 'background'
    $('#upload').click()
    return
  }

  if (key === 'objects')
    return modal(
      tr('app.sceneObjects'),
      s.items
        .map((m, j) => btn('object:' + j, kinds[m.kind] + ' ' + (j + 1) + (j === obj ? ' ✓' : ''), 'outline'))
        .join('') +
        (s.items.length > 1 ? btn('position', icon('LayoutGrid', 15) + tr('app.arrangeObjects'), 'outline') : '') +
        btn('replace', tr('app.replaceSelected'), 'outline') +
        btn('delete', icon('Trash2', 15) + tr('app.deleteObject'), 'muted'),
    )
  if (key === 'position')
    return modal(
      tr('app.arrangeObjects'),
      '<div class="products">' +
        [tr('app.fromAbove'), tr('app.withAHero'), tr('app.free')]
          .map((n, j) => {
            const v = copy(s)
            layout(v, j)
            return btn('layout:' + j, '<img alt="" src="' + preview(v) + '">' + n, 'product')
          })
          .join('') +
        '</div>',
    )
  if (key === 'layout') {
    dlg.close()
    return change(() => layout(s, i))
  }
  if (key === 'object') {
    leaveBackLabel(s.items[i])
    selectedFace = null
    cameraMode = false
    obj = i
    selected = 'object'
    tool = 'select'
    head()
    context()
    part = 0
    // The colors and layers of the next object are one click away.
    if (panel !== 'material') panel = 'item'
    dlg.close()
    sidebar()
    inspector()
    return draw()
  }
  if (key === 'delete') {
    const index = val === undefined ? obj : i
    if (!s.items[index] || gesture || drag || page !== 'editor') return
    dlg.close()
    return change(() => {
      s.items.splice(index, 1)
      if (index < obj) obj--
      else if (index === obj) {
        obj = part = 0
        selected = litPart = null
        adding = false
        if (panel === 'item') panel = 'scene'
      }
    })
  }
  if (key === 'replace') return modal(tr('app.replaceObject'), productGrid('swap'))
  if (key === 'insert' || key === 'swap') {
    adding = false
    part = 0
    selected = 'object'
    tool = 'select'
    panel = 'item'
    dlg.close()
    return change(() => {
      if (key === 'insert') {
        obj = s.items.length
        const added = caseItem(
          project.brand && !products[val] && !formats[val] ? item(val, obj % 4) : startScene(val).items[0],
          project, obj)
        const alone = !peersOf(s, added).length
        appendSceneItem(s, added)
        if (dropPoint) placeDropped(added, alone)
        else if (alone) layout(s, 2)
        if (!alone) showWhole(s, [added])
        keepTurn(added)
      } else {
        const whole = peersOf(s, o).length && inFrame(s, itemBox(o))
        replaceInScene(s, o, val)
        if (whole) showWhole(s, [o])
      }
    })
  }
  if (key === 'ideaVoice') return voiceDialog(true)
  if (key === 'resetIdea') return resetIdea()
  if (key === 'suggest') return suggestIdea()
  if (key === 'generate') return generate()

  if (key === 'grid' || key === 'folio' || key === 'boardView') {
    project.folio = key === 'folio'
    project.boardView = key === 'boardView'
    visitedCase = project
    return overview()
  }
  if (key === 'show') {
    markDirty()
    f.show = !f.show
    return overview()
  }
  if (key === 'left' || key === 'right') {
    const other = neighbor(i, key === 'left' ? -1 : 1)
    if (other < 0) return
    markDirty()
    frames()[i] = frames()[other]
    frames()[other] = f
    return overview()
  }
  if (key === 'main') {
    markDirty()
    f.show = true
    frames().splice(i, 1)
    frames().unshift(f)
    return overview()
  }
  if (key === 'export') return exportShot()
}
function closePop() {
  pop = ''
  context()
  showGizmos()
}
document.addEventListener(
  'pointerdown',
  (e) => {
    if (dlg.open && dlg.classList.contains('floating') && !dlg.contains(e.target)) dlg.close()
    if (pop && !e.target.closest('#context,#gizmos,#tools,.colorPicker')) closePop()
    if (expanded && !e.target.closest('#chat,dialog')) conversation(false)
  },
  true,
)
document.addEventListener(
  'keydown',
  (e) => {
    if (e.key === 'Escape' && $('#selectionMenu:popover-open')) {
      e.stopImmediatePropagation()
      return
    }
    if (dlg.open && dlg.classList.contains('floating') && e.key === 'Escape') {
      dlg.close()
      e.stopImmediatePropagation()
      return
    }
    if (e.key === 'Escape' && e.target.closest('.positionChart input')) {
      e.target.value = ''
      e.target.blur()
      e.stopImmediatePropagation()
      return
    }
    if (angleDrag && e.key === 'Escape') {
      e.stopImmediatePropagation()
      return
    }
    if (gesture && e.key === 'Escape') {
      endGesture(true)
      e.stopImmediatePropagation()
      return
    }
    if (e.key === 'Escape' && !dlg.open && !e.target.closest('#chat') && cancelChatPoint()) {
      e.stopImmediatePropagation()
      return
    }
    if (e.key === 'Escape' && expanded && !dlg.open && !e.target.closest('#chat') && page === 'projects') {
      conversation(false)
      e.stopImmediatePropagation()
      return
    }
    if (pop && e.key === 'Escape') {
      e.stopImmediatePropagation()
      closePop()
    }
  },
  true,
)
document.addEventListener('click', (e) => {
  const button = e.target.closest('[data-do]')
  if (button) {
    if (button.closest('.quickFinish')) dlg.close()
    if (!dlg.contains(button)) anchor = button.getBoundingClientRect()
    run(button.dataset.do)
    anchor = null
  }
})
document.addEventListener('keydown', (e) => {
  if (!dlg.open && (e.ctrlKey || e.metaKey) && e.code === 'KeyK' && $('#librarySearch')) {
    e.preventDefault()
    $('#librarySearch').focus()
    $('#librarySearch').select()
    return
  }
  if (page !== 'editor' && (e.ctrlKey || e.metaKey) && e.code === 'KeyZ' &&
    (e.target.dataset?.pick || !/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) && !e.target.isContentEditable &&
    (boardShown() ? undoBoardView(e.shiftKey) || !e.shiftKey && libraryGroups.undo() :
      e.shiftKey ? libraryPresentation.undoOrder(true) : libraryGroups.undo() || libraryPresentation.undoOrder())) return e.preventDefault()
  if (gesture || drag || angleDrag || dlg.open || e.isComposing || e.target.isContentEditable || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName) || page !== 'editor')
    return
  if (e.key === 'Backspace' || e.key === 'Delete') {
    if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || e.defaultPrevented) return
    e.preventDefault()
    if (e.repeat || pop || !frameBox || !selected || !current() || current().hidden) return
    return run(selected === 'object' ? 'delete' : 'remove:' + selected)
  }
  if (!e.ctrlKey && !e.metaKey && !e.altKey && !e.repeat && ['KeyG','KeyR','KeyS'].includes(e.code)) {
    e.preventDefault()
    return run(e.code === 'KeyG' ? 'tool:move' : e.code === 'KeyS' ? 'tool:scale' : 'tool:rotate')
  }
  if (e.key === 'Escape' && $('main').classList.contains('full')) run('full')
  if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
    e.preventDefault()
    const f = frames()[frames().indexOf(cur) + (e.key === 'ArrowLeft' ? -1 : 1)]
    if (f) {
      selectFrame(f)
    }
  }
  if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ') {
    e.preventDefault()
    run(e.shiftKey ? 'redo' : 'undo')
  }
})
// Authored HDR maps are lighting resources, not material frames. Scrubbing their
// numeric control should never rebuild hundreds of thousands of cube texels per pixel of motion.
const commitWorldMap=new Set(['worldContrast','worldColor','panelPower','panelWidth','panelAzimuth','panelHeight','panelColor','edgePower','edgeWidth','edgeAzimuth','edgeHeight','edgeColor'])
let sliderFloor = null
document.addEventListener('input', (e) => {
  const el = e.target,
    k = el.dataset.bind
  if (updateLabelInput(el,current())) return
  if (el.id === 'idea') {
    ideaRevision++
    cur.idea = el.value
    if (e.detail === 'suggested') saveLater() // not an edit of the person: Undo of a group action stays
    else markDirty()
    const button = $('#panel [data-do=shootNow]')
    if (button) button.disabled = !modelCanGenerate() || !!cur.rendering
  }
  if (!k) return
  if (!el.value) return
  if(el.dataset.target==='cam' && commitWorldMap.has(k) && el.dataset.worldCommit!=='1'){
    if(el.type==='range')syncAmount(el,el.valueAsNumber)
    el.dataset.worldPending='1';return
  }
  litPart = null
  markDirty()
  if (!el.dataset.dirty) {
    record()
    el.dataset.dirty = 'true'
    sliderFloor = null
  }
  const target =
    el.dataset.target === 'overlay' ? cur.s.overlay : el.dataset.target === 'cam' ? cur.s : current()
  if (target && target === current()) sliderFloor ??= holdFloor(cur.s)
  // The parts of an opening object find the floor from where they are now.
  if (!/^(fold|pull|part\d)$/.test(k)) sliderFloor?.reset()
  if (k === 'ground' && target === cur.s) useGroundColor(target)
  if (el.type === 'range') {
    if (k === 'ribScale') target.repeatMap=ribDensityFromUI(el.valueAsNumber)
    else if (k === 'shadowSharpness') target.softness = 100 - el.valueAsNumber
    else if (k === 'fold') {
      if (!el.dataset.whole) el.dataset.whole = inFrame(cur.s, itemBox(target)) ? 'yes' : 'no'
      setFold(cur.s, target, el.valueAsNumber)
      if (openingOf(target).sheet) syncAmount($('[data-bind=pull]'), pulled(target))
    } else if (k === 'pull') {
      if (!el.dataset.whole) el.dataset.whole = inFrame(cur.s, itemBox(target)) ? 'yes' : 'no'
      setPull(cur.s, target, el.valueAsNumber)
      syncAmount($('[data-bind=fold]'), foldAngle(target))
    } else if (/^part\d$/.test(k)) {
      if (!el.dataset.whole) el.dataset.whole = inFrame(cur.s, itemBox(target)) ? 'yes' : 'no'
      setParts(cur.s, target, [[+k.slice(4), el.valueAsNumber]])
    } else if (['paper','sheets','twist'].includes(k)) {
      if (!el.dataset.whole) el.dataset.whole = inFrame(cur.s, itemBox(target)) ? 'yes' : 'no'
      target[k] = el.valueAsNumber
    } else if (el.dataset.target === 'cap') setCap(target,k,el.valueAsNumber)
    else if (k === 'metal' && target === current()) setMetal(target,el.valueAsNumber)
    else target[k] = el.valueAsNumber
    document.querySelectorAll('[type=range][data-bind]').forEach(input => {
      if (input.dataset.bind === k && input.dataset.target === el.dataset.target) syncAmount(input, el.valueAsNumber)
    })
  } else {
    if(target===current() && k==='color')setMaterialColor(target,k,el.value)
    else target[k] = el.value
  }
  sliderFloor?.apply()
  motionDraw()
})
document.addEventListener('change', (e) => {
  if (e.target.dataset.bind) {
    const el = e.target
    if(el.dataset.worldPending){
      delete el.dataset.worldPending;el.dataset.worldCommit='1'
      el.dispatchEvent(new Event('input',{bubbles:true}));delete el.dataset.worldCommit
    }
    delete el.dataset.dirty
    // A stack that was whole in the frame stays whole when it grows or twists.
    if (el.dataset.whole === 'yes') {
      const {zoom} = cur.s
      showWhole(cur.s, [current()], false)
      if (cur.s.zoom !== zoom) { context(); draw() }
    }
    delete el.dataset.whole
    if(['catalogSize','sheets','fold','pull'].includes(el.dataset.bind) || /^part\d$/.test(el.dataset.bind))inspector()
    if (el.type === 'color') redraw()
    else updateFramePreview()
  }
})
$('#upload').onchange = e => {
  loadArtwork(e.target.files[0], e.target.dataset.role)
  e.target.value = ''
}
async function loadArtwork(file, role, hit) {
  const owner = cur, target = hit ? cur.s.items[hit.index] : current()
  if (!file) return
  if (!target && !['overlay', 'background'].includes(role)) return toast(tr('app.addAnObjectFirst'))
  dlg.close()
  try {
    const svg = await importFormat(file) === 'SVG'
    if (!svg && !['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 12e6)
      return toast(tr('app.chooseAPngJpgOr'))
    const img = await (svg ? decodeArtwork(file, 'SVG') : createImageBitmap(file))
    if (owner !== cur || page !== 'editor' || target !== (hit ? cur.s.items[hit.index] : current())) {
      img.close()
      return
    }
    if (role === 'background') {
      bgTab = ''
      const id = bgNames.length
      bgNames.push(english('app.myBackground',{n:id - 6}))
      customImages.set(id, img)
      return change((s) => {
        s.mode = 'photo'
        s.bg = id
      })
    }
    const id = '\u0000asset' + uploads.size
    img.filename = file.name
    uploads.set(id, img)
    if (role === 'bodySticker' || hit?.slot === 5) return addBodySticker(target, id, hit?.uv)
    if (role === 'overlay')
      return change((s) => (s.overlay = { source: id, opacity: 65, blend: 'source-over' }))
    if (hit) {
      obj = hit.index
      part = 0
    }
    pop = ''
    addPrint(id, role.split(':')[1], hit?.slot === 0 ? hit.uv : null, hit?.anchor)
  } catch (error) {
    toast(error.name === 'Error' ? error.message : tr('app.couldNotReadTheImage'))
  }
}
