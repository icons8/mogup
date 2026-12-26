// Watertight toroidal six-lobed rosette, independently parameterised in Mogup units.
// Original proof asset only. UV.x carries the normalized axial chord for this optical fixture.
function starBody(){
const g=new T.Group(),geo=new T.RoundedBoxGeometry(1,1,1,1,.02),At=geo.attributes.position.constructor;const P=[],N=[],U=[],IX=[],A=168,B=56;
function evalP(a,b){
 const lobe=.5+.5*Math.cos(6*(a-Math.PI/2)),center=.49+.094*lobe,width=.24+.17*lobe,h=.27+.075*lobe;
 const radius=center+width*Math.cos(b),z=h*Math.sin(b);
 return [radius*1.70*Math.cos(a),1.68+radius*1.70*Math.sin(a),z]
}
for(let j=0;j<=B;j++)for(let i=0;i<=A;i++){let a=2*Math.PI*i/A,b=2*Math.PI*j/B,p=evalP(a,b),e=.0001;
let s=evalP(a+e,b).map((x,k)=>x-p[k]),t=evalP(a,b+e).map((x,k)=>x-p[k]),n=[s[1]*t[2]-s[2]*t[1],s[2]*t[0]-s[0]*t[2],s[0]*t[1]-s[1]*t[0]],l=Math.hypot(...n);
P.push(...p);N.push(...n.map(x=>x/l));U.push(Math.min(1,Math.abs(p[2])/.345),i/A);if(j<B&&i<A){let v=j*(A+1)+i,b=v+A+1;IX.push(v,v+1,b,b,v+1,b+1)}}
geo.clearGroups();geo.setAttribute('position',new At(new Float32Array(P),3));geo.setAttribute('normal',new At(new Float32Array(N),3));geo.setAttribute('uv',new At(new Float32Array(U),2));geo.setIndex(IX);geo.computeBoundingBox();geo.computeBoundingSphere();g.add(new T.Mesh(geo,{slot:3,side:0}));g.name='starPolyTest';return g}
