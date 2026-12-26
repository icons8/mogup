function canSticker(o) {
  return !!o && ['phone', 'tablet', 'laptop'].includes(products[o.kind]?.device || o.kind)
}
// The Mogup mark on the back of a sample phone.
const isRearMark = (o, key) => !!o.layers[key].sticker && isMogupMark(o[key])

// One outward-facing sheet, 0.22 mm above the flat part of the rear shell.
// Its UVs run left to right as seen from behind the device.
function stickerSheet(group, shell, margin, lift) {
  const {width, height, depth} = shell.geometry.parameters
  const w = width - 2 * margin, h = height - 2 * margin
  const z = shell.position.z - depth / 2 - lift, y = shell.position.y
  group.userData.sheet = {w, h, y, z}
  const geo = new T.RoundedBoxGeometry(w, h, lift, 1, 0)
  geo.groups = [{...geo.groups[5], materialIndex: 0}]
  const {position, uv} = geo.attributes
  for (let i = 0; i < position.count; i++)
    uv.setXY(i, .5 - position.getX(i) / w, .5 + position.getY(i) / h)
  const sheet = new T.Mesh(geo, [{slot: 5, side: 0}])
  sheet.position.set(0, y, z + lift / 2)
  group.add(sheet)
}
function stickerWidth(o, sheet) {
  return 1152 * sheet.w * o.scale / (sheet.h * o.height)
}
function stickerRotatedExtent(w,h,sx,sy,a) {
  const c=Math.abs(Math.cos(a)),s=Math.abs(Math.sin(a))
  return {width:w*Math.abs(sx)*c+h*Math.abs(sy)*s,height:w*Math.abs(sx)*s+h*Math.abs(sy)*c}
}
function fitSticker(o, key, sheet) {
  const t = o.layers[key], [w,h] = dimensions(o, key)
  const across = stickerWidth(o, sheet), a = t.angle * rad
  const {width,height}=stickerRotatedExtent(w,h,t.sx,t.sy,a)
  const factor = Math.min(1, across / width, 1152 / height)
  t.sx *= factor
  t.sy *= factor
  const x = (across - width * factor) / 2, y = height * factor / 2
  t.x = bound(t.x, -x, x)
  t.y = bound(t.y, y, 1152 - y)
}
function stickerWorld(m, x, y) {
  const sheet = m.userData.sheet
  return (m.lid || m).localToWorld(new T.Vector3(-x * sheet.w / stickerWidth(m.item, sheet),
    sheet.y + sheet.h * (.5 - y / 1152), sheet.z))
}
function stickerPrint(o, keys, sheet, preview, inkScale=1) {
  const [w, h] = inkSize(textureSize(o.kind, preview),inkScale)
  const ctx = surface(w, h)
  ctx.translate(w / 2, 0)
  ctx.scale(w / stickerWidth(o, sheet), h / 1152)
  for (const key of keys) {
    const t = o.layers[key], img = printImage(o[key])
    if (!o[key]) continue
    const [width, height] = dimensions(o, key)
    ctx.save()
    ctx.translate(t.x, t.y)
    ctx.rotate(t.angle * rad)
    ctx.scale(t.sx, t.sy)
    if (img) ctx.drawImage(img, -width / 2, -height / 2, width, height)
    else paintLayer(ctx, o, key)
    ctx.restore()
  }
  finishProof(ctx,o,true)
  return ctx
}
function faceSticker(s, o) {
  s.cameraRoll = 0
  Object.assign(s,cameraOrigin)
  s.angle = ((o.yaw + 2520) % 360) - 180
  s.elev = bound((o.pitch || 0) + 90 - (o.lidAngle ?? 90), -89, 89)
  s.zoom = Math.min(s.zoom, 1)
  s.px = s.py = 0
}
function addBodySticker(o, imageId, point, sibling) {
  const index = cur.s.items.indexOf(o)
  if (!canSticker(o) || index < 0 || !uploads.has(imageId)) return false
  obj = index
  part = 1
  pop = ''
  adding = cameraMode = false
  panel = 'material'
  tool = 'select'
  dlg.close()
  if (!kit().includes(imageId)) kit().push(imageId)
  change(s => {
    // Own artwork takes the place of the sample mark.
    const place = samplePlace(o, sibling)
    for (const key of extraKeys(o)) if (isRearMark(o, key)) {
      delete o[key]
      delete o.layers[key]
    }
    o.counter ??= 0
    do selected = 'print' + ++o.counter
    while (o.layers[selected])
    const n = extraKeys(o).filter(k => o.layers[k].sticker).length
    const scale = (products[o.kind]?.device || o.kind) === 'phone' ? .64 : 1
    o.layers[selected] = {...transform(point?.x ?? 0, point?.y ?? [576, 260, 892][n % 3]),
      sticker: true, sx: scale, sy: scale}
    o[selected] = imageId
    if (place) takePlace(o, selected, place)
    const m = models.find(m => m.item === o)
    if (m) fitSticker(o, selected, m.userData.sheet)
    if (!point && (!m || (m.lid || m).worldToLocal(camera.position.clone()).z >= m.userData.sheet.z)) faceSticker(s, o)
  })
  return selected
}
