// Original textile drafts. texels = finite-width yarns in a repeating 8 mm rest-coordinate chart.
// No sampled reference images; colour belongs to the artwork, not the fibre map.
const textilePresets=Object.freeze({
 jersey:{en:'Cotton jersey',family:'loop',rough:.92,sheen:.27,bump:.45,depth:.062,direction:0},
 twill:{en:'Twill',family:'twill',rough:.896,sheen:.31,bump:.56,depth:.07,direction:0},
 linen:{en:'Plain weave',family:'plain',rough:.86,sheen:.29,bump:.55,depth:.059,direction:0},
 satin:{en:'Warp satin',family:'float',rough:.41,sheen:.54,bump:.33,depth:.018,direction:0},
 knit:{en:'Rib knit',family:'ribbed',rough:.92,sheen:.25,bump:.54,depth:.088,direction:0},
 pique:{en:'Cotton piqué',family:'tuck',rough:.85,sheen:.21,bump:.58,depth:.074,direction:0},
 stretch:{en:'Stretch interlock',family:'interlock',rough:.65,sheen:.44,bump:.51,depth:.047,direction:0},
 microMesh:{en:'Micro mesh',family:'net',rough:.54,sheen:.35,bump:.43,depth:.037,direction:0},
 sportMesh:{en:'Sport mesh',family:'net',rough:.67,sheen:.29,bump:.48,depth:.069,direction:0},
 wool:{en:'Brushed wool',family:'carded',rough:.94,sheen:.38,bump:.57,depth:.04,direction:0,length:1.04,width:.026,density:69,bend:70,jitter:8},
 plush:{en:'Short plush',family:'cutPile',rough:.9,sheen:.7,bump:.57,depth:.038,direction:36,length:.89,width:.031,density:74,bend:43,jitter:8},
 velour:{en:'Brushed velour',family:'pile',rough:.73,sheen:.9,bump:.28,depth:.055,direction:20,length:.59,width:.038,density:66,bend:37,jitter:14},
 felt:{en:'Wool felt',family:'felt',rough:.94,sheen:.46,bump:.28,depth:.043,direction:0,length:.78,width:.047,density:47,bend:56,jitter:20}
})
// Honest catalog: pile families are staged, not production presets or an implied Cycles match.
const textileReadyIds=Object.freeze(['jersey','linen','satin','knit','pique','sportMesh','microMesh','stretch','wool','plush','velour','twill'])
function textileAvailable(id){return Object.hasOwn(textilePresets,id)&&(textileReadyIds.includes(id)||id==='felt'&&globalThis.MOGUP_TEXTILE_PILE_LAB===true)}
function activeTextileId(o){return textileAvailable(o?.textileId)?o.textileId:null}
const clothFields=['textileId','texScale','texBump','texSheen','texAngle','texPile','texWidth','texDensity','texBend','texJitter','texSeed']
function clearTextile(o){for(const k of clothFields)delete o[k]}
function selectTextile(o,id){
 clearTextile(o);const r=Object.hasOwn(textilePresets,id)?textilePresets[id]:null;if(!r)return
 Object.assign(o,{textileId:id,texScale:100,texBump:Math.round(r.bump*100),texSheen:Math.round(r.sheen*100),texAngle:r.direction,
 texPile:Math.round((r.length||.1)*100),texWidth:Math.round((r.width||.04)*1000),texDensity:r.density??50,texBend:r.bend??0,texJitter:r.jitter??0,texSeed:23,glass:false})
}
function clothArgs(o){
 const r=Object.hasOwn(textilePresets,o.textileId)?textilePresets[o.textileId]:null;if(!r)return null
 const n=(v,d,a,b)=>Math.max(a,Math.min(b,Number.isFinite(v)?v:d))
 return {id:o.textileId,r,seed:Math.trunc(n(o.texSeed,23,0,65535)),scale:n(o.texScale,100,35,240)/100,bump:n(o.texBump,r.bump*100,0,150)/100,
 sheen:n(o.texSheen,r.sheen*100,0,125)/100,direction:n(o.texAngle,r.direction,0,360)*Math.PI/180,length:n(o.texPile,100*(r.length||.1),8,175)/100,
 width:n(o.texWidth,1000*(r.width||.04),18,85)/1000,density:n(o.texDensity,r.density??50,5,100),bend:n(o.texBend,r.bend??0,0,100)/100,jitter:n(o.texJitter,r.jitter??0,0,45)/100}
}
const clothCache=new Map()
function clothTile(o,N=512){
 const a=clothArgs(o);if(!a)return null
 if((N&(N-1))||N<32||N>1024)throw new Error('power-of-two tile, 32–1024')
 const piles=['pile','felt','carded','cutPile'].includes(a.r.family)
 const key=[a.id,a.seed,N,...(a.id==='velour'?['wave2']:[]),...(piles?[a.length,a.width,a.density,a.bend,a.jitter]:[])].join('/')
 if(clothCache.has(key))return clothCache.get(key)
 const mm=8,rate=N/mm,Q=N-1,TAU=2*Math.PI,fr=x=>x-Math.floor(x),s=Math.sin,c=Math.cos,
  height=new Float32Array(N*N),tone=new Float32Array(N*N),rr=new Float32Array(N*N)
 let state=(a.seed+135331)>>>0;const rand=()=>((state=Math.imul(state,1664525)+1013904223>>>0)/4294967296)
 const phases=Array.from({length:12},()=>rand()*TAU)
 // A cylindrical staple/yarn segment; subpixel antialias and periodic addressing, not a shadow.
 function strand(x,y,X,Y,rad,amp,shade){
  x*=rate;y*=rate;X*=rate;Y*=rate;rad*=rate
  let dx=X-x,dy=Y-y,ll=dx*dx+dy*dy||1
  const r=rad+.55
  for(let j=Math.floor(Math.min(y,Y)-r);j<=Math.ceil(Math.max(y,Y)+r);j++)for(let i=Math.floor(Math.min(x,X)-r);i<=Math.ceil(Math.max(x,X)+r);i++){
   const t=Math.max(0,Math.min(1,((i+.5-x)*dx+(j+.5-y)*dy)/ll)),l=Math.hypot(x+t*dx-i-.5,y+t*dy-j-.5)/r
   if(l>=1)continue
   const k=(j&Q)*N+(i&Q),cap=(1-l*l)**.85, h=amp*cap
   if(h>height[k]){height[k]=h;tone[k]=shade*cap}
  }
 }
 if(a.r.family==='loop'){
  // Yarn follows a recurving horseshoe through the neighbouring course. Its paired legs form the characteristic Vs.
  const W=8/13,H=8/16,ctrl=[[-.43,.04],[-.29,.25],[-.13,.62],[-.23,.86],[-.21,1.04],[0,1.13],[.21,1.04],[.23,.86],[.13,.62],[.29,.25],[.43,.04],[.57,.04]]
  height.fill(.021);tone.fill(-.012);
  for(let j=0;j<16;j++)for(let i=0;i<13;i++){
   const x=(i+.51+.052*s(j*TAU/16+phases[0]))*W,y=(j+.17+.046*s(i*TAU/13+phases[1]))*H
   for(let b=0;b<ctrl.length-1;b++){
    const [u,v]=ctrl[b],[U,V]=ctrl[b+1],leg=(b<3||b>=7),h=leg?.057:.037
    strand(x+W*u,y+H*v,x+W*U,y+H*V,.087,h,leg?.024:-.008)
   }
  }
 }else if(['carded','cutPile'].includes(a.r.family)){
   const wool=a.id==='wool',h0=a.r.depth
   // Broad variation is a change in fibre orientation, not a pigment stain. Carded merino covers a subdued backing.
   for(let j=0;j<N;j++)for(let i=0;i<N;i++){
    const x=(i+.5)/N,y=(j+.5)/N,v=.5+.5*s(TAU*(x*3+y)+.6*c(TAU*3*y)+phases[2]);
    const w=.5+.5*c(TAU*(5*y-x)+.7*s(TAU*(x+2*y))+phases[4]),k=j*N+i;
    height[k]=.013+.011*v+.006*w;tone[k]=.04*(v-.5);rr[k]=.07*(w-.5)
   }
   const count=Math.round((wool?11500:14500)*a.density/72),ink=a.jitter
   for(let n=0;n<count;n++){
     const x=rand()*8,y=rand()*8,l=a.length*(wool?.32+.82*rand():.10+.45*rand()),
      flow=wool?(.68*s(TAU*(x/8+y/4)+phases[0])+.64*c(TAU*(x/4-y/8)+phases[3])):(.34*s(TAU*(x/4+y/8)+phases[1])),
      dir=(wool?.5:1.25)+flow+(rand()-.5)*(wool?3.55:1.32),wav=a.bend*(.5+rand())*.20*l,
      phi=rand()*TAU,loops=wool?1.1+rand()*.6:.45,shade=(rand()-.5)*ink*.42,top=.019+h0*(.32+.55*rand()),
      width=a.width*(.28+.46*rand()),steps=wool?6:3
     let px=x,py=y
     for(let t=1;t<=steps;t++){const at=t/steps,curve=wav*(s(TAU*at*loops+phi)-s(phi));
      const X=x+l*at*c(dir)-curve*s(dir),Y=y+l*at*s(dir)+curve*c(dir),amp=top*(.74+.26*s(Math.PI*at));
      strand(px,py,X,Y,width,amp,shade);px=X;py=Y}
   }
   // Wool: crimped bonded staple bundles at 0.5–1.3 mm. Plush: coherent rounded cut-tuft clusters.
   for(let j=0;j<N;j++)for(let i=0;i<N;i++){const u=(i+.5)/N,v=(j+.5)/N,k=j*N+i,
     e=.5+.5*s(TAU*(7*u+3*v)+.95*s(TAU*(2*v-u)+phases[0])+phases[2]),
     n=.5+.5*c(TAU*(5*v-4*u)+.7*s(TAU*(3*u+v)+phases[1])),
     t=.5+.5*s(TAU*(11*v+3*u)+.85*c(TAU*4*u+phases[4]));
     height[k]+=wool?(.018*e*n+.010*t*(1-n)):(.030*e*n+.012*n*t);
     if(a.id==='plush'){
       // Clustered cut loops with a rounded top and a tight inter-tuft valley.
       // Unlike velvet's lateral nap, the low frequency signal here is physical height.
       const U=7*u+.13*s(TAU*(2*v+u)+phases[5]),V=8*v+.5*(Math.floor(U)&1)+.12*c(TAU*(u-2*v)+phases[6]);
       const gx=fr(U)-.5,gy=fr(V)-.5,clump=Math.exp(-4.8*(gx*gx+gy*gy));
       height[k]+=.060*clump;rr[k]+=.105*(clump-.62);
     }
   }
 }else if(['ribbed','tuck','interlock','net'].includes(a.r.family)){
   const rib=a.r.family==='ribbed',pique=a.r.family==='tuck',stretch=a.r.family==='interlock',net=a.r.family==='net',micro=a.id==='microMesh'
   const nx=rib?8:pique?9:stretch?18:micro?20:7,ny=rib?12:pique?12:stretch?23:micro?23:9
   for(let j=0;j<N;j++)for(let i=0;i<N;i++){
    const u=(i+.5)/N,v=(j+.5)/N,k=j*N+i;
    const U=u*nx+.026*s(TAU*(v*3+u)+phases[0]),V=v*ny+.032*c(TAU*(u*2-v)+phases[1]);
    const cx=fr(U)-.5,cy=fr(V)-.5;let h=.0,t=.0,r=.0
    if(rib||stretch){
     const ribLobe=.5+.5*c(TAU*U),lobe=rib?ribLobe**1.75:.22+.77*ribLobe**.72
     const stitch=V+(cx<0?-1:1)*cx*(rib?1.36:1.03);
     const small=.5+.5*c(TAU*stitch),twist=.5+.5*s(TAU*(U*3+V*2))
     h=.14+lobe*(.36+.34*small**.73)+.06*twist*lobe;t=.042*(lobe-.5);r=.041*(small-.5)
    }else{
     const I=Math.floor(U),layer=(I%2+2)%2,Y=fr(V+.5*layer)-.5;
     const px=Math.abs(cx)/.5,py=Math.abs(Y)/.5,
      // Stadium-like sport holes; micro holes are tighter, piqué binds part of the aperture.
      metric=pique?Math.sqrt(px*px+.75*py*py):micro?Math.sqrt(px*px+py*py):Math.max(.9*px,.60*px+.60*py,.81*py),
      center=pique?.54:micro?.40:.57,wall=pique?.32:micro?.38:.29,
      yarn=Math.exp(-(((metric-center)/wall)**2)),cross=.5+.5*c(TAU*(V*2+U*(layer?1:-1)))
     h=pique?(.12+.59*yarn+.15*cross*yarn):(.11+.65*yarn+.16*cross*yarn)
     t=net?Math.min(1,Math.max(0,(metric-(micro?.37:.46))*(micro?10:14)))-.5:.025*(cross-.5)
     r=.06*(cross-.5)
    }
    height[k]=a.r.depth*h;tone[k]=t;rr[k]=r
   }
 }else if(!piles){
   const satin=a.id==='satin',tw=a.id==='twill',nx=satin?30:tw?21:15,ny=satin?25:tw?21:14
   for(let j=0;j<N;j++)for(let i=0;i<N;i++){
    const u=(i+.5)/N,v=(j+.5)/N;let U=u*nx+(satin?.025:.14)*s(TAU*(2*v+u)+phases[0])+.04*s(TAU*7*v+phases[2]),
     V=v*ny+(satin?.023:.15)*s(TAU*(2*u-v)+phases[1])
    const I=Math.floor(U),J=Math.floor(V),x=fr(U)-.5,y=fr(V)-.5,
     // Five-harness, offset two, versus alternating plain weave.
     warp=satin?((I-2*J)%5+5)%5!==0:tw?((I-J)%3+3)%3!==0:(I+J)%2===0,
     slub=satin?1:1+.17*s(TAU*(3*v+u)+phases[5])+.08*s(TAU*(v+5*u)),
     wx=Math.max(0,1-(x/(.485*slub))**2)**.72,wy=Math.max(0,1-(y/.485)**2)**.72,
     // Smooth over/under at both yarn ends. No hard discontinuities at cell edges.
     cx=wx*(.56+(warp?.46:.12)*c(y*Math.PI)**2),cy=wy*(.55+(warp?.12:.46)*c(x*Math.PI)**2),
     h=Math.max(cx,cy),warpVisible=cx>=cy,k=j*N+i,twist=warpVisible?s(TAU*(u*nx*2+v*ny*3)):s(TAU*(v*ny*2-u*nx*3))
    height[k]=a.r.depth*h*(1+.027*twist);tone[k]=.09*(h-.66)+.012*twist;rr[k]=.05*twist
   }
 }else{
   const velvet=a.id==='velour',count=Math.round((velvet?3800:2250)*a.density/50)
   for(let t=0;t<count;t++){
    const x=rand()*8,y=rand()*8,dir=velvet?Math.PI*.5+.47*s(TAU*(x/4+.115*s(y*TAU/8))+phases[0])+(rand()-.5)*1.42:rand()*TAU,
     l=a.length*(velvet?.14+.65*rand():.24+.76*rand()),w=a.width*(.65+.7*rand())/2,curve=a.bend*l*(rand()-.5)*.82,hi=a.r.depth*(.3+.7*rand()),colour=(rand()-.5)*a.jitter+(velvet?.018*s(TAU*(x/4+y/8)+phases[3]):0)
    let X=x,Y=y
    for(let b=1;b<=4;b++){
      const q=b/4,p=4*q*(1-q)*curve,nextX=x+l*q*c(dir)-p*s(dir),nextY=y+l*q*s(dir)+p*c(dir)
      strand(X,Y,nextX,nextY,w*(1-.48*q),hi*(.55+.45*s(q*Math.PI*.68)),colour);X=nextX;Y=nextY
    }
   }
 }
 const data=new Uint8Array(N*N*4),enc=x=>Math.max(0,Math.min(255,Math.round(x*255)))
 for(let j=0;j<N;j++)for(let i=0;i<N;i++){
   const k=j*N+i,dx=(height[j*N+((i-1)&Q)]-height[j*N+((i+1)&Q)])*.5*rate,dy=(height[((j-1)&Q)*N+i]-height[((j+1)&Q)*N+i])*.5*rate,
    length=Math.hypot(dx,dy,1),d=4*k;data[d]=enc(.5+.5*dx/length);data[d+1]=enc(.5+.5*dy/length)
   data[d+2]=enc(.5+rr[k]+.1*(1-height[k]/.095));data[d+3]=enc(.5+tone[k]+(a.id==='jersey'?.079*(height[k]/.057-.62):0))
   if(a.r.family==='carded'||a.r.family==='cutPile')data[d+3]=a.id==='plush'?enc((height[k]-.06)/.075):enc((height[k]-.015)/.035)
   if(a.id==='wool'){
     // Optical mask is generated separately from the knit foundation. Yarn coverage cannot flatten the knit.
     const X=(i+.5)/N,Y=(j+.5)/N,uu=X*5+.079*s(TAU*(Y+X)+phases[1]),vv=Y*6+.055*c(TAU*(2*X+Y)+phases[4]),z=fr(uu)-.5;
     const side=z<0?-1:1, v=vv-1.92*Math.abs(z),sv=s(TAU*v),cv=c(TAU*v),
       rib=.5+.5*c(TAU*uu),ribd=-.5*TAU*s(TAU*uu),hScale=.128,loops=.5+.5*cv,
       leg=.40+.60*loops, dkdu=hScale*(ribd*leg+rib*.60*.5*TAU*sv*1.92*side),
       dkdv=hScale*rib*(-.60*.5*TAU*sv);
     const cx=dx*.29-dkdu*5/8,cy=dy*.29-dkdv*6/8,ll=Math.hypot(cx,cy,1);
     data[d]=enc(.5+.5*cx/ll);data[d+1]=enc(.5+.5*cy/ll);
     data[d+2]=enc(.54+rr[k]*.70+.12*(1-rib*leg));data[d+3]=enc((height[k]-.030)/.043);
   }
   if(a.id==='velour')data[d+3]=enc(height[k]/.045)
 }
 const out={key,w:N,h:N,mm,data}
 if(clothCache.size>=8)clothCache.delete(clothCache.keys().next().value)
 clothCache.set(key,out);return out
}
if(typeof module!=='undefined')module.exports={textilePresets,selectTextile,clothTile,clothArgs,clearTextile,textileReadyIds,textileAvailable,activeTextileId}
