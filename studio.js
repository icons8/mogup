// The local scene of the mockup. One WebGL context serves the canvas and the thumbnails.
function surface(w, h) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  return c.getContext('2d', { willReadFrequently: true })
}
function randomSequence(seed) {
  return () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296
}
const tau = Math.PI * 2
function grain(c, amount) {
  const w = c.canvas.width,
    h = c.canvas.height,
    d = c.getImageData(0, 0, w, h),
    r = randomSequence(321)
  for (let i = 0; i < d.data.length; i += 4) {
    const v = (r() + r() - 1) * amount
    for (let k = 0; k < 3; k++) d.data[i + k] += v
  }
  c.putImageData(d, 0, 0)
}
function ellipse(c, x, y, rx, ry, col, a = 0) {
  c.fillStyle = col
  c.beginPath()
  c.ellipse(x, y, rx, ry, a, 0, tau)
  c.fill()
}
const inks = ['#133d2b', '#fbf6de', '#202122', '#ec5e31', '#ffffff', '#ffd83f']
const uploads = new Map()
const mogupMarks = new Map()
const printImage = id => mogupMarks.get(id) || uploads.get(id)
function transform(x, y) {
  return { x, y, sx: 1, sy: 1, angle: 0, locked: true }
}
function freshLayers(font) {
  const typography=font?{font}:{}
  return { logo: {...transform(0,266),...typography}, art: transform(0,799), caption:{...transform(0,440),...typography} }
}
const measure = surface(1, 1)
const extraKeys = (o) => Object.keys(o.layers).filter((k) => k.startsWith('print'))
const layerKeys = (o) => [...extraKeys(o).reverse(), 'logo', 'caption', 'art'].filter((k) => o[k])
function printInk(o, k) {
  return o.layers[k].color || inks[k === 'logo' ? o.ink : k === 'caption' ? o.captionInk : o.layers[k].ink]
}
const printFonts = ['Arial', 'Geist', 'Inter', 'Roboto', 'Georgia', 'Times New Roman', 'Trebuchet MS', 'Courier New', 'Verdana', 'Special Gothic Condensed One']
// A font file, such as the Cyrillic part of Inter, loads on first use, after the print was drawn with a substitute.
// The count is part of the stamp of every kept print and small picture, so they are drawn again.
let fontLoads = 0
document.fonts.addEventListener('loadingdone', e => {
  if (!e.fontfaces.some(f => printFonts.includes(f.family.replace(/["']/g, '')))) return
  fontLoads++
  if (!render || page !== 'editor') return
  if (panel === 'overlay') return redraw()
  sidebar()
  draw()
})
function brandFont(fonts,role) {
  const name = fonts?.[role]?.trim().toLowerCase()
  return printFonts.find(f => f.toLowerCase() === name)
}
// Headlines and numbers of the library samples. It has no Cyrillic, so a Russian line is set in Geist as a whole.
const headlineFont = 'Special Gothic Condensed One'
function printFont(o, k) {
  const font = o.layers[k].font || 'Arial'
  return font === headlineFont && /[\u0400-\u052f]/.test(o[k]) ? 'Geist' : font
}
// Layers saved without these fields keep the original weight and line spacing.
function textStyle(o, key) {
  const { weight = 700, leading = .95, tracking = -.045 } = o.layers[key]
  return printFont(o, key) === headlineFont ? { weight: 400, leading: .88, tracking: -.02 } : { weight, leading, tracking }
}
// The selection frame and texture share line metrics, including manual breaks.
function blockText(o, key, ctx, inset) {
  const lines = o[key].split('\n')
  const { weight, leading, tracking } = textStyle(o, key)
  const font = layerFont(o, key, weight, 128, ', sans-serif')
  const spacing = 128 * tracking + 'px'
  measure.font = font
  measure.letterSpacing = spacing
  const metrics = lines.map(line => measure.measureText(line))
  const w = Math.max(...metrics.map(m => m.width)) + 2
  measure.letterSpacing = '0px'
  const h = 128 * (leading * (lines.length - 1) + 1)
  const scale = Math.min(1, 515 / w)
  // Align sample artwork by the visible ink, including descenders on the last line.
  if (inset) {
    inset.left = -Math.max(...metrics.map(m => m.actualBoundingBoxLeft)) * scale
    inset.right = (w - Math.max(...metrics.map(m => m.actualBoundingBoxRight))) * scale
    inset.top = (128 * .74 - metrics[0].actualBoundingBoxAscent) * scale
    inset.bottom = (128 * .26 - metrics.at(-1).actualBoundingBoxDescent) * scale
  }
  if (ctx) {
    ctx.scale(scale, scale)
    ctx.font = font
    ctx.letterSpacing = spacing
    ctx.textAlign = 'left'
    ctx.fillStyle = printInk(o, key)
    lines.forEach((line, i) => ctx.fillText(line, -w / 2, 128 * (.74 + i * leading) - h / 2))
  }
  return [w * scale, h * scale]
}
// Artwork dragged from another object is drawn as it was there: a logo stays a logo, whatever its new key.
const printRole = (o, key) => o.layers[key]?.as || (key.startsWith('print') ? 'print' : key)
// The walls of the mug and the bottle have different horizontal and vertical texture densities.
// A layer printed on them needs this height to keep its proportions. Stickers and face anchors are not on the wall.
const wallStretch = { cup:1.55, bottle:.92 }
const layerStretch = (kind, layer) => layer.anchor || layer.sticker ? 1 : wallStretch[kind] || 1
// Moves a layer from a surface of one stretch to another so that it keeps its look.
// Equal scales on a stretched wall come from a project saved before new artwork was corrected: they stay equal.
function restretch(layer, was, now) {
  if (was === 1 || layer.sy !== layer.sx) layer.sy = layer.sy * now / was
}
function dimensions(o, key) {
  const role = printRole(o, key), value = o[key]
  if (role === 'print') {
    const img = printImage(o[key])
    if (img) {
      const scale = Math.min(450 / img.width, 350 / img.height)
      return [img.width * scale, img.height * scale]
    }
    if (o.layers[key].sampleText) return blockText(o, key)
    measure.font = layerFont(o, key, 700, 128)
    const w = Math.max(1, measure.measureText(o[key]).width)
    return [Math.min(515, w) + 12, 135 * Math.min(1, 515 / w)]
  }
  if (role === 'art') return [flatModel(o) ? 746 : 925, 700]
  if (role === 'caption') {
    measure.font = layerFont(o, key, 600, 45)
    return [Math.min(536, measure.measureText(value).width + 22), 62]
  }
  const img = printImage(value)
  if (img) {
    const k = Math.min(420 / img.width, 280 / img.height)
    return [img.width * k, img.height * k]
  }
  measure.font = layerFont(o, key, 900, 241)
  measure.letterSpacing = '-16px'
  const width = Math.max(60, measure.measureText(value).width)
  measure.letterSpacing = '0px'
  return [(width + 30) * Math.min(1, 4 / value.length), 215 * Math.min(1, 4 / value.length)]
}
const landscape = (() => {
  const c = surface(2048, 1152),
    r = randomSequence(138)
  c.translate(1024, 0)
  ellipse(c, 131, 599, 115, 115, '#fff8e0')
  // The printed illustration. Ridges and needles form a continuous drawing around the body.
  const hills = ['#b4b849', '#84923c', '#4d773e', '#275332', '#113927', '#0c3023']
  for (let j = 0; j < 6; j++) {
    const x0 = r() * 10
    const height = (x) =>
      603 +
      62 * j +
      Math.sin(x / 90 + x0) * 26 +
      Math.sin(x / 183 + j * 1.8) * 60 +
      Math.cos(x / 39 + x0) * 14 +
      Math.cos(x / 16) * 5
    const col = hills[j]
    c.fillStyle = col
    c.beginPath()
    c.moveTo(-1024, 1152)
    for (let x = -1024; x <= 1024; x += 2) c.lineTo(x, height(x) + r() * 6)
    c.lineTo(1024, 1152)
    c.fill()
    if (j < 2) continue
    for (let x = -1024; x < 1024; x += 1 + r() * 6) {
      const y = height(x) + 10,
        h = (r() ** 3 * 1.3 + 0.3) * (j - 1) ** 2 * 5 + 10
      c.fillRect(x, y - h, 1, h)
      for (let k = 0; k < 12; k++) {
        const w = ((k + 2) / 16) * h * (0.09 + r() * 0.12),
          yy = y - h + (k * h) / 14
        c.beginPath()
        c.moveTo(x, yy - 2)
        c.lineTo(x - w, yy + h * 0.2)
        c.lineTo(x, yy + h * 0.14)
        c.lineTo(x + w, yy + h * 0.2)
        c.fill()
      }
    }
  }

  return c.canvas
})()
// Saved layers use the supplier's print field. The texture spans the whole outer wall.
function printWindow(kind) {
  const p = products[kind]
  if (!p?.profile) return { top: 0, height: 1152 }
  const [lo, hi] = p.print
  const bottom = p.shape === 'pen' ? penTip(p.profile)[1] : 0
  const rim = p.profile.at(-1)[1]
  const units = 1152 / (hi - lo)
  return { top: (hi - rim) * units, height: (rim - bottom) * units, wall: [bottom, rim] }
}
let inkDeviceEdge=Infinity
function textureSize(kind,preview){
  const size=basePrintSize(kind,preview)
  const scale=Math.min(1,inkDeviceEdge/Math.max(...size))
  return scale===1?size:inkSize(size,scale)
}
function basePrintSize(kind, preview) {
  // Match the two scales in print(): a square of artwork should get the
  // same number of texels on each axis before Filament builds its mipmaps.
  // Bound memory by the pixel budget, including for very tall print areas.
  function balanced(pixels) {
    const aspect = 2048 / (printScale(kind) * printWindow(kind).height)
    const width = Math.max(pixels / 3072, Math.min(3072, Math.sqrt(pixels * aspect)))
    return [Math.round(width), Math.round(pixels / width)]
  }
  if (products[kind]?.profile) {
    const height = Math.min(2048, Math.round(864 * printWindow(kind).height / 1152))
    if (preview) return [768, Math.round(height / 2)]
    return products[kind].shape === 'pen' ? [1536, height] : balanced(3072 * Math.min(height, 1536))
  }
  if (flatModel({kind})) return balanced(preview ? 768 * 432 : 2048 * 1152)
  if (preview) return [768,432]
  if (['can', 'cup', 'bottle'].includes(kind)) return balanced(3072 * 1280)
  return products[kind] ? [1536,864] : [2048,1152]
}
// Artwork coordinates are logical, resolution is an allocation decision only.
function inkSize(size,scale=1) { return size.map(x=>Math.max(1,Math.floor(x*scale))) }
function inkSceneScale(items,maxEdge,texelBudget) {
  let total=0,edge=1
  for(const o of items){
    const sz=textureSize(o.kind,false),layers=Object.values(o.layers||{})
    const copies=1+Number(!!o.backLabel?.text&&backIsFlat(o.kind))+Number(layers.some(l=>l.sticker))
    const anchors=layers.filter(l=>l.anchor).length+flowSheets(o)
    total+=sz[0]*sz[1]*copies+anchors*1536**2
    edge=Math.max(edge,...sz,anchors?1536:0)
  }
  return Math.max(1,Math.min(3,maxEdge/edge,Math.sqrt(texelBudget/Math.max(1,total))))
}
function backIsFlat(kind) {
  return kind === 'box' || products[kind]?.shape === 'box' || products[kind]?.category === 'merch' && products[kind].shape !== 'garment'
}
function supportsBackLabel(kind) {
  return backIsFlat(kind) || ['bottle', 'cup', 'can'].includes(products[kind]?.shape || kind)
}
// Two monochrome passes give the projected ink coverage, including light ink
// on light stock. Never recolor the original scene or its uploaded files.
function finishProof(ctx,o,transparent) {
  if (!o.proofInk) return
  ctx.save()
  ctx.resetTransform()
  ctx.globalCompositeOperation='source-in'
  ctx.fillStyle=o.proofInk
  ctx.fillRect(0,0,ctx.canvas.width,ctx.canvas.height)
  if (!transparent) {
    ctx.globalCompositeOperation='destination-over'
    ctx.fillStyle=o.color
    ctx.fillRect(0,0,ctx.canvas.width,ctx.canvas.height)
  }
  ctx.restore()
}
// The U edges meet on a lathed wall. Paper, stickers and face anchors are not periodic.
function printPeriod(kind) {
  return products[kind]?.profile || ['bottle','can','cup'].includes(kind) ? 2048/printScale(kind) : 0
}
function printDelta(x,period) {
  return period ? x-period*Math.floor(x/period+.5) : x
}
function printTileOffsets(period,x,halfWidth) {
  if (!period) return [0]
  const n=Math.floor(x/period+.5), centre=x-n*period
  // Artwork exceeding a full circumference overlaps itself; preserve the primary copy on top.
  const result=[]
  if(centre+halfWidth>period/2) result.push((-n-1)*period)
  if(centre-halfWidth< -period/2) result.push((1-n)*period)
  result.push(-n*period)
  return result
}
// The artwork of one layer around its own centre, the same wherever it is printed.
function paintLayer(c, o, key) {
  function type(str, x, y, size, weight, spacing = 0) {
    // Text saved without an ink of its own takes the colour of the logo.
    c.fillStyle = printInk(o, key) || printInk(o, 'logo')
    c.textAlign = 'center'
    c.font = str === '®' ? weight + ' ' + size + 'px Arial' : layerFont(o, key, weight, size)
    c.letterSpacing = spacing + 'px'
    c.fillText(str, x, y)
    c.letterSpacing = '0px'
  }
  const role = printRole(o, key), value = o[key]
  const img = role !== 'caption' && printImage(value)
  if (img) {
    const [w, h] = dimensions(o, key)
    if (!mogupMarks.has(value) || !drawMogupMark(c, value, -w/2, -h/2, w, h)) c.drawImage(img, -w/2, -h/2, w, h)
  } else if (role === 'caption') {
    c.font = layerFont(o, key, 600, 45)
    const scale = Math.min(1, 508 / Math.max(1, c.measureText(value).width))
    c.scale(scale, scale)
    type(value, 0, 16, 45, 600)
  } else if (role === 'logo') {
    const s = Math.min(1, 4 / value.length)
    c.scale(s, s)
    type(value, -10, 76, 241, 900, -16)
    if (value === 'mori') type('®', 244, -81, 34, 600)
  } else if (o.layers[key].sampleText) blockText(o, key, c)
  else {
    const h = dimensions(o, key)[1]
    type(o[key], 0, h * 0.33, h * 0.95, 700)
  }
}
function print(o, preview, label = o.backLabel, renderPixels = 0, onlyKey = null, omitSubstrate = false, inkScale = 1) {
  let [width, height] = inkSize(textureSize(o.kind, preview),inkScale)
  // A curved print wraps all the way around the vessel. Give Cycles extra
  // texture samples without enlarging the frame or permanent GPU textures.
  if (renderPixels && products[o.kind]?.profile && (o.logo || o.caption || o.art || extraKeys(o).length)) {
    const scale = Math.min(4096 / Math.max(width, height), 1.6 * renderPixels / height)
    if (scale > 1) {
      width = Math.round(width * scale)
      height = Math.round(height * scale)
    }
  }
  const c = surface(width, height)
  if (!preview) c.imageSmoothingQuality = 'high'
  if (!onlyKey && !o.glass && !o.proofInk && !omitSubstrate) {
    c.fillStyle = o.color
    c.fillRect(0, 0, width, height)
  }
  const area = printWindow(o.kind)
  c.translate(0, -area.top * height / area.height)
  c.scale(1, 1152 / area.height)
  c.save()
  c.scale(width / 2048, height / 1152)
  if (!onlyKey && o.pages) drawPage(c, o)
  else if (!onlyKey && isMogupMark(o.logo) && isDevice(o)) {
    // Wallpaper belongs to the sample only. Replacing the mark clears it.
    c.save()
    c.fillStyle = [mogupBlack, mogupWhite, savedMogup[0]].includes(o.logo) ? '#ffffff' : savedMogup.includes(o.logo) ? mogupGreen : mogupOrange
    c.globalAlpha = .16
    for (let i=0; i<2; i++) {
      c.beginPath()
      c.moveTo(0, 0)
      c.lineTo(1500, 0)
      c.bezierCurveTo(920, 50, 670, 415, 0, 428)
      c.fill()
      c.translate(2048, 1152)
      c.rotate(Math.PI)
    }
    c.restore()
  }
  c.translate(1024, 0)
  c.scale(printScale(o.kind), 1)
  const dark = printInk(o, 'logo'),
    cream = '#fff8e0'
  function type(str, x, y, size, weight = 600, color = dark, spacing = 0, font = 'Arial') {
    c.fillStyle = color
    c.textAlign = 'center'
    c.font = weight + ' ' + size + 'px ' + font
    c.letterSpacing = spacing + 'px'
    c.fillText(str, x, y)
    c.letterSpacing = '0px'
  }
  function begin(key,offset=0) {
    const t = o.layers[key]
    c.save()
    if(!onlyKey)c.globalAlpha *= activeLayerFinish(o,key)?.fill ?? 1
    c.translate(t.x+offset, t.y)
    c.rotate((t.angle * Math.PI) / 180)
    c.scale(t.sx, t.sy)
  }
  function wallLayer(key, paint) {
    const l=o.layers[key], [w,h]=dimensions(o,key), a=l.angle*Math.PI/180
    const half=(Math.abs(w*l.sx*Math.cos(a))+Math.abs(h*l.sy*Math.sin(a)))/2
    for(const offset of printTileOffsets(printPeriod(o.kind),l.x,half)) {
      begin(key,offset)
      paint()
      c.restore()
    }
  }
  if (!onlyKey && o.art) {
    begin('art')
    c.translate(0, -799)
    c.drawImage(landscape, -1024, 0)
    type(o.flavor, 0, 968, 44, 500, cream, 1, 'Georgia')
    type('330 ML    /    11.2 FL OZ', 0, 1040, 20, 500, cream, 2)
    c.restore()
  }
  for (const key of ['caption', 'logo', ...extraKeys(o)])
    if ((!onlyKey || onlyKey===key) && o[key] && !o.layers[key].anchor && !o.layers[key].sticker) wallLayer(key, () => paintLayer(c, o, key))
  c.restore()
  if (!onlyKey && label?.text && supportsBackLabel(o.kind) && !backIsFlat(o.kind)) paintBackLabel(c, o, label)
  if(!onlyKey)finishProof(c,o,o.glass)
  return c
}
function buildObject(kind, o) {
  if (paperStack(o)) return buildPaper(o)
  if (products[kind]?.profile) return buildProduct({ ...products[kind], print: printWindow(kind).wall })
  if (products[kind]) return buildProduct(products[kind])
  const group = new T.Group()
  group.name = kind
  const [body, metal, ring, side] = [0, 1, 2, 3].map((slot) => ({ slot, side: 0 }))
  const flat = ['box', 'tag', 'book'].includes(kind)
  function add(geo, mat, y = 0, x = 0, z = 0) {
    const m = new T.Mesh(geo, mat)
    m.position.set(x, y, z)
    group.add(m)
    return m
  }
  function lathe(points, mat, segments = 128) {
    const m = add(
      new T.LatheGeometry(
        points.map(([x, y]) => new T.Vector2(x, y)),
        segments,
      ),
      mat,
    )
    const { position, uv } = m.geometry.attributes
    const height = points.at(-1)[1] - points[0][1] || 1
    for (let i = 0; i < position.count; i++) uv.setY(i, (position.getY(i) - points[0][1]) / height)
    m.geometry.userData.profile = points
    m.rotation.y = Math.PI
    return m
  }
  function tube(radius, t, y, mat = metal) {
    const m = add(new T.TorusGeometry(radius, t, 14, 128), mat, y)
    m.rotation.x = Math.PI / 2
    return m
  }
  const disk = (radius, y, mat = metal) => add(new T.CylinderGeometry(radius, radius, 0.04, 112), mat, y)
  if (kind === 'can') {
    const heel = [0.778, 0.07]
    lathe(
      [
        heel,
        [0.789, 0.081],
        [0.805, 0.094],
        [0.942, 0.19],
        [0.966, 0.212],
        [0.984, 0.239],
        [0.996, 0.274],
        [1, 0.32],
        [1, 3.26],
        [0.993, 3.32],
        [0.97, 3.38],
        [0.89, 3.49],
        [0.869, 3.55],
        [0.869, 3.6],
      ],
      body,
    )
    // Keep saved decal targets 1 (foot) and 2 (dome) joined on the vertical inner wall.
    const wall = [0.666, 0.075]
    lathe(
      [
        wall,
        [0.666, 0.045],
        [0.668, 0.031],
        [0.674, 0.018],
        [0.684, 0.008],
        [0.697, 0.002],
        [0.711, 0], // Standing ring centred at Ø47.29 mm (Ball B211-1).
        [0.721, 0],
        [0.735, 0.002],
        [0.747, 0.008],
        [0.756, 0.018],
        [0.762, 0.031],
        [0.765, 0.046],
        [0.77, 0.061],
        heel,
      ],
      metal,
    )
    // Approximate 9.35 mm recess on a 66 mm body (US12384590B2, table 1).
    const dome = lathe(
      [
        [0, 0.2833],
        [0.01, 0.28327],
        [0.05, 0.2825],
        [0.1, 0.28],
        [0.2, 0.2697],
        [0.3, 0.2527],
        [0.4, 0.2289],
        [0.5, 0.1983],
        [0.6, 0.1609],
        [0.624, 0.15],
        [0.642, 0.139],
        [0.655, 0.126],
        [0.663, 0.111],
        [0.666, 0.094],
        wall,
      ],
      metal,
    )
    dome.userData.decalDepth = 0.25 // Reach the crown from legacy flat-bottom anchors at y = 0.05.
    // Rolled rim, countersink and raised end panel.
    const lid = lathe(
      [
        [0.859, 3.54],
        [0.89, 3.55],
        [0.9, 3.565],
        [0.901, 3.625],
        [0.894, 3.645],
        [0.878, 3.655],
        [0.85, 3.655],
        [0.834, 3.643],
        [0.829, 3.627],
        [0.826, 3.538],
        [0.81, 3.518],
        [0.787, 3.516],
        [0.765, 3.529],
        [0.747, 3.558],
        [0.731, 3.568],
        [0.713, 3.57],
        [0.64, 3.57],
        [0, 3.57],
      ],
      metal,
    )
    const { uv, position } = lid.geometry.attributes
    for (let i = 0; i < position.count; i++) uv.setXY(i, position.getX(i) / 2, position.getZ(i) / 2)
    tube(0.896, 0.008, 3.577)
    tube(0.715, 0.008, 3.569)
    const score = tube(0.274, 0.009, 3.571, ring)
    score.position.z = 0.36
    score.scale.y = 0.91
    const press = disk(0.25, 3.553, metal)
    press.position.z = 0.36
    press.scale.z = 0.89
    const tab = tube(0.171, 0.061, 3.61, ring)
    tab.scale.set(1.05, 1.42, 0.29)
    tab.position.z = -0.249
    add(new T.RoundedBoxGeometry(0.448, 0.036, 0.226, 4, 0.017), ring, 3.602, 0, 0.05)
    const nose = disk(0.213, 3.596, ring)
    nose.position.z = 0.151
    nose.scale.z = 0.52
    disk(0.078, 3.624)
    tube(0.072, 0.009, 3.64, ring)
  } else if (kind === 'bottle') {
    lathe(
      [
        [0, 0],
        [0.756, 0],
        [0.773, 0.004],
        [0.788, 0.014],
        [0.8, 0.03],
        [0.812, 0.05],
        [0.821, 0.078],
        [0.827, 0.11],
        [0.83, 0.17],
        [0.83, 2.61],
        [0.82, 2.68],
        [0.812, 2.71],
        [0.79, 2.75],
        [0.72, 2.82],
        [0.56, 2.93],
        [0.514, 2.97],
        [0.49, 3.011],
        [0.48, 3.052],
        [0.48, 3.18],
      ],
      body,
    )
    tube(0.495, 0.033, 3.112, ring)
    add(new T.CylinderGeometry(0.525, 0.525, 0.05, 112), ring, 3.14)
    add(new T.CylinderGeometry(0.532, 0.532, 0.49, 112), metal, 3.415)
    tube(0.522, 0.018, 3.185)
    tube(0.521, 0.02, 3.666)
    disk(0.523, 3.665)
    const grip = lathe(
      [
        [0.53, 3.217],
        [0.539, 3.231],
        [0.54, 3.25],
        [0.54, 3.609],
        [0.539, 3.628],
        [0.53, 3.642],
      ],
      metal,
      384,
    )
    const { position, uv } = grip.geometry.attributes
    for (let i = 0; i < position.count; i++) {
      const r = 1 + 0.011 * Math.cos(uv.getX(i) * tau * 64)
      position.setX(i, position.getX(i) * r)
      position.setZ(i, position.getZ(i) * r)
    }
    grip.geometry.computeVertexNormals()
  } else if (formats[kind]) {
    const [, w, h, d] = formats[kind]
    const geo = new T.RoundedBoxGeometry(w, h, d, 3, d * 0.44)
    add(geo, [side, side, side, side, body, side], h / 2)
    if (kind === 'tablet' || kind === 'laptop')
      add(new T.RoundedBoxGeometry(w + .18, h + .18, d, 3, .03), side, h / 2, 0, -.025)
    if (kind === 'laptop') {
      add(new T.RoundedBoxGeometry(w + .18, .12, 2.65, 3, .05), metal, -.12, 0, 1.32)
      const key = new T.RoundedBoxGeometry(.226, .025, .21, 1, .01)
      for (let row = 0; row < 5; row++)
        for (let col = 0; col < 15; col++) {
          if (row === 4 && col > 4 && col < 10 && col !== 7) continue
          const button = add(key, side, -.05, (col - 7) * .25, .39 + row * .24)
          if (row === 4 && col === 7) button.scale.x = 5.4
        }
      add(new T.RoundedBoxGeometry(1.47, .012, .85, 1, .005), ring, -.06, 0, 2.03)
    }
    if (typeof stickerSheet === 'function' && canSticker({kind}))
      stickerSheet(group, group.children[kind === 'phone' ? 0 : 1], kind === 'phone' ? d * .44 : .03, .004)
    if (kind === 'laptop') {
      const [screen,shell,deck] = group.children
      const sheet = group.userData.sheet
      const lift = .06
      group.userData.hinge = [0, .0175, -.0125]
      shell.userData.shadowPart = 'lid'
      deck.userData.shadowPart = 'deck'
      if (sheet) sheet.y += lift
      for (const part of [screen,shell,...(sheet ? [group.children.at(-1)] : [])]) {
        part.position.y += lift
        part.userData.lid = true
      }
      add(new T.RoundedBoxGeometry(3.45, .065, .08, 2, .02), side, -.065, 0, .02)
    }
    if (kind === 'phone' || kind === 'laptop') displayGlass(group, kind === 'phone' ? .007 : .004)
  } else if (flat) {
    const tag = kind === 'tag',
      w = tag ? 2.06 : 2.2,
      h = tag ? 2.95 : 3.56,
      d = tag ? 0.19 : kind === 'book' ? 0.29 : 1.46
    const faces = [side, side, side, side, body, side]
    if (kind === 'box') {
      // One artwork spans both pieces. Picking and printing use the same full-size UV.
      faces[5] = {slot: 4, side: 0}
      const lid = 0.43
      function panel(width, height, depth, bottom, radius) {
        const geo = new T.RoundedBoxGeometry(width, height, depth, 4, radius)
        const { uv, position } = geo.attributes
        for (const face of geo.groups.slice(4)) {
          const sign = face.materialIndex === 4 ? 1 : -1
          for (let i = face.start; i < face.start + face.count; i++)
            uv.setXY(i, sign * position.getX(i) / w + 0.5, (position.getY(i) + height / 2 + bottom) / h)
        }
        add(geo, faces, bottom + height / 2)
      }
      panel(w, h - lid - 0.013, d, 0, 0.038)
      group.children[0].geometry.parameters.height = h
      panel(w + 0.022, lid, d + 0.022, h - lid, 0.024)
      add(new T.RoundedBoxGeometry(w - 0.05, 0.11, d - 0.05, 2, 0.025), side, h - lid)
    } else if (tag) {
      add(new T.RoundedBoxGeometry(w, h, d, 4, 0.09), faces, h / 2)
      add(new T.TorusGeometry(0.45, 0.065, 16, 80), metal, h + 0.25)
    } else {
      const rows = Array.from({length:16}, (_, i) => 0.2 + i * 0.21 - h / 2)
      const punched = geo => punchBinding(geo, -1.008, -.918, rows, .028)
      const cover = punched(new T.RoundedBoxGeometry(w, h, 0.032, 3, 0.014))
      add(cover, faces, h / 2, 0, (d - 0.032) / 2)
      add(cover, side, h / 2, 0, -(d - 0.032) / 2)
      // Picking and shadow projection need the envelope of the entire closed book.
      cover.parameters.depth = d
      const pages = { ...side, renderSlot: 2 }
      const paper = punched(new T.RoundedBoxGeometry(w - 0.065, h - 0.068, 0.023, 1, 0.004))
      for (let i = 0; i < 10; i++) add(paper, pages, h / 2, 0, (i - 4.5) * 0.0226)
      for (const row of rows) {
        const loop = add(new T.TorusGeometry(0.138, 0.009, 10, 32).scale(1, 1.35, 1), metal, row + h / 2, -1.077)
        loop.rotation.x = Math.PI / 2
      }
    }
  } else {
    lathe(
      [
        [0, 0],
        [0.89, 0],
        [0.932, 0.014],
        [0.971, 0.05],
        [0.996, 0.101],
        [1.009, 0.166],
        [1.01, 0.23],
        [1.01, 2.29],
      ],
      body,
    )
    lathe(
      [
        [1.01, 2.29],
        [1.004, 2.313],
        [0.988, 2.329],
        [0.965, 2.335],
        [0.942, 2.329],
        [0.926, 2.313],
        [0.92, 2.29],
        [0.92, 2.2],
        [0.92, 0.38],
        [0.906, 0.295],
        [0.868, 0.225],
        [0.803, 0.18],
        [0.71, 0.16],
        [0, 0.16],
      ],
      side,
    )
    const handle = add(
      new T.TorusGeometry(0.56, 0.124, 22, 48, Math.PI).rotateZ(-Math.PI / 2),
      side,
      1.24,
      0.98,
    )
    handle.scale.y = 1.19
  }

  return group
}
const papers = [
  ['#777f5b', '#e2e4bd', '#f9edc1'],
  ['#98826f', '#f5d4ad', '#ffebd3'],
  ['#344735', '#627c56', '#bbca8b'],
  ['#8f9b9c', '#c9d6d4', '#f8f9f5'],
  ['#b5633b', '#f29c63', '#fcdb96'],
  ['#343437', '#8c8486', '#cdc2b8'],
  ['#b4b5b0', '#e3e3df', '#f3f2ed'],
]
function foliage(c, r, x, y, angle, length) {
  c.save()
  c.translate(x, y)
  c.rotate(angle)
  c.beginPath()
  c.moveTo(0, 0)
  c.quadraticCurveTo(length * 0.54, -67, length, 0)
  c.lineWidth = 7
  c.stroke()
  for (let i = 0; i < 18; i++) {
    const t = i / 18,
      l = length * (1.24 - t) * (0.29 + r() * 0.4),
      s = i % 2 ? 1 : -1
    c.save()
    c.translate(length * t, -134 * t * (1 - t))
    c.rotate(s * (0.49 + r() * 0.65))
    c.beginPath()
    c.moveTo(0, 0)
    c.quadraticCurveTo(l * 0.37, -l * 0.23, l, l * 0.09)
    c.quadraticCurveTo(l * 0.26, l * 0.14, 0, 0)
    c.fill()
    c.restore()
  }
  c.restore()
}
const backgrounds = new Map()
const customImages = new Map()
let foliageMap
function leafShadow(tint) {
  if (!foliageMap || foliageMap.tint !== tint) {
    const c = surface(1440, 1440),
      r = randomSequence(491)
    c.strokeStyle = tint ?? '#19251a'
    c.fillStyle = tint ?? '#182415'
    c.filter = 'blur(18px)'
    foliage(c, r, -103, 957, -0.88, 1100)
    foliage(c, r, 244, -136, 0.43, 950)
    foliage(c, r, 1552, 386, 2.1, 700)
    foliageMap = {tint, canvas:c.canvas}
  }
  return foliageMap.canvas
}
function paper(index) {
  if (backgrounds.has(index)) return backgrounds.get(index)
  const c = surface(1440, 1440),
    r = randomSequence(491 + index),
    g = c.createLinearGradient(0, 0, 1360, 780)
  if (index===7) {
    c.fillStyle='#e8f1ef'
    c.fillRect(0,0,1440,1440)
    c.fillStyle='#172848'
    for(let i=0;i<1440;i+=110) {
      c.fillRect(i,0,8,1440)
      c.fillRect(0,i,1440,8)
    }
    c.fillStyle='#fe7745'
    c.fillRect(705,0,30,1440)
    backgrounds.set(index,c.canvas)
    return c.canvas
  }
  papers[index].forEach((v, i) => g.addColorStop(i / 2, v))
  c.fillStyle = g
  c.fillRect(0, 0, 1440, 1440)
  if ([1, 3, 5].includes(index)) {
    const leaf = surface(1440, 1440)
    leaf.translate(720, 720)
    leaf.rotate(index === 3 ? 0.5 : -0.57)
    leaf.fillStyle = '#302119'
    for (let i = -3; i < 3; i++) leaf.fillRect(i * 440 - 74, -1400, 180, 2800)
    c.filter = 'blur(' + (index % 2 ? 49 : 16) + 'px)'
    c.globalAlpha = index === 2 ? 0.48 : 0.36
    c.drawImage(leaf.canvas, 0, 0)
    c.filter = 'none'
    c.globalAlpha = 1
    const floor = c.createLinearGradient(0, 813, 0, 1420)
    floor.addColorStop(0, '#fff0')
    floor.addColorStop(0.48, papers[index][1] + 'd5')
    floor.addColorStop(1, papers[index][2] + 'aa')
    c.fillStyle = floor
    c.fillRect(0, 0, 1440, 1440)
  }
  grain(c, 6)
  backgrounds.set(index, c.canvas)
  return c.canvas
}
const camera = new T.PerspectiveCamera(32, 1, 0.1, 100)
const models = []
// Filament's temporal dithering can otherwise change pixels on identical repeated stills.
// Keep only the most recent export, so previews cannot evict its protected subject.
let previousExport
// Measure only the reflected light, in full-frame coordinates even for tiled exports.
// Keep the sharp artwork and the final silhouette in the normal high-resolution pass.
function reflectedLight(f, w, h, editing) {
  if (!f.reflections || f.localMirrors===false) return
  const items = f.items.filter(o => !o.hidden)
  // Skip proof masks and lone convex objects. Handles and open lids can reflect their own body.
  if (items.some(o => o.proofInk)) return
  if (items.length === 1) {
    const o = items[0], spec = products[o.kind]
    if (o.kind !== 'cup' && !spec?.handle && spec?.device !== 'laptop') return
  }
  if (!items.some(o => !o.glass && (o.gloss > 30 || o.shine > 50))) return
  const scale = 960 / Math.max(w, h)
  const width = Math.max(1, Math.round(w * scale)), height = Math.max(1, Math.round(h * scale))
  const field = render.draw(f, width, height, null, false, editing, true)
  // Soften thin, discontinuous screen-space hits, never the printed image.
  const soft = document.createElement('canvas')
  soft.width = width
  soft.height = height
  const ctx = soft.getContext('2d')
  ctx.filter = 'blur(4px)'
  ctx.drawImage(field, 0, 0)
  return soft
}
function addReflections(subject, field) {
  const canvas = document.createElement('canvas')
  canvas.width = subject.width
  canvas.height = subject.height
  const c = canvas.getContext('2d')
  c.drawImage(subject, 0, 0)
  c.globalCompositeOperation = 'hard-light'
  c.globalAlpha = .72
  c.drawImage(field, 0, 0, canvas.width, canvas.height)
  c.globalAlpha = 1
  c.globalCompositeOperation = 'destination-atop'
  c.drawImage(subject, 0, 0)
  return canvas
}
// Some older WebGL swap chains return a cleared first read after a size change.
let exportAlphaProbe
function drawExportSample(f,w,h,transparent) {
  const glCanvas=render.canvas, resized=glCanvas.width!==w || glCanvas.height!==h
  const draw=()=>render.draw(f,w,h,null,false,null,false,transparent)
  draw()
  if(!resized || !f.items.some(o=>!o.hidden))return
  // Check the GPU sample, not the opaque backdrop or the shadow catcher.
  // Once per resized surface, never per steady-size frame or every export tile.
  if(!exportAlphaProbe){
    const test=document.createElement('canvas');test.width=test.height=32
    exportAlphaProbe=test.getContext('2d',{willReadFrequently:true})
    exportAlphaProbe.globalCompositeOperation='copy'
  }
  const probe=exportAlphaProbe
  probe.drawImage(glCanvas,0,0,32,32)
  const pixels=probe.getImageData(0,0,32,32).data
  for(let i=3;i<pixels.length;i+=4)if(pixels[i])return
  // A legitimately offscreen object is still transparent after one retry.
  draw()
}
// The margin of a tile must hold everything ambient occlusion can reach from the tile itself, or each join
// turns into a dark band. The reach grows with the picture, so the tile shrinks to keep the GPU surface below 10 MP.
// The outer part of the reach adds little, and a slow GPU cannot afford many tiles: the margin stops at 256.
// Up to 4096 px 128 is enough for the largest usual frame, a mug with a reach of 306.
// From a closer view than usual every tile of the frame shrinks the radius alike, so the reach stays the same.
function exportTiles(w, h, reach) {
  const large = Math.max(w,h) > 4096, usual = large ? 640 : 320
  const pad = large ? Math.min(256, Math.max(128, Math.ceil(reach) + 16)) : reach > 308 ? 256 : 128
  return {tile:Math.min(1320, 1580 - 2*pad), pad, occlusion:Math.min(1, usual / reach)}
}
function exportSubject(f, w, h, supersample, transparent) {
  const stamp = JSON.stringify([
    supersample, transparent, f.floating, f.slit, f.reflector, f.bounce, f.bankWidth, f.lightCard, f.bg, f.ground, f.mode, f.blur, f.optics, f.focusY, w,
    h,
    f.items,
    f.look,
    f.power, f.keyHeight,f.keyColor,f.nightLighting,f.worldColor,f.edgePanel,f.edgeAzimuth,f.edgeHeight,f.edgeWidth,f.edgePower,f.edgeColor,f.edgeShape,f.panelShape, f.exposureEV, f.colorView, f.sidePanel, f.panelAzimuth, f.panelHeight, f.panelWidth, f.panelPower, f.panelColor, f.worldContrast,
    f.direction,
    f.reflections, f.localMirrors, f.probeBlur, f.floatingRim, f.rimPower, f.rimSpread, f.rimBackdrop, f.rimColor, f.softness, f.hdri, f.iblAngle, f.iblPower, f.kelvin,
    f.angle,
    f.elev,
    f.cameraRoll || 0, f.cameraX, f.cameraY, f.cameraZ,
    f.fov,
    f.zoom,
    f.px,
    f.py,
  ])
  if (previousExport?.stamp !== stamp) {
    const field = reflectedLight(f,w,h)
    const c = surface(w, h)
    claimCanvas(c.canvas, w, h)
    if (supersample) {
      // Average 2x2 real Filament samples. Overlap tiles for screen-space shading,
      // keeping the GPU surface below 10 MP at any export size.
      const split = w*h>2304000 || Math.max(w,h)>2048
      // Equal tiles with space for ambient occlusion across the join.
      // Only a drawn scene knows how near its objects are.
      if (split) render.draw(f,64,64,null,false,null,false,transparent)
      const layout = exportTiles(w, h, split ? render.occlusionReach(h) : 0)
      const tile = n => split ? Math.ceil(n / Math.ceil(n / layout.tile)) : n
      const tw = tile(w), th = tile(h)
      const pad = split ? layout.pad : 0
      // Shading in a narrow gap differs a little between tiles, so fade each one into its neighbor.
      const join = split ? 64 : 0
      const [piece, mask] = split ? [surface(tw+join,th+join), surface(tw+join,th+join)] : []
      try {
        if (split) render.scaleOcclusion(layout.occlusion)
        for(let y=0;y<h;y+=th) for(let x=0;x<w;x+=tw) {
          const dx=Math.min(tw+join,w-x),dy=Math.min(th+join,h-y)
          camera.setViewOffset(w,h,x-pad-f.px*w,y-pad-f.py*h,tw+2*pad,th+2*pad)
          camera.updateProjectionMatrix()
          drawExportSample(f,2*(tw+2*pad),2*(th+2*pad),transparent)
          if(!split) { c.drawImage(render.canvas,0,0,2*dx,2*dy,x,y,dx,dy); continue }
          mask.globalCompositeOperation='copy'
          mask.fillStyle='#000'
          mask.fillRect(0,0,dx,dy)
          mask.globalCompositeOperation='destination-in'
          for(const [on,right,down] of [[x,join,0],[y,0,join]]) if(on) {
            const fade=mask.createLinearGradient(0,0,right,down)
            fade.addColorStop(0,'#0000');fade.addColorStop(1,'#000')
            mask.fillStyle=fade
            mask.fillRect(0,0,dx,dy)
          }
          piece.globalCompositeOperation='copy'
          piece.drawImage(render.canvas,2*pad,2*pad,2*dx,2*dy,0,0,dx,dy)
          piece.globalCompositeOperation='destination-in'
          piece.drawImage(mask.canvas,0,0)
          // Remove the faded share of the neighbor, then add this one: transparency stays exact.
          c.globalCompositeOperation='destination-out'
          c.drawImage(mask.canvas,x,y)
          c.globalCompositeOperation='lighter'
          c.drawImage(piece.canvas,x,y)
        }
      } finally {
        render.scaleOcclusion(1)
        c.globalCompositeOperation='source-over'
        camera.setViewOffset(w,h,-f.px*w,-f.py*h,w,h)
        camera.updateProjectionMatrix()
      }
    } else {
      drawExportSample(f,w,h,transparent)
      c.drawImage(render.canvas, 0, 0)
    }
    const rgba = c.getImageData(0, 0, w, h)
    for (let i = 3; i < rgba.data.length; i += 4) {
      if (rgba.data[i] <= 1) rgba.data[i] = 0
      else if (rgba.data[i] >= 254) rgba.data[i] = 255
    }
    c.putImageData(rgba, 0, 0)
    previousExport = { stamp, canvas: field ? addReflections(c.canvas, field) : c.canvas }
  } else render.draw(f,w,h,null,false,null,false,transparent) // Sync model transforms for the floor shadows.
  return previousExport.canvas
}
// Project short sections of the handle independently so light can pass through the loop.
function handleShadows(child) {
  const g = child.geometry, {position} = g.attributes
  const {radialSegments, heightSegments, tubularSegments} = g.parameters
  const steps = tubularSegments || heightSegments
  const sections = []
  let previous
  for (let i = 0; i <= 12; i++) {
    const row = Math.round(i * steps / 12), ring = []
    for (let j = 0; j < 8; j++) {
      const side = Math.round(j * radialSegments / 8)
      const index = tubularSegments ? side * (steps + 1) + row : row * (radialSegments + 1) + side
      ring.push(new T.Vector3().fromBufferAttribute(position, index).applyMatrix4(child.matrix))
    }
    if (previous) sections.push(previous.concat(ring))
    previous = ring
  }
  return sections
}
// Only the base touches the floor. The cap and handle also cast a shadow.
function shadowShape(m) {
  // The lid and deck occlude the keys. Project them separately so the gap
  // between them stays open, even with a low side light.
  if (m.userData.hinge) {
    const parts = [], base = []
    for (const child of m.children) {
      const which = child.userData.shadowPart
      if (!which) continue
      const g = child.geometry
      if (!g.boundingBox) g.computeBoundingBox()
      const { min, max } = g.boundingBox
      const corners = []
      for (const x of [min.x,max.x]) for (const y of [min.y,max.y]) for (const z of [min.z,max.z]) {
        const point = new T.Vector3(x,y,z).applyMatrix4(child.matrix)
        corners.push(point)
        if (which === 'deck' && y === min.y) base.push(point)
      }
      parts.push(corners)
    }
    return {base, parts, points:parts.flat()}
  }
  if (products[m.name]) {
    const points=[], base=[]
    // Sheets are kept in the axes of the top one. The floor needs their height in the object.
    const top = m.item && paperStack(m.item) && paperTop(m.item).matrix
    let handle
    for (const child of m.children) {
      const g=child.geometry, pos=g.attributes.position
      if (g.userData.handle) {
        handle = handleShadows(child)
        continue
      }
      if (!g.boundingBox) g.computeBoundingBox()
      const min=g.boundingBox.min.y+child.position.y
      for(let i=0;i<pos.count;i+=Math.max(1,Math.floor(pos.count/220))) {
        const v=new T.Vector3(pos.getX(i),pos.getY(i),pos.getZ(i)).applyMatrix4(child.matrix)
        points.push(v)
        if(top ? v.clone().applyMatrix4(top).y<.04 : min<.025 && v.y<.04) base.push(v)
      }
    }
    const parts = handle && [points, ...handle]
    return {points: parts ? parts.flat() : points, base: base.length > 2 ? base : points, parts}
  }
  const body = m.children[0].geometry
  const profile = body.userData.profile
  const base = [],
    points = []
  function ring(dst, radius, y) {
    for (let i = 0; i < 32; i++) {
      const a = (tau * i) / 32
      dst.push(new T.Vector3(radius * Math.cos(a), y, radius * Math.sin(a)))
    }
  }
  if (profile) {
    const r = Math.max(...profile.map(([x]) => x))
    const foot = m.name === 'can' ? m.children[1].geometry.userData.profile : profile
    ring(base, Math.max(...foot.filter(([, y]) => y === 0).map(([x]) => x)), 0)
    ring(points, r, profile.find(([x]) => x === r)[1])
    ring(points, r, profile.findLast(([x]) => x === r)[1])
    if (m.name === 'cup') {
      const parts = [points.concat(base), ...handleShadows(m.children[2])]
      return { base, parts, points: parts.flat() }
    }
    if (m.name === 'can') {
      const lid = m.children[3].geometry.userData.profile
      ring(points, Math.max(...lid.map(([x]) => x)), Math.max(...lid.map(([, y]) => y)))
    }
  } else {
    const pad = m.name === 'tablet' ? m.children[1] : null
    if (pad) {
      const {width, height, depth} = pad.geometry.parameters
      for (const x of [-width / 2, width / 2])
        for (const z of [-depth / 2, depth / 2])
          base.push(new T.Vector3(x, -height/2, z).add(pad.position))
    }
    const { width, height, depth } = body.parameters
    for (const x of [-width / 2, width / 2])
      for (const z of [-depth / 2, depth / 2]) {
        if (!pad) base.push(new T.Vector3(x, 0, z))
        points.push(new T.Vector3(x, height, z))
      }
  }
  for (const child of m.children.slice(1)) {
    const { radiusTop, height, radius, tube } = child.geometry.parameters
    if (radiusTop) ring(points, radiusTop, child.position.y + height / 2)
    if (tube && !child.rotation.x) {
      for (let i = 0; i < 16; i++) {
        const a = (tau * i) / 16
        points.push(
          new T.Vector3((radius + tube) * Math.cos(a), (radius + tube) * Math.sin(a), 0).applyMatrix4(
            child.matrix,
          ),
        )
      }
    }
  }
  return { base, points: points.concat(base) }
}

function shadowHull(c, p, canvas = c.canvas) {
  p.sort((a, b) => a.x - b.x || a.y - b.y)
  const hull = []
  for (let side = 0; side < 2; side++) {
    const start = hull.length
    for (const v of p) {
      while (hull.length > start + 1) {
        const a = hull.at(-2),
          b = hull.at(-1)
        if ((b.x - a.x) * (v.y - a.y) > (b.y - a.y) * (v.x - a.x)) break
        hull.pop()
      }
      hull.push(v)
    }
    hull.pop()
    p.reverse()
  }
  for (const [i, v] of hull.entries()) {
    const x = ((v.x + 1) * canvas.width) / 2,
      y = ((1 - v.y) * canvas.height) / 2
    if (i === 0) c.moveTo(x, y)
    else c.lineTo(x, y)
  }
  c.closePath()
}

// The gradient follows the projected light ray from the near edge of the base.
function shadowGradient(c, base, points, floor, dx, dz, fade, project, color = [16, 21, 33]) {
  const length = Math.hypot(dx, dz)
  if (!fade || length < 1e-6) return `rgb(${color})`
  const ux = dx / length, uz = dz / length
  const along = p => p.x * ux + p.z * uz
  const center = base.reduce((v, p) => v.add(p), new T.Vector3()).multiplyScalar(1 / base.length)
  const near = Math.max(...base.map(along))
  const far = Math.max(...points.map(p => along(p) + length * (p.y - floor)))
  const point = n => project(new T.Vector3(center.x + ux * (n - along(center)), floor, center.z + uz * (n - along(center))))
  const a = point(near), b = point(Math.max(far, near + .001))
  if (Math.hypot(a.x - b.x, a.y - b.y) < .01) return `rgb(${color})`
  const g = c.createLinearGradient(a.x, a.y, b.x, b.y)
  g.addColorStop(0, `rgb(${color})`)
  g.addColorStop(1, `rgba(${color},${1 - .9 * fade})`)
  return g
}
const floorSubject = document.createElement('canvas').getContext('2d')
let shadowPlate = document.createElement('canvas').getContext('2d')
// Near-field diffuse colour on the existing studio receiver. This is not full GI:
// only chromatic excess is added; neutral energy is already in the fill/receiver.
// Eight broad world-space reflector lobes follow the foot and incident illumination.
// source-atop keeps the original shadow coverage: no colouring of clean background.
function receiverBounce(layer, f) {
  if(f.mode!=='studio' || f.bg===null || f.floating || f.tintShadows===false || f.look==='horizon')return
  const w=layer.canvas.width,h=layer.canvas.height
  const axis=new T.Vector3(...lightDirection(f)).normalize().multiplyScalar(-1)
  const light=lightPreset(f), key=light.key*sceneKeyPower(f)/560, fill=light.ambient*(f.iblPower??100)/30300
  const incoming=Math.min(1.5,.65*key+.35*fill)
  if(incoming<.01)return
  const receiver=new T.Color(f.ground||'#ffffff')
  const encode=x=>x<=.0031308?12.92*x:1.055*Math.pow(x,1/2.4)-.055
  const decode=x=>x<=.04045?x/12.92:Math.pow((x+.055)/1.055,2.4)
  // Match the existing receiver's display-space tone (see castShadow below),
  // then add single-bounce radiance in linear RGB, not a painted solid tint.
  const ground=receiver.toArray(), pedestal=ground.map(c=>decode(Math.max(0,.8*encode(c)-58/255)))
  const proj=(x,y,z)=>{const p=new T.Vector3(x,y,z).project(camera);return [(p.x+1)*w*.5,(1-p.y)*h*.5]}
  const visible=models.filter(m=>!m.item.glass&&!m.item.hidden)
  let processed=0
  layer.save();layer.globalCompositeOperation='source-atop'
  for(const m of visible){
    const o=m.item, colour=new T.Color(o.color||'#ffffff').toArray(), min=Math.min(...colour)
    const excess=colour.map(c=>Math.max(0,c-min)),chroma=Math.max(...excess),diffuse=1-Math.min(1,Math.max(0,(o.metal||0)/100))
    if(chroma<.045||diffuse<.1)continue
    const shape=m.shadowShape??=shadowShape(m)
    if(!shape.base?.length)continue
    const foot=shape.base.map(p=>p.clone().applyMatrix4(m.matrixWorld)),xs=foot.map(p=>p.x),zs=foot.map(p=>p.z),ys=foot.map(p=>p.y)
    const loX=Math.min(...xs),hiX=Math.max(...xs),loZ=Math.min(...zs),hiZ=Math.max(...zs),floor=Math.min(0,...ys)
    const rx=(hiX-loX)*.5,rz=(hiZ-loZ)*.5,r=Math.min(rx,rz),cx=(loX+hiX)*.5,cz=(loZ+hiZ)*.5
    if(r<.025||!isFinite(r)||camera.position.y<=floor+.02)continue
    const lift=Math.max(0,Math.min(...ys)-floor),atten=1/(1+(2.8*lift/r)**2)
    if(atten<.025)continue
    if(++processed>8)break // fixed budget; neutral and non-diffuse objects did not spend slots
    // The scalar receiver already contains the neutral bounce; transfer only
    // the difference to an equal-luminance diffuse colour. No global exposure lift.
    const Y=.2126*colour[0]+.7152*colour[1]+.0722*colour[2]
    const rgb=colour.map((c,i)=>Math.round(255*encode(Math.max(0,Math.min(1,pedestal[i]+ground[i]*(c-Y)*.20*diffuse*incoming)))))
    for(let j=0;j<8;j++){
      const a=(j+.5)*Math.PI*.25,nx=Math.cos(a),nz=Math.sin(a)
      // Actual projected support, not its bounding ellipse, anchors each side sample.
      let edge=-Infinity;for(const p of foot)edge=Math.max(edge,(p.x-cx)*nx+(p.z-cz)*nz)
      const qx=cx+nx*(edge+.08*r),qz=cz+nz*(edge+.08*r),fall=.99*r
      const l=proj(qx,floor,qz),u=proj(qx+fall,floor,qz),v=proj(qx,floor,qz+fall)
      const dx=u[0]-l[0],dy=u[1]-l[1],ex=v[0]-l[0],ey=v[1]-l[1]
      if(Math.abs(dx*ey-ex*dy)<.1)continue
      const facing=Math.max(0,nx*axis.x+nz*axis.z),power=Math.min(.90,.34*fill+.64*key*facing)*atten
      if(power<.003)continue
      layer.save();layer.transform(dx,dy,ex,ey,l[0],l[1])
      const g=layer.createRadialGradient(0,0,0,0,0,1)
      g.addColorStop(0,`rgba(${rgb},${power})`);g.addColorStop(.38,`rgba(${rgb},${power*.77})`);g.addColorStop(.76,`rgba(${rgb},${power*.15})`);g.addColorStop(1,`rgba(${rgb},0)`)
      layer.fillStyle=g;layer.fillRect(-1,-1,2,2);layer.restore()
    }
  }
  layer.restore()
}
// A layer the browser could not hold would leave the file without shadows and say nothing.
function claimShadowLayer(f, w, h) {
  if (f.tintShadows !== false) claimCanvas(shadowPlate.canvas, w, h)
}
function castShadow(c, f, drawMask) {
  c.save()
  if (f.tintShadows === false) {
    c.globalCompositeOperation = 'multiply'
    drawMask(c)
  } else {
    const { width, height } = c.canvas
    const layer = shadowPlate
    if (layer.canvas.width !== width || layer.canvas.height !== height) {
      layer.canvas.width = width
      layer.canvas.height = height
    } else layer.clearRect(0, 0, width, height)
    layer.save()
    drawMask(layer)
    layer.restore()
    layer.save()
    // Plus Darker in display RGB: max(0, backdrop + source - 1).
    // Source = 1 - .2 * backdrop - offset. Apply coverage only after per-channel clipping.
    const contrast = 1 + 2 * (f.look === 'sun' ? 39 : 58) / 255
    layer.filter = `brightness(${.8 / contrast}) contrast(${contrast})`
    layer.globalCompositeOperation = 'source-in'
    layer.drawImage(c.canvas, 0, 0)
    layer.restore()
    receiverBounce(layer,f)
    c.globalCompositeOperation = 'source-atop'
    c.drawImage(layer.canvas, 0, 0)
  }
  c.restore()
}
// The base print controls contact and softness, never the outline of a cast shadow.
function worldModelBounds() {
  const box=new T.Box3()
  for(const model of models)box.expandByObject(model,true)
  return box
}
// Objects turn and scale around their middle.
function placeModel(model, o) {
  model.position.set(o.x, o.y, o.z)
  model.rotation.set((o.pitch || 0) * rad, o.yaw * rad, (o.roll || 0) * rad, 'YXZ')
  if (o.roll || o.pitch) {
    const mid = ((formats[o.kind]?.[2] ?? 3.56) * o.height) / 2
    model.position.y += mid
    model.position.sub(new T.Vector3(0, mid, 0).applyQuaternion(model.quaternion))
  }
  model.scale.set(o.scale, o.height, o.scale)
  if (!paperStack(o)) return
  // The pose of the object, then the place of its top sheet. The two do not reduce to a turn and a scale.
  const top = paperTop(o)
  model.matrixAutoUpdate = false
  model.updateMatrix()
  model.matrix.multiply(top.matrix)
  model.quaternion.multiply(top.quaternion)
}
function itemBox(o) {
  // A model on screen already has its lid open and its sheet bent.
  const stack = paperStack(o)
  let model = models.find(m => m.item === o && m.name === o.kind && (!stack || m.gpu.paper?.pose === sheetPose(o)))
  if (!model) {
    model = buildObject(o.kind, o)
    if (stack && sheetBent(o)) bendSheet(model.children[0].geometry, o)
  }
  model = model.clone()
  placeModel(model, o)
  model.updateMatrixWorld(true)
  return new T.Box3().setFromObject(model, true)
}
const lowestPoint = o => itemBox(o).min.y
const hasFloor = s => s.bg !== null && !s.floating
// Height above the floor that an edit has to keep. An object nobody lifted stands on the floor.
const restHeight = o => o.y ? lowestPoint(o) : 0
function settle(s, o, rest, turned) {
  if (!hasFloor(s) || !(turned || o.roll || o.pitch)) return
  o.y = +(o.y + rest - lowestPoint(o)).toFixed(6) || 0
}
// On floor: a tilted object that was only turned in the air comes down.
function settleScene(s) {
  for (const o of s.items) if ((o.roll || o.pitch) && (!o.y || s.items.length === 1)) settle(s, o, 0)
}
// Filament and Cycles receive the same plane. Moving this receiver never
// changes a saved object pose (including old scenes intersecting world Y=0).
function receiverFloorY(bounds=worldModelBounds()){return Math.min(0,bounds.min.y)-.002}
// The tallest point of a tilted sole is not its height above the floor:
// the near edge can still touch. Clip the projected support to a near-floor
// slab instead of switching the shadow for the whole object off at 0.5.
function nearFloorFootprint(foot,floor) {
  if(foot.length<3)return null
  let low=Infinity,high=-Infinity
  for(const v of foot){low=Math.min(low,v.y);high=Math.max(high,v.y)}
  const lift=Math.max(0,low-floor), limit=floor+.5
  if(low>=limit)return null
  const cut=Math.min(limit,low+.12),fade=Math.min(1,(limit-low)/.12)
  const opacity=Math.exp(-lift*6)*fade*fade*(3-2*fade)
  if(high<=cut)return {points:foot,opacity}
  // Preserve height on the outline so a long tilted sheet gets continuous
  // intersections with the cut, even if its bottom face has only 4 vertices.
  const rows=foot.slice().sort((a,b)=>a.x-b.x||a.z-b.z||a.y-b.y)
    .filter((v,i,a)=>!i||v.x!==a[i-1].x||v.z!==a[i-1].z)
  const chain=points=>{
    const out=[]
    for(const v of points){
      while(out.length>=2){const a=out.at(-2),b=out.at(-1)
        if((b.x-a.x)*(v.z-a.z)-(b.z-a.z)*(v.x-a.x)>0)break
        out.pop()}
      out.push(v)
    }
    out.pop();return out
  }
  const loop=chain(rows).concat(chain(rows.reverse())),points=foot.filter(v=>v.y<cut)
  for(let i=0;i<loop.length;i++){
    const a=loop[i],b=loop[(i+1)%loop.length]
    if((a.y<cut)===(b.y<cut))continue
    const t=(cut-a.y)/(b.y-a.y)
    points.push({x:a.x+t*(b.x-a.x),y:cut,z:a.z+t*(b.z-a.z)})
  }
  return points.length>=3?{points,opacity}:null
}
function floorBounds(c,dx,dz,casterBox) {
  // Fit the actual geometry, including bent sheets and open lids. Keep the receiver
  // below every triangle so none can obscure the shadow from the underside.
  const box=casterBox?casterBox.clone():worldModelBounds(),receiver=receiverFloorY(box)
  const floor=Math.min(0,box.min.y)
  const height = box.max.y - floor
  box.min.x += Math.min(0, dx * height)
  box.max.x += Math.max(0, dx * height)
  box.min.z += Math.min(0, dz * height)
  box.max.z += Math.max(0, dz * height)
  const {x,z} = box.getCenter(new T.Vector3())
  const radius = Math.max(box.max.x-x, box.max.z-z, 1) + 1.5
  const bounds={x,y:receiver,z,radius,height}
  if(!c)return bounds
  c.save()
  c.fillStyle = '#000'
  c.fillRect(0,0,c.canvas.width,c.canvas.height)
  // Red stores the base, green the neighbourhood over which its shadow softens.
  c.shadowBlur = c.canvas.width / radius * 1.3
  c.shadowColor = '#00ff00'
  for (const m of models) {
    const {base} = (m.shadowShape ??= shadowShape(m))
    const foot = base.map(p => p.clone().applyMatrix4(m.matrixWorld))
    const patch=nearFloorFootprint(foot,floor)
    if (!patch) continue
    c.beginPath()
    shadowHull(c, patch.points.map(p => ({x:(p.x-x)/radius, y:(z-p.z)/radius})))
    c.fillStyle = '#ffff00'
    c.globalAlpha = patch.opacity * (m.item.glass ? .25 : 1)
    c.fill()
  }
  c.restore()
  return bounds
}
function floorOpacity(f) {
  const light = lightPreset(f)
  const key = light.key * sceneKeyPower(f)
  const fill = light.ambient * ((f.iblPower ?? 100) / 100)
  const contrast = (key / Math.max(1, key + fill)) * (1 + light.ambient / light.key)
  const opacity = f.look === 'sun' ? .64 : Math.min(1, (light.points ? 1 : light.shadow) * contrast)
  return opacity * (models.every(m => m.item.glass) ? .26 : 1)
}
function floorShadows(c, w, h, f, draft = false, matte = false) {
  if (!models.length || (f.groundCast===false && f.groundContact===false)) return
  const opacity = floorOpacity(f)
  const source = render.canvas
  const scale = Math.min(1, (draft ? 960 : 6144)/Math.max(w,h), source.width/w, source.height/h)
  const width = Math.max(1,Math.round(w*scale)), height = Math.max(1,Math.round(h*scale))
  render.floor(f, width, height, f.tintShadows !== false && f.look === 'sun' ? opacity * .78 : opacity,draft)
  const draw = target => target.drawImage(source,0,source.height-height,width,height,0,0,w,h)
  if (!matte) return castShadow(c,f,draw)
  // Export has no receiver colour. Keep the real Filament catcher coverage,
  // not the RGB of the studio floor; a neutral black mask attenuates the
  // eventual destination without brightening dark backgrounds. c is empty.
  c.save()
  draw(c)
  c.globalCompositeOperation = 'source-in'
  c.fillStyle = '#000'
  c.fillRect(0,0,w,h)
  c.restore()
}
function horizon(c, w, h, f) {
  const g = c.createLinearGradient(0, 0, 0, h)
  g.addColorStop(0.61, '#000')
  g.addColorStop(0.64, '#040910')
  g.addColorStop(0.657, '#19304a')
  g.addColorStop(0.68, '#32507576')
  g.addColorStop(0.72, '#51638110')
  g.addColorStop(0.82, '#f5f7ff36')
  c.fillStyle = g
  c.fillRect(0, 0, w, h)
  // Project the model onto a low studio floor even when the camera looks up at it.
  const softness = shadowSoftness(f) / 100
  castShadow(c, f, target => {
    target.fillStyle = '#0b224b'
    const [dx, , dz] = lightDirection(f)
    for (const m of models) {
      const { base, points } = (m.shadowShape ??= shadowShape(m))
      const world = points.map((p) => p.clone().applyMatrix4(m.matrixWorld))
      const bounds = new T.Box3().setFromPoints(world.map((p) => p.clone().project(camera)))
      const width = ((bounds.max.x - bounds.min.x) * w) / 2
      const y = Math.max(0.74 * h, ((1 - bounds.min.y) * h) / 2 + width * 0.14)
      const shadow = world.map((p) => {
        const height = (p.y - m.position.y) * 0.25
        p.x += height * dx
        p.z += height * dz
        p.y = m.position.y
        return p.applyMatrix4(camera.matrixWorldInverse)
      })
      const center = new T.Box3().setFromPoints(shadow).getCenter(new T.Vector3())
      const k = camera.projectionMatrix.elements[0] / Math.max(camera.near, -center.z)
      for (const p of shadow) {
        p.x = (bounds.min.x + bounds.max.x) / 2 + (p.x - center.x) * k
        p.y = 1 - (2 * y) / h - (((p.z - center.z) * k * w) / h) * 0.087
      }
      if (shadowFade(f)) {
        const project = p => {
          p.applyMatrix4(camera.matrixWorldInverse)
          return {x: ((bounds.min.x + bounds.max.x) / 2 + (p.x - center.x) * k + 1) * w / 2,
            y: y + (p.z - center.z) * k * w * .087 / 2}
        }
        target.fillStyle = shadowGradient(target, base.map(p => p.clone().applyMatrix4(m.matrixWorld)),
          points.map(p => p.clone().applyMatrix4(m.matrixWorld)), m.position.y, dx * .25, dz * .25, shadowFade(f) / 100, project, [11, 34, 75])
      }
      target.beginPath()
      shadowHull(target, shadow)
      target.globalAlpha = f.tintShadows === false ? .93 : .61
      target.filter = 'blur(' + width * softness * 0.049 + 'px)'
      target.fill()
    }
  })
}
function paintBackdrop(c, w, h, f) {
  const bg = customImages.get(f.bg) || paper(f.bg)
  const scale = Math.max(w / bg.width, h / bg.height) * (f.blur ? 1.12 : 1)
  const bw = bg.width * scale,
    bh = bg.height * scale
  c.save()
  if (f.blur) c.filter = 'blur(' + (f.blur * w) / 2400 + 'px)'
  c.drawImage(bg, (w - bw) / 2, (h - bh) / 2, bw, bh)
  c.restore()
}
// A lone mug is looked at lower than the other objects.
const mugFocus = 1.16
function aimCamera(eye, f, w, h) {
  const a = (f.angle * Math.PI) / 180,
    b = (f.elev * Math.PI) / 180
  const distance = (2.46 / Math.tan((f.fov * Math.PI) / 360) / f.zoom) * Math.max(1, (0.74 * h) / w)
  const target = new T.Vector3(0, f.focusY ?? (f.items.length === 1 && f.items[0].kind === 'cup' ? mugFocus : 1.8), 0)
  target.add(new T.Vector3(f.cameraX || 0, f.cameraZ || 0, f.cameraY || 0))
  eye.aspect = w / h
  eye.fov = f.fov
  // A poster next to a mug takes the camera far away.
  eye.far = distance > 60 ? distance * 2 : 100
  eye.position
    .set(distance * Math.sin(a) * Math.cos(b), distance * Math.sin(b), distance * Math.cos(a) * Math.cos(b))
    .add(target)
  eye.rotation.set(-b, a, (f.cameraRoll || 0) * rad, 'YXZ')
  eye.setViewOffset(w, h, -f.px * w, -f.py * h, w, h)
  eye.updateProjectionMatrix()
}
function paint(f, canvas, width, transparent = false, exporting = false, motion = false, supersample = false, liveReference = false, shadowCutout = false, fullStudio = false) {
  const h = Math.round((width * f.h) / f.w),
    w = width
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w
    canvas.height = h
  }
  const c = canvas.getContext('2d')
  const treatment = !transparent && f.treatment && activeTreatment(f)
  canvas.classList.toggle('cutout', f.bg === null && !treatment)
  aimCamera(camera, f, w, h)
  // The ordinary view stays under the live render: drawRT covers it only with a frame of this very camera.
  const underRT = canvas===photo && !exporting && !!rtMode && !backEditing() && !treatment
  const onFloor = !transparent && f.bg !== null && !f.floating && !(f.mode === 'studio' && f.look === 'horizon')
  let subject = exporting ? exportSubject(f, w, h, supersample, transparent) : render.canvas
  if (!exporting) {
    const editing = canvas === photo && panel === 'item' ? current() : null
    const preview = !fullStudio && (motion || (canvas !== photo && w <= 550))
    const field = !preview && reflectedLight(f, w, h, editing)
    // Selection has its own overlay. A highlight tint would also change the
    // absorbing volume, reflected neighbours and the next Cycles capture.
    const highlight = canvas === photo && !rtMode && selected === 'object' && !current()?.glass && (panel === 'item' || panel === 'material')
    render.draw(f, w, h, highlight ? litPart : null, preview, editing, false, transparent, false, underRT)
    if (field) subject = addReflections(subject, field)
    // The floor mask reuses the Filament canvas. Preserve the subject above the tinted background.
    else if (onFloor) {
      const tmp = floorSubject
      if (tmp.canvas.width !== w || tmp.canvas.height !== h) {
        tmp.canvas.width = w
        tmp.canvas.height = h
      }
      tmp.globalCompositeOperation = 'copy'
      tmp.drawImage(subject, 0, 0)
      subject = tmp.canvas
    }
  }
  c.clearRect(0, 0, w, h)
  if (!transparent && f.bg !== null) {
    if (f.mode === 'studio') {
      c.fillStyle = f.ground
      c.fillRect(0, 0, w, h)
      if (!f.floating && f.look === 'horizon') horizon(c, w, h, f)
      else if (!f.floating) {
        const light = c.createRadialGradient(
          w * 0.25,
          h * 0.78,
          0,
          w * 0.25,
          h * 0.78,
          Math.hypot(w, h) * 0.73,
        )
        light.addColorStop(0, '#fffafa4a')
        light.addColorStop(0.38, '#fffafa13')
        light.addColorStop(0.69, '#151a2515')
        light.addColorStop(1, '#14192830')
        c.save()
        c.globalAlpha = .6
        c.fillStyle = light
        c.fillRect(0, 0, w, h)
        c.restore()
      }
    } else {
      paintBackdrop(c, w, h, f)
    }
    if (f.oldLeaves) {
      c.save()
      const side = Math.max(w, h)
      c.globalAlpha = 0.36
      c.drawImage(leafShadow(), (w - side) / 2, (h - side) / 2, side, side)
      c.restore()
    }
    if (onFloor && f.look==='beam') flagShadows(c,f,w,h)
    if (onFloor && exporting) claimShadowLayer(f,w,h)
    if (onFloor) floorShadows(c, w, h, f, !exporting && (!fullStudio && !liveReference && canvas !== photo || motion))
  }
  // Do not include painted stage, overlays or flat photographic effects.
  if (transparent && exporting && shadowCutout && !f.floating) {
    claimShadowLayer(f,w,h)
    floorShadows(c,w,h,f,false,true)
  }
  if (canvas===photo && !exporting && !treatment && !underRT) drawCameraGrid(c,w,h)
  c.drawImage(subject, 0, 0)
  if (treatment) {
    const img = uploads.get(treatment.id)
    c.save()
    if (!motion) c.imageSmoothingQuality = 'high'
    c.globalAlpha = treatment.mix / 100
    // Keep the complete generated frame even when the provider rounds its aspect ratio.
    const scale = Math.min(w / img.width, h / img.height)
    const bw = Math.round(img.width * scale), bh = Math.round(img.height * scale)
    const x = Math.floor((w - bw) / 2), y = Math.floor((h - bh) / 2)
    if (bw < w) {
      c.drawImage(img, 0, 0, 1, img.height, 0, 0, x, h)
      c.drawImage(img, img.width-1, 0, 1, img.height, x+bw, 0, w-x-bw, h)
    } else if (bh < h) {
      c.drawImage(img, 0, 0, img.width, 1, 0, 0, w, y)
      c.drawImage(img, 0, img.height-1, img.width, 1, 0, y+bh, w, h-y-bh)
    }
    c.drawImage(img, x, y, bw, bh)
    c.restore()
  }
  if (!transparent && f.overlay && !f.overlay.hidden) {
    const layer = f.overlay
    c.save()
    c.globalAlpha = layer.opacity / 100
    c.globalCompositeOperation = layer.blend
    c.translate((layer.x || 0) * w, (layer.y || 0) * h)
    if (layer.angle) {
      c.translate(w/2,h/2)
      c.rotate(layer.angle * rad)
      c.translate(-w/2,-h/2)
    }
    const img = layer.effect === 'leaves' ? leafShadow(layer.tint) : uploads.get(layer.source)
    if (img) {
      const k = Math.max(w / img.width, h / img.height) * (layer.scale || 1)
      c.drawImage(img, (w - img.width * k) / 2, (h - img.height * k) / 2, img.width * k, img.height * k)
    } else if (layer.effect) {
      c.translate(w / 2, h / 2)
      c.rotate(-.48)
      const unit = Math.min(w, h) * (layer.scale || 1)
      c.scale(unit, unit)
      const clear = layer.tint + '00'
      const band = (x, radius) => {
        const g = c.createLinearGradient(x - radius, 0, x + radius, 0)
        g.addColorStop(0, clear)
        g.addColorStop(.2, layer.tint)
        g.addColorStop(.8, layer.tint)
        g.addColorStop(1, clear)
        c.fillStyle = g
        c.fillRect(x-radius, -1000, 2*radius, 2000)
      }
      if (layer.effect === 'blinds') {
        for (let i=-6; i<=6; i++) band(i*.165, .046)
      } else if (layer.effect === 'light') band(-.12, .138)
      else {
        const g = layer.effect === 'flare'
          ? c.createRadialGradient(-.21,-.45,0,-.21,-.45,.55)
          : c.createLinearGradient(.05, 0, -.31, 0)
        g.addColorStop(0, layer.tint)
        g.addColorStop(1, clear)
        c.fillStyle = g
        c.fillRect(-1000,-1000,2000,2000)
      }
    } else {
      const g = c.createLinearGradient(0, 0, w, h)
      g.addColorStop(0, layer.tint)
      g.addColorStop(1, layer.tint + '00')
      c.fillStyle = g
      c.fillRect(-w, -h, w * 3, h * 3)
    }
    c.restore()
  }
}

function printScale(kind) {
  const p = products[kind]
  if (p?.profile) return (2048/1152)*(p.print[1]-p.print[0]) / (tau*radiusAt(p.profile,(p.print[1]+p.print[0])/2))
  const dims = formats[kind]
  return dims ? ((2048 / 1152) * dims[2]) / dims[1] : flatModel({ kind }) ? 2.7 : 1
}
