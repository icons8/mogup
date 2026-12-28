// A whole brand kit on the frames of a case: logo, colors, fonts and texts.
// Only what belongs to a brand changes: Mogup's own samples and whatever an earlier kit put there.
// o.fromKit keeps what stood in each place before the kit, so the next kit starts clean and leaves nothing of the last one.
// Colors found in the fills of a PDF count as well: the review shows them checked.
const kitHexes=kit=>[...new Set([...(kit.colors || []),...(kit.sampled || [])])].filter(c=>/^#[0-9a-f]{6}$/i.test(c) && kit.colorSelection?.[c]!==false)
const kitReady=kit=>!!(kit.entries?.some(e=>e.img || uploads.has(e.uploadId)) || kitHexes(kit).length || brandFont(kit.fonts,'heading') || brandFont(kit.fonts,'body'))
// A kit made from a file is called after it. "Brandbook_v3_final" is not the name of a brand.
function kitBrandName(kit) {
  const plain=name=>String(name || '').replace(/\.(?:pdf|png|jpe?g|svg|webp)$/i,'').trim(), title=plain(kit.title)
  const fromFile=[kit.pdf?.name,...(kit.entries || []).map(e=>e.name)].some(name=>plain(name)===title)
  return fromFile && /[_\d]|brand|guide|logo|identity|final|copy|untitled/i.test(title) ? '' : title
}
// The first picture without a role is the logo. A symbol, a second logo and graphics (role: symbol, secondary, graphic)
// wait in the kit until a person puts them on a product.
const kitPicture=entry=>uploads.has(entry.uploadId) || !!entry.img
const kitLogo=kit=>kit.entries?.find(e=>!e.role && kitPicture(e))
const kitRole=id=>brandKits.flatMap(kit=>kit.entries || []).find(e=>e.uploadId && e.uploadId===id)?.role || ''
// What a kit gives to a case. The logo comes first.
function kitBrand(kit) {
  const entry=kitLogo(kit), rest=(kit.entries || []).filter(e=>e!==entry && kitPicture(e))
  return {id:kit.id,title:kitBrandName(kit),mark:entry ? brandImageId(entry) : null,colors:kitHexes(kit),fonts:kit.fonts || {},contacts:kit.contacts || {},
    assets:[entry,...rest].filter(Boolean).map(brandImageId)}
}
// Every picture the brand of a case has brought: its logo, its assets and the rest of the kit they came from.
function caseBrandIds(p) {
  const ids=new Set([p.mark,...(p.brandAssets || [])].filter(id=>uploads.has(id)))
  for(const kit of brandKits) {
    const own=(kit.entries || []).map(e=>e.uploadId).filter(id=>uploads.has(id))
    if(own.includes(p.mark)) for(const id of own) ids.add(id)
  }
  return ids
}
// Text and its place are Mogup's until a person writes, moves or restyles them.
const kitTextFree=(o,key)=>!!o.layers[key]?.sampleText && o[key]===o.layers[key].sampleText
const kitPoseFree=layer=>!!layer.samplePose && ['x','y','sx','sy','angle'].every(k=>layer[k]===layer.samplePose[k])
// A new notebook has its print a little lower than wide, one of a saved project has equal scales. Both keep their own.
const kitTall=pose=>pose ? pose.sy/pose.sx : 1
function clearKit(o) {
  const was=o.fromKit
  if(!was) return new Set()
  const cleared=new Set(), mark=o.layers.logo
  if(was.place && mark && placeKeys.every((k,i)=>mark[k]===was.place.now[i])) placeKeys.forEach((k,i)=>{mark[k]=was.place.was[i]})
  const back=(key,[old,now])=>{
    if(o[key]!==now) return
    if(old===undefined) delete o[key]; else o[key]=old
    cleared.add(key)
  }
  for(const [key,pair] of Object.entries(was.fields)) {
    // A print the person has deleted stays deleted.
    if(!key.startsWith('print') || o.layers[key]) back(key,pair)
  }
  if(was.fields.logo && !cleared.has('logo')) o.brandSlot=false
  for(const [key,old] of Object.entries(was.texts)) {
    const layer=o.layers[key], pose=layer?.samplePose
    if(!pose || !kitTextFree(o,key)) continue
    const placed=kitPoseFree(layer)
    for(const k of ['font','color']) if(layer[k]===pose[k]) layer[k]=old[k]
    if(placed) for(const k of ['x','y','sx','sy']) layer[k]=old[k]
    for(const k of ['font','color','x','y','sx','sy']) pose[k]=old[k]
    o[key]=layer.sampleText=old.text
  }
  delete o.fromKit
  delete o.appliedKitColor
  return cleared
}
// New words take the room of the old ones and hold on to the same corner of the sheet.
function fitKitText(o,key,text,large) {
  const layer=o.layers[key], [w,h]=blockText(o,key), lines=o[key].split('\n').length, {leading}=textStyle(o,key)
  const em=h/(leading*(lines-1)+1)*layer.sy, boxW=w*layer.sx, boxH=h*layer.sy, tall=kitTall(layer.samplePose)
  const options=[text]
  if(large) for(const m of text.matchAll(/ /g)) options.push(text.slice(0,m.index)+'\n'+text.slice(m.index+1))
  let best
  for(const option of options) {
    o[key]=option
    const [nw,high]=blockText(o,key), nh=high*tall, rows=option.split('\n').length
    const scale=large ? Math.min(boxW/nw,boxH/nh) : Math.min(em/(nh/(leading*(rows-1)+1)),boxW*1.15/nw)
    if(!best || scale>best.scale*1.001) best={option,scale,w:nw*scale,h:nh*scale}
  }
  o[key]=layer.sampleText=best.option
  if(kitPoseFree(layer)) {
    const {x,y}=layer
    layer.x=x+Math.sign(x)*(boxW-best.w)/2
    layer.y=y+(y<576 ? -1 : 1)*(boxH-best.h)/2
    layer.sx=best.scale
    layer.sy=best.scale*tall
    Object.assign(layer.samplePose,{x:layer.x,y:layer.y,sx:layer.sx,sy:layer.sy})
  }
}
// A logo of another shape keeps to the corner the sample gave it. One a person has placed stays exactly there.
const placeKeys=['x','y','sx','sy']
function fitKitLogo(o,id,initial) {
  const layer=o.layers.logo, first=initial?.kind===o.kind && initial.layers?.logo
  const sheet=extraKeys(o).some(key=>o.layers[key].samplePose)
  if(!first || !sheet || !isMogupMark(o.logo) || placeKeys.some(k=>layer[k]!==first[k]) || layer.angle) return
  const [w,h]=dimensions(o,'logo'), mark=o.logo, was=placeKeys.map(k=>layer[k])
  o.logo=id
  const [nw,high]=dimensions(o,'logo'), tall=kitTall(layer), nh=high*tall
  o.logo=mark
  const boxW=w*layer.sx, boxH=h*layer.sy, scale=Math.min(boxW/nw,boxH*1.35/nh)
  layer.x+=Math.sign(layer.x)*(boxW-nw*scale)/2
  layer.y+=(layer.y<576 ? -1 : 1)*(boxH-nh*scale)/2
  layer.sx=scale
  layer.sy=scale*tall
  return {was,now:placeKeys.map(k=>layer[k])}
}
// Several lines of contacts may need more room than the slogan had. Those that would touch other words are left out.
function fitKitContacts(o,key,lines) {
  const layer=o.layers[key], words=o[key], start=copy(layer)
  const box=k=>{const l=o.layers[k],[w,h]=dimensions(o,k);return [l.x-w*l.sx/2,l.y-h*l.sy/2,l.x+w*l.sx/2,l.y+h*l.sy/2]}
  const others=['logo',...extraKeys(o)].filter(k=>k!==key && o[k] && o.layers[k]).map(box)
  const [email=lines[0]]=lines.filter(line=>line.includes('@'))
  for(const option of [lines,lines.filter(line=>line===email || line===lines.at(-1)),[email]]) {
    o[key]=words
    for(const k of Object.keys(layer)) delete layer[k]
    Object.assign(layer,copy(start))
    fitKitText(o,key,option.join('\n'),false)
    const [x,y,right,bottom]=box(key)
    if(!others.some(b=>b[0]<right && b[2]>x && b[1]<bottom && b[3]>y)) return
  }
}
const mogupSlogan=/^To mog\s+all\s+mockups$/
function kitText(o,key,brand,background,start,roles) {
  const layer=o.layers[key], pose=layer.samplePose
  if(!pose || !kitTextFree(o,key)) return
  // The sheet may already have new ink for its new color, so the start is taken before that.
  const {text:words,pose:first}=start, before=JSON.stringify([words,start.layer])
  const was={text:words,font:first.font,color:first.color,x:first.x,y:first.y,sx:first.sx,sy:first.sy}
  // Large type is a headline, small captions are body text.
  const large=layer.weight!==500, slogan=mogupSlogan.test(o[key])
  const {phone,email,site}=brand.contacts
  const contacts=large ? [] : [phone,email,site].filter(Boolean)
  const text=slogan ? contacts[0] || brand.title : ''
  const font=brandFont(brand.fonts,large ? 'heading' : 'body')
  const free=layer.font===pose.font
  if(font && free && font!==layer.font) {
    // The letters of another font are wider or narrower, the line keeps its place and size.
    const placed=kitPoseFree(layer), [w,h]=blockText(o,key), left=layer.x-w*layer.sx/2, right=layer.x+w*layer.sx/2
    layer.font=pose.font=font
    delete layer.fontSource
    if(!text && placed) {
      const [nw,nh]=blockText(o,key), k=Math.min(h/nh,w*1.15/nw,large ? w/nw : Infinity)
      layer.sx*=k
      layer.sy*=k
      layer.x=layer.x<0 ? left+nw*layer.sx/2 : right-nw*layer.sx/2
      Object.assign(pose,{x:layer.x,sx:layer.sx,sy:layer.sy})
    }
  }
  if(text && contacts.length) fitKitContacts(o,key,contacts)
  else if(text) fitKitText(o,key,text,large)
  // The cover keeps its own color, and with it the ink.
  if(background && !layer.rear && layer.color===pose.color) {
    const {r,g,b}=new T.Color(background), dark=.2126*r+.7152*g+.0722*b<.18
    // The accented line of a sample is Mogup's orange. In a kit it takes the main color where that can be read.
    const main=layer.accent && Math.abs(lightnessOf(roles.main)-lightnessOf(background))>=.35
    layer.color=pose.color=main ? roles.main : dark ? '#ffffff' : '#000000'
  }
  if(JSON.stringify([o[key],layer])!==before) return was
}
// Colors Mogup's own scenes come with: products by kind, and backgrounds. A composition paints them its own way.
let sceneColors
function mogupColors() {
  if(!sceneColors) {
    sceneColors=new Set()
    for(const s of [...samples,...sets,...variants]) {
      sceneColors.add(s.ground)
      for(const o of s.items) sceneColors.add(o.kind+o.color?.toLowerCase())
    }
  }
  return sceneColors
}
// One product of a scene. Returns whether anything of it belonged to a brand and changed.
function applyKitItem(o,brand,{old,demo,palette,roles,index,spot,initial}) {
  const before=JSON.stringify(o)
  const appliedColor=o.appliedKitColor && o.appliedKitColor===o.color
  const cleared=clearKit(o)
  const fields={}, texts={}
  const sheet=Object.fromEntries(extraKeys(o).filter(key=>o.layers[key].samplePose).map(key=>[key,{text:o[key],layer:copy(o.layers[key]),pose:copy(o.layers[key].samplePose)}]))
  let place
  const put=(key,value)=>{
    if(o[key]===value) return
    fields[key]=[o[key],value]
    if(value===undefined) delete o[key]; else o[key]=value
  }
  const ours=(key,id)=>cleared.has(key) || isMogupMark(id) || old.has(id)
  const ownPages=o.pages?.some(id=>uploads.has(id))
  const logo=!ownPages && !!o.layers.logo && (ours('logo',o.logo) || (demo && o.logo==='mori') ||
    (o.brandSlot!==false && (o.brandSlot===true || !o.logo)))
  const prints=ownPages ? [] : extraKeys(o).filter(key=>ours(key,o[key]))
  const branded=logo || prints.length>0
  if(brand.mark && !ownPages) {
    if(logo) {
      if(isDevice(o) && isMogupMark(o.logo)) put('color','#f8f8f8')
      if(o.pages) put('pages',undefined)
      place=fitKitLogo(o,brand.mark,initial)
      put('logo',brand.mark)
      put('brandSlot',true)
    }
    for(const key of prints) put(key,brand.mark)
  }
  // The landscape and the flavor line are parts of the demo brand.
  if(branded && (brand.mark || palette.length)) {
    if(o.art) put('art',false)
    if(demo && initial && o.caption===initial.caption) put('caption','')
  }
  const color=o.color?.toLowerCase()
  const stock=initial?.kind===o.kind && initial.color?.toLowerCase()===color &&
    (demo || mogupColors().has(o.kind+color) || formerColors.has(color) || brand.previous.includes(color))
  if(palette.length && branded && !isDevice(o) && (cleared.has('color') || appliedColor || stock)) {
    const next=kitGoodsColor(o,roles,index,spot,logo && brand.mark), from=o.color
    if(isMogupMark(o.logo)) {
      const mark=o.logo
      setMaterialColor(o,'color',next)
      if(o.logo!==mark) fields.logo=[mark,o.logo]
    } else o.color=next
    if(from!==next) fields.color=[from,next]
    o.appliedKitColor=next
    // Handles, pockets and rings of a sample follow its color.
    const own=key=>cleared.has(key) || (initial?.kind===o.kind && o[key]===initial[key])
    if(products[o.kind]?.shape==='tote' || products[o.kind]?.shape==='folder') {
      if(own('cap')) put('cap',next===roles.light ? roles.main : roles.light)
      if(products[o.kind].shape==='folder' && own('ring')) put('ring',next)
    }
  }
  if(!ownPages) for(const key of extraKeys(o)) {
    if(uploads.has(o[key]) || isMogupMark(o[key])) continue
    const was=sheet[key] && kitText(o,key,brand,o.appliedKitColor,sheet[key],roles)
    if(was) texts[key]=was
  }
  if(Object.keys(fields).length || Object.keys(texts).length) o.fromKit={fields,texts,...(place && {place})}
  return JSON.stringify(o)!==before
}
// The plain background of a sample takes a tone of the main color of the kit.
// A photo, a picture and a color a person has picked stay; so do the light and the surroundings.
function kitGround(s,roles,index,initial,demo) {
  const last=s.kitGround
  let ours=false
  delete s.kitGround
  if(s.mode!=='studio' || s.bg!==6 || s.treatment) return
  if(last && s.ground===last.now) { s.ground=last.was;ours=true }
  ours ||= initial?.mode==='studio' && initial.ground===s.ground && (demo || mogupColors().has(s.ground) || formerColors.has(s.ground))
  if(!ours || !roles) return
  const now=kitGroundColor(s.items.filter(o=>!o.hidden && /^#[0-9a-f]{6}$/i.test(o.color)).map(o=>o.color),roles,index)
  if(now===s.ground) return
  s.kitGround={was:s.ground,now}
  s.ground=now
}
// A print, a logo or lettering the person has put on a product.
const ownArtwork=(s,old)=>s.items.some(o=>o.pages?.some(id=>uploads.has(id)) ||
  layerKeys(o).some(key=>uploads.has(o[key]) && !old.has(o[key]) && !isMogupMark(o[key])))
// Puts a brand on frames. Everything goes through the journal, so one undo takes it all back.
function applyBrand(list,brand,from,journal,serial=0) {
  let kept=0, own=0
  const old=new Map(), roles=brand.colors.length ? kitRoles(brand.colors) : null
  for(const f of list) {
    const p=from(f)
    // Graphics, and the marks of this same kit, stay where the person has put them.
    const placed=id=>kitRole(id)==='graphic' || kitRole(id) && brand.assets.includes(id)
    if(!old.has(p)) old.set(p,{ids:new Set([...caseBrandIds(p)].filter(id=>!placed(id))),colors:(p.colors || []).map(c=>String(c).toLowerCase())})
    const next=copy(f.s), {ids,colors}=old.get(p)
    const changed=next.items.map((o,i)=>applyKitItem(o,{...brand,previous:colors},
      {old:ids,demo:!!p.brand,palette:brand.colors,roles,index:serial,spot:i,initial:f.history?.[0]?.s?.items?.[i]})).some(Boolean)
    serial++
    if(!changed) {
      if(!next.items.some(o=>o.fromKit)) { kept++;if(ownArtwork(next,ids)) own++ }
      continue
    }
    kitGround(next,roles,serial-1,f.history?.[0]?.s,!!p.brand)
    const follow=!f.coverPinned && f.selected===f.picked
    // The frame's own undo knows this step too, for when later edits have taken the place of the common one.
    journal.set(f,'undo',[...(f.undo || []),{s:f.s,picked:f.picked}].slice(-60))
    journal.set(f,'redo',[])
    journal.set(f,'s',next)
    const history=[...f.history,{s:copy(next),label:english('brandImport.brandKit')}]
    journal.set(f,'history',history)
    journal.set(f,'picked',history.length-1)
    if(follow) journal.set(f,'selected',history.length-1)
  }
  return {kept,own}
}
// The case itself takes the brand too, so the next frame and the brand setup start from it.
// What the last kit gave is taken back first, so a kit without a logo or colors leaves no old ones.
function applyBrandToCase(p,brand,journal) {
  const old=caseBrandIds(p), before={}, now={}
  for(const [key,[was,given]] of Object.entries(p.fromKit || {}))
    if(JSON.stringify(p[key])===JSON.stringify(given)) journal.set(p,key,was)
  for(const key of ['kit','mark','brandAssets','colors','fonts','brandKit']) before[key]=p[key]
  if(brand.id) journal.set(p,'brandKit',brand.id)
  if(brand.mark) {
    journal.set(p,'kit',[...new Set([...brand.assets,...(p.kit || []).filter(id=>!old.has(id))])])
    journal.set(p,'mark',brand.mark)
    journal.set(p,'brandAssets',[...brand.assets])
  }
  if(brand.colors.length) journal.set(p,'colors',[...brand.colors])
  if(brand.fonts.heading || brand.fonts.body) journal.set(p,'fonts',{...brand.fonts})
  for(const key in before) if(p[key]!==before[key]) now[key]=[before[key],p[key]]
  journal.set(p,'fromKit',now)
}
// The face of a kit is a small copy of its board: logo, fonts, cutouts, palette and name.
// The library and the choice of a kit share it.
function kitFaceCard(kit,note='') {
  const entries=(kit.entries || []).filter(kitThumb), entry=entries.find(e=>!e.role), rest=entries.filter(e=>e!==entry)
  const type=role=>'<span class="kitSide"><b style="font-family:'+kitFace(brandFont(kit.fonts,role) || kit.fonts[role])+'">Aa</b></span>'
  const fonts=['heading','body'].filter(role=>kit.fonts?.[role]).map(type)
  const cutouts=rest.map(e=>'<span class="kitSide'+kitTone(e)+'"><img alt="" src="'+esc(kitThumb(e))+'"></span>')
  const sides=[...fonts.slice(0,cutouts.length ? 1 : 2),...cutouts].slice(0,2).join('')
  return '<span class="kitCover'+(entry ? kitTone(entry) : '')+'">'+
    (entry ? '<img alt="" src="'+esc(kitThumb(entry))+'">' : '<b>'+esc(kit.title.trim().slice(0,2) || '·')+'</b>')+'</span>'+
    (sides && '<span class="kitSides">'+sides+'</span>')+
    '<span class="kitStrip">'+(kit.colors || []).slice(0,6).map(c=>'<i style="background:'+esc(c)+'"></i>').join('')+'</span>'+
    '<span class="kitName"><span class="clip">'+esc(kit.title)+'</span>'+(note ? '<small>'+esc(note)+'</small>' : '')+'</span>'
}
// One option needs no choice.
function chooseCard(heading,options,face,done,summary='') {
  if(options.length===1) return done(options[0])
  modal(heading,summary+'<div class="kitCards kitPick">'+options.map((option,i)=>
    '<div class="kitCard"><button type="button" data-pick="'+i+'" title="'+esc(option.title || option.name || '')+'">'+face(option)+'</button></div>').join('')+'</div>',null)
  for(const b of dlg.querySelectorAll('[data-pick]')) b.onclick=()=>{dlg.close();done(options[+b.dataset.pick])}
}
// The kit this case wears now.
const wearsKit=(p,kit)=>!!(kit.id && kit.id===p.brandKit) || !!kit.entries?.some(e=>e.uploadId && e.uploadId===p.mark)
// Puts a kit into the open brand setup of a case. What an earlier kit gave leaves with it, the person's own stays.
function setupKit(kit,fonts,palette,chosen) {
  const given=(key,own)=>{
    const [was,now]=project.fromKit?.[key] || []
    return now!==undefined && JSON.stringify(now)===JSON.stringify(project[key]) ? was : own
  }
  brief.brandKit=kit
  brief.colors=[...(palette.length ? palette : given('colors',project.colors) || [])]
  brief.colorSources=[]
  brief.fonts={...(fonts.heading || fonts.body ? fonts : given('fonts',project.fonts))}
  brief.newAssets=[...chosen]
  // Stored before the previews are drawn: they keep a temporary picture among the uploads, and the ids are numbered by count.
  kitBrand(kit)
  setupBrand()
  const logo=kitLogo({entries:chosen})
  if(logo) return chooseBrandAsset(brandChoices(brief).findIndex(e=>e.img===logo.img))
  if(brief.logoUrl) URL.revokeObjectURL(brief.logoUrl)
  brief.logoUrl=null
  brief.logo=brief.ownLogo=given('mark',project.mark) || null
  brief.image=uploads.get(brief.logo) || null
  refreshCase()
}
// The brand as it stands in the setup, with everything the person has changed there.
function setupBrand() {
  const {brandKit,logo,newAssets}=brief
  const id=entry=>brandImageId(brandKit.entries?.find(e=>e.img===entry.img) || entry), picked=newAssets.find(e=>e.img===logo)
  return {...kitBrand(brandKit),colors:kitHexes(brief),fonts:brief.fonts,assets:newAssets.map(id),
    mark:picked ? id(picked) : typeof logo==='string' && logo!==brief.ownLogo ? logo : null}
}
// A frame of the case as the setup will leave it.
function setupPreview(f,index) {
  const draft={...f}
  applyBrand([draft],setupBrand(),()=>project,{set:(o,k,v)=>{o[k]=v}},index)
  return draft.s
}
// Nothing on the frames can take this kit. The person learns why and what to add; the frames stay as they were.
function kitChangesNothing(kit,brand,own,{logo,keep}) {
  if(!own && !brand.mark) return askKitLogo(kit,kitReady(kit) ? tr('library.nothingFitsWithoutALogo') :
    kit.pdf && !kit.entries ? tr('library.kitPagesNotChosen') : tr('library.kitIsEmpty'),logo,kitReady(kit) && keep)
  modal(tr('library.kitChangesNothing'),'<p>'+(own ? tr('library.framesHaveYourArtwork') : tr('library.noPlaceForTheKit'))+'</p>'+
    row(btn('close',tr('hdri.close'),'outline'),keep && kitReady(kit) ? '<button type="button" class="primary" id="kitKeep">'+tr('library.keepForNewFrames')+'</button>' : ''),null)
  if($('#kitKeep')) $('#kitKeep').onclick=()=>{dlg.close();keep()}
}
// The kit has no logo: it can come from the pages of its PDF or from a file.
function askKitLogo(kit,text,done,keep) {
  const pages=!!kit.pdf, chosen=kit.selected?.length && kit.entries
  modal(tr('library.kitHasNoLogo'),'<p>'+text+'</p>'+
    row(keep ? '<button type="button" class="outline" id="kitKeep">'+tr('library.keepForNewFrames')+'</button>' : '',
      '<button type="button" class="'+(pages ? 'outline' : 'primary')+'" id="kitLogoFile">'+icon('ImageUpload',15)+tr('flow.uploadLogo')+'</button>',
      pages ? '<button type="button" class="primary" id="kitLogoPages">'+(chosen ? tr('library.takeLogoFromPdf') : tr('brandImport.choosePages'))+'</button>' : '')+
    '<input type="file" id="kitLogoInput" accept="image/png,image/webp,image/jpeg,image/svg+xml" hidden>',null)
  if(keep) $('#kitKeep').onclick=()=>{dlg.close();keep()}
  // Pages nobody has chosen yet have to be read first.
  if(pages) $('#kitLogoPages').onclick=()=>chosen ? openKitPages(kit,entry=>done(brandImageId(entry))) : openPdf(kit.pdf,kit)
  const input=$('#kitLogoInput')
  $('#kitLogoFile').onclick=()=>input.click()
  input.onchange=async()=>{
    const [file]=input.files
    if(!file) return
    try {
      const img=await decodeArtwork(file,await importFormat(file))
      if(!input.isConnected || !dlg.open) return img.close?.()
      const id=saveLogoToLibrary(img,file.name,kit.title,null,kit)
      dlg.close()
      done(id)
    } catch(error) { toast(error.name==='Error' ? error.message : tr('importRouter.couldNotReadTheFile')) }
  }
}
// "Apply brand kit" on a case.
function applyKitToCase(p=project) {
  const kits=[...brandKits].reverse()
  if(!kits.length) return brandLibrary()
  chooseCard(tr('library.applyBrandKit'),kits,kit=>kitFaceCard(kit),kit=>libraryGroups.applyKit(kit,p))
}
// "Apply to case" on the board of a kit.
function applyKitFromBoard(kit) {
  const cases=projects.filter(p=>p.kind!=='draft' && p.frames.length).sort((a,b)=>(b.opened || 0)-(a.opened || 0))
  chooseCard(tr('brandImport.applyToCase'),cases,p=>'<span class="kitCover kitPhoto"><img alt="" src="'+thumb((p.frames.find(f=>f.show) || p.frames[0]).s)+'"></span><span class="kitStrip"></span>'+
    '<span class="kitName"><span class="clip">'+esc(projectName(p))+'</span><small>'+frameCount(p.frames.length)+'</small></span>',p=>libraryGroups.applyKit(kit,p))
}
