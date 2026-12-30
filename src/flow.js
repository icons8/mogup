const productCategories = {merch:2,drink:9,bottle:4,office:8,package:3,print:7,screen:5,outdoor:6}
// These ids are also replaced in saved scenes. The others keep their first, simple shape there.
const renamedModels = { penKovu:'penMetal', phoneCompact:'phone17', phonePro:'phone18Pro', phone17Pro:'phone18Pro' }
const retiredModels = { tag:'keyRound', web:'siteWide', phone:'phone18Pro', laptop:'laptopAir', tablet:'tabletAir', billboard:'board6', city:'cityLight', poster:'posterA2', ...renamedModels }
function blankItem(kind, logo = '') {
  return { ...item(kind, 0, false), logo }
}
const categories = [
  ['All mockups', 'LayoutGrid'],
  ['Compositions', 'Layers'],
  ['Merch', 'Tag'],
  ['Packaging', 'Package'],
  ['Bottles and cans', 'Bottle'],
  ['Screens', 'Screen'],
  ['Outdoor advertising', 'Image'],
  ['Print', 'Printer'],
  ['Stationery', 'Stationery'],
  ['Drinkware', 'Cup'],
]
const categoryName = i => builtInName(categories[i][0])
const folders = {
  block:'Glass cases and panels', ampoule:'Vials', bottle: 'Bottles', can: 'Cans', box: 'Boxes', cup: 'Mugs', book: 'Notebooks', tag: 'Keyrings',
  web: 'Websites', phone: 'Phones', laptop: 'Laptops', tablet: 'Tablets',
  billboard: 'Billboards', city: 'City lights', poster: 'Posters',
}
// Fixed colourways keep a model's preview stable when the library is reordered.
const tones = {
  orange:'#f96a2c', yellow:'#f5cb38', pink:'#faa8b6', sage:'#86b89e', pine:'#006048',
  cream:mogupBeige, brick:'#d54637', brown:mogupBrown, paper:'#ffffff',
  sky:'#73c3e7', sand:'#ddb983', terracotta:'#b34529', navy:'#283772',
  // Only on screens.
  mint:mogupGreen,
  // Unprinted paper is white; the studio light is warm and gives it the paper tint. Every new paper object starts with it until someone picks a color.
  stock:'#fdf9f2',
}
// One studio backdrop for the whole library. In flow.css --soft is the same color.
const libraryGround = '#f6f5f2'
// The measured products keep their own trim colours. The catalogue shows these instead.
const sampleTrims = { nalgene:{cap:tones.brown}, flaskStrainer:{ring:tones.orange}, polo:{cap:tones.pine,ring:tones.brown}, cupLatte:{cap:tones.pine}, keyRound:{ring:'#e8b878'},
  // A small glossy cap in the shade of its object turned brick and orange into a red of their own.
  creamJar:{cap:tones.sand}, creamTube:{cap:tones.brown}, budsCase:{cap:tones.stock},
  bagCosmetic:{glassTint:50}, shopFront:{shine:15} }
// Colors of the library before the warm palette. Saved projects keep them, and a brand kit still knows them as Mogup's own.
const formerColors = new Set(('22f5bd adf9e6 68deed 81bfff b7a4ff ffadd0 ff826c ffc389 cef576 20274b 103c3f 452d71 343fb3 98c7df ' +
  '323451 323856 333954 96d9cc 9de8d5 a5d6e6 a9a6d3 abe9d9 b3d9fa b6e6dc b9d9dc bdeada bee7eb c0d3e4 c0d3ec c0e1db c0ebe0 ' +
  'c1c8ec c1e3e5 c2d9d1 c2dce8 c2e5e5 c2e7dd c2f0e7 c3c9e5 c3e5de c3e8e0 c4bfdf c4dcea c4e7de c4eae0 c5e6e2 c5e9e2 c6dfec ' +
  'c6e6dd c6e7e5 c6e8e1 c7e5dd c7ebe2 c7eee5 c8c7eb c9bde9 c9cae8 c9cdee c9d6ee c9e0ec c9e3e2 c9e9e3 caebe4 cbc5eb cbdce9 ' +
  'ccd5e7 cde8ed ced8ee ced9f1 cee6de cfcaed cfd3ee cfd9ee d2caee d2d8ed d2d9e6 d2e8e2 d3def0 d4efe9 d5cdf0 d5d2ee d5e6eb ' +
  'd6d6eb d6d7ef d6e5ea d7d8ed d8d7ec d8e2eb d9d0ec dad9ee dbd6ed dcd6cb dcd9ef ddd9f5 dfdef4 e3daf4 e4daef e4e4e6 e4e5e7 ' +
  'e5dff1 e6d9ea e6dbf7 e6e7e9 e7d9ec eadbe6 eecadc efe0d5 efe3d6 f0cdbd f1dacc f3dacb f3ddce f3e2d3 fafaff ffcfb6 ffd9c2 ' +
  // The softer palette of the first release.
  'ecd068 eeafb9 8fb5a1 2a5c4b c4594b 86c1dc d6bb92 a5523d 2f3a5f fefdfb efb9c1 e9cd68 9cbfac ec7a4c 2f6353 eadfcf 76b5d6 ' +
  'd9bf98 b9654a 323856 1f4035 ' +
  // The colored backdrops of the second palette.
  'fbb3be f3cb21 92c2a9 fb6c2c 116751 eddec9 5cb7e4 e0bd87 d8481f 2f365f 0f4234 e9e1d6').split(' ').map(hex => '#' + hex))
const catalogue = {
  book: [8, tones.pine, -26, 22],
  box: [3, tones.stock, 28, 17],
  can: [4, tones.paper, 0, 12],
  bottle: [4, tones.navy, 0, 11],
  cup: [9, tones.orange, -12, 27],
}
const samples = Object.entries(catalogue).map(([kind, [category, color, angle, elev]]) => {
  const o = blankItem(kind)
  o.color = color
  return shot(kinds[kind], kind, 0, 6, {
    category,
    items: [o],
    angle,
    elev,
    zoom: kind === 'cup' ? 1.25 : 0.95,
    px: kind === 'cup' ? -0.07 : 0,
  })
})
function startScene(kind, mark, w = 1600, h = 1200) {
  kind = retiredModels[kind] || kind
  const s = copy(samples.find((s) => s.items[0].kind === kind))
  s.name = englishName(s.name)
  if (mark) caseItem(s.items[0], {mark}, 0)
  Object.assign(s.items[0], newPaper(kind))
  if (kind === 'badgeEvent') s.items[0].ring = '#ffffff' // only the library card has grey posts
  return Object.assign(s, { w, h })
}
// A new frame takes the object and the backdrop of the library, but its light is the default preset alone.
function freshScene(...args) {
  const s = startScene(...args)
  applyLightPreset(s, defaultLightPreset)
  return s
}
function pair(name, first, second, logo) {
  const items = [first, second].map(([kind, color, x, z, yaw, size], i) => {
    const o = blankItem(kind, logo)
    Object.assign(o, { color, x, z, yaw, scale: size, height: size, ink: i ? 2 : 4, gloss: ['cup', 'bottle'].includes(kind) ? 65 : 30 })
    o.layers.logo.y = 540
    o.layers.logo.sx = 0.94
    o.layers.logo.sy = kind === 'cup' ? 1.25 : kind === 'bottle' ? 0.82 : 0.64
    return o
  })
  return shot(name, first[0], 0, 6, { items, category: 1, elev: 16, zoom: 0.95 })
}
const sets = [
  pair(
    'Coffee set',
    ['box', tones.sky, -0.89, -0.63, -22, 1],
    ['cup', tones.orange, 0.88, 0.76, -10, 0.92],
    'forma',
  ),
  pair(
    'Notebook and bottle',
    ['book', tones.sand, -0.72, -0.54, -17, 1.02],
    ['bottle', tones.navy, 1, 0.56, 10, 0.605],
    'kin',
  ),
  shot('Three flavors', 'can', 0, 3, {
    items: copy(trio).map((o,i) => ({ ...o, color:[tones.yellow, tones.pink, tones.pine][i], gloss:[72, 72, 30][i] })),
    zoom: 0.83,
    elev: 16,
    category: 1,
    mode: 'studio',
    bg: 6,
  }),
]
sets.push(
  cascade(),
  packageDemo(),
  shot('Two smartphones', 'phone18Pro', 0, 6, {
    items: [
      { ...productScene(products.phone18Pro).items[0], color:tones.mint, x: 0.73, z: 0.6, yaw: -16 },
      { ...productScene(products.phone18Pro).items[0], color:tones.navy, page: 2, x: -0.92, z: -0.5, yaw: -16 },
    ],
    category: 1,
    floating: true,
    look: 'studio',
    angle: 14,
    elev: 21,
    zoom: 0.92,
    fov: 16,
    py: 0.02,
  }),
)
sets.push(pair('Two bottles',
  ['bottle', tones.navy, -.76, -.48, -16, 1], ['bottle', tones.sky, .75, .48, 12, .82], 'kin'))
sets.push(pair('Notebooks in two sizes',
  ['book', tones.terracotta, -.81, -.52, -20, 1], ['book', tones.sand, .96, .4, 12, .78], 'forma'))
const covers = sets.map((s) => ({
  ...s,
  w: 1720,
  h: 1000,
  zoom: s.zoom * 0.93,
  py: -0.04,
}))
const collectionTitles = ['Stationery and merch', 'Packaging and drinks', 'Websites and apps']
function compositions(cards, key) {
  const groups = { stationery: [], packaging: [], screens: [] }
  covers.forEach((s, i) => {
    if (products[s.items[0].kind]?.category==='screen') groups.screens.push(i)
    else if (s.items.some(o => o.kind === 'book' || ['office', 'print'].includes(products[o.kind]?.category))) groups.stationery.push(i)
    else if (formats[s.items[0].kind]) groups.screens.push(i)
    else groups.packaging.push(i)
  })
  return [groups.stationery, groups.packaging, groups.screens].map((ids, i) => {
    const html = cards(covers, key, ids)
    return html ? '<h3 class="collectionTitle">' + builtInName(collectionTitles[i]) + '</h3><div class="products collection">' + html + '</div>' : ''
  }).join('')
}
function productScene(p) {
  const k=productScale(p), [w,h]=productSize(p)
  kinds[p.id]=p.name
  parts[p.id]=(p.board || p.pieces) && p.parts ? p.parts : p.shape==='badge' ? ['Insert','Clip','Frame'] :
    p.shape==='tote' ? ['Fabric','Handles','Seams'] :
    p.shape==='garment' ? p.parts || ['Fabric'] :
    p.shape==='keyring' ? p.parts || ['Tag','Ring','Edge'] :
    p.shape==='pen' ? ['Body','Clip','Rings'] : p.binding==='wire' ? ['Cover','Spiral','Page edges'] :
    p.shape==='folder' && p.open ? ['Base','Pockets','Fold'] : p.cap ? p.parts || ['Body','Lid'] : p.shape==='sign' ? ['Poster','Support','Details'] :
    p.device==='web'?['Base']:p.device ? p.parts || ['Screen','Body','Frame'] : ['Body']
  if (p.size) {
    const [a,b]=p.opening||[p.binding==='wire'?w-p.size[2]*.36:w,h]
    formats[p.id]=[p.name,a*k,b*k,p.size[2]*k*(p.binding==='wire'?.6:1)]
  }
  const o=blankItem(p.id)
  Object.assign(o,{color:p.color,metal:p.id==='mugCamp'?5:p.material==='metal'?85:0,gloss:{glass:95,metal:65,ceramic:73,paper:8}[p.material]??33,
    ink:new T.Color(p.color).getHex()<0x777777?4:2,cap:p.trimColor||p.cap?.color||'#aaa9a7', ring:p.detailColor||(p.shape==='book'?'#f6efdd':'#3b3937'), glass:p.material==='glass'})
  o.layers.logo.y=545
  if (p.cap?.plastic || p.plasticTrim) o.plasticCap=true // a cord or a plastic lid on a metal bottle, the tape of a zipper
  if (p.frost) Object.assign(o,{glassBlur:p.frost[0],glassScatter:p.frost[1],...(p.frost[2]&&{through:p.frost[2]}),...(p.frost.length>3&&{refraction:p.frost[3]})}) // a thin film does not shift what is behind it
  if (p.open) Object.assign(o,{cap:tones.orange,ring:tones.pine})
  Object.assign(o,sampleTrims[p.id])
  if (p.id==='mugCamp') selectShellFinish(o,'shell.enamel')
  choosePolymer(o)
  if (p.profile && p.shape!=='pen') {
    const width = radiusAt(p.profile,(p.print[1]+p.print[0])/2)*2
    const scale=Math.min(2.2,1.8*width/(p.print[1]-p.print[0]),.86*h/(p.print[1]-p.print[0]))
    o.layers.logo.sx=o.layers.logo.sy=scale
  }
  if (p.size) o.layers.logo.sx=o.layers.logo.sy=Math.min(1.35,1.36*p.size[0]/p.size[1])
  if (p.open) Object.assign(o.layers.logo,{x:435,y:344,sx:.71,sy:.71})
  if(p.shape==='pen') {
    const scale=33/(p.print[1]-p.print[0])
    Object.assign(o.layers.logo,{angle:-90,sx:scale,sy:scale,x:2048*.173/printScale(p.id)})
  }
  // A page of artwork is opaque, so a translucent tube starts without one.
  if((p.opening && p.category!=='merch' && !p.polymer) || p.category==='print') {
    const page=({card90:0,cardEuro:1,sheetA3:3,sheetA4:0,sheetA5:1,sheetA6:4,cardUS:3,cardPortrait:4,badgeEvent:1,badgeClip:0,flyerDL:2,posterA2:3,bookletA5:4,cityLight:1,superSite:3,pillar:4,cityBoard:2,phone17:0,phone18Pro:1,phonePixel11:4,tabletAir:3,siteWide:1})[p.id] ?? (p.shape==='sign'?0:2)
    Object.assign(o,{pages:['a','b','c','d','e'],page,scroll:0})
  }
  const spread=p.style==='spread'||p.style==='magazine'
  const lying=spread||p.style==='envelope'
  if (lying) Object.assign(o,{pitch:-90,y:-p.opening[1]*k/2}) // an open booklet and an envelope lie flat
  const floating=!lying&&['card','pen','folder','keyring','tote','garment','badge'].includes(p.shape)||p.stand==='wall'||['tablet','phone','watch','web'].includes(p.device)
  if (p.device && p.device!=='web' && p.device!=='watch') Object.assign(o,{color:'#f8f8f8',cap:p.color,ring:p.detailColor||'#17171b',gloss:p.id==='laptopThinkPad'?18:55})
  if (['laptop','monitor'].includes(p.device)) o.shine=p.device==='laptop'?22:8 // bare metal without a white spot under the lamp
  const badge=canStrap(p.id) && badgeView(p,newBadgeStrap)
  const zoom=badge?badge.zoom:p.device==='laptop'?.78:p.device==='watch'?.62:p.device==='monitor'?.86:p.build==='cap'?.72:p.style==='lanyard'?1.27:lying&&!spread?.76:p.board?.85:p.handle?.path ? .91 : p.shape==='sign' ? .97 : 1
  return shot(p.name,p.id,0,6,{category:productCategories[p.category],items:[o],floating,zoom,
    px:p.device==='laptop'?-.04:p.build==='cap'?-.05:p.handle && p.build!=='shopFront' ? -.08 : 0, py:badge?badge.py:p.device==='laptop'?-.055:p.build==='cap'?-.13:lying?spread?-.3:-.21:(h*k/2-1.8)*zoom/4.92,
    ground:libraryGround,
    angle:p.shape==='pen'?66:p.handle?-16:p.profile?10:-19,elev:lying?spread?42:52:p.shape==='sign'?4:p.shape==='cup'?22:14,fov:20})
}
// Additional arrangements use the same editable items as the editor and case picker.
// Older drafts stored the position in the catalogue. Resolve it before showing
// the draft so adding a new model cannot silently change a user's selection.
function restorePicks(picked) {
  const legacy = 'book box can bottle cup tag web phone billboard city poster laptop tablet board6 bookletA5 bordeaux boxDrawer boxGift boxMailer boxSleeve boxTuck card90 cardEuro cityBoard cityLight cupGlass cupLatte flyerDL folderClosed folderPFI laptopAir laptopAir15 laptopPro14 laptopPro16 laptopThinkPad mirage mugCamp mugClassic mugGlass nalgene noteWire officina penEntity penMetal phoneCompact phonePro pillar posterA2 siteWide steinie superSite tabletAir'.split(' ').concat(designs.map(p=>p.id))
  return new Set([...picked].map(id=>{
    const n = Number(id.slice(1))
    // Old v0…v9 are still in place. Later variants belonged to the retired samples.
    const kind = id[0] === 's' ? legacy[n] : id[0] === 'm' ? id.slice(1)
      : id[0] === 'v' && n >= 10 ? legacy[Math.floor(n / 2)] : null
    return kind ? 'm' + (retiredModels[kind] || kind) : id
  }))
}
const variantColors = {
  book:[tones.orange, tones.pine], box:[tones.pink, tones.cream], can:[tones.yellow, tones.pink],
  bottle:[tones.navy, tones.sky], cup:[tones.cream, tones.terracotta],
}
const variants = samples.flatMap((base) => {
  const [frontColor, tiltColor] = variantColors[base.items[0].kind]
  const front = copy(base), tilt = copy(base)
  Object.assign(front, { name: base.name + ' · Front', angle: 0, elev: 0, look: 'window' })
  Object.assign(tilt, { name: base.name + ' · Floating', angle: -19, elev: 17,
    zoom: base.zoom * .88, floating: true, look: 'studio' })
  Object.assign(front.items[0], { color: frontColor, gloss: base.items[0].kind === 'cup' ? 65 : 12 })
  Object.assign(tilt.items[0], { color: tiltColor, gloss: 80 })
  return [front, tilt]
})
// The plain can is one tile. Its other two views stay in the list: saved picks hold a view by its number.
const hiddenViews = new Set(variants.filter(v => v.items[0].kind === 'can'))
function productFolder(kind) {
  const p=products[kind]
  if (vialFinishes[kind]) return 'ampoule'
  if (!p) return kind
  if (kind.startsWith('draft')) return 'custom'
  if (p.dropper) return 'ampoule'
  if (p.shape==='keyring') return 'tag'
  if (p.category==='drink') return 'cup'
  if (p.shape==='badge') return 'badge'
  if (p.shape==='pop') return 'bar'
  if (kind.startsWith('card')) return 'cards'
  if (p.category==='print') return 'paper'
  if (p.category==='screen') return p.device
  if (p.category==='outdoor') return p.opening[0]>p.opening[1]?'billboard':'city'
  return p.shape
}
function folderSample(key) {
  return samples.find(s=>productFolder(s.items[0].kind)===key)
}
Object.assign(folders,{bar:'Soap and candy',band:'Wristbands',sleeve:'Earbud cases',tube:'Tubes',tote:'Totes',garment:'Clothes',paper:'Sheets and brochures',badge:'Badges',cards:'Business cards',folder:'Folders',pen:'Pens',monitor:'Monitors',watch:'Watches',custom:'My sketches'})
const designs=[]
function addDesign(p) {
  if(!p || products[p.id]) return
  products[p.id]=p
  designs.push(p)
  const scene = productScene(p), o = scene.items[0]
  // A box lies on its back like the ready boxes. A carton with a flap on top stands on its base.
  if (p.snug && p.style !== 'tuck') layBox(scene, o, p)
  styleSample(o, designs.length % 2 ? tones.orange : '#ffffff')
  if (p.color !== '#f1f2ee') setMaterialColor(o, 'color', p.color)
  // The flap of an envelope is the same paper unless the agent gave it a color.
  if (p.style === 'envelope') o.cap = p.trimColor === p.color ? o.color : p.trimColor
  startFinePaper(o)
  standDesign(scene, o, p)
  samples.push(scene)
}
function layBox(scene, o, p) {
  Object.assign(o, { pitch:-90, y:(p.size[2] - p.size[1]) * productScale(p) / 2 })
  Object.assign(scene, { angle:-24, elev:42, py:-.2, zoom:1 })
}
// A sketch stands the way the agent asked. A folder without a word about it comes partly open, as in the library.
function standDesign(scene, o, p) {
  const { fold = isFolder(o) ? newFold : null, pull, strap, openParts, ...liquid } = p.start || {}
  Object.assign(o, liquid)
  if (strap) setStrap(scene, o, true)
  if (openParts) {
    if (fold !== null) setFold(scene, o, fold)
    return setParts(scene, o, readParts(openParts, openingOf(o).controls))
  }
  if (fold === null) return
  if (!isFolder(o)) return setFold(scene, o, fold, pull)
  o.fold = fold
  o.yaw = foldYaw(o) - (p.open ? 0 : 35)
  keepTurn(o)
}
for (const p of Object.values(products)) {
  const s = productScene(p)
  Object.assign(s.items[0], newPaper(p.id))
  samples.push(s)
}
// Physical layouts use the same millimetre scale for every prop on a desk.
// Each row describes the object's centre on the desk, rotation and height of its support.
const deskLocalBottom = new Map()
function flatDeskBottom(id) {
  if(!deskLocalBottom.has(id)){
    // A -90 degree pitch maps local Z to world Y, regardless of desk yaw.
    // Actual geometry includes stacks, pen clips and device camera protrusions.
    // Only authored built-in compositions use this helper; saved frames own their poses.
    const model=buildObject(id)
    model.updateMatrixWorld(true)
    deskLocalBottom.set(id,new T.Box3().setFromObject(model,true).min.z)
  }
  return deskLocalBottom.get(id)
}
function deskSet(name, camera, entries) {
  const [mm, angle, elev, look, direction, softness, focusY=0] = camera
  const unit=4.92/mm
  const items=entries.map(([id,x,z,yaw,color,support=0,logo='',ink=2,face=1])=>{
    const p=products[id],o=productScene(p).items[0]
    const flat=['book','folder','card','pen'].includes(p.shape)||['phone','tablet'].includes(p.device)
    const scale=unit/productScale(p)*face
    Object.assign(o,{x:x*unit,z:z*unit,scale,height:scale,color,yaw,roll:0,logo,ink})
    if(finePaperEligible(o)) fitScale(o,scale/face)
    if(flat) {
      const mid=(formats[id]?.[2]??3.56)*scale/2
      Object.assign(o,{pitch:-90,y:unit*support-mid-flatDeskBottom(id)*scale})
    }
    if(p.category==='print') delete o.pages
    if(p.shape==='folder') {o.cap=color;o.ring=color}
    if(p.open) Object.assign(o.layers.logo,{x:-420,y:240,sx:.65,sy:.65})
    if(logo && p.size) {
      const l=o.layers.logo
      // Keep type editable. Use the width of the sheet in print coordinates.
      const w=1152*p.size[0]/p.size[1]
      if (p.shape==='book' || id==='folderClosed') {
        Object.assign(l,{x:-w*.12,y:205,sx:w/930,sy:w/930})
        o.caption={form:'OBJECTS     /     001',Studio:'DESIGN OFFICE',Grid:'N° 08     140 × 180',trail:'FIELD NOTES',Moss:'STATIONERY     2026'}[logo]
        o.layers.caption={...l,y:1024,sx:w/1400,sy:w/1400}
        o.captionInk=ink
      } else if (id==='posterA2') {
        Object.assign(l,{x:-179,y:117,sx:.51,sy:.51})
        o.caption='Office   /   01'
        Object.assign(o.layers.caption,{x:235,y:106,sx:.47,sy:.47})
        o.captionInk=ink
      } else if(p.shape==='card') {
        const size=logo.length<=2?2.1:1.5
        Object.assign(l,{sx:size,sy:size,y:540})
        if(logo==='alto' && z<0) {
          Object.assign(l,{x:-660,y:233,sx:.9,sy:.9})
          o.caption='Creative Office     ©  2026'
          Object.assign(o.layers.caption,{x:-567,y:955,sx:1.35,sy:1.35})
          o.captionInk=ink
        }
      }
    }
    if(id==='posterA2') o.displayName='A4 sheet'
    if(p.shape==='pen') o.cap=color
    return o
  })
  const scene=shot(name,items[0].kind,0,6,{items,category:1,angle,elev,look,direction,softness,focusY:focusY*unit,fov:16})
  sets.push(scene)
  covers.push({...scene,w:1720,h:1000})
}
deskSet('Mug and pen',[300,0,60,'studio',-32,32,20],[
  ['mugClassic',-108,-38,0,tones.paper,0,'form',2],
  ['noteWire',51,13,0,tones.pine,0,'form',1],
  ['penMetal',100,12,0,tones.orange,12],
])
deskSet('Folder, A4 sheet and pen',[466,0,72,'studio',-15,16],[
  ['folderPFI',-15,0,0,tones.pine,0,'Offset',1],
  ['posterA2',101,-2,0,tones.paper,.57,'Offset',2,.5],
  ['card90',-131,70,0,tones.sand,1.2,'O.',2],
  ['penEntity',228,26,0,tones.brown],
])
deskSet('Notebook set',[276,0,74,'studio',68,24],[
  ['noteWire',-40,0,0,tones.cream,0,'Studio',4],
  ['card90',89,-35,0,tones.paper,0,'Studio',2],
  ['card90',88,25,0,tones.brown,0,'S.',4],
  ['penMetal',-132,0,0,tones.orange],
])
deskSet('Business cards and pen',[204,0,58,'studio',-104,32],[
  ['card90',-52,-32,0,tones.sky,0,'alto',2],
  ['card90',-52,25,0,tones.cream,0,'alto',2],
  ['card90',52,-32,0,tones.navy,0,'alto',1],
  ['card90',52,25,0,tones.paper,0,'alto',2],
  ['penEntity',2,2,0,tones.paper],
])
deskSet('Folder and business cards',[413,0,54,'studio',160,23],[
  ['folderClosed',-48,-12,0,tones.orange,0,'Moss',1],
  ['cardEuro',128,-55,0,tones.paper,0,'Moss',2],
  ['cardEuro',128,9,0,tones.sand,0,'M.',2],
  ['cardEuro',128,73,0,tones.brown,0,'Moss',1],
])
deskSet('Coffee and notes',[242,0,86,'studio',54,38],[
  ['noteWire',-60,-7,0,tones.sage,0,'Grid',2],
  ['mugCamp',85,-28,0,tones.cream],
  ['penMetal',98,56,90,tones.brown],
])
deskSet('Field kit',[381,0,58,'studio',-160,42,88],[
  ['noteWire',-36,5,0,tones.sand,0,'trail',2],
  ['mirage',104,-38,0,tones.terracotta,0,'trail',1],
  ['card90',-30,55,0,tones.paper,12,'T.',2],
  ['penMetal',-129,-13,0,tones.brown],
])
deskSet('Thermos and enamel',[354,9,17,'studio',15,62,118],[
  ['mugCamp',-108,28,-16,tones.sky,0,'camp',2],
  ['mirage',0,-29,0,tones.paper,0,'camp',2],
  ['nalgene',87,30,12,tones.navy,0,'camp',1],
])
deskSet('Workspace',[451,0,46,'studio',-60,39,40],[
  ['laptopAir',-50,-42,0,tones.pine],
  ['phone18Pro',155,-14,0,tones.cream],
  ['penEntity',189,97,90,tones.brown],
])
deskSet('Two screens',[335,0,62,'studio',-60,47],[
  ['tabletAir',-50,0,0,tones.pink],
  ['phone17',110,53,0,tones.cream],
  ['penEntity',64,52,0,tones.paper],
])
// Only seed catalogue items. A saved frame owns its artwork, including an empty logo slot.
// Things that are metal in life show it: the light runs over them in long bands. The mug is enamel, so it stays.
const metalLooks = {
  can:{metal:100, gloss:72}, flaskCord:{metal:100, gloss:84}, mirage:{metal:100, gloss:84}, flaskHook:{metal:100, gloss:72},
  penMetal:{metal:94}, penEntity:{metal:88}, creamJar:{metalCap:true, cap:'#c9cbcc', shine:96},
}
// Business cards come on a heavy designer paper with a felt grain you can see. No varnish and no foil.
// The relief lies under the ink (spot 0), so the letters stay whole. Laid lines ran into a moire on a small tile.
const cardPaper = {finishMap:'paper', bump:100, normalMap:300, spot:0}
const businessCards = ['card90', 'cardEuro', 'cardSquare', 'cardPortrait', 'cardUS']
// Some of the paper samples come on a stock that catches the light, one finish each. The plain ones beside them show the difference.
// Varnish suits a full color and white. No metal paper: a flat lid mirrors one even spot of the room and goes gray as it turns.
// The tuck-end box stays plain: under varnish its side mirrored the room and the orange went milky.
const samplePapers = {
  folderClosed:'paperCoated', magazineA4:'paperCoated', swingTag:'paperCoated',
  boxGift:'paperCoated',
}
function finishSamplePaper(o) {
  const look = samplePapers[o.kind]
  if (look) selectPaperFinish(o, look)
}
function styleSample(o, color = o.color) {
  const p = products[o.kind]
  const l = o.layers.logo
  o.logo = mogupBlack
  o.color = o.glass && !p.plasticTrim ? '#ffffff' : color // a film of a bag is dyed
  if (p?.shape === 'tote' || p?.shape === 'folder') o.cap = color === tones.orange ? '#ffffff' : tones.orange
  if (p?.shape === 'folder') o.ring = o.color
  if (['carrier', 'pizza'].includes(p?.style)) o.cap = o.color // paper handles and the inside of a finger cut of the same paper
  if (p?.shape === 'badge') o.ring = '#ffffff' // a dark holder draws a line around the card
  o.art = false
  o.caption = ''
  for (const key of extraKeys(o)) {
    delete o[key]
    delete o.layers[key]
  }
  delete o.pages
  // Print units span 1152 in height. On round walls fit to the diameter, not the circumference.
  const round = p?.profile || ['cup', 'can', 'bottle'].includes(o.kind)
  const width = p?.profile || formats[o.kind] ? 2048 / printScale(o.kind) : round ? 2048 : 2048 / 2.7
  const field = round ? width / Math.PI : width
  const scale = Math.min(field, 1152) * (round ? .61 : .48) / dimensions(o, 'logo')[0]
  Object.assign(l, { x:0, y:o.kind === 'bottle' ? 664 : 576, sx:scale, sy:scale })
  if (p?.open) Object.assign(l, { x:o.pitch ? -420 : 420, y:367, sx:1.18, sy:1.18 })
  if (p?.logo) {
    const { scale: part = 1, ...place } = p.logo
    Object.assign(l, place, { sx:scale * part, sy:scale * part })
  }
  // The mark is on the middle of the wall, below the lid.
  if (o.kind==='jarGlass') l.y = 430
  // Droppers carry the symbol with the name, like the vials next to them.
  if (p?.dropper) {
    o.logo = swissBlack
    l.sx = l.sy = field * .64 / dimensions(o, 'logo')[0]
    l.y = 500
  }
  // A carton is much taller than its face is wide.
  if (p?.style === 'milk') l.sx = l.sy = scale * 1.25
  // A triangular face is widest at the base.
  if (p?.style === 'tetra') Object.assign(l, { y:770, sx:scale * .72, sy:scale * .72 })
  if (p?.style === 'hex') l.sx = l.sy = scale * .78
  if (p?.shape === 'pen') l.x = 2048 * .173 / printScale(o.kind)
  // Keep the mark clear of the hole at the top and of the tapering sides.
  if (o.kind === 'keyHeart') Object.assign(l, { y:625, sx:scale * .72, sy:scale * .72 })
  l.sy *= layerStretch(o.kind, l)
  stylePrintSample(o, width)
  setMaterialColor(o, 'color', o.color)
  if (metalLooks[o.kind] && !o.glass) Object.assign(o, metalLooks[o.kind])
  if (newBadgeStrap && canStrap(o.kind)) wearStrap(o)
  // This phone is often shown from behind, so its back carries the mark too.
  if (o.kind === 'phone18Pro') {
    o.layers.print1 = { ...transform(0, 576), sticker:true, sx:1.1, sy:1.1 }
    o.print1 = mogupBlack
    setMaterialColor(o, 'cap', o.cap)
  }
}
const legacyMarks = new Set(sets.map(s => s.items[0].logo))
// The backdrop is one for all, so the product brings the color. Neighbours in the lists never share one.
const sampleFinishes = {
  badgeClip:tones.pink, badgeEvent:tones.sky,
  board6:tones.brick, cityBoard:tones.pine, cityLight:tones.sky, pillar:tones.yellow, superSite:tones.navy,
  bookletA5:tones.stock, posterA2:tones.stock, flyerDL:tones.pink,
  sheetA3:tones.pink, sheetA4:tones.sage, sheetA5:tones.orange, sheetA6:tones.sky,
  boxDrawer:tones.sky, boxGift:tones.paper, boxMailer:tones.sand, boxSleeve:tones.terracotta, boxTuck:tones.orange,
  packPillow:tones.pink, packHex:tones.yellow, packGable:tones.pine,
  packTetra:tones.terracotta, packMilk:tones.sky, packSlope:tones.yellow, packPouch:tones.pine,
  card90:tones.yellow, cardEuro:tones.navy, cardPortrait:tones.sage, cardSquare:tones.sand, cardUS:tones.sky,
  cupLatte:tones.stock, mugClassic:tones.cream, mugCamp:tones.sky,
  folderClosed:tones.pine, folderPFI:tones.navy, noteWire:tones.yellow,
  keyHeart:tones.brick, keyMotel:tones.navy, keyRound:tones.sky,
  laptopAir:tones.pink, laptopAir15:tones.mint, laptopPro14:tones.navy, laptopPro16:tones.orange, laptopSurface:tones.sky, laptopThinkPad:tones.cream,
  phone17:tones.mint, phone18Pro:tones.orange, phonePixel11:tones.navy,
  siteWide:tones.orange, tabletAir:tones.yellow, tabletPro13:tones.mint,
  bagPaper:tones.orange, envelopeDL:tones.stock, brochureOpen:tones.stock, lanyardHook:tones.yellow, stickerRound:tones.orange,
  flaskCord:'#e0e1e0', flaskHook:'#e3e5e6', mirage:tones.pine, nalgene:tones.navy,
  penEntity:tones.brick, penMetal:tones.navy,
  teeClassic:tones.navy, sweatshirt:tones.cream, polo:tones.pine, hoodie:tones.navy,
  toteCanvas:tones.cream, toteCotton:tones.terracotta,
  stickerCloud:tones.pink, stickerOval:tones.yellow, stickerPlaque:tones.pine, stickerScallop:tones.sky, stickerSeal:tones.brick, stickerSquare:tones.navy,
  magazineA4:tones.brick, magazineOpen:tones.stock, posterFrame:tones.sky, posterFrameMat:tones.yellow,
  swingTag:tones.brick, card5x7:tones.pink, envelopeA7:tones.stock, plasticCard:tones.orange, plasticCardChip:tones.navy,
  monitor27:tones.sky, watch46:tones.yellow, aBoard:tones.orange, rollUp:tones.pink, signRound:tones.navy, capSnapback:tones.orange, boxPizza:tones.brick,
  shopFront:'#1f4dff',
}
const sampleZooms = { pouchSpout:1.2, soapBar:.78, creamTube:1.15,
  pumpBottle:1.15, balmStick:1.15, creamJar:.78, gummy:.7, envelopeA7:.67, lollipop:1.35, budsCase:.85, wristband:.9,
  bagCoffee:1.12, pouchFlat:1.16, posterFrame:1.15, posterFrameMat:1.15, swingTag:1.29, watch46:.78, rollUp:1.1 }
const sampleShifts = { soapBar:-.12, gummy:-.08 }
const vialIndex = samples.findIndex(s=>s.items[0].kind==='ampoule')
for (const [i,s] of samples.entries()) {
  const o=s.items[0], p=products[o.kind]
  if (vialFinishes[o.kind]) {
    samples[i]=materialSample(vialFinishes[o.kind])
    continue
  }
  styleSample(o, sampleFinishes[o.kind])
  finishSamplePaper(o)
  // Two posts hold the clip above this badge. White ones were lost on the backdrop, and the clip hung apart.
  if (o.kind==='badgeEvent') o.ring = '#d9dbde'
  // From the front an envelope looks like a card. A second one lies with its flap up.
  if (p?.style==='envelope') {
    o.cap = o.kind==='envelopeA7' ? tones.pink : tones.orange
    const back = copy(o)
    Object.assign(o, { x:-.3, z:1.3 })
    Object.assign(back, { x:.3, z:-1.3, pitch:90, yaw:180, y:o.y + p.size[2] * productScale(p) })
    s.items.push(back)
  }
  if (p?.shape==='block' && !p.frost) {
    Object.assign(o,{color:p.color,glassBlur:60,gloss:85,refraction:60})
    Object.assign(s,{look:'gallery',angle:-18,elev:10,zoom:.97})
  }
  // These two open upwards, so they lie on the bottom with the mark on the lid.
  if (['boxMailer','boxGift','boxPizza'].includes(o.kind)) layBox(s, o, p)
  // Soap and candy lie on the table with the mark up.
  if (p?.shape==='bar' || p?.shape==='pop') {
    Object.assign(o, { pitch:-90, y:(p.size[2] - p.size[1]) * productScale(p) / 2 })
    Object.assign(s, { angle:-24, elev:48, py:-.2, zoom:1 })
  }
  // A round body turns its print to the camera, so every line stands on the middle of what is seen.
  if (['creamTube','wristband','creamJar','pumpBottle','balmStick'].includes(o.kind)) o.yaw = s.angle
  if (o.kind==='jarGlass') o.yaw = 10
  // From the front a pyramid is a flat triangle. Two faces show its shape.
  if (p?.style==='tetra') s.angle = 35
  // A pen lies on the table across the whole diagonal of the frame, the mark up and the clip clear of the table.
  // The polish draws one long line on it.
  if (p?.shape==='pen') {
    const [thick, long] = productSize(p)
    Object.assign(o, { yaw:-159.3, pitch:-20, roll:90, gloss:88, y:(thick - long) * productScale(p) / 2 })
    Object.assign(s, { angle:-24, elev:55, px:.022, py:-.356, zoom:2.05, floating:false })
    keepTurn(o)
  }
  // Small and tall things fill the card as their neighbors do.
  const zoom = sampleZooms[o.kind]
  if (zoom) Object.assign(s, { zoom, py:o.pitch ? sampleShifts[o.kind] ?? s.py : (productSize(p)[1] * productScale(p) / 2 - 1.8) * zoom / 4.92 })
  if (o.kind==='box') Object.assign(o,{finishMap:'paper',bump:55,normalMap:30,spot:80})
  // The sets keep their flat folders.
  if (isFolder(o)) {
    o.fold = newFold
    // A folder stands on its lower edge: the shadow shows the fold and the thickness.
    s.floating = false
    // The camera of a sample looks from the left: the cover with the artwork turns to it, not the empty back.
    o.yaw = foldYaw(o) - (products[o.kind].open ? 0 : 35)
    keepTurn(o)
  }
}
// The zip bag is clear, so it comes with something inside: two keyrings in their real size.
// The bag waves: back on the left, forward on the right. The keyrings follow it and stay between the films.
{
  const bag = samples.find(s => s.items[0].kind === 'bagSlider')
  for (const [kind, x, y, z, yaw, roll] of [['keyHeart', -.85, .102, -.045, -3.5, 14], ['keyDisc', .75, .17, .04, 0, -12]]) {
    const o = copy(samples.find(s => s.items[0].kind === kind).items[0]), size = modelScale('bagSlider') / modelScale(kind)
    bag.items.push(Object.assign(o, { x, y, z, yaw, roll, scale:size, height:size }))
  }
}
for (const s of [...variants, ...sets]) {
  for (const o of s.items) styleSample(o)
}
// These sets lay out their own Mogup print, so the common sample layout does not touch them.
for (const set of stationerySets()) {
  sets.push(set)
  covers.push({ ...set })
}
// The catalogue is a collection of seeds, not live projects. Match clicking the
// existing White Studio chip on every seed, including compositions with a hand-
// placed key. Do not normalize on open/copy/insert, which belong to the user.
// The library scenes are tuned on this preset, so it does not follow the default of a new frame.
for (const seed of [...samples, ...variants, ...sets, ...covers]) applyLightPreset(seed, 'white')
// One main light source for a library scene: the lamps and the HDRI together wash each other out.
const libraryLights = {
  // Signs and screens turn one plain face to the camera. Turned aside, the long lights keep the frame dark
  // with one clean line on the post and still light the face to its full color.
  flat: {hdri: 'strips', iblPower: 230, turn: 25},
  // At this strength the color on a screen is the color of the artwork.
  screen: {hdri: 'strips', iblPower: 212, turn: 25},
  // A page has no frame to reflect anything, so it takes the large softbox.
  page: {hdri: 'key', iblPower: 165},
  // Two long clean lines on the wall of a can or a bottle.
  metal: {hdri: 'strips', iblPower: 190},
  // A pen is too thin for two lines: one large softbox beside it gives a single line from the button to the tip.
  // The shadow falls across the pen and stays close to it, so the eye sees the table.
  pen: {hdri: 'key', iblPower: 300, turn: -116, direction: -90, softness: 10},
  // The same lines beside glass leave its edge thin and dark. A bright field behind it draws a white fringe.
  glass: {hdri: 'strips', iblPower: 190},
  // A laptop and a monitor: a lamp from the upper left gives every side its own tone, and two near lamps shade the side itself.
  // A map alone lights a flat side evenly, so here it only fills.
  solid: {look: 'workbench', hdri: 'roomtone', iblPower: 60, power: 170, mapShadow: false},
  // Paper on a table: a low lamp grazes the fibre and the fold and throws a soft shadow from a card or a pen.
  // The map only fills, evenly: a map with a light of its own casts no shadow of one thing on another.
  table: {hdri: 'roomtone', iblPower: 85, power: 290, direction: 0, keyHeight: 21, softness: 90, mapShadow: false},
}
// Scenes that need the light of another group: a steel cap on a plastic vial, a cup in the shade of its own lid.
const libraryLightGroups = {
  '50 ml vial · Ribbed plastic': 'glass',
  'Badge, notebook and cup': 'metal',
  'Thermos and enamel': 'metal',
  'Wooden keyring': 'metal',
}
// Single scenes where the light of the group needs another strength or, in turn, another angle to the camera.
const libraryLightTurns = {
  // Flat glass is gray until one of the long lights stands in its reflection.
  // On the case this turn lights the top, the floor and one side. On the panel it lights the edge and runs out across the front.
  'Glass case': {turn: 115, iblPower: 140},
  'Glass panel': {turn: -54, iblPower: 130},
  // The floor barely colors the gray frame and posts.
  'City board 3.7 × 2.7 m': {bounce: 4},
  // The long lights stand in both screens here and wash them out. The softbox from the other side leaves the glass clear.
  'Two smartphones': {hdri: 'key', iblPower: 170, turn: 30},
  // The split ring is thin brass: the softbox lights it all around and shows the wood of the edge.
  'Wooden keyring': {hdri: 'key', iblPower: 255, turn: -65},
  // Steel, enamel and matte plastic together: this map keeps a clean dark edge on the steel in the editor and in a render.
  // The floor barely colors the objects, or the steel turns green.
  'Thermos and enamel': {hdri: 'side', iblPower: 165, turn: 25, bounce: 4, keyHeight: 68},
  'Shop front with a light box': {keyHeight: 66},
  // The lamp faces the disc: from above it saw the dark rim as well, and the shadow split into two colors.
  'Round wall sign': {direction: 34, keyHeight: 50, softness: 90},
  // A high lamp keeps the shadow of the lid at the lid, or it hangs over the phone on its own.
  'Workspace': {keyHeight: 72, power: 230, softness: 80},
  'Two screens': {keyHeight: 66, softness: 100},
  'Badge, notebook and cup': {iblPower: 142, turn: -12},
  'Heavy-base dropper bottle': {iblPower: 145},
  // A pen lies on the floor, so a small lamp draws a hard toothed shadow of its clip.
  'Aluminum ballpoint pen': {softness: 75},
  'Metal ballpoint pen': {softness: 75},
  // One paint looks the same on every object: these turn away from the lamp or scatter it more than a flat sheet does.
  'Frosted slider bag': {iblPower: 240},
  'Monitor 27″': {power: 240, iblPower: 72},
  'Roll-up banner': {iblPower: 202},
}
function libraryLightGroup(s) {
  if (libraryLightGroups[s.name]) return libraryLightGroups[s.name]
  if (s.items.some(o => o.glass)) return 'glass'
  if (s.items.every(o => o.kind === 'siteWide')) return 'page'
  if (s.items.every(o => products[o.kind]?.shape === 'pen')) return 'pen'
  // A phone or a tablet in the air shows its screen, from behind it is metal. A sign is metal only in its frame.
  if (s.floating && Math.abs(s.angle || 0) < 90 && s.items.every(o => products[o.kind]?.category === 'screen')) return 'screen'
  if (s.items.every(o => o.metal >= 32 && (products[o.kind]?.category !== 'screen' || s.floating) && products[o.kind]?.category !== 'outdoor')) return 'metal'
  const solid = s.items.some(o => ['box', 'cup', 'bottle'].includes(productFolder(o.kind)))
  if (products[s.items[0].kind]?.category === 'outdoor') return 'flat'
  return s.elev >= 40 && !solid ? 'table' : 'solid'
}
// The light of a product photographer, one set-up per material. Every angle is counted from the camera, so it is the same from any side.
// key: azimuth, height and power of the lamp. box: a softbox, [azimuth, height, width, power, shape]. rim: a card behind the edge,
// [azimuth, height, width, power]. fill: the even map around.
const libraryRigs = {
  // Glaze: a narrow strip beside the artwork.
  glaze: {key: [-12, 60, 150], box: [-45, 20, 14, 140, 'strip'], fill: 64},
  // Paper and card: a wide softbox runs over the lacquer, matte paper takes a clean even light.
  print: {key: [-60, 44, 300], box: [88, 60, 64, 300], fill: 62, lightCard: 0},
  // Boxes: three sides, three tones.
  box: {key: [-52, 57, 140], box: [-53, 10, 40, 25], rim: [95, 10, 14, 30], fill: 70, lightCard: 0, softness: 60},
  // Metal: the lamp only throws the shadow, wide cards draw the bright and the dark bands.
  metal: {key: [-20, 60, 12], box: [-40, 8, 145, 28, 'strip'], rim: [42, 8, 145, 24], fill: 46, hdri: 'rim', bounce: 0, lightCard: 0},
  // Glass: the long lines of the map keep its edge thin and dark, the lamp only throws the shadow.
  // A stronger lamp or an even map turns the edge white, and a handle melts into the floor.
  glass: {key: [-155, 58, 4], box: [-60, 15, 10, 0, 'strip'], fill: 190, hdri: 'strips'},
  // Phones and tablets: a line along the metal frame, the screen stays clear.
  screen: {key: [-40, 60, 110], box: [-60, 30, 14, 140, 'strip'], rim: [110, 10, 14, 160], fill: 125},
  // Fabric: a low lamp from the side draws the folds, a card behind lifts the edge.
  cloth: {key: [-64, 48, 300], box: [-90, 25, 25, 260], rim: [126, 18, 25, 140], fill: 56},
  // A layout seen from above: the lamp stands behind it and the shadows fall to the viewer.
  layout: {key: [-140, 62, 156], box: [-140, 20, 45, 20], fill: 40, softness: 60},
  // Soft plastic: the lamp behind shines through the thin edges.
  soft: {key: [-140, 64, 80], box: [-20, 40, 60, 45], fill: 92, lightCard: 0},
}
const libraryRigKinds = {
  glaze: 'cup mugCamp mugClassic cupLatte bottle nalgene',
  metal: 'can',
  layout: 'envelopeA7 envelopeDL brochureOpen magazineOpen',
  box: 'book noteWire',
}
const libraryRigScenes = {
  layout: ['Notebook set', 'Folder, A4 sheet and pen', 'Business cards and pen', 'Folder and business cards',
    'Folder, brochure and sheets', 'Mug and pen', 'Coffee and notes', 'Field kit', 'Gift box, folder and key tag'],
  box: ['Notebook and bottle', 'In the air', 'Notebooks in two sizes', 'Pouch, cup and mug', 'Mug and brochures'],
  metal: ['Three flavors'],
  glaze: ['Two bottles', 'Coffee set', 'Opal glass cream jar 50 ml'],
}
// These keep the light picked for them before: flat glass, steel, a chrome cap and a thin pen are gray without its long lines,
// and wood with thin brass, steel with enamel and a hanging badge have a light of their own.
const libraryRigSkips = ['Glass case', 'Glass panel', 'Frosted cosmetic bag', 'Frosted slider bag', 'Wooden keyring',
  'Screen cascade', 'Workspace', 'Two screens', 'Two smartphones', 'Smart watch 46 mm', 'Thermos and enamel', 'Badge, notebook and cup',
  'Steel bottle with a cord 750 ml', 'Aluminum bottle with a carabiner 750 ml', 'Insulated bottle 500 ml', 'Monitor 27″',
  'Aluminum ballpoint pen', 'Metal ballpoint pen', '50 ml vial', '50 ml vial · Frosted glass', '50 ml vial · Ribbed plastic',
  'Heavy-base dropper bottle']
// Single scenes where the set-up of the group needs another strength or angle.
const libraryRigTurns = {
  // The box stands a little to the left, so its shadow ends inside a cropped folder picture.
  'Box': {px: -.04},
  // Straight from the front the strip has to stand further aside, or it runs over the artwork.
  'Mug · Front': {box: [-95, 20, 14, 160, 'strip'], lightCard: 0},
  // A glossy mug takes one narrow line beside the artwork, without the wide card of the lamp across it.
  'Mug': {box: [-70, 20, 14, 260, 'strip'], lightCard: 0},
  'Mug · Floating': {box: [-70, 20, 14, 260, 'strip'], lightCard: 0},
  'Classic mug': {box: [-70, 20, 14, 260, 'strip'], lightCard: 0},
  // A lid and a rim draw a jagged line on the wall under them, unless the lamp is low and wide.
  'Enamel mug': {key: [-45, 46, 140], box: [-70, 20, 14, 260, 'strip'], lightCard: 0, softness: 100},
  'Takeaway coffee cup': {key: [-45, 46, 140], softness: 100, px: -.07},
  // From the front the shadow hides behind a bottle, so the lamp goes to the side.
  'Bottle': {key: [-45, 55, 190], fill: 74},
  'Bottle · Front': {key: [-45, 55, 190], fill: 74},
  'Wide-mouth sports bottle 946 ml': {key: [-45, 55, 190], fill: 74},
  'Two bottles': {key: [-45, 55, 190], fill: 74},
  // The metal lid needs a line to reflect, the opal body a gentle lamp.
  'Opal glass cream jar 50 ml': {key: [-45, 55, 96], box: [-45, 20, 12, 125, 'strip'], fill: 60},
  // The floor gives the bottom of a bare can back its light.
  'Can': {key: [-45, 56, 16], bounce: 8},
  'Three flavors': {key: [-45, 56, 16], box: [-40, 8, 145, 42, 'strip'], rim: [42, 8, 145, 38], fill: 62, bounce: 14},
  // Three sides, three tones, and the print on the bright one.
  'Stand-up zip pouch': {key: [-48, 52, 185], box: [-95, 15, 16, 260, 'strip'], rim: [100, 10, 14, 90], fill: 62},
  'Gable box with handle': {key: [-35, 42, 275], fill: 56},
  'Kraft mailer box': {key: [-55, 50, 235], box: [-95, 20, 25, 40], fill: 48},
  'Pizza box 33 cm': {key: [-55, 50, 235], box: [-95, 20, 25, 40], fill: 48},
  'Sleeved mailer box': {key: [-35, 56, 240], box: [-110, 10, 40, 0], fill: 48},
  'Slide-out box': {key: [-52, 64, 205], fill: 76, px: .05},
  // The print is on the bright side, the other one goes a deep orange.
  'Tuck-end box': {key: [-37, 55, 235], box: [-110, 10, 40, 0], rim: [95, 10, 14, 0], fill: 66},
  'Hexagon petal box': {key: [-52, 57, 158]},
  'Magnetic gift box': {key: [-52, 57, 130]},
  // Pale cloth burns out before the folds of a dark one are lit.
  'Snapback cap': {key: [-35, 48, 185], box: [-90, 25, 25, 90], fill: 66},
  'Sweatshirt': {key: [-64, 48, 215], box: [-90, 25, 25, 150]},
  'Canvas tote': {key: [-46, 48, 225], box: [-90, 25, 25, 20], fill: 70, softness: 90},
  'Cotton tote': {key: [-30, 45, 320], box: [-90, 25, 25, 150], fill: 110},
  // A strong lamp turns yellow into lemon.
  'Pocket folder': {key: [-30, 50, 140], softness: 95, fill: 56},
  'Lanyard': {key: [-10, 25, 190], box: [88, 60, 64, 0], fill: 84},
  // The next ones fill their frame: a higher lamp, and the shadow ends inside the picture.
  'Framed poster 50 × 70': {key: [-50, 64, 300]},
  'Framed print with a mat': {key: [-50, 64, 300]},
  'Magazine A4': {key: [-55, 50, 290]},
  'Polo shirt': {key: [-60, 54, 300]},
  'Lotion bottle 8 oz': {key: [-70, 62, 95], fill: 88},
  'Twist-up balm stick': {key: [-70, 62, 95], fill: 88},
  'Cream tube 50 ml': {key: [-60, 60, 110], box: [-20, 40, 60, 20], fill: 84},
  'Frosted tea bottle 650 ml': {key: [-120, 66, 4]},
  'Embossed glass bottle 1 L': {key: [-120, 64, 4]},
  'Glass mug': {key: [-60, 62, 4]},
  'Water glass': {key: [-60, 64, 4]},
  'Folder': {key: [-50, 66, 320]},
  // A lamp from the side and a wide softbox blow the felt grain up into noise. Nearer to the camera it stays fine.
  ...Object.fromEntries(['Business card 88.9 × 50.8 mm', 'Business card stack 90 × 50', 'Rounded business card 85 × 55',
    'Square business card · 65 × 65', 'Portrait business card · 50 × 90'].map(name => [name, {key: [-20, 42, 215], box: [88, 60, 64, 0], fill: 84}])),
  // White paper takes the whole lamp.
  'A5 brochure 148 × 210': {key: [-60, 50, 245]},
  'A2 poster 420 × 594': {key: [-60, 44, 245]},
  // The lamp stands aside of the front, so the ring throws no shadow across it. The map lights the front instead.
  'Clip badge · 90 × 60': {key: [-85, 40, 300], softness: 100, fill: 72},
  'Event badge · 90 × 120': {key: [-60, 50, 280], softness: 100},
  'A7 envelope 133 × 184': {key: [-140, 62, 160]},
  'DL envelope 110 × 220': {key: [-140, 62, 160]},
  // From the side the two halves of the spread get a different tone, so the fold is seen.
  'Open brochure 148 × 210': {key: [-90, 36, 225], fill: 42, softness: 85},
  'Open magazine A4': {key: [-90, 36, 225], fill: 42, softness: 85},
  'Heart keyring': {key: [-95, 30, 300], softness: 100, fill: 80},
  // The lamp near the camera leaves the back of a turned-up corner a little gray, or it melts into the floor.
  ...Object.fromEntries(['Cloud', 'Oval', 'Plaque', 'Round', 'Scalloped', 'Seal', 'Square']
    .map(name => [name + ' sticker' + (name === 'Round' ? ' 60' : ''), {key: [-20, 42, 215], box: [88, 60, 64, 0], fill: 84}])),
  'Soap bar': {key: [-140, 64, 50], fill: 84},
  // Seen from above: a tall mug and a glossy pocket need the lamp nearer to the camera.
  'Folder, A4 sheet and pen': {key: [-60, 62, 175], fill: 58},
  'Business cards and pen': {key: [-140, 62, 160]},
  // Higher still, or the handle leaves a black spot on the notebook.
  'Mug and pen': {key: [-60, 72, 185], fill: 67, softness: 100},
  // From the side the brochure cuts the mug in two with its shadow.
  'Mug and brochures': {key: [10, 50, 150], softness: 100},
  // Almost overhead: the wall of the mug throws no shadow across its own bottom.
  'Coffee and notes': {key: [-60, 84, 80], fill: 112, softness: 100},
  'Coffee set': {key: [-40, 57, 150], box: [-70, 20, 14, 260, 'strip'], lightCard: 0},
}
function libraryRig(s) {
  const [{kind}] = s.items, p = products[kind]
  if (libraryRigSkips.includes(s.name) || p?.category === 'outdoor' || kind === 'siteWide') return
  const named = Object.keys(libraryRigScenes).find(key => libraryRigScenes[key].includes(s.name))
  if (named || s.items.length > 1 && s.items.some(o => o.kind !== kind)) return named
  const listed = Object.keys(libraryRigKinds).find(key => libraryRigKinds[key].split(' ').includes(kind))
  if (listed) return listed
  if (s.items[0].glass || productFolder(kind) === 'ampoule') return 'glass'
  if (p?.device === 'laptop') return
  if (['phone', 'tablet'].includes(p?.device)) return 'screen'
  if (['garment', 'tote'].includes(p?.shape)) return 'cloth'
  if (p?.polymer) return 'soft'
  return productFolder(kind) === 'box' ? 'box' : 'print'
}
function rigLibraryScene(s, name) {
  // A box turned to the left shows its printed side to the other side, so the lamps change sides with it.
  // Straight from the front the lamp stands closer to the camera, or the print is in the shade.
  const angle = s.angle || 0, side = name === 'box' && angle < 0 ? -1 : 1
  const {key, box, rim, fill, ...rest} = {...libraryRigs[name], ...(name === 'box' && !angle && {key: [-30, 50, 200]}), ...libraryRigTurns[s.name]}
  const turn = (azimuth, mirror = side) => (angle + azimuth * mirror + 900) % 360 - 180
  // 53.3: how far to the left of the camera the lamp of the white preset stands.
  Object.assign(s, {ground: libraryGround, colorView: 'neutral', hdri: 'roomtone', iblPower: fill, iblAngle: turn(0), mapShadow: false,
    direction: turn(key[0] * side + 53.3, 1), keyHeight: key[1], power: key[2], bounce: 14, shadowFade: 85,
    sidePanel: true, panelAzimuth: turn(box[0]), panelHeight: box[1], panelWidth: box[2], panelPower: box[3], panelShape: box[4] || 'box'},
  rim && {edgePanel: true, edgeAzimuth: turn(rim[0]), edgeHeight: rim[1], edgeWidth: rim[2], edgePower: rim[3]}, rest)
}
function lightLibraryScene(s) {
  const group = libraryLightGroup(s)
  // Seen from the left, the side with the artwork turns away from the lamp. The lamp follows it.
  const follow = group === 'solid' && (s.angle || 0) <= 0 ? {power: 200, direction: s.angle ? 22 : 0} : {}
  // Glaze and lacquer beside a lamp need two thin lines to reflect. On paper and card the lines would only fill the shaded side.
  const shiny = ['solid', 'table'].includes(group) && s.items.some(o => o.kind !== 'cupLatte' && ['cup', 'bottle'].includes(productFolder(o.kind)))
  const {turn = 0, ...light} = {...libraryLights[group], ...(shiny && {hdri: 'line'}), ...follow, ...libraryLightTurns[s.name]}
  // The softboxes stand around the camera, so the light on the object is the same from any side.
  // Where the map lights the object, the lamp only throws the shadow. High up it keeps the shadow short, inside the card.
  Object.assign(s, {ground: libraryGround, power: 0, mapShadow: true, keyHeight: 58, bounce: 14, colorView: 'neutral', iblAngle: ((s.angle || 0) + turn + 540) % 360 - 180}, light)
}
function lightSeed(s) {
  const rig = libraryRig(s)
  if (rig) rigLibraryScene(s, rig)
  else lightLibraryScene(s)
}
for (const seed of [...samples, ...variants, ...sets, ...covers]) lightSeed(seed)
// The glass of the jar is not ready to be shown: no card yet, the model itself works.
hiddenViews.add(samples.find(s => s.items[0].kind === 'jarGlass'))
const shelfSamples = () => samples.filter(s => !hiddenViews.has(s))
// On a light backdrop a shadow parts the object from it, so these stand. They keep the light picked for them in the air.
for (const s of samples) {
  const kind = s.items[0].kind, p = products[kind]
  if (['ampoule', 'phone', 'tablet'].includes(productFolder(kind)) || ['tote', 'garment'].includes(p?.shape) || p?.stand === 'wall' ||
    ['posterA2', 'sheetA4', 'flyerDL', 'card90'].includes(kind)) s.floating = false
}
// The lowest point of these is a little off the zero of their model: round soles, feet, hems. A soap bar lay half a unit under the table.
// The library puts that point on the floor. The camera of a lying one follows it, so the frame stays the same.
const librarySoles = {
  watch46:.00948, capSnapback:.00511, aBoard:.00285, bagCoffee:.00075, pouchFlat:.00066, budsCase:-.00179, packPouch:-.00121,
  sweatshirt:-.00245, hoodie:-.00217, phone18Pro:-.00047, phone17:-.00048, phonePixel11:-.00047, tabletAir:-.00029, tabletPro13:-.00025,
}
const libraryLying = { soapBar:[-.52313, .0501], gummy:[-.42193, .0374], lollipop:[-1.0947, .1535] }
// Two leaning things of the sets: [set, number of the thing, lowest point].
for (const [name, i, low] of [['Mug and brochures', 6, .00539], ['Pouch, cup and mug', 6, -.00073]])
  sets.find(s => s.name === name).items[i].y -= low
const seated = new Set() // a set and its cover share the things
for (const s of [...samples, ...variants, ...sets, ...covers]) if (!s.floating) for (const o of s.items) {
  const [low, pan] = libraryLying[o.kind] || [o.pitch || o.roll || Math.abs(o.y) > .0011 ? 0 : librarySoles[o.kind] || 0]
  if (low && !seated.has(o)) o.y = +(o.y - low * o.height).toFixed(5)
  seated.add(o)
  if (pan) s.py += pan
}
// Glass vessels of the library stand filled: how full and the color.
const libraryLiquids = {
  ampoule: [78, '#ff9a9f'], ampouleSatin: [78, '#ffc470'], dropperHeavy: [75, '#f0962e'], dropperRound: [75, '#a5d8ff'],
  cupGlass: [72, '#ffffff'], mugGlass: [75, '#eb9a3c'],
  bordeaux: [88, '#ff9a80'], flaskStrainer: [80, '#e39a55'], officina: [88, '#f5a03a'], steinie: [88, '#ffffff'],
}
for (const seed of [...samples, ...variants, ...sets, ...covers]) for (const o of seed.items) {
  const [liquidLevel, liquidColor] = libraryLiquids[o.kind] || []
  if (liquidLevel && takesLiquid(o)) Object.assign(o, {liquid: true, liquidLevel, liquidColor})
}
// Only templates and their built-in arrangements are authored here. Never run on load/restore of a saved case.
for(const scene of [...samples,...variants,...sets,...covers])for(const o of scene.items){
  startFinePaper(o)
  // Alone it also shows the edge of a thick sheet. In a set the cards lie at heights measured for the usual one,
  // and they are small there: the full grain would read as noise.
  if(businessCards.includes(o.kind))Object.assign(o,cardPaper,scene.items.length===1?{paper:.8}:{normalMap:90})
  raiseInk(o)
  // A clear glaze: the softbox stands in it as a sharp window.
  if(o.kind==='mugClassic')o.gloss=100
  const p=products[o.kind]
  if(!p)continue
  if(['book','folder','box','badge','sign','tote','garment','device'].includes(p.shape))o.physicalParts=1
  if(p.shape==='tote'&&!activeTextileId(o)){
    selectTextile(o,'linen') // the same physically-scaled plain weave, with a coarser canvas yarn
    Object.assign(o,p.id==='toteCanvas'?{texScale:138,texBump:73,texSheen:22}:{texScale:82,texBump:43,texSheen:21})
  }
  if(p.shape==='garment'&&!activeTextileId(o)){
    // Brushed fleece: fine enough to read as plain color from afar and as yarn up close.
    if(['hoodie','sweatshirt'].includes(p.id)){selectTextile(o,'wool');Object.assign(o,{texScale:95,texBump:120,texSheen:10})}
    else selectTextile(o,p.textile)
  }
}
let category = 0, folder = '', landing = true, allCases = false, myCases = false, myDrafts = false, compactLibrary = false
const emptyLibraryDemo = copy(projects[0])
const isFrameDraft = p => p?.kind === 'draft'
const standalone = () => temporary?.owner === project || isFrameDraft(project)
const idleScene = () => {
  project = projects.find(p => p.frames.length) || projects[0] || copy(emptyLibraryDemo)
  cur = project.last || project.frames[0] || emptyLibraryDemo.frames[0]
}

// An empty workspace opens with three materials at their best. A click opens exactly the scene on the tile.
const featured = [
  ['ampoule', () => tr('materialLibrary.glass'), {}, {zoom:.76}],
  ['can', () => tr('app.metal'), {color:'#d9dde3', logo:mogupBlack, metal:100, gloss:88}, {zoom:.74, angle:0, elev:12}],
  ['phone18Pro', () => builtInName('Satin'), {cap:'#ff8a4c'}, {zoom:.8, angle:158, elev:6}],
].map(([kind, label, item, view, light]) => {
  const s = copy(samples.find(s => s.items[0].kind === kind))
  Object.assign(s, {w:1500, h:1000, px:0, py:0, bg:6, floating:true}, view)
  lightSeed(s)
  Object.assign(s, {floating:false}, light)
  Object.assign(s.items[0], item)
  setMaterialColor(s.items[0], 'cap', s.items[0].cap)
  return {s, label}
})
// Two rows on Home: everyday print first, then packaging, merch and screens.
const popularKinds = ['card90','flyerDL','sheetA4','folderPFI','box','cup',
  'toteCotton','teeClassic','badgeEvent','posterA2','packPouch','phone17']

function productGrid(action) {
  return (
    '<div class="products">' +
    shelfSamples()
      .map((s) =>
        btn(
          action + ':' + s.items[0].kind,
          '<img alt="" src="' + thumb(s) + '"><span>' + tileName(builtInName(s.name)) + '</span>',
          'product',
        ),
      )
      .join('') +
    '</div>'
  )
}
function frameCount(count) {
  return tr('flow.frameCount',{count})
}
function libraryMenuLabel() {
  return compactLibrary ? tr('flow.expandMenu') : tr('flow.collapseMenu')
}
function libraryQuery() {
  return $('#librarySearch')?.value.trim().toLowerCase() || ''
}
// A size is one word however it is typed: 90 × 60, 90x60 or 90 x 60. \u0445 is the x of a Russian keyboard.
const joinSizes = text => text.replace(/(\d)\s*[x×\u0445](?=\s*\d|\s*$)\s*/g, '$1×')
function matchesMockup(scene, query) {
  const terms = [scene.name, builtInName(scene.name)]
  for (const {kind} of scene.items) {
    const spec = products[kind], group = folders[productFolder(kind)]
    terms.push(kinds[kind], kindName(kind), group, builtInName(group), ...(spec?.aliases || []), spec?.ref, spec?.measured)
  }
  const text = joinSizes(terms.join(' ').toLowerCase())
  return joinSizes(query).split(/\s+/).every(word => searchTerms(word).some(term => text.includes(term)))
}
// A draft is named like its tile, so the words that find the tile find it too.
// A project is found by the name on the screen and by the English one it is stored under.
const projectFound = (p, query) => [p.name, projectName(p)].some(name => joinSizes(name.toLowerCase()).includes(joinSizes(query))) ||
  (isFrameDraft(p) && !!p.frames[0] && standardName(p.frames[0].s) && matchesMockup(p.frames[0].s, query))
function noMatches() {
  return '<div class="noMatches" role="status">' + icon('Search', 28) +
    '<h2>' + tr('app.noMatches') + '</h2>' +
    btn('clearSearch', tr('flow.clearSearch'), 'outline') + '</div>'
}
function projectShelf(root) {
  if (!landing || brief) chat.classList.remove('intro')
  if (brief) return caseView(root)
  const query = libraryQuery()
  const jobs = []
  const visible = (s) => !category || category === s.category ||
    (category === 4 && s.items.some(o => o.kind==='cup' || products[o.kind]?.category==='drink')) ||
    s.items.some(o => samples.some(v => v.items[0].kind === o.kind && v.category === category))
  const includes = (s, kind) => s.items.some(o => productFolder(o.kind)===kind)
  const cards = (data, key, ids) => data.map((s, i) => {
    if ((ids && !ids.includes(i)) || hiddenViews.has(s)) return ''
    if (query ? !matchesMockup(s, query) : folder ? !includes(s, folder) : !visible(s)) return ''
    return btn(key + ':' + i, shelfImage(jobs,s) + '<span>' + tileName(builtInName(s.name)) + '</span>', 'product',
      builtInName(s.name) === s.name ? '' : s.name)
  }).join('')
  const kits = !!kitPage && !query
  const folderCards = landing || kits || myCases || myDrafts || query ? '' : Object.entries(folders).map(([kind, name]) => {
    const sample = folderSample(kind)
    if (!sample || !visible(sample)) return ''
    const count = shelfSamples().filter(s => includes(s, kind)).length + variants.filter(s => !hiddenViews.has(s) && includes(s, kind)).length + sets.filter(s => includes(s, kind)).length
    return btn('folder:' + kind, shelfImage(jobs,sample) +
      '<span>' + icon('FolderOpen', 15) + builtInName(name) + '</span><small>' + count + '</small>',
      'folderCard' + (folder === kind ? ' on' : ''))
  }).join('')
  const entries = projects.map((p,i)=>({p,i})).reverse().sort((a,b)=>(b.p.opened || 0)-(a.p.opened || 0))
  const drafts = entries.filter(({p})=>isFrameDraft(p)), cases = entries.filter(({p})=>!isFrameDraft(p))
  const demoOnly = cases.length===1 && cases[0].p.brand && !cases[0].p.opened
  function tile({p,i}) {
    const frame=p.last || p.frames[0]
    return '<div class="recentCase">'+btn('project:'+i, (frame ? shelfImage(jobs,frame.s) : icon('FolderOpen',32))+
      '<span class="spread"><span class="clip">'+esc(projectName(p))+'</span><small>'+frameCount(p.frames.length)+'</small></span>',
      'product projectRow',tr('flow.continue')+' · '+projectName(p))+p.frames.map((f,j)=>shootStatus(f)?
        btn('projectShoot:'+i+':'+j,icon('Sparkles',14)+'<span class="clip">'+esc(shownFrameName(f.s))+'</span><span role="status">'+shootBadge(f)+'</span>','projectShoot'):'').join('')+'</div>'
  }
  function home() {
    // On Home, a saved case is a project, never a standalone frame or the untouched demo.
    const owned = cases.filter(({p}) => !(p.brand && !p.kind && !p.opened))
    const link = (action, label) => btn(action, esc(label) + icon('ChevronRight', 14), 'muted')
    const heading = (title, action, label) => spread('<h2>' + esc(title) + '</h2>', link(action, label))
    const saved = owned.length ? '<section class="homeLead">' +
      heading(tr('app.cases'), 'myCases', tr('library.viewAllCases')) +
      libraryPresentation.caseCover(owned[0], jobs) +
      (owned.length > 1 ? '<div class="caseLinks homeOtherCases">' + owned.slice(1,4).map(tile).join('') + '</div>' : '') +
      '</section>' : ''
    const popular = popularKinds.map(kind => {
      const i = samples.findIndex(s => s.items[0].kind === kind)
      return btn('start:' + i, shelfImage(jobs, samples[i]) + '<span>'+tileName(builtInName(samples[i].name))+'</span>', 'product', samples[i].name)
    })
    // On a fresh workspace three materials take the place of the cases.
    const materials = owned.length ? '' : '<section class="homeCollection">' +
      heading(tr('app.materials'), 'category:0', categoryName(0)) +
      '<div class="recent">' + featured.map(({s, label}, i) => btn('featured:' + i, shelfImage(jobs, s) +
        '<span class="spread"><span class="clip">' + esc(builtInName(s.name)) + '</span><small>' + label() + '</small></span>',
        'product', s.name)).join('') + '</div></section>'
    return '<div class="homeCases">' + (saved || materials) +
      '<section class="homePopular">' + heading(tr('flow.popularMockups'), 'category:0', categoryName(0)) +
      '<div class="recent">' + popular.join('') + '</div></section></div>'
  }
  function results() {
    const draftResults=drafts.filter(({p})=>projectFound(p, query)).map(tile).join('')
    const found = cases.filter(({p})=>projectFound(p, query)).map(tile).join('')
    const single = cards(samples,'start') + cards(variants,'mockup')
    const groups = cards(covers,'set')
    if (!found && !draftResults && !single && !groups) return noMatches()
    const section = (name, cls, content) => content ? '<h2>'+name+'</h2><div class="'+cls+'">'+content+'</div>' : ''
    return section(tr('library.drafts'),'caseLinks',draftResults) + section(tr('app.cases'), 'caseLinks', found) +
      section(tr('flow.mockups'), 'products singles', single) +
      section(categoryName(1), 'products collection', groups)
  }
  const setsGrid = landing || kits || myCases || myDrafts || query ? '' : category < 2 ? compositions(cards, 'set') : cards(covers, 'set')
  const singles = !kits && !myCases && !myDrafts && !query && category > 1 ? cards(samples, 'start') + (folder ? cards(variants, 'mockup') : '') : ''
  const nav=(action,image,label,on)=>btn(action,icon(image)+'<span>'+label+'</span>',on?'on':'',label)
  function draftRow(draft,index=0) {
    const suffix=index ? ':'+index : ''
    const name=draft.name.trim() || tr('app.newCase')
    return '<div class="draftRow row">' +
      btn('resumeCase'+suffix, icon('Pencil',16)+'<span class="clip">'+tr('flow.continue')+
        '<small class="clip">'+tr('flow.draft')+' · '+esc(name)+'</small></span>', '', tr('flow.continueDraft')+' · '+name) +
      ico('discardCase'+suffix, 'Trash2', tr('flow.deleteDraft')) + '</div>'
  }
  function savedCases() {
    const saved=!demoOnly && cases.length ? '<div class="caseLinks">'+cases.map(tile).join('')+'</div>' : ''
    return spread('<h1>'+tr('app.cases')+'</h1>') +
      (saved || '<p>'+tr('flow.noCasesYet')+'</p>')
  }
  swapHTML(root,
    '<div class="library'+(compactLibrary?' compact':'')+'"><div class="filters">' +
    nav('projects','Home',tr('flow.home'), landing && !myCases && !myDrafts && !query) +
    nav('myDrafts','Pencil',tr('library.drafts'), myDrafts && !query) +
    nav('myCases','FolderOpen',tr('app.cases'), myCases && !query) +
    nav('brandKits','SwatchBook',tr('brandImport.brandKits'), kits) +
    (landing && caseDrafts.length ? draftRow(caseDrafts[0]) : '') +
    '<h3>'+tr('flow.library')+'</h3>' +
    categories.map(([name,image],i)=>nav('category:'+i,image,categoryName(i),!query && !landing && !kits && !myCases && !myDrafts && category===i)).join('') +
    settingsEntry() + '</div><div class="shelf'+(query?' searchResults':landing?' landing':'')+'">' +
    (query ? results() : kits ? brandKitsPage() : myDrafts ? spread('<h1>'+tr('library.drafts')+'</h1>')+
       (drafts.length ? '<div class="caseLinks">'+drafts.map(tile).join('')+'</div>' : '<p>'+tr('library.savedDraftFramesWillAppearHere')+'</p>')+
       (caseDrafts.length ? '<h2>'+tr('library.caseSetups')+'</h2>'+caseDrafts.map(draftRow).join('') : '') : myCases ? savedCases() : landing ? home() :
      spread('<h1>' + categoryName(category) + '</h1>', findMore()) +
    (!folderCards ? '' : '<div class="folderCards">' + folderCards + '</div>') +
    (singles ? '<h2>' + (folder ? builtInName(folders[folder]) : tr('flow.mockups')) + '</h2><div class="products singles">' + singles + '</div>' : '') +
    (setsGrid ? (category === 1 ? '' : '<h2>'+tr('flow.compositions')+'</h2>') +
      (category < 2 ? setsGrid : '<div class="products collection">' + setsGrid + '</div>') : ''))+'</div></div>')
  libraryGroups.mount(root)
  if (kits) mountKits(root)
  showBrandJobs()
  loadShelf(root, jobs)
}
try {
  document.documentElement.dataset.theme =
    localStorage.getItem('mockk-theme') ||
    (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark')
} catch {}
function toggleTheme() {
  const theme = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light'
  document.documentElement.dataset.theme = theme
  try {
    localStorage.setItem('mockk-theme', theme)
  } catch {}
  head()
}

// One device workspace per origin. Chat and pending provider requests are transient.
let dirty = false,
  db,
  revision = 0,
  recordMark, // savedBy of the record this window opened or wrote last; older records have none
  saveTimer,
  writing = false, studioWrite = null,
  savedImages = 0,
  savedPapers = 0,
  failure = '',
  saveError = '', // why saving failed: an error name, 'copy' or 'restore'
  studioLoaded = false // whether this window started from the saved projects
function saveLabel() {
  if (failure) return failure
  if (temporary?.owner === project && page !== 'projects') return tr('library.unsavedFrame')
  if (brief?.editing) return tr('flow.changesNotApplied')
  if (brief) return failure || (dirty ? tr('flow.saving') : caseChanged() ? tr('flow.draftSaved') : tr('app.newCase'))
  return failure || (dirty ? tr('flow.saving') : '')
}
const saveTitle = () => failure ? tr('recovery.notSaved') : temporary ? tr('library.saveFrame') : tr('app.autosavedOnThisDevice')
function showSave() {
  const node = $('#saveState'), button = node?.closest('button')
  const kitStatus = document.querySelector('#kitSaveStatus')
  if (kitStatus) kitStatus.textContent = failure ? failure + tr('flow.doNotCloseTheWindow') : (dirty || writing ? tr('brandImport.savingTheBrandKit') : tr('flow.brandKitSaved'))
  if (node) {
    node.textContent = saveLabel()
    node.classList.toggle('failure', !!failure)
    button.title = button.ariaLabel = saveTitle()
  }
  saveWarning()
}
// Ends the running save as a failed one.
let dropWrite
// The saves that failed. One of them can be in the database all the same: the answer was lost with the connection.
const unsureWrites = new Set()
function connectStudio(connection) {
  db = connection
  // The browser can drop an open database, for example when its files disappear.
  db.onclose = () => {
    failure = tr('flow.notSaved')
    saveError = 'closed'
    // A save that began at this very moment may get no answer at all.
    if (writing) dropWrite()
    else showSave()
  }
}
// A transient IndexedDB startup failure must not disable saving for the whole
// session. Retry only the read-only phase; never replay migrations or writes.
async function readStudioSnapshot() {
  const read = req => new Promise((ok, fail) => {
    req.onsuccess = () => ok(req.result)
    req.onerror = () => fail(req.error)
  })
  for (let attempt=0; ; attempt++) {
    let connection
    try {
      const req = indexedDB.open('mockk-studio', 1)
      req.onupgradeneeded = () => req.result.createObjectStore('studio')
      connection = await read(req)
      const values = await read(connection.transaction('studio').objectStore('studio').getAll())
      if (failure && studioLoaded && unreadFiles.size) await relinkFiles(values.find(v=>v.projects))
      return {connection, values}
    } catch (error) {
      connection?.close()
      if (attempt >= 2 || !['AbortError','UnknownError','InvalidStateError','NotReadableError'].includes(error?.name)) throw error
      await new Promise(resolve => setTimeout(resolve, 150 * (attempt+1)))
    }
  }
}
// A file from the database is only a link to it: after the connection closes the file can't be read,
// and a save with it fails as a whole. So the window works with copies in memory.
const unreadFiles = new Set()
function filePlaces(record) {
  const places = [], seen = new Set()
  const find = value => {
    if (!value || typeof value !== 'object' || seen.has(value)) return
    seen.add(value)
    if (!Array.isArray(value) && Object.getPrototypeOf(value) !== Object.prototype) return
    for (const key of Object.keys(value))
      if (value[key] instanceof Blob) places.push([value,key])
      else find(value[key])
  }
  find(record)
  return places
}
const pause = ms => new Promise(resolve => setTimeout(resolve, ms))
// Reading a lost file as a whole may never end, its first byte usually gives the error at once.
const firstByte = file => Promise.race([file.slice(0, 1).arrayBuffer(), pause(3000)])
// The error of a file that can't be read twice in a row: an antivirus can hold a file for a moment. A slow file has none.
const fileError = file => firstByte(file).catch(() => pause(1000).then(() => firstByte(file))).then(() => '', error => error.name)
const lostFile = file => new File([], file.name || '', {type:file.type})
function replaceFile(holder, key, file) {
  if (!file.size && holder[key].size && key === 'pdf' && 'title' in holder) holder.notice = tr('brandImport.couldNotReadThePdf')
  holder[key] = file
}
async function fileCopy(file, limit) {
  const bytes = await Promise.race([file.arrayBuffer(), pause(limit)]), {name,type,lastModified} = file
  if (!bytes) throw Error('slow')
  return file instanceof File ? new File([bytes], name, {type,lastModified}) : new Blob([bytes], {type})
}
async function filesInMemory(record) {
  const copies = new Map(), end = performance.now() + 10000
  for (const [holder,key] of filePlaces(record)) {
    const file = holder[key]
    if (!copies.has(file)) {
      const left = () => end - performance.now(), error = left() > 0 ? await fileError(file) : 'slow'
      // No such file any more: Chromium would save an empty one under its old size. A busy or slow one stays a link.
      const copy = error === 'NotFoundError' ? lostFile(file) : !error && await fileCopy(file, left()).catch(() => null)
      if (!copy) unreadFiles.add(file)
      copies.set(file, copy || file)
    }
    replaceFile(holder, key, copies.get(file))
  }
}
// A file that was not copied at the start is replaced with the same one from the new connection, however slow it is.
// Only a lost one keeps just its name: the rest of the work must be saved.
async function relinkFiles(saved) {
  const same = (a,b) => ['name','size','type','lastModified'].every(key=>a[key] === b[key])
  const fresh = filePlaces(saved).map(([holder,key])=>holder[key]), links = new Map()
  for (const file of unreadFiles) {
    const found = fresh.find(f=>same(f,file))
    links.set(file, !found || await fileError(found) ? lostFile(file) : found)
  }
  // The record has shallow copies of drafts, projects and frames: look into the originals too.
  for (const [holder,key] of filePlaces([brief, caseDrafts, projects, studioRecord()])) {
    const link = links.get(holder[key])
    if (link) replaceFile(holder, key, link)
  }
  for (const link of links.values()) if (link.size) unreadFiles.add(link)
}
async function restoreStudio() {
  let snapshot
  try {
    snapshot = await readStudioSnapshot()
    const {values} = snapshot
    await filesInMemory(values.find(v=>v.projects))
    for (const value of values) {
      if (typeof value === 'number') continue
      if (value.projects) {
        userStyles.push(...(value.userStyles || []))
        for (const p of value.designs || []) addDesign(readDesign(p,p.id))
        projects.splice(0, projects.length, ...value.projects)
        restoreChatDrafts(value.chatDrafts)
        for (const p of projects) {
          keepOldShadow(p)
          p.last = p.frames[p.last]
          for (const f of p.frames) {
            upgradeFoliage(f.s)
            for (const version of f.history) {
              upgradeFoliage(version.s)
              if (version.shoot?.source) upgradeFoliage(version.shoot.source)
            }
            f.undo = []
            f.redo = []
          }
        }
        idleScene()
        revision = value.revision
        recordMark = value.savedBy
        caseDrafts.push(...[value.draft, ...(value.olderDrafts || [])].filter(Boolean))
        for (const draft of caseDrafts) {
          if (draft.picked) draft.picked=restorePicks(draft.picked)
          if (draft.logo && typeof draft.logo!=='string') {
            const c=surface(draft.logo.width,draft.logo.height)
            c.drawImage(draft.logo,0,0)
            draft.logoUrl=c.canvas.toDataURL()
          }
        }
        brandKits=value.brandKits || []
        kitDraft=value.kitDraft || null
        if(value.pendingKit) { brandKits.push(value.pendingKit); markDirty() }
      } else if (typeof value.id === 'number') {
        customImages.set(value.id, value.img)
        bgNames[value.id] = value.name
      } else {
        value.img.filename = value.name
        uploads.set(value.id, value.img)
      }
    }
    savedImages = uploads.size
    savedPapers = customImages.size
    for (const p of projects) {
      if (p.logoLibraryMigrated) continue
      const img=uploads.get(p.mark)
      if (img) saveLogoToLibrary(img,img.filename || english('flow.logo'),p.name || img.filename || english('flow.logo'),p.mark)
      p.logoLibraryMigrated=true
      markDirty()
    }
    connectStudio(snapshot.connection)
    studioLoaded = true
  } catch (error) {
    snapshot?.connection.close()
    db = null // Unknown/unreadable records: never overwrite them with the demo.
    saveError = snapshot ? 'restore' : error?.name
    failure = snapshot
      ? tr('flow.restoreSavedDataFailed')
      : tr('flow.savingIsUnavailable')
    // Stage and error category only: no project contents, paths or asset IDs.
    const category = ['AbortError','UnknownError','InvalidStateError','SecurityError','QuotaExceededError','DataError','TypeError'].includes(error?.name) ? error.name : 'Error'
    console.warn('Mogup storage:', snapshot ? 'restore' : 'read', category)
  }
}
function markDirty() {
  libraryGroups.dirtyUndo()
  saveLater()
}
// Saves without an edit: the undo of a group action stays.
function saveLater() {
  dirty = true
  showSave()
  clearTimeout(saveTimer)
  saveTimer = setTimeout(saveStudio, 350)
}
// What the main record keeps of this window.
function studioRecord(list = projects) {
  const data = list.map((p) => ({
    ...p,
    lightShadow: true,
    last: p.frames.indexOf(p.last),
    frames: p.frames.map(({ undo, redo, rendering, ...f }) => f),
  }))
  // Keep the newest draft in the original slot for existing installations.
  const pending=brief && !brief.editing && caseChanged() ? [brief,...caseDrafts] : caseDrafts
  const [draft=null,...olderDrafts]=pending.map(d=>({...d,previews:new Map(),logoUrl:null}))
  return { revision: revision + 1, projects: data, designs, userStyles, chatDrafts:savedChatDrafts(), draft, olderDrafts, brandKits, kitDraft }
}
function saveStudio() {
  if (!dirty || writing || !db) return
  if (drag || gesture || angleDrag) return saveLater()
  writing = true
  const a = uploads.size,
    b = customImages.size,
    savedBy = crypto.randomUUID()
  let tx, settle
  const result = studioWrite = new Promise(resolve => { settle = resolve })
  try {
    tx = db.transaction('studio', 'readwrite')
    const store = tx.objectStore('studio')
    // Only the record tells whether another copy has saved: the number kept apart can be wrong or just the same.
    const check = store.get('projects')
    const anotherCopy = () => {
      failure = tr('flow.anotherCopyIsOpen')
      saveError = 'copy'
      tx.abort()
    }
    const write = () => {
      try {
        for (const [id, img] of [...uploads].slice(savedImages, a))
          store.put({ id, img, name: img.filename }, id)
        for (const [id, img] of [...customImages].slice(savedPapers, b))
          store.put({ id, img, name: bgNames[id] }, id)
        store.put({...studioRecord(), savedBy}, 'projects')
        store.put(revision + 1, 'revision')
      } catch (error) {
        failure = tr('flow.notSaved')
        saveError = error?.name
        tx.abort()
      }
    }
    check.onsuccess = () => {
      const saved = check.result
      if (saved ? saved.revision === revision && saved.savedBy === recordMark : !revision) return write()
      if (saved?.revision !== revision + 1 || !unsureWrites.has(saved.savedBy)) return anotherCopy()
      revision++
      recordMark = saved.savedBy
      // Another copy that adds its work to this record keeps the mark: it must not count twice.
      unsureWrites.clear()
      write()
    }
    const queued = saveTimer
    const ended = () => studioWrite !== result || !writing
    tx.oncomplete = () => {
      if (ended()) return
      unsureWrites.clear()
      revision++
      recordMark = savedBy
      writing = false
      failure = ''
      savedImages = a
      savedPapers = b
      dirty = queued !== saveTimer
      showSave()
      if (dirty) saveLater()
      settle(true)
    }
    tx.onabort = dropWrite = () => {
      if (ended()) return
      unsureWrites.add(savedBy)
      writing = false
      if (tx.error || !failure) saveError = tx.error?.name || 'write'
      failure ||= tr('flow.notSaved')
      showSave()
      settle(false)
    }
  } catch (error) {
    writing = false
    saveError = error?.name
    failure = tr('flow.notSaved')
    showSave()
    settle(false)
  }
  return result
}
async function flushStudio() {
  while (dirty || writing) {
    if (!await (writing ? studioWrite : saveStudio())) return false
  }
  return !!db && !failure
}
document.addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.code === 'KeyS') {
    e.preventDefault()
    if (temporary && !dlg.open) return temporaryDialog(false)
    saveStudio()
  }
})
function caseChanged() {
  if (!brief) return false
  if (brief.brandKit || brief.newAssets?.length || brief.styleDraft?.title || brief.styleDraft?.refs.length) return true
  if (['heading','body'].some(r => (brief.fonts?.[r] || '') !== (brief.editing && project.fonts?.[r] || ''))) return true
  if (brief.photoStyle !== (brief.editing ? project.photoStyle : undefined)) return true
  if (brief.refs.map(r=>r.id).join() !== (brief.editing ? (project.refs || []).map(r=>r.id).join() : '')) return true
  if (!brief.editing) return !!(brief.name.trim() || brief.image || brief.colors.length || brief.picked.size)
  return brief.name !== project.name || (brief.logo || undefined) !== project.mark ||
    brief.colors.join() !== (project.colors || []).join()
}
window.addEventListener('beforeunload', (e) => {
  if (activeExports || finalRunning || temporaryToSave() || temporary?.owner?.frames.some(f=>f.rendering) || window.chatDraftBusy?.() || dirty || writing || (brief?.editing && caseChanged()) || projects.some(p => p.frames.some(f => f.rendering))) {
    e.preventDefault()
    e.returnValue = true
  }
})
// Returns why Mogup must not start anew yet, or ''.
async function saveBeforeRestart() {
  if (activeExports || finalRunning) return tr('flow.waitForExportToFinish')
  if (window.chatDraftBusy?.()) return tr('agent.preparingAttachments')
  if ([...projects,...(temporary ? [temporary.owner] : [])].some(p=>p.frames.some(f=>f.rendering))) return tr('flow.waitForGenerationToFinish')
  if ([...brandReads].some(({kit})=>kitKnown(kit))) return tr('exit.brandKit')
  if (brief?.editing && caseChanged()) return tr('flow.applyTheBrandKitChanges')
  await reconnectStudio()
  if (temporaryToSave() && await keepUnsavedFrames() || !await flushStudio()) return saveCause()
  showSave()
  return ''
}
// The way on after the graphics card has stopped. Loading the page again is not enough in the desktop app: after
// a second stop Chromium refuses 3D to it for a while. The app sees this address and starts anew. Without a save nothing restarts.
let savingToRestart = false
async function saveAndRestart() {
  if (savingToRestart) return
  savingToRestart = true
  const problem = await saveBeforeRestart().catch(() => tr('recovery.writeFailed'))
  savingToRestart = false
  if (!problem) return navigator.userAgent.includes('Electron/') ? location.assign('/?restart') : location.reload()
  // An open window covers the toast.
  const place = dlg.open && document.querySelector('#export [role=status]')
  if (place) place.textContent = problem
  else toast(problem)
}
window.editorOpenedAgain = started => { if (started && studioLoaded) toast(tr('flow.editorOpenedAgain')) }
// A workspace frame has no project record until the author chooses a destination.
// Do not infer drafts from old case names, timestamps or frame counts.
let temporary = null
function comparableFrames(p) {
  const {frames,last,opened,kit, ...metadata}=p
  // kit() lazily computes a cached inventory on read; don't dirty a pristine
  // frame simply by browsing the brand panel. Explicit assets/settings remain.
  return JSON.stringify([metadata,frames.map(({undo,redo,rendering,...f})=>f)])
}
function temporaryChanged() {
  return !!temporary && (temporary.authored || temporary.original !== comparableFrames(temporary.owner))
}
// Text and files for the chat that are not sent yet are work too, and so is an image on its way, also when the frame itself is as it was opened.
function temporaryToSave() {
  return temporaryChanged() || !!temporary?.owner.frames.some(f=>{ const chat=chatSessions.get(f); return chat?.draft || chat?.media?.length || window.mogupGeneration?.runningFor(f) })
}
function openTemporaryFrame(scene, {authored=false}={}) {
  if (page!=='projects' || brief || temporary || !scene || !Array.isArray(scene.items)) return false
  const s=copy(scene); s.name=englishName(s.name)
  const f=frame(s)
  project={name:s.name, frames:[f]}
  temporary={owner:project, authored, original:''}
  $('#toast').textContent=''
  dlg.close()
  selectFrame(f)
  // Render may fill in view defaults; opening a library item is not a change.
  temporary.original=comparableFrames(project)
  return f
}
window.openTemporaryFrame=openTemporaryFrame
window.mogupDrafts={openForAgent() {
  if (page!=='projects' || brief || temporary) return false
  const s=freshScene('cup'); s.items=[]; s.name=english('app.newFrame')
  return !!openTemporaryFrame(s)
}}
// Legacy explicit project-creation entry point (also used by render fixtures).
// Only a request to create a case should call this, never a plain template visit.
function beginProject(scene) {
  if (temporary) return false
  if (brief) {if (brief.logoUrl) URL.revokeObjectURL(brief.logoUrl); brief=null}
  const s=copy(scene); s.name=englishName(s.name)
  const f=frame(s)
  project={name:s.name,kind:'case',frames:[f]}
  projects.push(project)
  $('#toast').textContent=''; dlg.close(); markDirty(); selectFrame(f)
  return f
}
// Cases that can receive an unsaved frame. The untouched demo case is not one of them.
function temporaryTargets() {
  const cases=projects.filter(p=>!isFrameDraft(p))
  return cases.length===1 && cases[0].brand && !cases[0].opened ? [] : cases
}
const framesAsDrafts = origin =>
  origin.frames.map(f=>({...origin,kind:'draft',name:f.s.name,frames:[f],last:f,opened:Date.now(),logoLibraryMigrated:true}))
// Saves the unsaved frame for the save window and for the assistant. Returns the reason when nothing was saved.
// One save at a time: a second request, such as closing the window, joins it.
let keepingFrame = null
const keepTemporaryFrame = (...choice) => keepingFrame ??= writeTemporaryFrame(...choice).finally(()=>{keepingFrame=null})
async function writeTemporaryFrame(kind,existing,name) {
  if (!db) return tr('library.storageIsUnavailableYourFrameRemainsOpen')
  const origin=project
  const created=existing ? [] : kind==='draft'
    ? framesAsDrafts(origin)
    : [{...origin,kind,name,opened:Date.now(),logoLibraryMigrated:true}]
  const dest=existing || created.find(p=>p.frames.includes(cur))
  const before=existing && {last:dest.last,opened:dest.opened}
  if(existing) {dest.frames.push(...origin.frames);dest.opened=Date.now()}
  else projects.push(...created)
  dest.last=cur
  markDirty()
  if (!await flushStudio()) {
    if(existing) {dest.frames=dest.frames.filter(f=>!origin.frames.includes(f));Object.assign(dest,before)}
    else for(const p of created) {const i=projects.indexOf(p);if(i>=0)projects.splice(i,1)}
    return tr('library.saveFailedYourFrameIsStillOpen')
  }
  temporary=null
  project=dest
}
// Without a question. Several frames stay together: as drafts they would come apart, and the next export would see only one of them.
function keepUnsavedFrames() {
  const {frames, name} = temporary.owner
  return frames.length > 1 ? keepTemporaryFrame('case', null, name) : keepTemporaryFrame('draft')
}
// Before a long job: Windows can restart while the page is busy and cannot answer. A failed save does not stop the job.
async function draftBeforeRender() {
  if (!temporaryToSave() || temporary.owner !== project) return
  if (!await keepUnsavedFrames()) head()
}
function temporaryDialog(leaving) {
  const pending=temporary
  if (!pending || pending.owner!==project) return
  modal(tr('library.saveFrameQuestion'),
    frameSaveBody(pending.owner,leaving ? '<button id="frameDiscard">'+tr('library.discardChanges')+'</button>' : ''),null)
  function leave() {
    dlg.close()
    if (leaving) { idleScene(); run('projects') } else redraw()
  }
  if ($('#frameDiscard')) $('#frameDiscard').onclick=()=>{temporary=null;leave()}
  frameSaveForm(dlg,pending,keepTemporaryFrame,leave)
}
// Where to save the unsaved frame: for the save window and for the question before Mogup closes.
function frameSaveBody(owner,more='') {
  const targetOptions=temporaryTargets().map((p,i)=>'<option value="'+i+'">'+esc(projectName(p))+'</option>').join('')
  return '<div id="frameSaveChoices" class="stack">'+
    '<button class="primary" id="frameSaveDraft">'+tr('library.saveToDrafts')+'</button>'+
    '<button class="outline" id="frameChooseCase">'+tr('library.saveToCase')+'</button>'+more+'</div>'+
    '<form id="frameSaveCase" class="stack" hidden><label>'+tr('library.case')+
    '<select id="frameCaseTarget"><option value="new">'+tr('app.newCase')+'</option>'+targetOptions+'</select></label>'+
    '<label id="frameCaseNameRow">'+tr('library.newCaseName')+
    '<input id="frameCaseName" maxlength="80" value="'+esc(owner.name)+'" required></label>'+
    '<button class="primary" type="submit">'+tr('library.saveToCase')+'</button></form>'+
    '<span role="alert" id="frameSaveError"></span>'
}
// save: returns the reason when nothing was saved. The two windows can be open one over the other.
function frameSaveForm(box,pending,save,done) {
  const targets=temporaryTargets(), at=id=>box.querySelector('#'+id)
  const form=at('frameSaveCase'), sel=at('frameCaseTarget'), input=at('frameCaseName')
  at('frameChooseCase').onclick=()=>{
    at('frameSaveChoices').hidden=true; form.hidden=false
    if (targets.length) {sel.value='0';sel.dispatchEvent(new Event('change'))}
    sel.focus()
  }
  sel.onchange=()=>{input.disabled=sel.value!=='new';at('frameCaseNameRow').hidden=input.disabled}
  let busy=false
  async function keep(kind) {
    if (busy || temporary!==pending) return
    const existing=kind==='case' && sel.value!=='new' ? targets[Number(sel.value)] : null
    if (existing && !projects.includes(existing)) return
    if (kind==='case' && !existing && !input.value.trim()) {input.focus();return}
    busy=true
    const buttons=[...box.querySelectorAll('button')];buttons.forEach(b=>b.disabled=true)
    const guard=e=>e.preventDefault()
    box.addEventListener('cancel',guard)
    const problem=await save(kind,existing,input.value.trim())
    box.removeEventListener('cancel',guard)
    buttons.forEach(b=>b.disabled=false)
    busy=false
    // The window may be gone: a brand kit had a question of its own.
    if (problem) {if(at('frameSaveError')) at('frameSaveError').textContent=problem;return}
    done()
  }
  at('frameSaveDraft').onclick=()=>keep('draft')
  form.onsubmit=e=>{e.preventDefault();keep('case')}
}
// The chat without AI understands short English requests.
const patterns = {
  web: /\b(?:web ?sites?|web ?pages?|landing(?: pages?)?|sites?)\b/,
  phone: /\b(?:(?:smart|i)?phones?|mobiles?)\b/,
  laptop: /\b(?:laptops?|macbooks?)\b/,
  tablet: /\b(?:tablets?|ipads?)\b/,
  billboard: /\b(?:billboards?|hoardings?)\b/,
  city: /\bcity ?lights?\b/,
  poster: /\b(?:posters?|playbills?)\b/,
  // The verb is far more common than the object: "a mug I can print on".
  can: /(?<!\b(?:i|you|we|they|it|he|she|that|which|who) )\bcans?\b(?! (?:i|you|we|they|it|be|not|have)\b)/,
  bottle: /\b(?:bottles?|vials?|flasks?|thermos(?:es)?)\b/,
  box: /\b(?:box(?:es)?|cartons?|packs?|packag(?:es?|ing))\b/,
  book: /\b(?:(?:note)?books?|notepads?|planners?|diar(?:y|ies))\b/,
  cup: /\b(?:mugs?|cups?)\b/,
  tag: /\b(?:key ?(?:rings?|chains?|fobs?)|tags?)\b/,
}
const promptColors = [
  [/\bred\b/, '#dc413a'],
  [/\byellow\b/, '#ffe275'],
  [/\b(?:(?:light|sky|baby|pale)[- ]blue|azure|cyan)\b/, '#95ceeb'],
  [/\bblue\b/, '#365bc7'],
  [/\bmint\b/, '#a9daca'],
  [/\bgreen\b/, '#67ad76'],
  [/\borange\b/, '#fc8846'],
  [/\bwhite\b/, '#ffffff'],
  [/\bblack\b/, '#292930'],
  [/\bpink\b/, '#f39fc2'],
  [/\b(?:lilac|lavender)\b/, '#c6b6f2'],
  [/\b(?:purple|violet)\b/, '#926bc2'],
  [/\bgr[ae]y\b/, '#aaaab0'],
  [/\bbeige\b/, '#ecd6b7'],
]
function parseColor(text) {
  const match = text.match(/#[0-9a-f]{6}/i)
  if (match) return match[0]
  text = englishRequest(text).toLowerCase()
  return promptColors.find(([name]) => name.test(text))?.[1]
}
// "Can you make a mug?" is a request, not a question. "A mockup for a mug" is a mockup of it.
function promptText(prompt) {
  const text = englishRequest(prompt).trim().toLowerCase()
  const polite = text.replace(/^(?:please )?(?:can|could|would|will) you (?:please )?(?=(?:make|create|add|build|show|give|set|change|turn|put)\b)/, '')
  return (polite === text ? text : polite.replace(/\?+$/, ''))
    .replace(/\b(mock-?ups?|frames?) for\b/g, '$1 of').replace(/[.!]+$/, '').trim()
}
function promptKinds(prompt) {
  let text = promptText(prompt)
  const exact = Object.keys({...kinds, ...retiredModels}).find(id=>id.toLowerCase()===text)
  if (exact) return [retiredModels[exact] || exact]
  // "A box for a mug" and "a mug box" name the box. "A phone case" is not in the library.
  text = text.split(/\s+for\s+/)[0]
    .replace(/\b(?:business cards?|(?:smart)?phone|iphone(?: \d+)?(?: pro)?(?: max)?|laptop|macbook|tablet|ipad|bottle|mug|cup|can|pen|card|badge|poster|book|t-?shirt|polo shirt|shirt|hoodie|sweatshirt) (?=(?:cases?|covers?|holders?|stands?|sleeves?|box(?:es)?|racks?|openers?|chargers?)\b)/g, '')
  // Compare whole words, plural or not.
  const words = s => ' ' + s.replace(/[^\p{L}\d]+/gu,' ').trim().split(' ')
    .map(word => word.length>3 ? word.replace(/(x|ss|sh|ch)es$/,'$1').replace(/([^s])s$/,'$1') : word).join(' ') + ' '
  // Glass after "in" or "made of" is the material, not a drinking glass.
  const phrase = words(text.replace(/\b(?:made (?:of|from)|out of|in|from) (?!an? |the )(?:[\w-]+ )?glass\b/g, ' '))
  const names = Object.values(products).flatMap(p=>[...new Set([p.name,...p.aliases].map(s=>words(s.toLowerCase())))].map(s=>[p.id,s]))
  const aliases = names.filter(([id,s])=>phrase.includes(s) && s!==' glass ' &&
      // "Macbook" or "iphone" belongs to several models. The common rules below choose one.
      !names.some(([other,name])=>name===s && other!==id) &&
      // "Clear glass" before another word is a material: "a clear glass bottle".
      !(s.endsWith(' glass ') && /^(?:mug|cup|bottle|box|vial|case|panel|jar)\b/.test(phrase.slice(phrase.indexOf(s)+s.length))))
    .sort((a,b)=>b[1].length-a[1].length)
  const parts = text.split(aliases.some(([,s])=>s.includes(' with ')) ? /\s+(?:and|plus)\s+|\s*[+&,]\s*/ : /\s+(?:and|plus|with)\s+|\s*[+&,]\s*/)
  if (parts.length>1) return [...new Set(parts.filter(Boolean).flatMap(part=>promptKinds(part)))]
  const size=text.match(/(\d+)\s*[×x*]\s*(\d+)/)
  const businessCard=/\b(?:(?:business|visiting|name) ?|b[- ]?)cards?\b/.test(text)
  if (size) {
    const formats=Object.values(products).filter(p=>p.size && p.size[0]===+size[1] && p.size[1]===+size[2])
    if (formats.length===1) {
      const match=formats[0]
      const plain=/^(?:(?:make|create|add|me|an?|the|of|new|mock-?up|format|size) )*\d+\s*[×x*]\s*\d+(?: ?mm)?$/.test(text)
      if (plain || (match.shape==='card' && /\bcards?\b/.test(text)) ||
          (match.shape==='box' && patterns.box.test(text))) return [match.id]
    }
  }
  if (/\biphone\s*\d*\s*pro\b/.test(text)) return ['phone18Pro']
  const sheet = text.match(/(?:^|[^a-z])a([23456])(?:$|[^0-9])/)
  if (sheet && !/folder|notebook|booklet|brochure|catalog|magazine|a4 spread/.test(text)) return [sheet[1]==='2'?'posterA2':'sheetA'+sheet[1]]
  if (/\blanyards?\b|\b(?:neck|badge) (?:strap|ribbon)s?\b/.test(text) && products.lanyardHook) return ['lanyardHook']
  if (/\bbadges?\b/.test(text)) return [/vertical|portrait|participant|event|conference|120/.test(text)?'badgeEvent':'badgeClip']
  if (businessCard) {
    if (/square|65\s*[×x*]/.test(text)) return ['cardSquare']
    if (/america|\busa?\b|8(?:9|8[.,]9)\s*(?:mm\s*)?[×x*]/.test(text)) return ['cardUS']
    if (/vertical|portrait/.test(text)) return ['cardPortrait']
  }
  if (businessCard && products.card90) return [/\beuro|round/.test(text) ? 'cardEuro':'card90']
  if (/\benvelopes?\b/.test(text) && products.envelopeDL) return [products.envelopeA7 && (/\ba7\b|5 ?x ?7/.test(text) || !/\bdl\b/.test(text) && /\b(?:greeting|invitation|card)\b/.test(text)) ? 'envelopeA7' : 'envelopeDL']
  if (/\b(?:fl[iy]ers?|leaflets?|dl)\b/.test(text) && products.flyerDL) return ['flyerDL']
  if (/\bmagazines?\b/.test(text) && products.magazineA4) return [/\b(?:open(?:ed)?|unfolded|spreads?|pages)\b/.test(text) ? 'magazineOpen' : 'magazineA4']
  const pen = /\bpens?\b/.test(text)
  if (pen && /thin|slim|alumin/.test(text) && products.penEntity) return ['penEntity']
  if (aliases.length) return [aliases[0][0]]
  const cup = /\b(?:mugs?|cups?|tumblers?)\b/.test(text)
  // "Glass" is a tumbler only as the object itself, not in "a glass box" or "tempered glass".
  const glass = /\btumblers?\b/.test(text) || !Object.values(patterns).some(p=>p.test(text)) &&
    /(?<!\b(?:protective|tempered|safety|screen|window|frosted|etched|ribbed) )\bglass(?:es)?$/.test(phrase.trim().replace(/ (?:mock-?up|frame)$/,''))
  if (cup || glass) {
    const id = /take-?away|take-?out|to[- ]go|disposable|paper|latte|coffee cup/.test(text) ? 'cupLatte' :
      /enamel|camp|hik|alumin|metal/.test(text) ? 'mugCamp' :
      glass ? 'cupGlass' : /glass|clear|transparent/.test(text) ? 'mugGlass' : /ceramic|porcelain/.test(text) ? 'mugClassic' : ''
    if(products[id]) return [id]
  }
  if(pen && products.penMetal) return ['penMetal']
  if(/\bfolders?\b/.test(text) && products.folderPFI) return [/\b(?:open(?:ed)?|unfolded|pockets?)\b/.test(text)?'folderPFI':'folderClosed']
  if(/\b(?:brochure|booklet|catalog)s?\b/.test(text) && products.bookletA5) return ['bookletA5']
  if(/\b(?:totes?|shoppers?|shopping bags?)\b/.test(text) && products.toteCotton) return ['toteCotton']
  if(/\bshirts?\b/.test(text) && products.teeClassic) return ['teeClassic']
  if(/\bnote(?:book|pad)s?\b/.test(text) && products.noteWire) return ['noteWire']
  return Object.keys(patterns).filter((k) => patterns[k].test(text)).map(k => retiredModels[k] || k)
}
function clearCreation(prompt, matches) {
  const text = promptText(prompt)
  if (matches.length===1 && products[matches[0]]) {
    const p=products[matches[0]]
    const size=text.match(/(\d+)\s*[×x*]\s*(\d+)/)
    if (size) return p.size?.[0]===+size[1] && p.size[1]===+size[2] &&
      Object.values(products).filter(v=>v.size?.[0]===+size[1] && v.size[1]===+size[2]).length===1
    const rest=text.replace(/\ba([2-6])(?!\d)/g,'').replace(/\b(?:iphone\s*17|iphone\s*18\s*pro|pixel\s*11)\b/,'')
    return !/\d|\sfor\s|\sand\s|\+/.test(rest)
  }
  // Loose synonyms are confirmed first.
  if (/thermos|flask|\bbooks?\b|\bvials?\b|\btags?\b|\bcups?\b|\bpack|\bcartons?\b/.test(text)) return false
  const words = text.match(/#[\da-f]{6}|[\p{L}-]+/gu) || []
  return words.every(word =>
    /^(make|create|add|build|show|give|me|please|an?|the|of|mock-?ups?|new|frame|project|to|in|this|case|with|and|three|without|no|floor|screen|light|sky)$/.test(word) ||
    /^(matte?|gloss|shin|metal|steel|alumin|tall|high|long|low|short|wide|thick|narrow|thin|slim|float|levitat)/.test(word) ||
    parseColor(word) || matches.includes(promptKinds(word)[0])
  )
}
// "A closed folder" and "an open folder" name the angle of a new folder. Without such a word it stays partly open.
function askedFold(text) {
  if (/\b(?:half|partly|partially|slightly|ajar)\b/.test(text)) return
  const near = words => new RegExp(`\\b(?:${words})(?: [\\w-]+){0,2} folders?\\b|\\bfolders?(?: (?:that|which|is|are|fully|completely))* (?:${words})\\b`).test(text)
  return near('closed|shut|folded') ? 0 : near('open|opened|unfolded') ? 180 : undefined
}
function foldAsAsked(s, prompt) {
  const angle = askedFold(promptText(prompt))
  if (angle !== undefined) for (const o of s.items) if (isFolder(o) && !products[o.kind].start) setFold(s, o, angle)
}
function createFromPrompt(prompt, matches = promptKinds(prompt)) {
  const text = promptText(prompt)
  if (!matches.length) return false
  if (brief) {
    if (brief.editing) {
      toast(tr('flow.applyTheBrandKitChanges'))
      return false
    }
    for (const k of matches) brief.picked.add('m' + k)
    refreshCase()
    conversation(false)
    toast(tr('flow.shapeSelectedTheColorComes'))
    return true
  }
  const kind = matches[0], color = parseColor(text)
  const addFrame = page === 'board' || page === 'editor'
  const threeCans = /\b(?:three|3) cans\b/.test(text)
  function openScene(scene) {
    if (addFrame) Object.assign(scene, { w: cur.s.w, h: cur.s.h, style: project.style ?? cur.s.style })
    // An open lid or a drawer of a sketch reaches further than the thing itself.
    if (scene.items.length === 1 && designs.includes(products[kind]) && canFold(scene.items[0])) showOpening(scene)
    if (!addFrame) return openTemporaryFrame(scene,{authored:true})
    scene.items.forEach((item, index) => caseItem(item, project, frames().length + index))
    if (scene.items.length === 1 && color) setMaterialColor(scene.items[0], 'color', color)
    frames().push(frame(scene))
    selectFrame(frames().at(-1))
  }
  if (matches.length > 1 || threeCans) {
    const scene = freshScene(kind)
    scene.items = matches.map((k) => startScene(k).items[0])
    if (threeCans) scene.items = copy(sets[2].items)
    scene.name = scene.items.map((o) => kinds[o.kind]).join(' + ')
    realSizes(scene.items)
    foldAsAsked(scene, prompt)
    layout(scene, 2)
    openScene(scene)
    return true
  }
  const s = freshScene(kind),
    o = s.items[0]
  foldAsAsked(s, prompt)
  if (color) setMaterialColor(o, 'color', color)
  if (!products[kind]) o.height = /\b(?:tall|high|long)\b/.test(text) ? 1.2 : /\b(?:low|short)\b/.test(text) ? 0.75 : 1
  if (!products[kind]) o.scale = /\b(?:wide|thick)\b/.test(text) ? 1.2 : /\b(?:narrow|thin|slim)\b/.test(text) ? 0.75 : 1
  if (/\bmatte?\b/.test(text)) o.gloss = 4
  if (/gloss|shin[yi]/.test(text)) o.gloss = 84
  if (/metal|steel|alumin/.test(text)) o.metal = 85
  if (/gloss|shin[yi]|metal|steel|alumin/.test(text)) glossOverPaper(o)
  if (/(?:without (?:an? |the )?|no )floor|float|levitat/.test(text)) s.floating = true
  s.zoom /= Math.max(o.height, o.scale)
  if (!products[kind]) s.py = (o.height - 1) * 0.29
  s.name = kinds[kind] + ' · '+english('flow.custom')
  openScene(s)
  return true
}
function isSampleText(o, key) {
  const layer = o.layers[key]
  return layer?.sampleText === o[key] && !!layer?.samplePose &&
    layer.font===layer.samplePose.font && !layer.fontStyle && !layer.fontSource && !layer.sticker &&
    layer.anchor?.origin.join() === layer.samplePose.at && // sample text of a cover has its place on that side
    Object.keys(layer.samplePose).every(k => k === 'at' || layer[k] === layer.samplePose[k])
}
// With a place, only on the side of the object where that place is.
function clearSampleText(o, place) {
  for (const key of extraKeys(o)) {
    if (!isSampleText(o, key) && !isRearMark(o, key)) continue
    if (place && !sameSide(o, o.layers[key], place)) continue
    delete o[key]
    delete o.layers[key]
  }
}
// The place of the built-in mark or a sample text, for artwork that takes it over.
function samplePlace(o, layer) {
  const key = layer && layerKeys(o).find(k => o.layers[k] === layer)
  if (!key || !(isMogupMark(o[key]) || isSampleText(o, key))) return
  const [w, h] = dimensions(o, key), { x, y, angle, anchor } = layer, upright = { ...layer }
  turnLayer(o.kind, upright, 0)
  return { key, x, y, angle, anchor, w:w * upright.sx, h:h * upright.sy / layerStretch(o.kind, layer) }
}
// Artwork takes the samples off its own side. Those on the other sides stay.
function clearSample(o, place) {
  clearSampleText(o, place)
  if (isMogupMark(o.logo) && sameSide(o, o.layers.logo, place)) {
    o.logo = ''
    o.brandSlot = false
  }
  if (place.key?.startsWith('print')) {
    delete o[place.key]
    delete o.layers[place.key]
  }
}
// Whole picture inside the place, with its own proportions.
function takePlace(o, key, { x, y, angle, anchor, w, h }) {
  const layer = o.layers[key], [width, height] = dimensions(o, key), scale = Math.min(w / width, h / height)
  Object.assign(layer, { x, y, angle:0, ...(anchor && { anchor }) })
  layer.sx = scale
  layer.sy = scale * layerStretch(o.kind, layer)
  turnLayer(o.kind, layer, angle)
}
// The field is always one line. An input drops \n, so a line break is U+2028 there: it looks like a space and stays in the value.
const lineBreak = '\u2028'
const fieldText = text => String(text).replace(/\r\n?|\n/g, lineBreak)
const artworkText = text => text.replaceAll(lineBreak, '\n')
function letteringField(o, key, id, label) {
  return '<input id="' + id + '" aria-label="' + label + '" maxlength="72"' + (o.layers[key].sampleText ? ' data-lines' : '') +
    ' value="' + esc(fieldText(o[key])) + '">'
}
// Library lettering can have several lines: Enter and a paste add them, as in a text area.
document.addEventListener('keydown', e => {
  if (e.key !== 'Enter' || e.isComposing || e.metaKey || e.ctrlKey || !e.target.matches?.('input[data-lines]')) return
  e.preventDefault()
  document.execCommand('insertText', false, lineBreak)
})
const isLettering = el => !!el.matches?.('#lettering, #canvasText')
// Other words, such as a logo of two lines, keep the lines they have: what is copied from them can be put back.
const takesLines = el => isLettering(el) && ('lines' in el.dataset || (el.value + el.defaultValue).includes(lineBreak))
// A whole line copied elsewhere brings its line break along: it is not a line of the lettering.
const addLines = text => document.execCommand('insertText', false, fieldText(text.replace(/[\r\n]+$/, '')))
document.addEventListener('paste', e => {
  const text = e.clipboardData?.getData('text/plain')
  if (!takesLines(e.target) || !/[\r\n]/.test(text)) return
  e.preventDefault()
  addLines(text)
})
document.addEventListener('drop', e => {
  const el = e.target, text = e.dataTransfer?.getData('text/plain')
  if (!takesLines(el) || !/[\r\n]/.test(text)) return
  e.preventDefault()
  const at = document.caretPositionFromPoint?.(e.clientX, e.clientY)
  el.focus()
  if (at?.offsetNode === el) el.setSelectionRange(at.offset, at.offset)
  addLines(text)
})
for (const type of ['copy', 'cut']) document.addEventListener(type, e => {
  const el = e.target
  if (!isLettering(el)) return
  const text = el.value.slice(el.selectionStart, el.selectionEnd)
  if (!text.includes(lineBreak)) return
  e.preventDefault()
  e.clipboardData.setData('text/plain', artworkText(text))
  if (type === 'cut') document.execCommand('delete')
})
// A project shares the original artwork, each instance owns its transform.
function kit() {
  return (project.kit ??= [
    ...new Set(
      frames().flatMap((f) =>
        f.s.items.flatMap((o) =>
          layerKeys(o)
            .filter((k) => k !== 'art' && !isMogupMark(o[k]) && !isSampleText(o,k))
            .map((k) => o[k]),
        ),
      ),
    ),
  ])
}
function nextPrint(o) {
  o.counter ??= 0
  while (o.layers['print' + (o.counter + 1)]) o.counter++
  return 'print' + ++o.counter
}
// A new layer in its usual place on the main print.
function printLayer(o, text, point) {
  const occupied = layerKeys(o).map((k) => o.layers[k].y)
  const y =
    [560, 275, 865, 420, 720, 1020].find((y) => occupied.every((v) => Math.abs(v - y) > 126)) ?? 560
  const spec=products[o.kind]
  const initial=o.layers.logo
  const pen=spec?.shape==='pen'
  const x=pen || spec?.open ? initial.x : 0
  const scale=pen ? Math.min(initial.sx,6*1152/((spec.print[1]-spec.print[0])*(uploads.has(text)?350:135))) : 1
  const layer = { ...transform(point?.x ?? x, point?.y ?? (spec?.open ? 344 : y)), ink:o.ink,
    angle:pen?-90:0,sx:scale,sy:scale*layerStretch(o.kind,{}) }
  // Store the resolved choice in the layer so other cases and saved versions
  // keep their original typography when the brand kit changes.
  const font = brandFont(project.fonts, 'heading') || brandFont(project.fonts, 'body') || 'Inter'
  if (font && !uploads.has(text)) layer.font = font
  return layer
}
function addPrint(text, existing, point, anchor, sibling) {
  adding = false
  const o = current(),
    library = kit()
  if (text !== tr('editing.text') && !library.includes(text)) library.push(text)
  dlg.close()
  panel = 'material'
  tool = 'select'
  change(() => {
    // Without a place of its own new artwork goes to the face that is turned to the camera.
    const sample = uploads.has(text) && samplePlace(o, sibling)
    const probe = { ...o, print0: text, layers: { ...o.layers, print0: printLayer(o, text) } }
    // It is as large there as in the place of the sample.
    if (sample && !sample.anchor) takePlace(probe, 'print0', { ...sample, angle: probe.layers.print0.angle })
    let spot = !existing && (sibling || !(point || anchor)) && cameraSpot(models.find(m => m.item === o), probe, 'print0', sibling)
    // A sample on the face in view gives its place.
    if (sample?.anchor && spot?.anchor && sameFace(sample.anchor, spot.anchor)) spot = null
    if (spot?.main) sibling = anchor = undefined
    else if (spot) {
      if (uploads.has(text) && (!sibling || sample)) clearSample(o, spot)
      selected = nextPrint(o)
      o.layers[selected] = printLayer(o, text)
      o[selected] = text
      return takeSpot(o, selected, spot)
    }
    const place = !existing && uploads.has(text) && samplePlace(o, sibling)
    if (!existing && uploads.has(text) && (!sibling || place))
      clearSample(o, place || (anchor ? { anchor, x:0, y:0 } : printLayer(o, text, point)))
    if (!existing) {
      const key = nextPrint(o)
      o.layers[key] = printLayer(o, text, point)
      if (anchor) setFace(o, o.layers[key], {anchor})
      if (sibling) {
        const layer=o.layers[key]
        layer.x=sibling.x
        layer.y=anchor ? sibling.y+36 : bound(sibling.y+(sibling.y>=550?-300:300),180,972)
      }
      markFlow(o, key)
      existing = key
    }
    selected = existing
    o[existing] = text
    if (place) takePlace(o, existing, place)
  })
}
function printEditor(o, k) {
  const layer = o.layers[k]
  const files = printImage(o[k])
  const ink = printInk(o, k)
  return (
    '<div class="printEdit">' +
    (k === 'art'
      ? ''
      : files
        ? '<img alt="" ' + (isMogupMark(o[k]) ? 'style="padding:9px;background:' + (isWhiteMark(o[k]) ? '#303135' : '#f5f6f7') + '" ' : '') + 'src="' +
          assetThumb(o[k]) +
          '">' +
          btn('replaceArtwork', icon('ImagePlus', 16) + tr('editing.replace'), 'outline') +
          btn('replaceFromKit', icon('SwatchBook', 16) + tr('editing.fromBrandKit'), 'outline')
        : letteringField(o, k, 'lettering', tr('flow.artworkText')) +
          fontField(o, k) +
          '<label class="row color"><input aria-label="'+tr('editing.textColor')+'" type="color" id="textInk" value="' +
          ink +
          '">' +
          hexField(ink, tr('editing.textColor')) +
          '</label>' +
          palette(project.colors?.length ? project.colors : inks, ink, 'ink')) +
    row(
      btn('resetLayer:' + k, icon('RotateCcw', 14) + tr('flow.reset')),
      btn('remove:' + k, icon('Trash2', 14) + tr('hdri.delete'), 'muted'),
    ) +
    '</div>'
  )
}
const artUrls = new Map()
function assetThumb(id) {
  if (!artUrls.has(id)) {
    const img = printImage(id),
      k = Math.min(256 / img.width, 140 / img.height)
    const c = surface(Math.max(1, Math.round(k * img.width)), Math.max(1, Math.round(k * img.height)))
    c.drawImage(img, 0, 0, c.canvas.width, c.canvas.height)
    artUrls.set(id, c.canvas.toDataURL())
  }
  return artUrls.get(id)
}
function printOptions(o) {
  return (
    '<div class="printEdit">' +
    row(
      btn('write', icon('Type', 15) + tr('editing.text'), 'outline'),
      btn('upload', icon('ImageUpload', 15) + tr('flow.image'), 'outline'),
    ) +
    '<button type="button" class="outline artworkOpen">'+tr('flow.createArtwork')+'</button>' +
    (project.brand && !o.art ? btn('land', tr('flow.landscapeIllustration'), 'outline') : '') +
    '</div>'
  )
}
function kitArtworkPicker(){
  const owner=cur,target=current()
  const text=kit().filter(v=>typeof v==='string' && v && !uploads.has(v) && v[0]!=='\u0000')
  pickBrandArtwork((target.displayName || kindName(target.kind))+' '+(obj+1),getId=>{
    if(cur!==owner || current()!==target || target.hidden) return toast(tr('inspector.theObjectChangedSelectItAgain'))
    const id=getId();if(id)addPrint(id)
  },text)
}
// Same place and size, another picture from a brand kit.
function replaceFromKit() {
  const owner=cur, target=current(), layer=selected
  pickBrandArtwork(tr('brandImport.replaceImage'),getId=>{
    if(cur!==owner || current()!==target || selected!==layer || !target.layers[layer]) return toast(tr('inspector.theObjectChangedSelectItAgain'))
    const id=getId()
    if(!id)return
    dlg.close()
    change(()=>{target[layer]=id; if(layer==='logo'){clearSampleText(target);target.brandSlot=false}})
  })
}
function printAction(key, val) {
  const o = current()
  if(key==='kitPicker')return kitArtworkPicker()
  if (key === 'layers') {
    adding = !adding
    if ($('main').classList.contains('full')) $('main').classList.remove('full')
    panel = 'material'
    selected = null
    inspector()
    draw()
    $('.printEdit')?.scrollIntoView({ block: 'nearest' })
    return
  }
  if (key === 'land') {
    dlg.close()
    adding = false
    selected = 'art'
    panel = 'material'
    tool = 'select'
    return change(() => (o.art = true))
  }
  if (key === 'kit') return addPrint(kit()[+val])
  if (key === 'upload') {
    $('#upload').dataset.role = 'logo:' + (val || '')
    return $('#upload').click()
  }
  if (key === 'write') {
    addPrint(tr('editing.text'))
    ;($('#canvasText') || $('#lettering')).select()
    return
  }
  if (key === 'edit') {
    selectLayer(val)
    $('#lettering')?.select()
    return
  }
  if (key === 'ink')
    return change(() => (o.layers[selected].color = (project.colors?.length ? project.colors : inks)[+val]))
  if (key === 'resetLayer')
    return change(() => {
      bringToFront(o.layers[val])
      const layer = Object.assign(o.layers[val], freshLayers()[val] || transform(0, 560))
      if (val !== 'art') layer.sy *= layerStretch(o.kind, layer)
    })
  if (key === 'remove') {
    selected = null
    return change(() => {
      if (val === 'logo') o.brandSlot = false
      if (val.startsWith('print')) {
        delete o.layers[val]
        delete o[val]
      } else o[val] = val === 'art' ? false : ''
    })
  }
}
document.addEventListener('input', (e) => {
  const el = e.target
  if (!['textInk', 'lettering'].includes(el.id)) return
  const o = current(),
    t = o.layers[selected]
  if (!t) return
  if (!el.dataset.editing) {
    record()
    el.dataset.editing = 'yes'
  }
  markDirty()
  if (el.id === 'textInk') t.color = el.value
  if (el.id === 'lettering') {
    setLettering(o, selected, artworkText(el.value || el.defaultValue))
    $('.chosen .layer span').textContent = artworkText(el.value)
    showFontNote()
  }
  motionDraw()
})
document.addEventListener('change', (e) => {
  const el = e.target
  if (!el.dataset.editing) return
  delete el.dataset.editing
  if (el.id === 'lettering') {
    const text = artworkText(el.value).trim()
    if (!text) {
      el.value = el.defaultValue
      setLettering(current(), selected, artworkText(el.value))
      $('.chosen .layer span').textContent = artworkText(el.value)
    } else {
      if (selected === 'logo' && el.value !== el.defaultValue) current().brandSlot = false
      if (!kit().includes(text)) kit().push(text)
    }
    el.defaultValue = el.value
    markDirty()
  }
  updateFramePreview()
})
// Screen sizes in mm of replaced models whose screen had other proportions than the new one.
const replacedScreens = { phoneCompact:[58.44,103.94] }
// Screen colors the library gave phoneCompact. Any other color was chosen by a person.
const replacedScreenColors = ['#f8f8f8', '#ffadd0', '#ffc389']
// Layers are measured in screen heights, a picture in screen widths. Keep the layers in place over the picture.
// The caller changes the kind first, so an item gets here only once.
function fitReplacedScreen(o, [w, h]) {
  const [, width, height] = formats[o.kind]
  const old = h / w, now = height / width, k = old / now
  const img = !o.pdf && pageImage(o), tall = img ? img.height / img.width : 0
  // Distance from the top of the screen to the top of the picture, in screen widths.
  const top = screen => (screen - tall) * (tall > screen ? (o.scroll || 0) / 100 : .5)
  const shift = (top(now) - top(old)) / now * 1152
  const fit = l => ({ ...l, x:l.x * k, y:l.y * k + shift, sx:l.sx * k, sy:l.sy * k })
  o.layers = Object.fromEntries(Object.entries(o.layers).map(([key, l]) => [key, l.sticker || l.anchor ? l :
    { ...fit(l), ...(l.samplePose && { samplePose:fit(l.samplePose) }) }]))
  if (img && tall >= old - .002 && tall < now - .002 && replacedScreenColors.includes(o.color) && opaqueImage(img)) o.color = '#000000'
}
function opaqueImage(img) {
  const c = surface(32, 32)
  c.drawImage(img, 0, 0, 32, 32)
  return c.getImageData(0, 0, 32, 32).data.every((v, i) => i % 4 < 3 || v > 250)
}
// A project saved before the lighter shadow opens with the shadow it was made with. New frames in it get the new one.
// The demo case nobody opened is ours, not the user's.
function keepOldShadow(p) {
  if (p.lightShadow) return
  p.lightShadow = true
  if (p.brand && !p.kind && !p.opened) return
  for (const f of p.frames)
    for (const s of [f.s, ...f.history.flatMap(v => [v.s, v.shoot?.source])]) if (s) s.oldShadow = true
}
// Old projects could combine a background shadow and an independent overlay.
function upgradeFoliage(s) {
  upgradeShootKey(s)
  // Pictures are read after the projects, so only the key tells whether this one is up to date.
  const upToDate = s.treatment?.key === shootKey(s)
  // Scenes saved with a model that got a neutral id or a newer version.
  if (s.items?.some(o => Object.hasOwn(renamedModels, o.kind))) {
    for (const o of s.items) if (Object.hasOwn(renamedModels, o.kind)) {
      const before = replacedScreens[o.kind]
      o.kind = renamedModels[o.kind]
      if (before) fitReplacedScreen(o, before)
    }
    if (upToDate) s.treatment.key = shootKey(s)
  }
  if (!('leaves' in s || 'leafModes' in s)) return
  // Keep the original shadow behind the products until the user replaces it.
  if (s.leaves) s.oldLeaves = true
  delete s.leaves
  delete s.leafModes
  if (s.original) delete s.original.leaves
  if (upToDate) s.treatment.key = shootKey(s)
}
const effects = {
  leaves: ['Leaf shadow', '#182415', 36, 'multiply'],
  flare: ['Flare', '#fff8ed', 72, 'screen'],
  light: ['Light beam', '#fff6df', 60, 'screen'],
  blinds: ['Blinds', '#272330', 38, 'multiply'],
  shade: ['Shade', '#252939', 52, 'multiply'],
}
function effectName(layer) {
  return builtInName(layer.source ? 'Image' : effects[layer.effect]?.[0] || 'Gradient')
}
function effectLayer(effect) {
  const [, tint, opacity, blend] = effects[effect]
  return {effect, tint, opacity, blend}
}
// The tiles show the frame under each standard effect, so the settings of the chosen effect do not change them.
let effectTiles = { stamp: '', urls: {}, last: {} }
function effectTile(s, key) {
  // The files of a font, a finish or an environment can arrive after the first picture.
  const stampNow = () => JSON.stringify([fontLoads, !!catalogPack, !!studioMaps[environmentId(s)], {...s, overlay:null}])
  const stamp = stampNow()
  // The tiles of the same frame before the edit stay until the new ones are ready.
  if (effectTiles.stamp !== stamp || effectTiles.frame !== cur)
    effectTiles = { stamp, frame: cur, urls: {}, last: effectTiles.frame === cur ? {...effectTiles.last, ...effectTiles.urls} : {} }
  const { urls, last } = effectTiles
  return smallPicture('effect-' + key, urls[key] || last[key], !urls[key] && (() => {
    const url = preview({...s, oldLeaves:key !== 'leaves' && s.oldLeaves, overlay:effectLayer(key)})
    if (stampNow() === effectTiles.stamp) effectTiles.urls[key] = url
    return url
  }))
}
function overlayPanel(s) {
  const layer = s.overlay
  return (
    section(
      title(tr('flow.overlays'), layer ? row(
        ico('showOverlay', layer.hidden ? 'EyeOff' : 'Eye', layer.hidden ? tr('flow.showOverlay') : tr('flow.hideOverlay')),
        ico('clearOverlay', 'Trash2', tr('flow.deleteOverlay'))) : ''),
      s.oldLeaves ? btn('clearOldLeaves', icon('X', 14) + tr('flow.removeLeafShadow'), 'outline') : '',
      '<div class="effectGrid">' + Object.entries(effects).map(([key, [name]]) =>
        btn('effect:' + key, effectTile(s, key) + builtInName(name),
          'product' + (layer?.effect === key ? ' on' : ''))).join('') +
        btn('overlayFile', '<i>' + icon('ImagePlus', 20) + '</i>'+tr('flow.yourFile')+'', 'product uploadEffect') + '</div>',
    ) +
    (!layer
      ? ''
      : section(
          title(effectName(layer), layer.hidden ? '<small>'+tr('flow.hidden')+'</small>' : ''),
          layer.source
            ? '<small class="wrap">' + esc(uploads.get(layer.source).filename) + '</small>'
            : '<label class="row color"><input aria-label="'+tr('flow.effectColor')+'" type="color" data-target="overlay" data-bind="tint" value="' +
                layer.tint +
                '">' +
                hexField(layer.tint, tr('flow.effectColor')) +
                '</label>',
          amount('opacity', tr('flow.opacity'), 0, 100, '%', 'overlay'),
          amount('angle', tr('editing.rotation'), -180, 180, '°', 'overlay'),
          '<select id="blend" aria-label="'+tr('flow.blendMode')+'">' +
            Object.entries({
              'source-over': tr('flow.normal'),
              multiply: tr('flow.multiply'),
              screen: tr('surfaces.screen'),
              overlay: tr('flow.overlay'),
            })
              .map(
                ([k, n]) =>
                  '<option value="' +
                  k +
                  '" ' +
                  (k === layer.blend ? 'selected' : '') +
                  '>' +
                  n +
                  '</option>',
              )
              .join('') +
            '</select>',

        ))
  )
}
function overlayAction(k, v) {
  if (k === 'overlayFile') {
    $('#upload').dataset.role = 'overlay'
    return $('#upload').click()
  }
  change((s) => {
    if (k === 'clearOldLeaves') delete s.oldLeaves
    if (k === 'effect' && Object.hasOwn(effects, v)) {
      if (v === 'leaves') delete s.oldLeaves
      s.overlay = effectLayer(v)
    }
    if (k === 'showOverlay') s.overlay.hidden = !s.overlay.hidden
    if (k === 'clearOverlay') delete s.overlay
    if (k === 'blend') s.overlay.blend = v
  })
}
document.addEventListener('change', (e) => {
  if (e.target.id === 'blend') overlayAction('blend', e.target.value)
})
// A case shares the source artwork. Every placed copy keeps its own transform.
let brief = null, brandKits = []
const caseDrafts = []
function startCase(editing = false) {
  brief = {
    origin: page,
    previews: new Map(),
    photoStyle: editing ? project.photoStyle : undefined,
    refs: editing ? [...(project.refs || [])] : [],
    name: editing ? project.name : '',
    editing,
    logo: editing ? project.mark : null,
    knownMarks: editing ? caseBrandIds(project) : null,
    colors: editing ? [...(project.colors || [])] : [],
    fonts: editing ? {...(project.fonts || {})} : {},
    colorSources: editing ? [...(project.colors || [])] : [],
    picked: new Set(),
    suggested: [],
  }
  if (editing && brief.logo) {
    brief.image = uploads.get(brief.logo)
    brief.suggested = imageColors(brief.image)
  }
  page = 'projects'
  window.dispatchEvent(new Event('mogup-frame-visit'))
  redraw()
}
// Thumbnail rendering shares the camera with the editor. Work only while the
// owning shelf is visible and give input a chance between expensive models.
let shelfObserver, shelfFrame, shelfWait, warmTimer
// The shaders of the shelves are built in the background, begun once Home is drawn and the hand rests: on Windows
// they take seconds. One at a time, so that a click gets in between. Only the shaders matter, so these are the objects
// quickest to build: a creamJar takes a second. The second name is the mockup whose light asks for its own shader.
const warmUp = [['glassPanel'], ['keyHeart', 'creamJar', true], ['keyHeart', 'keyHeart', true], ['plasticCard'], ['envelopeDL'], ['signRound'], ['flaskStrainer']]
function warmShaders(wait = 600) {
  clearTimeout(warmTimer)
  if (warmUp.length) warmTimer = setTimeout(() => {
    warmTimer = 0
    if (page !== 'projects' || dlg.open) return
    const [kind, light = kind, polymer] = warmUp.shift(), sample = k => samples.find(s => s.items[0].kind === k)
    const item = structuredClone(sample(kind)?.items[0]), s = sample(light)
    if (polymer && item) choosePolymer(item)
    if (item && s) render.attempt(() => paint({ ...s, items: [item] }, document.createElement('canvas'), 480, false, false, true))
    warmShaders(100)
  }, wait)
}
for (const type of ['pointermove', 'pointerdown', 'wheel', 'keydown'])
  addEventListener(type, () => { if (warmTimer) warmShaders() }, { capture: true, passive: true })
function loadShelf(root, jobs) {
  shelfObserver?.disconnect()
  cancelAnimationFrame(shelfFrame)
  clearTimeout(shelfWait)
  clearTimeout(warmTimer)
  shelfFrame = warmTimer = 0
  const queue = new Set(), failed = new Set(), waiting = new Map()
  const shelf = root.querySelector('.shelf')
  function resume() {
    if (shelfObserver === observer && !shelfFrame && queue.size) shelfFrame = requestAnimationFrame(next)
  }
  function next() {
    shelfFrame = 0
    if (!shelf.isConnected || page !== 'projects') return
    // Software rendering can block interaction with the dialog covering the shelf.
    if (dlg.open) return dlg.addEventListener('close', resume, {once:true})
    if (!queue.size) return
    // A card whose shaders are still being built lets the others go first. It keeps its place on the shelf.
    const image = [...queue].find(i => !waiting.has(i) || waiting.get(i)())
    if (!image) {
      shelfWait = setTimeout(resume, 60)
      return
    }
    queue.delete(image)
    try {
      const picture = jobs[image.dataset.preview](image)
      if (typeof picture === 'function') {
        waiting.set(image, picture)
        queue.add(image)
      } else {
        image.src = picture
        observer.unobserve(image)
      }
    } catch (error) {
      console.error(error)
      // One more try after the other cards, then the card stays plain.
      if (failed.has(image)) {
        observer.unobserve(image)
        image.removeAttribute('data-preview')
      } else {
        failed.add(image)
        queue.add(image)
      }
    }
    if (queue.size) shelfFrame = requestAnimationFrame(next)
    else warmShaders()
  }
  const observer = shelfObserver = new IntersectionObserver(entries => {
    if (shelfObserver !== observer) return
    for (const {target,isIntersecting} of entries) {
      if (isIntersecting) queue.add(target)
      else queue.delete(target)
    }
    resume()
  }, {root:shelf,rootMargin:'140px'})
  for (const img of shelf.querySelectorAll('[data-preview]')) observer.observe(img)
}
function shelfImage(jobs, scene, large = false) {
  const cached = keptThumb(scene)
  if (large && cached?.large) return '<img alt="" src="'+cached.src+'">'
  // A picture of another size stands in until the one for this place is ready.
  const shown = !large && (cached?.src || Object.values(cached?.sizes || {}).at(-1))
  return '<img alt=""'+(shown ? ' src="'+shown+'"' : '')+' data-preview="'+(jobs.push(place=>thumb(scene, large, place))-1)+'">'
}
function paletteChanges() {
  const changes = new Map()
  for (const [i, old] of (brief.colorSources || []).entries()) {
    const next = brief.colors[i]
    if (old && next && old !== next) changes.set(old, next)
  }
  return changes
}
// The brand of a case is the same board as the page of a brand kit: what it is made of is seen at once.
function caseBrandPage(picture, changes) {
  const { name, logo, image, colors, suggested } = brief
  const mark = brief.logoUrl || logo
  const type = (role, label) => {
    const wanted = brief.fonts?.[role] || '', available = wanted && brandFont(brief.fonts, role)
    return '<div class="kitTile kitType"><b style="font-family:' + kitFace(available || wanted) + '">Aa</b><label>' + label +
      '<select data-brand-font="' + role + '">' +
      (available ? '' : '<option selected value="' + esc(wanted) + '">' + (wanted ? esc(wanted) + ' → Inter' : tr('brandImport.notDetected')) + '</option>') +
      printFonts.map(f => '<option' + (f === available ? ' selected' : '') + '>' + f + '</option>').join('') + '</select></label></div>'
  }
  const face = logo && typeof logo === 'string' ? { uploadId: logo } : { img: logo }
  return '<div class="case caseBrand"><div class="shelf"><div class="spread kitHead"><div class="row">' +
    ico('cancelCase', 'ArrowLeft', brief.origin === 'board' ? tr('flow.backToFrames') : tr('flow.backToEditor')) +
    '<h1>' + tr('app.projectBrand') + '</h1><input id="caseName" maxlength="48" aria-label="' + tr('hdri.name') + '" placeholder="' + tr('flow.myBrand') + '" value="' + esc(name) + '"></div>' +
    '<div class="row">' + settingsEntry() + btn('finishCase', tr('flow.applyToCase'), 'primary') + '</div></div>' +
    '<div class="brandSetup">' +
    (brandKits.length ? '<div class="row brandKitRow"><small>' + tr('brandImport.brandKits') + '</small>' +
      brandKits.map((kit, i) => btn('openKit:' + i, '<span class="clip">' + esc(kit.title) + '</span>', 'outline')).join('') + '</div>' : '') +
    '<div class="kitBoard">' +
    (logo
      ? '<div class="kitTile kitLogo' + kitTone(face) + '"><span class="kitLabel">' + tr('flow.logo') + '</span><img alt="" src="' + (typeof logo === 'string' ? assetThumb(logo) : brief.logoUrl) + '">' +
        '<span class="kitTools">' + btn('caseFile:logo', icon('ImagePlus', 16) + tr('editing.replace')) + ico('clearLogo', 'X', tr('flow.removeTheSharedLogoFrom')) + '</span></div>'
      : btn('caseFile:logo', icon('ImageUpload', 24) + '<strong>' + tr('flow.uploadLogo') + '</strong>', 'kitDrop kitLogo')) +
    '<div class="kitTile kitPalette">' +
    colors.map((c, i) => '<div style="--swatch:' + esc(c) + '"><label><input type="color" data-color-index="' + i + '" aria-label="' + tr('flow.edit2', { c }) + '" value="' + esc(c) + '">' + hexField(c, tr('flow.edit2', { c })) + '</label>' +
      ico('removeColor:' + i, 'X', tr('flow.remove', { c })) + '</div>').join('') +
    '<label class="kitAddColor" title="' + tr('flow.addACustomColor') + '">' + icon('Plus', 18) + (colors.length ? '' : '<span>' + tr('flow.brandColors') + '</span>') +
    '<input id="manualColor" type="color" data-adds-color aria-label="' + tr('flow.addACustomColor') + '" value="#3075f4"></label></div>' +
    type('heading', tr('brandImport.headingFont')) + type('body', tr('brandImport.bodyFont')) +
    brandAssetTiles(brief) +
    (image
      ? '<div class="kitTile kitItem kitSampler"><canvas id="picker" title="' + tr('flow.pickAColorFromThe') + '" aria-label="' + tr('flow.pickAColorFromThe2') + '"></canvas>' +
        palette(suggested, null, 'sample') + '<span class="kitTools">' + ico('caseFile:palette', 'ImagePlus', tr('flow.pickFromImage')) + '</span></div>'
      : btn('caseFile:palette', icon('Pipette', 24) + '<strong>' + tr('flow.pickFromImage') + '</strong>', 'kitDrop')) +
    btn('brandImport', icon('Upload', 24) + '<strong>' + tr('flow.fromPdfOrWebsite') + '</strong><small>' + tr('brandImport.dropAPdfOrImages') + '</small>', 'kitDrop') +
    '</div>' + referenceStrip(brief) +
    '<input type="file" id="brandFile" accept="image/png,image/webp,image/jpeg,image/svg+xml,.svg" hidden></div>' +
    '<h2>' + tr('flow.caseFrames') + '</h2><p class="note">' +
    (!logo && project.mark ? tr('flow.theSharedLogoWillDisappear') : tr('flow.theSharedLogoWillBe')) +
    ' ' + tr('flow.replacingAColorUpdatesThe') + '</p><div class="products singles">' +
    frames().map((f, i) => '<div class="product">' +
      picture('f' + i, f.s, [mark, ...colors, brief.brandKit && JSON.stringify(brief.fonts)].join(','), brief.brandKit ? () => setupPreview(f, i) : (changes.size || (logo || undefined) !== project.mark) && (mark => {
        const s = copy(f.s)
        if ((logo || undefined) !== project.mark) replaceMark(s, f.history[0].s, project.mark, mark)
        for (const o of s.items) if (!isDevice(o) && changes.has(o.color)) o.color = changes.get(o.color)
        return s
      })) + '<span>' + esc(shownFrameName(f.s)) + '</span></div>').join('') +
    '</div></div></div>'
}
function caseView(root, review = !!root.querySelector('.reviewPicks.on')) {
  const changes = paletteChanges(), query = libraryQuery()
  const { name, editing, logo, image, colors, suggested, picked, previews } = brief
  const setupScroll = root.querySelector('.brandSetup')?.scrollTop || 0
  review = review && !query && !editing && picked.size > 0
  const queue = []
  const mark = brief.logoUrl || logo
  function picture(id, base, stamp, render) {
    if (!render) return shelfImage(queue,base)
    const cached = previews.get(id)
    if (cached?.stamp === stamp) return '<img alt="" src="' + cached.src + '">'
    previews.delete(id)
    queue.push(() => {
      // Temporary draft images must never be persisted as uploads.
      if (brief.logoUrl) uploads.set(mark, logo)
      try {
        const src = thumb(render(mark))
        previews.set(id, { stamp, src })
        return src
      } finally {
        if (brief.logoUrl) uploads.delete(mark)
      }
    })
    return '<img alt="" data-preview="' + (queue.length-1) + '">'
  }
  const selection = [...picked]
  function card(v, id) {
    const index = selection.indexOf(id), on = index >= 0
    const stamp = [mark, ...v.items.map((_, j) => colors[(index + j) % colors.length])].join(',')
    return btn(
      'pickScene:' + id,
      picture(id, v, stamp, on && (mark => caseScene(id, { mark, colors }, index))) +
        '<span>' + tileName(builtInName(v.name)) + '</span>' + (on ? '<b>' + icon('Check', 14) + '</b>' : ''),
      'product' + (on ? ' on' : ''),
    ).replace('<button', '<button aria-pressed="' + on + '"')
  }
  const cards = (data, key, ids) => data.map((v, i) => {
    if ((ids && !ids.includes(i)) || hiddenViews.has(v) || (query && !matchesMockup(v, query))) return ''
    return card(v, key === 's' ? 'm'+v.items[0].kind : key+i)
  }).join('')
  const singles = editing ? '' : review ? selection.map(id => card(caseTemplate(id), id)).join('') : cards(samples, 's')
  const groups = editing || review ? '' : compositions(cards, 'c')
  const views = !editing && !review && (brief.moreScenes || query) ? cards(variants, 'v') : ''
  root.innerHTML = editing ? caseBrandPage(picture, changes) :
    '<div class="case"><div class="brandSetup">' +
    btn('cancelCase', icon('ArrowLeft', 15) + tr('flow.backToLibrary'), 'muted') +
    '<h1>' + tr('app.newCase') + '</h1><label>'+tr('hdri.name')+'<input id="caseName" maxlength="48" placeholder="'+tr('flow.myBrand')+'" value="' +
    esc(name) +
    '"></label>' +
    btn('brandImport',icon('Upload',15)+tr('flow.fromPdfOrWebsite'),'outline') + brandKits.map((kit,i)=>btn('openKit:'+i,'<span class="clip">'+esc(kit.title)+'</span>','outline')).join('') + brandAssets(brief) +
    (brief.fonts?.heading || brief.fonts?.body ? title(tr('flow.fonts')) + ['heading','body'].map(role => {
      const name = brief.fonts[role]
      if (!name) return ''
      const available = brandFont(brief.fonts, role)
      return '<label>' + (role==='heading'?tr('flow.headings'):tr('flow.bodyText')) + '<select data-brand-font="'+role+'">' +
        (available ? '' : '<option selected value="'+esc(name)+'">'+esc(name)+' → Inter</option>') +
        printFonts.map(f=>'<option'+(f===available?' selected':'')+'>'+f+'</option>').join('')+'</select></label>'
    }).join('') : '') +
    title(
      tr('flow.logo'),
      logo ? ico('clearLogo', 'X', tr('flow.removeTheSharedLogoFrom')) : '',
    ) +
    btn(
      'caseFile:logo',
      (logo
        ? '<img alt="" src="' + (typeof logo === 'string' ? assetThumb(logo) : brief.logoUrl) + '">'
        : icon('ImageUpload', 16)) + (logo ? tr('editing.replace') : tr('flow.uploadLogo')),
      'outline logoFile',
    ) +
    title(
      tr('flow.brandColors'),
      '<label class="addColor">' +
        icon('Plus', 15) +
        ' '+tr('editing.color')+'<input id="manualColor" type="color" data-adds-color aria-label="'+tr('flow.addACustomColor')+'" value="#3075f4"></label>',
    ) +
    (colors.length
      ? '<div class="colorList">' +
        colors
          .map((c,i)=>'<div class="kitSwatch"><label><input type="color" data-color-index="'+i+'" aria-label="'+tr('flow.edit2',{c})+'" value="'+c+'">'+hexField(c,tr('flow.edit2',{c}))+'</label>'+ico('removeColor:'+i,'X',tr('flow.remove',{c}))+'</div>')
          .join('') +
        '</div>'
      : '') +
    btn('caseFile:palette', icon('Pipette', 15) + tr('flow.pickFromImage'), 'outline') +
    (image
      ? '<small>'+tr('flow.pickAColorFromThe')+'</small><canvas id="picker" aria-label="'+tr('flow.pickAColorFromThe2')+'"></canvas>' +
        palette(suggested, null, 'sample')
      : '') +
    referenceStrip(brief) +
    '<input type="file" id="brandFile" accept="image/png,image/webp,image/jpeg,image/svg+xml,.svg" hidden>' + settingsEntry() + '</div>' +
    '<div class="shelf"><div class="spread"><h2>' +
    (review ? tr('flow.selectedMockups') : tr('flow.chooseMockups')) +
    '</h2><div class="row">' +
    (!picked.size ? '' : btn('reviewPicks',
      review ? icon('ArrowLeft', 15) + tr('flow.allMockups') : icon('Check', 15) + tr('flow.selected')+' · ' + picked.size,
      'outline reviewPicks' + (review ? ' on' : ''))) +
    btn('finishCase', tr('flow.createCase'), 'primary', '', !picked.size) +
    '</div></div>' +
    (singles ? '<div class="products singles">' + singles + '</div>' : '') +
    (groups ? '<h2>'+tr('flow.compositions')+'</h2>' + groups : '') +
    (query || review ? '' : btn('moreScenes', icon(brief.moreScenes ? 'ChevronDown' : 'ChevronRight') +
      tr('flow.otherViews')+' · ' + variants.filter(v => !hiddenViews.has(v)).length, 'moreScenes')) +
    (views ? '<div class="products singles">' + views + '</div>' : '') +
    (!singles && !groups && !views ? noMatches() : '') +
    '</div></div>'
  loadShelf(root, queue)
  $('.brandSetup').scrollTop = setupScroll
  $('#caseName').oninput = e => {brief.name=e.target.value;if(!brief.editing)markDirty()}
  for (const el of root.querySelectorAll('[data-brand-font]')) el.onchange=()=>{brief.fonts[el.dataset.brandFont]=el.value;if(!brief.editing)markDirty()}
  $('#brandFile').onchange = readBrand
  $('#manualColor').onchange = (e) => addBrandColor(e.target.value)
  if (image) {
    const canvas = $('#picker'),
      k = Math.min(640 / image.width, 380 / image.height)
    canvas.width = Math.max(1, Math.round(image.width * k))
    canvas.height = Math.max(1, Math.round(image.height * k))
    const c = canvas.getContext('2d', { willReadFrequently: true })
    c.drawImage(image, 0, 0, canvas.width, canvas.height)
    canvas.onclick = (e) => {
      const r = canvas.getBoundingClientRect()
      const pixel = c.getImageData(
        ((e.clientX - r.x) * canvas.width) / r.width,
        ((e.clientY - r.y) * canvas.height) / r.height,
        1,
        1,
      ).data
      if (pixel[3] < 24) return toast(tr('flow.theBackgroundIsTransparentHere'))
      addBrandColor(hexRGB(...pixel))
    }
  }
}
function refreshCase() {
  if(!brief.editing) markDirty()
  const focused = document.activeElement?.dataset.do
  const b = $('.shelf').scrollTop
  caseView($('#overview'))
  $('.shelf').scrollTop = b
  if (focused?.startsWith('pickScene:')) $('[data-do="' + focused + '"]')?.focus({ preventScroll: true })
}
function addBrandColor(c) {
  if (!brief.colors.includes(c)) brief.colors.push(c)
  refreshCase()
}
const hexRGB = (r, g, b) => '#' + [r, g, b].map((n) => Math.round(n).toString(16).padStart(2, '0')).join('')
function imageColors(img) {
  const scale = Math.min(1, 180 / Math.max(img.width, img.height))
  const c = surface(Math.max(1, Math.round(img.width * scale)), Math.max(1, Math.round(img.height * scale)))
  c.drawImage(img, 0, 0, c.canvas.width, c.canvas.height)
  const data = c.getImageData(0, 0, c.canvas.width, c.canvas.height).data
  const groups = new Map()
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 128) continue
    const r = data[i],
      g = data[i + 1],
      b = data[i + 2],
      key = (r >> 5) * 64 + (g >> 5) * 8 + (b >> 5)
    const bin = groups.get(key) || [0, 0, 0, 0]
    bin[0] += r
    bin[1] += g
    bin[2] += b
    bin[3]++
    groups.set(key, bin)
  }
  const colors = []
  for (const [r, g, b, n] of [...groups.values()].sort((a, b) => b[3] - a[3])) {
    const rgb = [r / n, g / n, b / n]
    if (colors.every((c) => Math.hypot(...rgb.map((x, i) => x - c[i])) > 44)) colors.push(rgb)
    if (colors.length === 7) break
  }
  return colors.map((rgb) => hexRGB(...rgb))
}
async function readBrand(e) {
  const file = e.target.files[0],
    owner = brief
  if (!file) return
  try {
    const format = await importFormat(file)
    if (file.size > 12e6 || !['JPEG', 'PNG', 'WebP', 'SVG'].includes(format)) return toast(tr('flow.chooseALogoFile'))
    const img = await decodeArtwork(file, format)
    if (owner !== brief) {
      img.close()
      return
    }
    if (e.target.dataset.role === 'logo') {
      img.filename = file.name
      brief.logo = saveLogoToLibrary(img,file.name,brief.name.trim() || file.name,null,brandKits.find(kit=>kit.entries?.some(e=>e.uploadId && e.uploadId===brief.logo)))
      markDirty()
      if (brief.logoUrl) URL.revokeObjectURL(brief.logoUrl)
      brief.logoUrl = null
    }
    brief.image = img
    brief.suggested = imageColors(img)
    refreshCase()
    $('#picker').scrollIntoView({ block: 'nearest' })
  } catch {
    toast(tr('app.couldNotReadTheImage'))
  }
}
function caseItem(o, p, index) {
  if (!p.colors?.length && !p.mark) return o
  o.art = false
  o.caption = ''
  if (swissSymbols.has(o.logo)) {
    const width = Math.min(2048 / printScale(o.kind), 1152)
    const size = width * .48 / dimensions(o,'logo')[0]
    const place = {x:0, y:576}, spec = products[o.kind]
    if (spec?.open) {
      // The middle of an open folder is its fold. Stand above the pocket, on the half where the sample keeps
      // its own mark: in a set the sheet covers the other one.
      const unit = 1152 / spec.size[1]
      place.x = Math.sign(o.layers.logo.x) * (spec.size[0] + spec.spine) / 2 * unit
      place.y = (spec.size[1] - spec.pocket) / 2 * unit
    }
    Object.assign(o.layers.logo,{...place, sx:size, sy:size * layerStretch(o.kind, {})})
  }
  o.logo = p.mark || ''
  for (const k of extraKeys(o)) {
    if (p.mark && isRearMark(o, k)) {
      o[k] = p.mark
      continue
    }
    delete o[k]
    delete o.layers[k]
  }
  delete o.pages
  if (isDevice(o)) o.color = '#f8f8f8'
  else if (p.colors?.length) o.color = p.colors[index % p.colors.length]
  if (p.mark && !products[o.kind]) o.layers.logo.y = 535
  return o
}
function caseTemplate(id) {
  if (id[0] === 'm') return samples.find(v => v.items[0].kind === id.slice(1))
  return { s:samples, c:sets, v:variants }[id[0]][+id.slice(1)]
}
function caseScene(id, data, index) {
  const s = copy(caseTemplate(id))
  s.name = englishName(s.name)
  s.items.forEach((o, j) => caseItem(o, data, index + j))
  return s
}
function replaceMark(s, original, old, mark) {
  let changed = false
  // A copied frame may already contain individual artwork alongside the template logo.
  const template = project.brand ? 'mori' : original.items.find(
    o => o.logo && o.brandSlot !== false && legacyMarks.has(o.logo),
  )?.logo
  for (const o of s.items) {
    if (!old && (o.brandSlot === false || (o.logo && !isMogupMark(o.logo) && o.logo !== template) || pageImage(o))) continue
    const keys = old ? layerKeys(o).filter((k) => o[k] === old) : [...extraKeys(o).filter(k => isRearMark(o, k)), 'logo']
    for (const key of keys) {
      if (!o[key] && key === 'logo' && !o.brandSlot) o.layers.logo.y = 535
      if (o.pages && !o.pages.some(id => uploads.has(id))) delete o.pages
      if (key === 'logo') clearSampleText(o)
      if (isMogupMark(o[key]) && isDevice(o)) o.color = '#f8f8f8'
      o[key] = mark || ''
      if (key === 'logo') o.brandSlot = true
      changed = true
    }
  }
  return changed
}
function finishCase() {
  const { editing, logo, name, colors, picked } = brief
  const data = { name: name.trim() || english('app.newCase'), colors, fonts:brief.fonts, refs: brief.refs, photoStyle:brief.photoStyle, logoLibraryMigrated:true }
  // A kit goes on the frames the same way as with "Apply brand kit".
  if (brief.brandKit) return libraryGroups.applyKit(brief.brandKit, project, {
    page:brief.origin, brand:setupBrand(), fields:{name:data.name, refs:data.refs, photoStyle:data.photoStyle},
  })
  let updated = 0
  const imported =(brief.newAssets || []).map(entry => storeBrandImage(entry.img, entry.name))
  const active = brief.newAssets?.findIndex(entry=>entry.img===logo) ?? -1
  if (active>=0) data.mark = imported[active]
  else if (logo) {
    data.mark = typeof logo === 'string' ? logo : '\u0000asset' + uploads.size
    if (typeof logo !== 'string') uploads.set(data.mark, logo)
  }
  if (editing) {
    const old = project.mark
    const changes=paletteChanges()
    if (old !== data.mark || changes.size) {
      if (old !== data.mark) {
        project.kit = kit().filter(id => id !== old && id !== data.mark)
        if (data.mark) project.kit.unshift(data.mark)
      }
      for (const f of frames()) {
        const previous = { s: copy(f.s), picked: f.picked, selected: f.selected }
        let changed=old!==data.mark && replaceMark(f.s, f.history[0].s, old, data.mark)
        // A logo that is new to the case also takes the prints made with the earlier brand. Choosing another variant does not.
        if (data.mark && !brief.knownMarks.has(data.mark)) for (const o of f.s.items) if (!pageImage(o)) for (const key of layerKeys(o)) {
          if (o[key]===data.mark || !(brief.knownMarks.has(o[key]) || (isMogupMark(o[key]) && (key!=='logo' || o.brandSlot!==false)))) continue
          if (key==='logo') { clearSampleText(o); o.brandSlot=true }
          o[key]=data.mark
          changed=true
        }
        for (const o of f.s.items) {
          if (!isDevice(o) && changes.has(o.color)) {
            o.color=changes.get(o.color)
            changed=true
          }
        }
        // The background is a tone of the main color, so it follows the palette, not one color of it.
        if (changes.size && colors.length && f.s.kitGround?.now===f.s.ground) {
          const ground=f.s.ground
          kitGround(f.s,kitRoles(colors),frames().indexOf(f),f.history[0]?.s,!!project.brand)
          changed ||= f.s.ground!==ground
        }
        if (changed) {
          updated++
          f.undo.push(previous)
          if (f.undo.length > 60) f.undo.shift()
          f.redo = []
          f.picked = -1
          thumbnails.delete(f.s)
        }
      }
    }
    project.mark = data.mark
    Object.assign(project, data)
  } else {
    const cases = [...picked].map((id, i) => {
      const s = caseScene(id, data, i)
      const cached = brief.previews.get(id)
      if (cached) thumbnails.set(s, { src: cached.src, large: false })
      return frame(s)
    })
    project = { ...data, kind:'case', frames: cases, opened:Date.now() }
    projects.push(project)
    const brand = caseBrandName(project), plain = {set:(o,k,v)=>{o[k]=v}}
    nameFrames(cases, brand, ()=>project, plain)
    nameCase(project, brand, plain)
  }
  if (imported.length) {
    project.brandAssets = [...new Set([...(project.brandAssets || []), ...imported])]
    project.kit = [...new Set([...project.brandAssets, ...kit()])]
  }
  if (brief.logoUrl) URL.revokeObjectURL(brief.logoUrl)
  page = editing ? brief.origin : 'board'
  if (!editing) visitCase()
  brief = null
  markDirty()
  if (!editing) {
    project.last = cur = frames()[0]
    if (frames().length === 1) return selectFrame(cur)
  }
  redraw()
  if (editing) toast(updated ? tr('flow.framesUpdated',{count:updated}) : tr('flow.savedFramesStayAsTheyWere'))
}
