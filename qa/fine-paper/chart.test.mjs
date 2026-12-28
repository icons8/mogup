// The chart of the fibres on every paper model: true size on each triangle, unbroken across folds.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const read = f => readFileSync(new URL('../../'+f, import.meta.url), 'utf8')
const grab = (f, name) => read(f).match(new RegExp(`function ${name}\\([\\s\\S]*?\\n}`))[0]
const {products, builtin, meshes, sheet, posed, openingOf, plainSheet} = Function('window', [
  ...['assets/geometry.js', 'assets/garments.js', 'assets/products.js', 'src/products.js', 'src/fine-paper.js'].map(read),
  ...['printWindow', 'printScale', 'buildObject'].map(n => grab('src/studio.js', n)),
  ...['flexibleSheet', 'sheetGrid'].map(n => grab('src/renderer.js', n)),
  `const rad = Math.PI/180, tau = Math.PI*2, retiredModels = {}, formats = {}
  function meshes(kind) {
    const model = buildObject(kind)
    if (flexibleSheet(kind)) sheetGrid(model.children[0].geometry)
    model.updateMatrixWorld(true)
    const plain = model.children.map(c => c.geometry), start = performance.now()
    paperChart(model, modelScale(kind))
    return {model, plain, ms: performance.now()-start, unit: modelScale(kind)}
  }
  function sheet(kind) {
    const o = {kind, ...newPaper(kind)}, model = buildPaper(o)
    model.updateMatrixWorld(true)
    return {model, bends: sheetBends(o), unit: modelScale(kind)}
  }
  function posed(kind, fold) {
    const model = buildObject(kind, {kind, fold})
    model.updateMatrixWorld(true)
    const before = foldOf(model)
    paperChart(model, modelScale(kind))
    return {model, before, after: foldOf(model), unit: modelScale(kind)}
  }
  return {products, builtin: ['box','book','poster'], meshes, sheet, posed, openingOf, plainSheet}`,
].join('\n'))(globalThis)
const kinds = [...Object.keys(products).filter(k => products[k].material === 'paper' && !products[k].film), ...builtin]
const corners = g => g.index ? [...g.index.array] : Array.from({length: g.attributes.position.count}, (_, i) => i)

for (const kind of kinds) test(`${kind}: fibres keep their size and run across the folds`, t => {
  const {model, plain, ms, unit} = meshes(kind), edges = new Map()
  let triangles = 0, worst = 0
  model.children.forEach((child, m) => {
    const g = child.geometry, a = g.attributes, index = corners(g), before = corners(plain[m])
    assert.equal(index.length, before.length)
    for (const name of ['position', 'normal', 'uv']) for (let i = 0; i < index.length; i++) for (let k = 0; k < a[name].itemSize; k++)
      if (a[name].array[index[i]*a[name].itemSize+k] !== plain[m].attributes[name].array[before[i]*a[name].itemSize+k]) assert.fail(`${name} moved`)
    assert.deepEqual(g.groups, plain[m].groups)
    if (!a.fineUV) return
    const point = i => { const e = child.matrixWorld.elements, p = a.position.array.slice(3*i, 3*i+3)
      return [0,1,2].map(k => e[k]*p[0]+e[4+k]*p[1]+e[8+k]*p[2]+e[12+k]) }
    for (let i = 0; i < index.length; i += 3) {
      const v = index.slice(i, i+3), p = v.map(point), u = v.map(q => [...a.fineUV.array.slice(2*q, 2*q+2)])
      const d = (x, y) => x.map((q, k) => q-y[k]), ab = d(p[1], p[0]), ac = d(p[2], p[0])
      if (Math.hypot(ab[1]*ac[2]-ab[2]*ac[1], ab[2]*ac[0]-ab[0]*ac[2], ab[0]*ac[1]-ab[1]*ac[0]) < (.02*unit)**2) continue
      triangles++
      for (let j = 0; j < 3; j++) {
        const k = (j+1)%3, length = Math.hypot(...d(p[j], p[k])), key = q => p[q].map(x => Math.round(x/(.01*unit))).join()
        const off = Math.abs(Math.hypot(...d(u[j], u[k]))*12*unit-length)
        // Corners closer than a hundredth of a millimetre are one.
        if (off > .02*unit) worst = Math.max(worst, off/length)
        const [x, y] = key(j) < key(k) ? [j, k] : [k, j], id = key(x)+'|'+key(y)
        if (!edges.has(id)) edges.set(id, {length: length/unit, charts: []})
        edges.get(id).charts.push([...u[x], ...u[y]])
      }
    }
  })
  let shared = 0, parted = 0
  for (const {length, charts} of edges.values()) if (charts.length === 2) {
    shared += length
    if (Math.max(...charts[0].map((v, i) => Math.abs(v-charts[1][i]))) > .004) parted += length
  }
  t.diagnostic(`${triangles} triangles, size error ${(100*worst).toFixed(2)} %, seams ${(100*parted/shared).toFixed(1)} % of the edges, ${ms.toFixed(0)} ms`)
  assert.ok(triangles && worst < .01, `size error ${worst}`)
  // The rounded pockets of the die-cut folder cannot lie flat without a cut.
  assert.ok(parted/shared < (kind === 'folderPFI' ? .2 : .08), `seams ${parted/shared}`)
})

// The same paper closed, half open and open. Artwork finds its way over the folds by the fold of the model.
for (const kind of kinds.filter(k => openingOf({kind: k}))) test(`${kind}: fibres and folds stay together in every position`, () => {
  const {max, half = max/2} = openingOf({kind})
  for (const fold of [0, half, max]) {
    const {model, before, after, unit} = posed(kind, fold)
    assert.ok(before && after === before, `the fold is lost at ${fold}`)
    let area = 0, bare = 0
    for (const child of model.children) {
      const slots = [].concat(child.material).map(m => m.renderSlot ?? m.slot), {position: P, fineUV: U} = child.geometry.attributes
      if (!slots.some(s => [0, 3, 4].includes(s))) continue
      assert.ok(U, `no fibres at ${fold}`)
      const index = corners(child.geometry), e = child.matrixWorld.elements
      const point = i => { const p = P.array.slice(3*i, 3*i+3); return [0,1,2].map(k => e[k]*p[0]+e[4+k]*p[1]+e[8+k]*p[2]+e[12+k]) }
      for (let i = 0; i < index.length; i += 3) {
        const v = index.slice(i, i+3), p = v.map(point), side = [0,1,2].map(j => p[(j+1)%3].map((x, k) => x-p[j][k]))
        const [a, b] = side, size = Math.hypot(a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0])/2
        const off = Math.max(...side.map((s, j) => { const [x, y] = [v[j], v[(j+1)%3]], l = Math.hypot(...s)
          const d = Math.abs(Math.hypot(U.getX(x)-U.getX(y), U.getY(x)-U.getY(y))*12*unit-l); return d > .02*unit ? d/l : 0 }))
        area += size
        if (off > .01) bare += size
      }
    }
    // Where a box is cut, slivers thinner than a hundredth of a millimetre carry nothing.
    assert.ok(area && bare/area < 1e-4, `${fold}: ${bare/area} of the paper without fibres`)
  }
})

// New cards, flyers and posters carry their own sheet, see paperGeometry. An envelope and a sticker have a shape
// of their own: the tests above hold them.
for (const kind of Object.keys(products).filter(k => plainSheet(products[k]))) test(`${kind}: the sheet of a new object`, t => {
  const {model, unit} = sheet(kind), [mesh] = model.children, {position: P, fineUV: U} = mesh.geometry.attributes
  const {depth, width, height} = mesh.geometry.parameters, index = corners(mesh.geometry), edges = new Map(), radius = (products[kind].radius || 0)*unit
  const point = i => [...P.array.slice(3*i, 3*i+3)], chart = i => [...U.array.slice(2*i, 2*i+2)]
  // Four walls folded out of a square sheet part at its corners, like any box.
  const rounded = p => Math.abs(p[0]) > width/2-radius-1e-6 && Math.abs(p[1]) > height/2-radius-1e-6
  let worst = 0, joints = 0
  for (let i = 0; i < index.length; i += 3) for (let j = 0; j < 3; j++) {
    const a = index[i+j], b = index[i+(j+1)%3], p = point(a), q = point(b), u = chart(a), v = chart(b)
    const length = Math.hypot(...p.map((x, k) => x-q[k]))
    if (length < 1e-9) continue
    // Around a rounded corner the edge spreads by the thickness of the paper, everywhere else it is exact.
    if (!radius || !(rounded(p) && rounded(q))) worst = Math.max(worst, Math.abs(Math.hypot(u[0]-v[0], u[1]-v[1])*12*unit/length-1))
    const key = x => x.map(n => Math.round(n/(.001*unit))).join(), [x, y] = key(p) < key(q) ? [[p, u], [q, v]] : [[q, v], [p, u]]
    const id = key(x[0])+'|'+key(y[0])
    if (!edges.has(id)) edges.set(id, [])
    edges.get(id).push({corner: !radius && [p, q].every(x => width/2-Math.abs(x[0]) < .11*unit && height/2-Math.abs(x[1]) < .11*unit), back: p[2] < -depth/2+1e-6 && q[2] < -depth/2+1e-6, uv: [...x[1], ...y[1]]})
  }
  for (const list of edges.values()) if (list.length === 2) {
    joints++
    if (!list[0].back && !list[0].corner) assert.ok(Math.max(...list[0].uv.map((n, k) => Math.abs(n-list[1].uv[k]))) < 1e-3, 'fibres part before the back')
  }
  t.diagnostic(`size error ${(100*worst).toFixed(2)} %, ${joints} joints`)
  assert.ok(joints && worst < .01, `size error ${worst}`)
})
