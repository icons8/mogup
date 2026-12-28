// The draft belongs to the tool, not to the currently selected frame.
const artworkDraft = { preset:'minimal', idea:'', canvas:document.createElement('canvas'), busy:false, status:'' }
artworkDraft.canvas.width = artworkDraft.canvas.height = 1024
// When the graphics process dies, the browser blanks every canvas and gives it back empty a moment later.
// The PNG survives: Use artwork takes it, and the canvas is drawn again from it.
artworkDraft.canvas.getContext('2d', { willReadFrequently:true })
function keepArtwork() {
  // Until the canvas is back, nothing can be drawn in it: the last picture stays.
  if (artworkDraft.png && artworkDraft.canvas.getContext('2d').isContextLost()) return
  artworkDraft.png = new Promise(done => artworkDraft.canvas.toBlob(done, 'image/png'))
}
artworkDraft.canvas.addEventListener('contextrestored', async () => {
  const png = await artworkDraft.png
  if (png) artworkDraft.canvas.getContext('2d').drawImage(await createImageBitmap(png), 0, 0)
  artworkDraft.refresh?.()
})
function artworkVariant() {
  const c = artworkDraft.canvas.getContext('2d'), n = 1024, rand = (a,b) => a + Math.random()*(b-a)
  c.clearRect(0,0,n,n)
  const palettes = [['#242d39','#e58669','#e7c98c'],['#284f46','#d6a449','#f0d4bc'],['#4d456e','#d5817d','#edc879']]
  const colors = palettes[Math.floor(Math.random()*palettes.length)]
  c.lineCap='round'
  if (artworkDraft.preset === 'minimal') {
    c.strokeStyle=colors[0]; c.lineWidth=rand(12,22)
    c.beginPath(); c.arc(512,490,rand(230,290),rand(0,1),rand(4.4,5.5)); c.stroke()
    c.fillStyle=colors[1]; c.beginPath(); c.arc(rand(440,600),rand(350,570),rand(90,140),0,Math.PI*2); c.fill()
    c.strokeStyle=colors[2]; c.lineWidth=32; c.beginPath(); c.moveTo(280,710); c.lineTo(744,710); c.stroke()
  } else if (artworkDraft.preset === 'abstract') {
    for(let i=0;i<6;i++) {
      c.save(); c.translate(rand(300,724),rand(300,724)); c.rotate(rand(-1,1)); c.fillStyle=colors[i%3]
      c.beginPath(); c.ellipse(0,0,rand(90,220),rand(45,130),0,0,Math.PI*2); c.fill(); c.restore()
    }
  } else {
    c.strokeStyle=colors[0]; c.lineWidth=16
    for(let i=0;i<5;i++) { c.beginPath(); c.moveTo(220,300+i*100); c.bezierCurveTo(390,rand(100,400)+i*80,620,rand(200,500)+i*80,804,300+i*100); c.stroke() }
    c.fillStyle=colors[1]; c.beginPath(); c.arc(rand(390,640),rand(400,610),80,0,Math.PI*2); c.fill()
  }
  artworkDraft.status=''
}
artworkVariant()
function openArtwork(destination) {
  const d=artworkDraft
  if (destination && d.busy) return toast(tr('artwork.waitForTheCurrentGeneration'))
  if (destination) artworkVariant()
  modal(tr('artwork.createArtwork'), '<div id="artwork"><label>'+tr('artwork.style')+'<select id="artPreset"><option value="minimal">'+tr('artwork.minimal')+'</option><option value="abstract">'+tr('artwork.abstract')+'</option><option value="lines">'+tr('artwork.lines')+'</option></select></label><div class="artPreview"><canvas width="1024" height="1024" aria-label="'+tr('artwork.artworkPreview')+'"></canvas></div><button id="artVariant" class="outline">'+tr('artwork.anotherVariant')+'</button><label>'+tr('artwork.yourIdeaForChatgpt')+'<textarea id="artIdea" maxlength="1800" placeholder="'+tr('artwork.forExampleOrangeFlowersIn')+'"></textarea></label><button id="artAI" class="outline">'+tr('artwork.createFromDescriptionChatgpt')+'</button><small id="artHint"></small><p id="artStatus" role="status"></p><button id="artUse" class="primary">'+tr('artwork.useArtwork')+'</button></div>', null)
  keepArtwork()
  const root=$('#artwork'), preview=root.querySelector('canvas'), preset=$('#artPreset'), idea=$('#artIdea')
  const render=()=>{
    if(!root.isConnected) return
    preview.getContext('2d').clearRect(0,0,1024,1024)
    preview.getContext('2d').drawImage(d.canvas,0,0)
    root.querySelector('#artStatus').textContent=d.status
    const connected=connections.some(c=>c.provider==='codex')
    root.querySelector('#artAI').disabled=d.busy || !connected
    root.querySelector('#artHint').textContent=connected ? tr('artwork.theRequestUsesYourChatgpt') : tr('artwork.connectChatgptInSettingsTo')
    root.querySelector('#artVariant').disabled=d.busy
    root.querySelector('#artUse').disabled=d.busy
    if (destination) root.querySelector('#artUse').textContent=tr('editing.add')+' · '+destination.label
    preset.disabled=d.busy
  }
  d.refresh=render
  preset.value=d.preset; idea.value=d.idea
  idea.oninput=()=>{d.idea=idea.value}
  preview.addEventListener('contextrestored',render)
  preset.onchange=()=>{d.preset=preset.value; artworkVariant(); keepArtwork(); render()}
  root.querySelector('#artVariant').onclick=()=>{artworkVariant(); keepArtwork(); render()}
  root.querySelector('#artAI').onclick=async()=>{
    if (!d.idea.trim()) {d.status=tr('artwork.describeTheArtworkToGenerate'); return render()}
    d.busy=true; d.status=tr('artwork.creatingArtworkThePreviousVariant'); render()
    try {
      const response=await fetch('/artwork',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({idea:d.idea,preset:d.preset,sender:roleModel('sender')})})
      if(!response.ok) throw Error((await response.json()).error || tr('artwork.couldNotCreateTheArtwork'))
      const image=await createImageBitmap(await response.blob())
      const c=d.canvas.getContext('2d'); c.clearRect(0,0,1024,1024)
      const k=Math.min(1024/image.width,1024/image.height), w=image.width*k, h=image.height*k
      c.drawImage(image,(1024-w)/2,(1024-h)/2,w,h); image.close(); keepArtwork()
      d.status=''
    } catch(e) {d.status=e.message || tr('artwork.couldNotCreateTheArtwork2')}
    finally {d.busy=false; d.refresh?.()}
  }
  root.querySelector('#artUse').onclick=()=>{
    const button=root.querySelector('#artUse')
    button.disabled=true
    d.png.then(async blob=>{
      if (!root.isConnected || !dlg.open) return
      if (!blob) {d.status=tr('artwork.couldNotPrepareTheImage'); return render()}
      const file=new File([blob], tr('artwork.artworkPng'), {type:'image/png'})
      if (!destination) return openImportRouter(file)
      try {
        const image=await createImageBitmap(blob)
        if (!root.isConnected || !dlg.open) return image.close()
        destination.place(()=>storeBrandImage(image,file.name))
      } catch { d.status=tr('artwork.couldNotPrepareTheImage') }
      render()
    })
  }
  render()
}
document.addEventListener('click',e=>{if(e.target.closest('.artworkOpen')) openArtwork()})

// Capture the destination before opening a file picker, a kit or a generator.
// An undo, deletion or frame change invalidates it. Selecting a neighbour does not.
function selectionAction(action) {
  if (action==='comment') return commentSelection()
  if (action==='backLabel') {
    // The menu belongs to the object, so it works from any tab.
    panel='material'
    openSceneGroup('artwork')
    if (current().backLabelOpen) return redraw()
    return backLabelAction('backLabelToggle',current(),cur.s)
  }
  const frame=cur, item=current(), key=selected, layer=item.layers[key]
  const hit=selectedFace?.item===item && selectedFace.part===part && faceInView(selectedFace) ? selectedFace.hit : null
  const name=(item.displayName || kindName(item.kind))+' '+(obj+1)
  const label=layer && !samplePlace(item,layer) ? tr('artwork.newLayer')+' · '+name : name
  const valid=()=>page==='editor' && frame===cur && cur.s.items.includes(item) && !item.hidden &&
    (!layer || (item.layers[key]===layer && item[key]))
  const stale=()=>toast(tr('artwork.objectOrLayerChangedSelect'))

  function apply(getId, destination, surface) {
    if (!valid()) return stale()
    const id=getId()
    if (!id) return stale()
    dlg.close()
    obj=cur.s.items.indexOf(item)
    selected='object'
    part=0
    adding=cameraMode=false
    pop=''
    panel='item'
    tool='select'
    if (destination==='screen') return applyScreenPages(item,[id],true)
    if (destination==='sticker') return addBodySticker(item,id,null,layer)
    const anchor=layer?.anchor || surface?.anchor
    const point=surface?.slot===0 ? surface.uv : null
    addPrint(id,null,point,anchor,layer)
  }
  function place(getId) {
    if (!valid()) return stale()
    if (layer) return apply(getId,layer.sticker?'sticker':'print')
    if (hit?.anchor) return apply(getId,'print',hit)
    const choices=[]
    if (formats[item.kind]) choices.push(['screen',isDevice(item)?tr('artwork.replaceScreen'):tr('artwork.replaceArtwork')])
    if (canSticker(item)) choices.push(['sticker',hasStrap(item) ? tr('app.strapArtwork') : tr('artwork.stickerOnTheBack')])
    if (!isDevice(item)) choices.push(['print',tr('artwork.newArtworkLayer')])
    if (!hit && canPlaceOnFace(item,'logo') && (parts[item.kind].length>1 || formats[item.kind]))
      choices.push(['pick',tr('artwork.pickASpotOnThe')])
    if (choices.length===1) return apply(getId,choices[0][0],hit)
    modal(tr('artwork.chooseASurface'),'<strong>'+esc(name)+'</strong>'+
      choices.map(([id,text])=>'<button class="outline" data-surface="'+id+'">'+text+'</button>').join(''),null)
    for (const button of dlg.querySelectorAll('[data-surface]')) button.onclick=()=>{
      if (button.dataset.surface!=='pick') return apply(getId,button.dataset.surface,hit)
      dlg.close()
      if (!valid()) return stale()
      obj=cur.s.items.indexOf(item)
      selected='object'
      placingLayer={item,place:surface=>apply(getId,'print',surface)}
      draw()
    }
  }

  if (action==='generate') return openArtwork({label,place})
  if (action==='brand') return pickBrandArtwork(label,place)
  const input=document.createElement('input')
  input.type='file'
  input.accept='image/*,.svg'
  input.onchange=async()=>{
    const file=input.files[0]
    if (!file) return
    try {
      const image=await decodeArtwork(file,await importFormat(file))
      place(()=>storeBrandImage(image,file.name))
    } catch (error) {
      toast(error.name==='Error' ? error.message : tr('artwork.cannotOpenImage'))
    }
  }
  input.click()
}
