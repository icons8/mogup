// Paper and board by the material of the model. Printed carriers hold their paper in another body,
// a pouch is film: the coated stocks suit them, bare fibres do not.
function finePaperEligible(o){
 const p=products[o?.kind]
 return !!o&&!o.glass&&(!!o.anyFinish||(p?p.material==='paper'&&!p.film:['box','book','poster'].includes(o.kind)))
}
function finePaperActive(o){return o?.paperFinishId==='fine20'&&finePaperEligible(o)}
// New stationery of the library starts on it: cards, sheets, brochures, folders, notebooks, posters. Boxes, bags
// and cups only offer it. Saved objects have no paperFinishId and keep their look.
function startFinePaper(o){
 const print=products[o.kind]?['print','office'].includes(products[o.kind].category):o.kind!=='box'
 if(print&&!o.paperFinishId&&finePaperEligible(o)&&!catalogRecipe(o)&&!selectedShellFinish(o))o.paperFinishId='fine20'
 return o
}
// Gloss or metal asked for by hand wins over the paper, which has a gloss of its own.
function glossOverPaper(o){if(paperFinishRecipe(o)&&(o.gloss>30||metalOf(o)>0))clearPaperFinish(o)}
// RGBA8 texels across ten mip levels, once per renderer, not per placement.
function fineInkRoom(budget,resident,items){return budget-(resident||items.some(finePaperActive)?349525:0)}
let sharedFinePixels
function finePixels(){
 if(sharedFinePixels)return sharedFinePixels
 const b=unpack(finePaperData[0]),n=512
 const h=(x,y)=>{let i=2*((y&511)*n+(x&511));return (b[i]+256*b[i+1])/65535}
 const data=new Uint8Array(n*n*4),s=.020*n/24
 for(let y=0;y<n;y++)for(let x=0;x<n;x++){const i=y*n+x
  data[4*i]=b[2*i+1];data[4*i+1]=b[2*i]
  data[4*i+2]=128+Math.round(127*s*(h(x+1,y)-h(x-1,y)))
  data[4*i+3]=128+Math.round(127*s*(h(x,y+1)-h(x,y-1)))
 }
 return sharedFinePixels=data
}
// Scene units in a millimetre of the paper, and how much of the 12 mm chart a size given by hand adds:
// the object grows, its fibres do not.
const finePaperUnit=o=>modelScale(o.kind)*(o.fit||1)
const finePaperSpan=o=>[ownScale(o),ownScale(o,o.height)]
// Unfolds the paper of a model like a dieline: every triangle turns around the edge it shares with the one
// before it, so fibres run on across folds, rounded corners and walls. Each triangle keeps its true size.
// Flat and long joints go first, what cannot be laid flat parts at the short ones.
function paperChart(model,unit,slots=[0,3,4]){
 const parts=model.children.filter(m=>[].concat(m.material).some(a=>slots.includes(a.renderSlot??a.slot)))
 const inv=1/(12*unit),grid=.01*unit,ids=new Map(),xyz=[],corner=[]
 const p=new T.Vector3()
 for(const child of parts){
  const {index,attributes:{position}}=child.geometry
  const own=Array.from({length:position.count},(_,i)=>{
   p.fromBufferAttribute(position,i).applyMatrix4(child.matrixWorld)
   const key=Math.round(p.x/grid)+','+Math.round(p.y/grid)+','+Math.round(p.z/grid)
   if(!ids.has(key)){ids.set(key,xyz.length/3);xyz.push(p.x,p.y,p.z)}
   return ids.get(key)
  })
  for(let i=0,n=index?.count??position.count;i<n;i++)corner.push(own[index?index.array[i]:i])
 }
 const count=corner.length/3,normal=new Float64Array(3*count),area=new Float64Array(count),chart=new Float64Array(6*count)
 const at=(c,k)=>xyz[3*corner[c]+k],edges=new Map(),done=new Uint8Array(count)
 for(let t=0;t<count;t++){
  const a=3*t,[ux,uy,uz,vx,vy,vz]=[1,2].flatMap(j=>[0,1,2].map(k=>at(a+j,k)-at(a,k)))
  const n=[uy*vz-uz*vy,uz*vx-ux*vz,ux*vy-uy*vx],l=Math.hypot(...n)
  // A triangle without area, as at the pole of a lathe, carries no fibres and joins nothing.
  if(l<1e-12){done[t]=1;continue}
  area[t]=l;for(let k=0;k<3;k++)normal[a+k]=n[k]/l
  for(let j=0;j<3;j++){
   const u=corner[a+j],v=corner[a+(j+1)%3],key=u<v?u*4294967296+v:v*4294967296+u
   if(edges.has(key))edges.get(key).push(a+j);else edges.set(key,[a+j])
  }
 }
 const joined=c=>{const t=c-c%3,u=corner[c],v=corner[t+(c+1)%3];return edges.get(u<v?u*4294967296+v:v*4294967296+u)}
 const heap=[],before=(a,b)=>a[0]!==b[0]?a[0]>b[0]:a[1]<b[1]
 function push(v){
  let i=heap.push(v)-1
  for(let up;i&&before(v,heap[up=(i-1)>>1]);i=up)heap[i]=heap[up]
  heap[i]=v
 }
 function pop(){
  const top=heap[0],v=heap.pop();if(!heap.length)return top
  let i=0
  for(let c;(c=2*i+1)<heap.length;i=c){
   if(c+1<heap.length&&before(heap[c+1],heap[c]))c++
   if(!before(heap[c],v))break
   heap[i]=heap[c]
  }
  heap[i]=v;return top
 }
 const seen=new Uint8Array(count)
 for(let first=0;first<count;first++){
  if(done[first]||seen[first])continue
  const piece=[first],sides=new Map();seen[first]=1
  for(let i=0;i<piece.length;i++){
   const t=piece[i],a=3*t,key=[0,1,2].map(k=>Math.round(normal[a+k]*50)).join()
   const side=sides.get(key)||{area:0,t};side.area+=area[t];if(area[t]>area[side.t])side.t=t;sides.set(key,side)
   for(let j=0;j<3;j++)for(const c of joined(a+j)){const next=(c-c%3)/3;if(!seen[next]){seen[next]=1;piece.push(next)}}
  }
  // The largest side, the front one of two equal, lies on the chart by its place in the model.
  const weight=q=>q.area*(1+.01*normal[3*q.t+2]),seed=[...sides.values()].reduce((a,b)=>weight(b)>weight(a)?b:a).t
  const n=new T.Vector3(...normal.slice(3*seed,3*seed+3)),turned=Math.abs(n.x)>.8
  const u=new T.Vector3(...(turned?[0,0,1]:[1,0,0])).addScaledVector(n,-(turned?n.z:n.x)).normalize(),v=new T.Vector3().crossVectors(n,u).normalize()
  if(Math.abs(n.y)>.8&&v.z<0)v.multiplyScalar(-1)
  for(let c=3*seed;c<3*seed+3;c++){p.set(at(c,0),at(c,1),at(c,2));chart[2*c]=p.dot(u)*inv;chart[2*c+1]=p.dot(v)*inv}
  const middle=[0,1,2].map(k=>(at(3*seed,k)+at(3*seed+1,k)+at(3*seed+2,k))/3)
  function open(t){
   done[t]=1
   for(let c=3*t;c<3*t+3;c++)for(const other of joined(c)){
    const next=(other-other%3)/3;if(done[next])continue
    const b=3*t+(c+1)%3,flat=[0,1,2].reduce((s,k)=>s+normal[3*t+k]*normal[3*next+k],0)
    const length=Math.hypot(...[0,1,2].map(k=>at(b,k)-at(c,k)))
    push([Math.round(2*Math.log2(length*Math.max(.05,flat))),Math.hypot(...[0,1,2].map(k=>(at(b,k)+at(c,k))/2-middle[k])),c,other])
   }
  }
  open(seed)
  while(heap.length){
   const [,,c,other]=pop(),t=other-other%3;if(done[t/3])continue
   const b=c-c%3+(c+1)%3,across=c-c%3+(c+2)%3,far=t+(other+2)%3,same=corner[other]===corner[c]
   const e=[0,1,2].map(k=>at(b,k)-at(c,k)),d=[0,1,2].map(k=>at(far,k)-at(c,k)),l=Math.hypot(...e)
   const along=(e[0]*d[0]+e[1]*d[1]+e[2]*d[2])/l,off=Math.sqrt(Math.max(0,d[0]**2+d[1]**2+d[2]**2-along**2))
   let x=chart[2*b]-chart[2*c],y=chart[2*b+1]-chart[2*c+1];const m=Math.hypot(x,y);x/=m;y/=m
   const side=-Math.sign(x*(chart[2*across+1]-chart[2*c+1])-y*(chart[2*across]-chart[2*c]))||1
   const put=(q,X,Y)=>{chart[2*q]=X;chart[2*q+1]=Y}
   put(same?other:t+(other+1)%3,chart[2*c],chart[2*c+1])
   put(same?t+(other+1)%3:other,chart[2*b],chart[2*b+1])
   put(far,chart[2*c]+(x*along-y*side*off)*inv,chart[2*c+1]+(y*along+x*side*off)*inv)
   open(t/3)
  }
 }
 // A vertex splits only where the chart parts. Everything else of the mesh stays.
 let c=0
 for(const child of parts){
  const src=child.geometry,geo=src.clone(),length=src.index?.count??src.attributes.position.count
  const from=[],values=[],index=new Uint32Array(length),made=new Map()
  for(let i=0;i<length;i++,c++){
   const v=src.index?src.index.array[i]:i,key=v+','+Math.round(chart[2*c]*1e4)+','+Math.round(chart[2*c+1]*1e4)
   if(!made.has(key)){made.set(key,from.length);from.push(v);values.push(chart[2*c],chart[2*c+1])}
   index[i]=made.get(key)
  }
  const Attribute=src.attributes.uv.constructor
  for(const [name,a] of Object.entries(src.attributes)){
   const data=new Float32Array(from.length*a.itemSize)
   from.forEach((v,i)=>{for(let k=0;k<a.itemSize;k++)data[i*a.itemSize+k]=a.array[v*a.itemSize+k]})
   geo.setAttribute(name,new Attribute(data,a.itemSize))
  }
  geo.setAttribute('fineUV',new Attribute(new Float32Array(values),2))
  geo.setIndex(new Attribute(index,1))
  if(src.parameters)geo.parameters=src.parameters
  // An open object keeps the way back to its closed shape: its artwork is laid out there.
  if(src.fold)geo.fold=src.fold
  child.geometry=geo
 }
}
