// An intrinsic strip on ONE convex, extruded shell; no camera projection or neighbour meshes.
// Section the actual triangles and follow their closed perimeter. All distances are model units.
// way -1 runs along the strip the other way: version 1 mirrors artwork that goes over the top.
function wrapSection(geo,axis,origin,way=1){
 const p=geo.attributes.position,ind=geo.index?.array;const triCount=(ind?.length??p.count)/3;
 const P=i=>[p.getX(i),p.getY(i),p.getZ(i)],at=i=>ind?ind[i]:i;
 const V=axis==='x'?0:1,U=axis==='x'?1:0,D=2, uv=p=>[p[U],p[D]],hyp=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
 const box=new T.Box3().setFromBufferAttribute(p),scale=box.getSize(new T.Vector3()).length(),tol=scale*1e-6;
 const cut=origin[V]+tol*3.25;const graph=new Map(), corners=new Map(),tag=a=>a.map(n=>Math.round(n/tol)).join('/');
 function edge(a,b){const i=tag(a),j=tag(b);if(i===j)return;for(const [e,z,pt] of [[i,j,a],[j,i,b]]){if(!graph.has(e))graph.set(e,new Set());graph.get(e).add(z);corners.set(e,pt)}}
 for(let t=0;t<triCount;t++){
  const v=[0,1,2].map(j=>P(at(3*t+j))),hits=[];
  for(let i=0;i<3;i++){const a=v[i],b=v[(i+1)%3],aa=a[V]-cut,bb=b[V]-cut;
   if((aa<0)===(bb<0))continue;const f=aa/(aa-bb);hits.push([a[U]+f*(b[U]-a[U]),a[D]+f*(b[D]-a[D])]);}
  if(hits.length===2)edge(...hits)
 }
 // A branch or disconnected contour is ambiguous. Refuse, never stamp a second shell.
 if(graph.size<3||[...graph.values()].some(v=>v.size!==2))return null
 const start=graph.keys().next().value,loop=[];let current=start,prev=null;
 do{loop.push(corners.get(current));const next=[...graph.get(current)].find(k=>k!==prev);prev=current;current=next}while(current!==start&&loop.length<=graph.size)
 if(loop.length!==graph.size)return null
 // Front (+Z) advances towards +U. Wrong winding mirrors text on the back.
 const area=loop.reduce((s,a,i)=>{let b=loop[(i+1)%loop.length];return s+a[0]*b[1]-b[0]*a[1]},0);
 if(area>0)loop.reverse();
 // Reject concave/inset boundaries. Choosing the nearest of two facing branches there is unsafe.
 for(let i=0;i<loop.length;i++){const a=loop[i],b=loop[(i+1)%loop.length],c=loop[(i+2)%loop.length];const cross=(b[0]-a[0])*(c[1]-b[1])-(b[1]-a[1])*(c[0]-b[0]);if(cross>tol*(hyp(a,b)+hyp(b,c))*2)return null}
 let total=0;const segments=loop.map((a,i)=>{const b=loop[(i+1)%loop.length],l=hyp(a,b),s=total;total+=l;return {a,b,l,s}});
 function nearest(a){let best=null;for(const {a:x,b:y,l,s} of segments){const dx=y[0]-x[0],dy=y[1]-x[1],t=Math.max(0,Math.min(1,((a[0]-x[0])*dx+(a[1]-x[1])*dy)/(l*l))),dist=Math.hypot(a[0]-x[0]-t*dx,a[1]-x[1]-t*dy);
 if(!best||dist<best.dist)best={s:s+t*l,dist}}return best}
 const offset=nearest(uv(origin)).s;
 const coord=a=>{const q=nearest(uv(a));return {u:way*printDelta(q.s-offset,total),v:origin[V]-a[V],dist:q.dist}}
 const point=(u,v)=>{const s=((offset+way*u)%total+total)%total,g=segments.find(g=>s<=g.s+g.l)||segments.at(-1),f=(s-g.s)/g.l,p=[];
  p[U]=g.a[0]+(g.b[0]-g.a[0])*f;p[D]=g.a[1]+(g.b[1]-g.a[1])*f;p[V]=origin[V]-v;return new T.Vector3(...p)}
 return {coord,point,total,scale,axisIndex:V}
}
// The plane that touches a wrapped layer at its centre: the frame and the handles lie in it.
function wrapPlane(m,t,x,y){
 const key=Object.keys(m.item.layers).find(k=>m.item.layers[k]===t),chart=m.gpu?.decals.get(key)?.chart;
 if(!chart?.point)return anchorPoint(t.anchor,x,y);
 const k=t.anchor.unit,e=chart.total*1e-4,at=(u,v)=>chart.point(t.x*k+u,t.y*k+v),c=at(0,0);
 return c.addScaledVector(at(e,0).sub(at(-e,0)),(x-t.x)*k/(2*e)).addScaledVector(at(0,e).sub(at(0,-e)),(y-t.y)*k/(2*e))
}
// Weld by physical edge only inside the picked child. Ignore disconnected islands and
// reject non-manifold branching edges, even if coincident faces share the same material slot.
function wrapComponent(geo,origin,faceIndex,scale){
 const p=geo.attributes.position,idx=geo.index?.array,at=i=>idx?idx[i]:i,n=(idx?.length??p.count)/3,
 ids=Array.from({length:p.count},(_,i)=>[p.getX(i),p.getY(i),p.getZ(i)].map(x=>Math.round(x/(scale*1e-7))).join(',')),edges=new Map(),adj=Array.from({length:n},()=>[]);
 let best=Infinity,seed=Number.isInteger(faceIndex)&&faceIndex>=0&&faceIndex<n?faceIndex:-1,fallback=0;
 for(let t=0;t<n;t++){
   const face=[0,1,2].map(j=>at(t*3+j));
   if(new Set(face.map(i=>ids[i])).size<3)continue;
   const av=new T.Vector3().fromBufferAttribute(p,face[0]),bv=new T.Vector3().fromBufferAttribute(p,face[1]),cv=new T.Vector3().fromBufferAttribute(p,face[2]);
   if(bv.sub(av).cross(cv.sub(av)).lengthSq()<scale**4*1e-22)continue;
   if(seed<0){const c=[0,1,2].map(j=>face.reduce((s,i)=>s+(j===0?p.getX(i):j===1?p.getY(i):p.getZ(i)),0)/3);
    const d=c.reduce((s,x,i)=>s+(x-origin[i])**2,0);if(d<best){best=d;fallback=t}}
   for(let j=0;j<3;j++){let a=ids[face[j]],b=ids[face[(j+1)%3]];if(a===b)continue;
    const key=a<b?a+';'+b:b+';'+a;let e=edges.get(key);if(!e)edges.set(key,e=[]);if(!e.includes(t))e.push(t)}
 }
 for(const v of edges.values())if(v.length===2){adj[v[0]].push(v[1]);adj[v[1]].push(v[0])}
 const todo=[seed<0?fallback:seed],seen=new Set();while(todo.length){const t=todo.pop();if(seen.has(t))continue;seen.add(t);for(const b of adj[t])if(!seen.has(b))todo.push(b)}return seen
}
function wrapGeometry(child,parentAnchor){
 const geo=child.geometry.clone().applyMatrix4(child.matrix),{position:p,normal:n}=geo.attributes,ind=geo.index?.array,
 a=parentAnchor.wrap,origin=parentAnchor.origin,section=wrapSection(geo,a.axis,origin,a.axis==='x'&&a.v>1?-1:1);if(!section)return null
 const at=i=>ind?ind[i]:i,verts=Array.from({length:p.count},(_,i)=>{const P=[p.getX(i),p.getY(i),p.getZ(i)],N=[n.getX(i),n.getY(i),n.getZ(i)];return {P,N,...section.coord(P)}});
 const connected=wrapComponent(geo,origin,a.face,section.scale);
 const period=section.total,half=period/2,unit=parentAnchor.unit;let min=Infinity,max=-Infinity;
 const P=[],N=[],UV=[],I=[],accepted=new Set();const mix=(a,b,t)=>({P:a.P.map((v,i)=>v+(b.P[i]-v)*t),N:a.N.map((v,i)=>v+(b.N[i]-v)*t),u:a.u+(b.u-a.u)*t,v:a.v+(b.v-a.v)*t});
 function clip(arr,bound,sign){let out=[];for(let i=0;i<arr.length;i++){const A=arr[i],B=arr[(i+1)%arr.length],va=(A.u-bound)*sign,vb=(B.u-bound)*sign;if(va>=0)out.push(A);if((va<0)!==(vb<0))out.push(mix(A,B,va/(va-vb)))}return out}
 for(let i=0;i<(ind?.length??p.count);i+=3){if(!connected.has(i/3))continue;let pts=[0,1,2].map(j=>verts[at(i+j)]);
 const [A,B,C]=pts.map(v=>new T.Vector3(...v.P));const fn=B.sub(A).cross(C.sub(A));if(fn.lengthSq()<1e-18||Math.abs(fn.normalize().getComponent(section.axisIndex))>.08||pts.some(v=>v.dist>section.scale*.0015))continue;
 pts=pts.map(v=>({...v,u:pts[0].u+printDelta(v.u-pts[0].u,period)}));
 for(const shift of [0,-period,period]){let poly=pts.map(v=>({...v,u:v.u+shift}));poly=clip(poly,-half,1);if(poly.length<3)continue;poly=clip(poly,half,-1);if(poly.length<3)continue;
  accepted.add(i/3);const start=P.length/3;for(const v of poly){const nrm=new T.Vector3(...v.N).normalize().toArray(),lift=section.scale*2.8e-4;P.push(...v.P.map((c,i)=>c+lift*nrm[i]));N.push(...nrm);UV.push(v.u,v.v);min=Math.min(min,v.v);max=Math.max(max,v.v)}
  for(let j=1;j<poly.length-1;j++)I.push(start,start+j,start+j+1);
 }}
 if(!I.length||!(max>min))return null;
 // Fix the proof's atlas discontinuity opposite its pinned point. Slice triangles there instead of interpolating across 2π.
 for(let i=0;i<UV.length;i+=2){UV[i]=.5+UV[i]/period;UV[i+1]=1-(UV[i+1]-min)/(max-min)}
 const out=geo.clone();out.clearGroups();for(const k of Object.keys(out.attributes))out.deleteAttribute(k);out.setAttribute('position',new p.constructor(new Float32Array(P),3));out.setAttribute('normal',new p.constructor(new Float32Array(N),3));out.setAttribute('uv',new p.constructor(new Float32Array(UV),2));out.setIndex(I);
 section.accepts=face=>accepted.has(face);return {geo:out,indices:I,uvs:UV,chart:section,w:period/unit,h:(max-min)/unit,left:-half/unit,top:min/unit}
}
// Explicit opt-in; limit this pilot to one rigid closed component, never the stack or loose lid.
function canSurfaceWrap(o){return !!o && (['box','card','bottle','can','cup'].includes(products[o.kind]?.shape)||['can','cup','bottle'].includes(o.kind)) && !sheetBent(o)}
function wrapPressConflict(o,key){
 const f=o?.layers?.[key]?.press;return f?.v===1 && (!!Number(f.depth) && !f.thin || (f.fill??1)!==1)
}
function chooseWrap(o,key,axis='y'){
 if(!canSurfaceWrap(o)||!canPlaceOnFace(o,key))return;
 if(wrapPressConflict(o,key))return toast(tr('surfaceWrap.wrappingDoesNotSupportEmbossing'));
 placingLayer=placingLayer?null:{item:o,wrapKey:key,place(hit){
   const m=models[hit.index],child=m.children[hit.child],a=hit.faceAddress;
   if(m.item!==o||!child||!a)return;
   const normal=a.normal; if(axis==='y'&&Math.abs(normal[1])>.1||axis==='x'&&Math.abs(normal[0])>.1&&!flowKind(o,[{along:axis}])){toast(tr('surfaceWrap.chooseAnOuterFaceAcross'));return}
   const done=wrapLayer(m,o,key,hit,axis);
   if(done)return;
   const config={...a,wrap:{v:axis==='x'?2:1,axis,face:hit.faceId}},shape=done===undefined&&wrapGeometry(child,config);
   if(!shape || !shape.chart.accepts(hit.faceId)){toast(tr('surfaceWrap.chooseASideWallOf'));return}
   change(()=>{let t=o.layers[key];if(axis==='x')turnLayer(o.kind,t,-90);setFace(o,t,{anchor:config});delete t.sticker})
 }};if(placingLayer)toast(tr('surfaceWrap.clickAFaceOfThe'));redraw()
}

function wrapWarning(o,key,model){
 if(!o?.layers?.[key]?.anchor?.wrap)return '';
 if(wrapPressConflict(o,key))return tr('surfaceWrap.moveTheArtworkBackTo');
 if(!canSurfaceWrap(o))return tr('surfaceWrap.theWrapIsNotShown');
 if(model && (!model.gpu?.decals?.get(key)?.chart || !model.gpu.decals.get(key).canvas))return tr('surfaceWrap.couldNotMoveTheWrap');
 return ''
}
function requireWrapExport(s,models){
 const visible=s.items.filter(o=>!o.hidden);
 for(let i=0;i<visible.length;i++){const o=visible[i];for(const key of layerKeys(o)){if(!o.layers[key].anchor?.wrap)continue;
  const model=models[i],missing=!model || model.item!==o;
  const message=missing?tr('surfaceWrap.theStickerSurfaceWasNot'):wrapWarning(o,key,model);
  if(message)throw Error(tr('surfaceWrap.exportStopped')+' '+message)
 }}
}
function copyWrapLayer(o,key){
 if(!o?.[key] || !o.layers[key].anchor?.wrap && !o.layers[key].along)return;
 change(()=>{o.counter??=0;let k;do{k='print'+(++o.counter)}while(o.layers[k]);
 const [w,h]=dimensions(o,key),ink=printInk(o,key);
 o[k]=o[key];const copy=o.layers[k]=structuredClone(o.layers[key]);if(ink)copy.color=ink;
 const [nw,nh]=dimensions(o,k);copy.sx*=w/nw;copy.sy*=h/nh;copy.x+=16;selected=k})
}
