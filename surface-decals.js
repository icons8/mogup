// A surface anchor is stored in the object's local space, so it follows every pose.
function canPlaceOnFace(o,key) {
  return o && !isDevice(o) && o.kind!=='web' && (key==='logo' || key==='caption' || key?.startsWith('print'))
}
function faceAnchor(model, hit) {
  const child=model.children.indexOf(hit.object)
  // The strap of a badge carries its artwork on a sheet of its own.
  if (model.userData.strap && [5,strapSlot].includes(hit.object.material.slot)) return null
  // Store the reverse in unrolled paper coordinates, even when selected mid-bend.
  if (model.gpu.paper && !foldOf(model) && hit.face.materialIndex===5) {
    const {width,height,depth}=hit.object.geometry.parameters
    return {child,origin:[(.5-hit.uv.x)*width,hit.uv.y*height,-depth/2],
      normal:[0,0,-1],right:[-1,0,0],down:[0,-1,0],unit:height/1152,paper:true}
  }
  const flat=unfoldHit(model,child,hit.faceIndex,model.worldToLocal(hit.point.clone()))
  const origin=flat?.point || model.worldToLocal(hit.point.clone())
  const normal=flat?.normal || hit.face.normal.clone().applyQuaternion(hit.object.quaternion).normalize()
  const back=unfoldFrame(model,child,origin.x,origin.y)
  const localCamera=model.worldToLocal(camera.position.clone()).applyMatrix4(back)
  if (normal.dot(localCamera.sub(origin))<0) normal.negate()
  const up=new T.Vector3(0,1,0).applyQuaternion(camera.quaternion).applyQuaternion(model.quaternion.clone().invert()).transformDirection(back)
  const right=up.cross(normal).normalize()
  const down=right.clone().cross(normal).normalize()
  // Match the physical pixel density of the original artwork.
  const geo=model.children[0].geometry
  const profile=geo.userData.profile
  const spec=products[model.name]
  const span=spec?.profile ? (spec.print[1]-spec.print[0])*productScale(spec)
    : profile ? profile.at(-1)[1]-profile[0][1] : geo.parameters.height
  return {child,origin:origin.toArray(),normal:normal.toArray(),right:right.toArray(),down:down.toArray(),unit:(span || 3.56)/1152}
}
function anchorPoint(anchor,x,y) {
  return new T.Vector3(...anchor.origin)
    .addScaledVector(new T.Vector3(...anchor.right), x*anchor.unit)
    .addScaledVector(new T.Vector3(...anchor.down), y*anchor.unit)
}
function anchorUV(anchor,point) {
  const delta=point.clone().sub(new T.Vector3(...anchor.origin))
  return {x:delta.dot(new T.Vector3(...anchor.right))/anchor.unit,
    y:delta.dot(new T.Vector3(...anchor.down))/anchor.unit}
}
function lookAtAnchor(s,o,anchor) {
  const model=models.find(m=>m.item===o)
  if (!model) return
  const fold=foldOf(model), n=new T.Vector3(...anchor.normal)
  if (fold) n.transformDirection(fold.frame(anchor.child,...anchor.origin))
  n.applyQuaternion(model.quaternion)
  s.cameraRoll=0
  Object.assign(s,cameraOrigin)
  s.angle=Math.atan2(n.x,n.z)/rad
  s.elev=bound(Math.asin(bound(n.y,-1,1))/rad,-89,89)
  s.px=s.py=0
  s.zoom=Math.min(1,s.zoom)
}
let placingLayer
function chooseFace(o,key) {
  if (!canPlaceOnFace(o,key)) return
  placingLayer=placingLayer ? null : o.layers[key]
  if (placingLayer) toast(tr('surfaceDecals.turnTheObjectWithThe'))
  redraw()
}
function setFace(o,layer,hit) {
  const was=layerStretch(o.kind,layer)
  delete layer.sticker // from the strap of a badge
  if (hit.slot===0) {
    delete layer.anchor
    Object.assign(layer,hit.uv)
  } else {
    layer.anchor=hit.anchor
    layer.x=layer.y=0
  }
  // The layer keeps its look between the wall and a face.
  restretch(layer,was,layerStretch(o.kind,layer))
}
function decalCanvas(o,key,preview,inkScale=1) {
  const [w,h]=dimensions(o,key)
  const scale=(preview?256:1024*inkScale)/Math.max(w,h)
  const c=surface(Math.max(1,Math.round(w*scale)),Math.max(1,Math.round(h*scale)))
  const image=printImage(o[key])
  if (o.layers[key].flow || o.layers[key].as) {
    // The same drawing as on the main print, so the artwork does not change when it moves to another face.
    if (!preview) c.imageSmoothingQuality='high'
    c.translate(c.canvas.width/2,c.canvas.height/2)
    c.scale(scale,scale)
    paintLayer(c,o,key)
  }
  else if (image) {
    if (!drawMogupMark(c,o[key],0,0,c.canvas.width,c.canvas.height))
      c.drawImage(image,0,0,c.canvas.width,c.canvas.height)
  }
  else if (o.layers[key].sampleText) {
    c.translate(c.canvas.width / 2,c.canvas.height / 2)
    c.scale(scale,scale)
    blockText(o,key,c)
  }
  else {
    c.fillStyle=printInk(o,key)
    // The fonts that ship with Mogup stay bold here, as in saved projects, and the narrow one has only its one weight.
    // Others keep the weight export waits for.
    const own=fontKind(o.layers[key])==='own'
    c.font=layerFont(o,key,own ? parseInt(nearestStyle(fontStyles(printFont(o,key),'own'),'700')) : layerWeight(o,key),Math.round(c.canvas.height*.86))
    c.textAlign='center'
    c.textBaseline='middle'
    c.fillText(o[key],c.canvas.width/2,c.canvas.height/2,c.canvas.width)
  }
  finishProof(c,o,true)
  return c
}

// Print coordinates, not viewport coordinates. Only verified rectangular planar patches
// of authored box/card shells qualify. Never refit a belt to one of its faces.
const decalFlatPatchCache=new WeakMap()
function decalFlatPatch(child,groupIndex){
  const g=child.geometry
  let cache=decalFlatPatchCache.get(g)
  if(!cache)decalFlatPatchCache.set(g,cache=new Map())
  if(cache.has(groupIndex))return cache.get(groupIndex)
  const group=g.groups[groupIndex], pos=g.attributes.position, uv=g.attributes.uv
  const axis=[0,0,1,1,2,2][group?.materialIndex]
  if(axis===undefined || !uv)return null
  // Outermost plane excludes rounded bevels; a flat top/bottom uses local +X as right.
  const sign=group.materialIndex%2?-1:1
  const right=axis===0?new T.Vector3(0,0,-sign):new T.Vector3(axis===1?1:sign,0,0)
  const normal=new T.Vector3().setComponent(axis,sign),down=right.clone().cross(normal)
  const meshIds=g.index?.array, rows=[]
  for(let j=group.start;j<group.start+group.count;j++){
    const i=meshIds?meshIds[j]:j,v=new T.Vector3().fromBufferAttribute(pos,i)
    rows.push({p:v,x:v.dot(right),y:v.dot(down),z:v.dot(normal),u:uv.getX(i),v:uv.getY(i)})
  }
  const top=rows.reduce((s,v)=>Math.max(s,v.z),-Infinity)
  const eps=Math.max(...['x','y','z'].map(k=>rows.reduce((s,v)=>Math.max(s,Math.abs(v[k])),0)),1e-3)*1e-6
  let flat=[],area=0
  for(let j=0;j<rows.length;j+=3){
    const [a,b,c]=rows.slice(j,j+3)
    if([a,b,c].some(v=>top-v.z>eps))continue
    const A=Math.abs((b.x-a.x)*(c.y-a.y)-(c.x-a.x)*(b.y-a.y))/2
    if(A>eps*eps){area+=A;flat.push(a,b,c)}
  }
  let patch=null
  if(flat.length){
    const ext=(k,f,init)=>flat.reduce((a,v)=>f(a,v[k]),init)
    const L=ext('x',Math.min,Infinity),R=ext('x',Math.max,-Infinity),U=ext('y',Math.min,Infinity),D=ext('y',Math.max,-Infinity)
    const pts=[[L,U],[R,U],[L,D],[R,D]].map(([x,y])=>flat.find(v=>Math.hypot(v.x-x,v.y-y)<eps*2))
    if(pts.every(Boolean) && Math.abs(area-(R-L)*(D-U))<area*1e-4)patch={pts,normal}
  }
  cache.set(groupIndex,patch);return patch
}
function selectedDecalFace(o,key){
  const t=o?.layers?.[key],a=t?.anchor,m=models.find(m=>m.item===o)
  if(!t||!o[key]||!m)return {why:tr('surfaceDecals.selectArtworkOnTheObject')}
  if(a?.wrap)return {why:tr('surfaceDecals.theWrapCoversSeveralFaces')}
  if(t.sticker && m.userData.sheet){
    const w=stickerWidth(o,m.userData.sheet)
    return {w,h:1152,cx:0,cy:576,angle:0}
  }
  if(!canPlaceOnFace(o,key)||!['box','card'].includes(products[o.kind]?.shape||o.kind))return {why:tr('surfaceDecals.aFlatRectangularFaceOf')}
  if(sheetBent(o))return {why:tr('surfaceDecals.aBentOrWavySheet')}
  if(Number.isInteger(a?.stackEdge)){
    const f=dragPrintFaces(m,0).find(f=>f.stackEdge===a.stackEdge)
    if(f){
      const c=anchorUV(a,f.C),r=new T.Vector3(...a.right),d=new T.Vector3(...a.down)
      return {w:f.w/a.unit,h:f.h/a.unit,cx:c.x,cy:c.y,angle:Math.atan2(f.ex.dot(d),f.ex.dot(r))/rad}
    }
  }
  const parts=flatParts(m).children
  for(const child of a?[parts[a.child]]:parts){
    if(!child?.geometry?.groups||!Array.isArray(child.material))continue
    for(let j=0;j<child.geometry.groups.length;j++){
      const group=child.geometry.groups[j]
      if(!a && child.material[group.materialIndex]?.slot!==0)continue
      const flat=decalFlatPatch(child,j);if(!flat)continue
      let pts
      if(a){
        const faceN=flat.normal.clone().applyQuaternion(child.quaternion).normalize()
        if(faceN.dot(new T.Vector3(...a.normal))<.99999)continue
        const positions=flat.pts.map(v=>v.p.clone().applyMatrix4(child.matrix))
        if(Math.abs(positions[0].clone().sub(new T.Vector3(...a.origin)).dot(faceN))>(paperStack(o)?.3:a.unit*.05))continue // The thickness may have changed since.
        pts=positions.map(v=>anchorUV(a,v))
      }else{
        const window=printWindow(o.kind)
        pts=flat.pts.map(q=>({x:(q.u-.5)*2048/printScale(o.kind),y:window.top+(1-q.v)*window.height}))
      }
      const [p,q,r]=pts,xx=q.x-p.x,xy=q.y-p.y,yx=r.x-p.x,yy=r.y-p.y
      const w=Math.hypot(xx,xy),h=Math.hypot(yx,yy)
      if(!(w>0&&h>0)||Math.abs(xx*yx+xy*yy)>w*h*1e-4)continue
      const cx=p.x+(xx+yx)/2,cy=p.y+(xy+yy)/2
      // Multiple carton panels share a single primary UV atlas. Pick only the one
      // actually containing the artwork centre, not an arbitrary first shell.
      if(!a && (Math.abs((t.x-cx)*xx+(t.y-cy)*xy)>w*w*.50001 ||
                Math.abs((t.x-cx)*yx+(t.y-cy)*yy)>h*h*.50001))continue
      return {w,h,cx,cy,angle:Math.atan2(xy,xx)/rad}
    }
  }
  return {why:tr('surfaceDecals.theCenterOfTheArtwork')}
}
function decalFaceControls(o,key){
  const f=selectedDecalFace(o,key),reason=f.why||''
  return '<div id="decalFaceTools" class="stack" data-reason="'+esc(reason)+'">'+btn('decalFace:fit',icon('Scan',16)+tr('surfaceDecals.fitToTheSelectedFace'),'outline',reason,!!reason)+
    btn('decalFace:align',icon('Angle',16)+tr('surfaceDecals.alignWithTheSlopeOf'),'outline',reason,!!reason)+
    (reason?'<small>'+esc(reason)+'</small>':'')+'</div>'
}
function syncDecalFaceControls(){
  const el=document.getElementById('decalFaceTools');if(!el)return
  const o=current();if((selectedDecalFace(o,selected).why||'')!==el.dataset.reason)el.outerHTML=decalFaceControls(o,selected)
}
function applyDecalFace(o,key,op){
  if(!['fit','align'].includes(op))return
  const f=selectedDecalFace(o,key)
  if(f.why)return toast(f.why)
  const t=o.layers[key]
  if(op==='align'){
    if(Math.abs(t.angle-f.angle)<1e-7)return
    return change(()=>turnLayer(o.kind,t,f.angle))
  }
  const [w,h]=dimensions(o,key), b=stickerRotatedExtent(w,h,t.sx,t.sy,(t.angle-f.angle)*rad)
  const k=Math.min(f.w/b.width,f.h/b.height)
  if(!Number.isFinite(k)||k<=0)return
  if(Math.abs(k-1)<1e-7 && Math.hypot(t.x-f.cx,t.y-f.cy)<1e-6)return
  change(()=>{t.sx*=k;t.sy*=k;t.x=f.cx;t.y=f.cy})
}

// Unfold only adjacent rectangular patches of the *picked child*. All area comparisons
// are in physical (model) space: perspective, screen zoom and UV atlas packing cannot
// change which face owns a print. This is planar placement, not the separate wrap tool.
function printStackCount(m) {
  const spec=products[m.name]
  return spec?.shape==='card' && spec.count>1 && !paperStack(m.item) && spec.count===m.children.length ? spec.count : 0
}
function dragPrintFaces(m,childIndex) {
  const count=printStackCount(m)
  if(!count)return singlePrintFaces(m,childIndex)
  // A registered, aligned card stack has one printable OUTER side, but is modelled as
  // twenty thin sheets. Use their actual triangles. No jumping between loose items.
  const byChild=m.children.map((_,i)=>singlePrintFaces(m,i))
  const result=[]
  for(const first of byChild[0]) {
    const ax=first.group.materialIndex
    if(ax>=4){const edge=ax===4?first:byChild.at(-1).find(f=>f.group.materialIndex===ax);if(edge)result.push(edge);continue}
    const pieces=byChild.map(list=>list.find(f=>f.group.materialIndex===ax))
    if(pieces.some(a=>!a))continue
    const all=pieces.flatMap(x=>x.P),xs=all.map(p=>p.dot(first.ex)),ys=all.map(p=>p.dot(first.ey))
    const L=Math.min(...xs),R=Math.max(...xs),U=Math.min(...ys),D=Math.max(...ys),Z=first.C.dot(first.n)
    const P=[[L,U],[R,U],[L,D],[R,D]].map(([x,y])=>first.ex.clone().multiplyScalar(x).addScaledVector(first.ey,y).addScaledVector(first.n,Z))
    result.push({...first,P,C:P[0].clone().lerp(P[3],.5),w:R-L,h:D-U,pieces,stackEdge:ax})
  }
  return result
}
function printFaceHit(face,hit){
  return (face.pieces||[face]).some(f=>hit.child===f.child && hit.faceId*3>=f.group.start && hit.faceId*3<f.group.start+f.group.count)
}
function anchorChildHit(m,a,child){
  return a.child===child || Number.isInteger(a.stackEdge) && child>=0 && child<printStackCount(m)
}
function stackPrintGeometry(m,a){
  if(!printStackCount(m) || a.stackEdge<0 || a.stackEdge>3)return
  const face=dragPrintFaces(m,0).find(f=>f.stackEdge===a.stackEdge)
  if(!face?.pieces || face.n.dot(new T.Vector3(...a.normal))<.9999)return
  const xyz=[],normals=[],uv=[],indices=[]
  for(const piece of face.pieces) {
    const i=xyz.length/3
    for(const p of piece.P){const s=anchorUV(a,p);uv.push(s);xyz.push(...p.clone().addScaledVector(face.n,.001).toArray());normals.push(...face.n.toArray())}
    indices.push(i,i+2,i+1,i+1,i+2,i+3)
  }
  const X=uv.map(p=>p.x),Y=uv.map(p=>p.y),left=Math.min(...X),top=Math.min(...Y),w=Math.max(...X)-left,h=Math.max(...Y)-top
  if(!(w>0&&h>0))return
  const uvs=uv.flatMap(p=>[(p.x-left)/w,1-(p.y-top)/h]),geo=m.children[0].geometry.clone(),attribute=geo.attributes.position.constructor
  geo.clearGroups();for(const k of Object.keys(geo.attributes))geo.deleteAttribute(k)
  geo.setAttribute('position',new attribute(new Float32Array(xyz),3));geo.setAttribute('normal',new attribute(new Float32Array(normals),3))
  geo.setAttribute('uv',new attribute(new Float32Array(uvs),2));geo.setIndex(indices)
  return {geo,indices,uvs,w,h,left,top}
}
function singlePrintFaces(m,childIndex) {
  const child=flatParts(m).children[childIndex], g=child?.geometry
  if(!g)return []
  return g.groups.flatMap((group,j)=>{
    const patch=decalFlatPatch(child,j)
    if(!patch || child.material[group.materialIndex]?.slot===5)return []
    const P=patch.pts.map(q=>q.p.clone().applyMatrix4(child.matrix))
    const x=P[1].clone().sub(P[0]),y=P[2].clone().sub(P[0])
    return [{j,group,patch,P,child:childIndex,bevel:g.userData.bevel||0,quat:child.quaternion,w:x.length(),h:y.length(),ex:x.normalize(),ey:y.normalize(),
      n:patch.normal.clone().applyQuaternion(child.quaternion).normalize(),C:P[0].clone().lerp(P[3],.5)}]
  })
}
function dragPrintMapping(o,f) {
  const area=printWindow(o.kind),uv=f.patch.pts.map(q=>({x:(q.u-.5)*2048/printScale(o.kind),y:area.top+(1-q.v)*area.height}))
  const [p,q,r]=uv, ax=q.x-p.x,ay=q.y-p.y,bx=r.x-p.x,by=r.y-p.y,det=ax*by-ay*bx
  if(Math.abs(det)<1e-6)return
  const u=f.ex.clone().multiplyScalar(f.w*by/det).addScaledVector(f.ey,-f.h*ay/det)
  const v=f.ex.clone().multiplyScalar(-f.w*bx/det).addScaledVector(f.ey,f.h*ax/det)
  return {u,v,point:(x,y)=>f.P[0].clone().addScaledVector(u,x-p.x).addScaledVector(v,y-p.y),
    uv:P=>{const d=P.clone().sub(f.P[0]),xx=d.dot(f.ex)/f.w,yy=d.dot(f.ey)/f.h;return {x:p.x+ax*xx+bx*yy,y:p.y+ay*xx+by*yy}}}
}
function beginPrintDrag(m,o,key,hit) {
  const t=o?.layers?.[key],shape=products[o?.kind]?.shape||o?.kind
  if(!m||!t||!hit||hit.index!==obj||!canPlaceOnFace(o,key)||!['card','box'].includes(shape)||
      t.sticker||t.anchor?.wrap||sheetBent(o))return
  const faces=dragPrintFaces(m,hit.child),f=faces.find(f=>printFaceHit(f,hit))
  if(!f)return
  const origin=new T.Vector3(...hit.localPoint)
  if(Math.abs(origin.clone().sub(f.C).dot(f.n))>1e-5)return // bevel
  let u,v,C,map
  if(t.anchor) {
    const a=t.anchor
    if(!anchorChildHit(m,a,hit.child)||f.n.dot(new T.Vector3(...a.normal))<.9999)return
    u=new T.Vector3(...a.right).multiplyScalar(a.unit);v=new T.Vector3(...a.down).multiplyScalar(a.unit)
    C=anchorPoint(a,t.x,t.y)
  } else {
    if(hit.slot!==0)return
    map=dragPrintMapping(o,f);if(!map)return
    u=map.u;v=map.v;C=map.point(t.x,t.y)
  }
  const [w,h]=dimensions(o,key),co=Math.cos(t.angle*rad),si=Math.sin(t.angle*rad)
  for (const face of faces) face.neighbours=new Map(faces.map(next=>[next,printHinge(face,next)]).filter(([,hinge])=>hinge))
  return {m,o,key,faces,f,child:hit.child,map,grab:origin.clone().sub(C),
    ax:u.clone().multiplyScalar(co).addScaledVector(v,si).multiplyScalar(t.sx*w/2),
    ay:u.clone().multiplyScalar(-si).addScaledVector(v,co).multiplyScalar(t.sy*h/2),w,h}
}
function printHinge(f,n) {
  if(f===n||Math.abs(f.n.dot(n.n))>1e-5)return
  // All patches here are axis-aligned rectangles on one authored convex box, but
  // exclude a hole, an internal panel, or a separate coplanar/parallel face.
  const pivot=f.C.clone().addScaledVector(n.n,n.C.clone().sub(f.C).dot(n.n))
  const d=pivot.clone().sub(f.C),e=pivot.clone().sub(n.C)
  const edgeRadius=(a,b)=>(Math.abs(a.ex.dot(b))*a.w+Math.abs(a.ey.dot(b))*a.h)/2
  const A=edgeRadius(f,n.n),B=edgeRadius(n,f.n),tol=Math.max(.00001,(f.bevel||0)*1.01,Math.min(f.w,f.h,n.w,n.h)*.12)
  if(Math.abs(Math.abs(d.dot(n.n))-A)>tol||Math.abs(Math.abs(e.dot(f.n))-B)>tol)return
  const q=f.quat.clone().setFromUnitVectors(f.n,n.n)
  return {q,fold:p=>p.clone().sub(pivot).applyQuaternion(q).add(pivot),
    unfold:p=>p.clone().sub(pivot).applyQuaternion(q.clone().invert()).add(pivot)}
}
function printCoverage(f,C,ax,ay) {
  const xy=p=>{const d=p.sub(f.C);return [d.dot(f.ex),d.dot(f.ey)]}
  let pts=[[-1,-1],[1,-1],[1,1],[-1,1]].map(([x,y])=>xy(C.clone().addScaledVector(ax,x).addScaledVector(ay,y)))
  const area=ps=>Math.abs(ps.reduce((s,a,i)=>{const b=ps[(i+1)%ps.length];return s+a[0]*b[1]-a[1]*b[0]},0))*.5
  const full=area(pts)
  for(const [k,sign,half] of [[0,1,f.w/2],[0,-1,f.w/2],[1,1,f.h/2],[1,-1,f.h/2]]){
    const out=[]
    for(let i=0;i<pts.length;i++){const a=pts[i],b=pts[(i+1)%pts.length],da=half-a[k]*sign,db=half-b[k]*sign
      if(da>=0)out.push(a)
      if((da<0)!==(db<0)){const t=da/(da-db);out.push(a.map((v,j)=>v+(b[j]-v)*t))}
    }
    pts=out
  }
  return full>1e-14?area(pts)/full:0
}
function movePrintDrag(d,hit) {
  if(!hit||hit.index!==obj || (hit.child!==d.child&&!printStackCount(d.m)))return true // stay on last valid surface
  const touched=d.faces.find(f=>printFaceHit(f,hit))
  if(!touched)return true
  const P=new T.Vector3(...hit.localPoint),f=d.f, t=d.o.layers[d.key]
  // A bevel triangle may be grouped with the flat face: project a few pixels to its plane,
  // never treat a disconnected plate or the back of a thin card as a neighbour.
  if(Math.abs(P.clone().sub(touched.C).dot(touched.n))>Math.min(touched.w,touched.h)*.05)return true
  P.addScaledVector(touched.n,touched.C.clone().sub(P).dot(touched.n))
  const hinge=touched!==f&&f.neighbours.get(touched)
  if(touched!==f&&!hinge)return true
  const C=(hinge?hinge.unfold(P):P).sub(d.grab)
  let center=C
  for(const [next,h] of f.neighbours) {
    const c=h.fold(C),ax=d.ax.clone().applyQuaternion(h.q),ay=d.ay.clone().applyQuaternion(h.q)
    if(printCoverage(next,c,ax,ay)<=.5+1e-7)continue
    const unit=t.anchor?.unit||Math.min(d.map.u.length(),d.map.v.length())
    const xAxis=ax.clone().normalize(),yAxis=xAxis.clone().cross(next.n).normalize()
    if(yAxis.dot(ay)<0)yAxis.negate()
    // Keep both the visual orientation and the owner's numeric rotation setting.
    const angle=t.angle*rad,co=Math.cos(angle),si=Math.sin(angle)
    const right=xAxis.clone().multiplyScalar(co).addScaledVector(yAxis,-si)
    const down=xAxis.clone().multiplyScalar(si).addScaledVector(yAxis,co)
    // A single immutable anchor per face. The renderer reuses the mesh during motion.
    t.anchor={child:next.child,origin:next.C.toArray(),normal:next.n.toArray(),right:right.toArray(),down:down.toArray(),unit}
    if(next.stackEdge!==undefined)t.anchor.stackEdge=next.stackEdge
    if(d.m.gpu.paper && next.n.z<-.9999 && !printStackCount(d.m))t.anchor.paper=true
    t.sx=2*ax.length()/(unit*d.w);t.sy=2*ay.length()/(unit*d.h)
    d.grab.applyQuaternion(h.q);Object.assign(d,{f:next,ax,ay});center=c;break
  }
  Object.assign(t,t.anchor?anchorUV(t.anchor,center):d.map.uv(center))
  return true
}
