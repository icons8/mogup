// Brand kits is a page of the library: 'all' is the list, a kit is its board.
// Opening or importing a kit never starts a case; "Use in a new case" on the board does.
let kitPage=null, kitPageNext=null, kitImport=false
// The kit a person is making by hand. It is kept with the studio and joins the kits only when it is saved.
let kitDraft=null
const kitWindow=()=>dlg.open ? $('#sourceKit.kitCreate') : null
const kitKnown=kit=>kit===kitDraft || brandKits.includes(kit)
function brandLibrary(target='all') {
  if(brief) return
  if(page==='projects' && !temporary) {
    if(target.sampled?.length) {
      target.colors=[...new Set([...(target.colors || []),...target.sampled])].filter(c=>target.colorSelection?.[c]!==false)
      target.sampled=[]
      markDirty()
    }
    kitPage=target
    landing=myCases=myDrafts=false
    folder=''
    if($('#librarySearch')) $('#librarySearch').value=''
    dlg.close()
    return redraw()
  }
  // Leaving the editor may first ask where to keep the frame; the page opens after the answer.
  kitPageNext=target
  run('projects')
  if(dlg.open) dlg.addEventListener('close',()=>{kitPageNext=null},{once:true})
  else kitPageNext=null
}
// After an import: the board on the library page, the review window inside a case or the editor.
function showKit(kit,pages=[]) {
  if(kit===kitDraft) return createKit()
  if(page==='projects' && !brief) return brandLibrary(kit)
  reviewBrand(kit.entries,[...(kit.colors || [])],kit.title,pages,kit.notice,kit.fonts,new Set(kit.sampled || []),kit)
}
function kitThumb(entry) {
  return entry.thumb || (uploads.has(entry.uploadId) ? assetThumb(entry.uploadId) : '')
}
// The tile follows the picture: a white logo needs a dark one to be visible.
const kitTones=new WeakMap()
function kitTone(entry) {
  const img=entry.img || uploads.get(entry.uploadId)
  if(!img) return ''
  if(!kitTones.has(img)) {
    const c=surface(24,24)
    c.drawImage(img,0,0,24,24)
    const {data}=c.getImageData(0,0,24,24)
    let light=0, solid=0
    for(let i=0;i<data.length;i+=4) if(data[i+3]>200) { solid++; light+=data[i]*.3+data[i+1]*.59+data[i+2]*.11 }
    // A cutout on white paper sits on a white tile, without a box inside a box.
    const paper=[0,23,552,575].every(p=>[0,1,2,3].every(k=>data[p*4+k]>240))
    const cutout=solid && solid<540
    kitTones.set(img,paper ? ' paper' : cutout && light/solid>205 ? ' dark' : cutout && light/solid<90 ? ' ink' : '')
  }
  const tone=kitTones.get(img)
  if(tone===' paper' || tone===' dark') return tone
  // A case knows only the picture: the drawing found in a PDF is in the kit.
  const drawn=entry.svg ? entry : brandKits.flatMap(k=>k.entries || []).find(e=>e.svg && (e.img===img || e.uploadId && e.uploadId===entry.uploadId))
  return !drawn ? tone : pdfLogoForDark(drawn.svg) ? ' dark' : pdfLogoForLight(drawn.svg) ? ' ink' : tone
}
// role: what the pictures dropped here are in the kit. A place for one picture takes no PDF.
const kitFiles=(label,one)=>'<input type="file" class="kitFiles" accept="'+(one ? 'image/*,.svg"' : '.pdf,application/pdf,image/*,.svg" multiple')+' aria-label="'+label+'">'
function kitDrop(cls,label,hint,role='') {
  return '<label class="kitDrop '+cls+'"'+(role && ' data-kit-role="'+role+'"')+'>'+icon('Upload',24)+'<strong>'+label+'</strong><small>'+hint+'</small>'+
    kitFiles(label,role && role!=='graphic')+'</label>'
}
function kitSiteForm() {
  return '<form id="siteKit" class="kitSite"><input id="siteUrl" aria-label="'+tr('brandImport.brandWebsite')+'" placeholder="'+tr('brandImport.orPasteAWebsite')+'" required>'+
    '<button class="outline">'+tr('brandImport.import')+'</button></form>'
}
function brandKitsPage() {
  if(kitPage!=='all' && brandKits.includes(kitPage)) return brandKitBoard(kitPage)
  kitPage='all'
  const status='<small id="kitStatus" role="status"></small>'
  if(!brandKits.length) return '<div class="kitStart"><h1>'+tr('brandImport.brandKits')+'</h1>'+
    kitDrop('big',tr('brandImport.dropABrandGuide'),tr('brandImport.dropAPdfOrImages'))+kitSiteForm()+status+'</div>'
  const cards=brandKits.map((kit,i)=>{
    const note=brandJobs.get(kit) || (kit.entries ? tr('brandImport.materialsCount',{count:kit.entries.length}) : tr('brandImport.choosePages'))
    return '<div class="kitCard">'+btn('openKit:'+i,kitFaceCard(kit,note),'',tr('brandImport.openKit',{name:kit.title}))+
      ico('deleteKit:'+i,'Trash2',tr('brandImport.deleteBrandKit'))+'</div>'
  }).reverse().join('')
  return '<div class="spread"><h1>'+tr('brandImport.brandKits')+'</h1>'+kitSiteForm()+'</div>'+status+'<div id="brandLibrary" class="kitCards">'+
    kitDrop('',tr('brandImport.newBrandKit'),tr('brandImport.dropAPdfOrImages'))+cards+'</div>'
}
const kitFace=name=>esc(String(name || 'inherit').replace(/[";:{}]/g,''))
// The pages were read and gave no logo: said at once, not when the kit is put on.
const noLogoFound=kit=>kit.pdf && kit.selected?.length && kit.entries && !kitLogo(kit) && !brandJobs.has(kit) ? tr('brandImport.noLogoFound') : ''
function brandKitBoard(kit) {
  const i=brandKits.indexOf(kit), job=brandJobs.get(kit)
  const head='<div class="spread kitHead"><div class="row">'+ico('brandKits','ArrowLeft',tr('brandImport.allKits'))+
    '<input id="kitName" aria-label="'+tr('brandImport.kitName')+'" maxlength="80" value="'+esc(kit.title)+'"></div><div class="row">'+
    ico('deleteKit:'+i,'Trash2',tr('brandImport.deleteBrandKit'))+
    (kit.entries && projects.some(p=>p.kind!=='draft' && p.frames.length) ? btn('kitApply',icon('Droplet',15)+tr('brandImport.applyToCase'),'outline') : '')+
    (kit.entries ? btn('kitCase',icon('ArrowRight',15)+tr('brandImport.useInANewCase'),'outline') : '')+'</div></div><small id="kitStatus" role="status">'+esc(kit.notice || noLogoFound(kit))+'</small>'
  if(!kit.entries) return head+'<div class="kitDrop big">'+icon('SwatchBook',28)+'<strong>'+esc(job || tr('brandImport.choosePages'))+'</strong><small>'+esc(kit.pdf?.name || '')+'</small>'+
    (job ? '' : btn('kitPages',tr('brandImport.choosePages'),'primary'))+'</div>'
  return head+kitTiles(kit)
}
// The materials of a kit, on its page and in the window that makes a new one.
function kitTiles(kit,making=false) {
  const entries=kit.entries || [], logo=kitLogo(kit), remove=name=>tr('flow.remove',{c:name || ''})
  // A place for one picture: empty it waits for a file, filled it can be replaced and removed.
  const place=(role,label)=>{
    const i=entries.findIndex(e=>e.role===role), entry=entries[i], swap=tr('editing.replace')+' '+label
    return !entry ? kitDrop('',label,tr('brandImport.optional'),role) :
      '<div class="kitTile kitSlot'+kitTone(entry)+'" data-kit-role="'+role+'"><img alt="'+esc(entry.name || '')+'" src="'+esc(kitThumb(entry))+'"><span class="kitLabel">'+label+'</span><span class="kitTools">'+
        '<label title="'+swap+'">'+icon('ImageUpload',15)+kitFiles(swap,true)+'</label>'+ico('kitRemove:'+i,'Trash2',remove(entry.name))+'</span></div>'
  }
  const swatches=(kit.colors || []).map((c,n)=>'<div style="--swatch:'+esc(c)+'"><label><input type="color" data-kit-color="'+n+'" value="'+esc(c)+'" aria-label="'+tr('flow.edit2',{c})+'">'+hexField(c,tr('flow.edit2',{c}))+'</label>'+
    ico('kitColor:'+n,'X',remove(c))+'</div>').join('')
  const type=(role,label)=>'<div class="kitTile kitType"><b style="font-family:'+kitFace(brandFont(kit.fonts,role) || kit.fonts?.[role])+'">Aa</b>'+
    '<label>'+label+'<input data-kit-font="'+role+'" list="kitFonts" value="'+esc(kit.fonts?.[role] || '')+'" placeholder="'+(making ? tr('brandImport.chooseAFont') : tr('brandImport.notDetected'))+'"></label></div>'
  return '<div class="kitBoard">'+
    (logo ? '<div class="kitTile kitLogo'+kitTone(logo)+'"><span class="kitLabel">'+tr('flow.logo')+'</span><img alt="'+esc(logo.name || '')+'" src="'+esc(kitThumb(logo))+'"><span class="kitTools">'+
      ico('kitRemove:'+entries.indexOf(logo),'Trash2',remove(logo.name))+'</span></div>' : kitDrop('kitLogo',tr('brandImport.addALogo'),tr('brandImport.dropAPdfOrImages')))+
    '<div class="kitTile kitPalette">'+swatches+'<label class="kitAddColor" title="'+tr('flow.addACustomColor')+'">'+icon('Plus',18)+(swatches ? '' : '<span>'+tr('flow.brandColors')+'</span>')+
      '<input type="color" id="kitNewColor" data-adds-color aria-label="'+tr('flow.addACustomColor')+'" value="#3075f4"></label></div>'+
    type('heading',tr('brandImport.headingFont'))+type('body',tr('brandImport.bodyFont'))+
    place('symbol',tr('brandImport.symbol'))+place('secondary',tr('brandImport.secondaryLogo'))+
    entries.map((entry,n)=>entry===logo || ['symbol','secondary'].includes(entry.role) ? '' : '<div class="kitTile kitItem'+kitTone(entry)+'"><img alt="" src="'+esc(kitThumb(entry))+'">'+
      '<input data-kit-entry="'+n+'" aria-label="'+tr('brandImport.elementName')+'" value="'+esc(entry.name || '')+'"><span class="kitTools">'+
      ico('kitMain:'+n,'Star',tr('brandImport.makePrimary'))+ico('kitRemove:'+n,'Trash2',remove(entry.name))+'</span></div>').join('')+
    (kit.pdf && kit.selected?.length ? '<button data-do="kitCrop" class="kitDrop">'+icon('Scan',24)+'<strong>'+tr('brandImport.cutFromPages')+'</strong><small>'+tr('brandImport.drawAroundALogo')+'</small></button>' : '')+
    kitDrop('',tr('brandImport.patternsAndGraphics'),tr('brandImport.optionalSeveral'),'graphic')+
    '</div><datalist id="kitFonts">'+printFonts.map(f=>'<option value="'+f+'">').join('')+'</datalist>'
}
function mountKits(root) {
  const kit=kitPage==='all' ? null : kitPage
  if($('#siteKit')) bindSite(root,$('#siteKit'),$('#kitStatus'))
  mountKitTiles(root,kit)
}
function mountKitTiles(root,kit,changed=()=>{}) {
  for(const input of root.querySelectorAll('.kitFiles')) input.onchange=()=>{const files=[...input.files];input.value='';importKitFiles(files,kit,input.closest('[data-kit-role]')?.dataset.kitRole)}
  if(!kit) return
  const save=(el,fn)=>{el.oninput=()=>{fn(el.value);markDirty();changed()}}, name=root.querySelector('#kitName'), color=root.querySelector('#kitNewColor')
  save(name,v=>{kit.title=v})
  if(kit!==kitDraft) name.onblur=()=>{if(!kit.title.trim()) {kit.title=english('library.untitled');name.value=kit.title;markDirty()}}
  for(const el of root.querySelectorAll('[data-kit-entry]')) save(el,v=>{kit.entries[el.dataset.kitEntry].name=v})
  for(const el of root.querySelectorAll('[data-kit-font]')) save(el,v=>{
    const role=el.dataset.kitFont
    kit.fonts={...kit.fonts,[role]:v}
    el.closest('.kitType').firstChild.style.fontFamily=kitFace(brandFont(kit.fonts,role) || v)
  })
  for(const el of root.querySelectorAll('[data-kit-color]')) save(el,v=>{
    kit.colors[el.dataset.kitColor]=v
    el.closest('div').style.setProperty('--swatch',v)
  })
  if(color) color.onchange=()=>{kit.colors=[...new Set([...(kit.colors || []),color.value])];markDirty();redrawKit()}
}
const redrawKit=()=>kitWindow() ? createKit() : redraw()
// What the window of a new kit says next to its button. Without a name or anything to put on, the kit cannot be saved.
function kitMissing(kit) {
  return !kitReady(kit) ? tr('brandImport.addSomethingToSave') : !kit.title.trim() ? tr('brandImport.nameTheBrand') : ''
}
const kitStarted=kit=>!!kit && !!(kit.title.trim() || kit.entries?.length || kit.colors?.length || kit.pdf || [kit.fonts,kit.contacts].some(o=>Object.values(o || {}).some(v=>v.trim())))
function createKit() {
  const again=!!kitWindow(), scroll=dlg.scrollTop
  kitDraft ??= {id:crypto.randomUUID(),title:'',entries:[],colors:[],fonts:{},contacts:{}}
  const kit=kitDraft
  const host=sourcePanel(tr('brandImport.newBrandKit'),'<div class="kitCreateHead">'+ico('kitWays','ArrowLeft',tr('brandImport.back'))+
    '<input id="kitName" aria-label="'+tr('brandImport.kitName')+'" placeholder="'+tr('brandImport.brandName')+'" maxlength="80" value="'+esc(kit.title)+'">'+ico('close','X',tr('hdri.close'))+'</div>'+
    '<small id="kitStatus" role="status">'+esc(brandJobs.get(kit) || kit.notice || noLogoFound(kit))+'</small>'+kitTiles(kit,true)+
    '<div class="kitFoot"><small id="kitMissing" role="status"></small>'+btn('kitSave',tr('brandImport.saveAndUse'),'primary')+'</div>')
  host.classList.add('kitCreate')
  dlg.firstElementChild.remove() // the name of the brand is the heading here
  const check=()=>{
    const missing=kitMissing(kit)
    host.querySelector('[data-do=kitSave]').disabled=!!missing
    host.querySelector('#kitMissing').textContent=missing || (kitLogo(kit) ? '' : tr('brandImport.withoutALogo'))
  }
  mountKitTiles(host,kit,check)
  check()
  if(again) dlg.scrollTop=scroll
  else if(!kit.title) host.querySelector('#kitName').focus()
}
// The saved kit goes into the open brand setup; on the library page it opens as a board.
function saveKitDraft() {
  const kit=kitDraft
  if(!kit || kitMissing(kit)) return
  kit.title=kit.title.trim()
  kit.contacts=Object.fromEntries(Object.entries(kit.contacts || {}).map(([k,v])=>[k,v.trim()]).filter(([,v])=>v))
  brandKits.push(kit)
  kitDraft=null
  markDirty()
  saveStudio()
  dlg.close()
  // The second click of a double click would press what lies under the closed window.
  document.addEventListener('click',e=>{ if(e.detail>1) { e.preventDefault(); e.stopImmediatePropagation() } },{capture:true,once:true})
  if(page==='projects' && !brief) return brandLibrary(kit)
  mergeBrand(kit.title,{heading:'',body:'',...kit.fonts},kit.colors || [],[...(kit.entries || [])],kit)
}
function kitAction(key,i) {
  if(key==='kitWays') return importSource()
  if(key==='kitCreate') return createKit()
  if(key==='kitSave') return saveKitDraft()
  const making=!!kitWindow(), kit=making ? kitDraft : kitPage
  if(!kitKnown(kit)) return
  if(key==='kitPages') return openPdf(kit.pdf,kit)
  if(key==='kitCrop') return openKitPages(kit,making ? ()=>createKit() : undefined)
  if(key==='kitApply') return applyKitFromBoard(kit)
  if(key==='kitCase') {
    startCase()
    return mergeBrand(kit.title,{heading:'',body:'',...kit.fonts},kit.colors || [],[...kit.entries])
  }
  if(key==='kitColor') kit.colors.splice(i,1)
  if(key==='kitRemove') kit.entries.splice(i,1)
  // The earlier logo has no role either: it stays in the kit, next to the new one.
  if(key==='kitMain') {
    const [entry]=kit.entries.splice(i,1)
    delete entry.role
    kit.entries.unshift(entry)
  }
  markDirty()
  redrawKit()
}
// A symbol and a second logo have one place each, the next file takes it over. Files without a place of their own:
// the first is the logo of a kit that has none, the others are graphics.
function addKitPicture(kit,entry,role='') {
  const entries=kit.entries ??= []
  if(!role && !kitLogo(kit)) return entries.unshift(entry)
  entry.role=role || 'graphic'
  const i=entry.role==='graphic' ? -1 : entries.findIndex(e=>e.role===entry.role)
  if(i>=0) entries[i]=entry
  else entries.push(entry)
}
// Images join the open kit or start a new one; a PDF goes on to its pages. One bad file does not stop the others.
async function importKitFiles(files,kit=null,role='') {
  if(kitImport || !files.length) return
  kitImport=true
  const place=()=>kit && kit===kitDraft ? kitWindow() : $('#overview .shelf')
  const say=text=>{const status=place()?.querySelector('#kitStatus');if(status) status.textContent=text;else if(text) toast(text)}
  place()?.classList.add('kitBusy')
  say(tr('importRouter.readingTheFile'))
  const failed=[]
  let pdf=null, added=false, fresh=null
  try {
    for(const file of files) try {
      const format=await importFormat(file)
      if(format==='PDF') { pdf ??= file; continue }
      const img=await decodeArtwork(file,format), k=Math.min(1,480/Math.max(img.width,img.height))
      const c=surface(Math.max(1,Math.round(img.width*k)),Math.max(1,Math.round(img.height*k)))
      c.drawImage(img,0,0,c.canvas.width,c.canvas.height)
      const name=file.name.replace(/\.[a-z0-9]+$/i,'')
      if(!kit) { fresh=kit={title:name,entries:[],colors:[]}; brandKits.push(kit) }
      if(fresh) kit.colors=[...new Set([...kit.colors,...imageColors(img)])].slice(0,6)
      addKitPicture(kit,{img,name,thumb:c.canvas.toDataURL(),...(img.svg && {svg:img.svg})},role)
      added=true
    } catch(error) { failed.push(file.name+': '+(error.name==='Error' ? error.message : tr('importRouter.couldNotReadTheFile'))) }
  } finally { kitImport=false }
  if(added) { markDirty(); saveStudio() }
  if(kit && kit===kitDraft) { if(kitWindow()) createKit() }
  else if(page==='projects' && !brief && !dlg.open) brandLibrary(kit || 'all')
  say(failed.join(' '))
  if(pdf) openPdf(pdf,kit)
}
