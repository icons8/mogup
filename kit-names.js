// Names of frames and cases: the brand and what is shown, like "Mogup Business card".
// s.autoName is the name given here. A name a person has typed carries s.ownName and is never changed.
const productTitle = s => {
  const title=o=>/^card[A-Z\d]/.test(o.kind) ? tr('library.businessCard') : (o.displayName || kindName(o.kind) || '').split(' · ')[0]
  const shown=[...new Set(s.items.filter(o=>!o.hidden).map(title))].filter(Boolean)
  return shown.length>2 ? tr('library.setOf',{name:shown[0]}) : shown.join(' + ')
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
// Whether the name came from Mogup: from the library, from a copy of such a frame or from this rule.
function standardName(s) {
  if(s.ownName) return false
  const copied=' · '+tr('hdri.copy')
  let name=String(s.name || '')
  while(name.endsWith(copied)) name=name.slice(0,-copied.length)
  if(!name || (s.autoName && s.autoName.slice(0,Math.max(40,name.length))===name)) return true
  if(libraryNames?.size!==samples.length) {
    libraryNames={size:samples.length,all:new Set([...samples,...sets,...variants].flatMap(v=>[v.name,builtInName(v.name)]))}
  }
  const kindNames=s.items.map(o=>kinds[o.kind])
  return libraryNames.all.has(name) || name===tr('app.newFrame') || name===kindNames.join(' + ') || name===kindNames[0]+' · '+tr('flow.custom')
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
  if(p.kind!=='case' || !(given || (brand && p.name===tr('app.newCase')))) return
  journal.set(p,'name',brand || tr('app.newCase'))
  journal.set(p,'autoName',brand)
}
// The brand of the kit a case wears or was made from, for the frames of a new case and the ones added later.
const caseBrandName = p => {
  const logo=p.mark && uploads.get(p.mark)
  const kit=(p.brandKit && brandKits.find(k=>k.id===p.brandKit)) || (logo && brandKits.find(k=>k.entries?.some(e=>e.uploadId===p.mark || e.img===logo)))
  return kit ? kitBrandName(kit) : ''
}
