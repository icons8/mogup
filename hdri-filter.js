// Shared by the catalogue builder and the import worker. Pixels are scene-linear, north at the top.
function decodePanorama(buf) {
  const v = new DataView(buf), exr = v.getUint32(0,true) === 20000630
  let w, h
  if (exr) {
    // Read the declared dimensions before allowing the decoder to allocate the image.
    let p=8
    function field() {
      const start=p
      while(p<start+256 && v.getUint8(p)) p++
      if(p===start+256) throw Error()
      return new TextDecoder().decode(new Uint8Array(buf,start,p++-start))
    }
    while(p<65536 && v.getUint8(p)) {
      const key=field(), type=field(), size=v.getUint32(p,true)
      p+=4
      if(key==='dataWindow') {
        if(type!=='box2i'||size!==16||w!==undefined) throw Error()
        w=v.getInt32(p+8,true)-v.getInt32(p,true)+1
        h=v.getInt32(p+12,true)-v.getInt32(p+4,true)+1
      }
      p+=size
    }
    if(p>=65536) throw Error()
  } else {
    const header=new TextDecoder().decode(buf.slice(0,4096))
    const m=header.match(/^-Y\s+(\d+)\s+\+X\s+(\d+)\s*$/m)
    if(!m || !header.startsWith('#?')) throw Error()
    h=Number(m[1]); w=Number(m[2])
  }
  if(!(w>=32 && h>=16 && w<=4096 && h<=2048 && Math.abs(w-2*h)<=2))
    throw Error('A 2:1 panorama up to 4096 × 2048 is required.')
  const image=HDRCodecs.decode(buf,exr)
  if(image.width!==w || image.height!==h || image.data.length!==w*h*4) throw Error()
  return {w,h,data:image.data,flip:exr}
}

function filterPanorama({w,h,data,flip}) {
  const pi=Math.PI, sh=new Float32Array(27)
  // Cosine-convolved SH in Filament's polynomial order. Normalize for consistent exposure.
  let weight=0
  for(let j=0;j<h;j++){
    const a=(j+.5)*pi/h,y=Math.cos(a),r=Math.sin(a)
    for(let i=0;i<w;i++){
      const b=(i+.5)*2*pi/w-pi, x=r*Math.cos(b),z=r*Math.sin(b)
      const k=4*((flip?h-1-j:j)*w+i)
      const basis=[1,2*y,2*z,2*x,3.75*y*x,3.75*y*z,.3125*(3*z*z-1),3.75*z*x,.9375*(x*x-y*y)]
      for(let c=0;c<3;c++){
        const t=Math.max(0,data[k+c])*r
        for(let n=0;n<9;n++) sh[3*n+c]+=t*basis[n]
      }
      weight+=r
    }
  }
  const energy=.213*sh[0]+.715*sh[1]+.072*sh[2]
  if(!(energy>0 && isFinite(energy))) throw Error()
  const gain=.48*weight/energy
  for(let i=0;i<27;i++) {
    sh[i]*=gain/weight
    if(!isFinite(sh[i])) throw Error()
  }
  const thumb=new Uint8ClampedArray(144*72*4)
  for(let n=0;n<144*72;n++){
    const j=Math.floor(((n/144|0)+.5)*h/72)
    const k=4*((flip?h-j-1:j)*w+Math.floor((n%144+.5)*w/144))
    for(let c=0;c<3;c++){
      const x=Math.max(0,data[k+c]*gain)
      thumb[4*n+c]=255*Math.pow(x/(x+.55),.4545)
    }
    thumb[4*n+3]=255
  }
  // Suppress isolated sun pixels in the small reflection map without clipping their color.
  // Keep the full range in the diffuse harmonics above.
  for(let k=0;k<data.length;k+=4){
    const peak=Math.max(data[k],data[k+1],data[k+2])*gain
    if(peak>6){
      const scale=(6+12*(1-Math.exp(-(peak-6)/12)))/peak
      data[k]*=scale;data[k+1]*=scale;data[k+2]*=scale
    }
  }
  // KTX1, R11F_G11F_B10F. Filament stops filtering at a 16px face.
  const words=new Uint32Array(16+4+6*(128**2+64**2+32**2+16**2))
  words.set([0x58544bab,0xbb313120,0x0a1a0a0d,0x04030201,0x8c3a,1,0x1907,0x8c3a,0x8c3a,128,128,0,0,6,4,0])
  let cursor=16
  const float=new Float32Array(1),bits=new Uint32Array(float.buffer)
  function pack(value,m) {
    float[0]=Math.max(0,Math.min(64000,value))
    const exponent=(bits[0]>>>23)-112
    if(exponent<=0) return Math.round(float[0]*(1<<(14+m)))
    return (exponent<<m)+Math.round((bits[0]&0x7fffff)/(1<<(23-m)))
  }
  for(let level=0;level<4;level++) {
    const size=128>>level, count=[4,48,128,384][level]
    words[cursor++]=size*size*4
    // Importance-sample the GGX lobe at successively rougher mip levels.
    const kernel=[]
    let total=0
    for(let i=0;i<count;i++) {
      const u=(i+.5)/count, theta=i*2.39996323
      const t=level ? (level/3)**4*u/(1-u) : u/(size*size*4)
      const cos=(1-t)/(1+t)
      if(cos<=0) continue
      const sin=Math.sqrt(1-cos*cos)
      kernel.push([sin*Math.cos(theta),sin*Math.sin(theta),cos])
      total+=cos
    }
    for(let face=0;face<6;face++) for(let j=0;j<size;j++) for(let i=0;i<size;i++){
      const u=(i+.5)*2/size-1,v=(j+.5)*2/size-1
      let [x,y,z]=[[1,-v,-u],[-1,-v,u],[u,1,v],[u,-1,-v],[u,-v,1],[-u,-v,-1]][face]
      const len=Math.sqrt(1+u*u+v*v)
      x/=len;y/=len;z/=len
      const r=Math.sqrt(x*x+z*z),tx=z/r,tz=-x/r
      let red=0,green=0,blue=0
      for(const [a,b,c] of kernel){
        const az=Math.atan2(z*c+tz*a-y*tx*b,x*c+tx*a+y*tz*b)
        const lat=Math.acos(Math.max(-1,Math.min(1,y*c+r*b)))
        const row=Math.min(h-1,lat*h/pi|0)
        const k=4*((flip?h-1-row:row)*w+((az/(2*pi)+.5)*w|0)%w)
        red+=data[k]*c;green+=data[k+1]*c;blue+=data[k+2]*c
      }
      words[cursor++]=pack(red*gain/total,6)|(pack(green*gain/total,6)<<11)|(pack(blue*gain/total,5)<<22)
    }
  }
  return {ktx:new Uint8Array(words.buffer),sh,thumb}
}
