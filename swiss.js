// Lock up the symbol and name so moving the sample logo keeps them together.
const swissBlack = '\u0000warmGeistBlack'
const swissAccent = '\u0000warmGeistAccent'
const swissWhite = '\u0000warmGeistWhite'
// Saved projects store these ids. The first three are black and white, the others also keep the original Arial wordmark.
const savedGeist = ['\u0000geistBlack', '\u0000geistAccent', '\u0000geistWhite']
const savedSwiss = ['\u0000swissBlack', '\u0000swissAccent', '\u0000swissWhite']
const swissMarks = [[swissBlack, swissAccent, swissWhite], savedGeist, savedSwiss]
const swissSymbols = new Map(swissMarks.flatMap((ids, set) =>
  ids.map((id, i) => [id, (set ? savedMogup : [mogupBlack, mogupAccent, mogupWhite])[i]])))
function drawSwissMark(c, id, x, y, w, h) {
  const mark = swissSymbols.get(id)
  if (!mark) return false
  const saved = savedSwiss.includes(id)
  // Draw the path and type directly at print resolution, even on a tilted label.
  c.save()
  c.translate(x, y)
  c.scale(w / 1656, h / 400)
  c.textAlign = 'left'
  c.textBaseline = 'alphabetic'
  drawMogupMark(c, mark, 0, 8, 390, 360)
  c.font = saved ? '700 366px Arial, sans-serif' : '600 366px Geist, sans-serif'
  c.fillStyle = mogupInks.get(mark)
  c.letterSpacing = saved ? '-19px' : '-13px'
  c.fillText('Mogup', 530, 310, 1100)
  c.restore()
  return true
}
for (const id of swissSymbols.keys()) {
  // Retain the intrinsic dimensions for saved layers and thumbnail images.
  const c = surface(1656, 400)
  drawSwissMark(c, id, 0, 0, 1656, 400)
  c.canvas.filename = 'Mogup'
  mogupMarks.set(id, c.canvas)
}
// Library artwork is laid out while the scripts load, before its font is ready.
// Measure and draw it again once, before the first frame of the studio.
let unmeasuredSamples = []
async function prepareSamples() {
  await Promise.all(['Geist', headlineFont].map(font => document.fonts.load(`600 16px '${font}'`, 'Mogup').catch(() => {})))
  for (const id of swissSymbols.keys()) {
    const c = printImage(id).getContext('2d')
    c.clearRect(0, 0, 1656, 400)
    drawSwissMark(c, id, 0, 0, 1656, 400)
  }
  const samples = unmeasuredSamples
  unmeasuredSamples = null
  for (const [o, paper] of samples) {
    stylePrintSample(o, paper)
    setMaterialColor(o, 'color', o.color)
  }
  layoutSetPrints()
}

function sampleInk(accent, background, dark = false, saved = false) {
  if (saved) {
    // The numbers of saved projects keep the ink they had on the former library colors.
    const color = background.toLowerCase()
    if (accent && color === mogupGreen) return '#b2fce8'
    if (accent && (dark || color === '#ffffff')) return mogupGreen
    if (accent && ['#adf9e6', '#cef576', '#ffadd0', '#ffc389'].includes(color)) return '#343fb3'
    if (accent && ['#b7a4ff', '#ff826c'].includes(color)) return '#ffffff'
    return dark ? '#ffffff' : '#000000'
  }
  const accents = { [tones.orange]:tones.cream, [tones.brick]:tones.cream, [tones.pine]:tones.yellow, [tones.brown]:tones.orange,
    [tones.pink]:tones.brick, [tones.yellow]:tones.pine, [tones.sage]:tones.pine, [tones.cream]:tones.orange, [tones.stock]:tones.orange, '#ffffff':tones.orange,
    [tones.sky]:tones.navy, [tones.sand]:tones.brick, [tones.terracotta]:tones.cream, [tones.navy]:tones.yellow }
  if (accent) return accents[background.toLowerCase()] || (dark ? tones.orange : mogupBrown)
  return dark ? mogupBeige : mogupBrown
}

function stylePrintSample(o, paper) {
  const kind = o.kind
  unmeasuredSamples?.push([o, paper])
  const slogan = 'To mog all mockups', title = 'To mog all\nmockups', wide = 'To mog\nall mockups'
  const margin = Math.min(paper, 1152) * .085
  const binding = kind === 'noteWire' || kind === 'book' ? paper * .085 : 0
  const folder = products[kind]
  const bottom = kind === 'folderPFI' ? 1152 * (1 - folder.pocket / folder.size[1]) : 1152
  let index = 0, wordmark = 0
  // Each corner shares a trim inset. Stack related lines inward from that corner.
  // Large type is sized by its width, captions by their type size.
  function place(key, corner, { width, size }, offset = 0, baseline = false) {
    const logo = key === 'logo'
    const inset = { left: 0, right: 6, top: 2, bottom: 8 }
    const [w, h] = logo ? dimensions(o, key) : blockText(o, key, null, inset)
    const lines = logo ? 1 : 1 + (o[key].split('\n').length - 1) * textStyle(o, key).leading
    const em = h / lines
    if (baseline) {
      // Cap height and baseline, so letters with tails do not shift a line.
      inset.top = em * .03
      inset.bottom = em * .26
    }
    const scale = size ? size / em : paper * width * .85 / w
    const x = corner[1] === 'l'
      ? -paper / 2 + margin + binding + (w / 2 - inset.left) * scale
      : paper / 2 - margin - (w / 2 - inset.right) * scale
    const y = corner[0] === 't'
      ? margin + offset + (h / 2 - inset.top) * scale
      : bottom - margin - offset - (h / 2 - inset.bottom) * scale
    Object.assign(o.layers[key], { x, y, sx: scale, sy: scale, angle: 0 })
    if (logo) wordmark = (310 - 8) / 400 * h * scale
    return offset + h * scale + margin * .34
  }
  function logo(corner, width) {
    o.logo = swissBlack
    return place('logo', corner, { width })
  }
  function print(value, style, corner, fit, offset, baseline) {
    const key = 'print' + ++index
    const accent = /^\d{2}$/.test(value)
    const color = sampleInk(accent, o.color)
    o[key] = value
    o.layers[key] = { ...transform(0, 0), ...style, color, accent, sampleText: value }
    const next = place(key, corner, fit, offset, baseline)
    const { x, y, sx, sy, angle, locked } = o.layers[key]
    o.layers[key].samplePose = { x, y, sx, sy, angle, locked, color, font:style.font }
    return next
  }
  const text = (value, corner, width, offset, baseline) =>
    print(value, { font:headlineFont, weight:600, leading:1, tracking:-.045 }, corner, { width }, offset, baseline)
  const caption = (value, corner, size, offset) =>
    print(value, { font:'Geist', weight:500, leading:1.25, tracking:-.01 }, corner, { size: margin * size }, offset, true)
  // A caption across from the logo stands on the baseline of the wordmark.
  const besideLogo = (value, size) => caption(value, 'tr', size, wordmark - margin * size * .71)

  switch (kind) {
    case 'poster':
    case 'sheetA3': {
      const above = logo('bl', .36)
      caption(kind === 'poster' ? 'Poster series' : 'Print series  /  A3', 'bl', .46, above + margin * .3)
      text(title, 'tl', .89)
      text(kind === 'poster' ? '01' : '03', 'br', .32)
      break
    }
    case 'posterA2':
    case 'sheetA5': {
      const below = logo('tl', .36)
      besideLogo(kind === 'posterA2' ? 'Poster series  /  A2' : 'Print series  /  A5', .46)
      text(kind === 'posterA2' ? '02' : '05', 'tl', .32, below + margin * .7)
      text(wide, 'br', .885)
      break
    }
    case 'sheetA4': {
      const below = logo('tl', .38)
      text('04', 'tr', .255)
      text(title, 'tl', .87, below + margin * 2)
      caption('Print series', 'bl', .46)
      caption('A4    210 × 297 mm', 'br', .46)
      break
    }
    case 'sheetA6':
    case 'bookletA5': {
      const below = logo('tr', .41)
      text(title, 'tl', .877, below + margin)
      text(kind === 'sheetA6' ? '06' : '01', 'bl', .315)
      caption(kind === 'sheetA6' ? 'Print series\nA6' : 'Brand design\nhandbook', 'br', .56)
      break
    }
    case 'flyerDL':
      logo('tl', .5)
      text('01', 'tr', .29)
      text(title, 'bl', .86, margin * 2)
      caption('Design workshop', 'bl', .75)
      break
    case 'book':
    case 'noteWire': {
      const below = logo('tl', .415)
      text(kind === 'book' ? '01' : '02', 'bl', .28)
      caption('Field notes', 'br', .54)
      text(title, 'tl', .785, below + margin)
      break
    }
    case 'folderClosed':
      logo('tl', .37)
      besideLogo('Project files', .54)
      text('01', 'br', .3)
      text(title, 'tl', .875, margin * 3)
      break
    case 'folderPFI':
      logo('tl', .185)
      text('01', 'bl', .165)
      besideLogo('Project files', .5)
      text(title, 'br', .438, 0, true)
      break
    case 'card90':
    case 'cardEuro': {
      const euro = kind === 'cardEuro'
      logo('tl', euro ? .394 : .35)
      text(euro ? '03' : '01', 'tr', euro ? .17 : .133)
      text(euro ? 'Eva Rossi' : 'Lina Park', 'bl', euro ? .476 : .46, margin * 1.25)
      caption(euro ? 'Art director' : 'Product designer', 'bl', .62)
      caption(slogan, 'br', .62)
      break
    }
    case 'cardUS': {
      logo('br', .315)
      text('02', 'tl', .197)
      const below = text('Kai Chen', 'tr', .456)
      caption('Product designer', 'tr', .62, below)
      caption(slogan, 'bl', .62)
      break
    }
    case 'cardPortrait':
    case 'cardSquare':
      logo('tl', .535)
      text(kind === 'cardSquare' ? '04' : '05', 'tr', .255)
      text('Ari Klein', 'bl', .665, margin * 1.2)
      caption('Design lead', 'bl', .52)
      caption(slogan, 'br', .52)
      break
    case 'badgeClip':
    case 'badgeEvent': {
      const clip = kind === 'badgeClip'
      logo('tl', clip ? .335 : .483)
      text(clip ? '01' : '02', 'tr', clip ? .14 : .307)
      text(clip ? 'Team' : 'Guest', 'bl', clip ? .635 : .855, margin * 1.8)
      caption(slogan, 'bl', .6)
      break
    }
  }
}
