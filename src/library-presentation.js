// User-owned cards only. Never persist a selection or derive keys from titles.
const libraryPresentation = (() => {
  const titleOf = p => p.title || p.name || tr('library.untitled')
  const paletteOf = p => [...new Set((p.colors || []).filter(c => /^#[a-f0-9]{6}$/i.test(c)))]
  function brandSquare(p) {
    const colors = paletteOf(p).slice(0,5), entry = p.entries?.find(e => !e.role && (e.thumb || uploads.has(e.uploadId)))
    const src = p.mark && uploads.has(p.mark) ? assetThumb(p.mark) :
      entry && (uploads.has(entry.uploadId) ? assetThumb(entry.uploadId) : entry.thumb)
    const name = titleOf(p), initials = Array.from(name.trim().split(/\s+/).slice(0,2).map(s=>Array.from(s)[0]).join('')).slice(0,2).join('').toUpperCase()
    return '<span class="kitStamp" aria-hidden="true"><span class="kitGlyph">' +
      (src && /^(data:image\/|blob:)/i.test(src) ? '<img alt="" src="'+esc(src)+'">' : esc(initials || '·')) +
      '</span>' + (colors.length ? '<span class="kitColors">'+colors.map(c=>'<i style="background:'+c+'"></i>').join('')+'</span>' : '')+'</span>'
  }
  function caseCover(entry,jobs) {
    if (!entry) return ''
    const {p,i}=entry, shown=p.frames.filter(f=>f.show !== false).slice(0,3)
    const slides=shown.map(f=>shelfImage(jobs, portfolioShot(f)))
    return '<div class="recentCase">'+btn('project:'+i,'<span class="coverStory">'+brandSquare(p)+
        '<strong>'+esc(titleOf(p))+'</strong><small>'+frameCount(p.frames.length)+'</small></span>'+
        slides.map(s=>'<span class="coverPhoto">'+s+'</span>').join(''),
        'caseSpread projectRow coverCount'+slides.length,tr('library.openCase',{name:titleOf(p)}))+'</div>'
  }
  function portfolio(f,i) {
    const s=portfolioShot(f)
    const size=(value,fallback)=>Number.isFinite(Number(value)) && Number(value)>0 ? Math.round(Number(value))||1 : fallback
    const w=size(s.w,4), h=size(s.h,3)
    return '<div class="card folioPhoto" data-ratio="'+(w/h)+'">'+
      btn('frame:'+i,'<img width="'+w+'" height="'+h+'" alt="'+esc(s.name)+'" src="'+thumb(s,true)+'">','','')+'</div>'
  }
  // Every node obeys width = ratio * height + offset. The offset accounts for
  // the same fixed gutter on either axis, so no image needs a crop or stretch.
  // Explore small ordered mosaics (up to four photos), then choose the one that
  // uses the presentation area well without reducing another photo to a sliver.
  function folioTrees(ratios,gap,start=0) {
    if(ratios.length===1)return [{ratio:ratios[0],offset:0,index:start}]
    const trees=[]
    for(let i=1;i<ratios.length;i++) {
      for(const a of folioTrees(ratios.slice(0,i),gap,start))for(const b of folioTrees(ratios.slice(i),gap,start+i)) {
        trees.push({axis:'x',a,b,ratio:a.ratio+b.ratio,offset:a.offset+b.offset+gap})
        const ratio=1/(1/a.ratio+1/b.ratio)
        trees.push({axis:'y',a,b,ratio,offset:ratio*(a.offset/a.ratio+b.offset/b.ratio-gap)})
      }
    }
    return trees
  }
  function folioRectangles(tree,x,y,w,h,gap,out=[]) {
    if(tree.index!==undefined){out.push({index:tree.index,x,y,w,h});return out}
    const {a,b}=tree
    if(tree.axis==='x') {
      const width=a.ratio*h+a.offset
      folioRectangles(a,x,y,width,h,gap,out)
      folioRectangles(b,x+width+gap,y,w-width-gap,h,gap,out)
    }else {
      const height=(w-a.offset)/a.ratio
      folioRectangles(a,x,y,w,height,gap,out)
      folioRectangles(b,x,y+height+gap,w,h-height-gap,gap,out)
    }
    return out
  }
  function folioMosaic(ratios,width,height,gap) {
    let best=null
    for(const tree of folioTrees(ratios,gap)) {
      const h=Math.min(height,(width-tree.offset)/tree.ratio), w=tree.ratio*h+tree.offset
      if(!(h>0&&w>0))continue
      const rects=folioRectangles(tree,0,0,w,h,gap)
      if(rects.some(r=>Math.min(r.w,r.h)<=0))continue
      const areas=rects.map(r=>r.w*r.h), total=areas.reduce((n,v)=>n+v,0)
      const balance=Math.min(...areas)/(total/areas.length)
      const shortest=Math.min(...rects.map(r=>Math.min(r.w,r.h)))
      const score=total*Math.pow(balance,.5)*Math.min(1,shortest/100)
      if(!best||score>best.score)best={w,h,rects,score}
    }
    return best
  }
  // Where the photos stand in this order, and how tall the wall is.
  function folioPlaces(ratios,width,height,gap) {
    // Keep consecutive pages balanced; avoid orphaning a single photo.
    const groups=Math.ceil(ratios.length/4), mosaics=[], places=[]
    const add=(from,count)=>{
      const mosaic=folioMosaic(ratios.slice(from,from+count),width,height,gap)
      if(!mosaic&&count>1){for(let i=0;i<count;i++)add(from+i,1);return}
      if(mosaic)mosaics.push({from,...mosaic})
    }
    for(let i=0,from=0;i<groups;i++) {
      const count=Math.floor(ratios.length/groups)+(i<ratios.length%groups?1:0)
      add(from,count);from+=count
    }
    const total=mosaics.reduce((sum,m)=>sum+m.h,0)+Math.max(0,mosaics.length-1)*gap
    let y=Math.max(0,(height-total)/2)
    for(const m of mosaics) {
      const x=(width-m.w)/2
      for(const r of m.rects)places[m.from+r.index]={x:x+r.x,y:y+r.y,w:r.w,h:r.h}
      y+=m.h+gap
    }
    return {places,height:Math.max(height,Math.ceil(total))}
  }
  // The place a point asks for. Beside the photos it is the nearest one, above them the first, below them the last.
  // The place taken now holds on a little longer, so a hand on the border does not make the wall flicker.
  function placeAt(places,x,y,now) {
    if(y<Math.min(...places.map(r=>r.y)))return 0
    if(y>Math.max(...places.map(r=>r.y+r.h)))return places.length-1
    const far=places.map((r,i)=>Math.hypot(Math.max(r.x-x,0,x-r.x-r.w),Math.max(r.y-y,0,y-r.y-r.h))-(i===now?8:0))
    return far.indexOf(Math.min(...far))
  }
  const moved=(list,from,to)=>{const next=list.slice();next.splice(to,0,next.splice(from,1)[0]);return next}
  let folioObserver, folio=null
  function mountPortfolio(root) {
    folioObserver?.disconnect()
    folio?.cancel()
    folio=null
    const board=root.querySelector('.board.portfolio')
    if(!board)return
    let photos=[...board.querySelectorAll('.folioPhoto')]
    if(!photos.length)return
    const button=el=>el.firstElementChild
    const frameOf=new Map(photos.map(el=>[el,project.frames[Number(button(el).dataset.do.split(':')[1])]]))
    let last='', size=null, held=null
    const put=(el,r)=>{
      if(!r)return
      el.style.setProperty('--folio-left',r.x+'px')
      el.style.setProperty('--folio-top',r.y+'px')
      el.style.setProperty('--folio-width',r.w+'px')
    }
    const wall=list=>folioPlaces(list.map(el=>Number(el.dataset.ratio)),size.width,size.height,size.gap)
    const arrange=(list=photos)=>{
      const {places,height}=wall(list)
      list.forEach((el,i)=>{
        if(el!==held?.photo)return put(el,places[i])
        put(held.slot,places[i])
        held.slot.style.height=places[i]?.h+'px'
      })
      board.style.height=height+'px'
    }
    const layout=()=>{
      if(!board.isConnected||root.hidden){folioObserver?.disconnect();held?.end();return}
      const width=board.clientWidth
      if(!width)return
      const gap=parseFloat(getComputedStyle(board).columnGap)||12
      const top=board.getBoundingClientRect().top-root.getBoundingClientRect().top+root.scrollTop
      const bottom=parseFloat(getComputedStyle(root).paddingBottom)||0
      const height=Math.max(200,Math.min(850,window.innerHeight-Math.max(0,root.getBoundingClientRect().top)-top-bottom))
      const key=[width,height,gap].join(':')
      if(key===last)return
      last=key
      size={width,height,gap}
      // A scroll bar that comes or goes while a photo is in the hand changes the width too.
      if(held)held.again()
      else arrange()
    }
    // The photos glide from where they are seen now to their places in this order.
    const settle=list=>{
      const focus=board.contains(document.activeElement) && document.activeElement
      const box=board.getBoundingClientRect(), seen=photos.map(el=>[el,el.getBoundingClientRect()])
      if(list.some((el,i)=>el!==photos[i])) {
        photos=list
        board.append(...photos)
        if(focus)focus.focus({preventScroll:true})
      }
      for(const [el,r] of seen) {
        el.style.transition='none';el.style.translate=''
        put(el,{x:r.left-box.left,y:r.top-box.top,w:r.width})
      }
      board.offsetWidth
      for(const [el] of seen)el.style.transition=''
      arrange()
      for(const el of photos)button(el).dataset.do='frame:'+project.frames.indexOf(frameOf.get(el))
    }
    const commit=list=>{
      const shown=new Set(frameOf.values()), before=project.frames.slice()
      if([...shown].some(f=>!before.includes(f)))return overview()
      // Frames kept out of the portfolio stay at their own numbers.
      let i=0
      const after=before.map(f=>shown.has(f)?frameOf.get(list[i++]):f)
      const history=orders.get(project) || {undo:[]}
      orders.set(project,{undo:[...history.undo,{before,after}].slice(-60),redo:[]})
      writeOrder(after)
      settle(list)
    }
    // Drag a photo anywhere on the wall: the others make room and a frame shows its place. A click opens the versions.
    const grab=(e,photo)=>{
      if(!e.isPrimary || e.button!==0 || e.ctrlKey || held)return
      const id=e.pointerId, from=photos.indexOf(photo), stop=new AbortController(), {signal}=stop
      let point=e, start=null, base=null, to=from, timer=0
      const at=()=>{const box=board.getBoundingClientRect();return [point.clientX-box.left,point.clientY-box.top]}
      const follow=()=>{
        const [x,y]=at()
        photo.style.translate=(x-start[0])+'px '+(y-start[1])+'px'
        const next=placeAt(base,x,y,to)
        if(next!==to){to=next;arrange(moved(photos,from,to))}
      }
      // Near the top or the bottom edge the wall scrolls under the hand.
      const scroll=()=>{
        const box=root.getBoundingClientRect(), top=Math.max(0,box.top), bottom=Math.min(innerHeight,box.bottom), y=point.clientY
        const step=y<top+56 ? y-top-56 : y>bottom-56 ? y-bottom+56 : 0
        if(step){root.scrollTop+=Math.max(-14,Math.min(14,step/4));follow()}
        timer=requestAnimationFrame(scroll)
      }
      // drop: true puts the photo down, false is a lost pointer, nothing means the button is still held.
      const end=drop=>{
        stop.abort()
        cancelAnimationFrame(timer)
        if(!held)return
        const {slot}=held
        held=null
        slot.remove()
        photo.classList.remove('lifted')
        photo.classList.add('landing')
        setTimeout(()=>photo.classList.remove('landing'),200)
        if(board.isConnected)drop && to!==from ? commit(moved(photos,from,to)) : settle(photos)
        // The click that follows the drag must not open the photo, even when Escape came before the button went up.
        const quiet=()=>addEventListener('click',ev=>{ev.preventDefault();ev.stopImmediatePropagation()},{capture:true,once:true,signal:AbortSignal.timeout(60)})
        if(drop)quiet()
        else if(drop===undefined)addEventListener('pointerup',quiet,{capture:true,once:true})
      }
      const lift=()=>{
        base=wall(photos).places
        if(base.length!==photos.length || photos.some((_,i)=>!base[i]))return stop.abort()
        point=e;start=at()
        const slot=document.createElement('div')
        slot.className='folioSlot'
        board.append(slot)
        held={photo,slot,end,again(){base=wall(photos).places;arrange(moved(photos,from,to))}}
        photo.classList.add('lifted');photo.setPointerCapture(id)
        arrange()
        timer=requestAnimationFrame(scroll)
      }
      addEventListener('pointermove',ev=>{
        if(ev.pointerId!==id || !held && Math.hypot(ev.clientX-e.clientX,ev.clientY-e.clientY)<6)return
        if(!held)lift()
        if(!held)return
        point=ev
        follow()
      },{signal})
      addEventListener('pointerup',ev=>{if(ev.pointerId===id)end(true)},{signal})
      addEventListener('pointercancel',()=>end(false),{signal})
      addEventListener('blur',()=>end(false),{signal})
      addEventListener('keydown',ev=>{
        if(!held)return
        ev.preventDefault();ev.stopImmediatePropagation()
        if(ev.key==='Escape')end()
      },{signal,capture:true})
    }
    const keys=(e,photo)=>{
      if(!e.shiftKey || e.ctrlKey || e.metaKey || e.altKey || held)return
      const from=photos.indexOf(photo), end=photos.length-1
      const to={ArrowLeft:from-1,ArrowUp:from-1,ArrowRight:from+1,ArrowDown:from+1,Home:0,End:end}[e.key]
      if(to===undefined)return
      e.preventDefault()
      if(to<0 || to>end || to===from)return
      commit(moved(photos,from,to))
      photo.scrollIntoView({block:'nearest'})
    }
    const index=el=>project.frames.indexOf(frameOf.get(el))
    folio={
      cancel:()=>held?.end(),
      // False when the wall no longer shows the frames of the case.
      follow() {
        if(!board.isConnected || photos.some(el=>index(el)<0))return false
        settle(photos.slice().sort((a,b)=>index(a)-index(b)))
        return true
      },
    }
    layout()
    folioObserver=new ResizeObserver(layout)
    folioObserver.observe(root)
    folioObserver.observe(board)
    if(photos.length>1)for(const photo of photos) {
      photo.onpointerdown=e=>grab(e,photo)
      photo.onkeydown=e=>keys(e,photo)
      button(photo).setAttribute('aria-keyshortcuts','Shift+ArrowLeft Shift+ArrowRight Shift+Home Shift+End')
    }
  }
  // One record per move, kept until the page closes. A record applies only while the case is in the order it left.
  const orders=new WeakMap()
  function writeOrder(list) {
    project.frames.splice(0,project.frames.length,...list)
    markDirty()
  }
  function undoOrder(redo=false) {
    const history=page==='board' && !dlg.open && orders.get(project), list=history && (redo ? history.redo : history.undo)
    if(!list?.length)return false
    const step=list.at(-1), [now,next]=redo ? [step.before,step.after] : [step.after,step.before]
    if(now.length!==project.frames.length || now.some((f,i)=>f!==project.frames[i])){orders.delete(project);return false}
    list.pop()
    const other=redo ? history.undo : history.redo
    other.push(step)
    writeOrder(next)
    if(!project.folio || !folio?.follow())overview()
    return true
  }
  return {brandSquare,caseCover,portfolio,mountPortfolio,undoOrder}
})()

const libraryGroups=(()=>{
  let area,bar,selection=new Set(),anchorEntry=null,lastContext,undoEntry=null,picking=false
  const selector='.recentCase .projectRow[data-do^="project:"], .board:not(.portfolio) .card > button[data-do^="frame:"]'
  const cards=()=>area ? Array.from(area.querySelectorAll(selector)) : []
  const entry=b=>{const [kind,id]=b.dataset.do.split(':');return kind==='project'?projects[+id]:project.frames[+id]}
  const owners=()=>new Map(projects.flatMap(p=>p.frames.map(f=>[f,p])))
  const labels=()=>({move:tr('library.moveToCase'),brand:tr('library.applyBrandKit'),delete:tr('hdri.delete')})
  const say=(message)=>toast(message)
  function choose(b,extend=false,range=false) {
    const x=entry(b), list=cards().map(entry).filter(Boolean)
    if(!x)return
    // Shift only ever adds: the cards between the last chosen one and this one join what is selected.
    if(range && x!==anchorEntry && list.includes(anchorEntry)) {
      const a=list.indexOf(anchorEntry), n=list.indexOf(x)
      list.slice(Math.min(a,n),Math.max(a,n)+1).forEach(v=>selection.add(v))
    }else {
      if(!extend && !range)selection.clear()
      if((extend || range) && selection.has(x))selection.delete(x);else selection.add(x)
      anchorEntry=x
    }
    paint()
  }
  function paint() {
    if(!area?.isConnected || !bar?.isConnected)return
    for(const b of cards()){
      const on=selection.has(entry(b))
      b.classList.toggle('groupChosen',on);b.setAttribute('aria-pressed',String(on))
    }
    const active=picking || selection.size, glyph={move:'FolderOpen',brand:'SwatchBook',delete:'Trash2'}
    const button=(k,label,image,off)=>'<button type="button" data-group="'+k+'"'+(off?' disabled':'')+'>'+(image?icon(image,16):'')+label+'</button>'
    const show=!!active
    if(show && bar.hidden)bar.classList.add('entering')
    if(!show && !bar.hidden && bar.firstChild)leaveCopy(bar)
    bar.hidden=!show
    area.querySelector('[data-do=selectFrames]')?.classList.toggle('on',picking)
    bar.innerHTML=(active?'<strong>'+(selection.size?tr('library.selected',{count:selection.size}):tr('library.selectHint'))+'</strong>'+
      (selection.size<cards().length?button('all',tr('library.selectAll')):'')+
      Object.entries(labels()).map(([k,v])=>button(k,v,glyph[k],!selection.size)).join(''):'')+
      (active?'<button type="button" class="ico" data-group="close" title="'+tr('library.clearSelection')+'" aria-label="'+tr('library.clearSelection')+'">'+icon('X',16)+'</button>':'')
  }
  function mount(root) {
    const next=root.querySelector('.shelf') || root
    const context=page==='board'?project: (landing?'home':myCases?'cases':next.querySelector('h1')?.textContent)
    if(context!==lastContext || root.querySelector('.board.portfolio')){selection.clear();anchorEntry=null;picking=false;lastContext=context}
    area=next
    selection=new Set([...selection].filter(x=>cards().some(b=>entry(b)===x)))
    if(!cards().length){bar=null;return}
    bar=document.createElement('div');bar.className='groupBar';bar.setAttribute('role','toolbar')
    bar.setAttribute('aria-label',tr('library.selectionActions'))
    // The bar takes a place that is already there: the note of the board or the heading of a shelf. Cards do not move.
    const tools=next.querySelector('.boardTools')
    if(tools)tools.append(bar);else next.prepend(bar)
    bar.onclick=e=>{
      const action=e.target.closest('[data-group]')?.dataset.group
      if(action==='close')toggle(false)
      else if(action==='all'){selection=new Set(cards().map(entry).filter(Boolean));paint()}
      else if(action)open(action)
    }
    paint()
  }
  const live=()=>!!area?.isConnected && !area.closest('[hidden]') && !dlg.open
  document.addEventListener('click',e=>{
    if(!live())return
    if(suppressClick){e.preventDefault();e.stopImmediatePropagation();return}
    const b=e.target.closest(selector)
    if(b && area.contains(b) && (picking || e.metaKey || e.ctrlKey || e.shiftKey)){
      e.preventDefault();e.stopImmediatePropagation();choose(b,picking||e.ctrlKey||e.metaKey,e.shiftKey)
    }else if(!e.target.closest('.groupBar') && selection.size && !picking){
      selection.clear();paint()
    }
  },true)
  // Selection mode of the case grid: every click picks a frame instead of opening it.
  function toggle(on=!picking) {
    picking=on
    if(!on)selection.clear()
    paint()
  }
  document.addEventListener('keydown',e=>{
    if(!live() || e.target.closest('input,textarea,select,[contenteditable=true]'))return
    const b=e.target.closest(selector), list=cards()
    if(!b && !((selection.size || picking) && (area.contains(e.target) || e.target===document.body)))return
    const mod=e.ctrlKey || e.metaKey
    if(mod && e.key.toLowerCase()==='a'){e.preventDefault();selection=new Set(list.map(entry).filter(Boolean));paint();return}
    if(b && (e.key===' ' || (e.key==='Enter' && (mod||e.shiftKey)))){
      e.preventDefault();e.stopImmediatePropagation();choose(b,mod || !e.shiftKey,e.shiftKey);return
    }
    if(b && ['ArrowLeft','ArrowRight','ArrowDown','ArrowUp'].includes(e.key)){
      e.preventDefault()
      const step=e.key==='ArrowLeft'||e.key==='ArrowUp'?-1:1
      const dest=list[Math.min(list.length-1,Math.max(0,list.indexOf(b)+step))]
      if(e.shiftKey){anchorEntry??=entry(b);choose(dest,mod,true)}
      dest?.focus();return
    }
    if(e.key==='Escape'){picking=false;selection.clear();paint()}
    // On a Mac the main delete key is Backspace.
    if((e.key==='Delete'||(e.key==='Backspace'&&!mod&&!e.altKey&&!e.shiftKey))&&selection.size){e.preventDefault();open('delete')}
  },true)
  let drag
  function endDrag(){drag?.box.remove();drag=null}
  document.addEventListener('pointerdown',e=>{
    if(!live() || !e.isPrimary || e.button!==0 || !area.contains(e.target))return
    // On the grid of a case the box may start right on a photo; a click without a drag still opens it.
    const onCard=page==='board' && e.pointerType!=='touch' && e.target.closest(selector)
    if(!onCard && (e.target.closest('button,input,select,a,textarea,.groupBar') ||
      !e.target.closest('.board:not(.portfolio),.caseLinks,.homeLead,.savedCases')))return
    const box=document.createElement('div')
    box.className='groupMarquee';box.hidden=true;document.body.append(box)
    drag={box,id:e.pointerId,x:e.clientX,y:e.clientY,base:e.ctrlKey||e.metaKey||e.shiftKey||picking?new Set(selection):new Set()}
    if(!onCard)e.preventDefault()
  })
  document.addEventListener('dragstart',e=>{if(page==='board' && e.target.closest?.('.board'))e.preventDefault()})
  document.addEventListener('pointermove',e=>{
    if(!drag || drag.id!==e.pointerId)return
    if(!live()){endDrag();return}
    if(Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<5 && drag.box.hidden)return
    const l=Math.min(drag.x,e.clientX),t=Math.min(drag.y,e.clientY),r=Math.max(drag.x,e.clientX),b=Math.max(drag.y,e.clientY)
    Object.assign(drag.box.style,{left:l+'px',top:t+'px',width:(r-l)+'px',height:(b-t)+'px'});drag.box.hidden=false
    selection=new Set(drag.base)
    for(const card of cards()){const q=card.getBoundingClientRect();if(q.width>0 && q.left<=r && q.right>=l && q.top<=b && q.bottom>=t)selection.add(entry(card))}
    paint()
  })
  let suppressClick=false
  document.addEventListener('pointerup',()=>{if(drag&&!drag.box.hidden){anchorEntry=cards().map(entry).filter(x=>selection.has(x)).at(-1);suppressClick=true;setTimeout(()=>suppressClick=false,0)}endDrag()})
  document.addEventListener('pointercancel',endDrag);window.addEventListener('blur',endDrag)
  document.addEventListener('contextmenu',e=>{
    const b=e.target.closest(selector)
    if(!live() || !b || !area.contains(b))return
    // The actions live in one bar above the cards, so a right click only selects the card.
    e.preventDefault()
    if(!selection.has(entry(b)))choose(b)
  })
  const name=x=>x.title || x.name || tr('library.untitled')
  function pickData(chosen) {
    const parent=owners(), whole=new Set(chosen.filter(p=>projects.includes(p)))
    const wanted=new Set(chosen.flatMap(x=>whole.has(x)?x.frames:parent.has(x)?[x]:[]))
    return {whole,wanted,parent,missing:chosen.some(x=>!whole.has(x)&&!parent.has(x))}
  }
  const busy=p=>p && (p.frames.some(f=>f.rendering) || (shooting && project===p))
  function dirtyUndo() {undoEntry=null;$('#toast button')?.remove()}
  // The message of a group action carries its undo, wherever the person has gone since.
  const sayDone=message=>toast(message,()=>{if(dlg.open)dlg.close();if(page==='editor')undo(true);else open('undo')})
  // An undo only reverses this operation, and expires before other workspace
  // writes. It never restores an old snapshot over newer manual edits.
  function journal(){
    const undos=[]
    // An image that has come since the action stays: as a version, and also in the frame when the action gave it only a new name.
    const putBack={
      history(f,old,count) {
        if(f.selected>=count)f.selected-=count-old.length
        f.history=[...old,...f.history.slice(count)]
      },
      s(f,old,count,given) {
        if(f.s===given || unnamedState(old)!==unnamedState(given))f.s=old
        else takeName(f.s,old)
      },
    }
    return {set(o,k,v){const has=Object.hasOwn(o,k),old=o[k],count=v?.length;if(old===v)return;undos.push(()=>{if(putBack[k])putBack[k](o,old,count,v);else if(has)o[k]=old;else delete o[k]});o[k]=v},
      replace(a,newValues){const was=a.slice();undos.push(()=>a.splice(0,a.length,...was));a.splice(0,a.length,...newValues)},
      undo(){for(const fn of undos.reverse())fn()}}
  }
  function open(action) {
    if(action==='undo'){
      const fn=undoEntry;if(!fn)return;dirtyUndo();toast('');fn();selection.clear();markDirty();redraw();return
    }
    const chosen=[...selection], {whole,wanted,parent,missing}=pickData(chosen)
    if(missing || (!whole.size&&!wanted.size))return
    const affected=[...new Set([...whole,...[...wanted].map(f=>parent.get(f))])]
    if(affected.some(busy))return say(tr('flow.waitForGenerationToFinish'))
    const targets=projects.filter(p=>p.kind!=='draft' && !affected.includes(p))
    if(action==='brand'){
      const kits=[...[...brandKits].reverse(),...projects.filter(p=>p.kind!=='draft' && !affected.includes(p) && (p.mark || p.colors?.length)).map(caseKit)]
      if(!kits.length)return brandLibrary()
      return chooseCard(labels().brand,kits,kit=>kitFaceCard(kit),kit=>{
        const fresh=pickData(chosen)
        if(fresh.missing || affected.some(busy))return say(tr('library.listChangedSelectTheFramesAgain'))
        brandFrames(kit,[...wanted],[...affected].filter(p=>p.frames.every(f=>wanted.has(f))))
      })
    }
    const options=targets
    if(action==='move'&&!options.length)return say(tr('library.noDestinationCase'))
    const id={move:'caseMoveConfirm',delete:'caseDeleteConfirm'}[action]
    const summary='<p>'+esc(chosen.length===1?name(chosen[0].s||chosen[0]):tr('library.selected',{count:chosen.length}))+' · '+frameCount(wanted.size)+'</p>'
    const detail=action==='move'?tr('library.framesAndVersionsAreKeptTemplateElements'):tr('library.theSelectedFramesWillBeRemovedWith')
    const removed=affected.filter(p=>whole.has(p) || (action==='move'||action==='delete')&&p.kind==='draft'&&p.frames.every(f=>wanted.has(f)))
    modal(labels()[action],summary+(action!=='delete'?'<label>'+tr('library.destinationCase')+'<select id="groupTarget">'+options.map((p,i)=>'<option value="'+i+'">'+esc(name(p))+'</option>').join('')+'</select></label>':'')+
      '<p>'+detail+'</p>'+(removed.length?'<p>'+esc(tr('library.removedFromTheList',{names:removed.map(name).join(', ')}))+'</p>':'')+
      row(btn('close',tr('hdri.cancel'),'outline'),'<button type="button" class="primary" id="'+id+'">'+labels()[action]+'</button>'),null)
    $('#'+id).onclick=()=>{
      const fresh=pickData(chosen),dest=options[Number($('#groupTarget')?.value||0)]
      if(fresh.missing || fresh.wanted.size!==wanted.size || [...wanted].some(f=>fresh.parent.get(f)!==parent.get(f)) || affected.some(busy) ||
        (action==='move'&&(!projects.includes(dest)||busy(dest)))){dlg.close();say(tr('library.listChangedSelectTheFramesAgain'));return}
      const j=journal(), priorProject=project,priorFrame=cur,priorPage=page
      if(action==='move' && (dest.mark || dest.colors?.length)) {
        applyBrand([...wanted],{...kitBrand(caseKit(dest)),title:''},f=>parent.get(f),j,dest.frames.length)
        nameFrames([...wanted],caseBrandName(dest),()=>({kind:'case',frames:[...dest.frames,...wanted]}),j)
      }
      if(action==='delete'||action==='move'){
        for(const p of affected){
          const remaining=p.frames.filter(f=>!wanted.has(f));j.set(p,'frames',remaining)
          if(!remaining.includes(p.last))j.set(p,'last',remaining[0])
        }
        if(action==='move'){j.set(dest,'frames',[...dest.frames,...wanted]);j.set(dest,'opened',Date.now())}
        j.replace(projects,projects.filter(p=>!removed.includes(p)))
        if(!projects.length)j.replace(projects,[copy(emptyLibraryDemo)])
        // Keep a surviving source case open. In particular, moving the last
        // frame is not a request to leave or erase an explicitly created case.
        if(projects.includes(project)){
          if(!project.frames.includes(cur))cur=project.last || project.frames[0] || emptyLibraryDemo.frames[0]
        }else{
          project=(action==='move' && dest) || projects.find(p=>p.frames.length) || projects[0]
          cur=project.frames.includes(priorFrame)?priorFrame:(project.last || project.frames[0] || emptyLibraryDemo.frames[0])
          if(page==='board')page='projects'
        }
      }
      selection.clear();anchorEntry=null;dlg.close();markDirty()
      undoEntry=()=>{j.undo();project=priorProject;cur=priorFrame;page=priorPage}
      if(action==='delete')undoEntry.deleted=wanted
      redraw();sayDone(tr('export.done'))
    }
  }
  // The brand of a case, as a kit.
  const caseKit=p=>({title:p.name,entries:uploads.has(p.mark)?[{uploadId:p.mark}]:[],colors:p.colors || [],fonts:p.fonts})
  // fields: what else the brand setup of a case has changed, under the same undo.
  // go: closes the setup and opens the case. Until something can change, the person stays where they are.
  function brandFrames(kit,list,cases,{brand=kitBrand(kit),fields={},go,keep}={}) {
    if(brandJobs.has(kit))return say(kit.title+' · '+brandJobs.get(kit))
    // An unsaved frame belongs to a project that is not in the library yet.
    const parent=owners(), j=journal(), from=f=>parent.get(f) || cases[0]
    const withLogo=mark=>({...brand,mark,assets:[...new Set([mark,...brand.assets])]})
    if(list.length && !keep) {
      const trial=applyBrand(list.map(f=>({...f,from:from(f)})),brand,f=>f.from,{set:(o,k,v)=>{o[k]=v}})
      if(trial.kept===list.length)return kitChangesNothing(kit,brand,trial.own===trial.kept,{
        logo:mark=>brandFrames(kit,list,cases,{brand:withLogo(mark),fields,go}),
        keep:cases.length>0 && (()=>brandFrames(kit,list,cases,{brand,fields,go,keep:true})),
      })
    }
    go?.()
    const priorProject=project,priorFrame=cur,priorPage=page
    const {kept,own}=applyBrand(list,brand,from,j)
    nameFrames(list.filter(f=>f.s.items.some(o=>o.fromKit)),brand.title,from,j)
    for(const p of cases) {
      for(const [key,value] of Object.entries(fields))j.set(p,key,value)
      applyBrandToCase(p,brand,j)
      nameCase(p,brand.title,j)
    }
    selection.clear();anchorEntry=null;picking=false;markDirty()
    const back=()=>{j.undo();project=priorProject;cur=priorFrame;page=priorPage}
    undoEntry=back
    if(cases.length===1)undoEntry.of=cases[0]
    const noLogo=!brand.mark && brandKits.includes(kit), ownLogo=list.length>0 && list.every(f=>uploads.has(from(f).mark))
    redraw();sayDone([tr('library.brandKitApplied'),noLogo && ownLogo && tr('library.kitWithoutLogoYoursStays'),
      kept && (own===kept?tr('library.framesKeptOwn',{count:kept}):tr('library.framesKept',{count:kept}))].filter(Boolean).join('. '))
    // The kit goes on again with its new logo, so one undo still takes back all of it.
    if(noLogo && !ownLogo && !keep)askKitLogo(kit,tr('library.restOfTheKitIsApplied'),mark=>{
      dirtyUndo();back()
      brandFrames(kit,list,cases,{brand:withLogo(mark),fields})
    })
  }
  // setup: the brand setup of a case, which returns to the page it was opened from.
  function applyKit(kit,p,setup) {
    if(!(projects.includes(p) || temporary?.owner===p) || !brandKits.includes(kit))return
    if(busy(p))return say(tr('flow.waitForGenerationToFinish'))
    kit.id ||= crypto.randomUUID()
    brandFrames(kit,p.frames,[p],{...setup,go() {
      if(setup) {
        if(brief?.logoUrl)URL.revokeObjectURL(brief.logoUrl)
        brief=null
        page=setup.page
      } else if(project!==p || page!=='board') {project=p;cur=p.last && p.frames.includes(p.last)?p.last:p.frames[0];page='board';visitCase()}
    }})
  }
  // The keyboard undo on a page of cases or frames. The brand kits have nothing to take back. The editor stays on its frame.
  function undo(inEditor=false) {
    if(!undoEntry || dlg.open || !(inEditor || area?.isConnected && (cards().length || !area.querySelector('.kitBoard,.kitCards,.kitStart'))))return false
    if(inEditor) {
      const f=cur, back=undoEntry
      undoEntry=()=>{back();if(project.frames.includes(f)){cur=f;page='editor'}selected=null;obj=part=0}
    }
    open('undo');return true
  }
  // Looking through the frames of a case keeps the undo of its new kit.
  const undoes=p=>!!undoEntry && undoEntry.of===p
  // A deleted frame that the undo can still bring back.
  const restores=f=>!!undoEntry?.deleted?.has(f)
  return {mount,dirtyUndo,toggle,applyKit,undo,undoes,restores}
})()
