// Finds the logo, the fonts and the colors of a PDF from its drawing commands.
// Everything runs on this computer: no model, no network, no pixels.

// Commands of one page → painted shapes in page points, top left origin.
// `lookup` returns fonts and gradients by the id pdf.js gave them.
// `shown` tells whether a layer of the document is visible.
function pdfShapes(ops, OPS, viewport, lookup=()=>null, shown=()=>true) {
  const multiply=(a,b)=>[a[0]*b[0]+a[2]*b[1],a[1]*b[0]+a[3]*b[1],a[0]*b[2]+a[2]*b[3],a[1]*b[2]+a[3]*b[3],a[0]*b[4]+a[2]*b[5]+a[4],a[1]*b[4]+a[3]*b[5]+a[5]]
  const page=[0,0,viewport.width,viewport.height]
  let state={m:viewport.transform,fill:'#000000',stroke:'#000000',fillAlpha:1,strokeAlpha:1,line:1,cap:0,join:0,miter:10,dash:null,clip:page,clipPaths:[],font:null,size:0,textScale:1,textMode:0,soft:false}
  const stack=[], shapes=[], fonts=new Map(), marks=[]
  let pending=null
  const push=()=>stack.push({...state}), pop=()=>{ if(stack.length) state=stack.pop() }
  const visible=box=>[Math.max(box[0],state.clip[0]),Math.max(box[1],state.clip[1]),Math.min(box[2],state.clip[2]),Math.min(box[3],state.clip[3])]
  // DrawOPS of pdf.js: 0 move, 1 line, 2 cubic, 3 quadratic, 4 close.
  function trace(data,m) {
    // A single outline this long is a map or a traced photo.
    if(data.length>2e5) return null
    const box=[Infinity,Infinity,-Infinity,-Infinity], out=[]
    let kinds=''
    for(let i=0;i<data.length;) {
      const kind=data[i++], count=[2,2,6,4,0][kind]
      if(count===undefined) return null
      const points=[]
      for(let j=0;j<count;j+=2) {
        const x=data[i+j], y=data[i+j+1], px=m[0]*x+m[2]*y+m[4], py=m[1]*x+m[3]*y+m[5]
        points.push(px,py)
        box[0]=Math.min(box[0],px); box[1]=Math.min(box[1],py); box[2]=Math.max(box[2],px); box[3]=Math.max(box[3],py)
      }
      i+=count
      kinds+='MLCQZ'[kind]
      out.push(['M','L','C','Q','Z'][kind],points)
    }
    return kinds && box[0]<=box[2] ? {box,kinds,path:out} : null
  }
  const unit=m=>Math.sqrt(Math.abs(m[0]*m[3]-m[1]*m[2]))
  // One rectangle, or two as a frame: every side runs along the page.
  const plainBox=t=>/^(?:ML{3,4}Z?M?){1,2}$/.test(t.kinds) && t.path.every((p,i,all)=>{
    if(i%2===0 || !p.length || all[i-1]!=='L') return true
    const before=all[i-2]
    return Math.abs(p[0]-before[0])<.05 || Math.abs(p[1]-before[1])<.05
  })
  function paint(traced,{fill=null,stroke=null,evenodd=false,gradient=null}) {
    const box=visible(traced.box)
    if(box[2]-box[0]<=0 && box[3]-box[1]<=0 || box[2]<box[0] || box[3]<box[1]) return
    const alpha=fill || gradient ? state.fillAlpha : state.strokeAlpha
    if(alpha<.05) return
    if(marks.includes(false)) return
    const cut=traced.box.some((v,i)=>Math.abs(v-box[i])>Math.max(1,(traced.box[2]-traced.box[0])*.02))
    shapes.push({...traced,box,fill,stroke,evenodd,gradient,plain:plainBox(traced),cut:cut ? state.clip : null,clips:state.clipPaths.filter(c=>c!==traced),
      alpha:[state.fillAlpha,state.strokeAlpha],line:state.line*unit(state.m),cap:state.cap,join:state.join,miter:state.miter,
      dash:state.dash?.map(v=>v*unit(state.m)),raster:state.soft || !!gradient?.raster,order:shapes.length})
  }
  function shade(id,m,traced,evenodd) {
    const pattern=lookup(id)
    if(!traced) return
    if(pattern?.[0]!=='RadialAxial' || !pattern[3]?.length) return paint(traced,{gradient:{raster:true},evenodd})
    const [,type,,stops,from,to,r0,r1]=pattern
    paint(traced,{gradient:{type,stops:stops.map(([at,color])=>[at,color]),from:[...from],to:[...to],r0,r1,m},evenodd})
  }
  const {fnArray,argsArray}=ops
  for(let n=0;n<fnArray.length;n++) {
    const fn=fnArray[n], a=argsArray[n] || []
    if(fn===OPS.save) push()
    else if(fn===OPS.restore) pop()
    else if(fn===OPS.transform) state.m=multiply(state.m,a)
    else if(fn===OPS.paintFormXObjectBegin) {
      push()
      if(a[0]) state.m=multiply(state.m,a[0])
      if(a[1]) clipTo(rectangle(a[1]))
    }
    else if(fn===OPS.beginGroup) {
      push()
      if(a[0]?.matrix) state.m=multiply(state.m,a[0].matrix)
      if(a[0]?.bbox) clipTo(rectangle(a[0].bbox))
      if(a[0]?.smask) state.soft=true
    }
    else if(fn===OPS.beginAnnotation) push()
    else if(fn===OPS.paintFormXObjectEnd || fn===OPS.endGroup || fn===OPS.endAnnotation) pop()
    else if(fn===OPS.setLineWidth) state.line=a[0]
    else if(fn===OPS.setLineCap) state.cap=a[0]
    else if(fn===OPS.setLineJoin) state.join=a[0]
    else if(fn===OPS.setMiterLimit) state.miter=a[0]
    else if(fn===OPS.setDash) state.dash=a[0]?.length ? [...a[0]] : null
    else if(fn===OPS.setFillRGBColor) state.fill=hex(a)
    else if(fn===OPS.setStrokeRGBColor) state.stroke=hex(a)
    else if(fn===OPS.setFillTransparent) state.fill=null
    else if(fn===OPS.setStrokeTransparent) state.stroke=null
    else if(fn===OPS.setFillColorN) state.fill=a[0]==='Shading' ? {shading:a[1],matrix:a[2]} : {pattern:true}
    else if(fn===OPS.setStrokeColorN) state.stroke={pattern:true}
    else if(fn===OPS.setGState) for(const [key,value] of a[0] || []) {
      if(key==='ca') state.fillAlpha=value
      else if(key==='CA') state.strokeAlpha=value
      else if(key==='LW') state.line=value
      else if(key==='SMask') state.soft=!!value
      else if(key==='Font') { state.font=value[0]; state.size=value[1] }
    }
    else if(fn===OPS.clip || fn===OPS.eoClip) pending=fn===OPS.eoClip ? 'even' : 'full'
    else if(fn===OPS.constructPath) {
      const traced=a[1]?.[0] && trace(a[1][0],state.m)
      const op=a[0], even=[OPS.eoFill,OPS.eoFillStroke,OPS.closeEOFillStroke].includes(op)
      const filled=even || [OPS.fill,OPS.fillStroke,OPS.closeFillStroke].includes(op)
      const stroked=[OPS.stroke,OPS.closeStroke,OPS.fillStroke,OPS.eoFillStroke,OPS.closeFillStroke,OPS.closeEOFillStroke].includes(op)
      if(traced && (filled || stroked)) {
        const fill=filled ? state.fill : null, stroke=stroked ? state.stroke : null
        if(fill?.shading) shade(fill.shading,multiply(viewport.transform,fill.matrix || [1,0,0,1,0,0]),traced,even)
        else if(fill?.pattern || stroke?.pattern) paint(traced,{gradient:{raster:true},evenodd:even})
        else if(fill || stroke) paint(traced,{fill,stroke,evenodd:even})
      }
      if(pending) { if(traced) clipTo(traced,pending==='even'); else state.clip=[0,0,0,0]; pending=null }
    }
    else if(fn===OPS.shadingFill) {
      // A gradient logo is often a clip with a gradient poured into it.
      const poured=state.clipPaths.at(-1)
      if(poured) shade(a[0],state.m,poured,poured.evenodd)
    }
    else if(fn===OPS.beginMarkedContent) marks.push(true)
    else if(fn===OPS.beginMarkedContentProps) marks.push(a[0]!=='OC' || shown(a[1]))
    else if(fn===OPS.endMarkedContent) marks.pop()
    else if(fn===OPS.setTextRenderingMode) state.textMode=a[0]
    else if(fn===OPS.setFont) { state.font=a[0]; state.size=a[1] }
    else if(fn===OPS.setTextMatrix) state.textScale=unit(a[0]?.length ? a[0] : a) || 1
    else if(fn===OPS.beginText) state.textScale=1
    else if(fn===OPS.showText) {
      // Mode 3 is invisible: the text a scanner has recognized under its picture.
      if(state.textMode===3 || marks.includes(false)) continue
      const name=lookup(state.font)?.name
      const count=(a[0] || []).filter(g=>g?.unicode?.trim()).length
      if(!name || !count) continue
      const size=Math.round(Math.abs(state.size)*state.textScale*unit(state.m)*2)/2
      const key=name+'|'+size, seen=fonts.get(key) || {name,size,count:0}
      seen.count+=count
      fonts.set(key,seen)
    }
  }
  return {width:viewport.width,height:viewport.height,shapes,fonts:[...fonts.values()]}

  function hex(a) {
    if(typeof a[0]==='string') return a[0].toLowerCase()
    return '#'+[a[0],a[1],a[2]].map(v=>Math.max(0,Math.min(255,Math.round(v))).toString(16).padStart(2,'0')).join('')
  }
  function rectangle([x0,y0,x1,y1]) { return trace([0,x0,y0,1,x1,y0,1,x1,y1,1,x0,y1,4],state.m) }
  function clipTo(traced,evenodd=false) {
    state.clip=visible(traced.box)
    if(!plainBox(traced)) state.clipPaths=[...state.clipPaths,{...traced,evenodd}]
  }
}

// Groups of shapes that stand close together, without backgrounds, rules and long outlined texts.
function pdfGroups(page) {
  const {width,height,shapes}=page, area=width*height
  const size=s=>[s.box[2]-s.box[0],s.box[3]-s.box[1]]
  const inside=(a,b,slack=.5)=>a.box[0]>=b.box[0]-slack && a.box[1]>=b.box[1]-slack && a.box[2]<=b.box[2]+slack && a.box[3]<=b.box[3]+slack
  let items=shapes.filter(s=>{
    const [w,h]=size(s)
    if(w*h>area*.3 || w>width*.85 || h>height*.85) return false
    if(Math.max(w,h)<.3) return false
    // Rules and guides of the layout.
    return !(Math.min(w,h)<.75 && Math.max(w,h)>width*.06)
  })
  // Maps, charts and patterns are thousands of shapes, never a logo.
  if(items.length>6000) return []
  // A panel holds a drawing with air around it; it is the ground, not a part of the mark.
  const panels=items.filter(s=>s.plain && size(s)[0]*size(s)[1]>area*.004)
  // An outline around a drawing is a frame, whichever of them is painted first.
  const grounds=new Set(panels.filter(p=>items.some(s=>s!==p && (s.order>p.order || !p.fill || p.kinds.lastIndexOf('M')>3) && inside(s,p)) || size(p)[0]*size(p)[1]>area*.02))
  // So is a large shape cropped to a rectangle that several drawings lie on.
  const cropped=new Set(items.filter(s=>s.cut && size(s)[0]*size(s)[1]>area*.004 && items.filter(o=>o.order>s.order && inside(o,s)).length>2))
  items=items.filter(s=>!cropped.has(s))
  items=items.filter(s=>!grounds.has(s)).sort((a,b)=>a.box[0]-b.box[0])
  const parent=items.map((_,i)=>i), find=i=>{ while(parent[i]!==i) i=parent[i]=parent[parent[i]]; return i }
  const reach=items.map(s=>Math.max(1,Math.min(width*.035,Math.max(...size(s))*.45)))
  const far=Math.max(1,...reach)
  // Marks on different panels are different variants, however close the panels stand.
  const ground=items.map(s=>{ let best=null; for(const g of grounds) if(inside(s,g) && g.order<s.order && (!best || g.order>best.order)) best=g; return best })
  for(let i=0;i<items.length;i++) for(let j=i+1;j<items.length;j++) {
    const a=items[i].box, b=items[j].box
    if(b[0]-a[2]>far) break
    if(ground[i]!==ground[j] || find(i)===find(j)) continue
    const dx=Math.max(0,b[0]-a[2],a[0]-b[2]), dy=Math.max(0,b[1]-a[3],a[1]-b[3])
    if(Math.hypot(dx,dy)<=Math.max(reach[i],reach[j])) parent[find(i)]=find(j)
  }
  const groups=new Map()
  items.forEach((s,i)=>{ const root=find(i); if(!groups.has(root)) groups.set(root,{shapes:[],ground:ground[i]}); groups.get(root).shapes.push(s) })
  const bounds=shapes=>[0,1,2,3].map(i=>Math[i<2 ? 'min' : 'max'](...shapes.map(s=>s.box[i])))
  const list=[...groups.values()].map(g=>({...g,box:bounds(g.shapes),page})).sort((a,b)=>size(b)[0]*size(b)[1]-size(a)[0]*size(a)[1])
  // A wide word space or tracked small letters part a wordmark: the big part takes back what stands right by it.
  for(let i=0;i<list.length;i++) {
    const big=list[i], [w,h]=size(big), long=Math.max(w,h)
    if(big.shapes.length>90 || w*h>area*.35 || long<14) continue
    for(let again=true;again;) {
      again=false
      const [x0,y0,x1,y1]=big.box, gap=long*.12
      for(let j=list.length-1;j>i;j--) {
        const small=list[j], [sw,sh]=size(small)
        if(small.ground!==big.ground || sh>h || sh<h*.04 || Math.max(sw,sh)>long*.6 || small.shapes.every(s=>!s.fill && !s.gradient)) continue
        if(small.box[0]<x0-gap || small.box[1]<y0-gap || small.box[2]>x1+gap+sw || small.box[3]>y1+gap || small.box[0]>x1+gap) continue
        big.shapes.push(...small.shapes)
        big.box=bounds(big.shapes)
        list.splice(j,1)
        again=true
      }
    }
  }
  // A divider at the edge of a mark belongs to the text next to it.
  const thin=s=>s.plain && Math.min(...size(s))<Math.max(...size(s))*.05
  for(const g of list) {
    g.shapes.sort((a,b)=>a.order-b.order)
    for(let edge=true;edge && g.shapes.length>1;) {
      edge=g.shapes.find(s=>{
        if(!thin(s)) return false
        const rest=bounds(g.shapes.filter(o=>o!==s)), i=size(s)[0]<size(s)[1] ? 0 : 1
        return s.box[i]>=rest[i+2] || s.box[i+2]<=rest[i]
      })
      if(edge) { g.shapes=g.shapes.filter(s=>s!==edge); g.box=bounds(g.shapes) }
    }
  }
  return list
}
// Circles, dots and rounded frames: a group of nothing else is a swatch or a button.
const primitive=s=>s.plain || (s.kinds.match(/C/g) || []).length<=4 && (s.kinds.match(/L/g) || []).length<=5
const vivid=g=>g.colors.some(c=>{ const v=c.slice(1).match(/../g).map(x=>parseInt(x,16)); return Math.max(...v)-Math.min(...v)>40 })
const shapeColors=shapes=>[...new Set(shapes.flatMap(s=>[s.fill,s.stroke,...(s.gradient?.stops || []).map(([,c])=>c)]).filter(c=>typeof c==='string'))]

// Headings of the pages that show what must not be done to a logo.
const REFUSED=new RegExp([
  /\bmis-?us(?:e|es|age|ing)\b|\b(?:incorrect|improper|unacceptable|inappropriate|prohibited|forbidden)(?:ly)?\b/,
  /\bwrong (?:use|usage|way)\b|^(?:wrong|avoid)\W*$|\b(?:things|what) to avoid\b|\b(?:what|how) not to\b/,
  /\bdon.?t.?s\b|^(?:do not|don.?t)\W*$/,
  /^(?:do not|don.?t) (?:alter|change|modify|distort|stretch|squeeze|rotate|tilt|recolou?r|redraw|rearrange|crop|outline|use (?:the |our )?(?:logo|mark|symbol))\b/,
  /\b(?:NEPRAVILN|NEKORREKTN|NEDOPUSTIM|ZAPRESCHEN|NELZYA\b|OSHIBKI\b|NE DOPUSKAETSYA|NE DELAJTE)/,
].map(r=>r.source).join('|'))
// Where such examples stand on a page, as boxes. Only headings count, never a word in the copy: a title refuses
// the whole page, a smaller heading what stands under it, down to the next heading.
// `items` is the text pdf.js gives, `viewport` the page in points.
function pdfRefused(items,{width,height,transform:v}) {
  const lines=[]
  for(const {str,transform:t,width:w=0} of items) {
    if(!str?.trim() || !t) continue
    const size=Math.hypot(t[2],t[3]), x=v[0]*t[4]+v[2]*t[5]+v[4], y=v[1]*t[4]+v[3]*t[5]+v[5], last=lines.at(-1)
    if(size<1 || x<0 || y<0 || x>width || y>height) continue
    if(last && Math.abs(last.y-y)<size*.2 && Math.abs(last.size-size)<size*.05 && x>=last.x && x-last.right<size*1.2) {
      last.str+=(x-last.right>size*.12 && !/\s$/.test(last.str) ? ' ' : '')+str
      last.right=x+w
      last.count+=str.trim().length
    }
    else lines.push({str,size,x,y,top:y-size,right:x+w,count:str.trim().length})
  }
  // The size most of the text is set in.
  const sizes=new Map()
  for(const l of lines) sizes.set(Math.round(l.size),(sizes.get(Math.round(l.size)) || 0)+l.count)
  const copy=[...sizes].sort((a,b)=>b[1]-a[1])[0]?.[0] || 0
  // Lines of one size right under each other are one heading, or a paragraph too long to be one.
  const blocks=[]
  for(const l of lines.sort((a,b)=>a.y-b.y)) {
    const above=blocks.find(b=>Math.abs(b.size-l.size)<l.size*.05 && Math.abs(b.x-l.x)<l.size*.5 && l.y>b.y && l.y-b.y<l.size*1.6)
    if(above) { above.str+=' '+l.str; above.y=l.y; above.right=Math.max(above.right,l.right) }
    else blocks.push({...l})
  }
  const boxes=[]
  for(const b of blocks) {
    const words=romanize(b.str).replace(/\s+/g,' ').replace(/^[\d.\s]+/,'').trim()
    if(words.length>60 || !REFUSED.test(words)) continue
    const rivals=blocks.filter(o=>o!==b && o.size>=b.size*.95)
    if(!rivals.length) return [[0,0,width,height]]
    if(b.size<copy*1.15) continue
    const right=Math.min(width,...rivals.filter(o=>o.x>b.x+b.size && Math.abs(o.top-b.top)<b.size).map(o=>o.x-1))
    const bottom=Math.min(height,...rivals.filter(o=>o.top>b.y && o.x<right && o.right>b.x).map(o=>o.top))
    boxes.push([b.x-b.size,b.top,right,bottom])
  }
  return boxes
}

// The closed outlines of a group: one shape may hold a whole wordmark.
function pdfParts(shapes) {
  const parts=[]
  for(const {path} of shapes) for(let i=0;i<path.length;i+=2) {
    if(path[i]==='M') parts.push({kinds:'',box:[Infinity,Infinity,-Infinity,-Infinity]})
    const part=parts.at(-1)
    if(!part) continue
    part.kinds+=path[i]
    path[i+1].forEach((n,j)=>{ const k=j%2; part.box[k]=Math.min(part.box[k],n); part.box[k+2]=Math.max(part.box[k+2],n) })
  }
  return parts.filter(p=>p.kinds.length>1)
}
// A mark without the name: compact, few outlines, and no four letters in a row.
function pdfMark({w,h,parts}) {
  if(w/h<.65 || w/h>1.5 || parts.length>24) return false
  const tall=b=>b[3]-b[1], inside=(a,b)=>a!==b && a[0]>=b[0] && a[1]>=b[1] && a[2]<=b[2] && a[3]<=b[3]
  const small=parts.map(p=>p.box).filter(b=>tall(b)<h*.45), letters=small.filter(b=>!small.some(o=>inside(b,o)))
  return !letters.some(a=>letters.filter(b=>Math.abs(a[3]-b[3])<h*.03 && Math.abs(tall(a)-tall(b))<tall(a)*.35).length>3)
}
// The full logo stays first. The mark goes to its own place: the one that is a part of a longer logo,
// or else one drawn apart from it.
function pdfSymbol(chosen) {
  const logos=chosen.map(g=>({...g,parts:pdfParts(g.shapes)})), marks=logos.filter(pdfMark)
  const holds=(whole,mark)=>{
    const rest=whole.parts.map(p=>p.kinds)
    return rest.length>mark.parts.length && mark.parts.every(({kinds})=>{ const i=rest.indexOf(kinds); if(i>=0) rest.splice(i,1); return i>=0 })
  }
  const whole=mark=>logos.find(g=>!marks.includes(g) && holds(g,mark))
  const symbol=marks.find(whole) || !marks.includes(logos[0]) && marks[0]
  if(symbol) {
    symbol.role='symbol'
    if(symbol===logos[0]) { const full=whole(symbol); logos.splice(logos.indexOf(full),1); logos.unshift(full) }
  }
  return logos.map(({parts,...g})=>g)
}

// The logo of a document: the same compact group of shapes on several pages, or one that stands alone.
// Returns up to six groups, the best first, the mark without the name has role 'symbol'. An empty list is an honest answer.
function pdfLogos(pages, limit=6) {
  const found=[]
  for(const page of pages) {
    const area=page.width*page.height
    const groups=pdfGroups(page)
    for(const g of groups) {
      const w=g.box[2]-g.box[0], h=g.box[3]-g.box[1], kinds=g.shapes.map(s=>s.kinds)
      const detail=kinds.join('').replace(/Z/g,'').length, colors=shapeColors(g.shapes)
      // Soft masks and patterns cannot be repeated by a plain drawing: such a mark is cut out by hand.
      if(g.shapes.some(s=>s.raster)) continue
      if(Math.max(w,h)<14 || Math.min(w,h)<5 || w*h>area*.35 || w/h>16 || h/w>5) continue
      if(g.shapes.length>90 || detail<9 || colors.length>8) continue
      if(g.shapes.every(s=>primitive(s) || !s.fill && !s.gradient && !/[CQ]/.test(s.kinds))) continue
      if(g.shapes.length<3 && g.shapes.every(s=>!s.fill && !s.gradient)) continue
      // Outlined copy runs in many small lines.
      const rows=[...g.shapes].sort((a,b)=>a.box[1]-b.box[1]).reduce((n,s,i,all)=>n+(i && s.box[1]>Math.max(...all.slice(0,i).map(p=>p.box[3])) ? 1 : 0),1)
      if(rows>4) continue
      // The outline of the drawing without its scale and color.
      const key=[...kinds].sort().join('|')
      const x=(g.box[0]+g.box[2])/2, y=(g.box[1]+g.box[3])/2
      const refused=!!page.refused?.some(b=>x>=b[0] && y>=b[1] && x<=b[2] && y<=b[3])
      found.push({...g,w,h,detail,colors,rows,key,refused,area:w*h/area,neighbours:groups.length})
    }
  }
  const families=new Map()
  for(const g of found) {
    if(!families.has(g.key)) families.set(g.key,[])
    families.get(g.key).push(g)
  }
  // A bad example still tells that the logo is repeated, but is never taken itself.
  const ranked=[...families.values()].filter(all=>all.some(g=>!g.refused)).map(all=>{
    const list=all.filter(g=>!g.refused), seen=new Set(all.map(g=>g.page)).size, best=list.reduce((a,b)=>b.area>a.area ? b : a)
    const said=list.some(g=>/logo|wordmark|brand ?mark|symbol|lockup|LOGOTIP|ZNAK|EMBLEMA/i.test(romanize(g.page.text || '')))
    const curves=best.shapes.some(s=>/[CQ]/.test(s.kinds))
    const score=Math.min(4,Math.log2(seen)*2)+Math.min(1.5,(all.length-seen)*.3)+(said ? 1.5 : 0)+(best.colors.length<=4 ? 1 : -1)+
      (best.shapes.length<=40 ? .5 : -1)+(best.neighbours<=3 ? 1.5 : best.neighbours<=8 ? .5 : -.5)+
      (best.area>.004 ? 1 : 0)+(best.detail>=24 ? 1 : 0)+(curves ? .5 : -1)+(best.page===pages[0] ? .5 : 0)-(best.rows>2 ? 1 : 0)
    return {list,score,first:pages.indexOf(list[0].page)}
  }).filter(f=>f.score>=6).sort((a,b)=>b.score-a.score)
  // Books show the main logo before its lockups: of nearly equal ones the earlier is the best.
  if(ranked.length) {
    const main=ranked.filter(f=>f.score>=ranked[0].score-1).reduce((a,b)=>b.first<a.first ? b : a)
    ranked.splice(ranked.indexOf(main),1)
    ranked.unshift(main)
  }
  // One ink comes out of two pages a shade apart: #e82c2e and #e92c2d are the same red.
  const near=(a,b)=>[1,3,5].every(i=>Math.abs(parseInt(a.slice(i,i+2),16)-parseInt(b.slice(i,i+2),16))<=6)
  const same=(a,b)=>a.shapes.length===b.shapes.length && a.colors.length===b.colors.length && a.colors.every((c,i)=>near(c,b.colors[i])) && Math.abs(a.w/a.h/(b.w/b.h)-1)<.02
  const chosen=[]
  for(const {list,score} of ranked) {
    if(chosen.length && score<Math.max(...ranked.map(f=>f.score))-3) break
    // One entry per coloring, the largest drawing of each.
    const variants=new Map()
    for(const g of list) { const id=g.colors.join(); if(!variants.has(id) || g.area>variants.get(id).area) variants.set(id,g) }
    const times=g=>list.filter(o=>o.colors.join()===g.colors.join()).length
    const ordered=[...variants.values()].sort((a,b)=>times(b)-times(a))
    // Used equally often, the colored one is the main one, not its black or white copy.
    const colored=ordered.findIndex(g=>vivid(g) && times(g)===times(ordered[0]))
    if(colored>0) ordered.unshift(...ordered.splice(colored,1))
    for(const g of ordered.slice(0,3)) if(!chosen.some(c=>same(c,g))) chosen.push({...g,score})
    if(chosen.length>=limit) break
  }
  return pdfSymbol(chosen.slice(0,limit))
}

// A group as an SVG without a background.
function pdfLogoSvg({shapes,box}) {
  const pad=Math.max(0,...shapes.map(s=>s.stroke ? s.line/2 : 0))
  const [x0,y0]=[box[0]-pad,box[1]-pad], w=box[2]-box[0]+2*pad, h=box[3]-box[1]+2*pad
  const k=1000/Math.max(w,h), round=v=>+v.toFixed(2), color=c=>/^#[0-9a-f]{6}$/i.test(c) ? c : '#000000'
  const defs=[], clips=new Map()
  const outline=path=>{
    let d=''
    for(let i=0;i<path.length;i+=2) d+=path[i]+path[i+1].map((v,j)=>round((v-(j%2 ? y0 : x0))*k)).join(' ')
    return d
  }
  const clipId=(d,evenodd)=>{
    const key=d+!!evenodd
    if(!clips.has(key)) {
      clips.set(key,'c'+clips.size)
      defs.push(`<clipPath id="${clips.get(key)}"><path d="${d}"${evenodd ? ' clip-rule="evenodd"' : ''}/></clipPath>`)
    }
    return clips.get(key)
  }
  const body=shapes.map(s=>{
    const d=outline(s.path), around=s.clips.map(c=>clipId(outline(c.path),c.evenodd))
    if(s.cut) around.push(clipId(outline(['M',[s.cut[0],s.cut[1]],'L',[s.cut[2],s.cut[1]],'L',[s.cut[2],s.cut[3]],'L',[s.cut[0],s.cut[3]],'Z',[]])))
    let paint=s.fill ? color(s.fill) : 'none'
    if(s.gradient) {
      const {type,stops,from,to,r0,r1,m}=s.gradient, id='g'+defs.length
      const matrix=[m[0]*k,m[1]*k,m[2]*k,m[3]*k,(m[4]-x0)*k,(m[5]-y0)*k].map(v=>+v.toFixed(5)).join(' ')
      const place=type==='axial' ? `x1="${from[0]}" y1="${from[1]}" x2="${to[0]}" y2="${to[1]}"` : `cx="${to[0]}" cy="${to[1]}" r="${r1}" fx="${from[0]}" fy="${from[1]}" fr="${r0}"`
      const tag=type==='axial' ? 'linearGradient' : 'radialGradient'
      defs.push(`<${tag} id="${id}" gradientUnits="userSpaceOnUse" ${place} gradientTransform="matrix(${matrix})">${stops.map(([at,c])=>`<stop offset="${at}" stop-color="${color(c)}"/>`).join('')}</${tag}>`)
      paint=`url(#${id})`
    }
    return around.map(id=>`<g clip-path="url(#${id})">`).join('')+`<path d="${d}" fill="${paint}"${s.evenodd ? ' fill-rule="evenodd"' : ''}${s.alpha[0]<1 ? ` fill-opacity="${round(s.alpha[0])}"` : ''}`+
      (s.stroke ? ` stroke="${color(s.stroke)}" stroke-width="${round(Math.max(.1,s.line*k))}" stroke-linecap="${['butt','round','square'][s.cap] || 'butt'}" stroke-linejoin="${['miter','round','bevel'][s.join] || 'miter'}" stroke-miterlimit="${s.miter}"`+
        (s.dash ? ` stroke-dasharray="${s.dash.map(v=>round(v*k)).join(' ')}"` : '')+(s.alpha[1]<1 ? ` stroke-opacity="${round(s.alpha[1])}"` : '') : '')+'/>'+'</g>'.repeat(around.length)
  }).join('')
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${round(w*k)}" height="${round(h*k)}" viewBox="0 0 ${round(w*k)} ${round(h*k)}">${defs.length ? '<defs>'+defs.join('')+'</defs>' : ''}${body}</svg>`
}

// The shapes of a drawing with their brightness and box, and whether one lies inside another.
function pdfLogoInks(svg) {
  const shapes=[...svg.matchAll(/<path d="([^"]*)" fill="([^"]*)"(?:[^>]*? stroke="([^"]*)")?/g)].map(([,d,fill,stroke])=>{
    const n=(d.match(/-?[\d.]+/g) || []).map(Number), xs=n.filter((_,i)=>i%2===0), ys=n.filter((_,i)=>i%2), c=(fill==='none' ? stroke : fill) || ''
    const light=/^#[0-9a-f]{6}$/i.test(c) ? parseInt(c.slice(1,3),16)*.3+parseInt(c.slice(3,5),16)*.59+parseInt(c.slice(5),16)*.11 : 128
    return {light,box:[xs,ys].flatMap(v=>[v.reduce((a,b)=>Math.min(a,b),1e9),v.reduce((a,b)=>Math.max(a,b),-1e9)])}
  })
  const inside=(a,b)=>a[0]>=b[0] && a[1]<=b[1] && a[2]>=b[2] && a[3]<=b[3]
  const outer=(own,other)=>shapes.some(s=>own(s.light) && !shapes.some(o=>other(o.light) && inside(s.box,o.box)))
  return {shapes,white:outer(l=>l>235,l=>l<=235),dark:outer(l=>l<60,l=>l>=60)}
}
// White letters next to a colored mark get lost on a light tile. With black in the drawing neither tile is better.
// White inside a colored shape is a part of the mark and says nothing.
function pdfLogoForDark(svg) {
  const {shapes,white}=pdfLogoInks(svg)
  return white && !shapes.some(s=>s.light<45)
}
// Dark letters next to a bright mark get lost on a dark tile. Dark on a colored badge is seen anywhere.
function pdfLogoForLight(svg) {
  const {white,dark}=pdfLogoInks(svg)
  return dark && !white
}

// ABCDEF+HelveticaNeue-BoldItalic → Helvetica Neue
function pdfFontFamily(name) {
  let family=String(name || '').replace(/^[A-Z]{6}\+/,'').replace(/^\*|#20/g,' ').replace(/[^\p{L}\p{N} ,_-]+/gu,' ').replace(/-Identity-[HV]$/,'').trim()
  if(/^(?:g_d\d|CIDFont|F\d+$|T\d|TT\d|Type3|font\d)|wingdings|dingbats|^symbol|awesome|icons?\b|emoji|OCR$/i.test(family)) return ''
  const style='(?:thin|hairline|extra ?light|ultra ?light|light|regular|roman|normal|plain|caps|book|text|medium|semi ?bold|demi ?bold|demi|extra ?bold|ultra ?bold|bold|black|heavy|italic|ital|it|oblique|obl|condensed|cond|variable|vf|bd|rg|md|lt|blk|sb|w\\d|\\d{3})'
  // Some foundries put the weight on both sides of the hyphen: TheSansLight-Plain. Trial files are called Test.
  family=family.replace(/^Test(?=[A-Z])/,'').replace(/(?:Extra|Semi|Demi|Ultra)?(?:Light|Bold|Black|Condensed)+(?=-(?:Plain|Caps|Italic|Bold))/,'')
  family=family.split(',')[0].replace(new RegExp('[-_ ](?:'+style+'[-_ ]?)+$','i'),'').replace(/(?:PSMT|PS|MT)$/,'').replace(new RegExp('[-_](?:'+style+'[-_ ]?)+$','i'),'').replace(/([a-z])(?:PSMT|PS|MT)$/,'$1')
  return family.replace(/[-_]+/g,' ').replace(/([a-z])([A-Z])/g,'$1 $2').replace(/([A-Z]{2,})([A-Z][a-z])/g,'$1 $2').replace(/\s+(?:LT ?Std|Std|LT ?Pro|OTF|TTF)$/,'').trim().slice(0,80)
}
// Headings are the largest type that is really used, the body is what most of the text is set in.
function pdfFonts(pages) {
  const families=new Map()
  for(const page of pages) for(const {name,size,count} of page.fonts || []) {
    const family=pdfFontFamily(name)
    if(!family) continue
    const f=families.get(family) || {family,count:0,sizes:new Map(),on:new Map()}
    f.count+=count
    f.on.set(page,Math.max(size,f.on.get(page) || 0))
    f.sizes.set(size,(f.sizes.get(size) || 0)+count)
    families.set(family,f)
  }
  const all=[...families.values()].sort((a,b)=>b.count-a.count)
  if(!all.length) return {heading:'',body:'',all:[]}
  const total=all.reduce((n,f)=>n+f.count,0), body=all[0]
  const sizes=[...body.sizes].sort((a,b)=>b[1]-a[1])[0][0]
  // The family that leads the most pages; a big specimen on one page does not make a heading font.
  const tops=pages.map(p=>Math.max(0,...all.map(f=>f.on.get(p) || 0)))
  const big=f=>pages.filter((p,i)=>tops[i]>sizes*1.25 && f.on.get(p)===tops[i]).length
  const heading=all.filter(f=>f.count>=Math.max(6,total*.005)).sort((a,b)=>big(b)-big(a))[0] || body
  return {heading:(big(heading) ? heading : body).family,body:body.family,all:all.map(f=>f.family)}
}

// Flat fills of a page by the area they cover. Photos and white paper do not count.
function pdfFills({width,height,shapes}) {
  const areas=new Map()
  for(const s of shapes) {
    if(typeof s.fill!=='string' || s.alpha[0]<.95) continue
    const channels=s.fill.slice(1).match(/../g).map(c=>parseInt(c,16))
    if(Math.min(...channels)>247 || Math.max(...channels)<24) continue
    areas.set(s.fill,(areas.get(s.fill) || 0)+(s.box[2]-s.box[0])*(s.box[3]-s.box[1]))
  }
  return [...areas].filter(([,a])=>a>=width*height*.0015).sort((a,b)=>b[1]-a[1]).slice(0,24).map(([c])=>c)
}

// Reads the chosen pages once more for the drawing alone: pictures are skipped, so it is quick.
// Gives the logos as materials of a kit, the fonts, and to every page the colors of its fills.
async function readPdfBrand(pages, active) {
  const file=pages[0]?.cropSource?.file
  if(!file) return
  const doc=await loadPdf(file,null,1)
  try {
    const {OPS}=await import('../assets/pdf.min.mjs'), layers=await doc.getOptionalContentConfig(), read=[]
    for(const page of pages) {
      const source=await doc.getPage(page.n), ops=await source.getOperatorList()
      if(!active()) return
      const lookup=id=>[source.commonObjs,source.objs].find(store=>id && store.has(id))?.get(id)
      const view=source.getViewport({scale:1}), {items}=await source.getTextContent()
      const drawn={...pdfShapes(ops,OPS,view,lookup,group=>layers.isVisible(group)),n:page.n,text:page.text,refused:pdfRefused(items,view)}
      source.cleanup()
      page.fills=pdfFills(drawn)
      if(drawn.shapes.length>6000) drawn.shapes=[]
      read.push(drawn)
    }
    const logos=[]
    let named=0
    for(const {box,page,colors,role,...logo} of pdfLogos(read)) {
      const svg=pdfLogoSvg({...logo,box})
      const img=await decodeArtwork(new File([svg],'logo.svg',{type:'image/svg+xml'}),'SVG').catch(()=>null)
      if(!img) continue
      const entry=brandEntry(img,role ? english('brandImport.symbol') : english('flow.logo')+(named++ ? ' '+named : ''),page.n)
      // The best one is chosen, the rest wait for a person.
      logos.push({entry:{...entry,svg,...(role && {role}),...(logos.length && {selected:false})},colors,box:box.map((v,i)=>1000*v/(i%2 ? page.height : page.width))})
    }
    const {heading,body}=pdfFonts(read)
    return {logos,fonts:{heading,body}}
  } finally { await doc.destroy() }
}
// A logo the model has cut out of the same place is the one already found.
function samePdfLogo(logos, page, box) {
  const area=b=>Math.max(0,b[2]-b[0])*Math.max(0,b[3]-b[1])
  return logos.find(l=>{
    if(l.entry.page!==page) return false
    const common=area([Math.max(l.box[0],box[0]),Math.max(l.box[1],box[1]),Math.min(l.box[2],box[2]),Math.min(l.box[3],box[3])])
    return common>(area(l.box)+area(box)-common)*.5
  })
}
