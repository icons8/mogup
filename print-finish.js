// Material authoring v1. Signed slopes in shared tangent RG, no baked color/shadow.
function surfaceLayerKeys(o) {
  return Object.keys(o.layers||{}).filter(k=>o[k] && (k==='logo'||k==='caption'||k.startsWith('print')) && !o.layers[k].anchor && !o.layers[k].sticker)
}
function activeLayerFinish(o,k) { const f=o.layers?.[k]?.press;return f?.v===1?f:null }
// Screen or pad print on a finished thing: the ink stands a hair above the surface and its edge catches the light.
// Authored on new frames only. The panel still calls it plain ink, and it may run over an edge like plain ink.
function raiseInk(o){
  const p=products[o.kind]
  if(!inkStands(o,p))return
  for(const k of surfaceLayerKeys(o))o.layers[k].press??={v:1,depth:.05,shoulder:.1,fill:1,profile:'solid',thin:1}
}
// Sheets, signs, screens and films are printed flat before they become the thing.
function inkStands(o,p){
  if(!p)return ['box','can','cup','bottle'].includes(o.kind)
  if(p.shape==='box')return p.style!=='pouch' && surfaceLayerKeys(o).join()==='logo'
  return ['bottle','cup','pen','tube','band','keyring','garment','tote'].includes(p.shape)
}
// Ink on bare metal is paint over it: a color of its own, not a tinted mirror. Only the raised ink of new frames.
// Bare metal starts above 14, the metal of Satin: Matte, Satin and Gloss share one print, a click between them doesn't paint it again.
// On foil paper and a foil book all of the print is paint: a print that covers the foil of a book comes out black in the render.
function inkOnMetal(o){return !o.glass&&metalOf(o)>14&&(o.foil&&(metalSleeps(o)||o.kind==='book')&&!paperFinishRecipe(o)&&!catalogRecipe(o)&&!selectedShellFinish(o)||!metalSleeps(o)&&surfaceLayerKeys(o).some(k=>activeLayerFinish(o,k)?.thin))}
function hasPress(o){return surfaceLayerKeys(o).some(k=>activeLayerFinish(o,k)?.depth)}
function pressSpan(o){
  const p=products[o.kind], aspect=2048/(printScale(o.kind)*printWindow(o.kind).height)
  // For unmeasured legacy models use an explicit 100mm reference-height convention.
  let h=p?.profile?p.profile.at(-1)[1]-(p.shape==='pen'?penTip(p.profile)[1]:0):p?.size?.[1]??100
  return [h*aspect*ownScale(o),h*ownScale(o,o.height)]
}
// A small logo on a long thing gets few rows of a map this wide: there the map takes more of them.
// Elsewhere it keeps its size, a larger one only opens slower.
function pressSize(o,atlas){
  const w=1024;let h=512
  if(atlas||bubbleReliefActive(o)||!surfaceLayerKeys(o).some(k=>activeLayerFinish(o,k)?.thin))return [w,h]
  const [spanX,spanY]=pressSpan(o)
  while(h<2048&&spanY/h>2.5*spanX/w)h*=2
  return [w,h]
}
function pressMap(o,atlas) {
  if(!hasPress(o)) return atlas
  const [w,h]=pressSize(o,atlas), size=w*h, [spanX,spanY]=pressSpan(o),px=spanX/w,py=spanY/h,wrap=!!products[o.kind]?.profile||['cup','can','bottle'].includes(o.kind)
  const data=atlas?.data||new Uint8Array(size*4), H=new Float32Array(size)
  const d=(x,n)=>((x%n)+n)%n
  const ix=x=>wrap?d(x,w):Math.max(0,Math.min(w-1,x)),iy=y=>Math.max(0,Math.min(h-1,y))
  let X0=w,X1=0,Y0=h,Y1=0 // the part of the map the slopes reach
  for(const k of surfaceLayerKeys(o)){
    const f=activeLayerFinish(o,k)
    if(!f?.depth)continue
    const [tw,th]=textureSize(o.kind,false)
    const c=surface(w,h); c.drawImage(print(o,false,null,0,k,false,f.thin?Math.min(1,Math.max(w/tw,h/th)):1).canvas,0,0,w,h)
    const src=new Uint32Array(c.getImageData(0,0,w,h).data.buffer)
    // Only the artwork and the reach of its shoulder are worked out: a small logo on a big thing costs little.
    let x0=w,x1=0,y0=h,y1=0
    for(let y=0,i=0;y<h;y++)for(let x=0;x<w;x++,i++)if(src[i]>>>24){if(x<x0)x0=x;if(x>=x1)x1=x+1;if(y<y0)y0=y;y1=y+1}
    if(x1<=x0)continue
    x0-=34;x1+=34;y0=Math.max(0,y0-34);y1=Math.min(h,y1+34)
    if(x0<0||x1>w){if(wrap){x0=0;x1=w}else{x0=Math.max(0,x0);x1=Math.min(w,x1)}}
    X0=Math.min(X0,x0);X1=Math.max(X1,x1);Y0=Math.min(Y0,y0);Y1=Math.max(Y1,y1)
    const rw=x1-x0,rh=y1-y0,a=new Float32Array(rw*rh),b=new Float32Array(rw*rh),filtered=new Float32Array(rw*rh)
    for(let y=0,i=0;y<rh;y++)for(let x=0,j=(y+y0)*w+x0;x<rw;x++)a[i++]=(src[j++]>>>24)/255
    // Separable Gaussian shoulder in surface mm. UV atlas wraps only on round products.
    const axis=(from,to,sigma,horiz)=>{const radius=Math.min(32,Math.max(1,Math.ceil(2.7*sigma))),ker=Array.from({length:2*radius+1},(_,i)=>Math.exp(-.5*((i-radius)/sigma)**2)),s=ker.reduce((x,y)=>x+y)
      const n=horiz?rw:rh,round=horiz&&wrap&&rw===w,at=Int32Array.from({length:n+2*radius},(_,i)=>round?d(i-radius,n):Math.max(0,Math.min(n-1,i-radius)))
      for(let y=0,i=0;y<rh;y++)for(let x=0;x<rw;x++,i++){let sum=0
        if(horiz)for(let j=0,r=y*rw;j<ker.length;j++)sum+=ker[j]*from[r+at[x+j]]
        else for(let j=0;j<ker.length;j++)sum+=ker[j]*from[at[y+j]*rw+x]
        to[i]=sum/s}}
    // The ink layer follows the size of the thing: one step of the map high, .06 mm on a pen and .8 on a hoodie.
    const step=Math.max(px,py),shoulder=f.thin?2*step:Math.max(.04,Math.min(1.6,Number(f.shoulder)||.35)),depth=f.thin?.9*step:Math.max(-.75,Math.min(.75,Number(f.depth)||0))
    axis(a,b,Math.max(.45,.5*shoulder/px),true);axis(b,filtered,Math.max(.45,.5*shoulder/py),false)
    const rim=f.profile==='rim'
    for(let y=0,i=0;y<rh;y++)for(let x=0,j=(y+y0)*w+x0;x<rw;x++,i++,j++){const v=filtered[i];H[j]+=rim?-Math.abs(depth)*4*v*(1-v):depth*v}
  }
  const oldN=atlas?(o.normalMap||0)/100:0, clamp=x=>Math.max(-1,Math.min(1,x))
  if(!atlas)new Uint32Array(data.buffer).fill((o.glass?0xff000000:0)+0x808080)
  else{X0=Y0=0;X1=w;Y1=h}
  for(let y=Y0;y<Y1;y++)for(let x=X0;x<X1;x++){let i=y*w+x,j=4*i
    const sx=-(H[y*w+ix(x+1)]-H[y*w+ix(x-1)])/(2*px),sy=(H[iy(y+1)*w+x]-H[iy(y-1)*w+x])/(2*py)
    data[j]=Math.round(127.5*(1+clamp(sx+(data[j]/127.5-1)*oldN)))
    data[j+1]=Math.round(127.5*(1+clamp(sy+(data[j+1]/127.5-1)*oldN)))
  }
  return {w,h,data,press:true}
}
const canLogoFinish=o=>!!o&&!o.hidden&&!o.glass&&canPlaceOnFace(o,'logo')
const pressMode=f=>!f?.depth||f.thin?'off':f.profile==='rim'?'rim':f.depth>0?'up':'down'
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
const pressDepth=f=>!f?.depth||f.thin?'':pressRange('depth',tr('printFinish.depth'),Math.max(1,Math.round(Math.abs(f.depth)/.0075)),1,100)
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
  return f?.depth&&!f.thin?pressRange('shoulder',tr('printFinish.edgeWidth'),Math.round((f.shoulder??.35)*100)/100,.04,1.6,' mm').replace('<input','<input step="0.01"'):''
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
  // It was open a moment ago, so it stands there at once.
  menu.style.transition='none'
  menu.showPopover()
  menu.getBoundingClientRect()
  menu.style.transition=''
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
    if(f.thin){f.depth=0;f.shoulder=pressDefaults().shoulder;delete f.thin}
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
