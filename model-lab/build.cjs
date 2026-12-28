// Build the same meshes for Filament and portable binary glTF. All glTF lengths are metres.
const fs = require('node:fs'),
  assert = require('node:assert/strict')
process.chdir(__dirname)
const code = (...names) => names.map((f) => fs.readFileSync(f, 'utf8').replaceAll('\r\n', '\n')).join('\n')
const { buildProduct, T } = Function(
  code('../assets/geometry.js', '../assets/garments.js', '../src/products.js') + ';return {buildProduct,T}',
)()
function glb(p, group) {
  const chunks = [],
    bufferViews = [],
    accessors = [],
    primitives = []
  let offset = 0
  const accessor = (array, n, range = {}) => {
    const index = array instanceof Uint32Array
    const bufferView =
      bufferViews.push({
        buffer: 0,
        byteOffset: offset,
        byteLength: array.byteLength,
        target: index ? 34963 : 34962,
      }) - 1
    chunks.push(Buffer.from(array.buffer, array.byteOffset, array.byteLength))
    offset += array.byteLength
    return (
      accessors.push({
        bufferView,
        componentType: index ? 5125 : 5126,
        count: array.length / n,
        type: ['', 'SCALAR', 'VEC2', 'VEC3'][n],
        ...range,
      }) - 1
    )
  }
  const glass = p.material === 'glass'
  const materials = [
    p.color,
    p.trimColor || p.cap?.color || '#aaa9a7',
    p.detailColor || (p.shape === 'book' ? '#f9f5eb' : '#333436'),
    p.color,
    ...(p.category === 'merch' || p.shape === 'box' ? [p.color] : []),
  ].map((color, i) => {
    const transparent = glass && (i === 0 || i === 3)
    return {
      name: ['Artwork', 'Trim', 'Details', 'Body', 'Reverse'][i],
      ...(transparent ? { alphaMode: 'BLEND' } : {}),
      pbrMetallicRoughness: {
        baseColorFactor: [...new T.Color(color).toArray(), transparent ? 0.28 : 1],
        metallicFactor: i === 1 && (p.cap?.plastic || ['carrier', 'envelope', 'sticker'].includes(p.style)) ? 0 : i === 1 && p.cap?.metal ? 0.94 :
          p.material === 'metal' || (i === 1 && !p.cap && p.material !== 'fabric') ? 0.74 : 0,
        roughnessFactor: transparent ? 0.12 : ['paper', 'fabric'].includes(p.material) ? 0.85 : 0.34,
      },
    }
  })
  // Editor slots 4 and 5 are reserved for the reverse print and the interactive sticker.
  if (p.cameraPlate) {
    for (const [name,color,roughnessFactor,metallicFactor] of [
      ['Flash','#f6eedc',.38,.08], ['Optics','#293745',.12,.52], ['Camera black','#0b0b0d',.16,0]
    ]) materials.push({name,pbrMetallicRoughness:{
      baseColorFactor:[...new T.Color(color).toArray(),1],roughnessFactor,metallicFactor,
    }})
  }
  const black = p.device === 'laptop' && p.detailColor ? materials.push({name:'Screen border',
    pbrMetallicRoughness:{baseColorFactor:[...new T.Color('#0b0b0d').toArray(),1],roughnessFactor:.16,metallicFactor:0}}) - 1 : 0
  const cover = materials.length
  if (group.children.some(child => [child.material].flat().some(m => m.slot === 8))) materials.push({
    name:'Display glass', alphaMode:'BLEND',
    pbrMetallicRoughness:{baseColorFactor:[1,1,1,.005],roughnessFactor:.1,metallicFactor:0},
  })
  for (const child of group.children) {
    // The editor paints the key labels in the browser. The file keeps blank keys.
    if (child.material.slot === 9) continue
    // The poster cases have no glass in the file either.
    if (child.material.slot === 8 && cover === materials.length) continue
    const g = child.geometry.clone().applyMatrix4(child.matrixWorld)
    g.computeBoundingBox()
    const { position, normal, uv } = g.attributes
    for (let i = 0; i < position.count; i++) {
      uv.setY(i, 1 - uv.getY(i))
      const len = Math.hypot(normal.getX(i), normal.getY(i), normal.getZ(i))
      if (len < 1e-6) normal.setXYZ(i, 0, position.getY(i) > 0 ? 1 : -1, 0)
    }
    for (const attr of [position, normal, uv]) assert(attr.array.every(Number.isFinite), p.id + ' nonfinite')
    const attrs = {
      POSITION: accessor(position.array, 3, {
        min: g.boundingBox.min.toArray(),
        max: g.boundingBox.max.toArray(),
      }),
      NORMAL: accessor(normal.array, 3),
      TEXCOORD_0: accessor(uv.array, 2),
    }
    const all = g.index?.array || Uint32Array.from({ length: position.count }, (_, i) => i)
    assert(all.length % 3 === 0 && all.every((i) => i < position.count))
    const groups = Array.isArray(child.material) ? g.groups : [{ start: 0, count: all.length }]
    for (const { start, count, materialIndex } of groups) {
      const part = child.material[materialIndex] || child.material
      const material = part.slot === 8 ? cover : p.cameraPlate && { 6: 4, 7: 5, 10: 6 }[part.renderSlot] || part.renderSlot === 10 && black || part.slot
      assert(materials[material], p.id + ' invalid material index')
      primitives.push({
        attributes: attrs,
        indices: accessor(new Uint32Array(all.slice(start, start + count)), 1),
        material,
      })
    }
  }
  assert(primitives.some((a) => a.material === 0))
  const doc = {
    asset: { version: '2.0', generator: 'mogup' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [
      {
        mesh: 0,
        name: p.name,
        extras: { source: p.source, ref: p.ref, measured: p.measured, estimated: p.estimated },
      },
    ],
    meshes: [{ primitives }],
    materials,
    accessors,
    bufferViews,
    buffers: [{ byteLength: offset }],
  }
  const json = Buffer.from(JSON.stringify(doc))
  const padding = Buffer.alloc((4 - (json.length % 4)) % 4, 32)
  const words = (...v) => Buffer.from(new Uint32Array(v).buffer)
  const size = json.length + padding.length
  return Buffer.concat([
    words(0x46546c67, 2, 28 + size + offset, size, 0x4e4f534a),
    json,
    padding,
    words(offset, 0x004e4942),
    ...chunks,
  ])
}
fs.mkdirSync('models', { recursive: true })
const products = {}
for (const name of fs
  .readdirSync('products')
  .filter((s) => s.endsWith('.json'))
  .sort()) {
  const p = JSON.parse(code('products/' + name))
  assert(/^[a-z][A-Za-z0-9]*$/.test(p.id) && name === p.id + '.json', name)
  assert(['drink', 'bottle', 'office', 'outdoor', 'print', 'package', 'screen', 'merch'].includes(p.category), name)
  assert(
    p.name && p.ref && p.estimated && p.measured && p.aliases?.length &&
      (/^https?:\/\//.test(p.source) || (p.source === '' && p.ref.startsWith('Mogup · '))),
    name,
  )
  if (p.profile) {
    assert(
      p.profile[0][1] === 0 && p.profile.every(([r, y], i) => r > 0 && (!i || y >= p.profile[i - 1][1])),
      name,
    )
    assert(p.print[0] >= 0 && p.print[0] < p.print[1] && p.print[1] <= p.profile.at(-1)[1], name)
  } else {
    assert(p.size.length === 3 && p.size.every((x) => x > 0), name)
    if (p.cavity) assert(p.cavity.length === 3 && p.cavity.every((x,i) => x > 0 && x < p.size[i]), name)
    if (p.opening)
      assert(
        // Folded packs give the flat size of the printed panel. It bends or leans, so it can exceed the pack. The artwork of a band goes all the way round.
        p.opening.every((x, i) => x > 0 && (p.board || x <= p.size[i] * (p.shape === 'band' && !i ? Math.PI : 1))),
        name,
      )
    if (p.outline) {
      // Clockwise around the hole, so the faces between the outline and the hole do not overlap.
      const eye = p.hole[0], n = p.outline.length
      assert(p.shape === 'keyring' && p.style !== 'round' && n >= 8 && n <= 96, name)
      p.outline.forEach(([x, y], i) => {
        const [x1, y1] = p.outline[(i + 1) % n]
        // Soft rings fill the face without a fan around the hole, so their outline may have a chimney or eaves.
        assert(p.style === 'soft' || x * (y1 - eye) < x1 * (y - eye), name + ' outline point ' + i)
      })
      const xs = p.outline.map((v) => v[0]), ys = p.outline.map((v) => v[1])
      for (const [value, mm] of [[Math.max(...xs), p.size[0] / 2], [-Math.min(...xs), p.size[0] / 2],
        [Math.min(...ys), 0], [Math.max(...ys), p.size[1]]]) assert(Math.abs(value - mm) < .3, name + ' outline size')
    }
  }
  const group = buildProduct(p, 0.001)
  const bounds = new T.Box3().setFromObject(group)
  const dims = bounds
    .getSize(new T.Vector3())
    .toArray()
    .map((x) => +(x * 1000).toFixed(2))
  assert(
    dims.every((n) => n > 0 && Number.isFinite(n)),
    name,
  )
  const file = glb(p, group)
  fs.writeFileSync('models/' + p.id + '.glb', file)
  // A held model has its file here but is not in the library, the search or the agent list yet.
  if (!p.held) products[p.id] = p
  console.log(p.id, dims.join(' × '), 'mm', Math.round(file.length / 1024), 'KiB')
}
fs.writeFileSync(
  '../assets/products.js',
  '// Generated by model-lab/build.cjs\nconst products = ' + JSON.stringify(products) + '\n',
)
const guide = code('../.agents/skills/mogup-model/SKILL.md').split('## Reply in the editor chat')[1].trim()
fs.appendFileSync('../assets/products.js', 'const modelGuide = ' + JSON.stringify(guide) + '\n')
