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

// The cover of an open brochure in print units: x from its middle, y from its top edge.
function coverAnchor(kind) {
  const { opening: [w, h] } = products[kind], k = productScale(products[kind])
  return { child: 2, origin: [-w * k / 4, h * k, 0], normal: [0, 0, -1], right: [-1, 0, 0], down: [0, -1, 0], unit: h * k / 1152 }
}
// The back of a card or of a tag in the same units. The back of a tag stands off the ground by its cord.
function backAnchor(kind) {
  const { opening: [, h], cord } = products[kind], k = productScale(products[kind])
  return { child: 1, origin: [0, h * k, cord ? (cord[0] + .1) * k : 0], normal: [0, 0, -1], right: [-1, 0, 0], down: [0, -1, 0], unit: h * k / 1152 }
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
    const logo = isMogupMark(o[key])
    const inset = { left: 0, right: 6, top: 2, bottom: 8 }
    const [w, h] = logo ? dimensions(o, key) : blockText(o, key, null, inset)
    const lines = logo ? 1 : 1 + (o[key].split('\n').length - 1) * textStyle(o, key).leading
    const em = h / lines
    if (baseline) {
      // Cap height and baseline, so letters with tails do not shift a line.
      inset.top = em * .03
      inset.bottom = em * .26
    }
    const scale = size ? size / em : paper * width * .85 / w, tall = scale * layerStretch(kind, {})
    const x = corner[1] === 'c' ? 0 : corner[1] === 'l'
      ? -paper / 2 + margin + binding + (w / 2 - inset.left) * scale
      : paper / 2 - margin - (w / 2 - inset.right) * scale
    const y = corner[0] === 'm' ? 576 + offset : corner[0] === 't'
      ? margin + offset + (h / 2 - inset.top) * tall
      : bottom - margin - offset - (h / 2 - inset.bottom) * tall
    Object.assign(o.layers[key], { x, y, sx: scale, sy: tall, angle: 0 })
    if (logo) wordmark = (310 - 8) / 400 * h * tall
    return offset + h * tall + margin * .34
  }
  function logo(corner, width, offset) {
    o.logo = swissBlack
    return place('logo', corner, { width }, offset)
  }
  function print(value, style, corner, fit, offset, baseline) {
    const key = 'print' + ++index
    const accent = /^\d{2}$/.test(value)
    const color = sampleInk(accent, o.color)
    o[key] = value
    o.layers[key] = { ...transform(0, 0), ...style, color, accent, sampleText: value,
      corner: [{ l: -1, r: 1 }[corner[1]] ?? 0, corner[0] === 't' ? -1 : 1] }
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
  // The mark with the name on another side of the object. {turnOver} takes the last prints there.
  const secondLogo = (corner, width) => {
    const key = 'print' + ++index
    o[key] = swissBlack
    o.layers[key] = transform(0, 0)
    place(key, corner, { width })
  }
  const turnOver = (anchor, count) => {
    for (let i = index - count + 1; i <= index; i++) {
      const layer = o.layers['print' + i]
      Object.assign(layer, { anchor: copy(anchor), rear: true })
      if (layer.samplePose) layer.samplePose.at = anchor.origin.join()
    }
  }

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
    case 'shopFront':
      // The mark with the name in the middle of the light box, like a real shop sign. The glass below stays clean.
      logo('tl', .4)
      o.logo = swissWhite
      Object.assign(o.layers.logo, { x:0, y:576 })
      break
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
    case 'envelopeDL':
      // The number stands for the stamp and the name for the address.
      logo('tl', .3)
      text('02', 'tr', .12)
      caption('Lina Park\nProduct designer', 'br', .8)
      caption(slogan, 'bl', .62)
      break
    case 'brochureOpen':
      // The title opens the right page, everything else stays on the left one.
      logo('tl', .2)
      text('02', 'bl', .13)
      text(title, 'tr', .36)
      caption('Brand design\nhandbook', 'br', .46)
      // The cover is the other side of the left page. Its artwork is laid out like that of a sheet of its own.
      paper /= 2
      secondLogo('tl', .4)
      text('Brand design\nhandbook', 'bl', .8)
      turnOver(coverAnchor(kind), 2)
      break
    case 'stickerSquare':
      // The upper right corner is peeled off.
      logo('tl', .42)
      text(title, 'bl', .87)
      break
    case 'stickerOval':
      logo('mc', .72)
      break
    case 'stickerCloud':
      text('To mog', 'mc', .5, -200)
      text('all', 'mc', .2, 0)
      text('mockups', 'mc', .6, 200)
      o.logo = ''
      break
    case 'stickerPlaque':
      logo('tc', .5, margin)
      text('02', 'mc', .52)
      caption(slogan, 'bc', .62, margin)
      break
    case 'bagCoffee': {
      // Between the zipper and the valve on top, the title on the wide lower part.
      logo('tl', .42, 230)
      text('01', 'tr', .2, 230)
      caption('Coffee beans', 'bl', .62, margin)
      caption('250 g', 'br', .62, margin)
      text(title, 'bl', .87, margin * 3.4)
      break
    }
    case 'boxPizza':
      logo('tl', .42)
      text('04', 'tr', .16)
      text(title, 'bl', .8)
      break
    case 'pouchSpout':
      // Between the side seams.
      paper *= .9
      logo('tl', .5, margin)
      text('02', 'tr', .2, margin)
      text('To mog\nall\nmockups', 'bl', .84, margin)
      break
    case 'pouchFlat':
      // The page is wider than the bag: the tag hangs in its left margin.
      paper = 628
      logo('mc', .6, -150)
      caption('Loose leaf tea', 'bc', .7, margin * 2)
      text('05', 'mc', .15, 40)
      caption('100 g', 'mc', .55, 190)
      // The long card of the tag, in units of the page.
      for (const key of ['print2', 'print3']) o.layers[key].x = o.layers[key].samplePose.x = -403
      break
    case 'creamTube':
      paper *= .7
      logo('tc', .75, margin * 2)
      text('04', 'mc', .5)
      caption('Hand cream', 'bc', .9, margin)
      break
    case 'pumpBottle':
      paper = 420
      logo('tc', .95, margin * 2)
      text('03', 'mc', .72)
      caption('Body lotion', 'bc', .8, margin * 2)
      break
    case 'balmStick':
      logo('mc', .4)
      Object.assign(o.layers.logo, { angle:-90, sx:2.1, sy:2.1 })
      break
    case 'creamJar':
      paper = 1500
      logo('mc', .62, -60)
      caption('Face cream    50 ml', 'bc', .8)
      break
    case 'bagCosmetic':
      logo('mc', .4, -70)
      text(slogan, 'bc', .62, 170)
      break
    case 'soapBar':
      // Pressed into the bar, a tone darker in the hollow.
      logo('mc', .75)
      o.layers.logo.press = { v:1, depth:-.6, shoulder:.35, fill:.25, profile:'solid' }
      break
    case 'bagSlider':
      // The lower half stays clear for what is inside.
      logo('tl', .34)
      text('04', 'tr', .2)
      break
    case 'wristband':
      paper = 4400
      logo('mc', .62)
      break
    case 'budsCase':
    case 'gummy':
      // Cast with the body.
      o.layers.logo.press = { v:1, depth:.5, shoulder:.35, fill:.3, profile:'solid' }
      break
    case 'lollipop':
      // Pressed into the candy. Its flat face lies almost across the light, so the slope alone does not show.
      o.layers.logo.press = { v:1, depth:-.75, shoulder:.3, fill:.42, profile:'solid' }
      break
    case 'magazineA4': {
      // The wordmark is the masthead.
      const below = logo('tl', .83)
      caption('Issue 05', 'tl', .7, below)
      caption('Design workshop', 'tr', .7, below)
      text(title, 'bl', .62)
      break
    }
    case 'magazineOpen':
      // Nothing crosses the fold.
      Object.assign(o.layers.logo, { y:330, sx:.8, sy:.8 })
      text('05', 'tl', .3)
      caption('Brand design\nhandbook', 'bl', .46)
      text(title, 'br', .37)
      break
    case 'posterFrame':
      text('06', 'tl', .66, logo('tl', .4) + margin * .5)
      text(wide, 'bl', .74)
      break
    case 'posterFrameMat':
      logo('mc', .62, -40)
      caption('Print series  /  07', 'bc', .62)
      break
    case 'swingTag':
      // The cord takes the top.
      logo('tl', .8, margin * 5)
      text('03', 'bl', .42)
      caption('Size M', 'br', 1)
      // The back has the mark with the name at the bottom, far from the hole.
      secondLogo('bl', .84)
      turnOver(backAnchor(kind), 1)
      break
    case 'card5x7':
      logo('tl', .4)
      text('08', 'tr', .2)
      text('To mog\nall\nmockups', 'bl', .87)
      break
    case 'envelopeA7':
      logo('tl', .3)
      text('03', 'tr', .12)
      caption('Kai Chen\nProduct designer', 'br', .8)
      caption(slogan, 'bl', .62)
      break
    case 'plasticCard':
      logo('tl', .35)
      text('01', 'tr', .14)
      text('Gift card', 'bl', .56)
      secondLogo('bl', .6)
      turnOver(backAnchor(kind), 1)
      break
    case 'plasticCardChip':
      logo('tr', .33)
      text('Eva Rossi', 'bl', .36)
      text('04', 'br', .14)
      break
    case 'aBoard':
      logo('tl', .5)
      text('05', 'tr', .24)
      text('To mog\nall\nmockups', 'bl', .85)
      break
    case 'rollUp': {
      const below = logo('tl', .5)
      text('To mog\nall\nmockups', 'tl', .85, below + margin * 2)
      text('06', 'bl', .5, margin * 2)
      break
    }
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
