// A redraw replaces the old elements, so a CSS transition has nothing to start from. motionBefore() remembers
// the old state of a part of the page, motionAfter() compares it with the new markup and starts only the motion of
// what really changed. Repeating the same redraw starts nothing. All durations and curves are in motion.css.
const stillMotion = matchMedia('(prefers-reduced-motion: reduce)')
const motionSwitches = '.seg,header .tools,#panel nav,#rtModes,.mapTabs,.filters'
// Parts that fade out in place, and parts that travel when their order changes.
const motionLeaves = '.popover,.quickActions,.selectionAdd,.handle,.sceneItem,#takeStrip'
const motionTravels = '.sceneItem,.card,.boardTile'
const motionIds = new WeakMap()
let motionCount = 0
// A name for a scene object or a frame that survives a redraw.
function motionId(owner) {
  if (!motionIds.has(owner)) motionIds.set(owner, ++motionCount)
  return motionIds.get(owner)
}
// The same action can stand in several places, so a repeated name gets a number.
function motionNames(root, selector, name) {
  const found = new Map()
  for (const el of [...root.matches(selector) ? [root] : [], ...root.querySelectorAll(selector)]) {
    if (el.closest('.leaving')) continue
    let key = name(el), n = 1
    while (found.has(key)) key = name(el) + ' #' + ++n
    found.set(key, el)
  }
  return found
}
const motionAction = el => el.dataset.do || el.dataset.board || el.dataset.fit
const motionStates = root => motionNames(root, '[data-do],[data-board],[data-fit],[data-handle][data-axis],[data-orbit],#axis',
  el => motionAction(el) || [el.id, el.dataset.handle, el.dataset.axis, el.dataset.orbit].join(':'))
const motionParts = root => motionNames(root, '[data-motion]', el => el.dataset.motion)
const motionGroups = root => motionNames(root, motionSwitches, el => {
  const first = el.querySelector('[data-do],[data-board],[data-fit]')
  return first ? motionAction(first) : el.className
})
const isAxis = el => el.matches('[data-axis],[data-orbit],.axisKnob')
function motionState(el) {
  return {hover: isAxis(el) && el.matches(':hover,.hovered'), on: el.classList.contains('on'), chosen: el.classList.contains('chosen'),
    active: el.classList.contains('active'), expanded: el.getAttribute('aria-expanded'), pressed: el.getAttribute('aria-pressed'), move: el.getAttribute('data-move')}
}
function setMotionState(el, state) {
  for (const name of ['on', 'chosen', 'active']) el.classList.toggle(name, state[name])
  for (const [name, value] of [['aria-expanded', state.expanded], ['aria-pressed', state.pressed], ['data-move', state.move]])
    value === null ? el.removeAttribute(name) : el.setAttribute(name, value)
}
function chosenOption(group) {
  const chosen = group.querySelectorAll(':scope > :is(.on,[aria-pressed=true])')
  return chosen.length === 1 ? chosen[0] : null
}
const optionName = el => motionAction(el) || el.id || el.textContent
const motionTime = (el, name) => el.getAnimations().find(a => a.animationName === name)?.currentTime

function motionBefore(root) {
  if (stillMotion.matches) return null
  const parts = new Map(), groups = new Map(), sizes = new Map()
  for (const [key, part] of motionParts(root)) {
    // The list of variants leaves together with the outline drawn around it.
    const leaves = part.matches(motionLeaves), el = part.closest('mogup-take-surface') || part
    parts.set(key, {el, leaves, travels: part.matches(motionTravels), time: motionTime(part, 'motion-enter') ?? motionTime(part, 'motion-drawer'),
      rect: leaves || part.matches(motionTravels) ? el.getBoundingClientRect() : null,
      opacity: leaves ? getComputedStyle(part).opacity : 1, scroll: el.scrollTop})
  }
  for (const [key, el] of motionGroups(root)) {
    const pill = el.querySelector(':scope > .pill'), chosen = chosenOption(el)
    if (chosen) groups.set(key, {name: optionName(chosen),moving: !!pill, rect: (pill || chosen).getBoundingClientRect()})
  }
  for (const [key, el] of motionNames(root, '[data-unfold]', el => el.dataset.unfold)) sizes.set(key, el.getBoundingClientRect().height)
  // The plus menu closes itself before the action redraws the canvas controls.
  const menu = root.querySelector('#selectionMenu:not(.leaving)'), menuRect = menu?.getBoundingClientRect()
  return {parts, groups, sizes, menu: menuRect?.width ? {el: menu, rect: menuRect, opacity: getComputedStyle(menu).opacity} : null,
    states: new Map([...motionStates(root)].map(([key, el]) => [key, motionState(el)])),
    leaving: [...root.querySelectorAll('.leaving')].map(el => ({el, time: motionTime(el, 'motion-leave')}))}
}
function motionAfter(root, old) {
  if (!old) return
  const parts = motionParts(root), kinds = new Set()
  for (const key of parts.keys()) if (old.parts.has(key)) kinds.add(key.split(':')[0])
  for (const [key, el] of parts) {
    const was = old.parts.get(key), travels = el.matches(motionTravels)
    // A list with no old rows left is another list, not a change of this one.
    if (!was) { if (!travels || kinds.has(key.split(':')[0])) el.classList.add('entering') }
    else if (was.time != null) resumeMotion(el, 'entering', was.time)
    else if (travels) glideFrom(el, was.rect)
  }
  for (const [key, was] of old.parts) {
    if (!parts.has(key) && was.leaves && (!was.travels || kinds.has(key.split(':')[0]))) retireMotion(root, was)
  }
  if (old.menu && !old.menu.el.isConnected) retireMotion(root, old.menu)
  for (const {el, time} of old.leaving) if (!el.isConnected) { root.append(el); resumeMotion(el, 'leaving', time) }
  for (const [key, el] of motionNames(root, '[data-unfold]', el => el.dataset.unfold)) {
    const height = old.sizes.get(key)
    if (height) unfoldFrom(el, height)
  }
  for (const [key, el] of motionGroups(root)) {
    const was = old.groups.get(key), chosen = chosenOption(el)
    if (was && chosen && (was.name !== optionName(chosen) || was.moving)) slidePill(el, chosen, was.rect)
  }
  // Give the new element its old state for one style pass. The ordinary CSS transition does the rest.
  const changes = []
  for (const [key, el] of motionStates(root)) {
    const was = old.states.get(key)
    if (!was) continue
    const now = motionState(el)
    if (was.hover) {
      if (!now.active) el.classList.add('hovered')
      continue
    }
    if (['on', 'chosen', 'active', 'expanded', 'pressed', 'move'].some(name => was[name] !== now[name])) changes.push([el, was, now])
  }
  if (!changes.length) return
  root.classList.add('carrying')
  for (const [el, was] of changes) setMotionState(el, was)
  root.getBoundingClientRect()
  root.classList.remove('carrying')
  for (const [el, , now] of changes) setMotionState(el, now)
}
// The part already has its new content and grows or shrinks to it from its old height.
function unfoldFrom(el, height) {
  el.classList.remove('unfolding')
  if (stillMotion.matches || Math.abs(height - el.getBoundingClientRect().height) < 1) return
  el.style.setProperty('--from-height', height + 'px')
  el.classList.add('unfolding')
}
function swapHTML(root, html) {
  const old = motionBefore(root)
  root.innerHTML = html
  motionAfter(root, old)
}
function resumeMotion(el, name, time) {
  el.classList.add(name)
  for (const a of el.getAnimations()) if (/^motion-(enter|drawer|leave)$/.test(a.animationName)) a.currentTime = time
}

// The old element stays on top for a moment while it fades. It is only a picture: no names, no actions, no focus.
function retireMotion(root, {el, rect, opacity = 1, scroll = 0}) {
  if (!rect?.width) return
  el.classList.remove('entering', 'gliding', 'parked')
  el.classList.add('leaving')
  el.inert = true
  el.setAttribute('aria-hidden', 'true')
  el.removeAttribute('popover')
  el.removeAttribute('data-motion')
  for (const node of el.querySelectorAll('.entering')) node.classList.remove('entering')
  for (const node of [el, ...el.querySelectorAll('[data-do],[data-gesture],[popovertarget]')])
    for (const name of ['data-do', 'data-gesture', 'popovertarget']) node.removeAttribute(name)
  const button = el.querySelector('.shootOpen'), shape = el.querySelector('#takeSilhouette')
  if (button) {
    const spacer = document.createElement('i')
    spacer.style.cssText = 'flex:none;height:var(--take)'
    button.replaceWith(spacer)
    el.querySelector('.takeGlow').remove()
    shape.id += 'Leaving'
    el.querySelector('.takeShape').setAttribute('href', '#' + shape.id)
  }
  root.append(el)
  pinMotion(el, rect)
  el.style.opacity = opacity
  el.scrollTop = scroll
  // A field is found by its id, so the one that leaves gives it up and keeps the look the id gave it.
  for (const field of el.querySelectorAll('input[id],textarea[id],select[id]')) {
    const look = getComputedStyle(field)
    for (const name of ['display', 'width', 'height', 'minWidth', 'font', 'padding', 'border', 'borderRadius', 'background', 'color']) field.style[name] = look[name]
    field.removeAttribute('id')
  }
  // A hidden page never sends animationend.
  setTimeout(() => el.remove(), 400)
}
function pinMotion(el, rect) {
  Object.assign(el.style, {inset: 'auto', left: '0', top: '0', width: rect.width + 'px', height: rect.height + 'px'})
  const zero = el.getBoundingClientRect()
  Object.assign(el.style, {left: rect.left - zero.left + 'px', top: rect.top - zero.top + 'px'})
}
// For an element that is about to be emptied or hidden: a copy of it leaves instead.
function leaveCopy(el) {
  const rect = el.getBoundingClientRect()
  if (stillMotion.matches || !rect.width) return
  retireMotion(el.parentNode, {el: el.cloneNode(true), rect})
}

// The marker of the chosen option starts at its old place. The option itself is not moved.
function slidePill(group, chosen, from) {
  group.querySelector(':scope > .pill')?.remove()
  const to = chosen.getBoundingClientRect()
  if (!to.width || !from.width) return
  const pill = document.createElement('i')
  pill.className = 'pill'
  pill.setAttribute('aria-hidden', 'true')
  withoutTransition(chosen, () => {
    group.classList.remove('sliding')
    const look = getComputedStyle(chosen)
    for (const name of ['background', 'border', 'borderRadius', 'boxShadow']) pill.style[name] = look[name]
  })
  Object.assign(pill.style, {left: chosen.offsetLeft + 'px', top: chosen.offsetTop + 'px', width: to.width + 'px', height: to.height + 'px'})
  for (const [name, value] of [['--glide-x', from.left - to.left + 'px'], ['--glide-y', from.top - to.top + 'px'],
    ['--glide-w', from.width / to.width], ['--glide-h', from.height / to.height]]) pill.style.setProperty(name, value)
  group.prepend(pill)
  group.classList.add('sliding')
}
function withoutTransition(el, change) {
  if (!el) return change()
  el.style.setProperty('transition', 'none', 'important')
  change()
  el.getBoundingClientRect()
  el.style.removeProperty('transition')
}

// The layout changes at once; the parts then travel from where they were. The 3D view is painted a single time
// and only scaled; the chat line keeps its text size and stretches; everything else keeps its size.
function glideFrom(el, from) {
  const to = el.getBoundingClientRect()
  if (!from?.width || !to.width) return
  const scaled = el.matches('#photo,#overlay')
  let x = from.left - to.left, y = from.top - to.top
  if (Math.hypot(x, y) < 1 && Math.abs(from.width - to.width) < 1) return
  el.classList.remove('gliding')
  if (el.matches('#chat')) {
    el.style.width = from.width + 'px'
    x = from.left - el.getBoundingClientRect().left
    el.style.width = ''
  } else if (!scaled) x += (from.width - to.width) / 2
  for (const [name, value] of [['--glide-x', x + 'px'], ['--glide-y', y + 'px'], ['--glide-scale', scaled ? from.width / to.width : 1],
    ['--glide-from', from.width + 'px'], ['--glide-to', to.width + 'px']]) el.style.setProperty(name, value)
  el.classList.add('gliding')
}
function glide(selectors, change) {
  if (stillMotion.matches) return change()
  const find = () => selectors.map(selector => document.querySelector(selector)?.getBoundingClientRect())
  const from = find()
  change()
  selectors.forEach((selector, i) => {
    const el = document.querySelector(selector)
    if (el) glideFrom(el, from[i])
  })
}
// A new picture is measured in its final place, so it ends the travel of the view.
function endGlide() {
  for (const el of document.querySelectorAll('#work .gliding')) el.classList.remove('gliding')
}
// The side panels slide out over the view and back in.
function togglePanels(change) {
  const panels = [...document.querySelectorAll('#series,#panel')], from = panels.map(el => el.getBoundingClientRect())
  const halfway = panels.map(el => el.classList.contains('leaving'))
  panels.forEach(restPanel)
  glide(['#photo', '#overlay', '#context .dock', '#axis', '#rtModes', '#tools > .group', '.takeStripDock', '#work > #chat'], change)
  if (stillMotion.matches || innerWidth <= 750) return
  panels.forEach((el, i) => {
    const to = el.getBoundingClientRect()
    if (from[i].width && !to.width) {
      el.classList.add('leaving')
      el.inert = true
      pinMotion(el, from[i])
      setTimeout(() => { if (el.classList.contains('leaving')) restPanel(el) }, 600)
    } else if (to.width && (halfway[i] || !from[i].width)) {
      // Opened again before it was gone: it turns back from where it is.
      if (halfway[i]) el.style.setProperty('--from-x', from[i].left - to.left + 'px')
      el.classList.add('entering')
    }
  })
}
function restPanel(el) {
  el.removeAttribute('style')
  el.classList.remove('entering', 'leaving')
  el.inert = false
}

// Chrome keeps the pixels of the last moving frame, up to a pixel aside. Hidden and shown again inside one task,
// the part is painted anew in its place and the change itself is never seen.
function repaint(el) {
  const was = el.style.visibility
  el.style.visibility = 'hidden'
  el.getBoundingClientRect()
  el.style.visibility = was
}
document.addEventListener('transitionend', e => {
  if (!e.pseudoElement && /^(scale|translate)$/.test(e.propertyName) && e.target.matches('dialog[open],[popover],#context *')) repaint(e.target)
})
for (const type of ['animationend', 'animationcancel']) document.addEventListener(type, e => {
  const el = e.target
  if (/^motion-(enter|drawer)$/.test(e.animationName) && type === 'animationend') {
    el.matches('aside') ? restPanel(el) : el.classList.remove('entering')
    repaint(el)
  }
  if (e.animationName === 'motion-glide') { el.classList.remove('gliding'); repaint(el) }
  if (e.animationName === 'motion-unfold') el.classList.remove('unfolding')
  if (e.animationName === 'motion-leave' && type === 'animationend') el.matches('aside') ? restPanel(el) : el.remove()
  if (e.animationName === 'motion-pill' && el.parentNode) {
    const group = el.parentNode
    withoutTransition(chosenOption(group), () => { el.remove(); group.classList.remove('sliding') })
  }
})
// A new element under a still pointer is not hovered yet; the axis keeps its light until the pointer moves.
document.addEventListener('pointermove', e => {
  if (!e.buttons) for (const el of document.querySelectorAll('.hovered')) el.classList.remove('hovered')
}, {passive: true})
// A tick box shows its old state fading out over the new one. A switch slides by itself.
document.addEventListener('click', e => {
  const box = e.target.closest?.('input[type=checkbox]:not([role=switch])')
  if (!box || stillMotion.matches) return
  const checked = box.checked, name = ['data-do', 'data-role', 'data-pick', 'id'].find(key => box.hasAttribute(key))
  requestAnimationFrame(() => {
    const now = box.isConnected ? box : name && document.querySelector('input[type=checkbox][' + name + '="' + CSS.escape(box.getAttribute(name)) + '"]')
    if (!now || now.checked !== checked) return
    const rect = now.getBoundingClientRect()
    if (!rect.width) return
    const old = now.cloneNode()
    old.checked = !checked
    for (const key of ['id', 'data-pick']) old.removeAttribute(key)
    retireMotion(now.parentNode, {el: old, rect})
    now.classList.add('entering')
  })
}, true)
// The plus menu opens upwards or to the left when there is no room; it always grows from the button.
document.addEventListener('beforetoggle', e => {
  if (e.target.id !== 'selectionMenu' || e.newState !== 'open') return
  const menu = e.target
  requestAnimationFrame(() => {
    const at = menu.getBoundingClientRect(), from = document.querySelector('.selectionAdd')?.getBoundingClientRect()
    if (from) menu.style.setProperty('--menu-origin', (at.left < from.left - 20 ? '100%' : '0') + ' ' + (at.top < from.top ? '100%' : '0'))
  })
}, true)
