// An SVG logo as shapes for a PDF. Nothing of the file runs: it is parsed as data, and what a PDF
// can't repeat exactly (gradients, masks, text, effects) returns nothing, so the logo goes in as a picture.

// The d of a path as absolute moves, lines and curves: ['M',x,y], ['L',x,y], ['C',x1,y1,x2,y2,x,y], ['Z'].
function svgPath(d) {
  const out = [], tokens = d.match(/[a-z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) || []
  // The two flags of an arc may stand without a space: 0 01.5 is 0, 0, 1, .5
  const rest = []
  let at = 0, x = 0, y = 0, startX = 0, startY = 0, last = '', cx = 0, cy = 0, command = ''
  const num = () => {
    const v = rest.length ? rest.shift() : tokens[at++]
    if (v === undefined || /^[a-df-z]$/i.test(v)) throw Error('path')
    return Number(v)
  }
  const flag = () => {
    const v = rest.length ? rest.shift() : tokens[at++]
    if (!/^[01]/.test(v || '')) throw Error('path')
    if (v.length > 1) rest.unshift(...(v.slice(1).match(/^[01](?=[\d.])|[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) || []))
    return +v[0]
  }
  const curve = (...p) => { out.push(['C', ...p]); [cx, cy, x, y] = p.slice(2) }
  while (at < tokens.length || rest.length) {
    if (!rest.length && /^[a-z]$/i.test(tokens[at])) command = tokens[at++]
    else if (!command || /z/i.test(command)) throw Error('path')
    else if (command === 'M') command = 'L'
    else if (command === 'm') command = 'l'
    const up = command.toUpperCase(), near = command !== up, dx = near ? x : 0, dy = near ? y : 0
    if (!out.length && up !== 'M') throw Error('path')
    if (up === 'M') { x = dx + num(); y = dy + num(); startX = x; startY = y; out.push(['M', x, y]) }
    else if (up === 'L') { x = dx + num(); y = dy + num(); out.push(['L', x, y]) }
    else if (up === 'H') { x = dx + num(); out.push(['L', x, y]) }
    else if (up === 'V') { y = dy + num(); out.push(['L', x, y]) }
    else if (up === 'Z') { out.push(['Z']); x = startX; y = startY }
    else if (up === 'C') { const p = Array.from({ length: 6 }, (_, i) => num() + (i % 2 ? dy : dx)); curve(...p) }
    else if (up === 'S') {
      const [ax, ay] = /[CS]/.test(last) ? [2 * x - cx, 2 * y - cy] : [x, y], p = Array.from({ length: 4 }, (_, i) => num() + (i % 2 ? dy : dx))
      curve(ax, ay, ...p)
    } else if (up === 'Q' || up === 'T') {
      let qx, qy
      if (up === 'Q') { qx = dx + num(); qy = dy + num() } else [qx, qy] = /[QT]/.test(last) ? [2 * x - cx, 2 * y - cy] : [x, y]
      const ex = dx + num(), ey = dy + num()
      curve(x + (qx - x) * 2 / 3, y + (qy - y) * 2 / 3, ex + (qx - ex) * 2 / 3, ey + (qy - ey) * 2 / 3, ex, ey)
      cx = qx
      cy = qy
    } else if (up === 'A') {
      const rx = num(), ry = num(), turn = num(), large = flag(), sweep = flag(), ex = dx + num(), ey = dy + num()
      for (const p of svgArc(x, y, rx, ry, turn, large, sweep, ex, ey)) p.length === 2 ? out.push(['L', ...p]) : curve(...p)
      x = ex
      y = ey
    } else throw Error('path')
    last = up
  }
  return out
}
// An arc as curves of a quarter turn at most.
function svgArc(x1, y1, rx, ry, turn, large, sweep, x2, y2) {
  rx = Math.abs(rx)
  ry = Math.abs(ry)
  if (x1 === x2 && y1 === y2) return []
  if (!rx || !ry) return [[x2, y2]]
  const cos = Math.cos(turn * Math.PI / 180), sin = Math.sin(turn * Math.PI / 180), hx = (x1 - x2) / 2, hy = (y1 - y2) / 2
  const px = cos * hx + sin * hy, py = cos * hy - sin * hx, over = px * px / rx / rx + py * py / ry / ry
  if (over > 1) { rx *= Math.sqrt(over); ry *= Math.sqrt(over) }
  const under = rx * rx * py * py + ry * ry * px * px, k = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, (rx * rx * ry * ry - under) / under))
  const mx = k * rx * py / ry, my = -k * ry * px / rx, cx = cos * mx - sin * my + (x1 + x2) / 2, cy = sin * mx + cos * my + (y1 + y2) / 2
  const from = Math.atan2((py - my) / ry, (px - mx) / rx)
  let angle = Math.atan2((-py - my) / ry, (-px - mx) / rx) - from
  if (sweep && angle < 0) angle += 2 * Math.PI
  if (!sweep && angle > 0) angle -= 2 * Math.PI
  const count = Math.max(1, Math.ceil(Math.abs(angle) / (Math.PI / 2) - 1e-9)), step = angle / count, t = 4 / 3 * Math.tan(step / 4)
  const put = (u, v) => [cx + rx * u * cos - ry * v * sin, cy + rx * u * sin + ry * v * cos]
  return Array.from({ length: count }, (_, i) => {
    const a = from + step * i, b = a + step, ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b)
    return [...put(ca - t * sa, sa + t * ca), ...put(cb + t * sb, sb - t * cb), ...(i === count - 1 ? [x2, y2] : put(cb, sb))]
  })
}
const matrixOf = (a, b) => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]]

// Every shape of the logo in pixels of its picture: { m, path, clips, fill, stroke }. Nothing when the file has more than shapes.
// stretched: the browser rounds a file without a size of its own to whole pixels, so its picture may be a hair wider or taller.
function svgShapes(text, width, height, stretched = false) {
  const NO = Error('svg'), doc = new DOMParser().parseFromString(text, 'image/svg+xml'), svg = doc.documentElement
  if (svg.localName !== 'svg' || doc.querySelector('parsererror')) return null
  const rules = [], shapes = []
  const probe = document.createElement('canvas').getContext('2d')
  const colorOf = (value, now) => {
    value = value.trim()
    if (value === 'none') return null
    if (/^currentcolor$/i.test(value)) value = now.color
    probe.fillStyle = '#010203'
    probe.fillStyle = value
    const first = probe.fillStyle
    probe.fillStyle = '#040506'
    probe.fillStyle = value
    if (first !== probe.fillStyle) throw NO
    if (first[0] === '#') return { rgb: boardRgb(first), alpha: 1 }
    const [r, g, b, alpha] = first.match(/[\d.]+/g).map(Number)
    return { rgb: [r, g, b], alpha }
  }
  const number = (value, whole) => {
    if (value === null || value === undefined || value === '') return whole
    if (!/^\s*[-+]?[\d.]+(e[-+]?\d+)?(px)?\s*$/i.test(value)) throw NO
    return parseFloat(value)
  }
  const kept = ['fill', 'stroke', 'stroke-width', 'fill-rule', 'clip-rule', 'stroke-linecap', 'stroke-linejoin', 'stroke-miterlimit', 'stroke-dasharray', 'fill-opacity', 'stroke-opacity', 'visibility', 'color']
  const own = (el, name) => {
    let value = el.getAttribute(name)
    for (const rule of rules) if (rule.style.getPropertyValue(name) && el.matches(rule.selectorText)) value = rule.style.getPropertyValue(name)
    return el.style?.getPropertyValue(name) || value
  }
  const lookOf = (el, from) => {
    const now = { ...from }
    for (const name of kept) { const value = own(el, name); if (value && value !== 'inherit') now[name] = value }
    for (const name of ['mask', 'filter', 'mix-blend-mode', 'marker-start', 'marker-mid', 'marker-end']) if (!/^(none|normal)?$/.test(own(el, name) || '')) throw NO
    return now
  }
  const outline = el => {
    const n = (name, whole = 0) => number(el.getAttribute(name), whole)
    if (el.localName === 'path') return svgPath(el.getAttribute('d') || '')
    if (el.localName === 'line') return [['M', n('x1'), n('y1')], ['L', n('x2'), n('y2')]]
    if (/^poly/.test(el.localName)) {
      const v = (el.getAttribute('points')?.match(/[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) || []).map(Number), list = []
      for (let i = 0; i + 1 < v.length; i += 2) list.push([i ? 'L' : 'M', v[i], v[i + 1]])
      return list.length && el.localName === 'polygon' ? [...list, ['Z']] : list
    }
    let x, y, w, h, rx, ry
    if (el.localName === 'rect') {
      x = n('x'); y = n('y'); w = n('width'); h = n('height')
      rx = n('rx', null); ry = n('ry', null)
      rx = Math.min(w / 2, rx ?? ry ?? 0); ry = Math.min(h / 2, ry ?? rx)
    } else {
      rx = el.localName === 'circle' ? n('r') : n('rx'); ry = el.localName === 'circle' ? rx : n('ry')
      x = n('cx') - rx; y = n('cy') - ry; w = rx * 2; h = ry * 2
    }
    if (!(w > 0 && h > 0)) return []
    return roundBox(x, y, w, h, rx, ry)
  }
  const turned = (el, m) => {
    if (!el.hasAttribute('transform')) return m
    const t = el.transform?.baseVal.consolidate()?.matrix
    if (!t) throw NO
    return matrixOf(m, [t.a, t.b, t.c, t.d, t.e, t.f])
  }
  const shapeNames = /^(path|rect|circle|ellipse|line|polyline|polygon)$/, quiet = /^(defs|title|desc|metadata|style|clipPath|symbol|linearGradient|radialGradient|namedview)$/
  const clipOf = (el, m) => {
    const value = own(el, 'clip-path')
    if (!value || value === 'none') return null
    const clip = doc.getElementById(value.match(/^url\(["']?#([^"')]+)["']?\)$/)?.[1] || '')
    if (clip?.localName !== 'clipPath' || clip.hasAttribute('clip-path') || /objectBoundingBox/.test(clip.getAttribute('clipPathUnits') || '')) throw NO
    // Several shapes in one clip are their sum, which a PDF cuts only one by one.
    if (clip.children.length !== 1 || !shapeNames.test(clip.firstElementChild.localName) || own(clip.firstElementChild, 'clip-path')) throw NO
    const shape = clip.firstElementChild
    return { m: turned(shape, turned(clip, m)), path: outline(shape), even: own(shape, 'clip-rule') === 'evenodd' }
  }
  const walk = (el, look, m, clips, depth) => {
    if (depth > 60 || shapes.length > 20000) throw NO
    if (el.namespaceURI !== 'http://www.w3.org/2000/svg' || quiet.test(el.localName)) return
    if (own(el, 'display') === 'none') return
    const now = lookOf(el, look), clear = number(own(el, 'opacity'), 1)
    m = turned(el, m)
    const clip = clipOf(el, m)
    if (clip) clips = [...clips, clip]
    if (/^(g|a|use)$/.test(el.localName)) {
      // A group fades as one picture, its shapes one by one would show through each other.
      if (clear !== 1) throw NO
      if (el.localName !== 'use') { for (const child of el.children) walk(child, now, m, clips, depth + 1); return }
      const target = doc.getElementById((el.getAttribute('href') || el.getAttributeNS('http://www.w3.org/1999/xlink', 'href') || '').replace(/^#/, ''))
      if (!target || !/^(g|use)$/.test(target.localName) && !shapeNames.test(target.localName)) throw NO
      return walk(target, now, matrixOf(m, [1, 0, 0, 1, number(el.getAttribute('x'), 0), number(el.getAttribute('y'), 0)]), clips, depth + 1)
    }
    if (!shapeNames.test(el.localName)) throw NO
    if (now.visibility === 'hidden') return
    const path = outline(el), fill = colorOf(now.fill, now), stroke = colorOf(now.stroke, now), thick = number(now['stroke-width'], 1), dash = now['stroke-dasharray']
    if (!path.length) return
    if (fill && stroke && clear !== 1) throw NO
    const shape = { m, path, clips }
    if (fill && el.localName !== 'line') shape.fill = { rgb: fill.rgb, alpha: fill.alpha * clear * number(now['fill-opacity'], 1), even: now['fill-rule'] === 'evenodd' }
    if (stroke && thick > 0) shape.stroke = { rgb: stroke.rgb, alpha: stroke.alpha * clear * number(now['stroke-opacity'], 1), width: thick,
      cap: Math.max(0, ['butt', 'round', 'square'].indexOf(now['stroke-linecap'])), join: Math.max(0, ['miter', 'round', 'bevel'].indexOf(now['stroke-linejoin'])),
      miter: number(now['stroke-miterlimit'], 4), dash: dash === 'none' ? [] : dash.split(/[\s,]+/).filter(Boolean).map(v => number(v, 0)) }
    if (shape.fill || shape.stroke) shapes.push(shape)
  }
  try {
    for (const style of doc.querySelectorAll('style')) {
      const sheet = new CSSStyleSheet()
      sheet.replaceSync(style.textContent)
      for (const rule of sheet.cssRules) { if (!(rule instanceof CSSStyleRule)) throw NO; rules.push(rule) }
    }
    const box = svg.getAttribute('viewBox')?.trim().split(/[\s,]+/).map(Number), fit = svg.getAttribute('preserveAspectRatio')
    if (box && (box.length !== 4 || !box.every(Number.isFinite) || !(box[2] > 0 && box[3] > 0))) return null
    if (fit && !/^xMidYMid( meet)?$/.test(fit)) return null
    const [bx, by, bw, bh] = box || [0, 0, number(svg.getAttribute('width'), 300), number(svg.getAttribute('height'), 150)], k = Math.min(width / bw, height / bh), kx = stretched ? width / bw : k, ky = stretched ? height / bh : k
    const first = { fill: '#000', stroke: 'none', 'stroke-width': '1', 'fill-rule': 'nonzero', 'stroke-linecap': 'butt', 'stroke-linejoin': 'miter', 'stroke-miterlimit': '4', 'stroke-dasharray': 'none', color: '#000' }
    const look = lookOf(svg, first), m = [kx, 0, 0, ky, (width - bw * kx) / 2 - bx * kx, (height - bh * ky) / 2 - by * ky]
    if (number(own(svg, 'opacity'), 1) !== 1 || clipOf(svg, m)) return null
    for (const el of svg.children) walk(el, look, m, [], 0)
  } catch (error) {
    if (error !== NO && error.message !== 'path') console.error(error)
    return null
  }
  return shapes.length ? shapes : null
}
function roundBox(x, y, w, h, rx, ry) {
  if (!rx || !ry) return [['M', x, y], ['L', x + w, y], ['L', x + w, y + h], ['L', x, y + h], ['Z']]
  const k = .5522847498, a = rx * (1 - k), b = ry * (1 - k), r = x + w, d = y + h
  return [['M', x + rx, y], ['L', r - rx, y], ['C', r - a, y, r, y + b, r, y + ry], ['L', r, d - ry], ['C', r, d - b, r - a, d, r - rx, d],
    ['L', x + rx, d], ['C', x + a, d, x, d - b, x, d - ry], ['L', x, y + ry], ['C', x, y + b, x + a, y, x + rx, y], ['Z']]
}
function drawShapes(c, shapes) {
  const base = c.getTransform(), trace = path => {
    c.beginPath()
    for (const [op, ...p] of path) op === 'M' ? c.moveTo(...p) : op === 'L' ? c.lineTo(...p) : op === 'C' ? c.bezierCurveTo(...p) : c.closePath()
  }
  for (const { m, path, clips, fill, stroke } of shapes) {
    c.save()
    for (const clip of clips) { c.setTransform(base); c.transform(...clip.m); trace(clip.path); c.clip(clip.even ? 'evenodd' : 'nonzero') }
    c.setTransform(base)
    c.transform(...m)
    trace(path)
    if (fill) { c.fillStyle = 'rgb(' + fill.rgb.join(' ') + ' / ' + fill.alpha + ')'; c.fill(fill.even ? 'evenodd' : 'nonzero') }
    if (stroke) {
      c.strokeStyle = 'rgb(' + stroke.rgb.join(' ') + ' / ' + stroke.alpha + ')'
      c.lineWidth = stroke.width
      c.lineCap = ['butt', 'round', 'square'][stroke.cap]
      c.lineJoin = ['miter', 'round', 'bevel'][stroke.join]
      c.miterLimit = stroke.miter
      c.setLineDash(stroke.dash)
      c.stroke()
    }
    c.restore()
  }
}
// The shapes only when they look exactly like the picture the browser made of the same file.
function logoShapes(img, svg) {
  return svg ? sameShapes(img, svgShapes(svg, img.width, img.height)) || sameShapes(img, svgShapes(svg, img.width, img.height, true)) : null
}
function sameShapes(img, shapes) {
  if (!shapes) return null
  const k = 512 / Math.max(img.width, img.height), w = Math.max(1, Math.round(img.width * k)), h = Math.max(1, Math.round(img.height * k))
  // Both go through the same steps down, so their edges are alike.
  const large = surface(img.width, img.height), small = [surface(w, h), surface(w, h)]
  drawShapes(large, shapes)
  const [a, b] = [img, large.canvas].map((picture, i) => {
    small[i].imageSmoothingQuality = 'high'
    small[i].drawImage(picture, 0, 0, w, h)
    return small[i].getImageData(0, 0, w, h).data
  })
  let off = 0
  for (let i = 0; i < a.length; i += 4) {
    const alpha = [a[i + 3] / 255, b[i + 3] / 255]
    if (Math.abs(alpha[0] - alpha[1]) > .25 || [0, 1, 2].some(n => Math.abs(a[i + n] * alpha[0] - b[i + n] * alpha[1]) > 64)) off++
  }
  return off <= w * h * .001 ? shapes : null
}
