// Stationery compositions: Mogup sample print laid out by hand, so no logo hides behind another object. Everything is in millimetres, on one scale.
// Marks, words and inks are the ones of the other library samples: a person's logo, kit or object color changes them the same way.
// Print is laid out once more when its font is ready.
const setPrints = []
function layoutSetPrints() {
  for (const print of setPrints) printSetItem(...print)
}
// logo: [x, y of the middle, width, align, angle]; symbol: the same, for the sign without the name. text: [words, x, baseline, letter size, options].
// The origin is the top left corner of the face; on a round wall it is the middle of the front.
function printSetItem(o, { logo, symbol, text = [] }) {
  const p = products[o.kind], unit = 1152 / (p.profile ? p.print[1] - p.print[0] : (p.opening || p.size)[1])
  const left = p.profile ? 0 : -1024 / printScale(o.kind)
  const [x, y, width, align = 'l', angle = 0] = logo || symbol
  o.logo = logo ? swissBlack : mogupBlack
  const scale = width * unit / dimensions(o, 'logo')[0], a = angle * Math.PI / 180
  const shift = (align === 'l' ? width : align === 'r' ? -width : 0) * unit / 2
  Object.assign(o.layers.logo, { x: left + x * unit + shift * Math.cos(a), y: y * unit + shift * Math.sin(a), sx: scale, sy: scale, angle })
  text.forEach(([words, x, y, size, { align = 'l', small } = {}], i) => {
    const key = 'print' + (i + 1), accent = /^\d{2}$/.test(words)
    o[key] = words
    const layer = o.layers[key] = { ...transform(0, 0), ...(small ? { font: 'Geist', weight: 500, leading: 1.25, tracking: -.01 } : { font: headlineFont, weight: 600, leading: 1, tracking: -.045 }), accent, sampleText: words }
    const inset = {}, [w, h] = blockText(o, key, null, inset)
    const em = h / (1 + (words.split('\n').length - 1) * textStyle(o, key).leading), scale = size * (small ? 1 : 1.35) * unit / em
    const dx = align === 'l' ? inset.left - w / 2 : align === 'r' ? w / 2 - inset.right : (inset.left - inset.right) / 2
    Object.assign(layer, { x: left + x * unit - dx * scale, y: y * unit - (em * .74 - h / 2) * scale, sx: scale, sy: scale })
    const { angle, locked, sx, sy } = layer
    layer.samplePose = { x: layer.x, y: layer.y, sx, sy, angle, locked, font: layer.font }
    layer.corner = [{ l: -1, r: 1 }[align] ?? 0, layer.y < 576 ? -1 : 1]
  })
  setMaterialColor(o, 'color', o.color)
}
// at: where the middle of the object is, in millimetres; objects rest on each other without gaps or crossings. turn: pitch, yaw, roll; pitch -90 lays a sheet face up.
function setItem(unit, { id, at, turn = [0, 0, 0], print, ...look }) {
  const p = products[id], o = productScene(p).items[0], scale = unit / productScale(p)
  const middle = (formats[id]?.[2] ?? 3.56) * scale / 2
  delete o.pages
  Object.assign(o, { x: at[0] * unit, y: at[1] * unit - middle, z: at[2] * unit, scale, height: scale, pitch: turn[0], yaw: turn[1], roll: turn[2] }, look)
  if (finePaperEligible(o)) fitScale(o, scale)
  setPrints.push([o, print])
  printSetItem(o, print)
  return o
}
function stationerySet(name, { mm, focus, ...view }, objects) {
  const unit = 4.92 / mm
  const items = objects.map(object => setItem(unit, object))
  return shot(name, items[0].kind, 0, 6, { items, category: 1, w: 1720, h: 1000, fov: 18, ...view,
    cameraX: focus[0] * unit, focusY: focus[1] * unit, cameraY: focus[2] * unit })
}
const flat = yaw => [-90, yaw, 0]
// The coils are thicker than the paper, so a lying notebook leans on them by a degree and a half.
const wire = yaw => [-88.6, yaw + 90, -90]
function stationerySets() {
  const { orange, yellow, pink, sage, pine, cream, brown, paper, sand, navy } = tones
  const small = { small: true }
  return [
    // From above, cropped by the frame: sheets under a folder, a brochure and cards over it.
    stationerySet('Folder, brochure and sheets', { mm: 380, angle: -13, elev: 74, focus: [12, 0, 16] }, [
      { id: 'sheetA3', at: [-176, 0.1, -40], turn: flat(-7), color: paper, print: {
        logo: [30, 34, 84], text: [['Mog first\nprint later', 30, 88, 28], ['03', 26, 300, 150], ['Print series\nA3', 30, 372, 10, small]] } },
      { id: 'sheetA4', at: [158, 0.1, -104], turn: flat(-16), color: paper, print: { logo: [116, 208, 66] } },
      { id: 'folderClosed', at: [-4, 2.7, -2], turn: flat(9), color: navy, cap: navy, ring: navy, print: {
        logo: [16, 24, 78], text: [['To mog all\nmockups', 16, 74, 33], ['01', 15, 285, 46]] } },
      { id: 'bookletA5', at: [72, 5.4, 62], turn: flat(-21), color: orange, print: {
        logo: [12, 18, 54], text: [['Mogs from\nany angle', 12, 50, 21], ['02', 11, 198, 62], ['Brand design\nhandbook', 136, 190, 6.5, { small: true, align: 'r' }]] } },
      { id: 'card90', at: [-206, 6, 112], turn: flat(22), color: paper, print: { logo: [54, 6.5, 28] } },
      { id: 'cardUS', at: [-188, 6.4, 124], turn: flat(-6), color: brown, print: { logo: [6, 10, 34], text: [['02', 83, 14, 12, { align: 'r' }], ['Kai Chen', 6, 38, 9], ['Product designer', 6, 44.5, 4, small]] } },
      { id: 'penMetal', at: [-196, 9.1, 22], turn: flat(-52), color: brown, cap: brown, print: { logo: [2, 17.5, 25, 'c', -90] } },
      { id: 'noteWire', at: [276, 6.2, 66], turn: wire(14), color: sand, print: { logo: [22, 18, 54], text: [['Smile for\nthe render', 22, 50, 18.5], ['04', 21, 168, 52]] } },
    ]),
    // Eye level: the pouch in front, a cup stands on the notebook on a shipping box.
    stationerySet('Pouch, cup and mug', { mm: 318, angle: 12, elev: 12, focus: [14, 100, 0] }, [
      { id: 'packPouch', at: [-92, 119.5, 72], turn: [0, 14, 0], color: orange, print: {
        logo: [20, 62, 78], text: [['To mog all\nmockups', 20, 98, 22], ['01', 18, 215, 66]] } },
      { id: 'boxMailer', at: [66, 30, -92], turn: flat(-8), color: sand, print: { logo: [132, 98, 150, 'c'] } },
      { id: 'noteWire', at: [44, 66.2, -84], turn: wire(16), color: pine, print: { logo: [78, 90, 40, 'c'] } },
      { id: 'cupLatte', at: [40, 131.2, -72], turn: [0, 6, 0], color: paper, cap: pine, print: { symbol: [0, 50, 34, 'c'] } },
      { id: 'mugCamp', at: [44, 48.6, 84], turn: [0, 30, 0], color: pine, print: { symbol: [0, 42, 38, 'c'] } },
      { id: 'flyerDL', at: [172, 99.3, 12.6], turn: [-19, -12, 0], color: paper, print: { logo: [10, 16, 48], text: [['Mockup\nmode on', 10, 48, 21], ['02', 9, 178, 62], ['Design workshop', 10, 198, 7, small]] } },
      { id: 'card90', at: [150, 5.8, 118], turn: flat(-20), color: cream, print: { logo: [45, 24, 62, 'c'] } },
    ]),
    // Low and close: a twisted tower of brochures under a mug, one more brochure leans on it.
    stationerySet('Mug and brochures', { mm: 262, angle: -22, elev: 14, focus: [-4, 82, 0] }, [
      { id: 'bookletA5', at: [-4, 2.5, 0], turn: flat(74), color: pine, print: { logo: [74, 105, 50, 'c'] } },
      { id: 'bookletA5', at: [4, 7.5, 2], turn: flat(98), color: sand, print: { logo: [74, 105, 50, 'c'] } },
      { id: 'bookletA5', at: [-6, 12.5, -2], turn: flat(82), color: paper, print: { logo: [74, 105, 50, 'c'] } },
      { id: 'bookletA5', at: [2, 17.5, 4], turn: flat(108), color: pine, print: { logo: [74, 105, 50, 'c'] } },
      { id: 'noteWire', at: [-6, 26.2, 0], turn: wire(-12), color: cream, print: { logo: [78, 90, 40, 'c'] } },
      { id: 'mugClassic', at: [-14, 79.3, 0], turn: [0, -46, 0], color: paper, print: { symbol: [0, 48, 44, 'c'] } },
      { id: 'bookletA5', at: [66, 101.4, 91.1], turn: [-17, -14, 0], color: yellow, print: { logo: [12, 18, 56], text: [['To mog all\nmockups', 12, 52, 25], ['01', 10, 198, 82], ['Brand design\nhandbook', 136, 190, 7, { small: true, align: 'r' }]] } },
      { id: 'penMetal', at: [-190, 9, 24], turn: flat(-58), color: brown, cap: brown, print: { logo: [6, 17.5, 25, 'c', -90] } },
    ]),
    // Three quarters from above: a gift box as a stage for the key tag.
    // The cards lie away from the middle of the folder: the renderer shades a surface by the nearest object over it, and near the middle they get a dark halo.
    stationerySet('Gift box, folder and key tag', { mm: 322, angle: 24, elev: 40, focus: [16, 22, 14] }, [
      { id: 'boxGift', at: [-62, 30, -58], turn: flat(12), color: navy, print: { logo: [214, 206, 110, 'r'] } },
      { id: 'folderClosed', at: [206, 2.6, 30], turn: flat(-12), color: sand, cap: sand, ring: sand, print: { logo: [18, 26, 84], text: [['Flat files\nneed depth', 18, 70, 28]] } },
      { id: 'bookletA5', at: [-122, 62.5, -84], turn: flat(-10), color: paper, print: { logo: [12, 192, 56], text: [['Drop your\nlogo here', 12, 110, 24]] } },
      { id: 'keyMotel', at: [4, 66.2, -74], turn: [-84.5, 34, 0], color: pink, print: { symbol: [22.2, 46, 22, 'c'] } },
      { id: 'cardPortrait', at: [122, 2.9, 86], turn: flat(26), color: paper, print: { logo: [6, 9, 30] } },
      { id: 'cardPortrait', at: [138, 3.2, 104], turn: flat(4), color: pink, print: { logo: [6, 9, 30], text: [['05', 5, 82, 30]] } },
      { id: 'noteWire', at: [-126, 6.2, 192], turn: wire(20), color: cream, print: { logo: [24, 20, 58], text: [['Never been\nprinted', 24, 54, 21], ['04', 52, 164, 50]] } },
      { id: 'penEntity', at: [18, 6.5, 168], turn: flat(-34), color: brown, cap: brown, print: { logo: [3, 27.5, 32, 'c', -90] } },
    ]),
    // In the air: a badge in front, everything else flies around it.
    stationerySet('Badge, notebook and cup', { mm: 292, angle: 0, elev: 0, floating: true, focus: [0, 0, 0] }, [
      { id: 'badgeEvent', at: [-4, 2, 120], turn: [-10, -14, 10], color: orange, print: { logo: [8, 13, 46], text: [['02', 7, 76, 52], ['Guest', 8, 106, 20], ['To mog all mockups', 8, 115, 5.6, small]] } },
      { id: 'noteWire', at: [-128, 26, -40], turn: [-14, 24, -16], color: sage, print: { logo: [24, 20, 58], text: [['One logo\nevery object', 24, 52, 18], ['01', 24, 116, 34]] } },
      { id: 'flyerDL', at: [118, 30, -20], turn: [-12, -22, -15], color: paper, print: { logo: [9, 15, 48], text: [['Dressed\nto mog', 9, 46, 22], ['03', 8, 150, 66], ['Design workshop', 90, 200, 7, { small: true, align: 'r' }]] } },
      { id: 'cupLatte', at: [-92, -82, 70], turn: [26, 14, 28], color: paper, cap: brown, print: { symbol: [0, 50, 34, 'c'] } },
      { id: 'cardEuro', at: [102, -102, 90], turn: [-30, -18, 14], color: brown, print: { logo: [42.5, 27, 60, 'c'] } },
      { id: 'cardEuro', at: [196, -64, 10], turn: [-24, -26, -20], color: cream, print: { logo: [6, 10, 34], text: [['Eva Rossi', 6, 40, 10], ['Art director', 6, 47, 4.4, small]] } },
      { id: 'penEntity', at: [-20, 118, 20], turn: [16, 10, -68], color: brown, cap: brown, print: { logo: [-1, 27.5, 32, 'c', -90] } },
      { id: 'keyRound', at: [204, 78, 60], turn: [-10, -24, -24], color: sage, print: { symbol: [15, 16, 16, 'c'] } },
    ]),
  ]
}
