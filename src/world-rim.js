// A physical emitter in the world environment, not an alpha rim, LUT or bloom.
// Reflection mipmaps and the nine diffuse SH terms receive the same weighted light.
let rimDecode
// The programs and light maps are megabytes of base64: the decoder of the browser takes milliseconds where
// a callback for every byte takes a second. Node and older browsers have only the slow way.
const unpack = Uint8Array.fromBase64 ? s => Uint8Array.fromBase64(s) : s => Uint8Array.from(atob(s), c => c.charCodeAt(0))
function floatingPanelSettings(f,id){
  if(!f.floating || !f.floatingRim || !studioMaps[id])return
  const power=Math.min(1,Math.max(0,(f.rimPower??48)/100))
  if(!(power>0))return
  const spread=Math.min(1,Math.max(0,(f.rimSpread??55)/100))
  const rgb=f.rimBackdrop!==false && f.mode==='studio'?f.ground:f.rimColor
  const hex=/^#[0-9a-f]{6}$/i.test(rgb||'')?rgb:'#ffffff'
  const color=new T.Color(hex).toArray().map(c=>.08+.92*c)
  return {power,spread,color,key:[hex,power,spread].join('/')}
}
function addFloatingPanels(data,sh,rig){
  const u=new Uint32Array(data.buffer,data.byteOffset,data.length/4)
  if(u[4]!==0x8c3a||u[9]!==128||u[10]!==128||u[13]!==6||u[14]!==4||u[15]!==0)return
  if(!rimDecode){
    const lut=(w)=>Float32Array.from({length:32*(1<<w)},(_,n)=>((n>>w?1:0)+(n%2**w)/2**w)*2**(Math.max(1,n>>w)-15))
    rimDecode={g:lut(6),b:lut(5),basis:worldRimBasis.map(x=>({...x,t:unpack(x.tex),q:Float32Array.from({length:256},(_,v)=>x.peak*(v/255)**2)}))}
  }
  const [a,b]=rimDecode.basis, g=rimDecode.g,blue=rimDecode.b, ktx=data.slice(), out=new Uint32Array(ktx.buffer)
  const f32=new Float32Array(1),ui=new Uint32Array(f32.buffer)
  function pack(v,m){f32[0]=Math.min(64500,Math.max(0,v));const e=(ui[0]>>>23)-112;return e<=0?Math.round(v*(1<<(14+m))):(e<<m)+Math.round((ui[0]&0x7fffff)/(1<<(23-m)))}
  let i=16,j=0;const s=rig.spread,gain=1.35*rig.power,col=rig.color;
  for(let l=0;l<4;l++){const count=u[i++]/4*6;for(let n=0;n<count;n++,i++,j++){
    const w=u[i],v=((1-s)*a.q[a.t[j]]+s*b.q[b.t[j]])*gain
    if(v<.0001)continue
    out[i]=pack(g[w&2047]+v*col[0],6)|(pack(g[(w>>>11)&2047]+v*col[1],6)<<11)|(pack(blue[w>>>22]+v*col[2],5)<<22)
  }}
  for(let n=0;n<9;n++)for(let c=0;c<3;c++)sh[3*n+c]+=((1-s)*a.sh[n]+s*b.sh[n])*gain*col[c]
  return {ktx,sh}
}

// Material and print RGB are never touched. Build a lighting-only cube for both backends.
// Two cache entries on the CPU (ordinary and compatibility transport); the viewport's existing two-entry custom GPU cache is reused.
let assembledWorldCache=[],worldDirections,worldDecode
function studioAssemblySettings(f,id,legacyCycles=false){
  if(!studioMaps[id])return
  const clamp=(x,d,lo,hi)=>Number.isFinite(x)?Math.min(hi,Math.max(lo,x)):d
  const rim=floatingPanelSettings(f,id),contrast=clamp(f.worldContrast,100,0,150)/100
  const hex=(v,d='#ffffff')=>/^#[a-f0-9]{6}$/i.test(v||'')?v:d
  const world=hex(f.worldColor),tint=new T.Color(world).toArray().map(v=>v*(f.nightLighting ? .23 : 1))
  function panel(on,k,az,height,width,power,shape){
    if(!on)return null
    const gain=clamp(f[k+'Power'],power,0,300)/100;if(!gain)return null
    const azimuth=clamp(f[k+'Azimuth'],az,-180,180)
    // Old Cycles panoramas reverse Z. Author new cards in the *same physical
    // world* on that compatibility path, without flipping previously saved studio maps.
    return {gain,angle:((legacyCycles?180-azimuth:azimuth)-clamp(f.iblAngle,0,-180,180))*Math.PI/180,
      altitude:clamp(f[k+'Height'],height,-30,85)*Math.PI/180,width:clamp(f[k+'Width'],width,5,145)/100,
      shape:['box','window','strip','diffuser'].includes(f[k+'Shape'])?f[k+'Shape']:shape,color:new T.Color(hex(f[k+'Color'])).toArray()}
  }
  const side=panel(f.sidePanel,'panel',-65,20,45,65,'box'),edge=panel(f.edgePanel,'edge',145,15,18,80,'strip')
  if(!rim && contrast===1 && !side && !edge && world==='#ffffff' && !f.nightLighting)return
  return {rim,side,edge,tint,contrast,key:JSON.stringify([rim?.key,contrast,tint,side,edge])}
}
function cubeDirectionTables(){
  if(worldDirections)return worldDirections
  const a=[]
  for(let level=0;level<4;level++){
    const n=128>>level,d=new Float32Array(6*n*n*3)
    let q=0
    for(let face=0;face<6;face++)for(let y=0;y<n;y++)for(let x=0;x<n;x++){
      const u=(x+.5)*2/n-1,v=(y+.5)*2/n-1,k=1/Math.hypot(1,u,v)
      // Avoid 6 transient triples per texel on the first edit.
      let dx,dy,dz
      switch(face){
        case 0:dx=1;dy=-v;dz=-u;break;case 1:dx=-1;dy=-v;dz=u;break;
        case 2:dx=u;dy=1;dz=v;break;case 3:dx=u;dy=-1;dz=-v;break;
        case 4:dx=u;dy=-v;dz=1;break;default:dx=-u;dy=-v;dz=-1;
      }
      d[q++]=dx*k;d[q++]=dy*k;d[q++]=dz*k
    }a.push(d)
  }
  return worldDirections=a
}
function shapeWorld(data,sh,rig){
  const raw=new Uint32Array(data.buffer,data.byteOffset,data.byteLength/4)
  if(raw[4]!==0x8c3a||raw[9]!==128||raw[10]!==128||raw[13]!==6||raw[14]!==4||raw[15]!==0)return
  const ktx=data.slice(),out=new Uint32Array(ktx.buffer),newSH=new Float32Array(sh),side=rig.side,c=rig.contrast
  if(!worldDecode)worldDecode=[6,5].map(m=>Float32Array.from({length:32*(1<<m)},(_,n)=>((n>>m?1:0)+(n%(1<<m))/(1<<m))*2**(Math.max(1,n>>m)-15)))
  const [r11,b10]=worldDecode,f32=new Float32Array(1),bits=new Uint32Array(f32.buffer)
  function pack(v,m){f32[0]=Math.min(64500,Math.max(0,v));const e=(bits[0]>>>23)-112;return e<=0?Math.round(f32[0]*(1<<(14+m))):(e<<m)+Math.round((bits[0]&0x7fffff)/(1<<(23-m)))}
  // Mix with the same map's constant spherical mean. This is linear, so it commutes
  // with prefiltered GGX and SH and preserves mean radiance; no display-space curve.
  for(let n=1;n<9;n++)for(let ch=0;ch<3;ch++)newSH[3*n+ch]*=c
  const tint=rig.tint||[1,1,1],norm=[1,1,1],d=(side||c>1)?cubeDirectionTables():null
  if(c>1){
    // Clamping extrapolated negative radiance is nonlinear. Reintegrate the
    // diffuse SH and preserve mean power per channel using solid-angle weights.
    const sum=new Float64Array(27),avg=new Float64Array(3);let total=0
    for(let face=0;face<6;face++)for(let y=2;y<128;y+=4)for(let x=2;x<128;x+=4){
      const j=face*128*128+y*128+x,i=j*3,s=raw[17+j],u=(x+.5)/64-1,v=(y+.5)/64-1,wt=(1+u*u+v*v)**-1.5,
        X=d[0][i],Y=d[0][i+1],Z=d[0][i+2],basis=[1,2*Y,2*Z,2*X,3.75*Y*X,3.75*Y*Z,.3125*(3*Z*Z-1),3.75*Z*X,.9375*(X*X-Y*Y)],
        rgb=[r11[s&2047],r11[(s>>>11)&2047],b10[s>>>22]]
      total+=wt
      for(let ch=0;ch<3;ch++){const g=Math.max(0,rgb[ch]*c+sh[ch]*(1-c))*wt;avg[ch]+=g
        for(let l=0;l<9;l++)sum[3*l+ch]+=g*basis[l]}
    }
    for(let ch=0;ch<3;ch++){norm[ch]=avg[ch]>0?sh[ch]*total/avg[ch]:0
      for(let l=0;l<9;l++)newSH[3*l+ch]=sum[3*l+ch]*norm[ch]/total}
  }
  for(let j=0;j<27;j++)newSH[j]*=tint[j%3]
  const nx=side?Math.sin(side.angle)*Math.cos(side.altitude):0,ny=side?Math.sin(side.altitude):0,nz=side?Math.cos(side.angle)*Math.cos(side.altitude):0,
    tx=side?Math.cos(side.angle):0,tz=side?-Math.sin(side.angle):0,bx=ny*tz,by=nz*tx-nx*tz,bz=-ny*tx
  function power(x,y,z,w,h,g){
    const forward=nx*x+ny*y+nz*z;if(forward<=0.025)return 0
    const u=(tx*x+tz*z)/(forward*w),v=(bx*x+by*y+bz*z)/(forward*h)
    if(Math.abs(u)>3||Math.abs(v)>3)return 0
    const windowMask=shape==='window' && (Math.abs(u)<.07 || Math.abs(v)<.045)?.40:1
    return g*windowMask*Math.exp(-.5*(u*u+(shape==='diffuser'?v*v:v*v*v*v)))
  }
  const shape=side?.shape, w=(side?.width??0)*.67+.055,h=shape==='strip'?1.1:shape==='window' ? .8 : shape==='diffuser' ? .65 : .61
  if(side){
    // Original broad strip emitter, evaluated over solid angle for diffuse lighting.
    const sh1=new Float64Array(9);let total=0
    for(let j=0;j<32;j++)for(let i=0;i<64;i++){
      const a=(j+.5)*Math.PI/32,b=(i+.5)*2*Math.PI/64-Math.PI,wt=Math.sin(a),y=Math.cos(a),x=wt*Math.cos(b),z=wt*Math.sin(b),
        basis=[1,2*y,2*z,2*x,3.75*y*x,3.75*y*z,.3125*(3*z*z-1),3.75*z*x,.9375*(x*x-y*y)],
        e=power(x,y,z,w,h,5*side.gain)*wt
      for(let n=0;n<9;n++)sh1[n]+=e*basis[n];total+=wt
    }
    for(let n=0;n<9;n++)for(let ch=0;ch<3;ch++)newSH[3*n+ch]+=sh1[n]/total*side.color[ch]
  }
  let cursor=16
  for(let level=0;level<4;level++){
    const count=raw[cursor++]/4*6,spread=[0,.13,.33,.75][level],ww=Math.hypot(w,spread),hh=Math.hypot(h,spread),gain=side?5*side.gain*w*h/(ww*hh):0
    for(let j=0;j<count;j++,cursor++){
      const s=raw[cursor],v=side?power(d[level][j*3],d[level][j*3+1],d[level][j*3+2],ww,hh,gain):0
      const r=Math.max(0,r11[s&2047]*c+sh[0]*(1-c))*norm[0]*tint[0]+(v?side.color[0]*v:0),g=Math.max(0,r11[(s>>>11)&2047]*c+sh[1]*(1-c))*norm[1]*tint[1]+(v?side.color[1]*v:0),b=Math.max(0,b10[s>>>22]*c+sh[2]*(1-c))*norm[2]*tint[2]+(v?side.color[2]*v:0)
      out[cursor]=pack(r,6)|(pack(g,6)<<11)|(pack(b,5)<<22)
    }
  }return {ktx,sh:newSH}
}
function assembledPanels(map,rig){
  if(!map || !rig)return
  const cached=assembledWorldCache.find(v=>v.source===map.ktx && v.key===rig.key);if(cached)return cached
  const data=typeof map.ktx==='string'?unpack(map.ktx):map.ktx, sh=new Float32Array(map.sh)
  // Contrast controls the environment, not the separate optional light cards.
  let effective=(rig.contrast!==1 || rig.side || rig.tint.some(v=>v!==1))?shapeWorld(data,sh,rig):null
  if(rig.edge)effective=shapeWorld(effective?.ktx??data,effective?.sh??sh,{contrast:1,side:rig.edge}) || effective
  if(rig.rim)effective=addFloatingPanels(effective?.ktx??data,effective?.sh??sh,rig.rim) || effective
  if(effective){const entry={source:map.ktx,key:rig.key,ktx:effective.ktx,sh:effective.sh};assembledWorldCache.unshift(entry);assembledWorldCache.length=Math.min(2,assembledWorldCache.length);return entry}
}
function sceneEnvironmentPayload(s,id,neutral=false){
  const map=studioMaps[id],assembled=assembledPanels(map,studioAssemblySettings(s,id,!neutral))
  if(assembled)return assembled.encoded ??= binary(assembled.ktx)
  return typeof map?.ktx==='string'?map.ktx:map?.ktx && binary(map.ktx)
}
