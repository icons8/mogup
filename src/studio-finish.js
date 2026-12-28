// Data atlas, linear RG tangent normal (OpenGL +Y), B height, A varnish/frost.
// The same bytes go to both engines. No lighting is painted into the artwork.
// Older presets used frost=true without an uploaded mask. They now frost the whole wall.
function frostMask(o) {
  return !!(o.glass && o.frost && o.maskMap && uploads.has(o.maskMap))
}
// The band is in the existing body UVs. Positive travel goes toward the top;
// height and travel never rescale the zinc, artwork, UVs or the ribs themselves.
function ribBand(o) {
  if(o.ribFull===true)return {full:true}
  const limited=(v,d,min,max)=>Number.isFinite(v)?Math.min(max,Math.max(min,v)):d
  const height=limited(o.ribHeight,45.8,5,95), width=height/100
  const shift=limited(o.ribOffset,0,-100,100)/100, room=1-width
  if(height===45.8 && shift===0)return {start:.5,end:.958}
  // The original band leaves 4.2% below and 50% above. When resized, retain that anchor.
  const anchor=room*(.5/.542)
  const start=shift>=0?anchor*(1-shift):anchor-shift*(room-anchor)
  return {start,end:Math.min(1,start+width)}
}
function ribBandWeight(band,v) {
  if(band.full)return 1
  return Math.min(1,Math.max(0,(v-band.start)*36))*Math.min(1,Math.max(0,(band.end-v)*50))
}
function finishAtlas(o) {
  if (!frostMask(o) && !o.bump && !o.normalMap && !o.spot) return
  const w=1024, h=512, data=new Uint8Array(w*h*4)
  const ctx=surface(w,h)
  ctx.drawImage(print({...o,glass:true},false).canvas,0,0,w,h)
  const alpha=ctx.getImageData(0,0,w,h).data
  const rng=randomSequence(1987)
  const ribs=o.finishMap==='ribs'
  const freq=Math.round(92*(o.repeatMap||100)/100)
  const band=ribs?ribBand(o):null
  // Compute once per row, not once per atlas texel.
  const weights=band?Array.from({length:h},(_,y)=>ribBandWeight(band,(y+.5)/h)):null
  for(let y=0;y<h;y++) for(let x=0;x<w;x++){
    const i=4*(y*w+x), u=(x+.5)/w
    const mark=alpha[i+3]/255
    const zone=weights?weights[y]:0
    const wave=tau*u*freq
    const noise=(rng()+rng()-1)
    const grain=ribs ? zone*Math.sin(wave) : noise*.35
    data[i]=Math.round(127.5+grain*83)
    data[i+1]=Math.round(127.5+(ribs ? 0 : (rng()+rng()-1)*30))
    data[i+2]=Math.round(128+99*mark+(ribs ? 28*zone*Math.cos(wave) : noise*15))
    data[i+3]=o.glass ? 255 : 255*mark
  }
  for(const key of ['heightMap','tangentMap','maskMap']){
    const bitmap=uploads.get(o[key])
    if(!bitmap)continue
    ctx.clearRect(0,0,w,h)
    ctx.drawImage(bitmap,0,0,w,h)
    const pixels=ctx.getImageData(0,0,w,h).data
    for(let i=0;i<data.length;i+=4) {
      if(key==='tangentMap') {
        const nz=Math.max(.08,pixels[i+2]/127.5-1)
        for(let j=0;j<2;j++) data[i+j]=Math.min(255,Math.max(0,128+(pixels[i+j]-128)/nz))
      } else data[i+(key==='heightMap'?2:3)]=pixels[i]
    }
  }
  return {w,h,data}
}
const neutralScene=s=>s.colorView==='neutral' || !!s.neutralTone
function studioSettings(s) {
  const light=lightPreset(s)
  const axis=new T.Vector3(...lightDirection(s)).normalize().multiplyScalar(-1)
  const power=sceneKeyPower(s)
  let stripe=[0,0,0,0]
  if(s.look==='beam'){
    const normal=new T.Vector3(axis.z,0,-axis.x).normalize()
    let lo=Infinity,hi=-Infinity
    for(const o of s.items)if(!o.hidden){
      const pos=o.x*normal.x+o.z*normal.z
      const radius=Math.max(objectWidth(o)/2,1.78*o.height)
      lo=Math.min(lo,pos-radius)
      hi=Math.max(hi,pos+radius)
    }
    if(lo<hi)stripe=[normal.x,normal.z,(lo+hi)*.5,(hi-lo)*(s.slit??72)*.005]
  }
  return {
    fresh:neutralScene(s), mirror:neutralScene(s) ? glareSource(s,axis,power) : null,
    stripe,axis:axis.toArray(), color:sceneLightColor(s),
    ...(light.points?{studioPoints:threePointRows(s)}:{}),
    key:light.key*power/56000, fill:light.ambient*(s.iblPower??100)/3030000,
    width:(s.bankWidth??light.width??65)/100, softness:shadowSoftness(s)/100,
    floor:new T.Color(s.reflector || s.ground || '#eeeeee').toArray(),
    bounce:(s.bounce??light.bounce??0)/100, beam:s.look==='beam', gain:(s.lightCard??light.card??(light.width ? 100 : 0))/100*power,
  }
}

// The brightest place of a light map, or nothing when the map is even all over.
const brightPlaces=new WeakMap()
function brightPlace(map) {
  if(!map) return null
  if(!brightPlaces.has(map)) {
    const data=typeof map.ktx==='string'?unpack(map.ktx):map.ktx, words=new Uint32Array(data.slice().buffer,0,data.byteLength>>2)
    const part=(v,m)=>((v>>m&31?1:0)+(v&(1<<m)-1)/(1<<m))*2**(Math.max(1,v>>m&31)-15)
    // The faces 16 pixels wide are already soft: a single hot pixel is no lamp.
    let start=17, side=words[9], sum=0, weight=0, best=0, found=null
    while(side>16) { start+=6*side*side+1; side>>=1 }
    if(words[4]===0x8c3a) for(let i=0;i<6*side*side;i++) {
      const v=words[start+i], light=part(v&2047,6)*.2126+part(v>>>11&2047,6)*.7152+part(v>>>22,5)*.0722
      const x=(i%side+.5)/side*2-1, y=1-(Math.floor(i/side)%side+.5)/side*2, w=(1+x*x+y*y)**-1.5
      sum+=light*w; weight+=w
      if(light>best) { best=light; found=[[1,y,-x],[-1,y,x],[x,1,-y],[x,-1,y],[x,y,1],[-x,y,-1]][Math.floor(i/side/side)] }
    }
    brightPlaces.set(map,best>1.5*sum/weight ? found : null)
  }
  return brightPlaces.get(map)
}
// Where the softboxes of a glossy face stand: one at the key light, or at the brightest place of the map that lights alone.
// They are in reflections only. Editor: assets/glare.glsl, Cycles: glare in pilot/cycles.py.
function glareSource(s,axis,power) {
  let from=axis.toArray()
  if(power<.02) {
    const place=(s.iblPower??100)>0 && brightPlace(studioMaps[environmentId(s)])
    if(!place) return null
    const a=(s.iblAngle||0)*rad
    from=[place[0]*Math.cos(a)+place[2]*Math.sin(a),place[1],place[2]*Math.cos(a)-place[0]*Math.sin(a)]
  }
  return from
}
const varnished=o=>!!o.coatBand && o.paperFinishId==='paperCoated' && !!paperFinishRecipe(o)
// Degrees the softboxes stand aside for one thing, so that at first they are beside its big words and not on them.
const glareTurn={badgeEvent:-2,badgeClip:2,phone:-3,laptop:2}
// The softboxes close into a full circle. A narrow thing sees a small part of it, so they stand closer there.
function glareFrame(o,rig) {
  if(glazedSign(o.kind)) return {from:rig.axis,sign:true}
  const device=products[o.kind]?.device ?? o.kind
  return {from:rig.mirror,aside:(glareTurn[device]||0)*rad,step:({watch:10,phone:10,badgeEvent:10}[device] || 15)*rad}
}
function softboxGlare(o,rig) {
  const {from,sign,aside,step}=glareFrame(o,rig), [x,y,z]=from || []
  if(!rig.fresh || !from || !(sign || glossyBadge(o.kind) || screenGlare(o,true) || varnished(o))) return null
  const turn=Math.atan2(x,z), up=Math.max(.2,Math.abs(y))
  if(sign) return [turn,0,1,1]
  return [turn-.5774*Math.asin(y/Math.hypot(x,y,z))+aside,(x*.866+z*.5)/up+aside,step,0]
}

// What the glass of a screen reflects in an old project. Editor: assets/display.mat, Cycles: screen_gloss and screen_streak in pilot/cycles.py.
const litScreens=['phone','tablet','laptop','monitor','watch']
const litScreen=kind=>litScreens.includes(products[kind]?.device ?? kind)
const glossyScreen=kind=>litScreen(kind) || glossyBadge(kind) || glazedSign(kind)
// A device wears the glare until the person takes it off. A project made before has the plain film and no answer yet.
const screenGlare=(o,fresh)=>litScreen(o.kind) && (o.glare ?? !!fresh)
function screenGloss(o,rig) {
  const {kind}=o
  // The glossy faces of a new project have softboxes instead, see glare.
  if(rig.fresh || !glossyScreen(kind)) return null
  if(!glazedSign(kind)) {
    // One straight diagonal band, only where the person asked for it. A badge has no film at all.
    if(!screenGlare(o,false)) return null
    const [w,h]=products[kind]?.opening || (kind==='laptop'?[16,10]:[9,19.5])
    return {streak:w/h,place:[.2,.181,1]}
  }
  // A street poster reflects tall softboxes around the set, counted from the key light.
  return {panel:[Math.atan2(rig.axis[0],rig.axis[2]),18/(2*Math.PI),.075+.04*Math.min(1,rig.width),.003+.012*rig.softness**2],
    light:rig.color.map(c=>c*1.8*Math.min(1.2,Math.max(.6,Math.sqrt(rig.key))))}
}

// Project both edges of the real flag onto the floor. Perspective keeps the
// strip pinned to the set when the camera orbits.
function flagShadows(ctx,s,w,h) {
  const {stripe:[x,z,offset,half]}=studioSettings(s)
  const point=(u,v)=>{
    const p=new T.Vector3(x*u-z*v,0,z*u+x*v).project(camera)
    return [(1+p.x)*w*.5,(1-p.y)*h*.5]
  }
  const [cx,cy]=point(offset,0)
  ctx.save()
  for(const side of [-1,1]){
    const [a,b]=point(offset+half*side,0)
    const [c,d]=point(offset+half*side,.1)
    const scale=Math.max(1,Math.hypot(w,h)*.019)/Math.max(1e-6,Math.hypot(b-d,c-a))
    let dx=(b-d)*scale,dy=(c-a)*scale
    if (dx*(cx-a)+dy*(cy-b)<0){dx=-dx;dy=-dy}
    const gradient=ctx.createLinearGradient(a-dx,b-dy,a+dx,b+dy)
    gradient.addColorStop(0,'rgba(10,17,20,.8)')
    gradient.addColorStop(1,'rgba(10,17,20,0)')
    ctx.fillStyle=gradient
    ctx.fillRect(0,0,w,h)
  }
  ctx.restore()
}

function mapButtons(o) {
  const channels=[['heightMap',tr('studioFinish.height')],['tangentMap',tr('studioFinish.normals')],['maskMap',o.glass?tr('studioFinish.frosting'):tr('studioFinish.varnish')]]
  return channels.map(([key,title])=>'<div class="spread">'+btn('loadMap:'+key,title+' · PNG','outline')+
    (o[key]?btn('clearMap:'+key,icon('X',12),'',tr('studioFinish.removeMap')+' · '+title):'')+'</div>').join('')
}
function applyFinishMap(o,key,id) {
  o[key]=id
  if(key==='heightMap')o.bump ||= 55
  if(key==='tangentMap')o.normalMap ||= 65
  if(key==='maskMap'){
    if(o.glass){o.frost=true;o.glassBlur ||= 50}
    else o.spot ||= 80
  }
}
function loadFinishMap(o,key) {
  const input=document.createElement('input')
  input.type='file'
  input.accept='image/png'
  input.onchange=async()=>{
    const file=input.files[0]
    if (!file) return
    try {
      if (file.size>12*1024*1024 || file.type!=='image/png') throw Error()
      const img=await createImageBitmap(file,{colorSpaceConversion:'none',resizeWidth:1024,resizeHeight:512,resizeQuality:'high'})
      if(page!=='editor'||current()!==o){img.close();return}
      const id='\u0000asset'+uploads.size
      img.filename=file.name
      uploads.set(id,img)
      change(()=>applyFinishMap(o,key,id))
    } catch {toast(tr('studioFinish.aPngMapUpTo'))}
  }
  input.click()
}

// Optional manufactured relief. Compute the tangent field once per change, not per frame.
// The normal atlas never changes colour, artwork transform or transmission. Not a sealed-air film model.
function bubbleReliefActive(o) {return !!o?.bubbleRelief && Math.abs(o.bubbleDepth??55)>0}
function bubbleReliefAtlas(o,atlas) {
  if(!bubbleReliefActive(o))return atlas
  const w=1024,h=512,[spanX,spanY]=pressSpan(o)
  const diameter=Math.min(18,Math.max(2,o.bubbleSize??7)),pitch=diameter*1.12,py=pitch*.8660254
  const wraps=!!products[o.kind]?.profile||['cup','can','bottle'].includes(o.kind), px=wraps?spanX/Math.max(1,Math.round(spanX/pitch)):pitch
  const strength=Math.min(100,Math.max(-100,o.bubbleDepth??55))/100,rx=diameter*.5
  const data=atlas?.data || new Uint8Array(w*h*4),prior=atlas?(atlas.press?1:(o.normalMap||0)/100):0
  const mask=surface(w,h);mask.drawImage(print({...o,glass:true},false).canvas,0,0,w,h);const alpha=mask.getImageData(0,0,w,h).data
  for(let y=0;y<h;y++){
    const v=(y+.5)/h*spanY,row=Math.round(v/py)
    for(let x=0;x<w;x++){
      const i=(y*w+x)*4,u=(x+.5)/w*spanX
      let nx=0,ny=0
      for(let j=-1;j<=1;j++){
        const r=row+j,cy=(v-r*py)/rx
        if(Math.abs(cy)>=1)continue
        const q=u/px-(r&1)*.5,cx=(q-Math.round(q))*px/rx,d2=cx*cx+cy*cy
        if(d2>=1)continue
        // h(r) = H (1-r²)^2: rounded cap, tangent dies at the heat-sealed rim.
        const k=2.55*strength*(1-d2)*(1-alpha[i+3]/255)
        // Same frame as pressMap, G up: positive depth is a raised cap, its normal leans away from the centre.
        nx=cx*k;ny=-cy*k;break
      }
      for(let j=0;j<2;j++){const old=atlas?(data[i+j]/127.5-1)*prior:0
        data[i+j]=Math.round(127.5*(1+Math.max(-1,Math.min(1,old+(j?ny:nx)))))}
      if(!atlas){data[i+2]=128;data[i+3]=o.glass?255:0}
    }
  }
  return {w,h,data,press:!!atlas?.press,reliefUnit:true}
}
