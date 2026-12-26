// Only the in-memory comparison changes. The app and its saved projects stay closed.
const rad = Math.PI / 180,
  photo = null
// studio.js asks app.js and surfaces.js about these two. The comparison has no Mogup marks and draws its own screens.
const isMogupMark = () => false
const isDevice = (o) => o.kind === 'phone'
const library = {
  can: 'Can',
  bottle: 'Bottle',
  box: 'Box',
  cup: 'Mug',
  tag: 'Keyring',
  book: 'Notebook',
  web: 'Website',
  phone: 'Phone',
  city: 'City light',
  poster: 'Poster',
  billboard: 'Billboard',
}
const screens = Object.keys(formats)
function piece(kind) {
  const o = formats[kind]
    ? plate(kind, ['city', 'phone', 'web', 'poster', 'billboard'].indexOf(kind))
    : item(kind, Object.keys(library).indexOf(kind))
  o.pitch = o.roll = 0
  return o
}
function initialScene() {
  return shot('Three flavors', 'can', 0, 6, {
    items: trio.map((o, i) => ({ ...o, name: ['Yuzu', 'Matcha', 'Peach'][i], pitch: 0, roll: 0 })),
    angle: 0,
    elev: 17,
    zoom: 1,
    ground: null,
    look: 'studio',
    power: 100,
    direction: 0,
    softness: 72,
  })
}
function fitZoom(w, h) {
  return Math.min(0.79, (w / h) * 0.63) / Math.min(1, w / h / 0.74)
}
function drawFrame(canvas, scene, width, height) {
  const w = canvas.clientWidth || width,
    h = canvas.clientHeight || height
  const f = {
    ...scene,
    items: scene.items.filter((o) => !o.hidden),
    zoom: scene.zoom * fitZoom(w, h),
    w,
    h,
    py: scene.py - 0.028,
  }
  paint(f, canvas, width, false)
}
function hitModel(x, y) {
  const ray = new T.Raycaster()
  ray.setFromCamera({ x: x * 2 - 1, y: 1 - y * 2 }, camera)
  const hit = ray.intersectObjects(models, true)[0]
  return hit ? models.indexOf(hit.object.parent) : -1
}
function frameBox(i, w, h) {
  const model = models[i]
  if (!model) return
  const b = new T.Box3()
  for (const child of model.children) {
    const pos = child.geometry.attributes.position,
      v = new T.Vector3()
    for (let i = 0; i < pos.count; i++)
      b.expandByPoint(v.fromBufferAttribute(pos, i).applyMatrix4(child.matrixWorld).project(camera))
  }
  return {
    left: ((1 + b.min.x) * w) / 2 - 5,
    top: ((1 - b.max.y) * h) / 2 - 5,
    width: ((b.max.x - b.min.x) * w) / 2 + 10,
    height: ((b.max.y - b.min.y) * h) / 2 + 10,
  }
}
