// Old projects use numeric built-in indexes. Saved packs have stable ids across cases.
const userStyles = []
const styleOf = id => typeof id === 'string' ? userStyles.find(pack => pack.id === id) : photoStyles[id]
const selectedStyle = () => styleOf(brief ? brief.photoStyle : cur.photoStyle ?? project.photoStyle)
const activeRefs = () => [...(selectedStyle()?.refs || []), ...(project.refs || []).filter(r => !cur.skipRefs?.includes(r.id))]
const photoLimit = style => style?.key ? 2 : 4
const hasShootInput = () => !!selectedStyle() || !!activeRefs().length || !!cur.idea.trim()
const refImage = r => '<img alt="" src="data:image/jpeg;base64,'+r.jpeg+'">'
function stylePicker(compact=false) {
  const style=selectedStyle()
  const tile = (pack,i) => btn('photoStyle:'+(pack.id || i),
    '<span>'+(pack.key ? '<img alt="" src="assets/style-'+pack.key+'.jpg">' : refImage(pack.refs[0]))+'</span>'+esc(pack.key ? builtInName(pack.title) : pack.title),
    'pack'+(style===pack?' on':'')).replace('<button','<button aria-pressed="'+(style===pack)+'"')
  const create=btn('styleNew',icon('Plus',13)+tr('shoot.createStyle'),'accent')
  return '<div class="stylePicker">'+(compact?create:title(tr('shoot.photoStyle'),create))+
    '<div class="stylePacks">'+userStyles.map(tile).join('')+photoStyles.map(tile).join('')+'</div>'+
    (style ? spread('<strong class="clip">'+esc(style.key ? builtInName(style.title) : style.title)+'</strong>',btn('photoStyle:-1',tr('shoot.remove'),'muted'))+
      (style.key ? '' :
        '<details class="packExamples">'+disclosure('Image',tr('shoot.references'),style.refs.length)+'<div>'+style.refs.map(refImage).join('')+'</div>'+
        btn('styleDelete',tr('shoot.deleteStyleFromLibrary'),'muted')+'</details>') : '') +
    (!brief && cur.photoStyle!=null && styleOf(project.photoStyle) && cur.photoStyle!==project.photoStyle ?
      btn('photoStyle:-2',tr('shoot.restoreCaseStyle'),'muted'):'')+'</div>'
}
function createStyleForm(d) {
  return '<div class="refBox newStyle">'+title(tr('shoot.newStyle'),ico('styleCancel','X',tr('shoot.cancelNewStyle')))+
    '<input id="styleName" aria-label="'+tr('shoot.styleName')+'" placeholder="'+tr('shoot.forExampleWarmFilm')+'" maxlength="48" value="'+esc(d.title)+'">'+
    '<div class="refStrip">'+d.refs.map((ref,i)=>'<div>'+refImage(ref)+ico('styleDrop:'+i,'X',tr('shoot.remove2',{name:ref.name}))+'</div>').join('')+
    (d.refs.length<4 ? btn('refAdd',icon('Plus',16)+(d.refs.length?'':tr('shoot.choosePhotos')),'refAdd'):'')+'</div>'+
    '<small>'+tr('shoot.upTo4PhotosThe')+'</small>'+
    btn('styleSave',tr('shoot.saveAndSelect'),'primary','',!d.refs.length || !d.title.trim())+'</div>'
}
function referenceStrip(owner) {
  const d = (brief || cur).styleDraft
  if (d) return createStyleForm(d)
  const refs = owner.refs || []
  const style = selectedStyle()
  const limit = photoLimit(style) - (style?.refs?.length || 0)
  const draft = owner === brief
  const tile = (ref, i) => {
    const chosen = draft || !cur.skipRefs?.includes(ref.id)
    const image = '<img alt="" src="data:image/jpeg;base64,' + ref.jpeg + '">'
    const pick = draft ? image : btn('refPick:' + i, image + '<b>' + icon('Check', 12) + '</b>',
      chosen ? 'chosen' : '', (chosen ? tr('shoot.excludeFromFrame')+' · ' : tr('shoot.useInFrame')+' · ') + ref.name)
      .replace('<button', '<button aria-pressed="' + chosen + '"')
    return '<div>' + pick + ico('refDelete:' + i, 'X', tr('shoot.removeFromCase')+' · ' + ref.name) + '</div>'
  }
  const count=(draft ? refs.length : refs.filter(r=>!cur.skipRefs?.includes(r.id)).length) + ' / '+limit
  const photos='<div class="refStrip">' + refs.map(tile).join('') +
    (refs.length < 4 ? btn('refAdd', icon('Plus', 18) + (refs.length ? '' : tr('shoot.addPhoto')), 'refAdd') : '') +
    '</div><small>' + (draft ? tr('shoot.thesePhotosWillBeAvailable') :
      refs.length ? tr('shoot.selectPhotosForThisFrame') : tr('shoot.dropAPhotoOrPaste')) + '</small>'
  if (draft) return '<div class="refBox">'+stylePicker()+title(tr('shoot.yourPhotos'),'<small>'+count+'</small>')+photos+'</div>'
  const styleName=style ? (style.key?builtInName(style.title):style.title) : tr('inspector.noStyle')
  return '<div class="refBox">'+groupHeader('shootStyles',tr('shoot.photoStyle'),'Sparkles',styleName)+
    section(stylePicker(true))+'</details>'+groupHeader('shootPhotos',tr('shoot.yourPhotos'),'Image',count)+
    section(photos)+'</details></div>'
}
function refreshRefs(owner) {
  if (owner === brief) return refreshCase()
  if (owner === project && !brief && page === 'editor' && panel === 'shoot') inspector()
}
async function addRefs(files) {
  const scope = brief || cur, style = scope.styleDraft
  const owner = style || brief || project
  const photos = [...files]
  if (!photos.length) return
  if (photos.length + (owner.refs?.length || 0) > 4) return toast(tr('shoot.aCaseCanHaveUp'))
  if (photos.some(f => !/^image\/(png|jpeg|webp)$/.test(f.type) || f.size > 25e6))
    return toast(tr('shoot.chooseAPngJpgOr'))
  try {
    const refs = []
    for (const file of photos) {
      const { name, frames } = await snapshots(file)
      refs.push({ id: crypto.randomUUID(), name, jpeg: frames[0] })
    }
    if (scope !== (brief || cur) || owner !== (scope.styleDraft || brief || project)) return toast(tr('shoot.theCaseHasChangedAdd'))
    if (refs.length + (owner.refs?.length || 0) > 4) return toast(tr('shoot.theCaseAlreadyHasReferences'))
    ;(owner.refs ??= []).push(...refs)
    markDirty()
    refreshRefs(brief || project)
  } catch {
    toast(tr('shoot.couldNotReadThePhoto'))
  }
}
$('#referenceFiles').onchange = e => {
  addRefs(e.target.files)
  e.target.value = ''
}
for (const event of ['dragover', 'dragleave', 'drop']) document.addEventListener(event, e => {
  const zone = e.target.closest('.refBox')
  if (!zone || !e.dataTransfer.types.includes('Files')) return
  zone.classList.toggle('dragging', event === 'dragover')
  if (event === 'drop' && [...e.dataTransfer.files].some(f => !/^image\/(png|jpeg|webp)$/.test(f.type))) return
  e.preventDefault()
  if (event === 'drop') addRefs(e.dataTransfer.files)
})
document.addEventListener('paste', e => {
  if (dlg.open || e.defaultPrevented || !e.clipboardData.files.length || e.target.closest?.('#chat,input,textarea,[contenteditable]')) return
  if (!(page === 'editor' ? e.target.closest?.('.refBox') : $('.refBox'))) return
  if ([...e.clipboardData.files].some(f => !/^image\/(png|jpeg|webp)$/.test(f.type))) return
  e.preventDefault()
  addRefs(e.clipboardData.files)
})

function shootKey({ name, ownName, autoName, treatment, takeOff, overlay, oldLeaves, oldShadow, style, prompt, original, ...scene }) {
  return JSON.stringify(scene, (k,v) => k === "backLabelDraft" || k === "backLabelOpen" || k === "styleDraft" ? undefined : v)
}
// Keys saved before the marks of a name were left out of them. Runs once, when a project opens.
function upgradeShootKey(s) {
  const key = s.treatment?.key
  if (!key?.includes('"ownName":') && !key?.includes('"autoName":')) return
  const { ownName, autoName, ...scene } = JSON.parse(key)
  s.treatment.key = JSON.stringify(scene)
}
// A frame can be renamed while its picture is made: the picture still fits and takes the new name.
const unnamedState = ({ name, ownName, autoName, ...s }) => JSON.stringify(s)
function takeName(s, from) {
  for (const k of ['name', 'ownName', 'autoName']) if (k in from) s[k] = from[k]; else delete s[k]
}
function sameComposition(a, b) {
  return !!a && !!b && a.oldLeaves === b.oldLeaves && shootKey(a) === shootKey(b) && JSON.stringify(a.overlay) === JSON.stringify(b.overlay)
}
function activeTreatment(s) {
  return s.treatment && !s.treatment.off && uploads.has(s.treatment.id) && s.treatment.key === shootKey(s) ? s.treatment : null
}
// The canvas shows either the 3D scene or a generation. The choice is part of the scene, so the
// case grid, export, undo and saving all follow it. While 3D is on, the scene keeps a link to
// its generation: an entire frame in treatment, a background in takeOff.
const isPicture = v => !!v.shoot && (!!v.s.treatment || v.s.mode === 'generate')
const showsGeneration = s => s.treatment ? !!activeTreatment(s) : s.mode === 'generate'
function showScene(s) {
  const shown = activeTreatment(s)
  if (s.treatment) s.treatment.off = true
  if (!shown && s.mode === 'generate') {
    s.takeOff = {bg:s.bg ?? s.opaqueBg, prompt:s.prompt}
    Object.assign(s, s.original || {mode:'studio', bg:6, blur:0})
  }
}
function showPicture(s, v) {
  if (v.s.treatment) {
    s.treatment = {...v.s.treatment, ...(s.treatment?.id === v.s.treatment.id && s.treatment), key:shootKey(s)}
    delete s.treatment.off
  } else {
    if (s.mode !== 'generate') s.original = {mode:s.mode, bg:s.bg, blur:s.blur}
    Object.assign(s, {mode:'generate', bg:v.s.bg, prompt:v.s.prompt, blur:0})
    delete s.treatment
  }
  delete s.takeOff
}
// Index of the generation the open frame is showing or has under its 3D view.
function linkedTake() {
  const s = cur.s, id = s.treatment?.id, bg = s.mode === 'generate' ? s.bg ?? s.opaqueBg : s.takeOff?.bg
  const own = v => !!v?.shoot && (id ? v.s.treatment?.id === id : bg != null && !v.s.treatment && v.s.mode === 'generate' && v.s.bg === bg)
  if (own(cur.history[cur.picked])) return cur.picked
  const linked = cur.history.findLastIndex(own)
  return linked < 0 && cur.history[cur.picked]?.shoot ? cur.picked : linked
}
function viewSwitch() {
  if (!cur.history.some(isPicture)) return ''
  const picture = showsGeneration(cur.s)
  const side = (id, name, on) => btn('takeView:' + id, name, on ? 'on' : '').replace('<button', '<button aria-pressed="' + on + '"')
  return '<div class="seg takeView" role="group" aria-label="' + tr('shoot.canvasView') + '">' +
    side('scene', tr('shoot.view3d'), !picture) + side('picture', tr('shoot.generation'), picture) + '</div>'
}
function switchView(picture) {
  const s = cur.s
  if (showsGeneration(s) === picture) return
  if (picture) {
    const linked = cur.history[linkedTake()]
    showPicture(s, linked && isPicture(linked) ? linked :
      cur.history.findLast(v => isPicture(v) && !v.shoot.review) || cur.history.findLast(isPicture))
  } else showScene(s)
  mcpSceneMutationStamp++
  thumbnails.delete(s)
  markDirty()
  redraw()
}
// What the Generate panel held. It is saved with every generation and comes back with it.
function shootSettings() {
  return {idea:cur.idea, photoStyle:cur.photoStyle ?? null, skipRefs:[...(cur.skipRefs || [])],
    mode:cur.shootMode === 'background' ? 'background' : 'frame', count:cur.takeCount || 1, writer:writerId}
}
function useShootSettings(v) {
  ideaRevision++
  cur.idea = v.idea
  if (v.photoStyle === null) delete cur.photoStyle
  else cur.photoStyle = v.photoStyle
  cur.skipRefs = [...v.skipRefs]
  cur.shootMode = v.mode
  cur.takeCount = v.count
  writerId = v.writer
}
// A deleted style, photo or model is skipped and the rest comes back.
// Older generations kept only the request, the name of the style and the photos.
function takeSettings({s, idea = '', shoot}) {
  const now = shootSettings(), saved = shoot.settings
  const old = [...userStyles, ...photoStyles].find(style => style.title === shoot.style)
  const style = saved ? saved.photoStyle : old?.id ?? photoStyles.indexOf(old)
  if (!saved && idea === plainShootIdea) idea = ''
  if (!saved && old?.description && idea.endsWith(old.description)) idea = idea.slice(0, -old.description.length).trim()
  const known = shoot.refIds && (shoot.refIds.length || !shoot.refs?.length)
  return {
    idea:saved ? saved.idea : idea,
    photoStyle:styleOf(style) ? style : -1,
    skipRefs:known ? (project.refs || []).filter(r => !shoot.refIds.includes(r.id)).map(r => r.id) : now.skipRefs,
    mode:saved?.mode || (s.treatment ? 'frame' : s.mode === 'generate' ? 'background' : now.mode),
    count:saved?.count || now.count,
    writer:connections.some(c => c.provider === 'codex' && c.model === saved?.writer) ? saved.writer : now.writer,
  }
}
const shootNotices = new WeakMap()
function acknowledgeShoot() {
  if (shootNotices.get(cur)?.count && !shootNotices.get(cur)?.review) shootNotices.delete(cur)
}
function shootBadge(f) {
  return f.rendering ? tr('shoot.generating') : shootStatus(f)
}
function shootStatus(f) {
  if (f.rendering) return f.rendering
  const notice = shootNotices.get(f)
  if (notice?.review) return tr('shoot.checkFrame')
  if (notice?.busy) return notice.name ? tr('shoot.providerIsBusy',{name:notice.name}) : tr('shoot.chatgptIsBusy')
  if (notice?.error) return tr('shoot.errorTryAgain')
  if (notice) return tr('shoot.openVariants')+' · ' + notice.count
  return ''
}
const plainShootIdea = 'Product photography in the style of the chosen photos.'
// Sent when nothing is written or chosen. Never shown or stored.
const emptyShootIdeas = {
  frame:'Keep the same product, artwork, camera angle and composition. Only make it look better and more realistic, like a professional product photograph.',
  background:'A clean, realistic studio background that suits the product, its colors and materials. Leave the product itself untouched.',
}
const workingThumbs = new WeakMap()
let takeStripOpen = false
// Tiles are drawn once, one per animation frame, and only when they scroll into view.
const takeThumbs = new WeakMap(), takeQueue = new Set()
let takeFrame = 0
function takeThumb(v) {
  const treatment = v.s.treatment, img = treatment?.mix === 100 && !v.s.overlay && uploads.get(treatment.id)
  if (!img) return thumb(v.s)
  const c = surface(400, Math.max(1, Math.round(400 * img.height / img.width)))
  c.imageSmoothingQuality = 'high'
  c.drawImage(img, 0, 0, c.canvas.width, c.canvas.height)
  return c.canvas.toDataURL('image/jpeg', .9)
}
function takeImage(v, i) {
  return '<img alt="" ' + (takeThumbs.has(v.s) ? 'src="' + takeThumbs.get(v.s) + '"' : 'data-take="' + i + '"') + '>'
}
function drawNextTake() {
  if (!takeFrame && takeQueue.size) takeFrame = requestAnimationFrame(() => {
    takeFrame = 0
    const [img] = takeQueue
    if (!img || drag || gesture || angleDrag) return drawNextTake()
    takeQueue.delete(img)
    takeObserver.unobserve(img)
    const v = img.isConnected && cur.history[img.dataset.take]
    if (v) {
      if (!takeThumbs.has(v.s)) takeThumbs.set(v.s, takeThumb(v))
      img.src = takeThumbs.get(v.s)
      // A tile with a 3D scene in it borrows the camera of the canvas.
      if (thumbnails.has(v.s) && page === 'editor') draw()
    }
    drawNextTake()
  })
}
const takeObserver = new IntersectionObserver(entries => {
  for (const {target, isIntersecting} of entries) takeQueue[isIntersecting ? 'add' : 'delete'](target)
  drawNextTake()
})
function loadTakes(root) {
  for (const img of root.querySelectorAll('img[data-take]')) takeObserver.observe(img)
}
// A single outline follows the actual drawer height, including scroll/zoom.
customElements.define('mogup-take-surface', class extends HTMLElement {
  connectedCallback() {
    this.observer = new ResizeObserver(() => this.outline())
    this.observer.observe(this)
  }
  disconnectedCallback() { this.observer.disconnect() }
  outline() {
    const toggle = this.querySelector('.shootOpen'), path = this.querySelector('#takeSilhouette')
    if (!toggle || !path) return
    const w = this.clientWidth, h = this.clientHeight, t = toggle.offsetHeight
    if (!w || !h) return
    const p = 1.5, r = 11, j = Math.min(8, Math.max(0,w-t-r))
    const foot = w-t+p, edge = h-t
    const step = this.hasAttribute('data-open') && foot>p+2*r && edge>p+2*r
      ? `H${foot+r}Q${foot},${h-p} ${foot},${h-r-p}V${edge+j}Q${foot},${edge} ${foot-j},${edge}H${r+p}Q${p},${edge} ${p},${edge-r}`
      : `H${r+p}Q${p},${h-p} ${p},${h-p-r}`
    path.setAttribute('d', `M${p+r},${p}H${w-p-r}Q${w-p},${p} ${w-p},${p+r}V${h-p-r}Q${w-p},${h-p} ${w-p-r},${h-p}${step}V${p+r}Q${p},${p} ${p+r},${p}Z`)
  }
})
function generationSurface(toggle, drawer='', tall=false) {
  const busy = !!cur.rendering || !!window.mogupGeneration?.runningFor?.(cur)
  return '<mogup-take-surface'+(busy?' data-running':'')+(drawer?' data-open':'')+(tall?' data-tall':'')+'>'+
    '<svg class="takeContour" aria-hidden="true" focusable="false"><defs><path id="takeSilhouette"/></defs><use class="takeShape" href="#takeSilhouette"/></svg>'+
    '<span class="takeGlow" aria-hidden="true"><i class="takeHalo"></i><span class="takeRim"><i></i></span></span>'+toggle+drawer+'</mogup-take-surface>'
}
window.addEventListener('mogup-generation-activity', () => {
  const surface = document.querySelector('mogup-take-surface')
  if (surface) surface.toggleAttribute('data-running', !!cur.rendering || !!window.mogupGeneration?.runningFor?.(cur))
})
// The Sparkles icon as three separate stars, so that each one can move while a picture is generated.
const generationSparks = () => '<svg class="sparks" viewBox="0 0 20 20" aria-hidden="true">' + sparkStars + '</svg>'
function takeStrip() {
  const chosen = linkedTake()
  const takes = cur.history.map((v, i) => ({v, i})).filter(({v}) => v.shoot).reverse()
  const status = shootStatus(cur)
  const hint = noImagesReason() || status || (takes.length ? tr('shoot.generations')+' · ' + takes.length : tr('shoot.generations'))
  const toggle = btn('shootOpen', generationSparks(), 'shootOpen' + (noImagesReason() ? ' noImages' : ''))
    .replace('<button', '<button aria-label="' + tr('shoot.generations') + '" title="' + esc(hint) + '" aria-expanded="' + takeStripOpen + '"')
  if (!takeStripOpen) return '<div class="takeStripDock">' + generationSurface(toggle) + '</div>'
  const tiles = takes.map(({v, i}) => btn('galleryTake:' + i,
    takeImage(v, i) + '<span>' + esc(storedLabel(v.label)) + '</span>' + (v.shoot.review ? '<small>' + takeNote(v.shoot.check) + '</small>' : ''),
    i === chosen ? 'on' : '', v.idea).replace('<button', '<button aria-pressed="' + (i === chosen) + '"')).join('')
  return '<div class="takeStripDock">' + generationSurface(toggle,
    '<section id="takeStrip" data-motion="takes" class="' + (takes.length ? '' : 'empty') + '" aria-label="'+tr('shoot.frameVariants')+'">' +
    (cur.rendering ? '<div class="takeWorking" role="timer"><div class="takeWorkingImage">' +
      (workingThumbs.has(cur) ? '<img alt="" src="' + workingThumbs.get(cur) + '">' : '') +
      '</div><span class="takeWorkingStatus">' + esc(cur.rendering) + '</span></div>' : '') +
    (takes.length ? spread('<strong>'+tr('shoot.variants')+'</strong>',
      btn('openPortfolio', icon('Gallery', 14) + tr('export.portfolio'), 'accent')) +
      '<div class="takeStripList">' + tiles + '</div>' : '') +
    (cur.rendering ? '' : btn('shootOpen:new', icon('Sparkles', 14) + tr('shoot.generate'), 'outline')) +
    (takes.length ? spread(btn('takeOriginal:gallery', icon('Undo2', 14) + tr('shoot.source'), '',
      tr('shoot.restoreTheOriginalSceneAnd')),
      btn('compareTakes:gallery', tr('shoot.compare'), 'accent')) : '') +
    '</section>', !!takes.length) + '</div>'
}
let writerId = 'gpt-6.2-sol'
try { writerId = localStorage.getItem('mogup-writer') || writerId } catch {}
function writerSelect() {
  if (!usingCodex()) return '<small>'+esc(connections[modelIndex].name+' · '+connections[modelIndex].imageModel)+'</small>'
  const writers=connections.filter(c=>c.provider==='codex')
  const hasWriter=writers.some(c=>c.model===writerId)
  return '<label class="writer">'+tr('shoot.prompt')+'<select id="promptWriter">'+
    (hasWriter ? '' : '<option disabled selected>'+tr('shoot.isUnavailable',{writerId:esc(modelLabel(writerId))})+'</option>')+
    writers.map(c=>'<option value="'+esc(c.model)+'"'+(writerId===c.model?' selected':'')+'>'+esc(modelLabel(c.model))+'</option>').join('')+
    '</select></label><button class="roleLink" data-do="settings">GPT Image · '+esc(modelLabel(roleModel('sender')))+' '+icon('Settings',14)+'</button>'
}
let ideaRevision = 0
function resetIdea() {
  if (cur.rendering) return
  ideaRevision++
  const previous = cur.history.findLast(v => v.shoot)
  const text = cur.idea.trim()
  const suffix = photoStyles.find(style => style.title === previous?.shoot.style)?.description
  if (previous && (previous.idea === text || (suffix && previous.idea === text + ' ' + suffix))) cur.idea = ''
  // Only deselect references used for the previous take. Keep all files and new choices.
  if (previous?.shoot.style && previous.shoot.style === selectedStyle()?.title) cur.photoStyle = -1
  if (previous?.shoot.refIds?.length) {
    const skip = new Set(cur.skipRefs)
    for (const ref of project.refs || []) if (previous.shoot.refIds.includes(ref.id)) skip.add(ref.id)
    cur.skipRefs = [...skip]
  }
  shootNotices.delete(cur)
  markDirty()
  inspector()
  $('#idea').focus()
  toast(tr('shoot.theSettingsOfThePrevious'))
}

function shootPanel() {
  const s = cur.s, bg = cur.shootMode === 'background', treatment = activeTreatment(s)
  const style = selectedStyle(), refs = activeRefs().length
  const ready = modelCanGenerate()
  const count = cur.takeCount || 1
  const chosen = linkedTake()
  const choices = cur.history.map((v,i) => {
    if (!v.shoot) return ''
    const plate = !v.s.treatment && v.s.mode === 'generate'
    return btn('useTake:' + i, (plate ? '<img alt="" src="' + paperThumb(v.s.bg) + '">' : takeImage(v, i)) +
      '<span>' + esc(storedLabel(v.label)) + '</span>', 'product' + (chosen === i ? ' on' : ''), v.idea)
  }).reverse().join('')
  const mode = (id, name) => btn('shootMode:' + id, name, bg === (id === 'background') ? 'on' : '')
  const results = (treatment || s.mode === 'generate' ? section(
    treatment ? '<label class="amount">'+tr('shoot.effectStrength')+'<span><output>' + treatment.mix + '</output>%</span>' +
      '<input aria-label="'+tr('shoot.effectStrength')+'" type="range" id="mix" min="0" max="100" style="--p:' +
      treatment.mix + '%" value="' + treatment.mix + '"></label>' : '',
    btn('backTo3d', icon('Undo2', 14) + (treatment ? tr('shoot.backTo3d') : tr('shoot.restoreOriginalBackground')), 'outline'),
    btn('takeFolio', icon('Star', 14) + tr('shoot.inPortfolio'), 'outline'),
  ) : '') + (choices ? section(
    title(tr('shoot.variants'), btn('compareTakes', tr('shoot.compare'), 'accent')),
    '<div class="takeGrid">' + choices + '</div>',
  ) : '')
  return (shootNotices.get(cur)?.review ? '<p class="shootNotice" role="status">'+esc(shootNotices.get(cur).review)+'</p>' : '') +
    (shootNotices.get(cur)?.error ? '<p role="alert" class="shootError">' + esc(shootNotices.get(cur).error) + '</p>' : '') +
    section(
    '<div class="seg">' + mode('frame', tr('shoot.entireFrame')) + mode('background', tr('shoot.backgroundOnly')) + '</div>',
    '<div class="shootIdea">' + spread('<label for="idea">'+tr('shoot.frameIdea')+'</label>',
      btn('suggest', icon('WandSparkles', 14) + (suggestingIdea ? tr('shoot.analyzing') : tr('shoot.suggest')), 'muted', '', suggestingIdea)) +
      '<textarea id="idea" maxlength="1500" placeholder="' +
      (style || refs ? tr('shoot.addToTheStyle') : tr('shoot.forExampleMorningLightOn')) + '">' + esc(cur.idea) + '</textarea>' +
      spread(btn('resetIdea', icon('RotateCcw', 13) + tr('shoot.resetSettings'), 'muted', '', !!cur.rendering),
        btn('ideaVoice', $('#voice svg')?.outerHTML || tr('shoot.dictation'), 'ico', tr('shoot.dictateFrameIdea'))) + '</div>',
    title(tr('shoot.variants2'),
      '<div class="seg takeCount" aria-label="'+tr('shoot.numberOfVariants')+'">' + [1,2,3].map(n =>
        btn('takeCount:' + n, n, count === n ? 'on' : '', tr('shoot.variants2')+' · ' + n)).join('') + '</div>'),
    referenceStrip(project),
    ready ? writerSelect() : '',
    ready ? '' :
      btn('shootConnect', icon('Sparkles', 15) + (services.codex==='ready'?tr('shoot.switchToChatgpt'):tr('shoot.connectChatgpt')), 'outline') +
      (noImagesReason() ? '' : '<small>'+tr('shoot.generationIsAvailableThroughCodex')+'</small>'),
  ) + results + (!ready && bg ? section(btn('generate', tr('shoot.demoTry3Backgrounds'), 'outline')) : '') +
  (cur.generated?.length || cur.choices?.length ? section(generatedChoices()) : '') +
  (cur.rendering ? '<div class="block shootSubmit">' +
      '<div class="shootProgress" role="timer">' + cur.rendering + '</div>' +
      '<small role="status">'+tr('shoot.doNotCloseMogupWhile')+'</small></div>' :
    shooting || shootNotices.get(cur)?.busy ? '<div class="block shootSubmit" role="status">'+(usingCodex() || !ready ? tr('shoot.chatgptIsBusyYourIdea') : tr('shoot.providerIsBusyYourIdea',{name:esc(connections[modelIndex].name)}))+'</div>' :
    refs > photoLimit(style) ? '<div class="block shootSubmit" role="status">'+tr('shoot.deselectTheExtraPhotosOr')+'</div>' :
    cur.styleDraft ? '' :
    noImagesReason() ? '<div class="block shootSubmit"><small>'+esc(noImagesReason())+'</small>' +
      btn('shootNow', icon('Sparkles', 15) + (bg ? tr('shoot.createBackground') : tr('shoot.processFrame')), 'primary big', '', true) + '</div>' :
    ready ? '<div class="block shootSubmit"><small>'+(usingCodex() ? tr('shoot.aFewMinutesUsesYour') :
      connections[modelIndex].paid ? tr('shoot.paidByYourKey',{name:esc(connections[modelIndex].name)}) : tr('shoot.usesYourPlan',{name:esc(connections[modelIndex].name)}))+'</small>' +
      btn('shootNow', icon('Sparkles', 15) + (shootNotices.get(cur)?.error ? tr('haven.tryAgain') : bg ? tr('shoot.createBackground') : tr('shoot.processFrame')) + (count > 1 ? ' · ' + count : ''),
        'primary big') + '</div>' : '')
}

const hasArtwork = scene => scene.items.some(o => !o.hidden && (layerKeys(o).length || o.pages || o.backLabel?.text))
// The blank frame is what an answer is compared with, and all that a background or Dot gets.
// printed: the frame with the artwork, for the model that draws the whole picture.
function frameGuide(scene,bg,printed=false) {
  const w=Math.max(1,Math.round(1280*scene.w/Math.max(scene.w,scene.h)))
  const blank=copy(scene)
  const artwork=!printed && hasArtwork(blank)
  for (const o of printed ? [] : blank.items) {
    if (o.hidden) continue
    for (const k of layerKeys(o)) {
      delete o[k]
      if (k.startsWith('print')) delete o.layers[k]
    }
    delete o.pages
    delete o.backLabel
  }
  function shot(s,transparent) {
    const canvas=document.createElement('canvas')
    paint(s,canvas,w,transparent,true)
    return canvas
  }
  const canvas=shot(blank,bg)
  const h=canvas.height,c=canvas.getContext('2d')
  if (bg) {
    c.globalCompositeOperation='source-in'
    c.fillStyle='#858585'
    c.fillRect(0,0,w,h)
  }
  c.globalCompositeOperation='destination-over'
  c.fillStyle='#f4f4f4'
  c.fillRect(0,0,w,h)
  const jpeg=canvas.toDataURL('image/jpeg',.94).split(',')[1]
  // The silhouette goes last: the request reads the projection of the complete scene after it.
  const opaque=!bg && !printed && blank.items.some(o=>o.glass && !o.hidden) &&
    shot({...blank,items:blank.items.map(o=>o.glass ? {...o,hidden:true} : o)},true)
  const silhouette=!bg && !printed && shot(blank,true)
  requireGraphics()
  if (bg || printed) return {jpeg,canvas}
  const whole=artwork ? copy(scene) : null
  return {jpeg,silhouette,opaque,reference:canvas,artwork:whole,
    withPrint() {
      try {
        const frame=shot(whole,false)
        requireGraphics()
        return frame
      } finally {
        if (page==='editor') draw()
      }
    },
    relight() {
      const relit=shot({...blank,look:blank.look==='beam' ? 'window' : 'beam',hdri:undefined},false)
      requireGraphics()
      return relit
    }}
}

// Render once per output size from the request snapshot, when a picture has to be compared or completed.
function projectedInk(scene,w) {
  const ink=document.createElement('canvas')
  // Small photos already get a downsampling pass in restoreArtwork. On
  // large ones, sample all three passes on the same subpixel grid instead.
  const supersample=Math.max(scene.w,scene.h)>2048
  paint(scene,ink,w,true,true,false,supersample)
  const h=ink.height,ctx=ink.getContext('2d'),pixels=ctx.getImageData(0,0,w,h)
  function proof(color) {
    const items=scene.items.map(o=>({...o,proofInk:color}))
    paint({...scene,items},ink,w,true,true,false,supersample)
    return ctx.getImageData(0,0,w,h).data
  }
  const dark=proof('#000'),light=proof('#fff')
  requireGraphics()
  for (let i=0;i<dark.length;i+=4) {
    const diff=Math.max(light[i]-dark[i],light[i+1]-dark[i+1],light[i+2]-dark[i+2])
    pixels.data[i+3]=Math.min(pixels.data[i+3],Math.max(0,diff-6)*2.5)
  }
  ctx.putImageData(pixels,0,0)
  return ink
}

function artworkInk(guide) {
  const scene=guide.artwork,width=Math.max(1,Math.round(3000*scene.w/Math.max(scene.w,scene.h)))
  if (guide.ink?.width!==width) {
    try {
      guide.ink=projectedInk(scene,width)
    } finally {
      // Filament also owns the camera and picking models of the currently open frame.
      if (page==='editor') draw()
    }
  }
  return guide.ink
}

// A label on the back or a print behind another object is not in the picture: then there is nothing to keep in it.
function printVisible(guide) {
  if (!guide.artwork) return false
  const ink=artworkInk(guide),w=640,h=Math.max(1,Math.round(w*ink.height/ink.width)),c=surface(w,h)
  c.drawImage(ink,0,0,w,h)
  const {data}=c.getImageData(0,0,w,h)
  for(let i=3;i<data.length;i+=4) if (data[i]>12) return true
  return false
}

// The pixels of a small place as one vector.
const vectors={
  dot(a,b) { let sum=0; for(let i=0;i<a.length;i++) sum+=a[i]*b[i]; return sum },
  without(v,axes) {
    for(const axis of axes) {
      const n=vectors.dot(v,axis)
      for(let i=0;i<v.length;i++) v[i]-=n*axis[i]
    }
    return v
  },
  // Adds a direction to leave out: an even light, a slope of it, our own frame.
  add(axes,v) {
    const length=Math.sqrt(vectors.dot(vectors.without(v,axes),v))
    return length>.5*Math.sqrt(v.length) ? [...axes,v.map(n=>n/length)] : axes
  }
}

// The image model drew the print itself. The real one may cover it only where every part
// of the drawn one lies at the same place, so compare them part by part, whatever the light.
// Measured on six products: the same print gives .83 and more, a moved, turned or resized one .69 at most.
// A pale print may be too weak for the large parts and still clear in the small windows, so any of them can tell.
// share: do not compare, tell what part of the print's own place has any detail in the image, NaN when
// the print is too thin or too close to the colour under it to tell.
function printInPlace(image,{silhouette,reference,drawn,withPrint},share=false) {
  const ratio=silhouette.width/silhouette.height
  const w=Math.max(1,Math.round(640*Math.min(1,ratio))),h=Math.max(1,Math.round(w/ratio))
  function scaled(src) {
    const c=surface(w,h)
    c.imageSmoothingQuality='high'
    c.drawImage(src,0,0,w,h)
    return c.getImageData(0,0,w,h).data
  }
  const mask=scaled(silhouette),rgb=scaled(image),source=scaled(reference),ink=scaled(drawn)
  const near=new Uint8Array(w*h),r=3
  let left=w,right=0,top=h,bottom=0
  for(let y=r;y<h-r;y++) for(let x=r;x<w-r;x++) {
    if (ink[4*(y*w+x)+3]<=76) continue
    left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y)
    for(let b=-r;b<=r;b++) for(let a=-r;a<=r;a++) {
      const k=(y+b)*w+x+a
      if (mask[4*k+3]>12) near[k]=1
    }
  }
  if (left>right) return share ? NaN : false
  // A flat surface of the mean colour under the print leaves the old highlights out.
  const flat=[0,0,0]
  let count=0
  for(let k=0;k<near.length;k++) if (near[k]) {
    count++
    for(let j=0;j<3;j++) flat[j]+=source[4*k+j]
  }
  if (share) return detailInPlace(w,h,{mask,rgb,ink,flat:flat.map(n=>n/count)},true)
  // A glint, a shadow or glaze on the print is in our own frame too, a flat surface has none. So a place unlike
  // the flat one is compared once more with what the print alone changes in our frame. The picture has to show a part
  // of it: an even place is like any print. A faint one is too close to grain to compare its shape, so it is enough
  // that its pattern is there and nothing stronger. NaN when it cannot be seen in our frame and nothing else is there.
  let sent
  function asSent(at,shifts,likeness) {
    sent??=scaled(withPrint())
    const {dot,without,add}=vectors,read=f=>{ const v=new Float64Array(at.length); for(let i=0;i<v.length;i++) v[i]=f(at[i]); return v }
    const light=[()=>1,k=>k%w-left,k=>Math.floor(k/w)-top].reduce((axes,f)=>add(axes,read(f)),[])
    const {j,axes,print,strength}=[0,1,2].map(j=>{
      const axes=add(light,read(k=>source[4*k+j])),print=without(read(k=>sent[4*k+j]-source[4*k+j]),axes)
      return {j,axes,print,strength:Math.sqrt(dot(print,print))}
    }).reduce((a,b)=>b.strength>a.strength ? b : a)
    const level=Math.sqrt(at.length),place=shift=>without(read(k=>rgb[4*(k+shift)+j]),axes),size=v=>Math.sqrt(dot(v,v))
    if (strength<.5*level) return size(place(0))<2*level && NaN
    const total=data=>at.reduce((sum,k)=>sum+data[4*k+j],0),faint=strength<2*level
    const part=.35*Math.min(1,total(rgb)/Math.max(1,total(sent)))
    return shifts.some(shift=>{
      const drawn=place(shift),found=size(drawn),match=dot(drawn,print)
      return faint ? found<2*level && match>=part*strength*strength :
        found>=Math.max(level,part*strength) && match>=likeness*strength*found
    })
  }
  left-=r;top-=r
  const width=right+r+1-left,height=bottom+r+1-top
  const columns=Math.max(2,Math.round(width/64)),rows=Math.max(2,Math.round(height/64))
  let compared=0
  for(let row=0;row<rows;row++) for(let column=0;column<columns;column++) {
    const parts=[[],[],[]],seen=[[],[],[]],at=[]
    for(let y=top+Math.floor(height*row/rows);y<top+Math.floor(height*(row+1)/rows);y++)
      for(let x=left+Math.floor(width*column/columns);x<left+Math.floor(width*(column+1)/columns);x++) {
        const k=y*w+x,a=ink[4*k+3]/255
        if (!near[k]) continue
        at.push(k)
        for(let j=0;j<3;j++) {
          parts[j].push(ink[4*k+j]*a+flat[j]/count*(1-a))
          seen[j].push(rgb[4*k+j])
        }
      }
    if (parts[0].length<60) continue
    const spread=v=>{
      const mean=v.reduce((a,b)=>a+b,0)/v.length,d=v.map(n=>n-mean)
      return {d,size:Math.sqrt(d.reduce((a,n)=>a+n*n,0))}
    }
    const expected=parts.map(spread),j=[0,1,2].reduce((a,b)=>expected[b].size>expected[a].size ? b : a)
    // A part without a contour of its own says nothing about the place.
    if (expected[j].size/Math.sqrt(parts[j].length)<12) continue
    const actual=spread(seen[j])
    const same=expected[j].d.reduce((a,n,i)=>a+n*actual.d[i],0)>=.76*expected[j].size*actual.size
    const fits=actual.size>0 && (same || asSent(at,[0],.76))
    if (fits===false) return false
    if (fits===true) compared++
  }
  const seen=new Uint8Array(w*h),detail=detailInPlace(w,h,{mask,rgb,ink,flat:flat.map(n=>n/count),asSent},false,seen)
  if (detail===false) return false
  // Where no large part could tell, the small windows are all there is: they go over the whole print.
  const small=smallPrintInPlace(image,{silhouette,reference,drawn,withPrint},{w,h,seen:compared ? seen : new Uint8Array(w*h),ink})
  return small!==false && (compared>0 || detail===true || small===true)
}

// A star filled in or a letter lost hardly changes a large part, so go over the print once more
// in small windows. Each may lie a pixel aside, and an even slope of light across it is left out.
// Measured on nine products: the same print gives .83 and more, a lost detail .35 at most.
// share: the part of the windows with a third of the expected detail, whatever is drawn there; NaN when there is nothing to go by.
// seen: gets the pixels of the windows that were compared, the rest is too small or too pale for this size.
// Without share: whether all the windows match, NaN when there was none to compare.
function detailInPlace(w,h,{mask,rgb,ink,flat,asSent},share=false,seen=null) {
  let windows=0,filled=0
  const size=16,step=8,at=new Int32Array(size*size),across=new Float64Array(size*size),down=new Float64Array(size*size)
  const detail=[0,1,2].map(()=>new Float64Array(size*size)),drawn=new Float64Array(size*size)
  for(let top=1;top+size<h;top+=step) for(let left=1;left+size<w;left+=step) {
    let inked=0,n=0,mx=0,my=0
    for(let y=top;y<top+size;y++) for(let x=left;x<left+size;x++) {
      const k=y*w+x
      if (ink[4*k+3]>76) inked++
      if (mask[4*k+3]<=12) continue
      at[n]=k;across[n]=x;down[n++]=y;mx+=x;my+=y
    }
    if (inked<16 || n<size*size/2) continue
    let xx=0,xy=0,yy=0
    for(let i=0;i<n;i++) {
      const x=across[i]-=mx/n,y=down[i]-=my/n
      xx+=x*x;xy+=x*y;yy+=y*y
    }
    const det=xx*yy-xy*xy
    // Leaves the detail in v and returns its strength.
    function level(v) {
      let mean=0,x=0,y=0,sum=0
      for(let i=0;i<n;i++) { mean+=v[i]/n;x+=v[i]*across[i];y+=v[i]*down[i] }
      const a=(x*yy-y*xy)/det,b=(y*xx-x*xy)/det
      for(let i=0;i<n;i++) { v[i]-=mean+a*across[i]+b*down[i];sum+=v[i]*v[i] }
      return Math.sqrt(sum)
    }
    const strengths=detail.map((v,j)=>{
      for(let i=0;i<n;i++) v[i]=flat[j]+(ink[4*at[i]+j]-flat[j])*ink[4*at[i]+3]/255
      return level(v)
    })
    const j=strengths.indexOf(Math.max(...strengths)),expected=detail[j]
    // An even patch, or a print close to the colour under it, has no detail to look for.
    if (strengths[j]/Math.sqrt(n)<20) continue
    if (share) {
      windows++
      for(let i=0;i<n;i++) drawn[i]=rgb[4*at[i]+j]
      if (level(drawn)>=.35*strengths[j]) filled++
      continue
    }
    const shifts=[0,1,-1,w,-w,w+1,w-1,1-w,-w-1],same=shifts.some(shift=>{
      for(let i=0;i<n;i++) drawn[i]=rgb[4*(at[i]+shift)+j]
      const strength=level(drawn)
      let match=0
      for(let i=0;i<n;i++) match+=expected[i]*drawn[i]
      return strength>0 && match>=.65*strengths[j]*strength
    })
    if (!same) {
      const fits=asSent(at.slice(0,n),shifts,.65)
      if (fits===false) return false
      if (fits===true) windows++
      // Only our own frame has it like this, so the small windows look here again.
      continue
    }
    windows++
    // A quarter of the window counts only by its own detail: a large mark must not answer for the small line beside it.
    if (seen) for(let part=0;part<4;part++) {
      const own=[]
      for(let i=0;i<n;i++) if ((at[i]%w>=left+step)+2*(Math.floor(at[i]/w)>=top+step)===part) own.push(i)
      const mean=own.reduce((a,i)=>a+expected[i],0)/own.length
      if (own.reduce((a,i)=>a+(expected[i]-mean)**2,0)>=26**2*own.length) for(const i of own) seen[at[i]]=1
    }
  }
  return share ? filled/windows : windows ? true : NaN
}

// Small lettering and a pale print say nothing at the size above, so whatever was not compared there is compared
// once more with our own frame with the print, at the size the model was sent. Both are softened alike first: the edges
// of small letters differ in every drawing. The light may change too, so the print is also compared without our blank frame.
// Measured on 40 scenes: our own frame, stretched or tinted too, gives .88 and more, a small line the model kept .90,
// one with wrong letters .81, a missing one nothing. Letters that look alike at this size can still pass.
// NaN when there was nothing left to compare.
function smallPrintInPlace(image,{silhouette,reference,drawn,withPrint},{w:sw,h:sh,seen,ink:small}) {
  const w=Math.min(silhouette.width,image.width),h=Math.max(1,Math.round(w*silhouette.height/silhouette.width))
  const size=8,reach=3,[b0,b1,b2,b3,b4]=[0,1,2,3,4].map((n,i,all)=>Math.exp(-n*n/2)/all.reduce((sum,m)=>sum+Math.exp(-m*m/2)*(m ? 2 : 1),0))
  // Reading a whole picture is slow, so take only the place of the print that is still to be compared.
  let x0=sw,x1=-1,y0=sh,y1=-1
  for(let k=0;k<sw*sh;k++) if (small[4*k+3] && !seen[k]) {
    const x=k%sw,y=Math.floor(k/sw)
    x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y)
  }
  if (x1<0) return NaN
  const edge=size+reach+4
  x0=Math.max(0,Math.floor(x0*w/sw)-edge);x1=Math.min(w,Math.ceil((x1+1)*w/sw)+edge)
  y0=Math.max(0,Math.floor(y0*h/sh)-edge);y1=Math.min(h,Math.ceil((y1+1)*h/sh)+edge)
  const bw=x1-x0,bh=y1-y0
  if (bw<=2*edge || bh<=2*edge) return NaN
  function scaled(src) {
    const c=surface(bw,bh)
    c.imageSmoothingQuality='high'
    c.drawImage(src,-x0,-y0,w,h)
    return c.getImageData(0,0,bw,bh).data
  }
  const ink=scaled(drawn),left=new Uint8Array(bw*bh)
  for(let k=0;k<left.length;k++) {
    const x=Math.floor((k%bw+x0)*sw/w),y=Math.floor((Math.floor(k/bw)+y0)*sh/h)
    if (ink[4*k+3]>76 && !seen[Math.min(sh-1,y)*sw+Math.min(sw-1,x)]) left[k]=1
  }
  if (!left.includes(1)) return NaN
  const mask=scaled(silhouette),rgb=scaled(image),source=scaled(reference),sent=scaled(withPrint())
  function soft(data,j) {
    const from=new Float32Array(bw*bh),half=new Float32Array(bw*bh),to=new Float32Array(bw*bh)
    for(let k=0;k<from.length;k++) from[k]=data[4*k+j]
    const pass=(a,b,step,first,last)=>{
      for(let k=first;k<last;k++) b[k]=b0*a[k]+b1*(a[k-step]+a[k+step])+b2*(a[k-2*step]+a[k+2*step])+b3*(a[k-3*step]+a[k+3*step])+b4*(a[k-4*step]+a[k+4*step])
    }
    for(let y=0;y<bh;y++) pass(from,half,1,y*bw+4,(y+1)*bw-4)
    pass(half,to,bw,4*bw,(bh-4)*bw)
    return to
  }
  const channels=[0,1,2].map(j=>{
    const [seen,frame,whole]=[rgb,source,sent].map(data=>soft(data,j))
    return {seen,frame,sent:whole,print:whole.map((n,k)=>n-frame[k])}
  })
  const {dot,without,add}=vectors,shifts=[]
  let windows=0
  for(let y=-reach;y<=reach;y++) for(let x=-reach;x<=reach;x++) shifts.push([x*x+y*y,y*bw+x])
  shifts.sort((a,b)=>a[0]-b[0])
  for(let top=4+reach;top+size<=bh-4-reach;top+=size) for(let side=4+reach;side+size<=bw-4-reach;side+=size) {
    const at=[]
    let inked=0,fresh=0
    for(let y=top;y<top+size;y++) for(let x=side;x<side+size;x++) {
      const k=y*bw+x
      if (ink[4*k+3]>76) inked++
      if (left[k]) fresh++
      if (mask[4*k+3]>12) at.push(k)
    }
    // The edge of a letter compared above, or a few dots of ink, are no reason to hold the image.
    if (fresh<8 || 2*fresh<inked || at.length<size*size/2) continue
    const read=f=>{ const v=new Float64Array(at.length); for(let i=0;i<v.length;i++) v[i]=f(at[i]); return v },floor=6*Math.sqrt(at.length)
    const light=[()=>1,k=>k%bw-side,k=>Math.floor(k/bw)-top].reduce((axes,f)=>add(axes,read(f)),[])
    const strongest=(name,axesOf)=>channels.map(channel=>{
      const axes=axesOf(channel),print=without(read(k=>channel[name][k]),axes)
      return {channel,axes,print,strength:Math.sqrt(dot(print,print))}
    }).reduce((a,b)=>b.strength>a.strength ? b : a)
    const plain=strongest('sent',()=>light)
    if (plain.strength<floor) continue
    // Hardly seen in our own frame either: nothing to lose.
    const over=strongest('print',channel=>add(light,read(k=>channel.frame[k])))
    if (over.strength<floor) continue
    windows++
    // The same print is as much fainter as its place is darker in the picture, down to what grain can draw.
    // Its pattern has to match all the same.
    const total=part=>at.reduce((sum,k)=>sum+part[k],0)
    const marks=[plain,over].map(mark=>({...mark,least:Math.max(floor/4,.35*mark.strength*Math.min(1,total(mark.channel.seen)/Math.max(1,total(mark.channel.sent))))}))
    if (!shifts.some(([,shift])=>marks.some(({channel,axes,print,strength,least})=>{
      const drawn=without(read(k=>channel.seen[k+shift]),axes),found=Math.sqrt(dot(drawn,drawn))
      return found>=least && dot(drawn,print)>=.85*strength*found
    }))) return false
  }
  return windows ? true : NaN
}

// How like the real print is the most similar place of the product, from 0 to 1: the print may be moved,
// resized or slightly turned, darker or lighter than the product. Only the pattern counts, not light or colour.
// apart: leave out the print's own place, to find a second one.
function printLikeness(image,{silhouette,reference,drawn},apart=false) {
  const ratio=silhouette.width/silhouette.height
  const w=Math.max(1,Math.round(200*Math.min(1,ratio))),h=Math.max(1,Math.round(w/ratio)),c=surface(w,h)
  c.imageSmoothingQuality='high'
  function scaled(draw) {
    c.setTransform(1,0,0,1,0,0)
    c.clearRect(0,0,w,h)
    draw()
    return c.getImageData(0,0,w,h).data
  }
  const [mask,rgb,source,ink]=[silhouette,image,reference,drawn].map(src=>scaled(()=>c.drawImage(src,0,0,w,h)))
  const flat=[0,0,0],spread=[0,0,0]
  let count=0,left=w,right=0,top=h,bottom=0
  for(let y=0;y<h;y++) for(let x=0;x<w;x++) {
    const i=4*(y*w+x)
    if (ink[i+3]<=40) continue
    count++
    left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y)
    for(let j=0;j<3;j++) flat[j]+=source[i+j]
  }
  if (!count) return 1
  for(let j=0;j<3;j++) flat[j]/=count
  for(let i=0;i<ink.length;i+=4) if (ink[i+3]>40) for(let j=0;j<3;j++) spread[j]+=Math.abs(ink[i+j]-flat[j])
  const j=spread.indexOf(Math.max(...spread)),sums=new Float64Array((w+1)*(h+1)),counts=new Float64Array((w+1)*(h+1))
  // The detail of a picture: what differs from the mean around it. A glint may not outweigh the rest.
  function detail(value,on) {
    const out=new Float32Array(w*h),r=5
    for(let y=0;y<h;y++) for(let x=0;x<w;x++) {
      const i=y*w+x,k=(y+1)*(w+1)+x+1
      sums[k]=sums[k-1]+sums[k-w-1]-sums[k-w-2]+(on(i) ? value(i) : 0)
      counts[k]=counts[k-1]+counts[k-w-1]-counts[k-w-2]+(on(i) ? 1 : 0)
    }
    for(let y=0;y<h;y++) for(let x=0;x<w;x++) {
      const i=y*w+x
      if (!on(i)) continue
      const x0=Math.max(0,x-r),x1=Math.min(w,x+r+1),y0=Math.max(0,y-r)*(w+1),y1=Math.min(h,y+r+1)*(w+1)
      const total=a=>a[y1+x1]-a[y0+x1]-a[y1+x0]+a[y0+x0]
      out[i]=Math.max(-60,Math.min(60,value(i)-total(sums)/total(counts)))
    }
    return out
  }
  const own=(x,y)=>x>=left-2 && x<=right+2 && y>=top-2 && y<=bottom+2
  const inside=k=>mask[4*k+3]>12 && !(apart && own(k%w,Math.floor(k/w)))
  const seen=detail(i=>rgb[4*i+j],inside)
  function likeness({px,py,value},x,y,step) {
    let n=0,all=0,a=0,b=0,aa=0,bb=0,ab=0
    for(let i=0;i<px.length;i+=step) {
      all++
      const u=x+px[i],v=y+py[i],k=v*w+u
      if (u<0 || v<0 || u>=w || v>=h || !inside(k)) continue
      const p=value[i],q=seen[k]
      n++;a+=p;b+=q;aa+=p*p;bb+=q*q;ab+=p*q
    }
    const va=aa-a*a/n,vb=bb-b*b/n
    return n<all*.8 || va<=0 || vb<4*n ? 0 : Math.abs(ab-a*b/n)/Math.sqrt(va*vb)
  }
  // Every second pixel with a few points of the pattern first, then the best places in full.
  const found=[]
  for(const size of [.45,.52,.6,.7,.8,.9,1,1.12,1.27,1.45]) for(const turn of [-20,-13,-6,0,6,13,20]) {
    const t=scaled(()=>{
      c.translate(w/2,h/2);c.rotate(turn*Math.PI/180);c.scale(size,size);c.translate(-(left+right)/2,-(top+bottom)/2)
      c.drawImage(drawn,0,0,w,h)
    })
    const pattern=detail(i=>flat[j]+(t[4*i+j]-flat[j])*t[4*i+3]/255,()=>true),near=new Uint8Array(w*h)
    for(let y=2;y<h-2;y++) for(let x=2;x<w-2;x++) if (t[4*(y*w+x)+3]>60)
      for(let b=-2;b<=2;b++) near.fill(1,(y+b)*w+x-2,(y+b)*w+x+3)
    const points={px:[],py:[],value:[]}
    for(let i=0;i<near.length;i++) if (near[i]) {
      points.px.push(i%w-(w>>1));points.py.push(Math.floor(i/w)-(h>>1));points.value.push(pattern[i])
    }
    if (points.px.length<40) continue
    const step=Math.max(1,Math.floor(points.px.length/120))
    let best={score:0}
    for(let y=0;y<h;y+=2) for(let x=0;x<w;x+=2) {
      if (!inside(y*w+x)) continue
      const score=likeness(points,x,y,step)
      if (score>best.score) best={score,x,y,points}
    }
    if (best.points) found.push(best)
  }
  // Too small to be recognised anywhere.
  if (!found.length) return apart ? 0 : 1
  let most=0
  for(const {x,y,points} of found.sort((a,b)=>b.score-a.score).slice(0,12)) {
    const step=Math.max(1,Math.floor(points.px.length/600))
    for(let b=-2;b<=2;b++) for(let a=-2;a<=2;a++) most=Math.max(most,likeness(points,x+a,y+b,step))
  }
  return most
}

// Contours that turn within a small cell, on opaque faces that are even in both lights: lettering or a drawing.
// Unlike the count in matchesFraming it keeps away from the edges, where metal and glazing glint.
function strangeLettering(image,{silhouette,opaque,reference,relit}) {
  const ratio=silhouette.width/silhouette.height
  const w=Math.max(1,Math.round(320*Math.min(1,ratio))),h=Math.max(1,Math.round(w/ratio)),r=16
  const [mask,rgb,source,second]=[opaque || silhouette,image,reference,relit || reference].map(src=>{
    const c=surface(w,h)
    c.drawImage(src,0,0,w,h)
    return c.getImageData(0,0,w,h).data
  })
  function contrast(i,d,px) {
    let peak=0
    for(let k=-2;k<=1;k++) for(let j=0;j<3;j++) peak=Math.max(peak,Math.abs(px[i+k*d+j]-px[i+(k+2)*d+j]))
    return peak
  }
  const cells=new Map()
  for(let y=r;y<h-r;y++) for(let x=r;x<w-r;x++) {
    const i=4*(y*w+x)
    if ([0,-4*r,4*r,-4*r*w,4*r*w].some(d=>mask[i+d+3]<=12)) continue
    if ([source,second].some(px=>contrast(i,4,px)>=14 || contrast(i,4*w,px)>=14)) continue
    const key=(y>>4)*w+(x>>4),cell=cells.get(key) || [0,0]
    if (contrast(i,4,rgb)>40) cell[0]++
    if (contrast(i,4*w,rgb)>40) cell[1]++
    cells.set(key,cell)
  }
  return [...cells.values()].reduce((sum,cell)=>sum+Math.min(...cell),0)>=12
}

// The view matches and the model left the print out: nothing at its place, nothing like it elsewhere,
// no other lettering. When in doubt the answer is no: a second logo is worse than a missing one.
// Measured on seven products, dark and light prints: likeness .67 at most without the print, .69 and more
// with it moved, resized, turned or pale. Other lettering at its place fills .18 of it on clear glass.
const printMissing = (image,guide) => printInPlace(image,guide,true)<.15 && !strangeLettering(image,guide) && printLikeness(image,guide)<.68

// Compare the outline, not RGB similarity: a change of lighting is intentional.
// Missing edges or an incompatible crop require review rather than auto-apply.
// relit: the same blank scene in another light. drawn: the real print, when the model drew it too;
// printInPlace compares it. opaque: the silhouette without glass products.
// outline: compare the view alone, whatever is drawn on the product.
function matchesFraming(image,{silhouette,opaque,reference,relit,drawn,outline}) {
  const ratio=silhouette.width/silhouette.height
  if (Math.abs(image.width/image.height/ratio-1)>.025) return false
  const w=Math.max(1,Math.round(320*Math.min(1,ratio))),h=Math.max(1,Math.round(w/ratio))
  function scaled(src) {
    const c=surface(w,h)
    c.drawImage(src,0,0,w,h)
    return c.getImageData(0,0,w,h).data
  }
  const mask=scaled(silhouette),rgb=scaled(image),source=scaled(reference),second=relit && scaled(relit)
  const solid=opaque ? scaled(opaque) : mask
  // The print itself, with a margin, is neither a seam nor invented.
  const inked=new Uint8Array(w*h)
  if (drawn) {
    const ink=scaled(drawn)
    for(let y=4;y<h-4;y++) for(let x=4;x<w-4;x++) if (ink[4*(y*w+x)+3]>6)
      for(let b=-4;b<=4;b++) inked.fill(1,(y+b)*w+x-4,(y+b)*w+x+5)
  }
  // Count distinctive edges only. A textured backdrop produces similar
  // strength at the expected outline and at displaced control samples.
  function contrast(i,d,px=rgb) {
    let peak=0
    for(let k=-2;k<=1;k++) {
      const a=i+k*d,b=a+2*d
      for(let j=0;j<3;j++) peak=Math.max(peak,Math.abs(px[a+j]-px[b+j]))
    }
    return peak
  }
  // On a blank surface, compact new high-contrast contours can be invented
  // lettering. Smooth relighting and original seams should not count.
  // A letter turns within a few pixels, so both axes are counted in one small cell: two glints
  // of metal, an upright one and a level one far from it, are not lettering.
  const cells=new Map()
  let marks=0
  let edges=0,hits=0,inside=0,aligned=0
  const sides=[0,0,0,0],found=[0,0,0,0]
  for(let y=11;y<h-11;y++) for(let x=11;x<w-11;x++) {
    const i=4*(y*w+x)
    // A single straight specular stripe has edges along just one axis. A new backdrop shows
    // through glass; when the print is compared as well, only opaque faces are searched.
    if (!outline && !inked[i/4] && mask[i+3]>(drawn ? 244 : 12) && mask[i-16+3]>12 && mask[i+16+3]>12 &&
        mask[i-16*w+3]>12 && mask[i+16*w+3]>12 &&
        contrast(i,4,source)<14 && contrast(i,4*w,source)<14) {
      const key=(y>>4)*w+(x>>4),cell=cells.get(key) || [0,0],before=Math.min(...cell)
      if (contrast(i,4)>66) cell[0]++
      if (contrast(i,4*w)>66) cell[1]++
      cells.set(key,cell)
      marks+=Math.min(...cell)-before
      if (marks>=12) return false
    }
    for(const d of [4,4*w]) {
      if ((mask[i+3]>12)===(mask[i+d+3]>12)) {
        // Test seams between opaque faces as well as the outline. Highlights
        // on transparent walls are expected to move with the new light.
        const within=layer => layer[i+3]>=245 && layer[i+d+3]>=245 && layer[i-5*d+3]>=245 && layer[i+5*d+3]>=245
        if (!within(mask)) continue
        const strength=contrast(i,d,source)
        if (inked[i/4] || strength<28 || strength<2*Math.max(contrast(i-6*d,d,source),contrast(i+6*d,d,source))) continue
        // A real seam stays where it is in any light, a reflection on metal does not.
        if (second && contrast(i,d,second)<Math.max(14,1.5*Math.max(contrast(i-6*d,d,second),contrast(i+6*d,d,second)))) continue
        inside++
        // A thick base or a neck of glass looks solid in the mask and still bends the new backdrop:
        // its line stays in place, though it may be weaker than what now shows around it. Without
        // the second light reflections are counted too, and the stricter comparison remains.
        if (contrast(i,d)>=Math.max(10,within(solid) || !second ? (contrast(i-6*d,d)+contrast(i+6*d,d))*.65 : 0)) aligned++
        continue
      }
      // Exclude edges the source itself cannot distinguish from the backdrop.
      if (contrast(i,d,source)<Math.max(8,.56*(contrast(i-7*d,d,source)+contrast(i+7*d,d,source))+2)) continue
      const side=(d===4?0:2)+(mask[i+3]>12?1:0)
      edges++
      sides[side]++
      const controls=(contrast(i-7*d,d)+contrast(i+7*d,d))/2
      if (contrast(i,d)>=Math.max(10,controls*1.2+3)) {
        hits++
        found[side]++
      }
    }
  }
  // Without reflections the same product gives .62 and more, another view .51 at most.
  return (inside<60 || aligned/inside>=(second ? .56 : .48)) && edges>=30 && hits/edges>=.75 && sides.every((n,j)=>n<20 || found[j]/n>=.3)
}

// The print once more elsewhere on the product, unless a part of the product itself looks like it.
const secondPrint = (image,guide) => printLikeness(image,guide,true)>=.68 && printLikeness(guide.reference,guide,true)<.68

// check: what a person has to check before the frame is used, or '' when there is nothing.
// drawn: the model was sent the print and drew it once, at its place, so the real one would show twice.
// The analysis may expect a move that did not happen: then the image shows the product
// and its print where they were, and it is as good as any other.
// moved: the request itself asks for another view. reprinted: it asks to change the print, and the real one
// put back would undo that.
// unread: what it asks for is not known, the analysis gave no answer.
function takeProblem(image,guide,{printed,coversFront,moved,reprinted,unread}) {
  const print=!!guide.artwork
  if (print && reprinted) return {check:coversFront || matchesFraming(image,{...guide,outline:true}) ? 'print' : moved ? 'angle' : 'view'}
  if (coversFront) return {check:'front'}
  if (!(printed && print) && matchesFraming(image,guide)) return {check:''}
  const compared=print ? {...guide,drawn:artworkInk(guide)} : guide
  const placed=print && printInPlace(image,compared)
  const second=placed && printed && secondPrint(image,compared)
  const drawn=!!(printed && placed && !second)
  if (placed && !second && matchesFraming(image,compared)) return {check:'',drawn}
  // The frame stays under review. This only tells which part of it differs.
  if (!matchesFraming(image,{...compared,outline:true})) return {check:moved ? 'angle' : 'view'}
  if (!(printed && print)) return {check:'surface'}
  // A print too faint to compare: a second one would hardly show either, so go by the blank product.
  if (Number.isNaN(printInPlace(image,compared,true)) && matchesFraming(image,guide)) return {check:'',drawn}
  // The print is exactly where it belongs and only glints of glass or glazing are in the way, not a second print.
  if (drawn) return {check:'surface',drawn}
  // A print the model was asked to draw stays alone: the real one over it would show twice.
  return {check:!unread && printMissing(image,compared) ? 'missing' : 'artwork'}
}
// print: the product has artwork, so there is a real one to put back.
function takeAdvice(check,print=true) {
  return check==='view' ? tr('shoot.checkTheView') : check==='angle' ? tr('shoot.checkTheNewAngle') :
    check==='artwork' ? tr('shoot.checkTheArtwork') : check==='missing' ? tr('shoot.artworkPutBack') : check==='print' ? tr('shoot.checkTheNewPrint') : check==='surface' ? print ? tr('shoot.checkTheSurface') : tr('shoot.checkTheProduct') : tr('shoot.checkTheFront')
}

// The same under a picture in Generations. Older projects keep no check.
function takeNote(check) {
  return check==='missing' ? tr('shoot.artworkIsBack') : check==='print' ? tr('shoot.printWasChanged') :
    check==='artwork' ? tr('shoot.printMayDiffer') : tr('shoot.mayDiffer')
}

async function restoreArtwork(image,guide) {
  const scene=guide.artwork
  if (!scene) return image
  // Supersample the print, but store only the detail needed for the photo and export.
  const w=Math.max(image.width,scene.w),h=Math.round(w*scene.h/scene.w)
  const ink=artworkInk(guide)
  const c=surface(w,h)
  c.imageSmoothingQuality='high'
  c.drawImage(image,0,0,w,h)
  c.drawImage(ink,0,0,w,h)
  const result=await createImageBitmap(c.canvas)
  // A stopped card also empties the canvases above. Keep the original image until it is certain.
  requireGraphics()
  image.close()
  return result
}
// What to check and the picture to keep. The image is already paid for, and a graphics card
// that stopped takes the guide with it: a mismatch then proves nothing about the image.
async function finishTake(image,guide,examine) {
  let check=''
  try {
    const problem=examine()
    check=problem.check
    // On a blank product in the same view the real print has its place, even under review.
    // A print the model drew there itself stays as it is, unless the card stopped: a comparison with empty canvases tells nothing.
    if (problem.drawn) requireGraphics()
    else if (!check || check==='surface' || check==='missing') return {check,picture:await restoreArtwork(image,guide)}
  } catch (error) {
    if (!render.unavailable(true)) throw error
    check='artwork'
  }
  if (check==='view' && render.unavailable(true)) check='artwork'
  return {check,picture:image}
}
function showTake(i, nextPanel = 'shoot') {
  const v = cur.history[i]
  if (!v?.shoot) return
  const notice = shootNotices.get(cur)
  if (notice?.count) shootNotices.delete(cur)
  // Without the scene of that moment only the picture is known. Never invent a camera for it.
  const complete = !!v.shoot.source || !isPicture(v)
  const next = complete ? { ...copy(v.s), name: cur.s.name } : copy(cur.s)
  if (isPicture(v)) showPicture(next, v)
  const before = shootSettings(), settings = takeSettings(v)
  const same = JSON.stringify([next, settings]) === JSON.stringify([cur.s, before])
  if (!same) {
    record()
    cur.undo.at(-1).settings = before
    cur.s = next
    useShootSettings(settings)
    obj = part = 0
    selected = null
  }
  cur.picked = i
  panel = nextPanel
  redraw()
  if (!complete) toast(tr('shoot.onlyThePictureIsSaved'))
}

let shooting=false
// A finished image goes into the frame between two movements of the hand, never in the middle of one.
let handDown=false, touchedAt=-Infinity
for(const type of ['pointerdown','pointermove','pointerup','pointercancel','wheel','keydown','input','blur']) addEventListener(type,e=>{
  if(type==='blur') {if(e.target===window) handDown=false;return}
  if(type.startsWith('pointer')) handDown=type!=='pointercancel' && e.buttons>0
  if(type!=='pointermove' || handDown) touchedAt=performance.now()
},{capture:true,passive:true})
const midGesture = () => !!(drag || gesture || angleDrag || $('#axis')?.onpointermove)
// A text field of the scene, a dialog, a menu or the color picker. The idea and the chat keep their text by themselves.
const openField = () => {
  const el=document.activeElement
  return el?.matches('textarea,input:not([type=range],[type=checkbox],[type=radio],[type=button],[type=color],[type=file]),[contenteditable=true]') &&
    el.id!=='idea' && !el.closest('#chat') ? el : null
}
const handsBusy = () => midGesture() || handDown || !!document.querySelector('dialog:modal,:popover-open') ||
  performance.now()-touchedAt<(openField() ? 4000 : 500)
function shootSubject(base) {
  const flat=isOrtho(base)
  return (flat?'Orthographic projection: parallel edges stay parallel, no perspective convergence. ':'')+'Camera [azimuth°, elevation°, '+(flat?'':'vertical FOV°, ')+'zoom, shiftX, shiftY, roll°] '+JSON.stringify([base.angle,base.elev,...(flat?[]:[base.fov]),base.zoom,base.px,base.py,base.cameraRoll || 0].map(v=>+v.toFixed(4)))+'. Camera XYZ translation '+JSON.stringify([base.cameraX||0,base.cameraY||0,base.cameraZ||0])+'. '+models.length+' objects. Bounds in % from top left [left, top, right, bottom]: '+
    models.map((m,i)=>{
      const {left,top,right,bottom}=projectedExtents(m)
      const p=products[m.name]
      const name=m.name==='laptop' ? 'Laptop, comparable geometry to '+products.laptopAir.ref+' (shape reference only, no logo)'
        : p?.device==='laptop' ? p.ref+' (geometry only, unbranded)' : kinds[m.name] || m.name
      const lid=m.name==='laptop' || p?.device==='laptop' ? ' lid opening '+(m.item.lidAngle??90)+'°' : apartOf(m.item) ? ' opened in parts: '+openingOf(m.item).controls.map((c,i)=>c.name+' '+Math.round(apartOf(m.item)[i])+c.unit).join(', ') : Number.isFinite(m.item.fold) ? ' opened '+m.item.fold+'°'+(m.item.pull ? ', the sheet inside '+m.item.pull+'% out' : '') : hasStrap(m.item) ? ' on a neck strap '+strapTone(m.item) : ''
      const color = m.item.glass ? 'glass' : m.item.color
      const pose = [m.item.yaw,m.item.pitch,m.item.roll].map(n=>+(n||0).toFixed(2))
      const bounds = [left,-top,right,-bottom].map(n=>+((1+n)*50).toFixed(2))
      return '#' + (i+1) + ' ' + name + lid + ' ' + color + ' yaw/pitch/roll° ' + pose.join('/') + ' ' + JSON.stringify(bounds)
    }).join('; ')
}

// What the image prompt needs to know about the visible objects of a frame.
const plainMaterials = {can:'metal', bottle:'plastic', tag:'plastic', box:'paper', book:'paper', cup:'ceramic', poster:'paper'}
function shootProducts(base) {
  return base.items.filter(o=>!o.hidden).map(o=>{
    const p=products[o.kind], screen=!!p?.device || ['web','phone','laptop','tablet'].includes(o.kind)
    return {
      name:String(p?.name || kinds[o.kind] || o.kind).slice(0,200),
      // On a device this field is the colour of the screen, not of the body.
      color:!screen && /^#[0-9a-f]{6}$/i.test(o.color) ? o.color : undefined,
      materials:[o.glass ? 'glass' : p?.material || plainMaterials[o.kind], screen && 'screen'].filter(Boolean),
    }
  })
}
// A generated backdrop is taken off before the shot, that alone does not lift the object.
const shootFloating = base => !!base.floating || base.bg === null && base.mode !== 'generate'

let suggestingIdea = false
async function suggestIdea() {
  if (suggestingIdea) return toast(tr('shoot.waitForTheSuggestion'))
  if (!usingCodex()) return toast(tr('shoot.connectChatgptToGetA'))
  const owner = cur, ownerProject = project, visit = frameVisit, initial = owner.idea, revision = ideaRevision
  const writer = connections.find(c => c.provider === 'codex' && c.model === writerId)
  if (!writer) return toast(tr('shoot.chooseAnAvailableModelFor'))
  const base = copy(owner.s), refs = activeRefs(), style = selectedStyle()
  delete base.treatment
  delete base.takeOff
  if (refs.length > photoLimit(style)) return toast(tr('shoot.removeTheExtraPhotosOr'))
  if (base.mode === 'generate') base.bg = null
  const state = () => JSON.stringify([owner.s, owner.shootMode, owner.photoStyle, owner.skipRefs, writerId])
  const snapshot = state(), images = refs.map(r => r.jpeg)
  suggestingIdea = true
  inspector()
  try {
    await fontsReady([base])
    // The text model sees the composition with the original artwork.
    const canvas = document.createElement('canvas')
    paint(base, canvas, Math.max(1,Math.round(1280*base.w/Math.max(base.w,base.h))), false, true)
    const ctx = canvas.getContext('2d')
    ctx.globalCompositeOperation = 'destination-over'
    ctx.fillStyle = '#f4f4f4'
    ctx.fillRect(0,0,canvas.width,canvas.height)
    const jpeg = canvas.toDataURL('image/jpeg', .92).split(',')[1]
    requireGraphics()
    draw()
    const response = await fetch('/shoot/suggest', {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({
      provider:'codex', mode:owner.shootMode === 'background' ? 'background' : 'frame', format:ratio(base),
      images:[jpeg, ...images], preset:style?.key, idea:initial, hasPrint:hasArtwork(base),
      model:writerId, effort:writer.levels && !writer.levels.includes('low') ? writer.levels[0] : 'low',
    })})
    if (!response.ok) throw Error((await response.json()).error)
    const {suggestion} = await response.json()
    if (owner !== cur || ownerProject !== project || visit !== frameVisit) return
    const now = activeRefs()
    if (revision !== ideaRevision || owner.idea !== initial || snapshot !== state() || style !== selectedStyle() ||
        images.length !== now.length || images.some((jpeg,i)=>jpeg !== now[i].jpeg))
      return toastAfterUndo(tr('shoot.theFrameOrTheIdea'))
    owner.idea = suggestion
    saveLater()
    if (panel === 'shoot' && $('#idea')) {
      $('#idea').value = suggestion
      $('#idea').dispatchEvent(new CustomEvent('input', {bubbles:true, detail:'suggested'}))
    }
  } catch (error) {
    toastAfterUndo(error.message || tr('shoot.couldNotGetASuggestion'))
  } finally {
    suggestingIdea = false
    const button = $('#panel [data-do=suggest]')
    if (button) {
      button.disabled = false
      button.innerHTML = icon('WandSparkles', 14) + tr('shoot.suggest')
    }
  }
}

// Taken out of the page, a field ends its typing and a number half typed is lost.
// So the panel around it is not drawn now but once the person has left the field.
let typedPanel = null
const panelsAfterTyping = () => setTimeout(() => {
  if (page !== 'editor') return
  if (openField() || handsBusy()) return panelsAfterTyping()
  context()
  keepTyping(inspector)
}, 500)
// Redraws around a person who is typing the idea or a number.
function keepTyping(redrawing) {
  const input = $('#idea'), typing = !!input && document.activeElement === input
  const number = document.activeElement?.closest('.frameDims input,.positionChart input')
  if (number) {
    typedPanel = number.closest('#panel,#context')
    number.addEventListener('blur', panelsAfterTyping, {once:true})
    if (number.editedScene) number.editedScene = cur.s // the finished image has replaced the scene
  }
  try { redrawing() } finally { typedPanel = null }
  if (typing && $('#idea')) {
    $('#idea').focus()
    $('#idea').setSelectionRange(input.selectionStart, input.selectionEnd)
  }
  return typing
}
async function shootFrame() {
  if (!modelCanGenerate() || cur.rendering) return
  if (shooting) return toast(tr('shoot.waitForTheCurrentGeneration'))
  const owner = cur, ownerProject = project, source = copy(cur.s), refs = activeRefs()
  const style = selectedStyle()
  let unchanged, told = false // unchanged: the frame with the last image put into it
  if (refs.length > photoLimit(style)) return
  const bg = owner.shootMode === 'background', count = owner.takeCount || 1
  const hidden = hasShootInput() ? '' : emptyShootIdeas[bg ? 'background' : 'frame']
  const idea = hidden || !bg ? owner.idea.trim() : [owner.idea.trim(),style?.description].filter(Boolean).join(' ') || plainShootIdea
  const settings = {...shootSettings(), photoStyle:cur.photoStyle ?? project.photoStyle ?? -1}
  delete settings.skipRefs // refIds below says which photos were on
  delete source.treatment
  delete source.takeOff
  const { overlay, ...base } = source
  const key = shootKey(source)
  // Another provider reads the request with the chat model selected here. null is ChatGPT.
  const via = usingCodex() ? null : connections[modelIndex]
  const model = via ? via.model : writerId
  const writer = via || connections.find(c=>c.provider==='codex' && c.model===model)
  if (!writer) return toast(tr('shoot.chooseAnAvailableModelFor'))
  const started = Date.now(), level = writer.levels && !writer.levels.includes('low') ? writer.levels[0] : 'low'
  const checks = new Set()
  let completed = 0, applied = 0, flagged = 0, direction, phaseStart = started
  function progress() {
    const seconds = Math.floor((Date.now() - started) / 1000)
    const time = Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2,'0')
    // GPT Image supplies no percent. Only completed stages/variants are certain.
    const elapsed = (Date.now() - phaseStart) / 1000
    const fraction = direction ? .15 + .85 * (completed + .96 * elapsed / (elapsed + 26)) / count : .14 * elapsed / (elapsed + 9)
    const estimate = Math.max(1,Math.floor(fraction * 100))
    const phase = direction ? (bg ? tr('shoot.generatingTheBackground') : tr('shoot.processingTheFrame')) + (count > 1 ? ' ' + (completed + 1) + '/' + count : '') : tr('shoot.writingThePrompt')
    owner.rendering = phase+' · ≈'+estimate+'% · '+time
    if (owner !== cur || page !== 'editor') return
    const toggle = $('.shootOpen')
    if (toggle) toggle.title = owner.rendering
    for (const status of document.querySelectorAll('.shootProgress')) status.textContent = owner.rendering
    for (const status of document.querySelectorAll('.takeWorkingStatus')) status.textContent = owner.rendering
  }
  takeStripOpen = true
  shooting=true
  conversation(false)
  shootNotices.delete(owner)
  progress()
  try { workingThumbs.set(owner, thumb(source)) } catch {}
  context()
  inspector()
  const timer = setInterval(progress, 1000)
  try {
    // A previous generated backdrop can leak old instructions through the image itself.
    if (base.mode === 'generate') base.bg = null
    await fontsReady([base])
    const guide = frameGuide(base,bg)
    // The picture with the print and the words about keeping it always go together: hasPrint below.
    const printed = !bg && printVisible(guide)
    const sent = printed ? frameGuide(base,false,true) : guide
    // The check compares small lettering with the very frame the model was sent.
    if (printed) guide.withPrint = () => sent.canvas
    const images = [sent.jpeg, ...refs.map(r => r.jpeg)]
    // Read the projection of image 1 before draw() restores the interactive camera.
    const subject = shootSubject(base)
    if (subject.length > 32768) return toast(tr('shoot.theDescriptionOfTheObjects'))
    guide.relit = guide.relight?.()
    draw()
    const payload = { provider:via ? via.provider : 'codex', mode: bg ? 'background' : 'frame', format: ratio(base), images, subject, preset:style?.key, sender:via ? undefined : roleModel('sender'), idea:hidden || idea, model, effort:via ? undefined : level,
      products:shootProducts(base), hasPrint:printed, floating:shootFloating(base) }
    async function send(path) {
      const response = await fetch(path, {
        method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({...payload, direction}),
      })
      if (response.status===409) {
        const error=Error(via ? tr('shoot.providerIsBusyYourIdea',{name:via.name}) : tr('shoot.chatgptIsBusyWithAnother'))
        error.busy=true
        throw error
      }
      if (!response.ok) throw Error((await response.json()).error)
      return response
    }
    const plan = await (await send('/shoot/plan')).json()
    direction = plan.direction
    if (!direction) throw Error(tr('shoot.noPromptReceivedStartThe'))
    payload.edit = plan.edit
    for (let n = 1; n <= count; n++) {
      phaseStart = Date.now()
      progress()
      const response = await send('/shoot')
      const image = await createImageBitmap(await response.blob()).catch(() => {
        throw Error(tr('shoot.couldNotOpenThePng'))
      })
      const result = copy(source)
      const number = owner.history.filter(v => v.shoot).length + 1
      const {check,picture} = bg ? {check:'',picture:image} : await finishTake(image,guide,
        () => takeProblem(image,guide,{printed,coversFront:plan.edit?.coversFront===true,
          moved:!!plan.edit?.change?.includes('camera'),reprinted:!!plan.edit?.change?.includes('print'),unread:!plan.edit}))
      takeName(result, owner.s)
      // Glints on a glossy product look like marks too. The print is at its place, drawn by the model or put back, so a hint is enough.
      const review = !!check && check!=='surface'
      const label = (review ? english('shoot.checkFrame')+' · ' : bg ? english('shoot.background')+' ' : english('shoot.frame')+' ') + number
      if (bg) {
        const id = bgNames.push(label) - 1
        customImages.set(id, image)
        const { mode, bg: oldBg, blur } = source
        Object.assign(result, { mode: 'generate', bg: id, prompt: idea, blur: 0,
          original: mode === 'generate' ? source.original : {mode, bg: oldBg, blur} })
      } else {
        const id = 'take-' + crypto.randomUUID()
        uploads.set(id, picture)
        result.treatment = { id, mix: 100, key }
      }
      const take = { s: result, label, idea, shoot: { source, settings, model: via ? via.imageModel : model, direction: hidden ? undefined : plan.imagePrompt || direction, review, style:style?.title, refs: refs.map(r => r.name), refIds:refs.map(r => r.id).filter(Boolean),
        // What was compared and why it was flagged, to look into a complaint later.
        check, printInImage:printed, change:plan.edit?.change || [] } }
      owner.history.push(take)
      // The latest verified result is the default until the user chooses a cover.
      // A non-original selection in an older project was always made by hand.
      owner.coverPinned ??= owner.selected > 0
      if (!review && !owner.coverPinned) owner.selected = owner.history.length - 1

      if (review) {
        flagged++
        checks.add(check)
      }
      // The first good image always goes into its own frame, also after edits, in another frame or on another page.
      // The next ones replace only an image that nobody has touched since.
      let edited = false, apply = !review && applied > 0 && !midGesture() && unnamedState(owner.s) === unchanged
      if (!review && !applied) {
        saveLater() // the image is kept while a gesture is being finished
        do await new Promise(done => setTimeout(done,150)) // events that came during the check are heard first
        while (owner === cur && page === 'editor' && handsBusy())
        // A field left with the cursor in it writes its text down. Width and Height do it a moment later, so they keep it.
        if (owner === cur && page === 'editor' && !openField()?.dataset.side) openField()?.blur()
        apply = owner.history.includes(take)
        edited = !sameComposition(owner.s, source)
      }
      const here = owner === cur && page === 'editor'
      if (apply) {
        if (!applied++) {
          owner.undo.push({s:copy(owner.s),picked:owner.picked})
          if(owner.undo.length>60)owner.undo.shift()
          owner.redo=[]
        }
        takeName(result, owner.s)
        // Undo is not saved with the project, a version is.
        if (edited && !owner.history.some(v => sameComposition(v.s, owner.s)))
          owner.history.push({s:copy(owner.s), label:english('app.beforeRestoring')})
        owner.s=copy(result)
        owner.picked=owner.history.indexOf(take)
        unchanged=unnamedState(owner.s)
        if (here) {
          selected = null
          if (edited) {
            obj = part = 0
            keepTyping(redraw)
          } else head()
        }
      } else if (!review) unchanged = null
      completed++ // only now: while the image waits for the person, its estimate stays below 100 %
      const news = [edited && tr('shoot.imageAddedOverChanges',{name:owner.s.name}), check==='surface' && takeAdvice(check,!!guide.artwork)].filter(Boolean)
      told = news.length > 0
      if (told) toastAfterUndo(news.join(' · '))
      if (here) {
        context()
        if ($('#panel .compare')) inspector()
        draw()
      }
      saveLater()
      if (n < count && owner === cur && page === 'editor' && panel === 'shoot' && document.activeElement !== $('#idea')) {
        inspector()
        draw()
      }
    }
    if (flagged) {
      const message=checks.size===1 ? takeAdvice([...checks][0]) : tr('shoot.couldNotConfirmTheView')+' '+flagged+'.'
      shootNotices.set(owner,{count:completed,review:message})
      toastAfterUndo(message)
      return
    }
    if (unchanged) {
      shootNotices.delete(owner)
      if(!told && (owner!==cur || page!=='editor')) toastAfterUndo(tr('shoot.frameUpdated',{name:owner.s.name}))
      return owner.s
    } else {
      shootNotices.set(owner, {count: completed})
      toastAfterUndo(tr('shoot.aPreviewIsReadyIn',{name:owner.s.name}))
    }
  } catch (err) {
    const error = err.message || tr('shoot.couldNotGetTheImage')
    if(err.busy) {
      const notice={busy:true,name:via?.name}
      shootNotices.set(owner,notice)
      const check=async()=>{
        if(shootNotices.get(owner)!==notice)return
        try {
          if((await (await fetch('/agent')).json()).busy)return setTimeout(check,2000)
        } catch {}
        if(shootNotices.get(owner)!==notice)return
        shootNotices.delete(owner)
        if(owner===cur && page==='editor') {context();if(panel==='shoot')inspector();toast(via ? tr('shoot.providerIsFree',{name:via.name}) : tr('shoot.chatgptIsFreeYouCan'))}
      }
      setTimeout(check,2000)
    } else shootNotices.set(owner,{error})
    toastAfterUndo(error)
  } finally {
    shooting=false
    clearInterval(timer)
    delete owner.rendering
    workingThumbs.delete(owner)
    if (page==='editor') {keepTyping(context);if(owner!==cur && panel==='shoot')keepTyping(inspector)}
    if (owner === cur && page === 'editor' && panel === 'shoot') {
      if (!keepTyping(inspector)) $('#panel').scrollTop = 0
      draw()
    } else if (page === 'board' && project === ownerProject) overviewAfterTyping()
    else if (page === 'projects' && !brief) {
      const action = 'projectShoot:' + projects.indexOf(ownerProject) + ':' + ownerProject.frames.indexOf(owner)
      const badge = $('.recent [data-do="' + action + '"] [role=status]')
      if (badge) badge.textContent = shootBadge(owner)
    }
  }
}

function comparisonSource() {
  const s = cur.s, treatment = activeTreatment(s)
  const latest = cur.history.findLast(v => v.shoot && sameComposition(v.shoot.source, s))
  if (latest) return latest.shoot.source
  // Changing the mix clears picked, but the generated image keeps its identity.
  const take = cur.history.findLast(v => v.shoot &&
    (treatment ? v.s.treatment?.id === treatment.id : s.mode === 'generate' && !v.s.treatment && v.s.bg === s.bg) &&
    sameComposition(v.s, s))
  return take?.shoot.source
}
function previewTake(i = cur.history.findLastIndex(v => v.shoot)) {
  history()
  previewVersion(cur, i)
}
function compareTakes(choice) {
  if (choice === 'close' || choice === 'history') {
    run('tab:shoot:' + cur.shootMode)
    if (choice === 'history') history()
    else $('[data-do=compareTakes]')?.focus()
    return
  }
  const original = comparisonSource()
  if (!original) return previewTake()
  if (!choice) {
    const tile = (id, s, name) => btn('compareTakes:' + id,
      '<img alt="" src="' + thumb(s) + '"><span>' + esc(name) + '</span>', 'product')
    const treatment = activeTreatment(cur.s)
    const mixed = treatment && treatment.mix < 100
      ? tile('current', cur.s, tr('shoot.current')+' · ' + treatment.mix + '%') : ''
    const options = cur.history.map((v, i) => {
      if (!v.shoot || !sameComposition(v.shoot.source, original)) return ''
      choice = String(i)
      return tile(i, v.s, storedLabel(v.label))
    }).reverse().join('')
    $('#inspectorBody').innerHTML = section(
      title(tr('shoot.preview'), ico('compareTakes:close', 'X', tr('shoot.closePreview'))),
      '<div class="compare">' + tile('original', original, tr('shoot.original3d')) + mixed + options + '</div>',
      btn('useTake', tr('hdri.apply'), 'primary'), btn('compareTakes:history', tr('shoot.allVersionsAndViews'), 'outline'))
    $('#panel').scrollTop = 0
  }
  const scene = choice === 'original' ? original : choice === 'current' ? cur.s : cur.history[choice].s
  for (const button of $('.compare').children) {
    const active = button.dataset.do === 'compareTakes:' + choice
    button.classList.toggle('on', active)
    button.setAttribute('aria-pressed', active)
    if (active) button.focus()
  }
  const apply = $('#panel .primary')
  apply.disabled = scene === cur.s
  apply.dataset.do = choice === 'original' ? 'takeOriginal' : 'useTake:' + choice
  // Keep the working canvas intact. Replacing the inspector hides the preview automatically.
  showTakePreview(scene, $('#panel .compare .on').textContent)
}
function showTakePreview(scene, label) {
  const preview = $('#takePreview') || $('#viewport').appendChild(document.createElement('canvas'))
  preview.id = 'takePreview'
  preview.setAttribute('aria-label', label)
  paint(scene, preview, photo.width)
}
document.addEventListener('keydown', e => {
  if (e.key !== 'Escape' || dlg.open || page !== 'editor' || e.target.closest('#chat')) return
  if (!$('#panel .compare') && !takeStripOpen) return
  e.stopImmediatePropagation()
  if ($('#panel .compare')) compareTakes('close')
  else run('takeStrip:close')
}, true)
// Arrows walk through the open generations instead of the frames of the case.
document.addEventListener('keydown', e => {
  const step = {ArrowUp:-1, ArrowLeft:-1, ArrowDown:1, ArrowRight:1}[e.key]
  const tile = step && !e.metaKey && !e.ctrlKey && !e.altKey && e.target.closest?.('.takeStripList button')
  if (!tile) return
  e.preventDefault()
  e.stopImmediatePropagation()
  const next = step < 0 ? tile.previousElementSibling : tile.nextElementSibling
  if (next) run(next.dataset.do)
}, true)
function shootAction(key, val, i) {
  const owner = brief || project
  const scope = brief || cur, d = scope.styleDraft
  if (key === 'styleNew') {
    scope.styleDraft ??= {title:'', refs:[]}
    refreshRefs(owner)
    $('#styleName')?.focus()
    return
  }
  if (key === 'styleDrop' && d) {
    d.refs.splice(i,1)
    markDirty()
    return refreshRefs(owner)
  }
  if (key === 'styleSave' || key === 'styleCancel') {
    if (key === 'styleSave') {
      if (!d?.title.trim() || !d.refs.length) return
      const name = d.title.trim()
      if ([...userStyles,...photoStyles].some(p=>[p.title,builtInName(p.title)].some(title=>title.toLowerCase()===name.toLowerCase()))) return toast(tr('shoot.aStyleWithThisName'))
      scope.photoStyle = 'style-'+crypto.randomUUID()
      userStyles.unshift({id:scope.photoStyle, title:name, refs:d.refs})
      markDirty()
    }
    delete scope.styleDraft
    markDirty()
    return refreshRefs(owner)
  }
  if (key === 'styleDelete') {
    const pack = selectedStyle()
    if (!pack?.id) return
    return modal(tr('shoot.delete',{title:pack.title}), '<p>'+tr('shoot.theStyleWillDisappearFrom')+'</p>'+
      btn('styleRemove:'+pack.id,tr('shoot.deleteStyle'),'primary')+btn('close',tr('hdri.cancel'),'outline'),null)
  }
  if (key === 'styleRemove') {
    const index=userStyles.findIndex(pack=>pack.id===val)
    if (index < 0) return
    userStyles.splice(index,1)
    for (const obj of [brief,...caseDrafts,...projects,...projects.flatMap(p=>p.frames)]) {
      if (obj?.photoStyle===val) obj.photoStyle=-1
    }
    dlg.close()
    markDirty()
    return refreshRefs(owner)
  }
  if (key === 'photoStyle') {
    const id=val.startsWith('style-')?val:i
    if(i===-2) delete scope.photoStyle
    else scope.photoStyle = selectedStyle() && selectedStyle()===styleOf(id) ? -1 : id
    if (!brief) markDirty()
    return refreshRefs(owner)
  }
  if (key === 'refAdd') return $('#referenceFiles').click()
  if (key === 'refDelete' || key === 'refPick') {
    if (key === 'refDelete') owner.refs.splice(i, 1)
    else {
      const id = owner.refs[i].id
      const skip = new Set(cur.skipRefs)
      if (skip.has(id)) skip.delete(id)
      else skip.add(id)
      cur.skipRefs = [...skip]
    }
    if (!brief) markDirty()
    return refreshRefs(owner)
  }
  if (key === 'shootConnect') {
    const index = defaultSceneModel()
    if (!index) return setupAgent()
    chooseModel(index)
    return inspector()
  }
  if (key === 'openPortfolio') {
    project.folio = true
    project.boardView = false
    visitedCase = project
    page = 'board'
    window.dispatchEvent(new Event('mogup-frame-visit'))
    $('main').classList.remove('full')
    return redraw()
  }
  if (key === 'shootOpen') {
    if (!val) return run('takeStrip')
    acknowledgeShoot()
    run('tab:shoot:' + val)
    return
  }
  if (key === 'shootNow') return shootFrame()
  if (key === 'shootMode' || key === 'takeCount') {
    if (key === 'takeCount') cur.takeCount = i
    else cur.shootMode = val
    markDirty()
    return inspector()
  }
  if (key === 'compareTakes') return compareTakes(val === 'gallery' ? '' : val)
  if (key === 'takeStrip') {
    takeStripOpen = val !== 'close' && !takeStripOpen
    pop = ''
    if ($('#panel .compare')) inspector()
    context()
    draw()
    return $('[data-do=shootOpen]').focus()
  }
  if (key === 'galleryTake') {
    if (!takeStripOpen) return
    showTake(i, panel)
    return $('[data-do="galleryTake:' + i + '"]')?.focus()
  }
  if (key === 'takeView') {
    switchView(val === 'picture')
    return $('[data-do="takeView:' + val + '"]')?.focus()
  }
  if (key === 'takeOriginal') {
    dlg.close()
    const gallery = val === 'gallery'
    const source = comparisonSource() || (gallery ? cur.history.findLast(v => v.shoot)?.shoot.source : null)
    if (!source) return previewTake()
    const v = cur.history[linkedTake()]
    return change(s => {
      cur.s = { ...copy(source), name: s.name }
      if (v?.s.treatment) cur.s.treatment = {...v.s.treatment, off:true}
      else if (v?.s.mode === 'generate') cur.s.takeOff = {bg:v.s.bg, prompt:v.s.prompt}
      obj = part = 0
      selected = null
    })
  }
  if (key === 'takeFolio') {
    if (cur.picked < 0) {
      cur.history.push({s: copy(cur.s), label: english('shoot.inPortfolio')})
      cur.picked = cur.history.length - 1
    }
    setCover(cur, cur.picked)
    return toast(tr('shoot.versionIsInThePortfolio',{n:cur.picked + 1}))
  }
  if (key === 'backTo3d') return change(showScene)
  if (key === 'useTake') {
    dlg.close()
    return showTake(i)
  }
}
document.addEventListener('input', e => {
  if (e.target.id === 'styleName') {
    const d = (brief || cur).styleDraft
    d.title = e.target.value
    markDirty()
    $('[data-do=styleSave]').disabled = !d.refs.length || !d.title.trim()
    return
  }
  if (e.target.id !== 'mix') return
  if (!e.target.dataset.dragging) {
    record()
    e.target.dataset.dragging = 'true'
  }
  cur.s.treatment.mix = Number(e.target.value)
  syncAmount(e.target, cur.s.treatment.mix)
  markDirty()
  updateFramePreview()
})
document.addEventListener('change', e => {
  if (e.target.id === 'promptWriter') {
    writerId = e.target.value
    try { localStorage.setItem('mogup-writer',writerId) } catch {}
  }
  if (e.target.id === 'mix') delete e.target.dataset.dragging
})
