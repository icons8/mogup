// How the colors of a kit are spread over a case. One main color carries it: every background is a tone of it.
// Products are the main color, white or the dark color of the kit; a second bright color appears on one frame of six.
// The other colors of the kit stay in the palette for the person to pick.
// Lightness is moved in OKLCH, so a paler or a darker tone keeps its hue.
const oklch=(() => {
  const lin=v=>v<=.04045 ? v/12.92 : ((v+.055)/1.055)**2.4, gam=v=>v<=.0031308 ? v*12.92 : 1.055*v**(1/2.4)-.055
  function read(hex) {
    const [r,g,b]=[1,3,5].map(i=>lin(parseInt(hex.slice(i,i+2),16)/255))
    const l=Math.cbrt(.4122214708*r+.5363325363*g+.0514459929*b), m=Math.cbrt(.2119034982*r+.6806995451*g+.1073969566*b), s=Math.cbrt(.0883024619*r+.2817188376*g+.6299787005*b)
    const a=1.9779984951*l-2.428592205*m+.4505937099*s, k=.0259040371*l+.7827717662*m-.808675766*s
    return {l:.2104542553*l+.793617785*m-.0040720468*s,c:Math.hypot(a,k),h:Math.atan2(k,a)}
  }
  function write(l,c,h) {
    for(;;c=c<.004 ? 0 : c*.94) {
      const a=c*Math.cos(h), b=c*Math.sin(h)
      const x=(l+.3963377774*a+.2158037573*b)**3, y=(l-.1055613458*a-.0638541728*b)**3, z=(l-.0894841775*a-1.291485548*b)**3
      const rgb=[4.0767416621*x-3.3077115913*y+.2309699292*z,-1.2684380046*x+2.6097574011*y-.3413193965*z,-.0041960863*x-.7034186147*y+1.707614701*z]
      if(!c || rgb.every(v=>v>-.001 && v<1.001)) return '#'+rgb.map(v=>Math.round(255*gam(Math.min(1,Math.max(0,v)))).toString(16).padStart(2,'0')).join('')
    }
  }
  return {read,write}
})()
const lightnessOf=hex=>oklch.read(hex).l
function kitRoles(colors) {
  const {read,write}=oklch, all=colors.map(hex=>({hex:hex.toLowerCase(),...read(hex)}))
  // The first bright color leads. A kit of black, grey and white is led by its darkest color.
  const bright=all.filter(v=>v.c>.06), main=bright[0] || all.find(v=>v.c>.02) || all.reduce((a,b)=>b.l<a.l ? b : a)
  const apart=v=>Math.abs(Math.atan2(Math.sin(v.h-main.h),Math.cos(v.h-main.h)))
  const darkest=all.reduce((a,b)=>b.l<a.l ? b : a)
  return {
    main:main.hex,
    light:'#ffffff',
    dark:darkest.l<.42 ? darkest.hex : write(.3,Math.min(main.c,.06),main.h),
    accent:bright.find(v=>v!==main && (main.c<=.06 || apart(v)>.45))?.hex || main.hex,
    // A tone of the main color at any lightness: the paler, the less color.
    tone:l=>write(l,Math.min(main.c,l>.7 ? Math.max(.012,(1-l)*.55) : .11),main.h),
  }
}
// What leads each of six frames in a row, and the only one with a strong background.
const kitRhythm=['main','light','light','dark','light','accent'], strongFrame=2
// Paper, cards and boxes are light by nature.
const paperGoods=o=>['box','poster'].includes(o.kind) || ['card','badge','box'].includes(products[o.kind]?.shape)
// The mean lightness of a logo, to see where it can be read.
const inkLightness=new WeakMap()
function logoLightness(id) {
  const img=uploads.get(id)
  if(!img) return null
  if(!inkLightness.has(img)) {
    const c=surface(48,48)
    c.drawImage(img,0,0,48,48)
    const {data}=c.getImageData(0,0,48,48)
    let sum=0, solid=0
    for(let i=0;i<data.length;i+=4) if(data[i+3]>160) {
      solid++
      sum+=lightnessOf('#'+[0,1,2].map(k=>data[i+k].toString(16).padStart(2,'0')).join(''))
    }
    inkLightness.set(img,solid ? sum/solid : null)
  }
  return inkLightness.get(img)
}
// The color of one product. index: the frame in the case, place: the product in the frame.
function kitGoodsColor(o,roles,index,place,mark) {
  const lead=kitRhythm[index%6], order=[lead,...['light','main','dark'].filter(role=>role!==lead)]
  const wanted=paperGoods(o) ? 'light' : lead==='accent' && place ? order[1+(place-1)%3] : order[place%order.length]
  const ink=mark && logoLightness(mark)
  const read=role=>ink==null ? 1 : Math.abs(lightnessOf(roles[role])-ink)
  const options=[wanted,'light','main','dark']
  return roles[options.find(role=>read(role)>=.32) || options.reduce((a,b)=>read(b)>read(a) ? b : a)]
}
// The background of a frame: a pale tone of the main color, on one frame of six the color itself or its dark tone.
// When a product would melt into it, only the lightness moves.
function kitGroundColor(goods,roles,index) {
  const near=l=>Math.min(1,...goods.map(hex=>Math.abs(lightnessOf(hex)-l)))
  if(index%6===strongFrame) {
    if(near(lightnessOf(roles.main))>=.18) return roles.main
    if(near(.42)>=.18) return roles.tone(.42)
  }
  const steps=[.93,.95,.91,.97,.89,.87,.85,.83,.81,.79,.77,.75,.72,.68]
  return roles.tone(steps.find(l=>near(l)>=.12) ?? steps.reduce((a,b)=>near(b)>near(a) ? b : a))
}
