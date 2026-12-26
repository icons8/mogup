// Material authoring v1. Signed slopes in shared tangent RG, no baked color/shadow.
function surfaceLayerKeys(o) {
  return Object.keys(o.layers||{}).filter(k=>o[k] && (k==='logo'||k==='caption'||k.startsWith('print')) && !o.layers[k].anchor && !o.layers[k].sticker)
}
function activeLayerFinish(o,k) { const f=o.layers?.[k]?.press;return f?.v===1?f:null }
function hasPress(o){return surfaceLayerKeys(o).some(k=>activeLayerFinish(o,k)?.depth)}
function pressSpan(o){
  const p=products[o.kind], aspect=2048/(printScale(o.kind)*printWindow(o.kind).height)
  // For unmeasured legacy models use an explicit 100mm reference-height convention.
  let h=p?.profile?p.profile.at(-1)[1]-(p.shape==='pen'?penTip(p.profile)[1]:0):p?.size?.[1]??100
  return [h*aspect*ownScale(o),h*ownScale(o,o.height)]
}
function pressMap(o,atlas) {
  if(!hasPress(o)) return atlas
  const w=1024,h=512, size=w*h, [spanX,spanY]=pressSpan(o),px=spanX/w,py=spanY/h,wrap=!!products[o.kind]?.profile||['cup','can','bottle'].includes(o.kind)
  const data=atlas?.data||new Uint8Array(size*4), H=new Float32Array(size)
  const d=(x,n)=>((x%n)+n)%n
  const ix=x=>wrap?d(x,w):Math.max(0,Math.min(w-1,x)),iy=y=>Math.max(0,Math.min(h-1,y))
  for(const k of surfaceLayerKeys(o)){
    const f=activeLayerFinish(o,k)
    if(!f?.depth)continue
    const c=surface(w,h); c.drawImage(print(o,false,null,0,k).canvas,0,0,w,h)
    const src=c.getImageData(0,0,w,h).data
    const a=new Float32Array(size),b=new Float32Array(size),filtered=new Float32Array(size)
    for(let i=0;i<size;i++)a[i]=src[4*i+3]/255
    // Separable Gaussian shoulder in surface mm. UV atlas wraps only on round products.
    const axis=(from,to,sigma,horiz)=>{const radius=Math.min(32,Math.max(1,Math.ceil(2.7*sigma))),ker=Array.from({length:2*radius+1},(_,i)=>Math.exp(-.5*((i-radius)/sigma)**2)),s=ker.reduce((x,y)=>x+y)
      for(let y=0;y<h;y++)for(let x=0;x<w;x++){let sum=0;for(let j=-radius;j<=radius;j++)sum+=ker[j+radius]*from[horiz?y*w+ix(x+j):iy(y+j)*w+x];to[y*w+x]=sum/s}}
    const shoulder=Math.max(.04,Math.min(1.6,Number(f.shoulder)||.35)),depth=Math.max(-.75,Math.min(.75,Number(f.depth)||0))
    axis(a,b,Math.max(.45,.5*shoulder/px),true);axis(b,filtered,Math.max(.45,.5*shoulder/py),false)
    for(let i=0;i<size;i++)H[i]+=f.profile==='rim'?-Math.abs(depth)*4*filtered[i]*(1-filtered[i]):depth*filtered[i]
  }
  const oldN=atlas?(o.normalMap||0)/100:0, clamp=x=>Math.max(-1,Math.min(1,x))
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){let i=y*w+x,j=4*i
    const sx=-(H[y*w+ix(x+1)]-H[y*w+ix(x-1)])/(2*px),sy=(H[iy(y+1)*w+x]-H[iy(y-1)*w+x])/(2*py)
    data[j]=Math.round(127.5*(1+clamp(sx+(data[j]/127.5-1)*oldN)))
    data[j+1]=Math.round(127.5*(1+clamp(sy+(data[j+1]/127.5-1)*oldN)))
    if(!atlas){data[j+2]=128;data[j+3]=o.glass?255:0}
  }
  return {w,h,data,press:true}
}
const canLogoFinish=o=>!!o&&!o.hidden&&!o.glass&&canPlaceOnFace(o,'logo')
const pressMode=f=>!f?.depth?'off':f.profile==='rim'?'rim':f.depth>0?'up':'down'
const pressDefaults=()=>({v:1,depth:0,shoulder:.35,fill:1,profile:'solid'})
// The panel edits the selected artwork. With the whole object selected it keeps the last one, then the logo.
let finishPick={}
function finishTarget(o){
  const keys=surfaceLayerKeys(o)
  if(keys.includes(selected))finishPick={obj,key:selected}
  else if(selected&&selected!=='object'&&selected!=='art'&&o[selected])return null
  if(finishPick.obj===obj&&keys.includes(finishPick.key))return finishPick.key
  return keys.includes('logo')?'logo':keys.find(k=>printImage(o[k]))||keys[0]||null
}
function pressRange(key,label,value,lo,hi,unit=''){
  return '<label class="amount">'+label+'<span><output>'+value+'</output>'+unit+'</span><input type="range" aria-label="'+label+
    '" data-press="'+key+'" min="'+lo+'" max="'+hi+'" value="'+value+'" style="--p:'+100*(value-lo)/(hi-lo)+'%"></label>'
}
function finishTiles(mode){
  const mark='<svg aria-hidden="true" viewBox="-40 -40 715 666"><path d="'+mogupPath+'"/></svg>'
  const tiles=[['off',tr('printFinish.inkTile')],['up',tr('printFinish.emboss')],['down',tr('printFinish.deboss')],['rim',tr('printFinish.outline')]]
  return '<div class="logoFinishes">'+tiles.map(([id,label])=>btn('logoFinish:'+id,'<i class="press-'+id+'">'+mark+'</i><span>'+label+'</span>',id===mode?'on':'')
    .replace('<button','<button aria-pressed="'+(id===mode)+'"')).join('')+'</div>'
}
const pressDepth=f=>!f?.depth?'':pressRange('depth',tr('printFinish.depth'),Math.max(1,Math.round(Math.abs(f.depth)/.0075)),1,100)
function logoFinishPanel(o){
  if(!canLogoFinish(o))return ''
  const k=finishTarget(o),f=k?activeLayerFinish(o,k):null,mode=k?pressMode(f):'',keys=surfaceLayerKeys(o)
  return section(title(tr('printFinish.logoFinish')),
    k&&keys.length>1?'<select id="finishLayer" aria-label="'+tr('printFinish.artworkToFinish')+'">'+keys.map(x=>'<option value="'+x+'"'+(x===k?' selected':'')+'>'+esc(layerName(o,x))+'</option>').join('')+'</select>':'',
    finishTiles(mode),
    !k?'<small>'+(layerKeys(o).some(x=>x!=='art')?tr('printFinish.movedArtwork'):tr('printFinish.addLogoFirst'))+'</small>'+btn('logoFinish:add',icon('Plus',16)+tr('printFinish.addLogo'),'outline'):
      pressDepth(f)+
      pressRange('fill',tr('printFinish.ink'),Math.round(100*(f?.fill??1)),0,100,'%'))
}
// Rarely needed, so it stands with the other fine settings below the material library.
function pressEdge(o){
  const k=canLogoFinish(o)?finishTarget(o):null,f=k&&activeLayerFinish(o,k)
  return f?.depth?pressRange('shoulder',tr('printFinish.edgeWidth'),Math.round((f.shoulder??.35)*100)/100,.04,1.6,' mm').replace('<input','<input step="0.01"'):''
}
// The plus menu on the canvas is rebuilt with every redraw. This remembers what it showed: '', 'items' or 'effect'.
let plusView=''
const canPlusEffect=o=>canLogoFinish(o)&&surfaceLayerKeys(o).includes(selected)
const plusSliding=()=>!!document.querySelector('#selectionMenu:popover-open [data-dirty]')
function plusEffect(o){
  return btn('logoFinish:items',icon('ChevronLeft',16)+tr('printFinish.effect'),'menuBack',tr('printFinish.backToMenu'))+
    finishTiles(pressMode(activeLayerFinish(o,selected)))+pressDepth(activeLayerFinish(o,selected))
}
function reopenPlus(focus){
  const menu=document.querySelector('#selectionMenu')
  if(!menu||!plusView)return
  menu.style.animation='none'
  menu.showPopover()
  if(focus)menu.querySelector(focus)?.focus({preventScroll:true})
}
function plusFocus(){
  const el=document.activeElement?.closest('#selectionMenu [data-do],#selectionMenu [data-press]')
  return el&&(el.dataset.do?'[data-do="'+el.dataset.do+'"]':'[data-press="'+el.dataset.press+'"]')
}
document.addEventListener('toggle',e=>{
  if(e.target.id==='selectionMenu'&&e.newState==='closed'&&e.target.isConnected){
    const keyboard=!!plusView
    plusView=''
    if(e.target.querySelector('.logoFinishes'))showGizmos()
    if(keyboard&&document.activeElement===document.body)document.querySelector('.selectionAdd')?.focus()
  }
},true)
document.addEventListener('pointerdown',e=>{if(plusView&&!e.target.closest('#selectionMenu,.selectionAdd'))plusView=''},true)
function logoFinishAction(val,o){
  if(!canLogoFinish(o))return
  if(val==='effect'||val==='items'){
    plusView=val
    showGizmos()
    document.querySelector('#selectionMenu [data-do="logoFinish:'+(val==='items'?'effect':pressMode(activeLayerFinish(o,selected)))+'"]')?.focus({preventScroll:true})
    return
  }
  if(val==='open'){
    pop='';adding=false;panel='material';redraw();$('#panel').scrollTop=0
    if(innerWidth<=750)$('#panel').scrollIntoView()
    return
  }
  const k=finishTarget(o)
  if(!k){adding=false;openSceneGroup('artwork');printAction('layers');return}
  if(!['off','up','down','rim'].includes(val)||val===pressMode(activeLayerFinish(o,k)))return
  const flowed=flowsNow(o,k)
  change(()=>{
    const layer=o.layers[k],f=layer.press=activeLayerFinish(o,k)||pressDefaults()
    // Full ink hides the relief, so a first press starts blind. An ink level the person chose stays.
    if(val==='off')f.fill=1
    else if(!f.depth&&(f.fill??1)===1)f.fill=0
    f.profile=val==='rim'?'rim':'solid'
    f.depth=val==='off'?0:(val==='up'?1:-1)*(Math.abs(f.depth)||.25)
  })
  if(flowed)finishStays(o,k)
}
// A relief or thin ink can't go over an edge: the artwork keeps to its own side until the finish is plain ink again.
const flowsNow=(o,k)=>models[obj]?.item===o&&!!flowPieces(models[obj],o,k)
const finishStays=(o,k)=>{if(wrapPressConflict(o,k))toast(tr('printFinish.staysOnOneSide'))}
document.addEventListener('input',e=>{
  const el=e.target,key=el.dataset.press,o=current()
  if(!key||page!=='editor'||!canLogoFinish(o)||!Number.isFinite(el.valueAsNumber))return
  const k=finishTarget(o);if(!k)return
  if(!el.dataset.dirty){record();el.dataset.dirty='true';if(flowsNow(o,k))el.dataset.flowed=k}
  const f=o.layers[k].press=activeLayerFinish(o,k)||pressDefaults(),v=el.valueAsNumber
  if(key==='depth')f.depth=(f.depth<0?-1:1)*v*.0075
  if(key==='shoulder')f.shoulder=v
  if(key==='fill')f.fill=v/100
  markDirty();document.querySelectorAll('[data-press="'+key+'"]').forEach(x=>syncAmount(x,v));motionDraw()
})
document.addEventListener('change',e=>{
  if(e.target.id==='finishLayer'&&current()){selected=e.target.value;return redraw()}
  if(e.target.dataset.press&&e.target.dataset.dirty){
    const k=e.target.dataset.flowed
    delete e.target.dataset.dirty;delete e.target.dataset.flowed;updateFramePreview()
    if(k&&current())finishStays(current(),k)
  }
})
