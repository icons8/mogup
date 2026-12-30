// A capability created only by Send in the local editor. The remote agent never
// supplies an image URL, file, prompt, project, item index or provider option.
(() => {
  let grant=null
  // Observed by the editor indicator only. Authorization alone is not a job.
  const runningFor=owner=>!!grant&&grant.owner===owner&&['pending','upload','decoding'].includes(grant.phase)
  const activity=()=>window.dispatchEvent(new Event('mogup-generation-activity'))
  const phase=(g,next)=>{g.phase=next;if(g===grant)activity()}
  const modes=()=>({frame:tr('dotGeneration.aNewVersionOfThe'),background:tr('dotGeneration.aNewBackground'),decal:tr('dotGeneration.newArtworkOnTheSelected')})
  function target(query){
    const t=String(query).trim()
    if(t.includes('?')||t.length>1800||/(?:all (?:the )?frames|(?:multiple|several) frames|casePlan)/i.test(t))return null
    if(russianRequests.includes(t)){
      const target=russianRequests.imageTarget(t)
      return target!=='photo'?target:typeof cur!=='undefined'&&cur?.shootMode==='background'?'background':'frame'
    }
    if(!/^(?:please\s+)*(?:generate|draw|create|render|process)\s/i.test(t))return null
    // "Create a case ... and generate a background" asks for new frames, not for an image on the open one.
    if(/^(?:please\s+)*create\s+(?:(?:an?|the|new)\s+)*(?:case|project|mock-?up)\b/i.test(t))return null
    if(/(?:(?:do not|don't) (?:generate|render)|without (?:AI|GPT|generat)|no AI\b|only 3d|3d only)/i.test(t))return null
    // Explicit placement beats a generic image noun; otherwise respect the
    // current Generation panel, without requiring a switch away from Dot.
    if(/as (?:an? )?\s*(?:decal|sticker|print|artwork)|apply\s.{0,44}(?:object|item|surface|body)/i.test(t))return 'decal'
    if(/(?:as|for|in) (?:a |the )?background|(?:only|just) (?:a |the )?background|background only/i.test(t))return 'background'
    if(/(?:whole|entire|full) frame/i.test(t))return 'frame'

    const m=t.match(/decal|sticker|\bprint|artwork|background|frame|image|photo|picture/i)
    return !m?null:/decal|sticker|print|artwork/i.test(m[0])?'decal':/background/i.test(m[0])?'background':/frame/i.test(m[0])?'frame':(typeof cur!=='undefined'&&cur?.shootMode==='background'?'background':'frame')
  }
  // The existing app-connected provider is an opt-in route on a NEW prompt,
  // never a fallback from a failed/quota-limited hosted generation.
  function backend(query){
    return /(?:using|with|via|through) (?:mogup(?:'s)? image (?:provider|generator)|chatgpt in mogup)/i.test(String(query))||russianRequests.mogupImageProvider(query)?'app':'dot'
  }
  // A sent request of another provider may already be charged: it waits in a hidden window, but is applied only in a visible one.
  function valid(g,seen=true){
    return g&&g===grant&&Date.now()<g.deadline&&page==='editor'&&(!seen||document.visibilityState!=='hidden')&&
      frameVisit===g.visit&&cur===g.owner&&project===g.project&&mcpSceneMutationStamp===g.stamp&&
      !drag&&!gesture&&!angleDrag&&!cur.rendering&&unnamedState(cur.s)===g.snapshot&&
      (g.kind!=='decal'||obj===g.item&&current()&&!current().hidden)
  }
  // A request from the person's own chat (g.keep) always gets its image: into its frame, or into the variants of that frame.
  const awaited=g=>g.keep?g===grant:valid(g,!g.other)
  const owned=g=>[...projects,temporary?.owner].some(p=>p?.frames.includes(g.owner))
  function dismiss(id){if(!grant||id!==grant.id)return;const g=grant;grant=null;activity();g.abort.abort();g.image?.close?.();g.image=null}
  function authorize(query,visit,via='app',keep=false){
    const kind=target(query);if(!kind)return null
    if(grant||shooting)throw Error(tr('dotGeneration.waitForTheCurrentGeneration'))
    if(page!=='editor'||document.visibilityState==='hidden'||visit!==frameVisit||cur.rendering)throw Error(tr('dotGeneration.anOpenFrameIsNeeded'))
    if(kind==='decal'&&(!current()?.layers?.logo||current().hidden||!current().kind))throw Error(tr('dotGeneration.selectAVisibleObjectFor'))
    // The selected model if it makes images. A request that came through Dot goes to ChatGPT first.
    const source=via==='dot'?null:modelCanGenerate()?connections[modelIndex]:connections.find(c=>c.provider==='codex'&&c.imageGeneration)||connections.find(c=>c.imageGeneration)
    if(via!=='dot'&&!source)throw Error(tr('dotGeneration.generationNeedsChatgptConnectedIn'))
    const other=source&&source.provider!=='codex'?source:null
    if(other&&kind==='decal'&&!other.transparentImages)throw Error(tr('dotGeneration.noTransparentArtwork',{name:other.name}))
    const snapshot=unnamedState(cur.s),owner=cur,pr=project,stamp=mcpSceneMutationStamp,item=obj
    if(!window.confirm(tr('dotGeneration.createOneRequestToIt',{value:modes()[kind],value2:via==='dot'?tr('dotGeneration.theGptImageGeneratorOf'):other?other.paid?tr('dotGeneration.paidByYourKey',{name:other.name}):tr('dotGeneration.usesYourPlan',{name:other.name}):tr('dotGeneration.theChatgptGeneratorInMogup')})))throw Error(tr('dotGeneration.generationCancelledTheFrameWas'))
    const id=crypto.randomUUID()
    grant={id,kind,query,via,keep:keep&&via==='app',other,visit,owner,source:copy(cur.s),project:pr,stamp,item,snapshot,deadline:Date.now()+300000,abort:new AbortController(),phase:'new'}
    if(!valid(grant)){dismiss(id);throw Error(tr('dotGeneration.theFrameHasChanged'))}
    return id
  }
  async function png(r){
    if(!r.ok)throw Error(r.status===409?'PROVIDER_BUSY':r.status===429?'IMAGE_QUOTA':r.status===401?'PROVIDER_SIGN_IN':'IMAGE_PROVIDER_UNAVAILABLE')
    if(r.headers.get('content-type')?.split(';')[0]!=='image/png')throw Error('INVALID_GENERATED_IMAGE')
    const reader=r.body.getReader(),chunks=[];let size=0
    try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>20*1024*1024)throw Error('INVALID_GENERATED_IMAGE');chunks.push(value)}}finally{await reader.cancel().catch(()=>{})}
    const blob=new Blob(chunks,{type:'image/png'}),h=new Uint8Array(await blob.slice(0,33).arrayBuffer()),v=new DataView(h.buffer)
    if(h.length<33||v.getUint32(0)!==0x89504e47||v.getUint32(4)!==0x0d0a1a0a||v.getUint32(8)!==13||v.getUint32(12)!==0x49484452)throw Error('INVALID_GENERATED_IMAGE')
    const w=v.getUint32(16),height=v.getUint32(20)
    if(!w||!height||w>8192||height>8192||w*height>16_777_216)throw Error('INVALID_GENERATED_IMAGE')
    const image=await createImageBitmap(blob)
    if(image.width!==w||image.height!==height){image.close();throw Error('INVALID_GENERATED_IMAGE')}
    return image
  }
  function capture(g){
    const base=copy(cur.s)
    // Keep the camera fallback of the actual frame, even when hidden rows are removed.
    base.focusY??=(base.items.length===1&&base.items[0].kind==='cup'?1.16:1.8)
    base.items=base.items.filter(o=>!o.hidden);delete base.overlay;delete base.treatment;delete base.takeOff
    // A prior photo or AI take may itself contain uploaded art. The provider
    // gets geometry only, not an unrequested copy of that background.
    if(base.mode==='photo'||base.mode==='generate'){base.mode='studio';base.bg=6;base.blur=0}
    delete base.original
    let guide;try{guide=frameGuide(base,g.kind==='background')}finally{draw()}
    if(!valid(g))throw Error('FRAME_CHANGED')
    return {guide,format:ratio(base),products:shootProducts(base),floating:shootFloating(base)}
  }
  async function prepare(g){
    const {guide,...frame}=capture(g)
    const response=await fetch('/shoot/scoped',{method:'POST',headers:{'content-type':'application/json'},
      signal:g.abort.signal,body:JSON.stringify({kind:g.kind,idea:g.query,guide:guide.jpeg,...frame,provider:g.other?.provider})})
    // Our server explains a failure of this provider, for example that a broken request may be charged.
    if(g.other&&!response.ok)g.reason=(await response.json().catch(()=>({}))).error
    await receiveImage(g,guide,await png(response))
  }
  async function receiveImage(g,guide,img){
    try{
      if(!awaited(g))throw Error('FRAME_CHANGED')
      if(g.kind==='frame'){
        // The same rule as in the panel: glints on a glossy product get a hint, and an image with a hand or a thing
        // asked for in front stays as it came, without the print over it.
        const {check,picture}=await finishTake(img,guide,()=>
          takeProblem(img,guide,{printed:false,coversFront:russianRequests.coversFront(g.query)}))
        img=picture
        g.hint=check==='surface'?takeAdvice(check,!!guide.artwork):''
        g.review=g.hint?'':check
      }
      if(!awaited(g))throw Error('FRAME_CHANGED')
      g.image=img;img=null;phase(g,'ready')
    }finally{img?.close?.()}
  }
  // Mogup is closing: an image that has already come waits for nobody. Its chat takes it within a second.
  let closing=false
  async function finish(){
    closing=true
    for(let i=0;i<30&&grant?.keep&&grant.phase==='ready';i++)await new Promise(done=>setTimeout(done,100))
    closing=false
  }
  function step(id,binding){
    const g=grant
    if(g?.keep&&id===g.id&&g.phase!=='new'){
      // The server ends every request itself, so there is no deadline here.
      if(g.phase==='pending')return {ok:true,pending:true}
      if(!g.image)return {ok:false,error:g.error||'GENERATION_NOT_READY'}
      // A deleted frame that Undo can still bring back gets its image too.
      if(!owned(g)&&!libraryGroups.restores(g.owner))return {ok:false,error:tr('dotGeneration.theFrameWasDeleted')}
      if(!closing&&(g.owner===cur&&page==='editor'&&handsBusy()||g.owner.rendering))return {ok:true,pending:true}
      return commit(g)
    }
    if(g?.other&&id===g.id&&g.phase!=='new'){
      if(!valid(g,false))return {ok:false,error:tr('dotGeneration.notAppliedMayBeCharged')}
      if(!valid(g))return {ok:true,pending:true}
    }
    if(!g||id!==g.id||binding.visit!==g.visit||!valid(g))return {ok:false,error:'EXPLICIT_IMAGE_REQUEST_REQUIRED'}
    const identity=JSON.stringify([binding.document,binding.revision,binding.visit])
    if(g.bound&&g.bound!==identity)return {ok:false,error:'FRAME_CHANGED'}
    if(g.via==='dot'&&!binding.hosted)return {ok:false,error:'USE_DOT_HOSTED_IMAGE_EXCHANGE'}
    if(g.phase==='new'){
      g.bound=identity;phase(g,'pending')
      // The server gives up after 11 minutes.
      if(g.other)g.deadline=Date.now()+720000
      void prepare(g).catch(e=>{phase(g,'failed');g.error=g.reason||(/^[A-Z_]{3,50}$/.test(e.message)?e.message:'GENERATION_FAILED')})
      return {ok:true,pending:true}
    }
    if(g.phase==='pending')return {ok:true,pending:true}
    if(g.phase!=='ready'||!g.image)return {ok:false,error:g.error||'GENERATION_NOT_READY'}
    return commit(g)
  }
  // Synchronous, revision-checked commit only. A provider completion never
  // mutates the document; the same still-authorized caller must poll to apply.
  function commit(g){
    const owner=g.owner,before=copy(g.keep?g.source:owner.s)
    if(g.keep)takeName(before,owner.s)
    const s=copy(before);delete s.takeOff
    const label=inEnglish(()=>modes()[g.kind]),img=g.image,token='gen-'+crypto.randomUUID()
    if(g.kind==='frame'){s.treatment={id:token,mix:100,key:shootKey(s)}}
    else if(g.kind==='background'){
      const {mode,bg,blur}=s;delete s.treatment
      Object.assign(s,{mode:'generate',bg:bgNames.length,blur:0,prompt:g.query,original:mode==='generate'?s.original:{mode,bg,blur}})
    }else{
      const o=s.items[g.item];o.counter??=0;let k;do{k='print'+(++o.counter)}while(o.layers[k])
      const pos=o.layers.art||o.layers.logo;o.layers[k]={...transform(pos.x,pos.y),ink:o.ink,sy:layerStretch(o.kind,{})};o[k]=token
      // The place depends on the proportions of the picture. The usual place serves when no other can be found.
      uploads.set(token,img)
      let spot=null
      try{spot=sceneSpot(s,o,k)}catch(e){console.warn(e)}
      if(spot)takeSpot(o,k,spot);else markFlow(o,k)
      // A flattened previous take would cover a newly applied surface print.
      delete s.treatment
    }
    const review=!!g.review,changed=g.keep&&unnamedState(owner.s)!==g.snapshot
    if(!review&&!changed){
      // As record(), but the undo of a group action stays.
      if(owner===cur)mcpSceneMutationStamp++
      thumbnails.delete(owner.s)
      owner.undo.push({s:copy(owner.s),picked:owner.picked})
      if(owner.undo.length>60)owner.undo.shift()
      owner.redo=[]
    }
    if(g.kind==='background'){bgNames.push('Generated background');customImages.set(s.bg,img)}else uploads.set(token,img)
    g.image=null
    owner.history.push({s:copy(s),label:review?english('shoot.checkFrame')+' · '+label:label,idea:g.query,shoot:{source:before,model:g.via==='dot'?'Dot · GPT Image':g.other?g.other.imageModel:'ChatGPT Image',review,refs:[],refIds:[]}})
    if(review){
      // The paid image is kept, the frame stays as it was, and this request is over.
      const message=takeAdvice(g.review)
      grant=null;refresh(owner,true);saveLater()
      // A remote agent gets the same words, but may not repeat them to the person.
      toastAfterUndo(message,()=>owned(g))
      return {ok:false,error:message}
    }
    if(changed){
      const message=tr('shoot.aPreviewIsReadyIn',{name:owner.s.name})
      shootNotices.set(owner,{count:1})
      grant=null;refresh(owner,true);saveLater();toastAfterUndo(message,()=>owned(g))
      return {ok:true,saved:message}
    }
    owner.s=s
    owner.picked=owner.history.length-1
    grant=null;refresh(owner);saveLater()
    const hint=g.hint,away=owner!==cur||page!=='editor'
    if(away||hint)toastAfterUndo([away&&tr('shoot.frameUpdated',{name:s.name}),hint].filter(Boolean).join(' · '),()=>owned(g))
    return {ok:true,applied:true,...hint&&{hint}}
  }
  function refresh(owner,same=false){
    if(page==='editor'){
      if(owner!==cur)return
      // The person may be typing in the panel, and the frame itself stays as it is.
      if(same&&document.activeElement?.matches?.('#panel :is(input,textarea)'))return context()
      keepTyping(redraw)
    }else if(page==='board'&&project.frames.includes(owner))overviewAfterTyping()
  }
  function exchange(a,b){
    const g=grant, identity=JSON.stringify([b.document,b.revision,b.visit])
    if(!valid(g)||g.via!=='dot'||a.requestId!==g.id||b.visit!==g.visit||g.bound&&g.bound!==identity)return {ok:false,error:'EXPLICIT_IMAGE_REQUEST_REQUIRED'}
    if(a.phase==='guide'){
      if(!g.guide){const x=capture(g);g.guide=x.guide;g.bound=identity;g.upload=MogupImageTransfer.create();phase(g,'upload')}
      return {ok:true,jpeg:g.guide.jpeg,target:g.kind}
    }
    if(!g.guide)return {ok:false,error:'IMAGE_GUIDE_REQUIRED'}
    if(a.phase==='part'&&g.phase==='upload')return {ok:true,received:g.upload.append(a)}
    if(a.phase!=='finish')return {ok:false,error:'OUT_OF_SEQUENCE'}
    if(g.phase==='upload'){
      phase(g,'decoding')
      void g.upload.finish().then(img=>receiveImage(g,g.guide,img)).catch(()=>{phase(g,'failed');g.error='INVALID_GENERATED_IMAGE'})
      return {ok:true,pending:true}
    }
    if(g.phase==='decoding')return {ok:true,pending:true}
    return step(g.id,{...b,hosted:true})
  }
  window.mogupGeneration=Object.freeze({runningFor,authorize,target,backend,step,exchange,dismiss,finish,cancelLocal:()=>dismiss(grant?.id)})
})()
