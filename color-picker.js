// One color picker and one code field for every <input type="color">, the same in every system.
// The input stays the source of the value: the picker and the field write into it and send its own input and change,
// so the code behind a color does not know how it was chosen. An input with data-adds-color adds a new color:
// it gets one change when the picker closes, not one for every try.
function hexField(value, label) {
  return '<input type="text" class="hexField" size="7" spellcheck="false" autocomplete="off" aria-label="' +
    esc(tr('color.code', {name:label})) + '" value="' + esc(value.toUpperCase()) + '">'
}
function parseHex(text) {
  const code = /^#?([\da-f]{3}|[\da-f]{6})$/i.exec(text.trim())?.[1].toLowerCase()
  return code ? '#' + (code.length === 3 ? code.replace(/./g, '$&$&') : code) : null
}
function hexToHsv(hex, old) {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
  const v = Math.max(r, g, b), d = v - Math.min(r, g, b)
  const h = !d ? old?.h ?? 0 : 60 * (v === r ? ((g - b) / d + 6) % 6 : v === g ? (b - r) / d + 2 : (r - g) / d + 4)
  // Gray has no hue and black has no saturation: the marks stay where they were.
  return { h, s:v ? d / v : old?.s ?? 0, v }
}
function hsvToHex({ h, s, v }) {
  return '#' + [5, 3, 1].map(n => {
    const k = (n + h / 60) % 6
    return Math.round(255 * (v - v * s * Math.max(0, Math.min(k, 4 - k, 1)))).toString(16).padStart(2, '0')
  }).join('')
}
;(() => {
  const roots = '#panel,#context,#overview,dialog', focusable = 'button,input,select,textarea,summary,[tabindex]'
  let picker, square, hue, code, open = null, draft = null, sampling = false
  const isColor = el => el?.tagName === 'INPUT' && el.type === 'color'
  const isCode = el => !!el?.classList?.contains('hexField')
  const typed = field => 'typed' in field.dataset
  const fieldOf = source => isCode(source.nextElementSibling) ? source.nextElementSibling : null
  const isUndo = e => (e.ctrlKey || e.metaKey) && !e.altKey && e.code === 'KeyZ'
  const send = (el, type) => el.dispatchEvent(new Event(type, { bubbles:true }))

  // A panel is drawn anew while a color is being chosen. A place finds the same color in the new panel,
  // and finds nothing once another frame, object or part has taken the panel over.
  function owner(source) {
    const { bind, target } = source.dataset
    return [page, cur, brief, kitPage, ...(target ? [] : bind ? [obj, part] : source.id === 'textInk' ? [obj, selected] : [])]
  }
  function locate(source) {
    const { bind, target, colorIndex, kitColor } = source.dataset
    return { source, root:source.closest(roots), owner:owner(source), selector:source.id ? '#' + source.id :
      bind ? '[type=color][data-bind="' + bind + '"]' + (target ? '[data-target="' + target + '"]' : ':not([data-target])') :
      colorIndex != null ? '[data-color-index="' + colorIndex + '"]' : kitColor != null ? '[data-kit-color="' + kitColor + '"]' : '' }
  }
  function resolve(place) {
    if (owner(place.source).some((v, i) => v !== place.owner[i])) return null
    if (place.source.isConnected) return place.source
    const next = place.selector && place.root?.isConnected ? place.root.querySelector(place.selector) : null
    // The step of undo this change has already recorded.
    if (next) for (const key of ['dirty', 'editing']) if (key in place.source.dataset) next.dataset[key] = place.source.dataset[key]
    if (next) place.source = next
    return next
  }
  function keepFocus(fn) {
    const was = document.activeElement, root = was?.closest(roots)
    const at = root && !picker?.contains(was) ? [...root.querySelectorAll(focusable)].indexOf(was) : -1
    fn()
    if (at < 0 || was.isConnected) return
    const now = root.querySelectorAll(focusable)[at]
    if (now?.tagName !== was.tagName || now.className !== was.className) return
    now.focus({ preventScroll:true })
    if (isCode(now)) now.select()
  }
  // A redraw must not replace the button that is being pressed.
  function afterPress(fn) {
    const go = () => {
      for (const type of ['pointerup', 'pointercancel']) removeEventListener(type, go, true)
      setTimeout(fn)
    }
    for (const type of ['pointerup', 'pointercancel']) addEventListener(type, go, true)
  }
  // The same, but a button that is clicked, such as Save, already finds the change made.
  function beforeClick(fn) {
    let made = false
    const once = () => {
      removeEventListener('click', click, true)
      if (!made) { made = true; fn() }
    }
    const click = e => { if (e.target.closest?.('button')) once() }
    addEventListener('click', click, true)
    afterPress(once)
  }

  // Code fields in the panels.
  function applyCode(field, pressed) {
    if (!typed(field)) return
    const place = draft.place, source = resolve(place), hex = parseHex(field.value)
    delete field.dataset.typed
    draft = null
    watch()
    if (!source) return
    if (!hex || hex === source.value) return void (field.value = source.value.toUpperCase())
    source.value = hex
    // A code is one finished value, so the light maps may be rebuilt at once.
    source.dataset.worldCommit = '1'
    send(source, 'input')
    delete source.dataset.worldCommit
    const finish = () => {
      const now = source.isConnected ? source : resolve(place)
      if (now) keepFocus(() => send(now, 'change'))
    }
    pressed ? afterPress(finish) : finish()
  }
  function dropCode(field) {
    if (!typed(field)) return
    delete field.dataset.typed
    field.value = draft.place.source.value.toUpperCase()
    draft = null
    watch()
  }

  // The picker.
  function build() {
    picker = document.createElement('div')
    picker.className = 'colorPicker'
    picker.popover = 'manual'
    picker.setAttribute('role', 'dialog')
    picker.setAttribute('aria-label', tr('color.picker'))
    picker.innerHTML = '<div class="colorSquare" tabindex="0" role="slider" aria-valuemin="0" aria-valuemax="100" aria-label="' + tr('color.square') + '"><i></i></div>' +
      '<div class="colorTools">' + ('EyeDropper' in window ? '<button type="button" class="ico" title="' + tr('color.pipette') + '" aria-label="' + tr('color.pipette') + '">' + icon('ColorDropper', 18) + '</button>' : '') +
      '<input type="range" class="colorHue" min="0" max="360" aria-label="' + tr('color.hue') + '"></div>' +
      '<div class="colorCode"><i></i>' + hexField('', tr('color.picker')) + '<span aria-hidden="true">HEX</span></div>'
    square = picker.querySelector('.colorSquare')
    hue = picker.querySelector('.colorHue')
    code = picker.querySelector('.hexField')
    const at = e => {
      const r = square.getBoundingClientRect(), part = v => Math.max(0, Math.min(1, v))
      pick({ s:part((e.clientX - r.left) / r.width), v:1 - part((e.clientY - r.top) / r.height) })
    }
    square.onpointerdown = e => {
      if (e.button !== 0) return
      e.preventDefault()
      square.focus({ preventScroll:true })
      square.setPointerCapture(e.pointerId)
      square.onpointermove = at
      at(e)
    }
    square.onlostpointercapture = () => {
      square.onpointermove = null
      done()
    }
    square.onkeyup = square.onblur = () => { if (!square.onpointermove && !dragsHue) done() }
    // A press on the hue moves the focus there after its first change: the drag that follows is the same step of undo.
    let dragsHue = false
    hue.onpointerdown = () => { done(); dragsHue = true }
    hue.onpointerup = hue.onpointercancel = hue.onlostpointercapture = () => { dragsHue = false }
  }
  function paint() {
    const { h, s, v } = open.hsv, hex = hsvToHex(open.hsv)
    picker.style.setProperty('--hue', 'hsl(' + h + ' 100% 50%)')
    picker.style.setProperty('--now', hex)
    picker.style.setProperty('--x', s * 100 + '%')
    picker.style.setProperty('--y', (1 - v) * 100 + '%')
    square.setAttribute('aria-valuenow', Math.round(s * 100))
    square.setAttribute('aria-valuetext', tr('color.squareValue', { s:Math.round(s * 100), b:Math.round(v * 100) }))
    hue.value = h
    if (!typed(code)) code.value = hex.toUpperCase()
  }
  function mount(source) {
    // Outside an open window nothing can be pressed, not even in the top layer.
    ;(source.closest('dialog[open]') || document.body).append(picker)
    picker.showPopover()
  }
  function position() {
    const source = resolve(open.place), r = (source?.closest('label') || source)?.getBoundingClientRect()
    if (!r?.width) return
    const w = picker.offsetWidth, h = picker.offsetHeight, edge = 8, gap = 6
    const top = r.bottom + gap + h <= innerHeight - edge ? r.bottom + gap : r.top - gap - h
    // On the right half of the window it lines up with the right edge of the field, clear of the tabs of the panel.
    const left = r.left + r.right > innerWidth ? r.right - w : r.left
    picker.style.left = Math.max(edge, Math.min(left, innerWidth - w - edge)) + 'px'
    picker.style.top = Math.max(edge, Math.min(top, innerHeight - h - edge)) + 'px'
  }
  function show(source) {
    if (open) close()
    if (!picker) build()
    open = { place:locate(source), start:source.value, hsv:hexToHsv(source.value), adds:'addsColor' in source.dataset, live:false, focus:square }
    source.scrollIntoView({ block:'nearest' })
    delete code.dataset.typed
    mount(source)
    paint()
    position()
    square.focus({ preventScroll:true })
    watch()
  }
  function pick(change) {
    Object.assign(open.hsv, change)
    paint()
    if (open.adds) return void (open.touched = true)
    const source = resolve(open.place), hex = hsvToHex(open.hsv)
    if (!source) return close()
    if (source.value === hex) return
    open.live = true
    source.value = hex
    send(source, 'input')
  }
  // The end of one drag or key press: one step of undo.
  function done(pressed) {
    if (!open?.live) return
    open.live = false
    const { place } = open, finish = () => {
      const source = place.source.isConnected ? place.source : resolve(place)
      if (source) send(source, 'change')
    }
    pressed ? afterPress(finish) : finish()
  }
  // False when the code in the picker is wrong; the earlier one is back in the field.
  function applyPicked() {
    if (!typed(code)) return true
    const hex = parseHex(code.value)
    delete code.dataset.typed
    hex ? pick(hexToHsv(hex, open.hsv)) : paint()
    return !!hex
  }
  function close({ pressed = false, focus = false } = {}) {
    applyPicked()
    if (!open) return
    done(pressed)
    if (!open) return
    const { place, adds, touched, hsv } = open, source = resolve(place)
    open = null
    if (picker.matches(':popover-open')) picker.hidePopover()
    picker.remove()
    watch()
    if (!source) return
    if (focus) source.focus({ preventScroll:true })
    if (adds && touched) {
      const add = () => {
        const now = resolve(place)
        if (!now) return
        now.value = hsvToHex(hsv)
        keepFocus(() => { send(now, 'input'); send(now, 'change') })
      }
      pressed ? beforeClick(add) : add()
    }
  }
  function cancel() {
    square.onpointermove = null
    delete code.dataset.typed
    if (open.adds) open.touched = false
    else pick(hexToHsv(open.start, open.hsv))
    close({ focus:true })
  }
  async function sample() {
    const { place } = open
    sampling = true
    try {
      const { sRGBHex } = await new EyeDropper().open()
      if (open?.place !== place) return
      pick(hexToHsv(parseHex(sRGBHex), open.hsv))
      done()
    } catch {} // closed without a choice
    finally { sampling = false }
  }

  // Follows the redraws of the panels while a color or a code is being chosen.
  const observer = new MutationObserver(() => {
    if (draft && !draft.field.isConnected) {
      const old = draft.field, source = resolve(draft.place), field = source && fieldOf(source)
      // The focus is lost with the old field, or is already back in the new one.
      if (field && [document.body, field].includes(document.activeElement)) {
        field.value = old.value
        field.dataset.typed = ''
        draft.field = field
        field.focus({ preventScroll:true })
        field.setSelectionRange(old.selectionStart, old.selectionEnd)
      } else draft = null
    }
    if (open) {
      const source = resolve(open.place)
      if (!source) close()
      else {
        if (!picker.isConnected) {
          mount(source)
          open.focus.focus({ preventScroll:true })
        }
        if (!open.adds && !open.live && source.value !== hsvToHex(open.hsv)) {
          open.hsv = hexToHsv(source.value, open.hsv)
          paint()
        }
      }
    }
    watch()
  })
  function watch() {
    observer.disconnect()
    if (open || draft) observer.observe(document.body, { childList:true, subtree:true })
  }

  // The window comes before every other listener of the page, so a key or a press meant for a color goes no further.
  addEventListener('click', e => {
    if (e.target.closest?.('.colorPicker .ico')) return void sample()
    if (!isColor(e.target)) return
    e.preventDefault()
    open && resolve(open.place) === e.target ? close() : show(e.target)
  }, true)
  addEventListener('pointerdown', e => {
    if (draft && e.target !== draft.field) applyCode(draft.field, true)
    if (!open || sampling || picker.contains(e.target)) return
    // The click on the same swatch closes the picker itself.
    const { source } = open.place
    if (e.target === source || !isCode(e.target) && e.target.closest?.('label')?.control === source) return
    close({ pressed:true })
  }, true)
  addEventListener('input', e => {
    const el = e.target
    if (isColor(el)) {
      const field = fieldOf(el)
      if (field && !typed(field)) field.value = el.value.toUpperCase()
    }
    const inside = open && picker.contains(el)
    if (!inside && !isCode(el)) return
    e.stopImmediatePropagation()
    if (el === hue) return pick({ h:hue.valueAsNumber })
    el.dataset.typed = ''
    if (!inside && draft?.field !== el) {
      draft = { field:el, place:locate(el.previousElementSibling) }
      watch()
    }
  }, true)
  addEventListener('change', e => {
    if (!isCode(e.target) && !(open && picker.contains(e.target))) return
    e.stopImmediatePropagation()
    if (e.target === hue) done()
  }, true)
  addEventListener('focusin', e => {
    if (open && picker.contains(e.target)) open.focus = e.target
  }, true)
  // Every click selects the whole code, so typing or pasting replaces it. Once a code is being typed a click places
  // the caret, and a drag always selects a part.
  let pressedAt = null
  addEventListener('pointerdown', e => {
    pressedAt = isCode(e.target) ? [e.clientX, e.clientY] : null
    // A drag that starts on selected text would move the text instead of selecting a part of it.
    // A field that was left still remembers its selection, and only a focused one lets it go.
    if (!pressedAt || e.button || e.shiftKey) return
    e.target.focus({ preventScroll:true })
    e.target.setSelectionRange(0, 0)
  }, true)
  addEventListener('mouseup', e => {
    const field = e.target
    if (e.button || e.shiftKey || !isCode(field) || !pressedAt || typed(field)) return
    if (Math.hypot(e.clientX - pressedAt[0], e.clientY - pressedAt[1]) > 3) return
    // Without this the browser places its own caret when the button is released. A timer would come too late:
    // on a busy page a paste gets ahead of it.
    e.preventDefault()
    field.select()
  }, true)
  // Paste from the menu of the right button replaces the whole code too.
  addEventListener('contextmenu', e => { if (isCode(e.target) && !typed(e.target)) e.target.select() }, true)
  addEventListener('focusout', e => {
    const field = e.target
    if (!isCode(field) || !typed(field)) return
    // Not at once: the next control takes the focus first, and a redraw may be what removes the field.
    setTimeout(() => {
      if (!field.isConnected || !typed(field) || document.activeElement === field && document.hasFocus()) return
      if (field === code) { applyPicked(); done() }
      else applyCode(field)
    })
  }, true)
  addEventListener('close', e => { if (open && e.target.contains?.(open.place.source)) close() }, true)
  addEventListener('resize', () => { if (open) position() })
  addEventListener('scroll', e => { if (open && !picker.contains(e.target)) position() }, true)

  function undo(e) {
    if (page !== 'editor' || dlg.open) return
    e.preventDefault()
    e.stopImmediatePropagation()
    keepFocus(() => run(e.shiftKey ? 'redo' : 'undo'))
  }
  function pickerKey(e) {
    const el = e.target, step = e.shiftKey ? .1 : .01, { s, v } = open.hsv
    if (isUndo(e)) return el === code && typed(code) ? e.stopImmediatePropagation() : undo(e)
    if (e.ctrlKey || e.metaKey) return
    e.stopImmediatePropagation()
    if (e.key === 'Escape') {
      e.preventDefault()
      if (!typed(code)) return cancel()
      delete code.dataset.typed
      paint()
      return code.select()
    }
    if (e.key === 'Enter' && el.tagName !== 'BUTTON') {
      e.preventDefault()
      return applyPicked() ? close({ focus:true }) : code.select()
    }
    if (e.key === 'Tab') {
      const list = [...picker.querySelectorAll(focusable)], at = list.indexOf(el) + (e.shiftKey ? -1 : 1)
      e.preventDefault()
      const next = list.at(at % list.length)
      next.focus()
      if (next === code) code.select()
      return
    }
    const move = el === square && { ArrowLeft:{ s:s - step }, ArrowRight:{ s:s + step }, ArrowUp:{ v:v + step }, ArrowDown:{ v:v - step } }[e.key]
    if (!move) return
    e.preventDefault()
    const [key, value] = Object.entries(move)[0]
    pick({ [key]:Math.max(0, Math.min(1, value)) })
  }
  addEventListener('keydown', e => {
    if (e.isComposing) return
    const el = e.target
    if (open && picker.contains(el)) return pickerKey(e)
    if (open && e.key === 'Escape') {
      e.preventDefault()
      e.stopImmediatePropagation()
      return cancel()
    }
    if (isColor(el) && isUndo(e)) return undo(e)
    if (!isCode(el)) return
    if (isUndo(e) && !typed(el)) return undo(e)
    if (e.key !== 'Enter' && e.key !== 'Escape') return
    e.preventDefault()
    e.stopImmediatePropagation()
    if (e.key === 'Escape') {
      dropCode(el)
      return el.blur()
    }
    applyCode(el)
    if (el.isConnected) el.select()
  }, true)
})()
