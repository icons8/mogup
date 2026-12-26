// Diagnostic geometry only, NOT an asset installed in Mogup. Uses the editor's existing material slots.
() => {
 const original=buildObject;
 buildObject=function(kind){
  if(kind!=='tag')return original(kind);
  const p=(u,v)=>{const c=Math.cos(u*7+.22*Math.sin(v)),a=1.03+.068*c,t=.43+.085*c-.018*Math.cos(14*u+.8*Math.sin(v)),r=a+t*Math.cos(v);
   return new T.Vector3(r*Math.cos(u),r*Math.sin(u),.83*t*Math.sin(v)+.043*Math.sin(7*u+.12))}
  const pos=[],norm=[],uv=[],idx=[],M=112,N=32,e=.0005;
  for(let i=0;i<=M;i++)for(let j=0;j<=N;j++){
    const u=2*Math.PI*i/M,v=2*Math.PI*j/N;
    pos.push(...p(u,v).toArray());norm.push(...p(u+e,v).sub(p(u-e,v)).cross(p(u,v+e).sub(p(u,v-e))).normalize().toArray());uv.push(i/M,j/N);
    if(i<M&&j<N){let a=i*(N+1)+j,b=a+N+1;idx.push(a,b,a+1,b,b+1,a+1)}
  }
  const g=new T.TorusGeometry(1,.4,N,M), Attr=g.attributes.position.constructor;g.setAttribute('position',new Attr(Float32Array.from(pos),3));g.setAttribute('normal',new Attr(Float32Array.from(norm),3));g.setAttribute('uv',new Attr(Float32Array.from(uv),2));g.setIndex(idx)
  const group=new T.Group(),m=new T.Mesh(g,{slot:3,side:0});group.name=kind;m.position.y=1.60;group.add(m);return group;
 }
}
