// Opt-in first: only measured products checked with artwork, geometry and side views.
const finePaperKinds=Object.freeze(['noteWire','boxTuck','card90'])
function finePaperActive(o){return !!o&&!o.glass&&o.paperFinishId==='fine20'&&finePaperKinds.includes(o.kind)}
// RGBA8 texels across ten mip levels, once per renderer, not per placement.
function fineInkRoom(budget,resident,items){return budget-(resident||items.some(finePaperActive)?349525:0)}
let sharedFinePixels
function finePixels(){
 if(sharedFinePixels)return sharedFinePixels
 const b=Uint8Array.from(atob(finePaperData[0]),x=>x.charCodeAt(0)),n=512
 const h=(x,y)=>{let i=2*((y&511)*n+(x&511));return (b[i]+256*b[i+1])/65535}
 const data=new Uint8Array(n*n*4),s=.020*n/24
 for(let y=0;y<n;y++)for(let x=0;x<n;x++){const i=y*n+x
  data[4*i]=b[2*i+1];data[4*i+1]=b[2*i]
  data[4*i+2]=128+Math.round(127*s*(h(x+1,y)-h(x-1,y)))
  data[4*i+3]=128+Math.round(127*s*(h(x,y+1)-h(x,y-1)))
 }
 return sharedFinePixels=data
}
// One chart per plane, with a constant common origin. Metric on every triangle
// is orthonormal, independent of view, object orientation and UV0 orientation.
function paperChart(child,unit){
 const src=child.geometry,geo=src.index?src.toNonIndexed():src.clone()
 const pos=geo.attributes.position,values=new Float32Array(2*pos.count)
 const a=new T.Vector3(),b=new T.Vector3(),c=new T.Vector3(),n=new T.Vector3(),u=new T.Vector3(),v=new T.Vector3()
 const vs=[a,b,c],e=new T.Vector3(),f=new T.Vector3(),inv=1/(12*unit)
 for(let i=0;i<pos.count;i+=3){
  vs.forEach((p,j)=>p.fromBufferAttribute(pos,i+j).applyMatrix4(child.matrixWorld))
  n.crossVectors(e.subVectors(b,a),f.subVectors(c,a)).normalize()
  if(n.lengthSq()<.5)continue
  u.set(...(Math.abs(n.x)>.8?[0,0,1]:[1,0,0])).addScaledVector(n,-(Math.abs(n.x)>.8?n.z:n.x)).normalize()
  v.crossVectors(n,u).normalize()
  // Horizontal faces retain the original X/Z paper orientation.
  if(Math.abs(n.y)>.8&&v.z<0)v.multiplyScalar(-1)
  vs.forEach((p,j)=>{values[2*(i+j)]=p.dot(u)*inv;values[2*(i+j)+1]=p.dot(v)*inv})
 }
 geo.setAttribute('fineUV',new geo.attributes.uv.constructor(values,2))
 return geo
}
