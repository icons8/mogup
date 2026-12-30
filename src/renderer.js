// Filament drives the editable scene. The offline preview uses CPU mesh primitives for picking and UVs.
const defaultLightPreset = 'atelier' // New frames and an explicit light reset only.
// Original tabletop setups: key establishes shape; a lower fill opens the dark
// side; a rear kicker separates the edge. No photo or external lighting asset.
// Artist-selected emitter swatches in display sRGB. Filament and Blender
// consume linear RGB intensities, not unconverted 8-bit channel fractions.
function emitterRGB(hex) {
  return [1,3,5].map(i=>{
    const c=parseInt(hex.slice(i,i+2),16)/255
    return c<=.04045 ? c/12.92 : ((c+.055)/1.055)**2.4
  })
}
const lighting = {
  workbench:{map:'roomtone',width:60,card:0,bounce:28,softness:72,fade:30,direction:[.65,-.87,-.83],key:53500,ambient:19400,shadow:.67,points:[[-12,38,.36,emitterRGB('#F1F7FF')], [148,27,.62,emitterRGB('#EAF4FF')]]},
  rakecloth:{map:'roomtone',width:45,card:0,bounce:20,softness:52,fade:24,direction:[.92,-.52,-.21],key:68500,ambient:14600,shadow:.74,points:[[31,47,.25,emitterRGB('#F4F8FF')], [164,34,.48,emitterRGB('#E9F4FF')]]},
  sculptedge:{map:'roomtone',width:35,card:0,bounce:26,softness:56,fade:27,direction:[-.79,-.72,.52],key:60500,ambient:20200,shadow:.67,points:[[-16,31,.65,emitterRGB('#F4FAFF')], [-119,22,.80,emitterRGB('#EEF6FF')]]},
  atelier: {map:'atelier', width:48, card:35, bounce:30, softness:79, fade:33, direction:[.57,-1,-.48], key:60000, ambient:33200, shadow:.65},
  white: { map:'silk', width:85, bounce:33, softness:78, fade:30, direction:[.86,-1,-.64], key:67000, ambient:39700, shadow:.68 },
  gallery: { map:'strip', width:24, bounce:20, softness:58, fade:27, direction:[1.35,-.64,-.52], key:57000, ambient:37000, shadow:.68 },
  beam: { map:'daylight', width:12, bounce:27, softness:4, fade:6, direction:[1.06,-1,-.62], key:112000, ambient:14000, shadow:.96 },
  cyclo: { map:'bank', width:52, bounce:83, softness:34, fade:20, direction:[.95,-1,-.33], key:74000, ambient:32600, shadow:.79 },
  studio: { map: 'bank', bounce:18, softness: 54, fade: 39, direction: [.8, -1, -.57], key: 56000, ambient: 30300, shadow: .79 },
  contour: { map: 'strip', softness: 29, fade: 39, direction: [-1.32, -1, -.35], key: 44000, ambient: 30500, shadow: .68 },
  window: { map: 'daylight', softness: 10, fade: 20, direction: [.75, -1, -.86], key: 94500, ambient: 17400, shadow: .95 },
  horizon: { map: 'rim', softness: 55, fade: 55, direction: [-.42, -1, -1.34], key: 104000, ambient: 8640, shadow: .31 },
}
function lightPreset(f) {
  // Older frames used soft and sun, and stored their chosen HDRI explicitly.
  return f.look === 'sun' ? lighting.window : lighting[f.look] || lighting.studio
}
function applyLightPreset(f, look) {
  f.look = look
  for (const k of ['hdri', 'iblPower', 'iblAngle', 'direction', 'power', 'softness', 'shadowFade', 'kelvin','bounce','lightCard','bankWidth','slit','keyHeight','keyColor','nightLighting','worldColor','worldContrast','sidePanel','edgePanel','mapShadow']) delete f[k]
}
function shadowSoftness(f) {
  return f.softness ?? lightPreset(f).softness
}
function shadowFade(f) {
  return f.shadowFade ?? lightPreset(f).fade
}
function lightDirection(f) {
  const [x, y, z] = lightPreset(f).direction
  // The product rigs follow the camera's azimuth; keep height world-up so
  // orbiting overhead never puts the key below the table.
  const a = ((f.direction || 0)+(lightPreset(f).points?(f.angle || 0):0)) * rad
  const dx=x*Math.cos(a)+z*Math.sin(a),dz=z*Math.cos(a)-x*Math.sin(a)
  if(!Number.isFinite(f.keyHeight))return [dx,y,dz]
  const h=Math.min(85,Math.max(1,f.keyHeight))*Math.PI/180,inv=Math.cos(h)/Math.hypot(dx,dz)
  return [dx*inv,-Math.sin(h),dz*inv]
}
// Scene units in editor Y-up. Both workers receive these same positions and
// source values. Scaling flux by distance squared keeps groups and small
// individual products legible. Do not alter the user's independently placed lights.
function threePointRows(frame) {
  const preset=lightPreset(frame)
  if(!preset.points)return []
  const bounds=[Infinity,Infinity,Infinity,-Infinity,-Infinity,-Infinity]
  for(const o of frame.items||[]){
    if(o.hidden)continue
    const h=Math.max(.05,(formats[o.kind]?.[2]??3.56)*(o.height??1)),width=objectWidth(o)
    const w=Number.isFinite(width)?Math.max(.05,width)*.5:h*.5
    const pos=[o.x??0,o.y??0,o.z??0]
    for(let k=0;k<3;k++){bounds[k]=Math.min(bounds[k],pos[k]-(k===1?0:w));bounds[k+3]=Math.max(bounds[k+3],pos[k]+(k===1?h:w))}
  }
  const center=bounds[0]===Infinity?[0,1,0]:bounds.slice(0,3).map((n,k)=>(n+bounds[k+3])*.5)
  const r=bounds[0]===Infinity?1:Math.max(.25,...center.map((_,k)=>(bounds[k+3]-bounds[k])*.5))
  const distance=r*3.6, yaw=(frame.angle||0)+(frame.direction||0),power=sceneKeyPower(frame)
  return preset.points.map(([a,e,gain,color])=>{
    const az=(a+yaw)*rad,el=e*rad,cos=Math.cos(el)
    const normal=[Math.sin(az)*cos,Math.sin(el),Math.cos(az)*cos]
    return {position:normal.map((v,k)=>center[k]+v*distance),color,
      lumens:4*Math.PI*distance**2*preset.key*power*gain,range:distance*8,radius:r*.08}
  })
}
// Authoring values shared by the live shader and the final-scene snapshot.
const renderColorContract=Object.freeze({targetTone:'PBR_NEUTRAL',cyclesView:'Khronos PBR Neutral',exposureEV:0,aperture:16,shutter:1/125,iso:100})
// The quick view has no PBR Neutral operator. These numbers bend its linear one into the same curve: a straight line that
// takes away the gray of the surface reflection. Fitted to the operator of Cycles, mean error .02 in OKLab.
// Library scenes ask for it with colorView:'neutral'. A project without the field keeps the ACES picture it was made with.
const neutralGrade={exposure:-.995,contrast:.952,saturation:1.045,toe:1.998,mid:.039,highlights:1.97}
function sceneEV(s){return Number.isFinite(s?.exposureEV)?Math.max(-3,Math.min(3,s.exposureEV)):0}
function studioLightColor(kelvin=6500) {
  const w=(6500-kelvin)/4000
  return [1+.44*w,1-.18*Math.abs(w),1-.68*w]
}
function sceneKeyPower(s){return (s.power??100)/100*(s.nightLighting ? .32 : 1)}
function sceneLightColor(s){
  const white=studioLightColor(s.kelvin)
  if(!/^#[a-f0-9]{6}$/i.test(s.keyColor||'')||s.keyColor.toLowerCase()==='#ffffff')return white
  const rgb=new T.Color(s.keyColor).toArray();return white.map((v,i)=>v*rgb[i])
}
// The sticker sheet, the display film and the key labels have materials of their own.
// The parts under the front glass look like the other black parts of their device.
const underGlass = (kind) => products[kind]?.device === 'laptop' && !products[kind].detailColor ? 2 : 10
const isOverlay = (slot) => slot === 5 || slot === 8 || slot === 9
function surfaceCoat(kind,slot,isGlass) {
  const spec=products[kind]
  const trim=slot===1 || (slot===2 && kind!=='book')
  if(slot===strapSlot) return .23
  if(isGlass || slot>4 || trim || ['paper','metal','fabric'].includes(spec?.material) || kind==='box' || kind==='book') return 0
  // Subsurface material has no clear-coat lobe (see print.mat).
  if(spec?.material==='wax' || (spec?.material==='plastic'&&!spec.device&&spec.shape!=='badge')) return 0
  return kind==='cup' || spec?.material==='ceramic' ? .78 : .23
}
function glassOptics(o,clearLining=false) {
  return {ior:(o.ior??151)/100,reflect:(o.reflect??100)/100,density:(o.density??100)/100,
    thickness:(o.refraction??60)/60,through:(o.through??100)/100,blur:clearLining?0:(o.glassBlur||0)/100}
}
// Color strength of glass: clear at 0, a light tint by default, a vivid color at 100.
const glassTintDefault=20
function glassTintAmount(o) {
  const v=Math.min(100,Math.max(0,Number.isFinite(o.glassTint)?o.glassTint:glassTintDefault))
  return {light:Math.min(1,v/glassTintDefault),vivid:Math.max(0,(v-glassTintDefault)/(100-glassTintDefault))**1.5}
}
// Light lost per unit of path. A thin wall barely shows a deep tint, so it gets the picked
// hue across two walls of any vessel; pale glass keeps the physical length by default.
// Above the default only the hue grows, not the darkness of the picked color.
// `stain` is for hollow vessels, `film` for flat glass, `volume` for the solid mesh in Final.
function glassStain(o,rgb,wall,sheet=.1) {
  const {light,vivid}=glassTintAmount(o), {density,thickness}=glassOptics(o), power=density*thickness
  const step=(a,b,x)=>{const t=Math.min(1,Math.max(0,(x-a)/(b-a)));return t*t*(3-2*t)}
  const tint=rgb.map(v=>Math.max(v,.004)), peak=Math.max(...tint)
  const hues=tint.map(v=>-Math.log(Math.max(v/peak,.02))), spread=Math.max(...hues), dark=-Math.log(peak)
  const dull=1-step(.05,.6,Math.min(...tint)), gray=Math.exp(-spread), unit=.18/Math.max(wall||.4,.005)
  const soft=1+(unit/Math.sqrt(Math.max(spread,1))-1)*dull
  // Clear presets lower the absorption. It must not hold back the vivid end.
  const gain=vivid*Math.min(1,power/.36)
  // The middle channel stops early, or amber would turn red on its way to vivid.
  const extra=hues.map(h=>{const v=3*h/Math.sqrt(Math.max(spread,.15))*gain, own=(h/Math.max(spread,1e-6))**6
    return v*own+v/(1+(v/1.15)**4)**.25*(1-own)+.36*gain*dark*gray})
  const stain=hues.map((h,i)=>light*power*(h*soft+dark*(1+(gray-1)*dull))+unit*extra[i])
  // `deep` takes the neck by its own wall; the palest glass keeps the former path by default.
  const strong=step(0,.2,vivid), neck=1-step(.56,.61,Math.min(...tint)), deep=neck+(1-neck)*strong
  const blend=dull+(1-dull)*strong
  const film=hues.map((h,i)=>light*power*(-Math.log(Math.max(tint[i],.12))*(1-dull)+1.3*(h/Math.sqrt(Math.max(spread,1))+.2*dark*gray)*dull)+1.3*extra[i])
  // A sheet of flat glass takes .24 of its film in the editor, whatever its thickness.
  return {stain:[...stain,deep],film,
    volume:rgb.map((v,i)=>{const plain=1.45*light*power*(1-v);return plain+((wall?1.5*stain[i]:.24*film[i]/sheet)-plain)*blend})}
}
// The flat color glass shows and mirrors. A file without a background keeps nothing of the color that was behind it.
const flatBackdrop = (s, cutout) => new T.Color(!cutout && s.bg !== null && s.ground || '#eeeeee').toArray()
// The backdrop as light: the studio color, or the middle of a photo.
const photoLight = new WeakMap()
function backdropLight(s) {
  const photo = s.mode !== 'studio' && s.bg != null && (customImages.get(s.bg) || paper(s.bg))
  if (!photo) return new T.Color(s.ground || '#eeeeee').toArray()
  if (!photoLight.has(photo)) {
    const c = surface(16,16), {width:w,height:h} = photo, sum = [0,0,0]
    c.imageSmoothingQuality = 'high'
    c.drawImage(photo, w/4, h/4, w/2, h/2, 0, 0, 16, 16)
    const {data} = c.getImageData(0,0,16,16), color = new T.Color()
    for (let i=0; i<data.length; i+=4)
      color.setRGB(data[i]/255,data[i+1]/255,data[i+2]/255,T.SRGBColorSpace).toArray().forEach((v,j)=>{sum[j]+=v/256})
    photoLight.set(photo,sum)
  }
  return photoLight.get(photo)
}
// Glass shows the backdrop through its tint, so even a deep color can be too pale for white ink.
// The light crosses about three walls: two of them, at an angle. In renders of the editor white ink falls below
// 3:1 when more than .165 of white light comes through, and from there dark ink reads better, in Final too.
const darkGlassInk = new WeakMap()
function chooseGlassInk(o,s) {
  darkGlassInk.delete(o)
  if (!o.glass || !o.backLabel?.design) return
  const spec = vialFinishes[o.kind] ? vessel(o) : products[o.kind], color = new T.Color(o.color).toArray()
  const wall = (spec?.wall ? spec.wall*productScale(spec) : .062)*o.scale
  const {stain} = glassStain(o,color,wall), {through} = glassOptics(o)
  let behind = backdropLight(s), wet = false
  if (holdsWater(o)) {
    // The liquid colors the backdrop too, once it stands behind the middle of the label.
    const {base,top} = liquidRoom(spec), [low,high] = spec.print, r = o.backLabel.rect || defaultBackRect, a = backArea(o.kind)
    const middle = high-(a.top+a.height*(r.y+r.h/2))*(high-low)
    const tint = new T.Color(o.liquidColor || liquidDefaults.liquidColor).toArray()
    wet = base+(top-base)*liquidLevel(o)/100 > middle
    if (wet) behind = behind.map((v,i)=>v*tint[i])
  }
  const light = [.2126,.7152,.0722].reduce((sum,k,i)=>
    sum+k*(through*behind[i]*Math.exp(-3*wall*stain[i])+(1-through)*color[i]),0)
  // Clear glass alone always takes dark ink, dark wine in it needs white.
  if (wet || light > .165) darkGlassInk.set(o,light > .165)
}
// Studio-only haze must not extend the serialized Cycles surface contract.
function glassStudioHaze(o,clearLining=false) {
  return clearLining ? 0 : Math.min(1,Math.max(0,(Number.isFinite(o.glassScatter)?o.glassScatter:o.glassBlur||0)/100))
}
// Cycles models the key as an angular disk. Convert its angular diameter
// to a Gaussian footprint for the preview coverage shader; this is a
// single-height approximation, not another ray tracer. Keep old rigs intact.
function floorRigSpread(f,height) {
  const soft=shadowSoftness(f)/100
  if(!lightPreset(f).points||!soft)return soft
  const d=lightDirection(f),incidence=Math.max(.22,Math.abs(d[1])/Math.hypot(...d))
  const angle=.01+soft*soft*.43
  const typicalHeight=.42*Math.max(0,height)
  const sigma=typicalHeight*Math.tan(angle*.5)*.5/incidence
  return Math.min(2,sigma/(.7*Math.hypot(.81,.39)*.88))
}
// How much an edge of the new shadow blurs for each unit of its height above the floor.
function shadowBlur(f) {
  const soft=shadowSoftness(f)/100
  return .004+.2*soft*soft
}
// The hue an object gives its shadow: its color in display values without the brightness, red and blue, packed
// around the middle for the floor map. Every object goes one way: a dark or a muted color leaves its hue as clearly
// as a bright one, and the less color there is, the more of a little warmth it takes, so white and gray never leave
// a gray film.
const shadowTint=.8, shadowWarmth=[.055,-.075]
function shadowHue(o, low = 0) {
  // The color of a shop is its sign, three meters above the ground: the wall throws the shadow.
  // A wall sign hangs on a gray bracket: with a hue of its own the disc split their one shadow into two colors.
  const p=products[o.kind], bracket=p?.category==='outdoor' && p.stand==='wall'
  let hue=colorHue((bracket ? '#ffffff' : isDevice(o) || products[o.kind]?.lightBox ? o.cap : o.glass && o.liquid ? o.liquidColor||liquidDefaults.liquidColor : o.color)||'#ffffff')
  // The light of a plain screen reaches the table too: three quarters of the hue are the screen. A dark screen gives
  // no light and the screen of a lying device looks up, so there the table sees the body.
  if(isDevice(o) && o.color && !o.pages) {
    const screen=colorHue(o.color), share=.75*brightHue(o.color)*(1-low)
    hue=hue.map((v,i)=>v+(screen[i]-v)*share)
  }
  // A low thing shows the table only its narrow side. A dark color at full strength shone around it like a lamp.
  if(low) hue=hue.map(v=>v*(1-.6*low*(1-brightHue((isDevice(o) ? o.cap : o.color)||'#ffffff'))))
  // As a root with its sign, floor.mat takes it back.
  return hue.map(v=>(Math.round(127*Math.sign(v)*Math.sqrt(Math.min(1,Math.abs(v))))+128)/255)
}
// 0 for a dark color like navy or pine, 1 for a bright one.
function brightHue(color) {
  const {r,g,b}=new T.Color(color).convertLinearToSRGB(), t=Math.min(1,Math.max(0,(Math.max(r,g,b)-.5)/.2))
  return t*t*(3-2*t)
}
// 1 for a thing that lies: a folder, a card, a flat box. 0 for one that stands.
function lowShape(m) {
  const {x,y,z}=new T.Box3().setFromObject(m).getSize(new T.Vector3())
  return Math.min(1,Math.max(0,(.7-y/Math.max(x,z,.001))/.3))
}
function colorHue(color) {
  const {r,g,b}=new T.Color(color).convertLinearToSRGB()
  const y=.2126*r+.7152*g+.0722*b, top=Math.max(r,g,b,.45), chroma=(Math.max(r,g,b)-Math.min(r,g,b))/top
  // A near gray or near black color stays quiet.
  const gain=chroma>.001 ? (1-Math.exp(-2.4*chroma))/chroma*Math.min(1,chroma/.45) : 1, plain=1-Math.min(1,2*chroma)
  // A darkened yellow looks olive, so the less blue a color has, the more its shadow leans to orange.
  const blue=(b-y)/top*gain, red=(r-y)/top*gain+.25*(1-plain)*Math.max(0,-blue)
  // Green gives the table back its brightest channel, so at the strength of a blue it glows. It stops where a sky blue does.
  const calm=Math.min(1,.42/Math.max(.42,-red))
  return [red,blue].map((v,i)=>v*calm+plain*shadowWarmth[i])
}
function hasFineArtwork(o) {
  // A solid colour has no extra spatial detail to sample. Explicit custom
  // layers include anchored decals, sticker textures and procedural text.
  return !!(o.art||o.logo||o.caption||o.pages?.length||o.proofInk||
    o.backLabel?.text||o.backLabelDraft?.text||
    Object.keys(o.layers||{}).some(k=>k.startsWith('print')&&(o[k]||o.layers[k]?.sampleText)))
}
// 3072 is the existing threefold linear target. Two complete RGBA8
// mip chains for mixed glass and one half-width contact chain cost 108 MiB.
// On known small-memory devices keep the same projection and soften in world
// units, but limit the full-quality atlas to 1536 (27 MiB for those chains).
function floorAtlasEdge(draft,deviceEdge,deviceMemory) {
  const small=Number.isFinite(deviceMemory)&&deviceMemory>0&&deviceMemory<=4
  return Math.min(deviceEdge,draft?(small?768:1024):(small?1536:3072))
}
let render
// The strip studio's prefiltered KTX has visible sampling bands on curved
// metal. Filter only its two intermediate GGX levels, once at upload. Keep
// the mirror image, diffuse light and source map for Cycles unchanged.
function smoothStripLobes(bytes) {
  const words=new Uint32Array(bytes.buffer,bytes.byteOffset,bytes.length/4)
  if(words[4]!==0x8c3a || words[9]!==128 || words[14]!==4 || words[15]) return
  let offset=16
  for(let level=0;level<3;level++) {
    const side=128>>level, count=side*side
    if(words[offset++]!==count*4) return
    if(!level) { offset+=6*count; continue }
    const a=new Float32Array(count), b=new Float32Array(count)
    for(let face=0;face<6;face++,offset+=count) {
      // R11G11B10 unsigned floats. Average radiance, not packed exponents.
      for(const [shift,bits] of [[0,6],[11,6],[22,5]]) {
        const unit=1<<bits, mask=32*unit-1
        for(let j=0;j<count;j++) {
          const v=(words[offset+j]>>>shift)&mask, e=v>>bits
          a[j]=((e>0)+(v&(unit-1))/unit)*2**(Math.max(e,1)-15)
        }
        for(let pass=0;pass<4;pass++) {
          for(let j=0;j<count;j++) b[j]=j%side===0 || j%side===side-1 ? a[j] : (a[j-1]+2*a[j]+a[j+1])*.25
          for(let j=0;j<count;j++) a[j]=j<side || j>=count-side ? b[j] : (b[j-side]+2*b[j]+b[j+side])*.25
        }
        for(let j=0;j<count;j++) {
          const e=Math.max(-14,Math.floor(Math.log2(a[j])))
          const v=((e+15)<<bits)+Math.round((a[j]*2**-e-1)*unit)
          words[offset+j]=(words[offset+j]&~(mask<<shift))|(v<<shift)
        }
      }
    }
  }
}
// Filament waits for a program at the first draw with it: on Windows the programs of a shelf take seconds in all.
// The browser builds them in the background, the page only must not ask about them too early. So a picture drawn
// with attempt() leaves out what is not built yet and answers to Filament from the source of the shader. Its
// answers are kept and repeated to the real program once that is ready. Such a picture is not whole: the caller
// throws it away and draws again when the function it got says so. Any other draw waits, as before.
function backgroundPrograms(gl) {
  const parallel = gl.getExtension('KHR_parallel_shader_compile')
  if (!parallel) return work => void work()
  const own = {}, sources = new WeakMap(), texts = new WeakMap(), pending = new Map()
  let current = null, used = null, missed = null, sent = null
  const hook = (name, run) => { if (gl[name]) { own[name] = gl[name].bind(gl); gl[name] = run } }
  const built = p => !pending.has(p) || own.getProgramParameter(p, parallel.COMPLETION_STATUS_KHR) || performance.now() - pending.get(p).began > 30000
  // The first question to a ready program waits for all that was sent to the graphics card before it.
  const caughtUp = () => !sent || gl.getSyncParameter(sent, gl.SYNC_STATUS) === gl.SIGNALED
  const use = p => { if (used !== p) own.useProgram(used = p) }
  // True while the program is left out. Otherwise it is ready to use, after a wait if this draw has to be whole.
  const absent = p => {
    const wait = pending.get(p)
    if (!wait) return false
    if (missed && (missed.has(p) || !built(p) || !caughtUp())) return !!missed.add(p) // One answer for the whole picture.
    pending.delete(p)
    for (const answer of wait.later) answer()
    return false
  }
  hook('shaderSource', (shader, text) => { sources.set(shader, text); own.shaderSource(shader, text) })
  hook('attachShader', (p, shader) => {
    texts.set(p, [...texts.get(p) || [], sources.get(shader) || ''])
    own.attachShader(p, shader)
  })
  hook('linkProgram', p => {
    // Small programs are quick, and what they draw may be kept for other pictures.
    if (texts.get(p)?.some(t => t.length > 10000)) pending.set(p, { text: texts.get(p).join('\n'), later: [], blocks: [], began: performance.now() })
    texts.delete(p)
    own.linkProgram(p)
  })
  hook('deleteProgram', p => { pending.delete(p); own.deleteProgram(p) })
  hook('detachShader', (p, shader) => absent(p) ? pending.get(p).later.push(() => own.detachShader(p, shader)) : own.detachShader(p, shader))
  hook('useProgram', p => { current = p; if (!p || !absent(p)) use(p) })
  hook('getProgramParameter', (p, what) => {
    if (what === parallel.COMPLETION_STATUS_KHR || !absent(p)) return own.getProgramParameter(p, what)
    const wait = pending.get(p)
    wait.samplers ??= [...wait.text.matchAll(/^uniform (?:\w+ )?\w*sampler\w+ (\w+);/gm)].map(m => ({ name: m[1], size: 1, type: gl.SAMPLER_2D }))
    return what === gl.ACTIVE_UNIFORMS ? wait.samplers.length : true
  })
  hook('getActiveUniform', (p, i) => absent(p) ? pending.get(p).samplers[i] : own.getActiveUniform(p, i))
  hook('getUniformBlockIndex', (p, name) => {
    if (!absent(p)) return own.getUniformBlockIndex(p, name)
    const { text, blocks } = pending.get(p)
    return text.includes('uniform ' + name) ? blocks.push(name) - 1 : gl.INVALID_INDEX
  })
  hook('uniformBlockBinding', (p, i, to) => {
    if (!absent(p)) return own.uniformBlockBinding(p, i, to)
    const { blocks, later } = pending.get(p)
    later.push(() => {
      const real = own.getUniformBlockIndex(p, blocks[i])
      if (real !== gl.INVALID_INDEX) own.uniformBlockBinding(p, real, to)
    })
  })
  hook('getUniformLocation', (p, name) => absent(p) ? { p, name } : own.getUniformLocation(p, name))
  for (const name in gl) if (/^uniform(Matrix)?\d/.test(name)) hook(name, (at, ...values) => {
    if (!at?.p) return own[name](at, ...values)
    const set = () => { use(at.p); own[name](own.getUniformLocation(at.p, at.name), ...values) }
    if (absent(at.p)) pending.get(at.p).later.push(set)
    else set()
  })
  for (const name in gl) if (/^draw(Arrays|Elements|RangeElements)/.test(name)) hook(name, (...values) => {
    if (current && absent(current)) return
    use(current)
    own[name](...values)
  })
  return work => {
    missed = new Set()
    try { work() } finally {
      const left = missed
      missed = null
      if (left.size) {
        gl.deleteSync(sent)
        sent = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)
        gl.flush()
        return () => [...left].every(built) && caughtUp()
      }
    }
  }
}
async function initialize() {
  const canvas = document.createElement('canvas')
  const options = { alpha: true, preserveDrawingBuffer: true, antialias: false }
  // Filament reuses this context on the same canvas.
  const gl = canvas.getContext('webgl2', options)
  if (!gl) return null
  const attempt = backgroundPrograms(gl)
  // This Filament build drops setAnisotropy. Continued artwork is often seen at a sharp angle,
  // so its sampler, the only one that mirrors, gets the setting here. The rest keep their look.
  const sharp = gl.getExtension('EXT_texture_filter_anisotropic'), setSampler = gl.samplerParameteri
  if (sharp) gl.samplerParameteri = function(id, name, value) {
    setSampler.call(gl, id, name, value)
    if (value === gl.MIRRORED_REPEAT) gl.samplerParameterf(id, sharp.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(16, gl.getParameter(sharp.MAX_TEXTURE_MAX_ANISOTROPY_EXT)))
  }
  const deviceEdge = Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE),gl.getParameter(gl.MAX_RENDERBUFFER_SIZE),...gl.getParameter(gl.MAX_VIEWPORT_DIMS))
  inkDeviceEdge=deviceEdge
  const bytes = (i) => unpack(filamentData[i])
  const F = Object.assign(await Filament({ wasmBinary: bytes(0) }), Filament)
  Filament = F
  F.assets = {}
  F.loadClassExtensions()
  // Filament owns all GL objects. Do not pretend a lost context is a
  // lower-quality GPU: preserve the user's mode and mark the last frame.
  let contextLost=false
  canvas.addEventListener('webglcontextlost',()=>{
    contextLost=true
    if(page==='editor') draw()
  })
  const engine = F.Engine.create(canvas, options)
  const scene = engine.createScene(),
    view = engine.createView(),
    renderer = engine.createRenderer(),
    swap = engine.createSwapChain()
  // Separate glass casters so their shadows can transmit light on the floor.
  view.setVisibleLayers(8, 8)
  const entities = F.EntityManager.get()
  const makeEntity = () => entities.create()
  const eye = engine.createCamera(makeEntity()),
    transforms = engine.getTransformManager()
  const material = engine.createMaterial(bytes(1)),
    subsurface = engine.createMaterial(bytes(3)),
    glassMaterial = engine.createMaterial(unpack(glassData)),
    original = engine.createIblFromKtx1(bytes(2))
  const fallbackCube = original.getReflectionsTexture()
  let environment = original
  const maps = new Map()
  let activeRadiance=fallbackCube, rimKeys=new Set()
  // A model put aside keeps its materials, and the engine stops for good at a material whose cubemap is gone.
  const radianceOf=new Map()
  function setRadiance(m,texture=activeRadiance) {
    m.setTextureParameter('radiance',texture,sampler)
    radianceOf.set(m,texture)
  }
  function selectEnvironment(id,f,rim) {
    const map=studioMaps[id], k=rim ? id+'/'+rim.key : id
    if(map && !maps.has(k)){
      const rig=assembledPanels(map,rim)
      let data=rig?.ktx ?? (typeof map.ktx==='string'?unpack(map.ktx):map.ktx)
      const sh=rig?.sh ?? new Float32Array(map.sh)
      // Keep the historic GGX artefact fix confined to preview intermediate roughness levels.
      if(id==='strip' && typeof map.ktx==='string'){if(rig)data=data.slice();smoothStripLobes(data)}
      const texture=engine.createTextureFromKtx1(data)
      const light=F.IndirectLight.Builder().reflections(texture).irradianceSh(3,sh).build(engine)
      maps.set(k,{texture,light});if(rim)rimKeys.add(k)
    }
    const next=maps.get(k)
    if ((next?.light||original)!==environment) {
      environment=next?.light||original
      scene.setIndirectLight(environment)
    }
    activeRadiance=next?.texture||fallbackCube
    // The original sixteen base environments keep their cache; retain at most two
    // adjustable rigs so moving a color/range control cannot leak cubemaps.
    for(const [key,v] of maps)if(key!==k && (rimKeys.has(key)?rimKeys.size>2:maps.size-rimKeys.size>16)){
      for(const [m,texture] of radianceOf)if(texture===v.texture)setRadiance(m,fallbackCube)
      engine.destroyIndirectLight(v.light);engine.destroyTexture(v.texture);maps.delete(key);rimKeys.delete(key)
    }
  }
  filamentData.fill(null,0,4) // The last three shaders are loaded on first use of live RT.
  scene.setIndirectLight(environment)
  view.setScene(scene)
  view.setCamera(eye)
  // Apply one output transform to the presentation view only; radiance,
  // depth and other numeric render targets must never be graded.
  // Filament 1.53's JS enum on this build exposes only a subset of native
  // operators. Never feed an undefined enum into WASM or claim exact parity.
  const toneEnum=F.ColorGrading$ToneMapping
  const effectiveTone=toneEnum?.[renderColorContract.targetTone] ? renderColorContract.targetTone : 'ACES_LEGACY'
  const sceneTone=s=>toneEnum?.LINEAR && (s?.colorView==='standard' ? 'LINEAR' : s?.colorView==='neutral' && 'PBR_NEUTRAL') || effectiveTone
  const grades=new Map()
  let appliedTone='',appliedEV
  function gradeOf(tone){
    const grade=F.ColorGrading.Builder(), all=v=>[v,v,v], {exposure,contrast,saturation,toe,mid,highlights}=neutralGrade
    if(toneEnum?.[tone])return grade.toneMapping(toneEnum[tone]).build(engine)
    return tone==='PBR_NEUTRAL' && grade.toneMapping(toneEnum.LINEAR).exposure(exposure).contrast(contrast).saturation(saturation)
      .curves(all(toe),all(mid),all(highlights)).build(engine)
  }
  function setPresentation(s){
    const tone=sceneTone(s), ev=sceneEV(s)
    if(tone!==appliedTone){
      if(!grades.has(tone))grades.set(tone,gradeOf(tone))
      if(grades.get(tone))view.setColorGrading(grades.get(tone))
      appliedTone=tone
    }
    if(ev!==appliedEV){eye.setExposure(renderColorContract.aperture,renderColorContract.shutter,renderColorContract.iso*2**ev);appliedEV=ev}
  }
  setPresentation({})
  view.setBlendMode(F.View$BlendMode.TRANSLUCENT)
  let ambientOcclusion, previewSampling, occlusionScale = 1, drawnScale
  const occlusionRadius = {standard:.23, 'studio-contact':.10} // in scene units
  view.setAntiAliasing(F.View$AntiAliasing.NONE)
  renderer.setClearOptions({ clear: true, clearColor: [0, 0, 0, 0] })
  const key = makeEntity()
  // 1.53.4 WebAssembly exposes shadowOptions but its embind type is unbound. Use default PCF.
  F.LightManager.Builder(F.LightManager$Type.DIRECTIONAL).castShadows(true).build(engine, key)
  scene.addEntity(key)
  const lights = engine.getLightManager(), keyLight = lights.getInstance(key)
  let activeLight
  const lamps=[];let lampsPresent=false,pointStamp=''
  function applyStudioPoints(rows) {
    const stamp=JSON.stringify(rows)
    if(stamp===pointStamp)return
    pointStamp=stamp
    if(rows.length && !lamps.length)for(let i=0;i<2;i++){
      const entity=makeEntity()
      F.LightManager.Builder(F.LightManager$Type.POINT).castShadows(false).build(engine,entity)
      lamps.push({entity,instance:lights.getInstance(entity)})
    }
    if(!!rows.length!==lampsPresent){
      for(const {entity} of lamps)if(rows.length)scene.addEntity(entity);else scene.remove(entity)
      lampsPresent=!!rows.length
    }
    rows.forEach((row,i)=>{
      const l=lamps[i].instance
      lights.setColor(l,row.color);lights.setPosition(l,row.position);lights.setFalloff(l,row.range);lights.setIntensity(l,row.lumens)
    })
  }
  const grainSampler = new F.TextureSampler(
    F.MinFilter.LINEAR_MIPMAP_LINEAR,
    F.MagFilter.LINEAR,
    F.WrapMode.REPEAT,
  )
  const sampler = new F.TextureSampler(
    F.MinFilter.LINEAR_MIPMAP_LINEAR,
    F.MagFilter.LINEAR,
    F.WrapMode.CLAMP_TO_EDGE,
  )
  sampler.setAnisotropy(8)
  const flowSampler = new F.TextureSampler(
    F.MinFilter.LINEAR_MIPMAP_LINEAR,
    F.MagFilter.LINEAR,
    F.WrapMode.MIRRORED_REPEAT,
  )
  const grain = F.Texture.Builder()
    .width(256)
    .height(256)
    .levels(0xff)
    .sampler(F.Texture$Sampler.SAMPLER_2D)
    .format(F.Texture$InternalFormat.RGBA8)
    .build(engine)
  const rng = randomSequence(917)
  const noise = Uint8Array.from({ length: 256 * 256 * 4 }, () => rng() * 256)
  grain.setImage(engine, 0, F.PixelBuffer(noise, F.PixelDataFormat.RGBA, F.PixelDataType.UBYTE))
  grain.generateMipmaps(engine)
  const meshes = new Map()
  // way: '', 'fine', 'cloth' or 'poly' for a body that was not made for it. cap: the same for the second part.
  function meshData(kind,fine=false,o,way='',cap='') {
    const model = buildObject(kind,o)
    if (flexibleSheet(kind)) sheetGrid(model.children[0].geometry)
    model.updateMatrixWorld()
    const charted=fine||way==='cloth', capChart=cap==='fine'||cap==='cloth', capPart=capSlots({kind})
    if(charted||capChart)paperChart(model,modelScale(kind),[...(charted?[0,3,4]:[]),...(capChart?capPart:[])].filter(slot=>cap?capPart.includes(slot)?capChart:charted:true))
    const clothMM=(charted||products[kind]?.material==='fabric')?[]:null, capUV=cap&&cap!=='glass'&&cap!=='stock'?[]:null
    const positions = [],
      normals = [],
      uvs = [],
      indices = [],
      groups = []
    for (const child of model.children) {
      const geo = child.geometry.clone().applyMatrix4(child.matrixWorld)
      const offset = positions.length / 3,
        first = indices.length
      const { position, normal, uv } = geo.attributes
      if(clothMM){for(const q of (child.geometry.attributes.fineUV?.array||child.geometry.userData.clothMM||new Float32Array(position.count*2)))clothMM.push(q)}
      if(capUV)for(const q of (child.geometry.attributes.fineUV?.array||new Float32Array(position.count*2)))capUV.push(q)
      for (const v of position.array) positions.push(v)
      for (const v of normal.array) normals.push(v)
      for (const v of uv.array) uvs.push(v)
      for (let i = 0; i < (geo.index?.count ?? position.count); i++)
        indices.push(offset + (geo.index ? geo.index.array[i] : i))
      const lid = child.userData.lid
      if (Array.isArray(child.material)) {
        for (const g of geo.groups)
          groups.push([first + g.start, g.count, child.material[g.materialIndex].slot, lid])
      } else groups.push([first, indices.length - first, child.material.renderSlot ?? child.material.slot, lid])
    }
    // Submit adjacent surfaces of the same material together (e.g. keyboard keys).
    for (let i = groups.length - 1; i > 0; i--) {
      if (groups[i][2] !== groups[i-1][2] || groups[i][3] !== groups[i-1][3]) continue
      groups[i-1][1] += groups[i][1]
      groups.splice(i, 1)
    }
    const seconds=capUV&&groups.filter(g=>capPart.includes(g[2])).flatMap(g=>indices.slice(g[0],g[0]+g[1]))
    // One chart, 12 mm for paper fibres and 1 mm for a weave. The second part has its own beside the numbers of the body.
    const charts=list=>{
      if(way==='cloth')for(let i=0;i<list.length;i++)list[i]*=12
      if(capUV)for(const i of new Set(seconds))for(const k of [2*i,2*i+1])list[k]=cap==='poly'?0:capUV[k]*(cap==='cloth'?12:1)
      return list
    }
    if (way!=='poly' && !molded(kind) || clothMM) return { model, groups, ...meshBuffers(positions, normals, uvs, indices, clothMM?charts(clothMM):capUV&&charts(Array(positions.length/3*2).fill(0))) }
    if (way==='poly' && flexibleSheet(kind)) return { model, groups, ...meshBuffers(positions, normals, uvs, indices, new Float32Array(positions.length/3*2)) }
    // The first number is measured on the mesh of the file and carried to the new points, so a saved project keeps its look.
    const thin = polymerThinning(kind, model, positions, normals)
    refineMolded(kind, positions, normals, uvs, indices, groups, thin)
    const soft = groups.filter(g => softPart(kind, g[2])).flatMap(g => indices.slice(g[0], g[0] + g[1]))
    const rim = formGlow(positions, normals, soft, kind === 'wristband' ? 90 : 36), edge = rim(positions, normals, soft)
    return { model, groups, rim, ...meshBuffers(positions, normals, uvs, indices, charts(Float32Array.from({ length: thin.length * 2 }, (_, i) => i % 2 ? edge[i >> 1] : thin[i >> 1]))) }
  }
  // How much wider the light sides are on a round body, for polyGlow: a cylinder has no thin edge of its own.
  // Below 0 the middle of a flat body stays calmer.
  const roundGlow = { balmStick: .6, pumpBottle: .65, creamJar: .4, wristband: .2, ampouleRibs: .35, lollipop: -.2 }
  const softPart = (kind, slot) => (polymerThickness(kind, slot) > 0 || !molded(kind)) && [0, 3, 4].includes(slot)
  // A part of a molded body for the final render: the same finer mesh, with the rim of the whole form at each point.
  function moldedPart(kind, geometry, groups, rest, rim) {
    const { position, normal, uv } = geometry.attributes, lists = [position, normal, uv].map(a => Array.from(a.array))
    const indices = Array.from(geometry.index?.array ?? { length: position.count }, (v, i) => v ?? i), parts = groups.map(g => [...g])
    refineMolded(kind, ...lists, indices, parts)
    const out = geometry.clone(), put = (name, list, size) => out.setAttribute(name, new position.constructor(new Float32Array(list), size))
    for (const name of Object.keys(out.attributes)) out.deleteAttribute(name)
    lists.forEach((list, i) => put(['position', 'normal', 'uv'][i], list, i < 2 ? 3 : 2))
    out.setIndex(indices)
    const placed = out.clone().applyMatrix4(rest).attributes
    put('rim', rim(placed.position.array, placed.normal.array, indices), 1)
    return { geometry: out, groups: parts }
  }
  // A flat side of a molded body has corners only at its rim. The glow needs points between them, so long edges are halved.
  // An edge is split by its own length, so two triangles that share it stay closed.
  function refineMolded(kind, positions, normals, uvs, indices, groups, thin = []) {
    const box = [0, 1, 2].map(i => { let a = Infinity, b = -Infinity; for (let v = i; v < positions.length; v += 3) { a = Math.min(a, positions[v]); b = Math.max(b, positions[v]) } return b - a }).sort((a, b) => a - b)
    const longest = (kind === 'wristband' ? box[0] / 5 : box[1] / 14) ** 2, out = [], halves = new Map()
    const far = (a, b) => (positions[3 * a] - positions[3 * b]) ** 2 + (positions[3 * a + 1] - positions[3 * b + 1]) ** 2 + (positions[3 * a + 2] - positions[3 * b + 2]) ** 2
    const half = (a, b) => {
      const key = a < b ? a + '/' + b : b + '/' + a
      if (halves.has(key)) return halves.get(key)
      const n = positions.length / 3
      for (const [list, size] of [[positions, 3], [normals, 3], [uvs, 2]]) for (let i = 0; i < size; i++) list.push((list[size * a + i] + list[size * b + i]) / 2)
      if (thin.length) thin.push((thin[a] + thin[b]) / 2)
      const l = Math.hypot(...normals.slice(3 * n)) || 1
      for (let i = 0; i < 3; i++) normals[3 * n + i] /= l
      halves.set(key, n)
      return n
    }
    for (const g of groups) {
      const from = out.length, soft = softPart(kind, g[2])
      for (let i = g[0]; i < g[0] + g[1]; i += 3) {
        const stack = [[indices[i], indices[i + 1], indices[i + 2]]]
        while (stack.length) {
          const [a, b, c] = stack.pop(), sides = soft ? [far(a, b), far(b, c), far(c, a)] : [0], most = Math.max(...sides), side = sides.indexOf(most)
          if (most <= longest) { out.push(a, b, c); continue }
          const [p, q, r] = [[a, b, c], [b, c, a], [c, a, b]][side], m = half(p, q)
          stack.push([p, m, r], [m, q, r])
        }
      }
      g[0] = from
      g[1] = out.length - from
    }
    indices.length = 0
    for (const i of out) indices.push(i)
  }
  // How much thinner than the number in its file a molded body is at each vertex, 0 to 1: the light shows through its edges.
  // The thickness is the shortest way through the body just under the surface. The first keyrings stay even.
  function polymerThinning(kind, model, positions, normals) {
    const loss = Array(positions.length / 3).fill(0), slots = products[kind]?.polymer
    if (!slots) return loss
    // The wall of a tube is thinner than its welded seam: there is no thicker middle to compare with.
    if (Math.max(...[slots].flat()) < 1) return loss
    const scale = modelScale(kind), full = Math.max(...[slots].flat()) * scale, skin = Math.min(.35 * scale, full / 8)
    const faces = model.children.reduce((n, c) => n + (c.geometry.index?.count ?? c.geometry.attributes.position.count) / 3, 0)
    const tree = new Float32Array((faces * 5 + 2) * 4)
    buildTree(tree, 0, model)
    const d = Math.SQRT1_2
    const ways = [[1,0,0],[0,1,0],[0,0,1],[d,d,0],[d,-d,0],[d,0,d],[d,0,-d],[0,d,d],[0,d,-d]]
    for (let v = 0; v < positions.length; v += 3) {
      const from = [0, 1, 2].map(i => positions[v + i] - normals[v + i] * skin)
      let thin = full
      for (const way of ways) {
        const ahead = treeDistance(tree, from, way, thin)
        if (ahead < thin) thin = Math.min(thin, ahead + treeDistance(tree, from, way.map(x => -x), thin - ahead))
      }
      loss[v / 3] = 1 - thin / full
    }
    return loss
  }
  // Second number, for polyGlow: how close a point is to the rim of the whole form, 0 in the middle of a side and 1 at a corner or an end.
  // The body fills a grid, the grid is blurred, and a point with less body around it is lighter. Columns run along the thinnest side with exact ends.
  // A hollow body counts as a solid one. Returns a function that gives the number for the points of any part of the body.
  function formGlow(positions, normals, indices, cells = 36) {
    const count = positions.length / 3, area = new Float32Array(count)
    const low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity]
    for (const i of indices) for (let k = 0; k < 3; k++) { low[k] = Math.min(low[k], positions[3 * i + k]); high[k] = Math.max(high[k], positions[3 * i + k]) }
    const [z, y, x] = [0, 1, 2].sort((a, b) => high[a] - low[a] - high[b] + low[b]), cell = (high[y] - low[y]) / cells, pad = 14
    const [nx, ny, nz] = [x, y, z].map(k => Math.ceil((high[k] - low[k]) / cell) + 2 * pad)
    const at = (i, k) => (positions[3 * i + k] - low[k]) / cell + pad, turn = (x - y) * (y - z) * (z - x) < 0 ? 1 : -1
    let grid = new Float32Array(nx * ny * nz)
    for (let i = 0; i < indices.length; i += 3) {
      const [a, b, c] = [indices[i], indices[i + 1], indices[i + 2]], ax = at(a, x), ay = at(a, y), az = at(a, z), ux = at(b, x) - ax, uy = at(b, y) - ay, uz = at(b, z) - az, vx = at(c, x) - ax, vy = at(c, y) - ay, vz = at(c, z) - az
      const flat = ux * vy - uy * vx, size = Math.hypot(flat, uy * vz - uz * vy, uz * vx - ux * vz)
      for (let k = 0; k < 3; k++) area[indices[i + k]] += size
      if (!flat) continue
      const right = Math.floor(Math.max(ax, ax + ux, ax + vx) - .5), top = Math.floor(Math.max(ay, ay + uy, ay + vy) - .5)
      for (let p = Math.ceil(Math.min(ax, ax + ux, ax + vx) - .5); p <= right; p++) for (let q = Math.ceil(Math.min(ay, ay + uy, ay + vy) - .5); q <= top; q++) {
        const dx = p + .5 - ax, dy = q + .5 - ay, u = (dx * vy - dy * vx) / flat, v = (ux * dy - uy * dx) / flat
        if (u < 0 || v < 0 || u + v > 1) continue
        // A face that looks up adds the column under it, a face that looks down takes it away.
        const end = az + u * uz + v * vz, full = Math.floor(end), row = (p * ny + q) * nz, sign = Math.sign(flat) * turn
        for (let r = 0; r < full; r++) grid[row + r] += sign
        grid[row + full] += sign * (end - full)
      }
    }
    for (let i = 0; i < grid.length; i++) grid[i] = Math.min(1, Math.abs(grid[i]))
    // A cell with the body on both sides along all three axes is inside it: a cavity fills up, the hole of a ring does not.
    const inside = new Uint8Array(grid.length), axes = [[1, nz], [nz, ny], [nz * ny, nx]]
    for (const [step, length] of axes) for (let i = 0; i < grid.length; i++) {
      if (Math.floor(i / step) % length) continue
      let from = 0, to = length - 1
      while (from < length && grid[i + from * step] < .5) from++
      while (to > from && grid[i + to * step] < .5) to--
      for (let k = from; k <= to; k++) inside[i + k * step]++
    }
    for (let i = 0; i < grid.length; i++) if (inside[i] === 3) grid[i] = 1
    const near = 4
    for (const [step, length] of axes) for (let round = 0; round < 3; round++) {
      const next = new Float32Array(grid.length)
      for (let i = 0; i < grid.length; i++) {
        if (Math.floor(i / step) % length) continue
        let sum = 0
        for (let k = -near; k < length; k++) {
          if (k + near < length) sum += grid[i + (k + near) * step]
          if (k > near) sum -= grid[i + (k - near - 1) * step]
          if (k >= 0) next[i + k * step] = sum / (2 * near + 1)
        }
      }
      grid = next
    }
    const deep = (points, facing, i) => {
      const [p, q, r] = [x, y, z].map(k => (points[3 * i + k] - low[k]) / cell + pad - facing[3 * i + k] * .5 - .5), [a, b, c] = [p, q, r].map(Math.floor)
      let sum = 0
      for (let k = 0; k < 8; k++) sum += Math.abs((k & 1) - 1 + p - a) * Math.abs((k >> 1 & 1) - 1 + q - b) * Math.abs((k >> 2) - 1 + r - c) * grid[((a + (k & 1)) * ny + b + (k >> 1 & 1)) * nz + c + (k >> 2)]
      return sum
    }
    const used = [], depth = new Float32Array(count)
    for (let i = 0; i < count; i++) if (area[i]) { depth[i] = deep(positions, normals, i); used.push(i) }
    used.sort((a, b) => depth[a] - depth[b])
    const whole = used.reduce((s, i) => s + area[i], 0)
    const share = q => { let s = 0; for (const i of used) if ((s += area[i]) >= q * whole) return depth[i]; return 1 }
    const thick = share(.75), thin = Math.min(share(.03), thick * .62)
    return (points, facing, faces) => {
      const out = new Float32Array(points.length / 3), bend = new Float32Array(out.length), way = new Float32Array(points.length), sharp = new Float32Array(out.length)
      // A small rounded edge, such as the line where a lid meets its body, is thin too. The grid is too coarse for it.
      // A point counts when the surface bends on both sides of it: the first point of the flat side next to the edge does not.
      for (const second of [false, true]) for (let i = 0; i < faces.length; i += 3) for (let k = 0; k < 3; k++) {
        const a = 3 * faces[i + k], b = 3 * faces[i + (k + 1) % 3], d = [0, 1, 2].map(j => points[b + j] - points[a + j]), long = Math.hypot(...d)
        if (!long) continue
        const turned = d.reduce((sum, v, j) => sum + v * (facing[b + j] - facing[a + j]), 0) / long ** 2 * cell
        for (const [v, sign] of [[a, 1 / long], [b, -1 / long]]) {
          if (second) { if (d.reduce((sum, x, j) => sum + x * sign * way[v + j], 0) < -.5) bend[v / 3] = Math.max(bend[v / 3], Math.min(turned, sharp[v / 3])) }
          else if (turned > sharp[v / 3]) { sharp[v / 3] = turned; for (let j = 0; j < 3; j++) way[v + j] = d[j] * sign }
        }
      }
      for (const i of new Set(faces)) out[i] = Math.min(1, Math.max(0, (thick - deep(points, facing, i)) / (thick - thin), Math.min(.85, bend[i] * .9 - .2)))
      return out
    }
  }
  // The way from a point to the nearest face of a tree of buildTree, no longer than the limit.
  function treeDistance(t, p, d, limit) {
    for (let n = 0; n >= 0;) {
      const a = 4 * n
      let near = 0, far = limit
      for (let i = 0; i < 3 && near <= far; i++) {
        if (Math.abs(d[i]) < 1e-9) { if (p[i] < t[a + i] || p[i] > t[a + 4 + i]) far = -1; continue }
        const q = (t[a + i] - p[i]) / d[i], r = (t[a + 4 + i] - p[i]) / d[i]
        near = Math.max(near, Math.min(q, r))
        far = Math.min(far, Math.max(q, r))
      }
      if (near > far) { n = t[a + 3]; continue }
      for (let k = a + 8, end = k + 12 * t[a + 7]; k < end; k += 12) {
        const [ux, uy, uz] = t.subarray(k + 4, k + 7), [vx, vy, vz] = t.subarray(k + 8, k + 11)
        const hx = d[1] * vz - d[2] * vy, hy = d[2] * vx - d[0] * vz, hz = d[0] * vy - d[1] * vx, det = ux * hx + uy * hy + uz * hz
        if (Math.abs(det) < 1e-14) continue
        const sx = p[0] - t[k], sy = p[1] - t[k + 1], sz = p[2] - t[k + 2], u = (sx * hx + sy * hy + sz * hz) / det
        if (u < 0 || u > 1) continue
        const qx = sy * uz - sz * uy, qy = sz * ux - sx * uz, qz = sx * uy - sy * ux, w = (d[0] * qx + d[1] * qy + d[2] * qz) / det
        const s = (vx * qx + vy * qy + vz * qz) / det
        if (w >= 0 && u + w <= 1 && s > 1e-6 && s < limit) limit = s
      }
      n = t[a + 7] ? t[a + 3] : n + 2
    }
    return limit
  }
  // All sheets of a stack in one buffer, the printed faces first: two draw calls whatever the count.
  function paperMesh(model, fine, polymer, unit = 1) {
    const positions = [], normals = [], uvs = [], fibres = [], ink = [], body = []
    for (const child of model.children) {
      const geo = child.geometry.clone().applyMatrix4(child.matrix), offset = positions.length / 3, {position, normal, uv, fineUV} = geo.attributes
      for (const v of position.array) positions.push(v)
      for (const v of normal.array) normals.push(v)
      for (const v of uv.array) uvs.push(v)
      if (fine) for (const v of fineUV.array) fibres.push(v * unit)
      for (const g of geo.groups) {
        const list = g.materialIndex === 4 ? ink : body
        for (let i = g.start; i < g.start + g.count; i++) list.push(offset + geo.index.array[i])
      }
    }
    return {groups: [[0, ink.length, 0], [ink.length, body.length, 3]],
      ...meshBuffers(positions, normals, uvs, ink.concat(body), fine ? fibres : polymer ? new Float32Array(positions.length / 3 * 2) : null)}
  }
  function paperBounds(model) {
    const {parameters} = model.children[0].geometry
    if (model.children.length === 1) return { center: [0, 1.8, 0], halfExtent: [2.5, 2.2, 2.5] }
    const depth = model.children.length * parameters.depth, reach = Math.hypot(parameters.width, parameters.height) / 2
    return {center: [0, parameters.height / 2, (parameters.depth - depth) / 2], halfExtent: [reach, reach, depth / 2]}
  }
  const paperShape = o => { if (!paperStack(o)) return sheetPose(o); const {mm, sheets, twist} = paperStack(o); return [mm, sheets, twist].join(',') }
  function posePaper(model, o) {
    const g = model.gpu, sheet = g.paper, pose = sheetPose(o)
    if (sheet.pose === pose) return
    const shape = paperShape(o)
    if (sheet.shape !== shape) {
      const {model: next, vb, ib, groups} = paperData(o, g.fine, g.way, g.cap), bounds = paperStack(o) ? paperBounds(next) : meshBounds(next), old = g.floorGeometry
      model.clear()
      model.add(...next.children.slice())
      const rm = engine.getRenderableManager()
      for (const [entity, list] of [[g.entity, groups.filter(q => !g.apart(q))], ...(g.clearCap ? [[g.clearCap, groups.filter(g.apart)]] : []), ...(g.floorParts || []).map(part => [part[0], groups])]) {
        const inst = rm.getInstance(entity)
        list.forEach(([offset, count], i) => rm.setGeometryAt(inst, i, F.RenderableManager$PrimitiveType.TRIANGLES, vb, ib, offset, count))
        rm.setAxisAlignedBoundingBox(inst, bounds)
        inst.delete()
      }
      if (g.opticalParts) {
        const inst = rm.getInstance(g.opticalParts)
        groups.filter(q => !g.clear.includes(q[2]) && !q[3]).forEach(([offset, count], i) => rm.setGeometryAt(inst, i, F.RenderableManager$PrimitiveType.TRIANGLES, vb, ib, offset, count))
        rm.setAxisAlignedBoundingBox(inst, bounds)
        inst.delete()
      }
      engine.destroyVertexBuffer(old.vb)
      engine.destroyIndexBuffer(old.ib)
      g.floorGeometry = {vb, ib, bounds, groups}
      const {position, normal} = model.children[0].geometry.attributes
      Object.assign(sheet, {position: position.clone(), normal: normal.clone(), world: position.clone(), vb, shape, bent: false})
    }
    model.shadowShape = null
    g.holoBox = null
    if (sheet.bent || sheetBent(o)) {
      const mesh = model.children[0], {position, normal} = mesh.geometry.attributes
      sheet.curve = bendSheet(mesh.geometry, o, sheet)
      for (let i = 0; i < position.count; i++) sheet.world.setXYZ(i, position.getX(i), position.getY(i) + mesh.position.y, position.getZ(i))
      uploadSurface(sheet.vb, sheet.world.array, normal.array)
      sheet.bent = sheetBent(o)
    } else sheet.curve = null
    sheet.pose = pose
  }
  function meshBuffers(positions, normals, uvs, indices,clothMM=null) {
    const n = positions.length / 3,
      Attr = F.VertexAttribute,
      Type = F.VertexBuffer$AttributeType
    const vbBuilder = F.VertexBuffer.Builder()
      .vertexCount(n)
      .bufferCount(clothMM?4:3)
      .attribute(Attr.POSITION, 0, Type.FLOAT3, 0, 12)
      .attribute(Attr.TANGENTS, 1, Type.SHORT4, 0, 8)
      .normalized(Attr.TANGENTS)
      .attribute(Attr.UV0, 2, Type.FLOAT2, 0, 8)
    if(clothMM)vbBuilder.attribute(Attr.UV1,3,Type.FLOAT2,0,8)
    const vb=vbBuilder.build(engine)
    if(clothMM)vb.setBufferAt(engine,3,new Float32Array(clothMM))
    uploadSurface(vb, new Float32Array(positions), new Float32Array(normals),new Float32Array(uvs),new Uint32Array(indices))
    vb.setBufferAt(engine, 2, new Float32Array(uvs))
    const ib = F.IndexBuffer.Builder()
      .indexCount(indices.length)
      .bufferType(F.IndexBuffer$IndexType.UINT)
      .build(engine)
    ib.setBuffer(engine, new Uint32Array(indices))
    return { vb, ib }
  }
  function uploadSurface(vb, positions, normals, uvs, indices) {
    const n = positions.length / 3
    const sob = new F.SurfaceOrientation$Builder()
    sob.vertexCount(n)
    sob.normals(normals, 0)
    if (uvs && indices.length) {
      sob.positions(positions)
      sob.uvs(uvs)
      sob.triangleCount(indices.length/3)
      sob.triangles32(indices)
    }
    const orientation = sob.build()
    vb.setBufferAt(engine, 0, positions)
    vb.setBufferAt(engine, 1, orientation.getQuats(n))
    orientation.delete()
  }
  function labelTexture(width, height) {
    return F.Texture.Builder().width(width).height(height).levels(0xff)
      .sampler(F.Texture$Sampler.SAMPLER_2D).format(F.Texture$InternalFormat.SRGB8_A8).build(engine)
  }
  function uploadLabel(texture, ctx) {
    const pixels = ctx.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height).data
    texture.setImage(engine, 0, F.PixelBuffer(pixels, F.PixelDataFormat.RGBA, F.PixelDataType.UBYTE))
    texture.generateMipmaps(engine)
  }
  let stickerMaterial, displayMaterial
  // One picture for all laptops with the same keyboard.
  const legendImages = new Map()
  function legendImage(legends, ink) {
    const key = JSON.stringify([legends, ink])
    if (!legendImages.has(key)) {
      const ctx = paintKeyLegends(legends, ink), image = labelTexture(ctx.canvas.width, ctx.canvas.height)
      uploadLabel(image, ctx)
      legendImages.set(key, image)
    }
    return legendImages.get(key)
  }
  function makeSticker(image) {
    stickerMaterial ??= engine.createMaterial(unpack(stickerData))
    const mat = stickerMaterial.createInstance()
    mat.setTextureParameter('label', image, sampler)
    return mat
  }
  // An anchor projects onto the facing triangles of one child in model space.
  // The texture covers that patch, so a rotated decal always has clear pixels outside its edges.
  function makeDecal(model, anchor, order) {
    const child = model.children[anchor.child]
    if (!child || !(anchor.unit > 0)) return
    if(anchor.wrap && !canSurfaceWrap(model.item))return;
    // The glass and the varnish are over the printed face only, not over a lid or a back.
    const {groups}=child.geometry, slotAt=i=>(Array.isArray(child.material) ? child.material[groups.find(g=>i>=g.start && i<g.start+g.count)?.materialIndex] : child.material)?.slot
    let glossy=false
    const patch=anchor.wrap ? wrapGeometry(child,anchor) : Number.isInteger(anchor.stackEdge) ? stackPrintGeometry(model,anchor) : (()=>{
    const geo = child.geometry.clone().applyMatrix4(child.matrix)
    const { position, normal } = geo.attributes
    const n = new T.Vector3(...anchor.normal), origin = new T.Vector3(...anchor.origin)
    const fold = foldOf(model), sheet = !fold && anchor.paper && model.gpu.paper
    const flat = fold ? fold.rest.children[anchor.child].geometry.attributes.position : sheet?.position
    const points = Array.from({length: position.count}, (_, i) => flat
      ? fold ? new T.Vector3().fromBufferAttribute(flat,i).applyMatrix4(child.matrix) : new T.Vector3().fromBufferAttribute(flat,i).add(child.position)
      : new T.Vector3().fromBufferAttribute(position, i))
    const depth = points.map(p => p.dot(n) - origin.dot(n))
    const limit = child.userData.decalDepth ?? .18
    const indices = [], ab = new T.Vector3(), ac = new T.Vector3()
    const index = i => geo.index ? geo.index.array[i] : i
    for (let i = 0; i < (geo.index?.count ?? position.count); i += 3) {
      const a = index(i), b = index(i+1), c = index(i+2)
      if (Math.min(depth[a], depth[b], depth[c]) > limit || Math.max(depth[a], depth[b], depth[c]) < -limit) continue
      const face = ab.subVectors(points[b], points[a]).cross(ac.subVectors(points[c], points[a])).normalize()
      if (face.dot(n) < .4) continue
      indices.push(a, b, c)
      glossy ||= [0, 8].includes(slotAt(i))
    }
    if (!indices.length) return
    const uv = points.map(p => anchorUV(anchor, p))
    let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity
    for (const i of indices) {
      left = Math.min(left, uv[i].x)
      right = Math.max(right, uv[i].x)
      top = Math.min(top, uv[i].y)
      bottom = Math.max(bottom, uv[i].y)
    }
    const w = right - left, h = bottom - top
    if (!(w > 0 && h > 0)) return
    const uvs = uv.flatMap(p => [(p.x-left)/w, 1-(p.y-top)/h])
    if (flat) {
      for (let i=0;i<position.array.length;i++) position.array[i]+=.001*normal.array[i]
    } else geo.translate(n.x*.001, n.y*.001, n.z*.001)
    return {geo,indices,uvs,w,h,left,top}
    })();
    return patch && {...decalMesh(model,patch,order),glossy}
  }
  // Every sheet of a stack carries the artwork of the top one. Between the sheets it lies lower than the next sheet is thick.
  function stackPatch(model,patch){
    const sheets=model.children
    if(!model.gpu.paper?.shape || foldOf(model) || sheets.length<2) return patch
    const sink=Math.max(0,.001-sheets[0].geometry.parameters.depth*.4), back=sheets[0].matrix.clone().invert()
    const xyz=[],normals=[],uvs=[],indices=[]
    sheets.forEach((sheet,k)=>{
      const geo=patch.geo.clone(), {position:p,normal:n}=geo.attributes, from=xyz.length/3
      if(sink) for(let i=0;i<p.count;i++) if(n.getZ(i)>0 ? k : k<sheets.length-1)
        p.setXYZ(i,p.getX(i)-sink*n.getX(i),p.getY(i)-sink*n.getY(i),p.getZ(i)-sink*n.getZ(i))
      geo.applyMatrix4(sheet.matrix.clone().multiply(back))
      for(const v of p.array) xyz.push(v)
      for(const v of n.array) normals.push(v)
      for(const v of patch.uvs) uvs.push(v)
      for(const i of patch.indices) indices.push(from+i)
    })
    const geo=patch.geo.clone(), Attribute=geo.attributes.position.constructor
    for(const k of Object.keys(geo.attributes)) geo.deleteAttribute(k)
    for(const [k,data,size] of [['position',xyz,3],['normal',normals,3],['uv',uvs,2]]) geo.setAttribute(k,new Attribute(new Float32Array(data),size))
    geo.setIndex(indices)
    return {...patch,geo,indices,uvs}
  }
  function decalMesh(model,patch,order){
    const {geo,indices,uvs,w,h,left,top}=stackPatch(model,patch),{position,normal}=geo.attributes;
    const scale=(model.gpu.preview?512:1536*model.gpu.inkScale)/Math.max(w,h),width=Math.max(1,Math.round(w*scale)),height=Math.max(1,Math.round(h*scale));
    const {vb, ib} = meshBuffers(position.array, normal.array, uvs, indices)
    const image = labelTexture(width, height), mat = makeSticker(image), entity = makeEntity()
    mat.setFloatParameter('visible', 1)
    F.RenderableManager.Builder(1)
      .geometryOffset(0, F.RenderableManager$PrimitiveType.TRIANGLES, vb, ib, 0, indices.length)
      .material(0, mat).castShadows(false).receiveShadows(true).culling(false)
      .boundingBox({center: [0, 1.8, 0], halfExtent: [2.5, 2.2, 2.5]})
      // Artwork on a glossy screen lies under the glass, so it is drawn before it.
      .priority(glossyScreen(model.name) ? 4 : 5).globalBlendOrderEnabled(0, true).blendOrder(0, order)
      .build(engine, entity)
    scene.addEntity(entity)
    return {entity, vb, ib, mat, image, width, height, left, top, w, h, geo, uvs, indices,order,chart:patch.chart}
  }
  function removeDecal(decals, key) {
    const d = decals.get(key)
    scene.remove(d.entity)
    engine.destroyEntity(d.entity)
    entities.destroy(d.entity)
    d.entity.delete()
    engine.destroyMaterialInstance(d.mat)
    engine.destroyTexture(d.image)
    engine.destroyVertexBuffer(d.vb)
    engine.destroyIndexBuffer(d.ib)
    decals.delete(key)
  }
  // Destroying a decal can renumber other live transform instances.
  function setPose(entity, model) {
    const transform = transforms.getInstance(entity)
    transforms.setTransform(transform, model.matrixWorld.elements)
    transform.delete()
  }
  function syncDecals(model, o) {
    const {decals, preview} = model.gpu
    // Artwork that runs over an edge has one decal for every side it covers.
    const list = layerKeys(o).reverse().flatMap(key => {
      const flow = o.layers[key].flow && flowPieces(model, o, key)
      if (!flow) return o.layers[key].anchor ? [{key, id: key}] : []
      return flow.list.flatMap(piece => {
        const patch = flowPatch(model, piece.side, !flow.home.atlas)
        return patch ? [{key, id: key+'~'+piece.side.id+(flow.home.atlas ? '' : 'a'), piece, patch}] : []
      })
    })
    const ids = new Set(list.map(q => q.id))
    for (const k of decals.keys()) if (!ids.has(k)) removeDecal(decals, k)
    list.forEach(({key, id, piece, patch}, order) => {
      const layer = o.layers[key], signature = JSON.stringify([piece ? '' : layer.anchor, order, model.gpu.paper?.pose, model.gpu.inkScale])
      let d = decals.get(id)
      if (d?.signature !== signature) {
        if (d) removeDecal(decals, id)
        d = piece ? decalMesh(model, patch, order) : makeDecal(model, layer.anchor, order)
        if (!d) return
        if (piece) {
          d.mat.setTextureParameter('label', d.image, flowSampler)
          d.glossy = piece.side.tris.some(t => t.slot === 0)
        }
        d.signature = signature
        decals.set(id, d)
      }
      setPose(d.entity, model)
      const stamp = JSON.stringify([fontLoads, layer, o[key], printInk(o, key), o.proofInk])
      if (stamp === d.stamp) return
      if (piece) {
        const ctx = surface(d.width, d.height)
        if (!preview) ctx.imageSmoothingQuality = 'high'
        ctx.scale(d.width/d.w, d.height/d.h)
        paintFlow(ctx, o, key, piece, d)
        uploadLabel(d.image, ctx)
        d.canvas = ctx.canvas
        d.stamp = stamp
        return
      }
      const ctx = surface(d.width, d.height), [w, h] = dimensions(o, key)
      ctx.scale(d.width/d.w, d.height/d.h)
      const offsets=layer.anchor.wrap ? printTileOffsets(d.w,layer.x,(Math.abs(w*layer.sx*Math.cos(layer.angle*rad))+Math.abs(h*layer.sy*Math.sin(layer.angle*rad)))/2) : [0];
      const artwork=decalCanvas(o,key,preview,model.gpu.inkScale).canvas;
      for(const offset of offsets){ctx.save();
        if(layer.anchor.wrap){ctx.beginPath();ctx.rect(layer.x+offset-d.left-d.w/2,0,d.w,d.h);ctx.clip()} // Never overprint a second turn.
        ctx.translate(layer.x + offset - d.left, layer.y - d.top)
      ctx.rotate(layer.angle * rad)
      ctx.scale(layer.sx, layer.sy)
      ctx.drawImage(artwork, -w/2, -h/2, w, h);ctx.restore()}
      uploadLabel(d.image, ctx)
      d.canvas=ctx.canvas
      d.stamp = stamp
    })
  }
  function poseSheet(model, o) {
    const sheet = model.gpu.paper
    const pose = sheetPose(o)
    if (sheet.pose===pose) return
    const mesh = model.children[0], geo = mesh.geometry
    sheet.curve = bendSheet(geo, o, sheet)
    const {position,normal} = geo.attributes
    for (let i=0;i<position.count;i++) sheet.world.setXYZ(i,position.getX(i),position.getY(i)+mesh.position.y,position.getZ(i))
    model.shadowShape = null
    uploadSurface(sheet.vb,sheet.world.array,normal.array)
    sheet.pose=pose
  }
  function meshBounds(model) {
    const box = new T.Box3().setFromObject(model)
    return { center: box.getCenter(new T.Vector3()).toArray(), halfExtent: box.getSize(new T.Vector3()).multiplyScalar(.5).toArray() }
  }
  // World to object rows, centred, longest half extent 1: the holographic field moves with the object.
  function holoFrame(model,g) {
    g.holoBox ??= (()=>{
      const low=[1e9,1e9,1e9],high=[-1e9,-1e9,-1e9]
      model.traverse(c=>{
        if(!c.geometry)return
        if(!c.geometry.boundingBox)c.geometry.computeBoundingBox()
        const {min,max}=c.geometry.boundingBox
        for(let i=0;i<8;i++)model.worldToLocal(c.localToWorld(new T.Vector3(i&1?max.x:min.x,i&2?max.y:min.y,i&4?max.z:min.z)))
          .toArray().forEach((v,a)=>{low[a]=Math.min(low[a],v);high[a]=Math.max(high[a],v)})
      })
      return [low.map((v,a)=>(v+high[a])/2),low.map((v,a)=>(high[a]-v)/2)]
    })()
    const [center,half]=g.holoBox, scale=model.scale.toArray(), k=1/Math.max(.001,...half.map((v,a)=>v*scale[a]))
    const at=(...p)=>model.worldToLocal(new T.Vector3(...p)).toArray().map((v,a)=>(v-center[a])*scale[a]*k)
    const zero=at(0,0,0), axes=[at(1,0,0),at(0,1,0),at(0,0,1)]
    return [0,1,2].flatMap(r=>[...axes.map(v=>v[r]-zero[r]),zero[r]])
  }
  const textileSources=[], clothSampler=new F.TextureSampler(F.MinFilter.LINEAR_MIPMAP_LINEAR,F.MagFilter.LINEAR,F.WrapMode.REPEAT)
  clothSampler.setAnisotropy(8)
  // w keeps the cloth of one part: the body has it on the model itself, the second part apart.
  function bindTextile(g,o,w=g){
    if(!w.clothParts)return
    const a=!o.glass&&clothOn(o)&&clothArgs(o), sig=a?JSON.stringify([a,ownScale(o),ownScale(o,o.height),o.color,o.backLabel?.text]):''
    if((w.clothSig===sig&&w.clothMark===g.stamp&&w.clothPress===g.atlasKey)||(!a&&!w.clothSig))return
    const rm=engine.getRenderableManager(),inst=rm.getInstance(g.entity),lid=g.lid&&rm.getInstance(g.lid)
    try{
      if(!a){w.clothParts.forEach(([prim,slot,up])=>rm.setMaterialInstanceAt(up?lid:inst,prim,g.mats[slot]));w.clothSig='';return}
      const model=a.r.family==='net'?2:['wool','plush','velour'].includes(a.id)?3:Number(a.id==='satin')
      textileSources[model]??=engine.createMaterial(unpack(model===2?textileMeshProgram:model===3?textilePilePrograms[1]:textileFilamat[model]))
      w.clothMats??={};const tile=clothTile(o)
      if(w.tileKey!==tile.key){
        w.clothTile??=F.Texture.Builder().width(tile.w).height(tile.h).levels(0xff).sampler(F.Texture$Sampler.SAMPLER_2D).format(F.Texture$InternalFormat.RGBA8).build(engine)
        w.clothTile.setImage(engine,0,F.PixelBuffer(tile.data,F.PixelDataFormat.RGBA,F.PixelDataType.UBYTE));w.clothTile.generateMipmaps(engine);w.tileKey=tile.key
      }
      const bound=new Set()
      for(const [prim,slot,up] of w.clothParts){
        const k=model+':'+slot,m=w.clothMats[k]??=textileSources[model].createInstance()
        if(!bound.has(slot)){
          const printed=slot===0||slot===4&&!!o.backLabel?.text
          m.setTextureParameter('mark',(slot===4&&g.backImage)||g.image,sampler)
          m.setTextureParameter('relief',g.detail||grain,sampler)
          m.setTextureParameter('weave',w.clothTile,clothSampler)
          m.setFloat3Parameter('tint',new T.Color(o.color).toArray())
          m.setFloat4Parameter('cloth',[a.bump,a.sheen,a.r.rough,Number(printed)])
          m.setFloat4Parameter('optics',[Number(a.id==='velour'||a.id==='plush'),a.id==='wool'?1:a.id==='plush'?2:3,a.id==='velour'?.14*a.length*(.5+a.bend):0,slot===0&&(g.atlas?.press||g.atlas?.reliefUnit)?1:0])
          m.setFloat2Parameter('axis',[Math.cos(a.direction),Math.sin(a.direction)])
          m.setFloat2Parameter('span',[ownScale(o)/a.scale,ownScale(o,o.height)/a.scale])
          bound.add(slot)
        }
        rm.setMaterialInstanceAt(up?lid:inst,prim,m)
      }
      w.clothSig=sig;w.clothMark=g.stamp;w.clothPress=g.atlasKey
    }finally{inst.delete();lid?.delete()}
  }
  // Sparse optical shells reuse the substrate VB/IB. They are NOT per-hair geometry.
  // Never allocate them for smooth or unselected materials or a non-fabric model.
  const fibreLayouts=new Map()
  function fibreLayout(model,geom){
    const kind=model.name;if(fibreLayouts.has(kind))return fibreLayouts.get(kind)
    const take=[],parts=[];let offset=0
    for(const ch of model.children){
      const geo=ch.geometry,indices=geo.index?.array,n=geo.attributes.position.count,slot=ch.material.slot,grid=geo.userData.clothGrid
      if(!grid||!indices||![0,3,4].includes(slot)){offset+=n;continue}
      const [cols,rows]=grid,c=cols+1,pattern=indices.slice(0,6),start=take.length,stride=4
      if(n!==(cols+1)*(rows+1)){offset+=n;continue}
      for(let y=0;y<rows;y+=stride)for(let x=0;x<cols;x+=stride){
        const X=Math.min(cols,x+stride),Y=Math.min(rows,y+stride),group=[y*c+x,y*c+X,Y*c+x,Y*c+X];
        for(const j of pattern)take.push(offset+group[(j>=c?2:0)+(j%c?1:0)])
      }
      parts.push([start,take.length-start,slot]);offset+=n
    }
    if(!take.length)return null
    const ib=F.IndexBuffer.Builder().indexCount(take.length).bufferType(F.IndexBuffer$IndexType.UINT).build(engine)
    ib.setBuffer(engine,new Uint32Array(take))
    const value={ib,parts};fibreLayouts.set(kind,value);return value
  }
  let shortFibreSource
  function fibres(model,o) {
    const g=model.gpu,isPile=!o.glass&&['wool','plush','velour'].includes(activeTextileId(o))&&g.clothAppend
    if(!isPile){
      if(g.fibreLive){scene.remove(g.fibreEntity);g.fibreLive=false}
      return
    }
    const a=clothArgs(o),layers=5,geom=g.clothAppend
    if(!g.fibreEntity){
      shortFibreSource??=engine.createMaterial(unpack(textilePilePrograms[0]))
      const lod=fibreLayout(model,geom);if(!lod)return
      const ent=makeEntity(),rows=[]
      for(let k=1;k<=layers;k++)for(const [offset,count,slot] of lod.parts)rows.push([offset,count,slot,k])
      const b=F.RenderableManager.Builder(rows.length).layerMask(0xff,1).castShadows(false).receiveShadows(true).boundingBox(geom.bounds).culling(false).priority(6)
      g.fibreMats=rows.map(([offset,count,slot,k],i)=>{const m=shortFibreSource.createInstance()
        b.geometryOffset(i,F.RenderableManager$PrimitiveType.TRIANGLES,geom.vb,lod.ib,offset,count).material(i,m).globalBlendOrderEnabled(i,true).blendOrder(i,k)
        return [m,slot,k]})
      b.build(engine,ent);g.fibreEntity=ent;g.fibreTriangles=rows.reduce((n,x)=>n+x[1]/3,0)
    }
    if(!g.fibreLive){scene.addEntity(g.fibreEntity);g.fibreLive=true}
    setPose(g.fibreEntity,model)
    const sig=g.clothSig+'|'+g.stamp+'|'+g.atlasKey;if(g.fibreSig===sig)return
    const wool=a.id==='wool',plush=a.id==='plush',scale=productScale(products[o.kind]),cs=Math.cos(a.direction),sn=Math.sin(a.direction)
    for(const [m,slot,k] of g.fibreMats){
      const t=k/layers,printed=slot===0||slot===4&&!!o.backLabel?.text
      m.setTextureParameter('mark',(slot===4&&g.backImage)||g.image,sampler);m.setTextureParameter('weave',g.clothTile,clothSampler)
      m.setFloat3Parameter('tint',new T.Color(o.color).toArray());m.setFloatParameter('printed',Number(printed))
      m.setFloat2Parameter('span',[ownScale(o)/a.scale,ownScale(o,o.height)/a.scale]);m.setFloat2Parameter('axis',[cs,sn])
      const h=scale*a.length*t*(wool?1.22:plush?.86:.54)
      m.setFloat4Parameter('shell',[h,(wool?.16+.53*t:.36+.51*t),(wool?.94-.41*t:.70-.38*t)*Math.min(1.35,a.density/70),t*a.bend*(wool?.009:.017)])
    }g.fibreSig=sig
  }
  let livePrint, liveSurface, liveGlass, wetGlass, coverageMaterial
  const stockPrograms=[],polymerPrograms=[],finePrograms=[]
  let paperTile=null
  function fineTexture(){
    if(paperTile)return paperTile
    paperTile=F.Texture.Builder().width(512).height(512).levels(10).sampler(F.Texture$Sampler.SAMPLER_2D).format(F.Texture$InternalFormat.RGBA8).build(engine)
    paperTile.setImage(engine,0,F.PixelBuffer(finePixels(),F.PixelDataFormat.RGBA,F.PixelDataType.UBYTE))
    paperTile.generateMipmaps(engine);return paperTile
  }
  function paperData(o,fine,way='',cap='') {
    if (!paperStack(o)) return meshData(o.kind,fine,o,way,cap)
    const model = buildPaper(o)
    if(way==='cloth')paperChart(model,modelScale(o.kind))
    return {model, ...paperMesh(model,fine||way==='cloth',canUsePolymer(o),way==='cloth'?12:1)}
  }
  function makeModel(kind, glass, preview, tracing,stock=false,polymer=false,fine=false,stacked=null,strap=false,wet=false,extra='') {
    const paper = !!stacked || flexibleSheet(kind)
    const cap=extra.split('/cap-')[1]||'', capPart=cap?capSlots({kind}):[]
    const way=extra.includes('/cloth')?'cloth':polymer&&!molded(kind)?'poly':''
    const meshKey=kind+(fine?'/fine20':'')+(strap?'/strap':'')+way+(['','glass','stock'].includes(cap)?'':'/'+cap)
    if (!paper && !meshes.has(meshKey)) meshes.set(meshKey, meshData(kind,fine,strap ? {kind,strap} : undefined,way,cap))
    const { model, groups: drawn, vb, ib } = stacked ? paperData(stacked,fine,way,cap) : paper ? meshData(kind,fine,undefined,way,cap) : meshes.get(meshKey)
    const groups = glass ? drawn.map(g => g[2] === baseSlot ? Object.assign([...g], {2: 3}) : g) : drawn // a clear pouch is clear below too
    const [width, height] = textureSize(kind, preview)
    const image = labelTexture(width, height)
    const spec = products[kind]
    const translucent = spec?.material === 'wax' ||
      (spec?.material === 'plastic' && !spec.device && spec.shape !== 'badge')
    const slots = backIsFlat(kind) ? [0, 1, 2, 3, 4] : [0, 1, 2, 3]
    if (products[kind]?.cameraPlate) {
      slots[6] = 6 // flash diffuser
      slots[7] = 7 // lens glass
      slots[10] = 10 // black camera glass and screen cutout
    }
    if (groups.some(g => g[2] === 10)) slots[10] = 10 // black border of a screen, next to keys of another color
    if (strap) slots[strapSlot] = strapSlot
    for (const slot of [steelSlot, baseSlot, glassSlot]) if (groups.some(g => g[2] === slot)) slots[slot] = slot
    // A part without a thickness, such as the case of a watch, stays solid beside its soft strap.
    const moldedSlots = polymer ? [0, 3, 4].filter(slot => slots[slot] === slot && (stacked || polymerThickness(kind, slot) > 0)) : []
    if (cap==='poly') moldedSlots.push(...capPart.filter(slot => slots[slot] === slot))
    // A sheet that was never glass has a printed back of its own, clear like the rest of it.
    const clear = [...(glass ? permitsStudioGlass({kind}) ? [0, 3] : [0, 3, 4] : []), ...(cap==='glass' ? capPart : [])].filter((slot, i, all) => slots[slot] === slot && all.indexOf(slot) === i)
    const mats = slots.map((own) => {
      const slot = own === glassSlot ? underGlass(kind) : own
      if (clear.includes(slot)) {
        const m = (tracing ? liveGlass ??= engine.createMaterial(bytes(6)) : wet ? wetGlass ??= engine.createMaterial(unpack(wetGlassData)) : glassMaterial).createInstance()
        m.setTextureParameter('label', image, sampler)
        m.setFloatParameter('printed', slot === 0 ? 1 : 0)
        m.setTextureParameter('behind', grain, sampler)
        m.setTextureParameter('plate', grain, sampler)
        m.setTextureParameter('radiance', fallbackCube, sampler)
        m.setTextureParameter('neighbours', fallbackCube, sampler)
        m.setFloat4Parameter('probe', [0,0,0,0])
        m.setFloat4Parameter('optics', [0,0,0,0])
        return m
      }
      const second = capPart.includes(slot), body = !second && (slot === 0 || slot === 3 || slot === 4)
      const soft = translucent && !glass && body && !extra.includes('/any')
      const base = (second ? cap==='fine' : fine&&body) ? (finePrograms[+tracing]??=engine.createMaterial(unpack(finePaperData[1+Number(tracing)]))) : moldedSlots.includes(slot) ? (polymerPrograms[tracing?1:0]??=engine.createMaterial(unpack(polymerData[tracing?1:0]))) : (second ? cap==='stock' : stock && body && !glass) ? (stockPrograms[tracing?1:0]??=engine.createMaterial(catalogPack[tracing?1:0])) : tracing
        ? soft ? liveSurface ??= engine.createMaterial(bytes(5)) : livePrint ??= engine.createMaterial(bytes(4))
        : soft ? subsurface : material
      const m = base.createInstance()
      m.setFloat2Parameter('occlusion', [0, 0])
      m.setTextureParameter('label', image, sampler)
      m.setTextureParameter('grain', (second?cap==='fine':fine&&body)?fineTexture():grain, grainSampler)
      m.setTextureParameter('neighbours', fallbackCube, sampler)
      if (moldedSlots.includes(slot)) m.setTextureParameter('radiance', fallbackCube, sampler)
      m.setFloat4Parameter('probe',[0,0,0,0])
      m.setFloatParameter('printed', slot === 0 ? 1 : 0)
      const paper = kind === 'box' || kind === 'book' || spec?.material === 'paper'
      const cloth = products[kind]?.material === 'fabric'
      const trim = slot === 1 || (slot === 2 && kind !== 'book')
      if (!soft && globalThis.MOGUP_ANGLE_COAT_V1) m.setFloat4Parameter('angleCoat',[0,0,0,0])
      if (!soft && globalThis.MOGUP_OPAQUE_COAT_V1===true) m.setFloatParameter('finishCoatRough',0)
      // A neutral stock on slots the finish does not cover: scale 0 would divide by zero.
      if (second ? cap==='stock' : stock && body) m.setFloat4Parameter('stockProfile',[8,1,0,0])
      m.setFloatParameter('coat', surfaceCoat(kind,slot,glass && (slot===0 || slot===3)))
      const paperGrain = formats[kind] ? .008 : kind === 'box' ? .075 : .15
      m.setFloatParameter('tooth', cloth ? .24 : paper && !trim ? paperGrain : 0)
      m.setFloat2Parameter('repeatUV', trim ? [3, 1] : paper ? [2, 3] : [6, 3])
      return m
    })
    if (model.userData.sheet) mats[5] = makeSticker(image)
    if (groups.some(g => g[2] === 8)) {
      displayMaterial ??= engine.createMaterial(unpack(displayData))
      mats[8] = displayMaterial.createInstance()
    }
    if (model.children.at(-1).userData.legends) {
      // The first update of the finish puts the key labels here.
      mats[9] = makeSticker(image)
      mats[9].setFloatParameter('visible', 1)
    }
    // Tighten the directional shadow frustum. Hinged and flexible models need room to move.
    const bounds = paperStack(stacked) ? paperBounds(model) : stacked ? meshBounds(model) : paper || model.userData.hinge ? { center: [0, 1.8, 0], halfExtent: [2.5, 2.2, 2.5] } : meshBounds(model)
    function createPart(parts,captureOnly=false,seen=glass) {
      const entity = makeEntity()
      const builder = F.RenderableManager.Builder(parts.length)
        .layerMask(0xff,captureOnly?16:seen?8:1)
        .castShadows(!captureOnly)
        .receiveShadows(true)
        .boundingBox(bounds)
        .culling(false)
      parts.forEach(([offset, count, slot], i) => {
        builder
          .geometryOffset(i, F.RenderableManager$PrimitiveType.TRIANGLES, vb, ib, offset, count)
          .material(i, mats[slot])
        if (glass && slot === 0) builder.blendOrder(i, 1)
      })
      builder.build(engine, entity)
      return entity
    }
    const group = model.clone()
    // Only the ordinary program of a print mixes the glare in. Glass, foil, design paper, soft plastic and a borrowed cloth have their own.
    const plain = !glass && !stock && !fine && way!=='cloth' && !moldedSlots.includes(0)
    // A clear cap on a solid body is seen through, so it is drawn apart, with the glass.
    const apart = g => cap==='glass' && !glass && capPart.includes(g[2])
    const main = groups.filter(g => !g[3] && !apart(g))
    const entity = createPart(main)
    group.gpu = { entity, innerWalls:main.flatMap((g, i) => g[2] === 3 ? [i] : []), mats, image, baseImage:image, inkScale:1, glass, preview, tracing, stock, polymer, molded: moldedSlots, plain, selfLit: litScreen(kind) && plain, moldedPart: moldedSlots.length && !stacked && meshes.get(meshKey)?.rim ? (i, groups, geometry) => moldedPart(kind, geometry, groups, model.children[i].matrixWorld, meshes.get(meshKey).rim) : null, fine, way, wet, clear, extra, cap, capPart, apart, rest: model, decals: new Map() }
    // Opaque closures on a transparent product need a real lit source for
    // refraction, and so does a strainer inside a bottle. Layer 16 is only visible to the transmission capture.
    if ((tracing || spec?.strainer) && glass && spec?.shape==='bottle' && !group.userData.hinge) {
      const opaque=groups.filter(g=>!clear.includes(g[2]) && !g[3])
      if(opaque.length) group.gpu.opticalParts=createPart(opaque,true)
    }
    // The floor caster reuses actual posed vertex/index buffers, not a PCF shadow map
    // magnified into a larger texture. Only allocate its small renderables on first use.
    group.gpu.floorGeometry={vb,ib,bounds,groups}
    if(spec?.material==='fabric')group.gpu.clothAppend={vb,bounds}
    if(spec?.material==='fabric')group.gpu.clothParts=groups.filter(g=>!g[3]).map((v,prim)=>[prim,v[2]]).filter(([i,slot])=>[0,3,4].includes(slot))
    const parts=slots=>[main,groups.filter(g=>g[3])].flatMap((list,up)=>list.map((v,prim)=>[prim,v[2],up])).filter(([,slot])=>slots.includes(slot))
    if(way==='cloth')group.gpu.clothParts=parts([0,3,4].filter(slot=>!capPart.includes(slot)))
    if(cap==='cloth')group.gpu.capCloth={clothParts:parts(capPart)}
    if (paper) {
      const {position,normal} = group.children[0].geometry.attributes
      group.gpu.paper = {position:position.clone(),normal:normal.clone(),world:position.clone(),vb,pose:''}
      if (stacked) group.gpu.paper.shape = paperShape(stacked)
    }
    if (groups.some(g => !g[3] && apart(g))) group.gpu.clearCap = createPart(groups.filter(g => !g[3] && apart(g)),false,true)
    if (group.userData.hinge) {
      const lid=groups.filter(g => g[3]), solid=lid.filter(g => !apart(g))
      group.gpu.lid = solid.length ? createPart(solid) : createPart(lid,false,true)
      if(solid.length && solid.length<lid.length) group.gpu.clearLid = createPart(lid.filter(apart),false,true)
      group.lid = new T.Group()
      group.lid.parent = group
    }
    return group
  }
  function poseLid(model, angle) {
    const {lid} = model
    // On a wedge the closed lid lies on its slope.
    const lean = (model.userData.lean || 0) * Math.max(0, 1 - angle / 90)
    const rotation = (90 - Math.max(0, Math.min(135, angle)) + lean) * rad
    if (lid.rotation.x !== rotation) {
      lid.rotation.x = rotation
      const pivot = new T.Vector3(...model.userData.hinge)
      lid.position.copy(pivot).sub(pivot.applyQuaternion(lid.quaternion))
      lid.updateMatrix()
      // Filament bakes the rest pose into its shared buffers. Keep each pick mesh in sync.
      const rest = model.gpu?.rest ?? meshes.get(model.name).model
      model.children.forEach((part, i) => {
        if (!part.userData.lid) return
        part.matrixAutoUpdate = false
        part.matrix.multiplyMatrices(lid.matrix, rest.children[i].matrix)
      })
      model.shadowShape = null
    }
  }
  const glossCurve = { cup: 5.75, box: 0.82, book: 0.99, can: 1.97, bottle: 1.79, tag: 1.47 }
  let pool = new Map()
  // Inactive pooled models retain only their old 1x texture. High-density
  // allocations are owned by the active shot, not every object ever opened.
  function setInkScale(model,scale) {
    const g=model.gpu
    if(g.inkScale===scale)return
    const old=g.image, back=g.backImage, sticker=g.stickerImage
    const size=inkSize(textureSize(model.name,g.preview),scale)
    const next=scale===1?g.baseImage:labelTexture(...size)
    g.mats.forEach((m,j)=>{if(!isOverlay(j)||j===5) m.setTextureParameter('label',next,sampler)})
    for(const m of [...Object.values(g.clothMats||{}),...Object.values(g.capCloth?.clothMats||{})])m.setTextureParameter('mark',next,sampler)
    for(const [m] of g.fibreMats||[])m.setTextureParameter('mark',next,sampler)
    g.image=next;g.backImage=null;g.stickerImage=null;g.stickerCanvas=null
    g.inkScale=scale;g.stamp=null;g.stickers=null;g.clothMark=null;g.fibreSig=null;if(g.capCloth)g.capCloth.clothMark=null
    for(const t of [old!==g.baseImage&&old,back,sticker])if(t)engine.destroyTexture(t)
  }
  function clearModels(gone=models.splice(0)) {
    for (const m of gone) {
      scene.remove(m.gpu.entity)
      setInkScale(m,1)
      if(m.gpu.fibreEntity){
        const g=m.gpu;if(g.fibreLive)scene.remove(g.fibreEntity)
        engine.destroyEntity(g.fibreEntity);entities.destroy(g.fibreEntity);g.fibreEntity.delete()
        for(const [material] of g.fibreMats)engine.destroyMaterialInstance(material)
        g.fibreLive=false;g.fibreEntity=null;g.fibreMats=null
      }
      for(const e of [m.gpu.opticalParts,m.gpu.clearCap,m.gpu.clearLid]) if(e) scene.remove(e)
      if (m.lid) scene.remove(m.gpu.lid)
      for (const key of m.gpu.decals.keys()) removeDecal(m.gpu.decals, key)
    }
  }
  // An object added, hidden or brought back leaves the models of the others, with their prints, where they are.
  // Undo makes new objects, so those are told by what they are.
  function keepModels(visible,fits) {
    const held=models.splice(0).filter(Boolean), looks=new Map(held.map(m=>[m,JSON.stringify(m.item)]))
    for(const same of [(m,o)=>m.item===o,(m,o)=>looks.get(m)===JSON.stringify(o),()=>true])
      visible.forEach((o,i)=>{
        const at=models[i] ? -1 : held.findIndex(m=>fits(m,o)&&same(m,o))
        if(at>=0)[models[i]]=held.splice(at,1)
      })
    clearModels(held)
    // The share of the print budget changes for all of them. The frame answers first with the prints it has.
    for(const m of models)if(m)m.gpu.late=true
  }
  // One print is made anew at a time. True when there was one.
  function finishPrint() {
    const m=models.find(m=>m.gpu.late)
    if(m)m.gpu.late=false
    return !!m
  }
  // Small pictures have models of their own. The frame gets its models back with every print still on the card.
  const smallPool=new Map()
  const inScene=({gpu:g})=>[g.entity,g.opticalParts,g.clearCap,g.clearLid,g.lid,g.fibreLive&&g.fibreEntity,...Array.from(g.decals.values(),d=>d.entity)].filter(Boolean)
  function small(work) {
    const held=models.splice(0), entitiesHeld=held.flatMap(inScene), aim=camera.clone(), framePool=pool
    for(const e of entitiesHeld)scene.remove(e)
    pool=smallPool
    try{return work()}
    finally{
      clearModels()
      pool=framePool
      models.push(...held)
      for(const e of entitiesHeld)scene.addEntity(e)
      camera.copy(aim)
    }
  }
  function releaseSmall() {
    for(const {gpu:g} of [...smallPool.values()].flat()){
      for(const e of [g.entity,g.opticalParts,g.clearCap,g.clearLid,g.lid,...(g.floorParts||[]).map(p=>p[0])])if(e){
        engine.destroyEntity(e);entities.destroy(e);e.delete()
      }
      for(const m of [...g.mats,g.floorCoat,g.floorMetal,...Object.values(g.clothMats||{}),...Object.values(g.capCloth?.clothMats||{})])if(m){radianceOf.delete(m);engine.destroyMaterialInstance(m)}
      for(const t of [g.image,g.backImage,g.stickerImage,g.detail,g.clothTile,g.capCloth?.clothTile,g.foilCube])if(t)engine.destroyTexture(t)
      // A sheet of paper bends, so its shape is its own. All other models share theirs.
      if(g.paper){engine.destroyVertexBuffer(g.floorGeometry.vb);engine.destroyIndexBuffer(g.floorGeometry.ib)}
    }
    smallPool.clear()
  }
  // The largest length one dot of the full-size print covers on each triangle of this mesh: [corner, corner, corner, length].
  const dotLengths=new WeakMap()
  function dotLength(child,size) {
    if(dotLengths.has(child.geometry))return dotLengths.get(child.geometry)
    const {position,uv}=child.geometry.attributes, index=child.geometry.index
    const slots=[child.material].flat().map(m=>[0,4,5].includes(m.renderSlot??m.slot))
    const count=index?.count??position.count, at=i=>index?index.getX(i):i
    const lengths=[]
    for(const {start,count:n,materialIndex} of Array.isArray(child.material)?child.geometry.groups:[{start:0,count,materialIndex:0}]){
      if(!slots[materialIndex])continue
      if(!uv){lengths.push(0,0,0,Infinity);break}
      for(let i=start;i<Math.min(count,start+n);i+=3){
        const [a,b,c]=[at(i),at(i+1),at(i+2)]
        const edge=k=>['getX','getY','getZ'].map(g=>position[g](k)-position[g](a))
        const du=k=>(uv.getX(k)-uv.getX(a))*size[0], dv=k=>(uv.getY(k)-uv.getY(a))*size[1]
        const p=edge(b),q=edge(c),det=du(b)*dv(c)-du(c)*dv(b)
        if(Math.abs(det)<1e-3)continue
        const x=p.map((v,j)=>(v*dv(c)-q[j]*dv(b))/det), y=p.map((v,j)=>(q[j]*du(b)-v*du(c))/det)
        const dot=(u,v)=>u[0]*v[0]+u[1]*v[1]+u[2]*v[2], xx=dot(x,x),yy=dot(y,y),xy=dot(x,y)
        lengths.push(a,b,c,Math.sqrt((xx+yy)/2+Math.hypot((xx-yy)/2,xy)))
      }
    }
    dotLengths.set(child.geometry,lengths)
    return lengths
  }
  // A print with at least one dot for each pixel of the canvas, on every triangle at its own distance, is read from
  // the same mip as a print of twice the size. The smaller one gives the same picture in a quarter of the time.
  function printCovers(model,o,scale,height) {
    const {min,max}=new T.Box3().setFromObject(model)
    const ahead=new T.Vector3(0,0,-1).applyQuaternion(camera.quaternion)
    const near=Math.min(...[0,1,2,3,4,5,6,7].map(i=>
      new T.Vector3(i&1?max.x:min.x,i&2?max.y:min.y,i&4?max.z:min.z).sub(camera.position).dot(ahead)))
    if(near<=camera.near)return false
    const pixels=1.1*height*camera.projectionMatrix.elements[5]/2
    const size=textureSize(o.kind,false)
    if(Object.values(o.layers).some(l=>l.anchor)&&Math.PI*max.distanceTo(min)*pixels/camera.span(near)>1536*scale)return false
    return model.children.every(c=>{
      const lengths=dotLength(c,size), at=c.geometry.attributes.position.array, m=c.matrixWorld.elements
      // Depth of a point of the mesh: how far it is along the view.
      const [x,y,z]=[0,4,8].map(i=>m[i]*ahead.x+m[i+1]*ahead.y+m[i+2]*ahead.z)
      const shift=new T.Vector3().setFromMatrixPosition(c.matrixWorld).sub(camera.position).dot(ahead)
      const depth=v=>at[v*3]*x+at[v*3+1]*y+at[v*3+2]*z+shift
      const most=scale/pixels/c.matrixWorld.getMaxScaleOnAxis()
      for(let i=0;i<lengths.length;i+=4)
        if(lengths[i+3]>most*camera.span(Math.min(depth(lengths[i]),depth(lengths[i+1]),depth(lengths[i+2]))))return false
      return true
    })
  }
  let sceneInkScale=1, screenHeight=0
  function sync(o, i, highlight, preview, editing, tracing, moving) {
    const label = o.backLabel
    const stock=!!catalogRecipe(o)&&!!catalogPack
    const polymer=activePolymer(o)
    const fine=finePaperActive(o)
    const stacked=ownMesh(o)
    const strap=hasStrap(o)
    const wet=wetVessel(o), extra=borrowed(o), worn=capWears(o)?capItem(o):null
    const key = o.kind + extra + (strap?'/strap':'') + (stacked?'/paper':'') + (fine?'/fine20':'') + (polymer?'/polymer':'') + (stock?'/stock':'') + (o.glass ? '/glass' : '') + (wet ? '/wet' : '') + (preview ? '/preview' : '') + (tracing ? '/rt' : '')
    if (!pool.has(key)) pool.set(key, [])
    const instances = pool.get(key)
    const free = instances.findIndex(m => !models.includes(m)), index = free < 0 ? instances.length : free
    const stamp = JSON.stringify([
      fontLoads, o.glass, stock, !!liveFilm(o) || inkOnMetal(o), label?.text, label?.rect, label?.design, label?.font, label?.market, label?.suggested, label?.language, label?.side, label?.amount, label?.facts, label?.product, darkGlassInk.get(o),
      o.pages?.[o.page],
      o.scroll,
      o.color,
      o.proofInk,
      o.flavor,
      o.ink,
      o.captionInk,
      o.logo,
      o.caption,
      o.art,
      Object.entries(o.layers).filter(([,layer]) => !layer.sticker && !layer.anchor),
      extraKeys(o).filter(k => !o.layers[k].sticker && !o.layers[k].anchor).map(k => o[k]),
    ])
    // Paging a stack usually only permutes the same uploaded textures.
    if (o.deck && models[i] && models[i].gpu.stamp !== stamp) {
      const match = models.findIndex((m, j) => j > i && m?.name === o.kind && m.gpu.stamp === stamp)
      if (match >= 0) [models[i], models[match]] = [models[match], models[i]]
    }
    const model = models[i] ?? (instances[index] ??= makeModel(o.kind, !!o.glass, preview, tracing,stock,polymer,fine,stacked&&o,strap,wet,extra))
    if (!models[i]) {
      scene.addEntity(model.gpu.entity)
      for(const e of [model.gpu.opticalParts,model.gpu.clearCap,model.gpu.clearLid]) if(e) scene.addEntity(e)
      if (model.lid) scene.addEntity(model.gpu.lid)
      models[i] = model
    }
    if (stacked) posePaper(model,o)
    else if (model.gpu.paper) poseSheet(model,o)
    model.item = o
    placeModel(model, o)
    if (model.lid) poseLid(model, o.lidAngle ?? 90)
    model.updateMatrixWorld(true)
    const g = model.gpu
    setPose(g.entity, model)
    if(g.opticalParts) setPose(g.opticalParts,model)
    if(g.clearCap) setPose(g.clearCap,model)
    if (model.lid) {
      model.lid.updateWorldMatrix(false, false)
      setPose(g.lid, model.lid)
      if(g.clearLid) setPose(g.clearLid, model.lid)
    }
    // Printing at full size takes longer than a frame. An object whose artwork moves gets a small print,
    // and keeps it until the next frame that is not a part of the gesture.
    const art=JSON.stringify(o.layers)
    if(!moving)g.art=art
    g.sketch=moving && !g.preview && (g.sketch || g.art!==art)
    const full=hasFineArtwork(o)?sceneInkScale:1
    const size=g.sketch?.5:moving&&full>1&&g.inkScale>1?g.inkScale:
      full>2&&screenHeight&&printCovers(model,o,full/2,screenHeight)?full/2:full
    if(!moving)g.late=g.late&&screenHeight>0&&size!==g.inkScale&&g.stamp===stamp&&printCovers(model,o,g.inkScale,screenHeight)
    if(!g.late)setInkScale(model,size)
    syncDecals(model, o)
    if (g.stamp !== stamp) {
      uploadLabel(g.image, print(o, preview, label,0,null,stock||g.molded.includes(0)||!!liveFilm(o)||inkOnMetal(o),g.inkScale))
      if (g.mats[4]) {
        const back = g.mats[4]
        back.setFloatParameter('printed', label?.text ? 1 : 0)
        if (label?.text) {
          const [w,h]=inkSize(textureSize(o.kind,preview),g.inkScale)
          const ctx = surface(w, h)
          if (!o.proofInk && !g.clear.includes(4) && !stock && !polymer && !liveFilm(o) && !(metalSleeps(o)&&inkOnMetal(o))) {
            ctx.fillStyle = o.color
            ctx.fillRect(0, 0, w, h)
          }
          paintBackLabel(ctx, o, label)
          g.backImage ??= labelTexture(w, h)
          uploadLabel(g.backImage, ctx)
          back.setTextureParameter('label', g.backImage, sampler)
        }
      }
      g.stamp = stamp
    }
    if (g.mats[5]) {
      const keys = extraKeys(o).filter(k => o.layers[k].sticker)
      const signature = JSON.stringify([fontLoads, o.scale / o.height, o.proofInk, keys.map(k => [o[k], o.layers[k]])])
      if (signature !== g.stickers) {
        g.mats[5].setFloatParameter('visible', keys.length ? 1 : 0)
        g.stickerCanvas=null
        if (keys.length) {
          const ctx = stickerPrint(o, keys, model.userData.sheet, preview, g.inkScale)
          g.stickerImage ??= labelTexture(ctx.canvas.width, ctx.canvas.height)
          g.stickerCanvas=ctx.canvas
          uploadLabel(g.stickerImage, ctx)
          g.mats[5].setTextureParameter('label', g.stickerImage, sampler)
        }
        g.stickers = signature
      }
    }
    const masked=frostMask(o)
    const atlasKey=bubbleReliefActive(o)||hasPress(o)||o.bump||o.normalMap||o.spot||masked ?
      JSON.stringify([o.normalMap,ownScale(o),ownScale(o,o.height),o.heightMap,o.tangentMap,o.maskMap,o.finishMap,masked,o.repeatMap,...(o.finishMap==='ribs'?[o.ribFull===true,o.ribOffset??0,o.ribHeight??45.8]:[]),o.bubbleRelief,o.bubbleSize,o.bubbleDepth,stamp]) : ''
    if (atlasKey!==g.atlasKey) {
      g.atlasKey=atlasKey
      g.atlas=bubbleReliefAtlas(o,pressMap(o,finishAtlas(o)))
      if(g.atlas) {
        const {w,h,data}=g.atlas
        if(g.detail && g.detailSize!==w+'x'+h) { engine.destroyTexture(g.detail); g.detail=null }
        g.detailSize=w+'x'+h
        g.detail ??= F.Texture.Builder().width(w).height(h).levels(0xff)
          .sampler(F.Texture$Sampler.SAMPLER_2D).format(F.Texture$InternalFormat.RGBA8).build(engine)
        g.detail.setImage(engine,0,F.PixelBuffer(data,F.PixelDataFormat.RGBA,F.PixelDataType.UBYTE))
        g.detail.generateMipmaps(engine)
      }
    }
    bindTextile(g,o)
    if(g.capCloth)bindTextile(g,worn||o,g.capCloth)
    if(g.clothAppend)fibres(model,o)
    const holoSlots=[...(g.stock&&holoRecipe(o)?[0,3,4].filter(j=>!g.capPart.includes(j)):[]),...(g.cap==='stock'&&worn&&holoRecipe(worn)?g.capPart:[])]
    if(holoSlots.length) {
      const rows=holoFrame(model,g), key=rows.join()
      if(g.holoKey!==key){
        g.holoKey=key
        for(const j of holoSlots)if(g.mats[j])['X','Y','Z'].forEach((a,i)=>g.mats[j].setFloat4Parameter('stockFrame'+a,rows.slice(i*4,i*4+4)))
      }
    }
    g.surfaces ??= []
    const finish = [g.detailSize,inkOnMetal(o),g.fine?[o.fit,...finePaperSpan(o)].join():0,o.physicalParts,o.paperFinishId,o.polyScatter,o.polyTransmit,o.polyRough,o.polyGlow,o.metalCap,o.catalogFinishId,o.catalogRough,o.catalogMetal,o.catalogSize,o.catalogAmount,o.catalogDirection,o.surfaceFinishId,o.finishEffectPct,o.finishBasePct,o.finishCoatPct,o.finishCoatRoughPct,!!g.atlas?.press,!!g.atlas?.reliefUnit,o.bump,o.normalMap,o.spot,masked,o.ior,o.reflect,o.density,o.through,o.refraction,o.glassTint,o.plasticCap,!!g.atlas,o.color, o.cap, o.ring, o.strapColor, o.gloss, o.shine, o.metal, o.foil, JSON.stringify(o.capLook), highlight?.o === o ? highlight.index : -1].join('/')
    if (g.finish === finish) return
    g.finish = finish
    const legends = model.children.at(-1).userData.legends
    if (g.mats[9]) g.mats[9].setTextureParameter('label', legendImage(legends, keyInk(o.ring)), sampler)
    const whole = o, bodyStock = stock
    const rough = o.glass ? 0.055 + (100 - o.gloss) * .005 : 0.1 + 0.85 * (1 - o.gloss / 100) ** (glossCurve[o.kind] ?? 1)
    g.mats.forEach((m, i) => {
      const j = i === glassSlot ? underGlass(whole.kind) : i
      if (isOverlay(j)) return
      // A second part in a material of its own is set up like a body, from the settings it keeps for itself.
      const second = !!worn && capSlots(whole).includes(j), o = second ? worn : whole, stock = second ? g.cap==='stock' : bodyStock
      const body = second || j === 0 || j === 4 || (j === 3 && !isDevice(o))
      const mapped = j===0 && g.atlas
      const glass = g.clear.includes(j)
      m.setTextureParameter('detail',mapped?g.detail:grain,sampler)
      m.setFloat4Parameter('finish', mapped ? [(o.bump||0)*.022,(g.atlas?.press||g.atlas?.reliefUnit)?1:(o.normalMap||0)*.01,
        glass?Number(masked):(o.spot||0)*.01,1] : [0,0,0,0])
      if(glass) {
        const opt=glassOptics(o)
        m.setFloat4Parameter('dielectric',[opt.ior,opt.reflect,opt.density*opt.thickness,opt.through])
      }
      const gloss = body ? o.gloss : j === 2 && o.kind === 'book' ? 0 : j === 7 || j === 10 ? 90 : j === steelSlot ? 72 : o.shine
      m.setFloatParameter('polish', gloss / 100)
      const fixed = { 6: ['#f6eedc', .38, .08], 7: ['#293745', .12, .52], 10: ['#0b0b0d', .16, 0], [steelSlot]: ['#c5c7c8', .3, .94] }[j]
      if (fixed) {
        const [color, rough, metal] = fixed, tint = new T.Color(color).toArray()
        g.surfaces[j] = { tint, rough, metal }
        m.setFloat3Parameter('tint', tint)
        m.setFloatParameter('rough', rough)
        m.setFloatParameter('metal', metal)
        return
      }
      if (j === baseSlot) {
        const tint = new T.Color(o.color)
        if (highlight?.o === o && highlight.index === 0) tint.lerp(new T.Color(tint.r + tint.g + tint.b > 1.5 ? '#737373' : '#e8e8e8'), .76)
        g.surfaces[j] = { tint: tint.toArray(), rough: .7, metal: 0, own: .3 }
        m.setFloat3Parameter('tint', g.surfaces[j].tint)
        m.setFloatParameter('rough', .7)
        m.setFloatParameter('metal', 0)
        return
      }
      if (j === strapSlot) {
        // The cloth of the Lanyard model.
        const tint = new T.Color(strapTone(o))
        if (highlight?.o === o && highlight.index === 3) tint.lerp(new T.Color(tint.r + tint.g + tint.b > 1.5 ? '#737373' : '#e8e8e8'), .76)
        g.surfaces[j] = { tint: tint.toArray(), rough: .67, metal: 0, coat: .23, coatRough: .67 * .66 }
        m.setFloat3Parameter('tint', g.surfaces[j].tint)
        m.setFloatParameter('rough', .67)
        m.setFloatParameter('metal', 0)
        return
      }
      if (o.kind === 'book' && j === 2) {
        g.surfaces[j]={tint:[.91,.875,.8],rough:.86,metal:0}
        m.setFloat3Parameter('tint',g.surfaces[j].tint)
        m.setFloatParameter('rough', 0.86)
        m.setFloatParameter('metal', 0)
        return
      }
      const part = second || j === 4 ? 0 : j === 3 ? (isDevice(o) ? 1 : 0) : j
      const tint = new T.Color([o.color, o.cap, o.ring][part])
      if (highlight?.o === whole && highlight.index === (second ? 1 : part)) tint.lerp(new T.Color(tint.r + tint.g + tint.b > 1.5 ? '#737373' : '#e8e8e8'), 0.76)
      if(glass) {
        g[second?'capColor':'glassColor']=tint.toArray()
        tint.lerp(new T.Color('#ffffff'),1-glassTintAmount(o).light)
      } else if(o.foil && part===0) tint.fromArray(foilTint(tint.toArray(),metalOf(o)/100))
      m.setFloat3Parameter('tint', tint.toArray())
      const spec=products[o.kind]
      if (spec?.cameraPlate && (j===2 || j===3 && !o.capLook)) {
        g.surfaces[j]={tint:tint.toArray(),rough:j===2 ? .18 : .53,metal:j===2 ? .45 : .37}
        m.setFloatParameter('metal', j===2 ? .45 : .37)
        m.setFloatParameter('rough', j===2 ? .18 : .53)
        return
      }
      const surface = {tint:tint.toArray(),rough:spec?.material==='fabric' && part ? .84 : [rough, 1 - o.shine / 115, 0.29][second ? 1 : part],glass}
      if(!glass) {
        surface.coat=surfaceCoat(o.kind,j,false)
        surface.coatRough=surface.rough*.66 // same modifier as assets/print.mat
      }
      // Opt-in lab, not a catalog migration. Never reuse the lit coat controls
      // on the subsurface shader; geometry, artwork tint and other slots stay intact.
      const recipe=body && !glass && (second||!printedCarrier(o)||j===0) && selectedShellFinish(o) ? shellLabRecipes[o.surfaceFinishId] : null
      const paperTooth=o.kind==='box'||o.kind==='book'||spec?.material==='paper'?(formats[o.kind] ? .008 : o.kind==='box' ? .075 : .15):0
      const independentCoat=globalThis.MOGUP_OPAQUE_COAT_V1===true
      if (recipe) {
        surface.rough=Number.isFinite(o.finishBasePct)?Math.max(.08,Math.min(1,o.finishBasePct/100)):recipe.roughness
        surface.coat=Number.isFinite(o.finishCoatPct)?Math.max(0,Math.min(1,o.finishCoatPct/100)):recipe.coat
        const rawOverride=Number.isFinite(o.finishCoatRoughPct)?o.finishCoatRoughPct/100:null
        const authored=Number.isFinite(rawOverride)?Math.max(.035,Math.min(1,rawOverride)):recipe.coatRough
        surface.coatRough=independentCoat?authored:surface.rough*.66
        if(liveFilm(o))surface.film=liveFilm(o)
        if(independentCoat)m.setFloatParameter('finishCoatRough',surface.coatRough)
        if(globalThis.MOGUP_ANGLE_COAT_V1)m.setFloat4Parameter('angleCoat',liveFilm(o) || [0,0,0,0])
        m.setFloatParameter('coat',surface.coat);m.setFloatParameter('tooth',recipe.grainWeight)
        g.shellLabSlots??=new Set();g.shellLabSlots.add(j)
      } else if(g.shellLabSlots?.delete(j)) {
        if(independentCoat)m.setFloatParameter('finishCoatRough',0)
        if(globalThis.MOGUP_ANGLE_COAT_V1)m.setFloat4Parameter('angleCoat',[0,0,0,0])
        m.setFloatParameter('coat',surface.coat??0);m.setFloatParameter('tooth',paperTooth)
      }
      // Coated paper modifies the lit surface only, never the label bitmap or
      // book's page-block/peripheral trim. Restore exactly the original tooth
      // on deselection; the cached material is intentionally not rebuilt.
      const paperCoating=body&&!glass&&(second||!printedCarrier(o)||j===0)?paperFinishRecipe(o):null
      if(paperCoating) {
        surface.rough=paperCoating.rough
        surface.coat=paperCoating.coat
        surface.coatRough=independentCoat?paperCoating.coatRough:paperCoating.rough*.66
        m.setFloatParameter('coat',surface.coat)
        if(independentCoat)m.setFloatParameter('finishCoatRough',surface.coatRough)
        m.setFloatParameter('tooth',paperCoating.tooth)
        if(second?g.cap==='fine':g.fine){
          const unit=finePaperUnit(o)
          m.setFloat2Parameter('repeatUV',[12*unit,1])
          m.setFloat2Parameter('fineSpan',finePaperSpan(o))
          surface.finePaperUnit=unit
        }
        m.setFloatParameter('polish',Math.max(0,1-paperCoating.rough))
        g.paperCoatingSlots??=new Set();g.paperCoatingSlots.add(j)
      } else if(g.paperCoatingSlots?.delete(j) && !recipe) {
        m.setFloatParameter('coat',surface.coat??0)
        if(independentCoat)m.setFloatParameter('finishCoatRough',0)
        m.setFloatParameter('tooth',paperTooth)
      }
      if(g.molded.includes(j)){
        const glow=o.polyGlow?1+(roundGlow[o.kind]||0):0, wall=(paperStack(o)?.mm??(polymerThickness(o.kind,j)||foreignWall))*Math.max(.01,ownScale(o))
        m.setFloatParameter('glow',glow)
        const safe=(x,defaults)=>Number.isFinite(x)?Math.max(0,Math.min(1,x/100)):defaults
        m.setFloat4Parameter('polymer',[safe(o.polyScatter,.74),safe(o.polyTransmit,.44),wall,Math.max(.08,safe(o.polyRough,.3))])
        // The render walks light through the real solid: the same path in scene units, the thickness comes from the model.
        surface.polymer={scatter:safe(o.polyScatter,.74),path:(.3+25.95*safe(o.polyTransmit,.44))*modelScale(o.kind)*o.scale,rough:Math.max(.08,safe(o.polyRough,.3)),...(o.polyGlow&&{glow,thin:Math.exp(-wall/(.3+25.95*safe(o.polyTransmit,.44)))})}
      }
      const manufactured=body&&stock&&(second||!printedCarrier(o)||j===0)?catalogRecipe(o):null
      if(manufactured){
        const a=catalogValues(o,manufactured)
        surface.rough=a.rough;surface.coat=manufactured.coat;surface.coatRough=manufactured.coatRough
        if(manufactured.holo)surface.holo=a.profile
        m.setFloatParameter('coat',surface.coat);m.setFloatParameter('finishCoatRough',surface.coatRough)
        m.setFloat4Parameter('stockProfile',a.profile)
      }
      // Native trim slots are geometry roles, not one material for every object. Retain user tints.
      let roleMetal=null
      if(o.physicalParts===1&&spec && (j===1||j===2)){
        if(spec.shape==='book'&&j===2) {roleMetal=0;surface.rough=.86}
        else if((spec.binding==='wire'||spec.staple)&&j===1) roleMetal=.90
        else if(['folder','box'].includes(spec.shape) && !(j===1&&o.capLook)){roleMetal=0;surface.rough=j===2?.8:Math.max(.5,1-o.shine/130)
          // A cover turned to the light glares, so the pockets of a folded folder are matte. Gloss still changes them.
          if(isFolder(o)&&folded(o)!==null) surface.rough=Math.max(.8,1-o.shine/500)}
        else if(spec.shape==='badge'&&j===2){roleMetal=0;surface.rough=.54}
      }
      // An object built from pieces is of one material, the pieces differ only in color.
      if(spec?.pieces && (j===1&&!o.capLook||j===2)){roleMetal=o.metal/100;surface.rough=rough}
      // A powder-coated frame is paint over metal, so it shows the color it was given. A little metal keeps the editor as dark as Cycles.
      if(spec?.paintedFrame && j===2){roleMetal=.1;surface.rough=.5}
      // Gray keys of a laptop are matte: a bright glare hides their labels.
      if(j===2 && spec?.device==='laptop' && spec.detailColor){roleMetal=0;surface.rough=.6}
      // The sheet of an envelope is paper, like its body.
      if(j===2 && openingOf(o)?.sheet){roleMetal=0;surface.rough=rough}
      const painted=(j===0||j===4&&metalSleeps(o))&&!surface.film&&!stock&&!polymer&&globalThis.MOGUP_ANGLE_COAT_V1&&inkOnMetal(o)
      if(painted)surface.film=[0,420,0,2]
      if(painted||g.painted?.[j]){if(!surface.film||painted)m.setFloat4Parameter('angleCoat',surface.film||[0,0,0,0]);(g.painted??={})[j]=painted}
      g.surfaces[j]=surface
      m.setFloatParameter('rough', surface.rough)
      if (glass) return
      if(clothOn(o) || spec?.material==='fabric' && !o.anyFinish) surface.cloth=true
      surface.metal = part===1 ? capMetal(o,j) : part ? (spec?.material==='fabric' ? 0 : .88) : (j===0 ? metalOf(o) : o.metal) / 100
      if(roleMetal!==null && part!==1 && !second)surface.metal=roleMetal
      if(paperCoating)surface.metal=0
      if(recipe)surface.metal=recipe.metal
      if(manufactured)surface.metal=catalogValues(o,manufactured).metal
      m.setFloatParameter('metal',surface.metal)
    })
    if (g.mats[glassSlot]) g.surfaces[glassSlot] = {...g.surfaces[underGlass(o.kind)]}
  }
  // Use the nearest facing screen as a rectangular occluder in the receiver's UV space.
  function screenShadow(model, f) {
    const mat = model.gpu.mats[0]
    const [, w, h, d] = formats[model.name]
    const surface = model.lid || model
    const mid = model.lid ? model.children[0].position.y : h / 2
    const centre = surface.localToWorld(new T.Vector3(0, mid, d / 2))
    let nearest = 1.5,
      shade = [0, 0]
    for (const other of models) {
      // The film of a bag lets the light through to what is inside or behind it.
      if (other === model || !formats[other.name] || ['sliderBag','zipBag'].includes(products[other.name]?.style)) continue
      const [, ow, oh] = formats[other.name]
      const target = other.lid || other
      const otherMid = other.lid ? other.children[0].position.y : oh / 2
      const offset = target.worldToLocal(centre.clone())
      const gap = -offset.z * other.scale.x
      if (
        gap <= 0 ||
        gap >= nearest ||
        Math.abs(offset.x) > ow * 1.2 ||
        Math.abs(offset.y - otherMid) > oh * 1.2
      )
        continue
      const point = (u, v) =>
        target.worldToLocal(surface.localToWorld(new T.Vector3((u - 0.5) * w, mid + (.5 - v) * h, d / 2)))
      const origin = point(0, 0),
        right = point(1, 0).sub(origin),
        down = point(0, 1).sub(origin)
      mat.setFloat3Parameter('cardU', [(right.x * 2) / ow, (down.x * 2) / ow, (origin.x * 2) / ow])
      mat.setFloat3Parameter('cardV', [(right.y * 2) / oh, (down.y * 2) / oh, ((origin.y - otherMid) * 2) / oh])
      nearest = gap
      // Sheets that touch leave a thin line, not a band across half of the lower one: the blur grows with the gap.
      const reach = plusDarker(f) ? Math.min(.35, gap * 3) : .35
      shade = [0.86 * (1 - gap / 1.5), (plusDarker(f) ? .012 : .03) + ((reach + gap * 0.8) * shadowSoftness(f)) / 65]
    }
    mat.setFloat2Parameter('occlusion', shade)
  }
  // Local-space triangles are shared across identical models. Camera motion
  // never rebuilds this tree. Moving an object only changes its pose row.
  let rayTree, rayPoses, rayInk, treeKey, poseKey, inkKey, roots
  const atlasWidth=1024, atlasHeight=512, maxInstances=32
  function rayTexture(w,h) {
    return F.Texture.Builder().width(w).height(h).levels(1).sampler(F.Texture$Sampler.SAMPLER_2D)
      .format(F.Texture$InternalFormat.RGBA32F).build(engine)
  }
  function uploadRays(texture,data) {
    texture.setImage(engine,0,F.PixelBuffer(new Uint8Array(data.buffer),F.PixelDataFormat.RGBA,F.PixelDataType.FLOAT))
  }
  function buildTree(data,start,model,patch) {
    const tris=[]
    for(const child of patch ? [patch] : model.children) {
      if(child.material?.slot===9 || (model.userData.strap && child.material?.slot===5))continue
      const g=patch?.geo || child.geometry, indices=patch?.indices || g.index?.array
      const coords=patch ? g.attributes.position.array : g.attributes.position.clone().applyMatrix4(child.matrix).array
      const groups=Array.isArray(child.material)?g.groups:[{start:0,count:indices?.length??coords.length/3}]
      for(const group of groups) {
        const mat=group.materialIndex==null?child.material:child.material[group.materialIndex]
        const uv=patch?.uvs || g.attributes.uv?.array
        const slot=patch ? 0 : mat.slot<4 && (mat.slot || uv) ? mat.slot : 3
        // Pack each pair of 12-bit coordinates in the spare float of its vertex.
        const pack=n=>slot ? -slot : Math.round(bound(uv[2*n],0,1)*4095)+4096*Math.round(bound(1-uv[2*n+1],0,1)*4095)
        for(let j=group.start;j<group.start+group.count;j+=3) {
          const a=(indices?indices[j]:j)*3, b=(indices?indices[j+1]:j+1)*3, c=(indices?indices[j+2]:j+2)*3
          const bounds=[]
          for(let d=0;d<3;d++) {
            bounds[d]=Math.min(coords[a+d],coords[b+d],coords[c+d])
            bounds[d+3]=Math.max(coords[a+d],coords[b+d],coords[c+d])
          }
          tris.push({coords,a,b,c,bounds,uv:[pack(a/3),pack(b/3),pack(c/3)]})
        }
      }
    }
    let k=start
    function split(list) {
      const node=k
      k+=2
      const box=[Infinity,Infinity,Infinity,-Infinity,-Infinity,-Infinity]
      for(const {bounds:b} of list) for(let i=0;i<3;i++) {
        box[i]=Math.min(box[i],b[i])
        box[i+3]=Math.max(box[i+3],b[i+3])
      }
      const leaf=list.length<=5
      data.set([box[0]-.0001,box[1]-.0001,box[2]-.0001,0,
        box[3]+.0001,box[4]+.0001,box[5]+.0001,leaf?list.length:0],4*node)
      if(leaf) {
        for(const {coords:v,a,b,c,uv} of list) {
          for(let i=0;i<3;i++) {
            data[4*k+i]=v[a+i]
            data[4*k+4+i]=v[b+i]-v[a+i]
            data[4*k+8+i]=v[c+i]-v[a+i]
          }
          data[4*k+3]=uv[0]
          data[4*k+7]=uv[1]
          data[4*k+11]=uv[2]
          k+=3
        }
      } else {
        let axis=0
        for(const d of [1,2]) if(box[d+3]-box[d]>box[axis+3]-box[axis]) axis=d
        list.sort(({bounds:a},{bounds:b})=>(a[axis]+a[axis+3])-(b[axis]+b[axis+3]))
        const mid=list.length>>1
        split(list.slice(0,mid))
        split(list.slice(mid))
      }
      data[4*node+3]=k
    }
    split(tris)
    // Replace the rightmost escape links with a sentinel for this model.
    for(let n=start;n<k;n+=2+3*data[n*4+7]) if(data[n*4+3]===k) data[n*4+3]=-1
    return k
  }
  function tracePreview(floor) {
    const instances=models.slice(0,maxInstances)
    // Projected prints have their own UVs and geometry. Fill spare slots after
    // the solid objects so transparent pixels can keep the underlying hit.
    const patches=[]
    for(const model of models) {
      for(const patch of model.gpu.decals.values()) {
        if(instances.length===maxInstances) break
        patches[instances.length]=patch
        instances.push(model)
      }
    }
    const keys=instances.map((m,i)=>[m.name,m.item.lidAngle,m.userData.strap,m.gpu.paper?.pose,patches[i]?.signature].join(':'))
    const stamp=keys.join('/')
    if(stamp!==treeKey) {
      rayTree ??= rayTexture(atlasWidth,atlasHeight)
      rayPoses ??= rayTexture(8,maxInstances)
      rayInk ??= labelTexture(1024,1024)
      const data=new Float32Array(atlasWidth*atlasHeight*4)
      let offset=0
      const unique=new Map()
      roots=instances.map((model,i)=>{
        if(unique.has(keys[i])) return unique.get(keys[i])
        const count=patches[i] ? patches[i].indices.length/3 :
          model.children.reduce((n,c)=>n+(c.geometry.index?.count??c.geometry.attributes.position.count)/3,0)
        // Bound GPU memory on very large imports. Primary surfaces always render.
        if(!count || offset+count*5+2>data.length/4) return -1
        unique.set(keys[i],offset)
        offset=buildTree(data,offset,model,patches[i])
        return unique.get(keys[i])
      })
      uploadRays(rayTree,data)
      treeKey=stamp
      poseKey=null
    }
    const ink=instances.map((m,i)=>m.name+(patches[i]?.stamp ?? m.gpu.stamp)).join('/')
    if(ink!==inkKey) {
      const atlas=surface(1024,1024)
      // Spend the same atlas budget on larger reflected labels in small scenes.
      const columns=instances.length<=2 ? 1 : instances.length<=8 ? 2 : 4
      const w=1024/columns, h=w/2
      instances.forEach((m,i)=>atlas.drawImage(patches[i]?.canvas || print(m.item,columns>1).canvas,
        i%columns*w,Math.floor(i/columns)*h,w,h))
      uploadLabel(rayInk,atlas)
      inkKey=ink
    }
    const pose=instances.map(m=>[m.matrixWorld.elements,m.item.color,m.item.cap,m.item.ring,m.item.glass]).join('/')
    if(pose!==poseKey) {
      const data=new Float32Array(32*maxInstances)
      instances.forEach((m,i)=>{
        const inv=m.matrixWorld.clone().invert().elements
        for(let j=0;j<3;j++) data.set([inv[j],inv[j+4],inv[j+8],inv[j+12]],i*32+j*4)
        data[i*32+12]=roots[i]
        data[i*32+13]=patches[i] ? 1 : 0
        for(let j=0;j<4;j++) {
          const surface=m.gpu.surfaces[j]
          data.set([...(surface?.tint||m.gpu.surfaces[0].tint),surface?.glass ? .23 : 1],i*32+16+j*4)
        }
      })
      uploadRays(rayPoses,data)
      poseKey=pose
    }
    const key=instances.length+(floor?100:0)
    for(const {gpu} of models) {
      if(gpu.traceKey===key) continue
      gpu.traceKey=key
      gpu.mats.forEach((m,j)=>{
        if(isOverlay(j)) return
        m.setTextureParameter('rayTree',rayTree,depthSampler)
        m.setTextureParameter('rayPoses',rayPoses,depthSampler)
        m.setTextureParameter('rayInk',rayInk,sampler)
        m.setFloat2Parameter('trace',[instances.length,floor?1:0])
      })
    }
  }
  // Soft reflections only need the apparent size and colour of two neighbours.
  // Cache these in world space across camera moves and preview mesh swaps.
  let softStamp, softPairs
  function softReflections(f, enabled) {
    const stamp = enabled && [activeLight, ...models.map(m => [
      m.name, m.matrixWorld.elements, m.item.color, m.item.glass, m.item.lidAngle, m.gpu.paper?.pose, ...(m.userData.strap ? ['strap'] : []),
    ])].join('/')
    if (stamp && stamp !== softStamp) {
      const light = lightPreset(f)
      const ambient = light.ambient / lighting.studio.ambient * (f.iblPower ?? 100) / 100
      const key = light.key / lighting.studio.key * sceneKeyPower(f)
      const power = .24 * (ambient + key)
      const objects = models.map(m => {
        const {center, halfExtent:[x,y,z]} = meshBounds(m)
        const radius = Math.max(.01, Math.hypot(x, z) * .7)
        const paint = new T.Color(m.item.color).multiplyScalar(power * (m.item.glass ? .2 : 1))
        return {center:new T.Vector3(...center), shape:[...center, radius],
          paint:[...paint.toArray(), radius / Math.max(.1,y)]}
      })
      softPairs = objects.map(self => {
        let a, b, first = Infinity, second = Infinity
        for (const other of objects) {
          if (other === self) continue
          const score = self.center.distanceToSquared(other.center) / other.shape[3] ** 2
          if (score < first) {
            b = a
            second = first
            a = other
            first = score
          } else if (score < second) {
            b = other
            second = score
          }
        }
        return [a,b]
      })
      softStamp = stamp
    }
    models.forEach(({gpu}, i) => {
      const pair = stamp ? softPairs[i] : undefined
      if (gpu.softPair === pair) return
      for (const [slot,mat] of gpu.mats.entries()) {
        if (!mat || isOverlay(slot)) continue
        mat.setFloat4Parameter('shapeA', pair?.[0]?.shape || [0,0,0,0])
        mat.setFloat4Parameter('shapeB', pair?.[1]?.shape || [0,0,0,0])
        if (pair?.[0]) mat.setFloat4Parameter('paintA', pair[0].paint)
        if (pair?.[1]) mat.setFloat4Parameter('paintB', pair[1].paint)
      }
      gpu.softPair = pair
    })
  }
  // The same opaque scene viewed from the product, never from the orbit camera.
  // Bound the cache for large layouts. Other objects keep the studio IBL.
  function probeCamera() {
    const size = 128, point = F.RenderTarget$AttachmentPoint, face = F.Texture$CubemapFace
    const usage = F.Texture$Usage, fmt = F.Texture$InternalFormat
    const depth = F.Texture.Builder().width(size).height(size).format(fmt.DEPTH24)
      .sampler(F.Texture$Sampler.SAMPLER_2D).usage(usage.DEPTH_ATTACHMENT.value).build(engine)
    const cam = engine.createCamera(makeEntity()), pass = engine.createView()
    cam.setExposure(renderColorContract.aperture,renderColorContract.shutter,renderColorContract.iso)
    cam.setProjectionFov(90, 1, .025, 80, F.Camera$Fov.VERTICAL)
    pass.setScene(scene)
    pass.setCamera(cam)
    pass.setVisibleLayers(0xff, 1)
    pass.setPostProcessingEnabled(false)
    pass.setViewport([0,0,size,size])
    const sides = [
      [face.POSITIVE_X,[1,0,0],[0,-1,0]], [face.NEGATIVE_X,[-1,0,0],[0,-1,0]],
      [face.POSITIVE_Y,[0,1,0],[0,0,1]], [face.NEGATIVE_Y,[0,-1,0],[0,0,-1]],
      [face.POSITIVE_Z,[0,0,1],[0,-1,0]], [face.NEGATIVE_Z,[0,0,-1],[0,-1,0]],
    ]
    function create() {
      const image = F.Texture.Builder().width(size).height(size).levels(0xff)
        .sampler(F.Texture$Sampler.SAMPLER_CUBEMAP).format(fmt.RGBA8)
        .usage(usage.COLOR_ATTACHMENT.value | usage.SAMPLEABLE.value).build(engine)
      const targets = sides.map(([side]) => F.RenderTarget.Builder()
        .texture(point.COLOR0,image).face(point.COLOR0,side).texture(point.DEPTH,depth).build(engine))
      return {image,targets}
    }
    const slots = []
    return (m,i) => {
      const slot = slots[i] ??= create()
      const center = new T.Box3().setFromObject(m).getCenter(new T.Vector3()).toArray()
      const hidden = [m.gpu.entity,...Array.from(m.gpu.decals.values(), d=>d.entity)]
      if (m.lid) hidden.push(m.gpu.lid)
      for (const e of [m.gpu.clearCap,m.gpu.clearLid]) if (e) hidden.push(e)
      for (const e of hidden) scene.remove(e)
      try {
        sides.forEach(([,dir,up],j) => {
          cam.lookAt(center, center.map((v,k)=>v+dir[k]), up)
          pass.setRenderTarget(slot.targets[j])
          renderer.renderStandaloneView(pass)
        })
        slot.image.generateMipmaps(engine)
      } finally {
        for (const e of hidden) scene.addEntity(e)
      }
      return {image:slot.image,center}
    }
  }
  let captureProbe, probeStamp, probes = []
  // The softbox of a metal box or pouch hangs around the thing itself, so it slides across a face as the light of a room does.
  function foilPlace(m) {
    const slots=m.item.foil ? [0,3,4].filter(j=>m.gpu.mats[j] && m.gpu.surfaces?.[j]?.metal>0) : []
    if(!slots.length) return null
    const g=m.gpu, {tint,metal,rough}=g.surfaces[slots[0]], key=slots.join()+m.matrixWorld.elements.join(), look=[...tint,metal,rough].join()
    if(g.foilLook!==look){
      g.foilCube??=F.Texture.Builder().width(32).height(32).levels(6).sampler(F.Texture$Sampler.SAMPLER_CUBEMAP).format(F.Texture$InternalFormat.RGBA16F).build(engine)
      foilCubeLevels(tint,metal,rough,foilFlat(m.item)).forEach((data,n)=>g.foilCube.setImageCube(engine,n,F.PixelBuffer(data,F.PixelDataFormat.RGBA,F.PixelDataType.FLOAT)))
      g.foilLook=look
    }
    if(g.foil?.key!==key) g.foil={key,slots,center:new T.Box3().setFromObject(m).getCenter(new T.Vector3()).toArray()}
    return m.gpu.foil
  }
  function localLight(f, preview, reflectionPass) {
    const enabled = f.localMirrors !== false && f.optics !== false && !reflectionPass && models.length > 1 && !models.some(m => m.item.proofInk)
    softReflections(f, enabled && !f.optics)
    const active = enabled && f.optics
    const opaque = active ? models.filter(m => !m.gpu.glass).length : 0
    const targets = active ? models.filter(m => !formats[m.name] && opaque > (m.gpu.glass ? 0 : 1))
      .sort((a,b) => (b.item.metal + b.item.gloss) - (a.item.metal + a.item.gloss)).slice(0,4) : []
    const stamp = targets.length && JSON.stringify([activeLight, models.map(({name, matrixWorld, gpu, item}) => [
      name, matrixWorld.elements, gpu.finish, gpu.stamp, gpu.stickers, item.glass, item.lidAngle,
      gpu.paper?.pose, Array.from(gpu.decals.values(), d => d.stamp),
    ])])
    function bind(m, probe) {
      // Probe level zero exactly preserves historical roughness. Increasing this
      // angular footprint touches only the captured neighbour, not ink or studio IBL.
      const blur=probe ? Math.min(1,Math.max(0,(f.probeBlur??0)/100))*4 : 0
      const foil=foilPlace(m)
      if (m.gpu.probe === probe && m.gpu.probeBlur===blur && m.gpu.foilBound===foil) return
      m.gpu.probeBlur=blur
      m.gpu.foilBound=foil
      for (const [slot,mat] of m.gpu.mats.entries()) {
        if (!mat || isOverlay(slot)) continue
        const own=foil?.slots.includes(slot)
        mat.setTextureParameter('neighbours',own ? m.gpu.foilCube : probe?.image || fallbackCube, sampler)
        mat.setFloat4Parameter('probe',own ? [...foil.center,1] : probe ? [...probe.center,1+blur] : [0,0,0,0])
      }
      m.gpu.probe = probe
    }
    if (!preview && stamp && probeStamp !== stamp) {
      captureProbe ??= probeCamera()
      for (const m of models) bind(m, undefined)
      probes = targets.map(captureProbe)
      probeStamp = stamp
    }
    for (const m of models) bind(m, stamp && stamp === probeStamp ? probes[targets.indexOf(m)] : undefined)
  }
  // Capture opaque geometry, then the far glass when two shells overlap.
  const depthSampler = new F.TextureSampler(F.MinFilter.NEAREST, F.MagFilter.NEAREST, F.WrapMode.CLAMP_TO_EDGE)
  function transmissionView(size, layers=1) {
    const usage = F.Texture$Usage, point = F.RenderTarget$AttachmentPoint
    const format = F.Texture$InternalFormat
    const image = F.Texture.Builder().width(size).height(size).levels(0xff)
      .sampler(F.Texture$Sampler.SAMPLER_2D).format(format.RGBA8)
      .usage(usage.COLOR_ATTACHMENT.value | usage.SAMPLEABLE.value).build(engine)
    const depth = F.Texture.Builder().width(size).height(size)
      .sampler(F.Texture$Sampler.SAMPLER_2D).format(format.DEPTH24)
      .usage(usage.DEPTH_ATTACHMENT.value | usage.SAMPLEABLE.value).build(engine)
    const target = F.RenderTarget.Builder().texture(point.COLOR0, image).texture(point.DEPTH, depth).build(engine)
    const pass = engine.createView()
    pass.setScene(scene)
    pass.setCamera(eye)
    pass.setVisibleLayers(0xff, layers)
    pass.setPostProcessingEnabled(false)
    pass.setViewport([0,0,size,size])
    pass.setRenderTarget(target)
    return f => {
      // Use a full-frame buffer even when drawing a single export tile.
      const v = camera.view
      const tiled = v.width !== v.fullWidth || v.height !== v.fullHeight
      // Only the first padded tile extends beyond both top and left edges.
      if (!tiled || (v.offsetX + f.px*v.fullWidth < 0 && v.offsetY + f.py*v.fullHeight < 0)) {
        if (tiled) {
          const full = camera.clone()
          full.setViewOffset(v.fullWidth, v.fullHeight, -f.px*v.fullWidth, -f.py*v.fullHeight, v.fullWidth, v.fullHeight)
          eye.setCustomProjection(full.projectionMatrix.elements, full.near, full.far)
        }
        renderer.renderStandaloneView(pass)
        image.generateMipmaps(engine)
        if (tiled) eye.setCustomProjection(camera.projectionMatrix.elements, camera.near, camera.far)
      }
      return {image, depth}
    }
  }
  const behindGlass = new Map()
  // How much of the frame height the radius of a vessel takes: its liquid blurs in proportion.
  function frameRadius(obj,radius) {
    const v=camera.view, z=-obj.position.clone().applyMatrix4(camera.matrixWorldInverse).z
    return radius*camera.projectionMatrix.elements[5]*(v?.enabled ? v.height/v.fullHeight : 1)/Math.max(.1,2*camera.span(z))
  }
  let plate, plateStamp
  function transmit(f, enabled, preview, cutout) {
    const glass = models.filter(m => m.gpu.clear.length)
    const transmitLight = enabled && camera.view?.enabled && !models.some(m => m.item.proofInk)
      && glass.some(({item,gpu}) => gpu.cap==='glass' || item.refraction !== 0 || item.glassBlur > 0 || glassStudioHaze(item)>0)
    const v = camera.view
    const photo = transmitLight && f.mode !== 'studio' && f.bg != null
    const size = preview ? 512 : 1024
    let sceneBuffer
    if (transmitLight && (models.length>glass.length || glass.some(m=>m.gpu.opticalParts||!m.gpu.glass))) {
      if (!behindGlass.has(size)) behindGlass.set(size, transmissionView(size,17))
      sceneBuffer = behindGlass.get(size)(f)
    }
    // A photo is composited outside Filament. Upload it only on a background
    // change and keep the crop aligned across overlapped export tiles.
    if (photo) {
      const stamp = JSON.stringify([f.bg, f.blur, v.fullWidth / v.fullHeight])
      if (stamp !== plateStamp) {
        const ctx = surface(1024, 1024)
        ctx.scale(1024 / v.fullWidth, 1024 / v.fullHeight)
        paintBackdrop(ctx, v.fullWidth, v.fullHeight, f)
        plate ??= labelTexture(1024, 1024)
        uploadLabel(plate, ctx)
        plateStamp = stamp
      }
    }
    const crop = transmitLight ? [v.offsetX / v.fullWidth + f.px, v.offsetY / v.fullHeight + f.py,
      v.width / v.fullWidth, v.height / v.fullHeight] : [0,0,1,1]
    const bg = flatBackdrop(f, cutout)
    // Back-to-front captures include opaque objects and the more distant
    // shells. Limit extra full-frame buffers to three per resolution.
    const layered=transmitLight && glass.length>1
    if(layered) {
      const depth=m=>new T.Box3().setFromObject(m).getCenter(new T.Vector3()).applyMatrix4(camera.matrixWorldInverse).z
      const z=new Map(glass.map(m=>[m,depth(m)]))
      glass.sort((a,b)=>z.get(a)-z.get(b))
    }
    for (const [i,obj] of glass.entries()) {
      const {gpu}=obj
      if(layered && i>0 && i>=glass.length-3) {
        const key=size+':'+(glass.length-i)
        if(!behindGlass.has(key)) behindGlass.set(key,transmissionView(size,9))
        const hidden=glass.slice(i).flatMap(({gpu:g})=>[
          ...(g.glass ? [g.entity,...(g.lid ? [g.lid] : [])] : []),...[g.clearCap,g.clearLid].filter(Boolean),...Array.from(g.decals.values(),d=>d.entity)])
        for(const e of hidden)scene.remove(e)
        try {
          sceneBuffer=behindGlass.get(key)(f)
        } finally {
          for(const e of hidden)scene.addEntity(e)
        }
      }
      const parts=[]
      if(gpu.glass) parts.push([obj.item,gpu.clear.filter(j=>gpu.cap!=='glass'||!gpu.capPart.includes(j)),gpu.glassColor])
      if(gpu.cap==='glass') parts.push([capItem(obj.item),gpu.capPart.filter(j=>gpu.clear.includes(j)),gpu.capColor])
      for (const [item,slots,color] of parts) {
      const distance = sceneBuffer || photo ? (item.refraction ?? 60) * .011 * item.scale * (item.kind==='bottle' ? 1.65 : 1) : 0
      const spec=vialFinishes[item.kind] ? vessel(item) : products[item.kind]
      const turned=!item.capPart && spec?.profile && spec.wall && ['bottle','cup'].includes(spec.shape), fresh=sceneTone(f)==='PBR_NEUTRAL', open=turned && openGlass(spec,fresh)
      const unit=turned ? productScale(spec) : 1
      const radius=turned ? Math.max(...spec.profile.map(p=>p[0]))*unit : .83
      // Without its lid the glass goes on up to the rim of the neck. With the lid back on it is the closed bottle again.
      const lidless=folded(item)>0 ? foldOf(obj) : null
      const height=lidless?.rest.top ?? (turned ? spec.profile.at(-1)[1]*unit : 3.14)
      const wall=turned ? spec.wall*unit : .062
      const base=turned ? spec.base*unit : .14
      const shell=turned || item.kind==='bottle' && !item.capPart
      const axis=new T.Vector3(0,1,0).applyQuaternion(obj.quaternion)
      const {stain,film}=glassStain(item,color,wall*item.scale)
      const optics=glassOptics(item), refract=Math.min(1.6,optics.thickness)
      const pool=turned && liquidPool(item,spec,obj)
      // The scene changes resolution during orbit, the photo stays at 1024.
      const blur = sceneBuffer || photo ? optics.blur ** 2 / 16 : 0
      for (const m of slots.map(j=>gpu.mats[j])) {
        m.setTextureParameter('behind', sceneBuffer?.image || grain, sampler)
        m.setTextureParameter('sceneDepth', sceneBuffer?.depth || grain, depthSampler)
        m.setTextureParameter('plate', photo ? plate : grain, sampler)
        setRadiance(m)
        const clearLining=m===gpu.mats[3] && !item.capPart && frostMask(item)
        m.setFloatParameter('haze', glassStudioHaze(item,clearLining))
        // 1 is an open glass, 2 a jar with a shoulder, -1 a bottle with a strainer inside, -2 one with a dropper.
        // An older project keeps the picture it always had.
        m.setFloatParameter('mouth', open ? wideJar(spec) ? 2 : 1 : turned && fresh ? spec.strainer ? -1 : spec.dropper ? -2 : 0 : 0)
        m.setFloat4Parameter('liquid',pool ? [pool.level,1,.032*frameRadius(obj,radius*item.scale),(item.liquidDispersion??0)*.0006] : [0,0,0,0])
        m.setFloat4Parameter('liquidStain',pool ? [...pool.stain,pool.radius] : [0,0,0,0])
        m.setFloat3Parameter('straw',pool && spec.dropper && folded(item)===null ? [spec.dropper.tube[0]*unit*item.scale,spec.dropper.tube[1]*unit*item.height,spec.dropper.tube[2]*unit*item.height] : [0,0,0])
        // Seen from above, the far wall and the floor of an open glass must not cover its near wall.
        m.setDepthWrite(!!open && transmitLight)
        m.setFloatParameter('light', (f.iblPower ?? 100) / 100)
        // The neck that shows without its lid is narrower than the body: count its own wall, or pale glass looks solid there.
        const bareNeck=m===gpu.mats[3] && lidless && lids[item.kind]?.neck
        m.setFloat4Parameter('stain',bareNeck ? [...stain.slice(0,3),Math.max(stain[3],.05)] : stain)
        m.setFloat3Parameter('film',film)
        m.setFloat4Parameter('shell',[...obj.position.toArray(),shell?radius*item.scale:0])
        m.setFloat4Parameter('shellAxis',[...axis.toArray(),height*item.height])
        m.setFloat4Parameter('section',[wall*item.scale,base*item.height,refract,transmitLight ? 1 : !enabled && !item.proofInk ? -1:0])
        m.setFloat4Parameter('optics', [...bg, distance])
        m.setFloat2Parameter('glassBlur', clearLining ? [0,0] : [blur * size, blur * 1024])
        m.setFloat3Parameter('sources', [sceneBuffer ? 1 : 0, photo ? 1 : 0, sceneTone(f)==='PBR_NEUTRAL' ? 1 : 0])
        m.setFloat4Parameter('crop', layered ? [0,0,1,1] : crop)
      }
      if (open && gpu.wet) {
        // The outer wall hides the inner one and writes depth. Drawn first, it saves tracing the liquid twice.
        const rm=engine.getRenderableManager(), inst=rm.getInstance(gpu.entity)
        for(const i of gpu.innerWalls) rm.setBlendOrderAt(inst,i,transmitLight && item.liquid ? 2 : 0)
        inst.delete()
      }
      }
    }
    if(layered)for(const {gpu} of glass)for(const j of gpu.clear)gpu.mats[j].setFloat4Parameter('crop',crop)
  }
  // Render exact geometric coverage into the floor projection. Illumination,
  // penumbra and glass transmittance are applied separately in the floor pass.
  function createFloor(size) {
    const contactSize=Math.max(1,Math.floor(size/2))
    const usage=F.Texture$Usage, point=F.RenderTarget$AttachmentPoint, format=F.Texture$InternalFormat
    function texture(n,type,flags,levels) {
      return F.Texture.Builder().width(n).height(n).levels(levels)
        .sampler(F.Texture$Sampler.SAMPLER_2D).format(type).usage(flags).build(engine)
    }
    coverageMaterial??=engine.createMaterial(unpack(floorCasterData))
    function casters(m) {
      const g=m.gpu
      if(g.floorParts)return g.floorParts
      // A metal part of a thing of another material, such as a carabiner, does not cast the color of that thing.
      const coat=g.floorCoat=coverageMaterial.createInstance(), metal=g.floorMetal=coverageMaterial.createInstance()
      const bare=slot=>!isDevice(m.item) && g.surfaces?.[slot]?.metal>.5 && !(g.surfaces[0]?.metal>.5)
      const {vb,ib,bounds,groups}=g.floorGeometry
      function part(lid){
        const ranges=groups.filter(q=>!!q[3]===lid && q[2]!==5 && q[2]<8)
        if(!ranges.length)return
        const ent=makeEntity(),b=F.RenderableManager.Builder(ranges.length)
          .layerMask(0xff,g.glass?64:32).castShadows(false).receiveShadows(false).boundingBox(bounds).culling(false)
        ranges.forEach(([offset,count,slot],i)=>b.geometryOffset(i,F.RenderableManager$PrimitiveType.TRIANGLES,vb,ib,offset,count).material(i,bare(slot)?metal:coat))
        b.build(engine,ent)
        return [ent,lid?m.lid:m]
      }
      return g.floorParts=[part(false),part(true)].filter(Boolean)
    }
    // The depth keeps the lowest surface on each ray of light. Both maps share it.
    const nearest = texture(size, format.DEPTH16, usage.DEPTH_ATTACHMENT.value, 1)
    function shadowMap() {
      const map = texture(size, format.RGBA8, usage.COLOR_ATTACHMENT.value | usage.SAMPLEABLE.value, 0xff)
      const target = F.RenderTarget.Builder().texture(point.COLOR0, map).texture(point.DEPTH, nearest).build(engine)
      return {map, target}
    }
    const all = shadowMap()
    let solid
    const support = surface(contactSize, contactSize)
    const base = texture(contactSize, format.RGBA8, usage.DEFAULT.value, 0xff)
    const lightEye = engine.createCamera(makeEntity())
    function planeView(eye, layers) {
      const v = engine.createView()
      v.setScene(scene)
      v.setCamera(eye)
      v.setVisibleLayers(0xff, layers)
      v.setPostProcessingEnabled(false)
      return v
    }
    const capture = planeView(lightEye, 32), display = planeView(eye, 4)
    capture.setViewport([0, 0, size, size])
    display.setBlendMode(F.View$BlendMode.TRANSLUCENT)
    const {vb, ib} = meshBuffers([-1,0,-1, 1,0,-1, 1,0,1, -1,0,1],
      Array(4).fill([0,1,0]).flat(), [0,0, 1,0, 1,1, 0,1], [0,2,1, 0,3,2])
    function plane(data, layer) {
      const entity = makeEntity()
      const mat = engine.createMaterial(unpack(data)).createInstance()
      F.RenderableManager.Builder(1)
        .geometryOffset(0, F.RenderableManager$PrimitiveType.TRIANGLES, vb, ib, 0, 6)
        .material(0, mat).castShadows(false).receiveShadows(layer === 2).culling(false)
        .layerMask(0xff, layer).boundingBox({center:[0,0,0], halfExtent:[1,.001,1]}).build(engine, entity)
      scene.addEntity(entity)
      return {entity, mat}
    }
    const floor = plane(floorData, 4)
    scene.remove(floor.entity)
    const filter = new F.TextureSampler(F.MinFilter.LINEAR_MIPMAP_LINEAR, F.MagFilter.LINEAR, F.WrapMode.CLAMP_TO_EDGE)
    floor.mat.setTextureParameter('visibility', all.map, filter)
    floor.mat.setTextureParameter('solid', all.map, filter)
    floor.mat.setTextureParameter('support', base, filter)
    const ortho = new T.Group()
    let stamp,pixels,tall,geometryStamp,casterBox,contactBounds
    return (f, w, h, strength, colored) => {
      const [vx,vy,vz]=lightDirection(f), dx=vx/Math.max(.001,-vy), dz=vz/Math.max(.001,-vy)
      const lying=plusDarker(f), geometry=lying+'/'+f.floorY+models.flatMap(m=>[m.name,...m.matrixWorld.elements,m.item.lidAngle,m.gpu.paper?.pose,m.item.glass,m.userData.strap]).join('/')
      const hues=models.map(m=>shadowHue(m.item,lowShape(m))), key=geometry+'/'+dx+'/'+dz+'/'+hues
      if(stamp!==key){
        if(geometry!==geometryStamp){
          casterBox=worldModelBounds()
          contactBounds=floorBounds(support,0,0,casterBox,lying,f)
          uploadLabel(base,support)
          geometryStamp=geometry
        }
        const {x,y,z,radius,height}=floorBounds(null,dx,dz,casterBox,false,f), cb=contactBounds
        const scale=radius/cb.radius
        floor.mat.setFloat4Parameter('contactUV',[scale,.5*(1-scale+(x-cb.x)/cb.radius),.5*(1-scale+(z-cb.z)/cb.radius),contactSize/cb.radius])
        pixels = size / (2 * radius)
        const model = new T.Group()
        model.position.set(x, y, z)
        model.scale.set(radius, 1, radius)
        model.updateMatrixWorld()
        setPose(floor.entity, model)
        ortho.position.set(x, y - 1, z)
        ortho.rotation.x = Math.PI / 2
        ortho.updateMatrixWorld()
        lightEye.setModelMatrix(ortho.matrixWorld.elements)
        // The camera is one unit below the plane, looking straight up (+Y).
        // In view coordinates the caster height above ground is -z-1.
        const projection=model.matrix.makeOrthographic(-radius,radius,radius,-radius,.1,height+2)
        projection.elements[8]-=dx/radius; projection.elements[12]-=dx/radius
        projection.elements[9]-=dz/radius; projection.elements[13]-=dz/radius
        lightEye.setCustomProjection(projection.elements,.1,height+2)
        function captureMap({map, target}, glass) {
          capture.setRenderTarget(target)
          capture.setVisibleLayers(0xff, glass ? 96 : 32)
          renderer.renderStandaloneView(capture)
          map.generateMipmaps(engine)
        }
        const mixed = models.some(m => m.gpu.glass) && models.some(m => !m.gpu.glass)
        const parts=models.flatMap(casters)
        tall=height
        const plain=shadowHue({color:'#ffffff'})
        models.forEach(({gpu:g},i)=>{
          for(const [coat,hue] of [[g.floorCoat,hues[i]],[g.floorMetal,plain]]){
            coat.setFloat2Parameter('floor',[y,1/height])
            coat.setFloat2Parameter('hue',hue)
          }
        })
        try {
          for(const [ent,pose] of parts){setPose(ent,pose);scene.addEntity(ent)}
          if (mixed) {
          solid ??= shadowMap()
          captureMap(solid, false)
          floor.mat.setTextureParameter('solid', solid.map, filter)
        }
          captureMap(all,true)
        } finally {for(const [ent] of parts)scene.remove(ent)}
        floor.mat.setFloatParameter('mixed', mixed ? 1 : 0)
        stamp = key
      }
      floor.mat.setFloat2Parameter('shadowMix', [f.groundCast!==false?1:0,f.groundContact!==false?1:0])
      floor.mat.setFloat4Parameter('settings', [pixels, floorRigSpread(f,casterBox.max.y-receiverFloorY(casterBox,f)), shadowFade(f)/100, strength])
      floor.mat.setFloat4Parameter('caster', [tall, shadowBlur(f), shadowTint, plusDarker(f) ? colored ? 2 : 1 : 0])
      eye.setCustomProjection(camera.projectionMatrix.elements, camera.near, camera.far)
      display.setViewport([0, 0, w, h])
      scene.addEntity(floor.entity)
      try { frame(display) } finally { scene.remove(floor.entity) }
    }
  }
  const floorLevels=new Map()
  function frame(pass = view) {
    // Each requested still must render, even if the frame pacer suggests skipping it.
    renderer.beginFrame(swap)
    renderer.renderView(pass)
    renderer.endFrame()
    engine.execute()
  }
  return {
    canvas,
    // How far ambient occlusion looks around a point of the nearest object, in pixels of a frame h pixels high.
    // Boxes around the last drawn objects, so the answer is never too small.
    occlusionReach(h) {
      if (ambientOcclusion === 'off' || !models.length) return 0
      const p = new T.Vector3(), eyeSpace = camera.matrixWorld.clone().invert()
      let near = Infinity
      for (const m of models) {
        const {min, max} = new T.Box3().setFromObject(m)
        for (const x of [min.x,max.x]) for (const y of [min.y,max.y]) for (const z of [min.z,max.z])
          near = Math.min(near, -p.set(x,y,z).applyMatrix4(eyeSpace).z)
      }
      return occlusionRadius[ambientOcclusion] * h / 2 / Math.tan(camera.fov * rad / 2) / Math.max(camera.near, near)
    },
    // A share of the usual radius of ambient occlusion, from the next draw on.
    scaleOcclusion(share) { occlusionScale = share },
    // The browser tells of a loss only after the running task. With ask, wait for the
    // graphics process itself: a dead one answers 0 or, as WebGL requires, unsupported.
    unavailable(ask=false) {
      if(ask && !contextLost) contextLost=[0,gl.FRAMEBUFFER_UNSUPPORTED].includes(gl.checkFramebufferStatus(gl.FRAMEBUFFER)) || gl.isContextLost()
      return contextLost
    },
    // Wait until the graphics card has drawn everything asked so far. Only reading a pixel does that:
    // with gl.finish() Chromium still stopped a slow card.
    finish() {
      const bound=gl.getParameter(gl.READ_FRAMEBUFFER_BINDING)
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER,null)
      gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array(4))
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER,bound)
    },
    get displayTone(){return toneEnum?.[appliedTone]?appliedTone:'FILAMENT_DEFAULT'}, standardView:!!toneEnum?.LINEAR,
    toneFor:s=>toneEnum?.[sceneTone(s)] || sceneTone(s)==='PBR_NEUTRAL' ? sceneTone(s) : 'FILAMENT_DEFAULT',
    // Colored is an opaque picture of what the shadow takes from each channel, otherwise a dark color with alpha.
    floor(f,w,h,opacity,draft=false,colored=false) {
      const size=floorAtlasEdge(draft,deviceEdge,navigator.deviceMemory)
      if(!floorLevels.has(size))floorLevels.set(size,createFloor(size))
      floorLevels.get(size)(f,w,h,opacity,colored)
    },
    attempt,
    small, releaseSmall, finishPrint, latePrint:()=>models.some(m=>m.gpu.late),
    draw(f, w, h, highlight, preview, editing, reflectionPass = false, cutout = false, tracing = false, fullModels = false, screen = '') {
      setPresentation(f)
      const light = lightPreset(f)
      const id=environmentId(f),rim=studioAssemblySettings(f,id)
      if(light.points||lampsPresent)applyStudioPoints(light.points?threePointRows(f):[])
      const stamp = [light.points?f.angle:null,rim?.key,f.look, f.power, f.direction, id, !!studioMaps[id], f.iblPower, f.iblAngle, f.kelvin,f.keyHeight,f.keyColor,f.nightLighting].join('/')
      if (activeLight !== stamp) {
        selectEnvironment(id,f,rim)
        const angle = (f.iblAngle || 0) * rad
        const c = Math.cos(angle), s = Math.sin(angle)
        environment.setRotation(new Float32Array([c,0,-s, 0,1,0, s,0,c]))
        lights.setColor(keyLight,sceneLightColor(f))
        lights.setDirection(keyLight, lightDirection(f))
        const power = sceneKeyPower(f)
        lights.setIntensity(keyLight, light.key * power)
        environment.setIntensity(light.ambient * (f.iblPower ?? 100) / 100)
        activeLight = stamp
      }
      // Fit the small light pass into the existing drawing buffer when possible.
      if (canvas.width < w || (!reflectionPass && canvas.width !== w)) canvas.width = w
      if (canvas.height < h || (!reflectionPass && canvas.height !== h)) canvas.height = h
      view.setViewport([0, 0, w, h])
      const visible = f.items.filter(o => !o.hidden)
      if (previewSampling !== preview) {
        view.setMultiSampleAntiAliasingOptions({ enabled: true, sampleCount: preview ? 2 : 4 })
        previewSampling = preview
      }
      // A lone thin sheet self-occludes in bands at grazing angles in screen space.
      const ao = preview || (visible.length === 1 && (sheetBends(visible[0]) || paperStack(visible[0])?.sheets===1)) ? 'off'
        // Things that lie on each other are thinner than the usual radius, which paints wide gray bands on the lower one.
        : f.look==='atelier' || (plusDarker(f) && visible.length>1 && visible.every(o=>Math.abs(Math.abs(o.pitch||0)-90)<15)) ? 'studio-contact' : 'standard'
      if (ambientOcclusion !== ao || drawnScale !== occlusionScale) {
        // Wider screen-space darkening dirties bevels; retain a short contact lobe.
        const contact=ao==='studio-contact'
        // At half size, the default, dots and ripples show on shoulders and lids. A moving frame has no darkening at all.
        view.setAmbientOcclusionOptions({ enabled: ao!=='off', resolution: 1, radius: (occlusionRadius[ao] ?? .23) * occlusionScale, intensity: contact ? .52 : 1.2, power: contact ? 1 : 1.3 })
        ambientOcclusion = ao
        drawnScale = occlusionScale
      }
      // Keep the full print texture resident throughout a live orbit.
      // Once the full scene exists, an ordinary orbit must not throw away
      // and re-upload high-density prints on pointer-down and pointer-up.
      const keepInk=preview && page==='editor' && cur?.s===f && models.length===visible.length &&
        models.some(m=>m.gpu.inkScale>1||m.gpu.sketch) && models.every((m,i)=>m.name===visible[i].kind && !!m.userData.strap===hasStrap(visible[i]) && !m.gpu.preview && (!hasFineArtwork(visible[i])||m.gpu.inkScale>1||m.gpu.sketch))
      // The live Cycles view captures these models, so a moving camera never swaps them for drafts.
      const draft = preview && !tracing && !keepInk && !fullModels
      const budget=(navigator.deviceMemory && navigator.deviceMemory<=4)?24*1024**2:96*1024**2
      // The reflections and the thumbnail share the print of the canvas, so they do not upload another one.
      screenHeight=screen && page==='editor' && cur?.s===f ? Math.max(h,photo.height) : 0
      sceneInkScale=draft?1:inkSceneScale(visible,deviceEdge,fineInkRoom(budget,!!paperTile,visible))
      const fits=(m,o)=>!(m.name !== o.kind || !!m.gpu.paper?.shape !== ownMesh(o) || !!m.userData.strap !== hasStrap(o) || m.gpu.glass !== !!o.glass || m.gpu.preview !== draft || m.gpu.tracing !== tracing || m.gpu.fine!==finePaperActive(o) || m.gpu.wet!==wetVessel(o) || m.gpu.polymer!==activePolymer(o) || m.gpu.stock !== (!!catalogRecipe(o)&&!!catalogPack) || m.gpu.extra !== borrowed(o))
      if (models.length !== visible.length || models.some((m, i) => !fits(m,visible[i]))) keepModels(visible,fits)
      for (const o of visible) chooseGlassInk(o,f)
      visible.forEach((o, i) => sync(o, i, highlight, draft, editing, tracing, screen === 'moving'))
      const rig=studioSettings(f)
      for(const model of models) {
        const {gpu:g,item:o}=model
        const strip=new T.Vector3(...rig.axis)
        strip.y*=.3
        const bank=[...strip.normalize().toArray(),rig.width]
        const card=rig.color.map(c=>c*rig.gain*1.36)
        const floor=[...rig.floor.map(c=>c*rig.bounce*rig.fill*.76),1.65/Math.max(.01,o.height)]
        for(const j of g.molded) setRadiance(g.mats[j])
        if(g.mats[8]) {
          const gloss=screenGloss(o,rig), m=g.mats[8]
          m.setFloat4Parameter('panel',gloss?.streak?[gloss.streak,...gloss.place]:gloss?.panel || [0,1,1,1])
          m.setFloat4Parameter('light',gloss?.streak?[1,1,1,2]:gloss?[...gloss.light,1]:[0,0,0,glossyBadge(o.kind) || o.glare===false || rig.fresh && glossyScreen(o.kind)?-1:0])
          // The picture of a screen gives its own light: no lamp makes it dark or grey.
          if(g.selfLit) g.mats[0].setFloatParameter('glow',+rig.fresh)
        }
        // The print and the artwork on it mix the white of the glare with their own color.
        const boxes=softboxGlare(o,rig)
        if(boxes || g.glared) {
          for(const m of [...(g.plain ? [g.mats[0]] : []),...g.mats[glassSlot] ? [g.mats[glassSlot]] : [],...[...g.decals.values()].filter(d=>d.glossy).map(d=>d.mat)]) m.setFloat4Parameter('glare',boxes || [0,0,0,0])
          const picture=boxes && g.mats[8] && model.children.find(c=>c.userData.picture)?.userData.picture
          if(picture) {
            g.mats[8].setFloat4Parameter('panel',picture)
            g.mats[8].setFloat4Parameter('light',[0,0,0,3])
            g.mats[8].setFloat4Parameter('glare',boxes)
          }
          g.glared=!!boxes
        }
        // On a photo there is no coloured floor to see in the glass, and the final render shows none.
        const hidden=o.glass && f.colorView==='neutral' && f.mode!=='studio' && f.bg!=null
        const gray=rig.floor[0]*.2126+rig.floor[1]*.7152+rig.floor[2]*.0722
        const clear=o.glass && !f.reflector && (cutout || f.bg===null)
        const surround=[...clear ? flatBackdrop(f,cutout) : hidden ? [gray,gray,gray] : rig.floor,rig.bounce]
        // Matte keycaps: the lamp leaves no hot spot on the keyboard of a new scene.
        const keyRough=rig.fresh ? .52 : .29
        if(products[o.kind]?.device==='laptop' && !products[o.kind].detailColor) for(const j of [2,glassSlot]) {
          const keys=g.surfaces[j]
          if(keys && keys.rough!==keyRough) { keys.rough=keyRough; g.mats[j].setFloatParameter('rough',keyRough) }
        }
        // A glaze mirrors the softbox as one clear strip, as bright as the final render draws it.
        const shell=g.surfaces[0], glaze=rig.fresh && !o.glass && shell?.coat>.5 && shell.rough<.12 ? 1 : 0
        const stamp=bank.concat(glaze,card,floor,rig.stripe,surround).join('/')
        if(g.rig===stamp) continue
        g.rig=stamp
        g.surround=surround.slice(0,3)
        g.mats.forEach((m,j)=>{
          if(isOverlay(j))return
          m.setFloat4Parameter('surround',surround)
          m.setFloat4Parameter('bank',bank)
          m.setFloat3Parameter('cardColor',card)
          if(g.surfaces[j]?.coat>.5 && !g.molded.includes(j) && !g.stock && !g.fine && !(g.cap && g.capPart.includes(j))) m.setFloatParameter('glaze',glaze) // only assets/print.mat has it
          if(!g.clear.includes(j)) {
            // No light of the scene gets under a pouch, so its bottom has a little of its own.
            const own=j===baseSlot && g.surfaces[j].own/2
            m.setFloat4Parameter('groundLight',own ? [own,own,own,0] : floor)
            m.setFloat4Parameter('stripe',rig.stripe)
          }
        })
      }
      for (const model of models) if (formats[model.name] && !model.gpu.glass) screenShadow(model, f)
      camera.updateMatrixWorld()
      eye.setModelMatrix(camera.matrixWorld.elements)
      eye.setCustomProjection(camera.projectionMatrix.elements, camera.near, camera.far)
      if(tracing) tracePreview(!f.floating && f.bg!==null)
      localLight(f, preview, reflectionPass || tracing)
      if (models.some(m => m.gpu.clear.length)) transmit(f, !reflectionPass && !cutout && f.bg !== null, preview, cutout)
      if (!reflectionPass) return frame()
      // SSR reads the preceding frame. Never sample another scene, thumbnail or tile.
      view.clearFrameHistory(engine)
      view.setScreenSpaceReflectionsOptions({ enabled: true, maxDistance: 5, thickness: .1, bias: .02, stride: 1 })
      try {
        // Half the inverted IBL pass plus half the SSR pass encodes the
        // signed light change around neutral grey, without reading back pixels.
        const c = document.createElement('canvas')
        c.width = w
        c.height = h
        const field = c.getContext('2d')
        field.globalAlpha = .5
        field.filter = 'invert(1)'
        frame()
        field.drawImage(canvas, 0, h - canvas.height)
        field.filter = 'none'
        field.globalCompositeOperation = 'lighter'
        frame()
        field.drawImage(canvas, 0, h - canvas.height)
        // Suppress contributions from transparent glass and antialiased edges.
        field.globalAlpha = 1
        field.globalCompositeOperation = 'destination-in'
        field.drawImage(canvas, 0, h - canvas.height)
        return c
      } finally {
        view.setScreenSpaceReflectionsOptions({ enabled: false })
        view.clearFrameHistory(engine)
      }
    },
  }
}

// One editable sheet per instance. Its UVs and triangle indices stay fixed during a drag.
function flexibleSheet(kind) {
  const p = products[kind]
  return p?.shape === 'card' && p.count === 1 && !p.radius
}
function sheetGrid(geo) {
  const {width:w,height:h,depth:d} = geo.parameters
  const positions = [], normals = [], uv = [], indices = []
  geo.clearGroups()
  const n = 48
  function face(side, cols, rows, normal, point) {
    const start = indices.length
    for (let y=0; y<=rows; y++) for (let x=0; x<=cols; x++) {
      const u=x/cols, v=y/rows, i=positions.length/3
      positions.push(...point(u-.5,v-.5))
      normals.push(...normal)
      uv.push(u,v)
      if (x && y) indices.push(i-cols-2,i-cols-1,i, i-cols-2,i,i-1)
    }
    geo.addGroup(start,indices.length-start,side)
  }
  for (const s of [1,-1]) {
    face(s>0?4:5,n,n,[0,0,s],(u,v)=>[s*w*u,h*v,s*d/2])
    face(s>0?0:1,1,n,[s,0,0],(u,v)=>[s*w/2,h*v,-s*d*u])
    face(s>0?2:3,n,1,[0,s,0],(u,v)=>[w*u,s*h/2,-s*d*v])
  }
  const Attribute = geo.attributes.position.constructor
  for (const [name,data] of Object.entries({position:positions,normal:normals,uv}))
    geo.setAttribute(name,new Attribute(new Float32Array(data),name==='uv'?2:3))
  geo.setIndex(indices)
}
// Everything that shapes the paper, in one string. Empty for a flat sheet without its own thickness.
function sheetPose(o) {
  if (folded(o) !== null) return 'fold/'+folded(o)+(openingOf(o).pose?.(o) ?? '')
  const stack = paperStack(o)
  const bend = sheetBends(o) && sheetBent(o) ? [o.bendX||0,o.bendY||0,!!o.bendReverse,o.waveX||0,o.waveY||0,o.bendStart||0].join(',') : ''
  return stack ? ['paper',stack.mm,stack.sheets,stack.twist,bend].join('/') : bend
}
// Bends the vertices of a sheet from its flat ones.
function bendSheet(geo, o, flat) {
  const {position,normal} = geo.attributes
  flat ??= {position:position.clone(),normal:normal.clone()}
  const curve = sheetCurve(geo.parameters,o.bendX||0,o.bendY||0,!!o.bendReverse,o.waveX||0,o.waveY||0,o.bendStart)
  const p = new T.Vector3(), n = new T.Vector3()
  for (let i=0;i<position.count;i++) {
    p.fromBufferAttribute(flat.position,i)
    n.fromBufferAttribute(flat.normal,i)
    curve.map(p.x,p.y,p.z,p,n)
    position.setXYZ(i,p.x,p.y,p.z)
    normal.setXYZ(i,n.x,n.y,n.z)
  }
  geo.userData.surface = curve.surface
  geo.computeBoundingSphere()
  geo.computeBoundingBox()
  return curve
}
// Roll along the resultant of both curvatures. A shallow spiral opens a gap
// between turns beyond 240 degrees. The centre and its tangent stay fixed.
function sheetCurve({width:w,height:h,depth:d}, bx, by, bendReverse=false, waveX=0, waveY=0, bendStart=0) {
  // A pocket holds the lower strip flat. Only the free end rolls up.
  if (bendStart>0 && bendStart<1 && by && !bx && !waveX && !waveY) {
    const start=h*(bendStart-.5), radius=(h/2-start)/(Math.abs(by)*rad), side=bendReverse?-1:1
    function map(u,v,z,point,normal) {
      if(v<=start) return point.set(u,v,z)
      const angle=(v-start)/radius, sin=Math.sin(angle), cos=Math.cos(angle)
      if(normal) normal.set(normal.x,normal.y*cos-normal.z*side*sin,normal.y*side*sin+normal.z*cos)
      return point.set(u,start+(radius-side*z)*sin,side*radius*(1-cos)+z*cos)
    }
    return {map,surface:(u,v)=>map((u-.5)*w,(v-.5)*h,d/2,new T.Vector3()).add(new T.Vector3(0,h/2,0))}
  }
  const x=bx*rad/w, y=by*rad/h, curvature=Math.hypot(x,y)
  const a=x/curvature || 0, b=y/curvature || 0
  const slope=Math.max(0,Math.abs(bx)+Math.abs(by)-240)/4000
  const c=Math.sqrt(1-slope*slope), radius=curvature ? c/curvature : 0
  const side=bendReverse ? -1 : 1
  // Reduce wave depth as the roll tightens to keep the paper clear of its next turn.
  const strength=.5/(1+(Math.abs(bx)+Math.abs(by))/90)
  const wx=bound(waveX,-100,100)*strength/100, wy=bound(waveY,-100,100)*strength/100
  const kx=2*Math.PI/w, ky=2*Math.PI/h
  function map(u,v,z,point,normal) {
    if (wx || wy) {
      const sx=Math.sin(kx*u), sy=Math.sin(ky*v)
      const dx=wx*Math.cos(kx*u), dy=wy*Math.cos(ky*v)
      z+=wx*sx/kx+wy*sy/ky
      // Shorten the projected axes by integrating 1 - slope²/2. This keeps
      // the print within 0.8% of its length even at full single-axis wave.
      u-=wx*(wx*u+sx*dx/kx)/4
      v-=wy*(wy*v+sy*dy/ky)/4
      if (normal) normal.set((normal.x-dx*normal.z)/(1-dx*dx/2),(normal.y-dy*normal.z)/(1-dy*dy/2),normal.z).normalize()
    }
    if (!curvature) return point.set(u,v,z)
    const s=a*u+b*v
    const angle=slope ? c*Math.log1p(slope*s/radius)/slope : s*curvature
    const sin=Math.sin(angle), cos=Math.cos(angle), r=radius+s*slope
    const along=r*(sin*c+cos*slope)-radius*slope-side*z*sin-s
    point.set(u+a*along,v+b*along,side*(radius*c-r*(cos*c-sin*slope))+z*cos)
    if (normal) {
      const t=normal.x*a+normal.y*b
      const tangent=(wx || wy) ? t/(1-side*z*c/r) : t
      const delta=cos*tangent-t-side*sin*normal.z
      normal.set(normal.x+a*delta,normal.y+b*delta,side*tangent*sin+normal.z*cos)
      if (wx || wy) normal.normalize()
    }
    return point
  }
  return {map, surface:(u,v)=>map((u-.5)*w,(v-.5)*h,d/2,new T.Vector3()).add(new T.Vector3(0,h/2,0))}
}
