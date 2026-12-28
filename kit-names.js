// Names of frames and cases: the brand and what is shown, like "Mogup Business card".
// s.autoName is the name given here. A name a person has typed carries s.ownName and is never changed.
const productTitle = s => {
  // The size on a tile of a printed thing stays out of a name.
  const title=o=>/^card[A-Z\d]/.test(o.kind) ? english('library.businessCard')
    : (o.displayName || englishName(kinds[o.kind] || '').replace(/ [\d.]+ × [\d.]+$/,'')).split(' · ')[0]
  const shown=[...new Set(s.items.filter(o=>!o.hidden).map(title))].filter(Boolean)
  return shown.length>2 ? english('library.setOf',{name:shown[0]}) : shown.join(' + ')
}
// The one rule of a name. taken: the names of the other frames; equal ones get a number.
function brandedName(brand,product,taken=[]) {
  const words=String(brand || '').trim(), title=String(product || '').trim()
  const base=(title.toLowerCase().startsWith(words.toLowerCase()+' ') ? title : [words,title].filter(Boolean).join(' ')).slice(0,80)
  const used=new Set(taken.map(name=>String(name).toLowerCase()))
  let name=base
  for(let n=2;used.has(name.toLowerCase());n++) name=base+' '+n
  return name
}
let libraryNames
// The names of the Print tiles before they carried sizes: frames saved under them are still named by Mogup.
const formerTileNames=['Business cards','Rounded card','US card','Portrait card','Square card','DL flyer',
  'A2 poster','A3 sheet','A4 sheet','A5 sheet','A6 sheet','A5 brochure','Clip badge','Event badge']
// Whether the name came from Mogup: from the library, from a copy of such a frame or from this rule.
function standardName(s) {
  if(s.ownName) return false
  const copied=' · '+english('hdri.copy')
  let name=String(s.name || '')
  while(name.endsWith(copied)) name=name.slice(0,-copied.length)
  if(!name || (s.autoName && s.autoName.slice(0,Math.max(40,name.length))===name)) return true
  if(libraryNames?.size!==samples.length) {
    libraryNames={size:samples.length,all:new Set([...formerTileNames,...[...samples,...sets,...variants].flatMap(v=>[v.name,englishName(v.name)])])}
  }
  const kindNames=s.items.map(o=>kinds[o.kind])
  return libraryNames.all.has(name) || name===english('app.newFrame') || name===kindNames.join(' + ') || name===kindNames[0]+' · '+english('flow.custom')
}
// Names the given frames. Frames with a name of the person's own are left out.
function nameFrames(list,brand,from,journal) {
  for(const f of list) {
    if(!standardName(f.s) || !(brand || f.s.autoName)) continue
    const p=from(f), others=p.frames.filter(v=>v!==f).map(v=>v.s.name)
    const name=brandedName(brand,productTitle(f.s),others)
    const named=s=>{
      const next={...s,name,autoName:name}, picture=thumbnails.get(s)
      if(picture) thumbnails.set(next,picture)
      return next
    }
    // The scene is a new object here, so the undo steps of the frame keep the earlier name.
    journal.set(f,'s',named(f.s))
    journal.set(f,'history',f.history.map(v=>({...v,s:named(v.s)})))
    if(isFrameDraft(p) || temporary?.owner===p) journal.set(p,'name',name)
  }
}
// A case still called "New case" takes the name of its brand.
function nameCase(p,brand,journal) {
  const given=!!p.autoName && p.name===p.autoName
  if(p.kind!=='case' || !(given || (brand && p.name===english('app.newCase')))) return
  journal.set(p,'name',brand || english('app.newCase'))
  journal.set(p,'autoName',brand)
}
// The brand of the kit a case wears or was made from, for the frames of a new case and the ones added later.
const caseBrandName = p => {
  const logo=p.mark && uploads.get(p.mark)
  const kit=(p.brandKit && brandKits.find(k=>k.id===p.brandKit)) || (logo && brandKits.find(k=>k.entries?.some(e=>e.uploadId===p.mark || e.img===logo)))
  return kit ? kitBrandName(kit) : ''
}

// ---- Names for the assistant. File names stay on the computer: a case, a kit or a picture may be called after a file,
// so the assistant gets its number. A name the person writes in the chat is looked up here.
const savedCases = () => projects.filter(p=>!isFrameDraft(p))
// A frame can be called after a file or a kit. Only a typed name and the names of the library are sent as they are.
const frameTitle = s => s.ownName || (standardName(s) && !s.autoName) ? s.name : productTitle(s) || 'Frame'
// A piece cut from a PDF is named by Mogup or by the person. Any other entry of a kit starts with the name of its file.
const cutFromPdf = entry => Number.isInteger(entry.page)
const bareName = name => String(name || '').trim().replace(/\.[a-z][a-z0-9]{1,4}$/i,'')
const entryNames = e => [e.name,e.img?.filename,uploads.get(e.uploadId)?.filename]
// The items a name in the words of the person fits: exactly, then without the file extension.
function calledSo(list,value,namesOf) {
  if(typeof value!=='string' || !value.trim()) return []
  for(const form of [name=>String(name || '').trim(),bareName]) {
    const wanted=form(value).toLocaleLowerCase(), found=list.filter(v=>namesOf(v).some(name=>form(name).toLocaleLowerCase()===wanted))
    if(found.length) return found
  }
  return []
}
// One item by its number or name. "2" and "kit 2" are numbers when nothing is called so. Nothing for a name that fits several items.
function namedItem(list,value,namesOf,word) {
  if(Number.isInteger(value)) return list[value-1]
  if(typeof value!=='string') return
  const found=calledSo(list,value,namesOf)
  if(found.length) return found.length===1 ? found[0] : undefined
  const number=value.trim().match(/^(?:([a-z]+)\s*)?#?(\d{1,5})$/i)
  if(number && (!number[1] || number[1].toLowerCase()===word)) return list[number[2]-1]
}
// The same for the fields of a plan that go on as numbers. An unknown name stays as it is and is refused by its command.
function itemNumber(list,value,namesOf,word) {
  if(typeof value!=='string') return value
  const found=namedItem(list,value,namesOf,word)
  return found===undefined ? value : list.indexOf(found)+1
}
const frameNumber = (list,value) => itemNumber(list || [],value,f=>[f.s.name],'frame')
const logoNumber = (ids,value) => itemNumber(ids || [],value,id=>[uploads.get(id)?.filename],'logo')
function mapId(value) {
  if(typeof value!=='string' || value==='original' || Object.hasOwn(studioMaps,value)) return value
  return namedItem(Object.entries(studioMaps),value,([,map])=>[map.name],'environment')?.[0] ?? value
}
// Everything a number in the state may point at. A plan is refused when this has changed while the assistant was thinking.
const namesStamp = () => JSON.stringify([projects.map(p=>[p.name,p.frames.map(f=>f.s.name)]),brandKits.map(k=>[k.title,(k.entries || []).map(e=>e.name)]),
  project?.brandAssets,project?.board,Object.values(studioMaps).map(m=>m.name)])
// Words that say nothing about a file, even when a file is called so.
const plainWord=/^(?:logo|image|picture|photo|icon|brand|frame|case|kit|file|mockup|untitled)$/i
// Earlier replies name files, kits and cases on the screen. The copy that goes back to the assistant has numbers there.
function hideNames(text,files=[]) {
  if(!text) return text
  const held=new Map(), shown=new Set(projects.flatMap(p=>p.frames.map(f=>frameTitle(f.s))))
  const hold=(name,label)=>{
    for(const v of [String(name || '').trim(),bareName(name)]) for(const form of [v,v && exportName(v)])
      if(form.length>2 && !plainWord.test(form) && !held.has(form)) held.set(form,label)
  }
  files.forEach((file,i)=>hold(file?.name,'attachment '+(i+1)))
  brandKits.forEach((kit,i)=>{
    hold(kit.title,'kit '+(i+1)); hold(kit.pdf?.name,'kit '+(i+1))
    kit.entries?.forEach((e,j)=>{if(!cutFromPdf(e)) entryNames(e).forEach(name=>hold(name,'kit '+(i+1)+' variant '+(j+1)))})
  })
  for(const img of uploads.values()) if(bareName(img.filename)!==String(img.filename || '').trim()) hold(img.filename,'picture')
  for(const map of Object.values(studioMaps)) if(map.ph===false) hold(map.name,'own environment')
  savedCases().forEach((p,i)=>{if(!shown.has(p.name)) hold(p.name,'case '+(i+1))})
  projects.filter(isFrameDraft).forEach((p,i)=>{if(!shown.has(p.name)) hold(p.name,'draft '+(i+1))})
  for(const {s} of projects.flatMap(p=>p.frames)) if(!shown.has(s.name)) hold(s.name,frameTitle(s))
  if(!held.size) return text
  const names=[...held.keys()].sort((a,b)=>b.length-a.length).map(name=>name.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'))
  return String(text).replace(RegExp('(?<![\\p{L}\\p{N}])(?:'+names.join('|')+')(?![\\p{L}\\p{N}])','gu'),name=>held.get(name))
}
// The words of a layer. The name of a kit printed on a sample may be the name of a file, its contacts and typed text are not.
function layerWords(o,key) {
  const text=o[key], was=o.fromKit?.texts?.[key]
  if(typeof text!=='string' || !kitTextFree(o,key)) return text
  // A line dragged to another place has lost both its record and samplePose, so whether a kit wrote it is not known.
  if(was ? text===was.text : o.layers[key].samplePose) return text
  const contacts=new Set(brandKits.flatMap(k=>Object.values(k.contacts || {})))
  return text.split('\n').every(line=>contacts.has(line)) ? text : 'Brand name'
}
