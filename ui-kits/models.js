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
    layers: freshLayers(),
    caption: brand ? 'JAPANESE   •   SPARKLING TEA' : '',
    height: 1,
    locked: true,
    y: 0,
    ink: i === 5 ? 1 : 0,
    captionInk: i === 5 ? 1 : 0,
    flavor: flavors[i],
    gloss: 42,
    metal: kind === 'can' ? 32 : 5,
    cap: '#e9e9e9',
    ring: '#bcbcbc',
    shine: 76,
    x: 0,
    yaw: 0,
    z: 0,
    scale: 1,
  }
}
function shot(name, kind, i, bg, extra = {}) {
  return {
    name,
    items: [item(kind, i)],
    w: 1600,
    h: 1200,
    style: 0,
    bg,
    mode: bg === 6 ? 'studio' : 'photo',
    ground: '#deded8',
    floating: false,
    leaves: false,
    leafModes: {},
    angle: 0,
    elev: 8,
    zoom: 1,
    px: 0,
    py: 0,
    fov: 30,
    blur: 0,
    ...extra,
  }
}

const trio = [0, 1, 2].map((n, i) => ({
  ...item('can', n),
  x: [0, -1.78, 1.78][i],
  z: i ? -0.89 : 0.2,
  yaw: [0, -18, 18][i],
}))

const formats = {
  web: ['Website screen', 4.8, 3, 0.026],
  phone: ['Phone screen', 1.8, 3.9, 0.1],
  billboard: ['Billboard', 5.4, 2.7, 0.066],
  city: ['City light', 2.4, 3.6, 0.09],
  poster: ['Poster', 2.55, 3.606, 0.012],
}

function plate(kind, index = 0) {
  return {
    ...item(kind, 0, false),
    color: '#242426',
    metal: 0,
    gloss: 12,
    pages: ['a', 'b', 'c', 'd', 'e'],
    page: index,
    scroll: 0,
  }
}

function drawSample(c, aspect, n, kind) {
  c.save()
  const w = 1000,
    h = w / aspect
  c.scale(2048 / w, 1152 / h)
  const bg = ['#fa4827', '#17171b', '#f7f6f2', '#1b1b1d', '#ff492c'][n]
  const outdoor = kind === 'billboard' || kind === 'city'
  const fg = n === 2 || outdoor ? '#16161a' : '#fffaf5'
  c.fillStyle = bg
  c.fillRect(0, 0, w, h)
  function word(t, x, y, size, weight = 500, spacing = -0.055) {
    c.font = weight + ' ' + size + 'px Inter,Arial'
    c.letterSpacing = spacing * size + 'px'
    c.fillStyle = fg
    c.fillText(t, x, y)
  }
  if (outdoor) {
    const tall = kind === 'city'
    const g = c.createLinearGradient(0, 0, w, h)
    g.addColorStop(0, '#c8c3f6')
    g.addColorStop(0.65, '#f5f2ee')
    g.addColorStop(1, '#f6ddc0')
    c.fillStyle = g
    c.fillRect(0, 0, w, h)
    const y = tall ? 960 : 94
    c.fillStyle = '#fff'
    const x = tall ? 500 : 96,
      r = tall ? 350 : 52
    c.beginPath()
    c.moveTo(x - r, y)
    c.quadraticCurveTo(x, y, x, y - r)
    c.quadraticCurveTo(x, y, x + r, y)
    c.quadraticCurveTo(x, y, x, y + r)
    c.quadraticCurveTo(x, y, x - r, y)
    c.fill()
    const tx = tall ? 52 : 488,
      ty = tall ? 250 : 357,
      size = tall ? 104 : 53
    word(['Space for', 'Ideas in', 'A brighter', 'Form and', 'Beyond'][n], tx, ty, size)
    word(['new ideas.', 'motion.', 'tomorrow.', 'function.', 'the grid.'][n], tx, ty + size, size)
    word('Forma®', tall ? 52 : 45, tall ? 83 : 411, tall ? 40 : 19)
    word('Graphic design office   /   2026', tall ? 52 : 45, tall ? 1405 : 443, tall ? 29 : 14)
    c.restore()
    return
  }
  word('Forma®', 42, 63, 38, 640)
  word('Independent design office', 400, 57, 19, 520, -0.02)
  word('Work              Info             ↗', 750, 57, 19, 520, -0.02)
  c.fillStyle = fg
  c.fillRect(42, 88, 916, 1.3)
  const tall = h > 900
  if (tall) {
    word('Creative', 35, 282, 176)
    word('practice.', 35, 444, 176)
  } else {
    word(['In motion', 'Selected', 'New ways', 'Research', 'Editions'][n], 34, 220, 122)
    word(['2026', 'projects', 'of seeing', '& design', 'No. 04'][n], 34, 328, 122)
  }
  // A helicoidal stack of elliptical rings, preserving negative space around the type.
  c.save()
  c.translate(tall ? 496 : 762, tall ? (h + 446) / 2 : h * 0.55)
  const scale = tall ? Math.min(2, (h - 598) / 416) : Math.min(0.86, (h - 205) / 430)
  c.scale(scale, scale)
  c.rotate(-0.89 + n * 0.52)
  for (let j = 0; j < 54; j++) {
    const a = (j / 54) * Math.PI
    c.beginPath()
    c.ellipse(0, 0, 213, 70 + 45 * Math.sin(a * 2), a, 0, tau)
    c.lineWidth = 8
    c.strokeStyle = bg
    c.stroke()
    c.lineWidth = 4
    c.strokeStyle = n === 2 ? '#fc4926' : n === 1 ? '#afaff9' : n === 3 ? '#f9ff5f' : fg
    c.stroke()
  }
  c.restore()
  word('Art direction, identity', 43, h - 74, 23)
  word('and digital experiences', 43, h - 47, 23)
  word('0' + (n + 1) + '  /  05', 853, h - 49, 22)
  c.restore()
}
function pageImage(o) {
  return uploads.get(o.pages?.[o.page])
}
function overflowRatio(o) {
  const img = pageImage(o)
  if (!img) return 0
  const [, w, h] = formats[o.kind]
  return ((img.height / img.width) * w) / h - 1
}
function drawPage(c, o) {
  const [, w, h] = formats[o.kind]
  const img = pageImage(o)
  if (!img) return drawSample(c, w / h, 'abcde'.indexOf(o.pages[o.page]), o.kind)
  const extra = overflowRatio(o)
  c.drawImage(img, 0, -1152 * extra * (extra > 0 ? o.scroll / 100 : 0.5), 2048, 1152 * (1 + extra))
}

const flatModel = (o) => !!formats[o.kind] || ['tag', 'box', 'book'].includes(o.kind)
function printScale(kind) {
  const dims = formats[kind]
  return dims ? ((2048 / 1152) * dims[2]) / dims[1] : flatModel({ kind }) ? 2.7 : 1
}
