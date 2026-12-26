// Fonts of the text on mockups: the ones that ship with Mogup (printFonts), Google Fonts and the ones of this computer.
// A layer keeps the name in `font`. `fontSource:'system'` marks a font chosen from this computer, `fontStyle` is a
// chosen style such as '700i'. Layers without these fields are drawn exactly as before.
const googleFonts = new Map(googleFontRows.map(row => {
  const [name, category, styles, cyrillic] = row.split('|'), [plain, italic] = styles.split('/')
  return [name, { name, category, cyrillic: !!cyrillic, styles: [...[...plain].map(d => d + '00'), ...[...italic].map(d => d + '00i')] }]
}))
const variableFonts = ['Geist', 'Inter', 'Roboto'], allWeights = [1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => n + '00')
const plainStyles = ['400', '400i', '700', '700i']
const weightNames = { 100: 'Thin', 200: 'Extra Light', 300: 'Light', 400: 'Regular', 500: 'Medium', 600: 'Semibold', 700: 'Bold', 800: 'Extra Bold', 900: 'Black' }
const styleLabel = style => (weightNames[parseInt(style)] + (style.endsWith('i') ? ' Italic' : '')).replace('Regular Italic', 'Italic')
const validStyle = style => typeof style === 'string' && /^[1-9]00i?$/.test(style)

function fontKind(layer) {
  if (layer.fontSource === 'system') return 'system'
  const name = layer.font || 'Arial'
  return printFonts.includes(name) ? 'own' : googleFonts.has(name) ? 'google' : 'system'
}
function fontStyles(name, kind) {
  if (kind === 'google') return googleFonts.get(name).styles
  if (kind === 'system') return computerFonts?.get(name) || plainStyles
  return variableFonts.includes(name) ? allWeights : googleFonts.get(name)?.styles || plainStyles
}
// The same slant first, then the closest weight. Of two equally close ones the heavier wins.
function nearestStyle(styles, wanted) {
  const far = style => (style.endsWith('i') === wanted.endsWith('i') ? 0 : 2000) + Math.abs(parseInt(style) - parseInt(wanted) - 1)
  return styles.reduce((best, style) => far(style) < far(best) ? style : best)
}
const chosenStyle = (layer, weight) => validStyle(layer.fontStyle) ? layer.fontStyle : String(weight)
const cssName = name => '"' + String(name).replace(/["\\\n\r\f]/g, '\\$&').replace(/[\n\r\f]/g, ' ') + '"'
// Its own name for each style: a font of the same name installed on the computer never takes its place.
const googleFace = (name, style) => 'Google ' + name + ' ' + style
// The font of a layer for a canvas. weight is what this kind of text had before a style could be chosen.
function layerFont(o, key, weight, size, rest = '') {
  const layer = o.layers[key], kind = fontKind(layer), name = printFont(o, key)
  let style = chosenStyle(layer, weight), family = cssName(name) + rest
  if (kind === 'google') {
    style = nearestStyle(fontStyles(name, kind), style)
    askGoogle(name, style, o[key], true)
    family = cssName(googleFace(name, style)) + ', Arial, sans-serif'
  } else if (kind === 'system') family = cssName(name) + ', Arial, sans-serif'
  else if (validStyle(layer.fontStyle)) style = nearestStyle(fontStyles(name, kind), style)
  return (style.endsWith('i') ? 'italic ' : '') + parseInt(style) + ' ' + size + 'px ' + family
}
// The weight a layer is drawn with until a person chooses a style.
function layerWeight(o, key) {
  const role = printRole(o, key)
  return role === 'logo' ? 900 : role === 'caption' ? 600 : o.layers[key].sampleText ? o.layers[key].weight || 700 : 700
}
const layerStyle = (o, key) => nearestStyle(fontStyles(printFont(o, key), fontKind(o.layers[key])), chosenStyle(o.layers[key], layerWeight(o, key)))

// Google Fonts. The editor's own server downloads the files and keeps them on the disk.
const googleFiles = new Map()
let googleDown = false
const fontRanges = text => text.split(',').map(part => {
  const [from, to = from] = part.trim().slice(2).split('-')
  return [parseInt(from.replaceAll('?', '0'), 16), parseInt(to.replaceAll('?', 'F'), 16)]
})
const inRanges = (ranges, char) => ranges.some(([from, to]) => char.codePointAt() >= from && char.codePointAt() <= to)
const visible = text => [...new Set(String(text).replace(/[\s\p{Cf}\p{Mn}]/gu, ''))]
// Starts what is still to load for this text. Returns the running job, or null when nothing is left to wait for.
// drawn: a picture uses the font, so it is drawn again after the load. again: try once more after a failure.
function askGoogle(name, style, text, drawn, again) {
  const key = name + ' ' + style
  let entry = googleFiles.get(key)
  if (!entry) googleFiles.set(key, entry = { name, style, list: null, done: new Set(), job: null, failed: false, drawn: false })
  if (drawn) entry.drawn = true
  if (entry.job) return entry.job
  const need = visible(text + 'A').filter(char => !entry.done.has(char))
  if (!need.length || entry.failed && !again) return null
  entry.failed = false
  return entry.job = loadGoogle(entry, need).then(() => {
    need.forEach(char => entry.done.add(char))
    googleDown = false
  }, () => { entry.failed = googleDown = true }).then(() => {
    entry.job = null
    if (entry.drawn) fontArrived()
  })
}
async function loadGoogle(entry, need) {
  const signal = AbortSignal.timeout(20000)
  if (!entry.list) {
    const response = await fetch('/fonts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ family: entry.name, style: entry.style }), signal })
    if (!response.ok) throw Error('HTTP ' + response.status)
    entry.list = (await response.json()).map(({ file, range }) => ({ file, range, ranges: fontRanges(range) }))
  }
  // A face joins the page only with its file, so a canvas never starts a load of its own.
  // One lost file must not end the wait for the others.
  const parts = await Promise.allSettled(entry.list.filter(part => !part.loaded && need.some(char => inRanges(part.ranges, char))).map(async part => {
    const response = await fetch('/fonts/' + part.file, { signal })
    if (!response.ok) throw Error('HTTP ' + response.status)
    const face = new FontFace(googleFace(entry.name, entry.style), await response.arrayBuffer(),
      { weight: String(parseInt(entry.style)), style: entry.style.endsWith('i') ? 'italic' : 'normal', unicodeRange: part.range })
    document.fonts.add(await face.load())
    part.loaded = true
  }))
  const lost = parts.find(part => part.status === 'rejected')
  if (lost) throw lost.reason
}
let fontTimer
// Several files often arrive together: the pictures are drawn again once.
function fontArrived() {
  fontLoads++
  clearTimeout(fontTimer)
  fontTimer = setTimeout(function redrawn() {
    if (!render) return
    if (page !== 'editor') {
      // Drawing the page again would take the field a person types in.
      const field = document.activeElement
      if (field?.closest('input, select, textarea') && $('#overview').contains(field)) return fontTimer = setTimeout(redrawn, 500)
      return overview()
    }
    if (layerFonts([cur.s]).some(f => f.kind !== 'own')) {
      stopRT()
      rtFrames = {}
      rtPresented = lastFinal = null
    }
    if (panel === 'overlay') return redraw()
    sidebar()
    draw()
    showFontNote()
  }, 60)
}
addEventListener('online', () => {
  for (const entry of googleFiles.values()) entry.failed = false
  if (googleDown) fontArrived()
  googleDown = false
})

// Fonts of this computer. The list needs a permission in a browser; a known name works without it.
let computerFonts = null, computerJob = null
const canListFonts = 'queryLocalFonts' in window
const wordWeights = [[/thin|hairline/, 1], [/(extra|ultra) ?light/, 2], [/light/, 3], [/medium/, 5], [/(semi|demi)( ?bold)?/, 6], [/(extra|ultra) ?bold|heavy/, 8], [/black/, 9], [/bold/, 7]]
function namedStyle(text) {
  const name = text.toLowerCase()
  // A canvas picks a font by its family, weight and slant only: the widths of one family cannot be told apart.
  if (/cond|narrow|compress|expand|extended|wide/.test(name)) return null
  const weight = /\bw([1-9])\b/.exec(name)?.[1] || wordWeights.find(([word]) => word.test(name))?.[1] || 4
  return weight + '00' + (/italic|oblique/.test(name) ? 'i' : '')
}
function readComputerFonts() {
  if (!canListFonts) return Promise.resolve(false)
  return computerJob ??= queryLocalFonts().then(list => {
    // Chrome answers a refused permission with an empty list.
    if (!list.length) throw Error('No fonts')
    const found = new Map()
    for (const { family, style } of list) {
      if (/^[.@]/.test(family) || printFonts.includes(family)) continue
      const known = found.get(family) || new Set(), named = namedStyle(style)
      if (named) known.add(named)
      found.set(family, known)
    }
    computerFonts = new Map([...found].sort(([a], [b]) => a.localeCompare(b)).map(([name, styles]) => [name, styles.size ? [...styles].sort() : ['400']]))
    installedFonts.clear()
    return true
  }).catch(() => { computerJob = null; return false })
}
async function mayListFonts() {
  if (!canListFonts) return false
  try { return (await navigator.permissions.query({ name: 'local-fonts' })).state === 'granted' } catch { return false }
}
const installedFonts = new Map()
const probe = document.createElement('canvas').getContext('2d')
function probeWidth(text, family) {
  probe.font = '72px ' + family
  return probe.measureText(text).width
}
const baseFonts = ['monospace', 'serif', 'sans-serif']
function installedFont(name) {
  if (computerFonts?.has(name)) return true
  if (!installedFonts.has(name)) {
    const text = 'mmmmmMWli10&@', family = cssName(name)
    installedFonts.set(name, baseFonts.some(base => probeWidth(text, family + ', ' + base) !== probeWidth(text, base)))
  }
  return installedFonts.get(name)
}
// A letter the font does not have comes from the font after it, so its width follows that font.
const lacksLetter = (name, char) => new Set(baseFonts.map(base => probeWidth(char, cssName(name) + ', ' + base))).size > 1

// What the texts of these scenes are set in.
function layerFonts(scenes) {
  return scenes.flatMap(s => (s?.items || []).flatMap(o => !o.layers ? [] : layerKeys(o).filter(key => key !== 'art' && o.layers[key] && !printImage(o[key])).map(key => {
    const name = printFont(o, key), kind = fontKind(o.layers[key])
    return { o, key, name, kind, text: String(o[key]) }
  })))
}
const fontJobs = (scenes, again) => layerFonts(scenes).filter(f => f.kind === 'google').map(f => askGoogle(f.name, layerStyle(f.o, f.key), f.text, true, again)).filter(Boolean)
// Export, Final and pictures for a model wait here. A font that cannot load ends the wait: fontNotes says so.
async function fontsReady(scenes) {
  await Promise.all(layerFonts(scenes).filter(f => f.kind === 'own').map(f => document.fonts.load(layerFont(f.o, f.key, layerWeight(f.o, f.key), 16), f.text).catch(() => {})))
  for (let jobs = fontJobs(scenes, true); jobs.length; jobs = fontJobs(scenes)) await Promise.all(jobs)
}
function googleReady({ o, key, name, text }) {
  const entry = googleFiles.get(name + ' ' + layerStyle(o, key))
  return !!entry && !entry.failed && visible(text).every(char => entry.done.has(char))
}
// Plain sentences about everything that is not drawn in the chosen font.
function fontNotes(fonts) {
  const missing = new Set(), failed = new Set(), loading = new Set(), letters = new Map()
  for (const { o, key, name, kind, text } of fonts) {
    let lost = []
    if (kind === 'google') {
      const entry = googleFiles.get(name + ' ' + layerStyle(o, key))
      if (entry?.failed) failed.add(name)
      else if (entry?.job) loading.add(name)
      else if (entry?.list) lost = visible(text).filter(char => !entry.list.some(part => inRanges(part.ranges, char)))
    } else if (kind === 'own') lost = googleFonts.get(name)?.cyrillic === false ? visible(text).filter(char => /\p{Script=Cyrillic}/u.test(char)) : []
    else if (!installedFont(name)) missing.add(name)
    else lost = visible(text).filter(char => lacksLetter(name, char))
    if (lost.length) letters.set(name, new Set([...(letters.get(name) || []), ...lost]))
  }
  const names = set => [...set].join(', ')
  return [
    missing.size && tr('fonts.missing', { font: names(missing) }),
    failed.size && tr('fonts.failed', { font: names(failed) }),
    loading.size && tr('fonts.loading', { font: names(loading) }),
    ...[...letters].map(([font, chars]) => tr('fonts.letters', { font, letters: [...chars].slice(0, 12).join(' ') + (chars.size > 12 ? ' …' : '') })),
  ].filter(Boolean)
}
const sceneFontNotes = scenes => fontNotes(layerFonts(scenes))
function showFontNote() {
  const note = $('#fontNote'), o = current()
  if (!note || !o?.layers[selected] || !o[selected]) return
  note.textContent = fontNotes(layerFonts([{ items: [o] }]).filter(f => f.key === selected)).join(' ')
  note.hidden = !note.textContent
}
// Once per opened project: a project from another computer can name fonts this one does not have.
function missingFontsToast(frames) {
  const missing = new Set(layerFonts(frames.map(f => f.s)).filter(f => f.kind === 'system' && !installedFont(f.name)).map(f => f.name))
  if (missing.size) toast(tr('fonts.missing', { font: [...missing].join(', ') }))
}

// The field of the text panel: the font, its style and a line about substitutions.
function fontField(o, key) {
  const name = printFont(o, key), kind = fontKind(o.layers[key]), current = layerStyle(o, key)
  if (kind === 'system' && !computerFonts) mayListFonts().then(yes => yes && readComputerFonts()).then(read => {
    if (read && page === 'editor' && $('#font') && !$('#panel').contains(document.activeElement)) inspector()
  })
  const styles = fontStyles(name, kind)
  return '<div class="fontField"><button type="button" id="font" class="outline" data-do="fontPicker" aria-haspopup="dialog" aria-label="' + tr('flow.font') + ': ' + esc(name) + '"><span>' + esc(name) + '</span>' + icon('ChevronDown', 14) + '</button>' +
    '<select id="fontStyle" aria-label="' + tr('fonts.style') + '"' + (styles.length < 2 ? ' disabled' : '') + '>' +
    styles.map(style => '<option value="' + style + '"' + (style === current ? ' selected' : '') + '>' + styleLabel(style) + '</option>').join('') + '</select></div>' +
    '<small id="fontNote" role="status" hidden></small>'
}
document.addEventListener('change', e => {
  if (e.target.id !== 'fontStyle' || !validStyle(e.target.value)) return
  const layer = current().layers[selected]
  if (layer) change(() => { layer.fontStyle = e.target.value })
})
function chooseFont(name, kind) {
  const o = current(), layer = o.layers[selected]
  // The font of the layer itself: a Russian headline is shown in Geist while the layer keeps the narrow font.
  if ((layer.font || 'Arial') === name && fontKind(layer) === kind) {
    // The same font again is a retry after a failed download, not an edit.
    if (kind === 'google') askGoogle(name, layerStyle(o, selected), o[selected], true, true)
    return showFontNote()
  }
  change(() => {
    layer.font = name
    if (kind === 'system') {
      layer.fontSource = 'system'
      // A browser thickens a font without a bold. Only the list tells which styles are real; Regular always is.
      layer.fontStyle = computerFonts?.has(name) ? nearestStyle(computerFonts.get(name), chosenStyle(layer, layerWeight(o, selected))) : '400'
    } else delete layer.fontSource
  })
  if (kind === 'google') askGoogle(name, layerStyle(o, selected), o[selected], true, true)
  showFontNote()
}
let fontTab = 'all'
function fontPicker() {
  const frame = cur, object = obj, layer = selected
  if (!current()?.layers[layer] || printImage(current()[layer])) return
  const hint = tr('fonts.search')
  modal(tr('flow.font'), '<div id="fontPicker" class="stack"><input type="search" aria-label="' + hint + '" placeholder="' + hint + '">' +
    '<div class="seg">' + [['all', tr('fonts.all')], ['google', tr('fonts.google')], ['system', tr('fonts.system')]].map(([tab, label]) => '<button type="button" data-font-tab="' + tab + '">' + label + '</button>').join('') + '</div>' +
    '<div class="fontList"></div><small role="status"></small></div>')
  const root = $('#fontPicker'), search = root.querySelector('input'), list = root.querySelector('.fontList'), status = root.querySelector('[role=status]')
  let rows = [], shown = 0
  const waiting = new Map()
  // Names are set in their own fonts. Only the ones that stay in view for a moment are loaded.
  const seen = new IntersectionObserver(entries => {
    for (const { target, isIntersecting } of entries) {
      clearTimeout(waiting.get(target))
      if (isIntersecting) waiting.set(target, setTimeout(() => {
        const { name } = rows[target.dataset.font], style = nearestStyle(googleFonts.get(name).styles, '400')
        seen.unobserve(target)
        Promise.resolve(askGoogle(name, style, name)).then(() => {
          if (!googleFiles.get(name + ' ' + style)?.failed) target.firstChild.style.font = (style.endsWith('i') ? 'italic ' : '') + parseInt(style) + ' 15px ' + cssName(googleFace(name, style)) + ', Inter, sans-serif'
          else tell()
        })
      }, 250))
    }
  }, { root: list })
  function tell() {
    status.textContent = fontTab === 'system' && !computerFonts ? computerJob ? tr('fonts.reading') : tr('fonts.noList')
      : !rows.length ? tr('app.noMatches')
      : fontTab !== 'system' && (googleDown || !navigator.onLine) ? tr('fonts.offline') : ''
    status.hidden = !status.textContent
  }
  function mark() {
    const o = current(), name = printFont(o, layer), kind = fontKind(o.layers[layer])
    for (const button of list.children) {
      const font = rows[button.dataset.font], on = font.name === name && font.kind === kind
      button.classList.toggle('on', on)
      button.setAttribute('aria-pressed', on)
    }
  }
  function more() {
    const from = shown
    shown = Math.min(rows.length, shown + 60)
    list.insertAdjacentHTML('beforeend', rows.slice(from, shown).map(({ name, kind }, i) => '<button type="button" data-font="' + (from + i) + '"><span' +
      (kind === 'google' ? '' : ' style="font:15px ' + esc(cssName(name)) + ', Inter, sans-serif"') + '>' + esc(name) + '</span><small>' +
      (kind === 'own' ? '' : kind === 'google' ? tr('fonts.google') : tr('fonts.system')) + '</small></button>').join(''))
    for (const button of [...list.children].slice(from)) if (rows[button.dataset.font].kind === 'google') seen.observe(button)
    mark()
  }
  function fill() {
    const query = search.value.trim().toLowerCase(), tab = fontTab
    const own = tab === 'all' ? printFonts.map(name => ({ name, kind: 'own' })) : []
    const google = tab === 'system' ? [] : [...googleFonts.keys()].filter(name => !printFonts.includes(name)).map(name => ({ name, kind: 'google' }))
    const system = tab === 'google' ? [] : [...(computerFonts?.keys() || [])].map(name => ({ name, kind: 'system' }))
    rows = [...own, ...google, ...system]
    if (query) {
      const at = ({ name }) => { const n = name.toLowerCase(); return n === query ? 0 : n.startsWith(query) ? 1 : n.includes(query) ? 2 : 3 }
      rows = rows.map(font => [at(font), font]).filter(([rank]) => rank < 3).sort((a, b) => a[0] - b[0]).map(([, font]) => font)
      // Without the list a font of the computer is found by its exact name.
      const typed = search.value.trim()
      if (tab !== 'google' && !computerFonts && !printFonts.includes(typed) && !baseFonts.includes(query) && installedFont(typed)) rows.unshift({ name: typed, kind: 'system' })
    }
    seen.disconnect()
    waiting.forEach(clearTimeout)
    waiting.clear()
    list.replaceChildren()
    list.scrollTop = shown = 0
    more()
    tell()
    for (const button of root.querySelectorAll('[data-font-tab]')) {
      button.classList.toggle('on', button.dataset.fontTab === tab)
      button.setAttribute('aria-pressed', button.dataset.fontTab === tab)
    }
  }
  async function readList() {
    const job = readComputerFonts()
    tell()
    await job
    if (root.isConnected) fill()
  }
  search.oninput = fill
  list.onscroll = () => { if (shown < rows.length && list.scrollTop + list.clientHeight > list.scrollHeight - 400) more() }
  root.onclick = e => {
    const tab = e.target.closest('[data-font-tab]'), button = e.target.closest('[data-font]')
    if (tab) {
      fontTab = tab.dataset.fontTab
      fill()
      if (fontTab === 'system' && !computerFonts) readList()
    }
    if (!button) return
    // Undo or a change of the frame can leave the window without its text.
    if (cur !== frame || obj !== object || selected !== layer || !current()?.layers[layer]) return dlg.close()
    const { name, kind } = rows[button.dataset.font]
    chooseFont(name, kind)
    mark()
  }
  root.onkeydown = e => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' || !list.children.length) return
    e.preventDefault()
    const down = e.key === 'ArrowDown', on = document.activeElement
    const next = !list.contains(on) ? down && list.firstElementChild : down ? on.nextElementSibling : on.previousElementSibling || search
    next?.focus?.()
  }
  dlg.addEventListener('close', () => {
    seen.disconnect()
    waiting.forEach(clearTimeout)
  }, { once: true })
  fill()
  search.focus()
  if (!computerFonts) mayListFonts().then(yes => { if ((yes || fontTab === 'system') && root.isConnected) readList() })
}
