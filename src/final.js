// Only the desktop editor has the authenticated local renderer.
if (!navigator.userAgent.includes('Electron/')) document.body.classList.add('noRT')
// Capture the actual posed meshes, including sheets, hinges and projected artwork.
function binary(array) {
  const bytes=new Uint8Array(array.buffer,array.byteOffset,array.byteLength)
  let out=''
  for(let i=0;i<bytes.length;i+=16384) out+=String.fromCharCode(...bytes.subarray(i,i+16384))
  return btoa(out)
}
// The weave that Studio (3D) shows on a new frame. Older frames keep the plain fabric of their renders.
const renderedWeave=(o,fresh)=>fresh && !o.glass && clothOn(o) ? clothArgs(o) : null
// Coordinates of the repeating 8 mm tile, as assets/textile.mat turns and scales them.
function weaveChart(o,a,mm) {
  const c=Math.cos(a.direction)/8,s=Math.sin(a.direction)/8,w=ownScale(o)/a.scale,h=ownScale(o,o.height)/a.scale,out=new Float32Array(mm.length)
  for(let i=0;i<mm.length;i+=2) {const x=mm[i]*w,y=mm[i+1]*h;out[i]=x*c+y*s;out[i+1]=y*c-x*s}
  return out
}
function finalGeometry(geometry,matrix,groups,indices,uv,span=[1,1],weave=null) {
  const geo=geometry.clone().applyMatrix4(matrix)
  const a=geo.attributes
  const index=indices || geo.index?.array || Array.from({length:a.position.count},(_,i)=>i)
  return {p:binary(a.position.array),n:binary(a.normal.array),uv:binary(uv?new Float32Array(uv):a.uv.array),
    index:binary(new Uint32Array(index)),groups,...(weave?{fineUV:binary(weave)}:a.fineUV?{fineUV:binary(a.fineUV.array.map((v,i)=>v*span[i%2]))}:{}),...(a.rim?{rim:binary(a.rim.array)}:{})}
}
// The editor draws the layers of one side in order, at one depth. A ray needs a distance between them:
// a layer over another one goes higher, the lowest stays. room is how far the layers of a stacked sheet may rise.
function liftedLayers(decals,room=Infinity) {
  const layers=new Map(), out=new Map(), v=new T.Vector3()
  for(const [id,d] of [...decals].sort((a,b)=>a[1].order-b[1].order)) {
    const key=id.split('~')[0], box=new T.Box3(), facing=new T.Vector3(), {position,normal}=d.geo.attributes
    for(const i of d.indices) {box.expandByPoint(v.fromBufferAttribute(position,i));facing.add(v.fromBufferAttribute(normal,i))}
    if(!layers.has(key)) layers.set(key,{pieces:[],level:0})
    layers.get(key).pieces.push({id,d,box:box.expandByScalar(.001),facing:facing.divideScalar(d.indices.length)})
  }
  const list=[...layers.values()]
  // The front and the back of a thin sheet are as close as two layers, and flat sides touch at an edge: they look apart.
  const apart=(p,q)=>p.dot(q)<(Math.min(p.length(),q.length())>.999 ? .5 : -.5)
  const over=(a,b)=>a.pieces.some(p=>b.pieces.some(q=>!apart(p.facing,q.facing) && p.box.intersectsBox(q.box)))
  list.forEach((a,i)=>{for(const b of list.slice(0,i)) if(b.level>=a.level && over(a,b)) a.level=b.level+1})
  // More than the .001 by which the pieces of one layer differ in height, see flowSheet.
  const step=Math.min(.0012,room/(Math.max(0,...list.map(a=>a.level))+1))
  for(const {pieces,level} of list) if(level) {
    // Sides that meet at an edge rise together, so the artwork over the edge stays closed.
    const spots=new Map(), spot=(p,i)=>[p.getX(i),p.getY(i),p.getZ(i)].map(x=>Math.round(x*1e4)).join()
    for(const {d:{geo:{attributes:{position,normal}},indices}} of pieces) for(const i of new Set(indices)) {
      const key=spot(position,i), n=new T.Vector3().fromBufferAttribute(normal,i).normalize()
      if(!spots.has(key)) spots.set(key,[])
      if(spots.get(key).every(m=>m.dot(n)<.999)) spots.get(key).push(n)
    }
    for(const {id,d} of pieces) {
      const geo=d.geo.clone(), {position}=geo.attributes
      for(const i of new Set(d.indices)) {
        const normals=spots.get(spot(d.geo.attributes.position,i)), up=normals.reduce((a,n)=>a.add(n),new T.Vector3()).normalize()
        v.fromBufferAttribute(position,i).addScaledVector(up,step*level/Math.max(.4,Math.min(...normals.map(n=>n.dot(up)))))
        position.setXYZ(i,v.x,v.y,v.z)
      }
      out.set(id,geo)
    }
  }
  return out
}
// The floor and the lamp in a flat metal: the numbers renderer.js gives print.mat.
function foilSet(o, rig) {
  const strip=new T.Vector3(...rig.axis);strip.y*=.3
  return {floor:rig.floor,bounce:rig.bounce,lamp:strip.normalize().toArray(),width:rig.width,card:rig.color.map(c=>c*rig.gain*1.36),reach:1.65/Math.max(.01,o.height)}
}
function finalModel(model, pixels, rig, fresh=false) {
  const {item:o,gpu:g}=model
  const surfaces=structuredClone(g.surfaces)
  const png=canvas=>canvas.toDataURL().split(',')[1]
  // The cloth of a neck strap and its hook: cycles.py takes the extra light of its lamp off them.
  if(hasStrap(o)) for(const slot of [1,strapSlot]) if(surfaces[slot]) surfaces[slot].strap=true
  if(g.stickerCanvas) surfaces[5]={label:png(g.stickerCanvas),rough:.47,decal:true}
  if(model.children.some(c=>c.material.slot===8) && !glossyBadge(o.kind) && !(rig.fresh && products[o.kind]?.lightBox)) Object.assign(surfaces[0],{coat:o.glare===false?0:.35,coatRough:.06,screen:true,...(rig.fresh&&g.selfLit?{glow:true}:{})})
  if(o.foil && g.foil) for(const slot of g.foil.slots) if(surfaces[slot]?.metal>0) surfaces[slot].mirror={...foilRig,...foilLook(surfaces[slot].tint,surfaces[slot].metal,foilFlat(o)),color:surfaces[slot].tint,center:g.foil.center,set:foilSet(o,rig)}
  // White softboxes in a glossy face, glare in pilot/cycles.py. The print and the artwork on it mix them with their own color.
  const boxes=softboxGlare(o,rig), glare=boxes && glareFrame(o,rig)
  if(varnished(o) && rig.fresh) surfaces[0].varnish=true
  if(rig.fresh && (glossyBadge(o.kind) || glazedSign(o.kind) || screenGlare(o,true))) surfaces[0].covered=true
  if(glare && g.plain) surfaces[0].glare=glare
  if(glare && surfaces[glassSlot]) surfaces[glassSlot].glare=glare
  // Ink lies on a foil paper, it is not metal itself. The film shader keeps it plain; an amount of 0 leaves the foil as it is.
  if(rig.fresh && paperFinishEligible(o) && catalogRecipe(o) && !holoRecipe(o)) for(const slot of [0,3,4]) if(surfaces[slot]) surfaces[slot].film=[0,420,0,1]
  // A can, a flask or a mug of metal: the same light of the floor on its round body. Lids, hooks and devices keep the look they were matched to.
  if(rig.fresh && !o.glass && !foilFace(o) && !products[o.kind]?.device && surfaces[0]?.metal>=.15) {
    const {metal,rough}=surfaces[0], stock=catalogRecipe(o) && !holoRecipe(o)
    surfaces.forEach((s,slot)=>{
      if(!s || s.glass || s.polymer || s.mirror || s.holo || s.strap || s.metal!==metal || s.rough!==rough) return
      s.set=foilSet(o,rig)
      // The label of a steel or chrome mug carries ink only, and ink is not metal.
      if(slot===0 && stock && !s.film) s.film=[0,420,0,2]
    })
  }
  const weave=renderedWeave(o,fresh)
  if(weave) for(const slot of [0,3,4]) if(surfaces[slot]) surfaces[slot].weave={key:clothTile(o).key,bump:weave.bump,sheen:weave.sheen,rough:weave.r.rough}
  // The second part in a material of its own.
  const worn=capWears(o)?capItem(o):null, capPart=worn?capSlots(o):[], capWeave=worn&&renderedWeave(worn,fresh)
  if(capWeave) for(const slot of capPart) if(surfaces[slot]) surfaces[slot].weave={key:clothTile(worn).key,bump:capWeave.bump,sheen:capWeave.sheen,rough:capWeave.r.rough}
  if(rig.fresh && worn && catalogRecipe(worn) && !holoRecipe(worn)) for(const slot of capPart) if(surfaces[slot]) surfaces[slot].film=[0,420,0,1]
  const legends=model.children.at(-1).userData.legends
  if(legends) surfaces[9]={label:png(paintKeyLegends(legends,keyInk(o.ring)).canvas),rough:.47,decal:true}
  // Only the inside profile changes. The print surface, cap, and all poses stay put.
  const lining=vialFinishes[o.kind] && o.glass && (o.wallScale || o.baseScale)
    ? buildProduct({...vessel(o),print:printWindow(o.kind).wall,opened:folded(o)!==null}).children[2].geometry : null
  const vesselSpec=vialFinishes[o.kind] ? vessel(o) : products[o.kind]
  const pool=o.glass && surfaces[3]?.glass && liquidPool(o,vesselSpec,model)
  const lens=o.glass && surfaces[3]?.glass && vesselLens(o,vesselSpec,model,fresh)
  if(legends?.room) surfaces[9].room=true
  const meshes=model.children.flatMap((child,i)=>{
    const m=child.material
    const groups=Array.isArray(m) ? child.geometry.groups.map(a=>[a.start,a.count,m[a.materialIndex].slot]) :
      [[0,child.geometry.index?.count??child.geometry.attributes.position.count,m.renderSlot===baseSlot && !surfaces[baseSlot] ? m.slot : m.renderSlot??m.slot]]
    if(groups.every(g=>g[2]===5) && !g.stickerCanvas) return []
    // The film of the editor becomes a clear coat of the screen: antireflective glass, no second surface.
    // Glossy glass keeps its front face as well: it carries the reflection over the picture and the artwork.
    if(groups.every(g=>g[2]===8)) {
      const picture=child.userData.picture
      const gloss=glare && picture ? {glare,picture} : screenGloss(o,rig)
      if(!gloss) return []
      surfaces[8]={gloss}
      const n=child.geometry.attributes.normal, index=child.geometry.index?.array, front=[]
      for(let i=0;i<(index?.length ?? n.count);i+=3) {
        const t=[0,1,2].map(k=>index?index[i+k]:i+k)
        if(t.every(k=>n.getZ(k)>.9)) front.push(...t)
      }
      return finalGeometry(child.geometry,child.matrixWorld,[[0,front.length,8]],front)
    }
    if(groups.some(([,,slot])=>!surfaces[slot]))
      throw Error(tr('final.finalDoesNotSupportAll'))
    if(groups.length===1 && groups[0][2]===5){
      // The strap of a badge has an index, other artwork sheets have none.
      const [start,count]=groups[0], index=child.geometry.index?.array
      return finalGeometry(child.geometry,child.matrixWorld,[[0,count,5]],Array.from({length:count},(_,i)=>index?index[start+i]:start+i))
    }
    const second=groups.every(([,,slot])=>capPart.includes(slot)), cloth=second?capWeave:weave, own=second?worn:o
    if(!second && o.polyGlow && g.moldedPart && groups.every(([,,slot])=>g.molded.includes(slot))) {
      const part=g.moldedPart(i,groups,child.geometry)
      return finalGeometry(part.geometry,child.matrixWorld,part.groups)
    }
    const geometry=i===2 && lining ? lining : child.geometry
    return {...finalGeometry(geometry,child.matrixWorld,groups,null,null,finePaperSpan(o),
      cloth && geometry.userData.clothMM?.length===geometry.attributes.position.count*2 ? weaveChart(own,cloth,geometry.userData.clothMM) :
      cloth && geometry.attributes.fineUV ? weaveChart(own,cloth,geometry.attributes.fineUV.array.map(v=>v*12)) : null),
      ...(lens && groups.some(g=>g[2]===3) ? {wet:binary(liquidWalls(o,vesselSpec,model,geometry,child.matrixWorld))} : {})}
  })
  // A foil or pearl shows between the letters: its label carries ink only, never the stock.
  // So does the light edge of a molded body.
  const bare=s=>!!(s?.holo||s?.film||s?.polymer?.glow)
  for(const s of surfaces)if(s?.holo)s.holoFrame=g.holoKey.split(',').map(Number)
  surfaces[0].label=png(print(o,false,o.backLabel,pixels,null,bare(surfaces[0]),g.inkScale||1).canvas)
  if (surfaces[4]?.glass || surfaces[4] && o.backLabel?.text) {
    const ctx=surface(...inkSize(textureSize(o.kind,false),g.inkScale||1))
    if(!bare(surfaces[4]) && !surfaces[4].glass) {
      ctx.fillStyle=o.color
      ctx.fillRect(0,0,ctx.canvas.width,ctx.canvas.height)
    }
    if(o.backLabel?.text) paintBackLabel(ctx,o,o.backLabel)
    surfaces[4].label=png(ctx.canvas)
  }
  if (g.atlas) Object.assign(surfaces[0],{detail:binary(g.atlas.data),detailSize:[g.atlas.w,g.atlas.h],bump:o.bump||0,normal:(g.atlas.press||g.atlas.reliefUnit)?100:o.normalMap||0,spot:o.spot||0,frost:frostMask(o)})
  const wall=vesselSpec?.wall ? vesselSpec.wall*productScale(vesselSpec)*o.scale : 0
  // Flat glass has no wall in its model: the case keeps it between the faces, the panel is one sheet.
  const size=vesselSpec?.size, cavity=vesselSpec?.cavity
  const sheet=!wall && size?.length===3 ? (cavity ? (size[0]-cavity[0])/2 : paperStack(o)?.mm ?? Math.min(...size))*productScale(vesselSpec)*o.scale : .1
  for(const [slot,s] of surfaces.entries()) if(s?.glass && capPart.includes(slot)) {
    const {volume,stain}=glassStain(worn,g.capColor,0,.1)
    Object.assign(s,glassOptics(worn),{absorb:volume},stain[3]>0 ? {wall:.1} : {})
  } else if(s?.glass) {
    const {volume,stain,film}=glassStain(o,g.glassColor,wall,sheet)
    Object.assign(s,glassOptics(o,slot===3 && frostMask(o)),{absorb:volume},stain[3]>0 ? {wall:wall||sheet} : {},
      // A soft film is the same thin sheet: a solid of it would swallow the light and turn gray.
      fresh && (cavity || vesselSpec?.frost && !vesselSpec.profile) && !g.atlas ? {pane:{film,deep:stain[3],room:g.surround,haze:glassStudioHaze(o)}} : {},
      lens ? {lens:{...lens,room:g.surround,haze:glassStudioHaze(o),strainer:!!vesselSpec.strainer,wet:!!pool,...(pool ? {level:pool.level+model.position.y,stain:pool.stain} : {})}} : {})
  }
  // Inside its bottle the pipette is clear, as the editor draws it under the liquid.
  if(lens && vesselSpec.dropper && folded(o)===null && surfaces[2]) surfaces[2].tube=true
  const top=pool && liquidSurface(o,vesselSpec,model,pool.level)
  if(top) {
    const liquid={level:pool.level+model.position.y,stain:pool.stain,wide:pool.radius*2,dispersion:o.liquidDispersion??0}
    surfaces[3].liquid=liquid
    const slot=surfaces.push({glass:true,tint:[1,1,1],rough:.4,ior:1.33,reflect:1,through:1,blur:0,absorb:[0,0,0],wall:.1,liquid:{...liquid,surface:true}})-1
    const p=new Float32Array(top.position)
    meshes.push({p:binary(p),n:binary(p.map((_,i)=>+(i%3===1))),uv:binary(new Float32Array(p.length/3*2)),index:binary(new Uint32Array(top.index)),groups:[[0,top.index.length,slot]]})
  }
  const lifted=liftedLayers(g.decals,g.paper?.shape && model.children.length>1 ? model.children[0].geometry.parameters.depth*.4 : Infinity)
  for(const [id,d] of g.decals){
    const slot=surfaces.push({decal:true,label:png(d.canvas),rough:.47,...(glare && d.glossy && {glare})})-1
    meshes.push(finalGeometry(lifted.get(id)||d.geo,model.matrixWorld,[[0,d.indices.length,slot]],d.indices,d.uvs))
  }
  return {meshes,surfaces,...(fresh && products[o.kind]?.device==='laptop' ? {laptop:true} : {})}
}
// The backdrop with the shadow of the 3D view: Cycles then renders only the objects, so both show the same shadow.
// Runs right after a draw of this scene, with its camera and models.
const editorShadow=(s,alpha=false)=>plusDarker(s) && !s.floating && !alpha && s.bg!==null
function shadowedGround(s,width,height) {
  const c=surface(width,height)
  if(s.mode==='studio') {
    c.fillStyle=s.ground || '#eeeeee';c.fillRect(0,0,width,height)
  } else paintBackdrop(c,width,height,s)
  if(s.look==='beam') flagShadows(c,s,width,height)
  if(s.mode==='studio' && s.look==='horizon') horizonShadows(c,width,height,s)
  else floorShadows(c,width,height,s)
  return c.canvas
}
function finalScene(s,width,samples,alpha=false,live=false,shadows=false) {
  if (!s.items.some(o=>!o.hidden)) throw Error(tr('final.showAtLeastOneObject'))
  if (activeTreatment(s) || s.overlay) throw Error(tr('final.finalWorksWithThe3d'))
  const height=Math.round(width*s.h/s.w)
  if (width>4096 || height>4096) throw Error(tr('final.chooseASizeUpTo'))
  const c=(!live || s.mode!=='studio' && s.bg!==null) && surface(width,height)
  // Live capture runs directly after the 1x draw. Keep its ray materials
  // bound instead of swapping in the export-only meshes and camera.
  if (!live) paint(s,c.canvas,width,alpha,true)
  requireWrapExport(s,models)
  const rig=studioSettings(s)
  // Without a background clear glass has no colored floor to pick up either. A scene without glass keeps its light.
  if((alpha || s.bg===null) && !s.reflector && s.items.some(o=>o.glass && !o.hidden)) rig.floor=flatBackdrop(s,alpha)
  // The linear comparison view needs the same authored Atelier irradiance on
  // both workers. This scales light energy, never the plate, ink or view LUT.
  // Other light rigs retain their uncalibrated, historical coefficients.
  if(s.colorView==='standard' && render.standardView && lightPreset(s)===lighting.atelier && environmentId(s)==='atelier'){
    for(const key of ['key','fill','gain'])rig[key]*=.94
  }
  // One answer for the map and for its light cards: with two of them a card stood mirrored in the render.
  const envId=environmentId(s),editorAxes=s.colorView==='standard' && render.standardView || s.mapShadow || s.colorView==='neutral', env=sceneEnvironmentPayload(s,envId,editorAxes)
  // With no lamp beside them Cycles shows these maps darker than the editor does.
  // The neutral view takes the map at full strength: cycles.py scales it by these very numbers.
  if(s.colorView==='neutral')rig.fill/=envId==='strip'?.48:.68
  else if(s.mapShadow)rig.fill*={strip:1.9,bank:1.35,atelier:1.15}[envId]??1
  const frame={width,height,samples,rig,display:{...renderColorContract,exposureEV:sceneEV(s),cyclesView:s.colorView==='standard' && render.standardView?'Standard':renderColorContract.cyclesView,previewTone:render.toneFor(s),...(s.colorView==='neutral'?{grade:neutralGrade}:{})},alpha:alpha||s.bg===null,grounded:!s.floating,receiverY:!s.floating?receiverFloorY(undefined,s):null,
    camera:camera.matrixWorld.elements.slice(),...cyclesLens(s),px:s.px,py:s.py,
    environment:env,envId,angle:s.iblAngle||0,...(editorAxes?{environmentBasis:'editor-y-up-v1'}:{}),
    ...(s.colorView==='neutral'?{floorBelow:true,mapLight:(s.iblPower??100)/100}:{}),
    // A saved project keeps the paper of its renders.
    ...(s.colorView==='neutral' && !s.oldShadow?{evenPaper:true}:{}),
    ...(s.colorView==='neutral' && !s.power && !s.floating && s.items.every(o=>['outdoor','drink'].includes(products[o.kind]?.category) && !o.glass)?{signs:true}:{}),
    items:models.map(m=>finalModel(m,Math.max(width,height),rig,s.colorView==='neutral')),background:s.ground || '#eeeeee',backgroundLinear:flatBackdrop(s,alpha)}
  if(s.mode!=='studio' && s.bg!==null) {
    paintBackdrop(c,width,height,s)
    frame.plate=c.canvas.toDataURL().split(',')[1]
  }
  if(editorShadow(s,alpha)) {
    frame.editorShadow=true
    // Not a part of the request. A live camera brings its own one, see drawRT.
    if(!live) Object.defineProperty(frame,'ground',{value:shadowedGround(s,width,height)})
  } else if(alpha && shadows && plusDarker(s) && !s.floating) {
    // Cycles leaves the floor out of a transparent file: it gets the black shadow of the ordinary one.
    // Old projects keep their file without it.
    const c=surface(width,height)
    floorShadows(c,width,height,s,false,true)
    Object.defineProperty(frame,'ground',{value:c.canvas})
  }
  if(frame.items.some(i=>i.surfaces.some(m=>m?.finePaperUnit)))frame.fineHeight=finePaperData[0]
  for(const o of s.items.flatMap(o=>capWears(o)?[o,capItem(o)]:[o])) if(!o.hidden && renderedWeave(o,s.colorView==='neutral')) {const tile=clothTile(o);(frame.weaves??={})[tile.key]=binary(tile.data)}
  const fallbacks=cyclesMaterialFallbacks([s]);if(fallbacks.length)frame.materialFallbacks=fallbacks
  requireGraphics()
  return frame
}

// The server answers with {"error":"…"}. Show its sentence, never the raw reply.
function readableRenderError(reply) {
  try { reply=JSON.parse(reply).error } catch {}
  return typeof reply==='string' && reply.trim() && !/^\s*[{<\[]/.test(reply) ? reply.trim() : tr('final.theRendererDidNotAnswer')
}
// An edge pixel that the object covers by an eighth takes its color from one or two random samples, and a dark
// one shows as a dot on the outline. Take the color from the solid pixels beside it, keep the coverage and
// the caught shadow. Only lightens: a real dark edge has dark neighbours.
function cleanOutline(d,width,height) {
  const src=new Uint8ClampedArray(d), black=i=>!(src[i] || src[i+1] || src[i+2])
  for(let y=0,i=0;y<height;y++)for(let x=0;x<width;x++,i+=4) {
    const a=src[i+3]/255
    if(!a || a===1 || black(i)) continue
    let r=0,g=0,b=0,n=0,shade=0,shaded=0
    for(let reach=1;reach<3 && !n;reach++) {
      shade=shaded=0
      for(let v=Math.max(0,y-reach);v<=Math.min(height-1,y+reach);v++)for(let u=Math.max(0,x-reach);u<=Math.min(width-1,x+reach);u++) {
        const j=(v*width+u)*4
        if(src[j+3]===255) {r+=src[j];g+=src[j+1];b+=src[j+2];n++}
        else if(black(j)) {shade+=src[j+3]/255;shaded++}
      }
    }
    if(!n) continue
    const s=shaded?shade/shaded:0
    // At the contact the shadow is deep and the darkness is its own: leave it.
    const keep=Math.min(1,Math.max(0,(s-.25)/.25)), cover=s<a?(1-(1-a)/(1-s))/a:0
    for(const [k,sum] of [[0,r],[1,g],[2,b]]) {
      const own=src[i+k]
      d[i+k]=own+Math.max(0,sum/n*cover-own)*(1-keep)
    }
  }
}
// Asked before an export. Any other trouble shows when the render starts.
async function blenderMissing() {
  try {
    const res=await fetch('/render/final',{method:'POST',headers:{'Content-Type':'application/json'},body:'{"check":true}'})
    return res.headers.get('X-Mogup-Missing')==='blender'
  } catch {return false}
}
// The viewport, export and comparison dialog share one local Cycles worker.
let finalRunning=false // a Final render started in its window
async function renderCycles(data, signal, onEvent) {
  // Keep the camera's solid sRGB swatch out of the HDR view transform.
  data.devicePolicy=cyclesPreference()
  // The same for a photo: Cycles catches only the shadow, the picture is laid under it unchanged.
  data.flatPlate=!data.alpha
  if(data.live && rtAgain) {data.again=true;rtAgain=false}
  const res=await fetch('/render/final',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify(data),signal}).catch(e=>{throw signal.aborted?e:Error(tr('final.lostTheConnectionToCycles'))})
  if(!res.ok) throw Error(res.status===404?tr('final.openTheMogupDesktopApp'):
    res.status===413?tr('final.theSceneIsOver96'):readableRenderError(await res.text()),{cause:res.headers.get('X-Mogup-Missing')})
  let buf=''
  for await(const chunk of res.body.pipeThrough(new TextDecoderStream())) {
    // A large frame is one line of tens of megabytes. Scan it once, not again with every chunk.
    if(!chunk.includes('\n')) {buf+=chunk;continue}
    const lines=(buf+chunk).split('\n')
    buf=lines.pop()
    for(const line of lines) {
      signal.throwIfAborted()
      const msg=JSON.parse(line)
      if(msg.error) {updateCyclesDeviceStatus(msg.error);throw Error(msg.error+(msg.damaged && !data.live?' '+tr('final.replaceBlenderInFastRender'):''),{cause:msg.damaged?'damaged':undefined})}
      if(msg.deviceInfo) {
        const info=msg.deviceInfo, gpu=['OPTIX','CUDA','HIP','ONEAPI','METAL'].includes(info.backend)
        if(info.engine!=='CYCLES' || !['selected','rendered'].includes(info.state) ||
           (info.backend!=='CPU' && !gpu) || info.policy!==data.devicePolicy ||
           (data.devicePolicy==='gpu' && !gpu) || (data.devicePolicy==='cpu' && gpu))
          throw Error(tr('final.cyclesReportedAnIncompatibleDevice'))
      }
      if(msg.png && msg.deviceInfo?.state!=='rendered')throw Error(tr('final.cyclesDidNotConfirmThe'),{cause:'no rendered-device confirmation with the picture'})
      if(msg.device && msg.deviceInfo) {
        const prefix=msg.deviceInfo.state==='rendered'?tr('final.lastFrame')+' ':tr('final.selected')+' '
        updateCyclesDeviceStatus(prefix+msg.device)
      }
      if(msg.status) msg.status=msg.status.replace(/Loading render kernels.*/,tr('final.preparingMetalOrGpuThe'))
        .replace(/Sample (\d+\/\d+).*/,(_,samples)=>tr('final.samples',{samples})).replace('Denoising',tr('final.denoising'))
      if(msg.png && data.live && (data.live!==rtJob?.live || msg.revision!==rtJob?.sent?.revision)) continue
      if(msg.png) {
        msg.url='data:image/png;base64,'+msg.png
        const fraction=data.live && rtJob?.sent?.renderScale===50 ? .5 : 1
        msg.pixelWidth=Math.max(1,Math.floor(data.width*fraction))
        msg.pixelHeight=Math.max(1,Math.floor(data.height*fraction))
        const ground=data.live?rtJob.sentGround:data.ground
        if(data.flatPlate || ground) {
          const img=new Image()
          img.src=msg.url
          await img.decode()
          signal.throwIfAborted()
          if(img.naturalWidth!==msg.pixelWidth || img.naturalHeight!==msg.pixelHeight) throw Error(tr('final.theRenderSizeDoesNot'),{cause:'picture size differs from the request'})
          const c=surface(msg.pixelWidth,msg.pixelHeight)
          if(ground) c.drawImage(ground,0,0,msg.pixelWidth,msg.pixelHeight)
          else if(data.plate){
            const plate=new Image();plate.src='data:image/png;base64,'+data.plate;await plate.decode();signal.throwIfAborted()
            c.drawImage(plate,0,0,msg.pixelWidth,msg.pixelHeight)
          } else {c.fillStyle=data.background;c.fillRect(0,0,msg.pixelWidth,msg.pixelHeight)}
          const object=surface(msg.pixelWidth,msg.pixelHeight)
          object.drawImage(img,0,0)
          if(data.flatPlate) {
            const pixels=object.getImageData(0,0,msg.pixelWidth,msg.pixelHeight)
            cleanOutline(pixels.data,msg.pixelWidth,msg.pixelHeight)
            object.putImageData(pixels,0,0)
          }
          c.drawImage(object.canvas,0,0)
          // Packing the canvas into a file and reading it back only delays a noisy pass.
          if(data.live && !msg.done) msg.picture=c.canvas
          else {msg.url=c.canvas.toDataURL();msg.png=msg.url.split(',')[1]}
        }
      }
      if(msg.url && msg.done && !data.live) return msg
      await onEvent?.(msg)
    }
  }
  throw Error(tr('final.renderingWasInterrupted'))
}

// One persistent choice: Studio, live RT (8-sample reference) or live RT
// (32-sample reference). Camera/worker/selection events cannot change it.
let rtMode='', rtAgain=false, rtJob, rtTimer, rtFrames={}, rtPresented
// #photo already holds the ordinary 3D view of this camera. Cover it only with a Cycles
// frame of the same scene and camera: an old angle or an empty canvas is never shown.
function presentCycles(stamp, detail='') {
  // The hand may pass the camera of the last picture: a render would flash there between two 3D frames.
  const current=!rtFrames.moving && rtPresented?.owner===cur && rtPresented?.mode===rtMode && rtPresented?.stamp===stamp ? rtPresented : null
  if(current) {
    const ctx=photo.getContext('2d')
    ctx.save()
    ctx.globalCompositeOperation='copy'
    ctx.drawImage(current.img,0,0,photo.width,photo.height)
    ctx.restore()
  }
  photo.dataset.renderer=current?'cycles':'studio'
  photo.dataset.frameState=current?'current':'pending'
  const note=materialFallbackText(cyclesMaterialFallbacks([cur.s])), failed=!!rtFrames.error && rtFrames.failed===rtMode
  const working=!failed && !!detail, total=rtMode==='simple'?8:32
  showRenderStatus({failed,working,total,noBlender:failed && rtFrames.noBlender,damaged:failed && rtFrames.damaged,
    title:failed?tr('final.couldNotRenderThisFrame'):working?(current?tr('final.refining'):tr('final.rendering')):current?'Cycles':tr('final.cyclesNoFrameYet'),
    // Each pass starts from its first sample again, but the picture on screen already has the previous ones.
    done:Math.max(rtFrames.step || 0,current?.frame || 0),
    lines:[failed || ![tr('final.refining'),tr('final.rendering')].includes(detail)?detail:'',
      !working && !failed?current?.device:'', note?tr('final.simplifiedMaterial'):''],
    hint:note})
}
const blenderLink=()=>'<a href="https://download.blender.org/release/Blender4.5/" target="_blank" rel="noopener noreferrer">'+tr('final.downloadBlender')+'</a>'
// One card under the 3D / RT switch: what is happening, samples done of the total, and a retry after a failure.
function showRenderStatus({title,done,total,lines,hint='',failed,working,noBlender,damaged}) {
  const card=$('#rtSetup'), text=lines.filter(Boolean).join(' · ')
  card.classList.toggle('failed',failed)
  card.innerHTML='<span class="rtLine"><strong>'+title+'</strong>'+(working || done===total?'<small>'+tr('final.samplesDone',{done,total})+'</small>':'')+'</span>'+
    (working?'<span class="rtBar" role="progressbar" aria-label="'+title+'" aria-valuemin="0" aria-valuemax="'+total+'" aria-valuenow="'+done+'"><i style="width:'+100*done/total+'%"></i></span>':'')+
    (text?'<small>'+esc(text)+'</small>':'')+
    (noBlender?blenderLink():'')+
    (failed?btn('rt:'+rtMode,icon('RotateCw',15)+tr('haven.tryAgain'),'outline'):'')+
    (damaged?btn('rt:again',tr('final.downloadBlenderAgain'),'outline'):'')
  card.title=[card.innerText.replace(/\s+/g,' ').trim(),hint].filter(Boolean).join(' · ')
}
try {
  if(navigator.userAgent.includes('Electron/')) {
    const saved=localStorage.getItem('mogup-rt-mode')
    rtMode=['simple','cycles'].includes(saved)?saved:
      (saved===null && localStorage.getItem('mogup-realtime')==='1'?'cycles':'')
  }
} catch {}
function paintRTControls() {
  const glyphs={off:icon('WireSphere',16),simple:icon('DotSphere',16),cycles:icon('ShinySphere',16)}
  const before=motionBefore($('#rtModes'))
  for(const button of document.querySelectorAll('#rtModes > button')) {
    if(!button.querySelector('.uiIcon'))button.insertAdjacentHTML('afterbegin',glyphs[button.dataset.do.slice(3)])
    button.setAttribute('aria-pressed',button.dataset.do==='rt:'+(rtMode||'off'))
  }
  motionAfter($('#rtModes'),before)
}
function setRT(mode) {
  if(mode==='again') {rtAgain=true;mode=rtMode}
  if(!['','simple','cycles'].includes(mode)) return
  if(mode!==rtMode || rtFrames.failed===mode) {
    stopRT()
    rtFrames={}
    rtPresented=null
    delete photo.dataset.renderer
    delete photo.dataset.frameState
    rtMode=mode
  }
  try {localStorage.setItem('mogup-rt-mode',mode)} catch {}
  paintRTControls()
}
function enableRealtime(on) {setRT(on?(rtMode||'cycles'):'');draw()}
function stopRT() {
  clearTimeout(rtTimer)
  rtJob?.abort()
  rtJob=null
  $('#rtSetup').textContent=''
  $('#rtModes').removeAttribute('aria-busy')
}
paintRTControls()
// Camera and rigid transforms reuse the same Cycles scene. Anything else
// (including an articulated lid, a new label or light) needs a new capture.
function rtSceneKey({angle,elev,cameraRoll,cameraX,cameraY,cameraZ,focusY,zoom,fov,px,py,items,...scene}) {
  // Liquid stays level while its vessel tilts or rises, so that move is a new scene.
  return JSON.stringify([scene,items.map(({yaw,roll,pitch,x,y,z,...item})=>item.liquid && item.glass ? {...item,roll,pitch,y} : item)])
}
// A still view shows one noisy sample at half size at once, then 4, 16 and the full count
// at full size: each step halves the noise. Only the last pass is denoised, the slowest part of a render.
function nextSamples(done,total) {
  return Math.min(total,done?done*4:1)
}
// A pass cannot be stopped, and a hand that holds the button may turn on at any moment. A long pass would then
// hold back the first picture of the next pause by seconds, so it waits for the release. How long: as the last
// one of this size here, or as the pass just finished tells.
function longPass(job) {
  const n=job.pose.samples
  if(n<=4) return false
  return !((job.took?.[n] ?? job.passMs*n/job.passSamples*(job.sent?.renderScale===50?4:1))<=700)
}
function sendPose(job) {
  if(!job.ready || !job.pose || job.signal.aborted) return
  if(pointerHeld && longPass(job)) return
  const pose=job.pose
  job.ready=false
  job.finishing=pose.samples===job.samples
  job.sent=pose
  job.sentStamp=job.poseStamp
  job.sentGround=job.ground
  job.sentAt=Date.now()
  job.pose=null
  fetch('/render/final',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({live:job.live,pose}),signal:job.signal}).then(res=>{
      if(!res.ok) throw Error(tr('final.lostTheConnectionToCycles'))
    }).catch(e=>{ if(!job.signal.aborted) failRT(e) })
}
// The long last pass of a camera left behind holds back the first frame of the new one. Stop it only
// when a new start of Blender, as measured here, is quicker than the rest of the pass.
let rtRestart=0
function lastPassIsLonger(job) {
  const whole=job.passMs ? job.passMs*job.sent.samples/job.passSamples : Infinity
  return whole-(Date.now()-job.sentAt)>rtRestart
}
// Release the idle GPU allocation after a while. The finished frame stays cached. Two minutes
// cover looking at a picture and turning it again: a new start costs far more than a new camera.
function restRT() {
  clearTimeout(rtTimer)
  rtTimer=setTimeout(()=>{stopRT();if(rtMode&&page==='editor'&&rtPresented?.owner===cur)presentCycles(rtFrames.stamp)},120000)
}
function failRT(e) {
  console.error('Cycles viewport:',e.message,e.cause || '')
  stopRT()
  // The canvas keeps the last frame of this camera, or the ordinary 3D view.
  // Only a new edit or explicit retry may restart this failed pose.
  rtFrames.failed=rtMode
  rtFrames.step=null
  rtFrames.noBlender=e.cause==='blender'
  rtFrames.damaged=e.cause==='damaged'
  rtFrames.error=e instanceof TypeError ? tr('final.theRendererDidNotAnswer') : e.message
  presentCycles(rtFrames.stamp,rtFrames.error)
}
function drawRT(motion) {
  if(!rtMode) return
  const picture=!backEditing() && activeTreatment(cur.s)
  if(backEditing() || picture) {
    stopRT()
    // Page artwork and a generated picture are explicitly outside the live camera.
    photo.dataset.renderer='studio';photo.dataset.frameState=picture?'current':'editing'
    $('#rtSetup').textContent=picture?'':tr('final.editingStudio')
    return
  }
  const s=cur.s, stamp=JSON.stringify(s)
  if(dlg.open && !dlg.classList.contains('floating')) { stopRT();presentCycles(stamp);return }
  // The font draws the frame again when it arrives or fails: Cycles starts then.
  if(fontJobs([s]).length) { stopRT();presentCycles(stamp,tr('fonts.waiting'));return }
  if(rtFrames.stamp!==stamp || rtFrames.owner!==cur) {
    const scene=rtSceneKey(s)
    const changed=rtFrames.owner!==cur || !scene || scene!==rtFrames.scene
    if(changed) stopRT()
    rtFrames={stamp,owner:cur,scene}
  }
  rtFrames.moving=motion
  // At rest at the camera of the last picture: go on from it, not from noise.
  if(!motion && !rtFrames[rtMode] && rtPresented?.owner===cur && rtPresented.mode===rtMode && rtPresented.stamp===stamp) rtFrames[rtMode]=rtPresented
  const frame=rtFrames[rtMode]
  presentCycles(stamp,rtFrames.error || (frame?.done?'':rtJob?.wait || tr('final.rendering')))
  if(frame?.done || rtFrames.failed===rtMode) {
    $('#rtModes').removeAttribute('aria-busy')
    if(rtJob && !motion) {rtJob.pose=null;restRT()}
    return
  }
  $('#rtModes').setAttribute('aria-busy','true')
  if(motion) {
    // The 3D view follows the pointer. A pose of a moving camera would be out of date before its
    // frame is ready and only delay the first one after the stop, so the worker waits for a pause.
    clearTimeout(rtTimer)
    if(rtJob) rtJob.pose=rtJob.stamp=null
    return
  }
  if(rtJob?.finishing && rtJob.sentStamp!==stamp && lastPassIsLonger(rtJob)) stopRT()
  const controller=rtJob ??= new AbortController()
  const {signal}=controller
  const simple=rtMode==='simple'
  const samples=simple?8:32
  {
    clearTimeout(rtTimer)
    if(controller.stamp===stamp) return
    controller.stamp=stamp
    controller.samples=samples
    controller.revision=(controller.revision||0)+1
    controller.poseStamp=stamp
    const worlds=models.map(m=>m.matrixWorld.elements.slice()), supportStamp=worlds.join('|')+s.floorY
    if(supportStamp!==controller.supportStamp){controller.supportStamp=supportStamp;controller.receiverY=s.floating?null:receiverFloorY(undefined,s)}
    controller.pose={camera:camera.matrixWorld.elements.slice(),...cyclesLens(s),px:s.px,py:s.py,
      worlds,receiverY:controller.receiverY,revision:controller.revision,
      renderScale:frame?100:50,samples:nextSamples(frame?.frame,samples),stripe:studioSettings(s).stripe,
      ...(lightPreset(s).points?{studioPoints:threePointRows(s),keyAxis:studioSettings(s).axis}:{})}
    controller.ground=editorShadow(s)?shadowedGround(s,s.w,s.h):null
    if(controller.live) return sendPose(controller)
    controller.live=crypto.randomUUID()
  }
  async function show(msg) {
    if(signal.aborted) return
    if(msg.ready) {
      controller.ready=true
      controller.finishing=false
      return sendPose(controller)
    }
    if(!msg.url) {
      const step=/(\d+)\/\d+/.exec(msg.status||'')
      if(msg.status || msg.device) controller.wait=msg.status===tr('final.preparingMetalOrGpuThe') ? msg.status : ''
      // Samples of a camera left behind do not count for this one.
      if(step && controller.sentStamp!==rtFrames.stamp) return
      if(step) {rtFrames.step=+step[1];return presentCycles(rtFrames.stamp,tr(controller.finishing?'final.denoising':'final.rendering'))}
      // Device selection is not a completed frame. Distinguish it from its pixels.
      // Cycles does not report its denoiser, so the pass that includes it says so.
      if(msg.status || msg.deviceInfo?.state==='selected')presentCycles(rtFrames.stamp,
        msg.status ? controller.finishing && !controller.wait ? tr('final.denoising') : msg.status : tr('final.renderingOn')+' '+msg.device)
      return
    }
    controller.passMs=Date.now()-controller.sentAt
    controller.passSamples=controller.sent.samples
    ;(controller.took??={})[controller.passSamples]=controller.passMs
    if(controller.startedAt) {rtRestart=Date.now()-controller.startedAt;controller.startedAt=0}
    let img=msg.picture
    if(!img) {
      img=new Image()
      img.src=msg.url
      await img.decode()
    }
    if(signal.aborted || controller!==rtJob || page!=='editor' || rtFrames.owner!==cur || JSON.stringify(cur.s)!==rtFrames.stamp) return
    if(msg.revision!==controller.sent?.revision || controller.sentStamp!==rtFrames.stamp) return
    if((img.naturalWidth??img.width)!==msg.pixelWidth || (img.naturalHeight??img.height)!==msg.pixelHeight)throw Error(tr('final.theCyclesFrameSizeDoes'),{cause:'live picture size differs from the request'})
    if(!Number.isInteger(msg.frame) || msg.frame!==controller.sent.samples || msg.done!==(msg.frame===samples) || msg.deviceInfo?.state!=='rendered')throw Error(tr('final.cyclesDidNotConfirmThe2'),{cause:'live pass, sample count or device not confirmed'})
    const completed={img,done:msg.done,frame:msg.frame,denoised:msg.denoised,device:msg.device,receiverY:msg.receiverY,lowRes:controller.sent.renderScale===50}
    rtPresented={...completed,owner:cur,mode:rtMode,stamp:controller.sentStamp,revision:msg.revision,backend:msg.deviceInfo.backend}
    rtFrames[rtMode]=completed
    rtFrames.step=null
    presentCycles(rtFrames.stamp,msg.done?'':tr('final.refining'))
    // The still view that comes after the motion asks for the next pass.
    if(controller.live && !rtFrames.moving) {
      if(msg.done) {
        $('#rtModes').removeAttribute('aria-busy')
        restRT()
      } else {
        controller.stamp=controller.poseStamp=controller.sentStamp
        controller.pose={...controller.sent,samples:nextSamples(msg.frame,samples),renderScale:100}
      }
    }
  }
  async function start() {
    controller.startedAt=Date.now()
    try {
      const data=finalScene(s,s.w,samples,false,!!controller.live)
      if(simple) Object.assign(data,{singlePass:true,bounces:6})
      data.viewport=true
      if(controller.live) Object.assign(data,{live:controller.live,worlds:controller.pose.worlds})
      await show(await renderCycles(data,signal,show))
    } catch(e) {
      if(!signal.aborted) failRT(e)
    } finally {
      if(rtJob===controller) stopRT()
    }
  }
  start()
}

let lastFinal
function openFinal() {
  const finished=rtFrames[rtMode]
  const cachedLive=rtMode && rtFrames.owner===cur && rtFrames.stamp===JSON.stringify(cur.s) &&
    finished?.done && !finished.lowRes && finished.frame===(rtMode==='simple'?8:32) &&
    finished.img.naturalWidth===cur.s.w && finished.img.naturalHeight===cur.s.h && finished
  stopRT()
  const s=cur.s
  const stamp=()=>JSON.stringify(s)
  const snapshot=stamp()
  const fallbacks=cyclesMaterialFallbacks([s])
  const preview=surface(1,1).canvas
  modal(tr('final.studioFinal'),`
    <div id="pt" class="stack">
      <div class="spread">
        <div class="seg"><button id="ptStudio">${tr('final.studio')}</button><button id="ptResult">${tr('final.final')}</button></div>
        <label><input type="checkbox" id="ptAlpha" ${s.bg===null?'disabled checked':''}> ${tr('final.transparentPng')}</label>
      </div>
      <small id="ptMaterialNotice" role="note" ${fallbacks.length?'':'hidden'}>${materialFallbackText(fallbacks)}</small>
      <small id="ptFontNotice" role="note" hidden></small>
      <img alt="${tr('final.exportPreview')}">
      <div class="spread"><small role="status"></small><small id="ptDevice"></small></div>
      <div class="spread">
        <select aria-label="${tr('final.finalQuality')}">
          <option value="8">${tr('final.test')} · ${s.w} × ${s.h} · 8</option>
          <option value="32">${tr('final.standard')} · ${s.w} × ${s.h} · 32</option>
          <option value="128">${tr('final.detailed')} · ${s.w} × ${s.h} · 128</option>
        </select>
        <button id="ptSave" class="outline">${tr('final.downloadPng')}</button>
        <button id="ptStart" class="primary">${tr('final.startFinal')}</button>
      </div>
    </div>`,null)
  const root=$('#pt'), status=$('#pt [role=status]'), device=$('#ptDevice'), img=$('#pt img')
  const alpha=$('#ptAlpha'), quality=$('#pt select'), start=$('#ptStart'), save=$('#ptSave')
  const studio=$('#ptStudio'), result=$('#ptResult')
  let job, mode, currentPNG, pending, message='', saved
  function show(final) {
    mode=final
    const before=motionBefore(studio.parentNode)
    studio.classList.toggle('on',!final)
    result.classList.toggle('on',final)
    motionAfter(studio.parentNode,before)
    studio.textContent=tr('final.studio')
    result.disabled=!currentPNG && !job
    img.src=final && currentPNG ? currentPNG : preview.toDataURL()
    status.textContent=final ? message : tr('final.studioFraming')
    save.disabled=!final || !saved
  }
  function reset() {
    const sameAlpha=alpha.checked===(s.bg===null)
    paint(s,preview,s.w,alpha.checked,false,false,false,false,false,true)
    const cached=lastFinal?.stamp===snapshot && lastFinal.alpha===alpha.checked ? lastFinal : null
    saved=cached?.url
    currentPNG=saved || (sameAlpha && cachedLive?.img?.src) || null
    device.textContent=cached?.device||(sameAlpha && cachedLive?.device)||''
    message=cached?.message||(currentPNG?'Cycles · '+cachedLive.frame+' samples':'')
    show(!!currentPNG)
  }
  function fontNotice() {
    const note=$('#ptFontNotice')
    note.textContent=sceneFontNotes([s]).join(' ')
    note.hidden=!note.textContent
  }
  const waiting=fontJobs([s],true).length
  reset()
  fontNotice()
  if(waiting)fontsReady([s]).then(()=>{
    if(!root.isConnected)return
    fontNotice()
    if(job)return
    // The kept picture was made while the font was missing.
    if(layerFonts([s]).every(f=>f.kind!=='google' || googleReady(f)))lastFinal=null
    reset()
  })
  alpha.onchange=reset
  studio.onclick=()=>show(false)
  result.onclick=()=>show(true)
  save.onclick=()=>{
    const a=document.createElement('a')
    a.href=saved
    a.download=exportName(s.name)+'-final.png'
    a.click()
  }
  function cancel() {
    job?.abort()
    job=null
    finalRunning=false
    start.textContent=tr('final.startFinal')
    quality.disabled=alpha.disabled=false
    alpha.disabled=s.bg===null
  }
  dlg.addEventListener('close',cancel,{once:true})
  start.onclick=async()=>{
    if(job) {
      cancel()
      pending=false
      currentPNG=saved
      message=saved?tr('final.cancelledPreviousFinal'):tr('final.renderCancelled')
      show(true)
      return
    }
    const controller=job=new AbortController()
    finalRunning=true
    const samples=Number(quality.value)
    quality.disabled=alpha.disabled=true
    start.textContent=tr('export.cancel')
    pending=false
    message=tr('final.preparing')+(saved?' · '+tr('final.showingThePreviousFinal'):' · '+tr('final.showingStudio'))
    device.textContent=''
    show(true)
    try {
      await new Promise(r=>setTimeout(r,40))
      await draftBeforeRender()
      await fontsReady([s])
      if(controller!==job)return
      fontNotice()
      const data=finalScene(s,s.w,samples,alpha.checked)
      const frame=await renderCycles(data,controller.signal,msg=>{
        if(cur.s!==s || stamp()!==snapshot) throw Error(tr('final.theSceneHasChangedOpen'))
        if(msg.device) device.textContent=msg.device
        if(msg.status) message=msg.status
        if(msg.url) {
          currentPNG=msg.url
          pending=true
          message=tr('final.testFrameSamples',{frame:msg.frame})
          show(mode)
        }
        if(mode) status.textContent=message+(pending?' · '+tr('final.draft'):saved?' · '+tr('final.previousFinal'):'')
      })
      if(controller!==job || !root.isConnected) return
      if(cur.s!==s || stamp()!==snapshot) throw Error(tr('final.theSceneHasChangedOpen'))
      device.textContent=frame.device || device.textContent
      saved=currentPNG=frame.url
      message=`${tr('final.doneSamplesS',{width:data.width,height:data.height,frame:frame.frame,seconds:frame.seconds})}`
      lastFinal={url:saved,device:device.textContent,stamp:snapshot,alpha:alpha.checked,message}
      cancel()
      show(true)
    } catch(e) {
      if(job!==controller)return
      currentPNG=saved
      console.error('Cycles Final:',e.message,e.cause || '')
      message=e.message+(saved?' · '+tr('final.previousFinal'):'')
      cancel()
      show(true)
    }
  }
}
