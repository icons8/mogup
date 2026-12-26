// Comparison only. Inject the r180 ESM build as window.THREE in a test page.
async function compareThree(s,w=960,planar=false) {
  const X=window.THREE
  const h=Math.round(w*s.h/s.w)
  const scene=new X.Scene(), cam=new X.PerspectiveCamera()
  const renderer=new X.WebGLRenderer({antialias:true,preserveDrawingBuffer:true})
  renderer.setSize(w,h)
  renderer.toneMapping=X.NeutralToneMapping
  renderer.shadowMap.enabled=true
  renderer.shadowMap.type=X.PCFSoftShadowMap
  const frame=finalScene(s,w,8)
  cam.projectionMatrix.fromArray(camera.projectionMatrix.elements)
  cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert()
  cam.matrix.fromArray(frame.camera).decompose(cam.position,cam.quaternion,cam.scale)
  const rig=frame.rig
  scene.background=new X.Color(s.ground)
  const key=new X.DirectionalLight(new X.Color(...rig.color),2.05*rig.key)
  key.position.fromArray(rig.axis).multiplyScalar(9)
  key.castShadow=true
  key.shadow.mapSize.set(2048,2048)
  key.shadow.normalBias=.012
  Object.assign(key.shadow.camera,{left:-6,right:6,top:6,bottom:-6,near:.1,far:24})
  scene.add(key)
  const buffer=b64=>Uint8Array.from(atob(b64),c=>c.charCodeAt(0)).buffer
  const cube=new Uint32Array(buffer(frame.environment)),n=cube[9],faces=[]
  const unpack=(x,k)=>{let e=(x>>k)&31;return ((e?1:0)+(x&((1<<k)-1))/(1<<k))*2**(Math.max(1,e)-15)}
  for(let f=0;f<6;f++){
    const rgba=new Float32Array(n*n*4)
    for(let i=0;i<n*n;i++){
      const v=cube[17+f*n*n+i]
      rgba.set([unpack(v,6),unpack(v>>>11,6),unpack(v>>>22,5),1],4*i)
    }
    faces.push(new X.DataTexture(rgba,n,n,X.RGBAFormat,X.FloatType))
  }
  const env=scene.environment=new X.CubeTexture(faces)
  env.type=X.FloatType
  env.needsUpdate=true
  scene.environmentIntensity=rig.fill*.68
  const loader=new X.TextureLoader()
  for(const item of frame.items) {
    const mats=await Promise.all(item.surfaces.map(async m=>{
      if(!m)return
      const mat=new X.MeshPhysicalMaterial({color:new X.Color(...m.tint),metalness:m.metal||0,roughness:m.rough})
      if(m.glass){
        mat.transmission=1
        mat.ior=m.ior
        mat.thickness=m.thickness*.6
        mat.roughness=m.rough*.46+m.blur*.48
        if(m.frost) {
          const pixels=new Uint8Array(buffer(m.detail))
          for(let i=1;i<pixels.length;i+=4)pixels[i]=pixels[i+2]
          const mask=mat.roughnessMap=new X.DataTexture(pixels,1024,512)
          mask.flipY=true
          mask.needsUpdate=true
        }
      }
      if(m.label){
        const map=await loader.loadAsync('data:image/png;base64,'+m.label)
        map.colorSpace=X.SRGBColorSpace
        if(m.glass) mat.ink=new X.MeshStandardMaterial({map,alphaTest:.25,polygonOffset:true,polygonOffsetFactor:-1})
        else {mat.map=map;mat.color.set(0xffffff)}
      }
      return mat
    }))
    for(const part of item.meshes) {
      const geo=new X.BufferGeometry()
      for(const [k,a,size] of [['position','p',3],['normal','n',3],['uv','uv',2]])
        geo.setAttribute(k,new X.BufferAttribute(new Float32Array(buffer(part[a])),size))
      geo.setIndex(new X.BufferAttribute(new Uint32Array(buffer(part.index)),1))
      for(const g of part.groups)geo.addGroup(...g)
      const obj=new X.Mesh(geo,mats)
      obj.castShadow=!mats[0].transmission
      obj.receiveShadow=true
      scene.add(obj)
      if(mats[0].ink && part.groups.some(g=>g[2]===0))scene.add(new X.Mesh(geo,mats[0].ink))
    }
  }
  const plane=new X.PlaneGeometry(140,140)
  const floor=planar ? new window.Reflector(plane,{textureWidth:512,textureHeight:512,color:0xdedede}) :
    new X.Mesh(plane,new X.MeshStandardMaterial({color:new X.Color(...rig.floor),roughness:.7}))
  floor.rotation.x=-Math.PI/2
  floor.position.y=-.002
  floor.receiveShadow=true
  if(frame.grounded)scene.add(floor)
  renderer.render(scene,cam)
  const png=renderer.domElement.toDataURL(), times=[]
  let last
  for(let i=0;i<105;i++) {
    const now=await new Promise(requestAnimationFrame)
    if(i>9)times.push(now-last)
    last=now
    cam.position.x+=.012*Math.cos(.1*i)
    renderer.render(scene,cam)
  }
  times.sort((a,b)=>a-b)
  renderer.dispose()
  renderer.forceContextLoss()
  return {png,p95:times[90],p50:times[47]}
}
