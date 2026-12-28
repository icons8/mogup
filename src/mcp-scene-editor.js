// No transport or access in ordinary launches. Desktop owns explicit frame grants.
if(window.mogupLocalScene) (() => {
  const {validate,isWrite}=MogupMcpContract
  let selected=null
  const no=error=>({ok:false,error})
  const openVisibleFrame=()=>page==='editor'&&document.visibilityState!=='hidden'&&!!cur?.s
  function invalidate(){selected=null;window.mogupLocalScene.invalidate?.()}
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden')invalidate()})
  window.addEventListener('mogup-frame-visit',invalidate)
  function live(){
    if(!selected||!openVisibleFrame()||cur!==selected.frame||project!==selected.project||frameVisit!==selected.visit){
      selected=null;return false
    }
    return true
  }
  function revision(){
    const snapshot=JSON.stringify(cur.s)
    if(snapshot!==selected.snapshot||selected.dirtyStamp!==mcpSceneMutationStamp){
      selected.snapshot=snapshot;selected.dirtyStamp=mcpSceneMutationStamp;selected.rev++
    }
    return selected.rev
  }
  // The connector catalog is frozen by its fingerprint, so a model renamed or replaced in the library keeps its old id there.
  const catalogIds={penKovu:'penMetal',phoneCompact:'phone17',phonePro:'phone18Pro',phone17Pro:'phone18Pro'}
  const libraryKind=v=>catalogIds[v]||v
  const sceneKind=v=>MogupMcpContract.stockKinds.find(id=>libraryKind(id)===v)||'custom'
  const color=v=>typeof v==='string'&&/^#[\da-f]{6}$/i.test(v)?v:null
  const numeric=v=>Number.isFinite(v)?v:null
  function summary(){
    const s=cur.s
    return {document:selected.id,revision:revision(),width:s.w,height:s.h,frame:{floating:!!s.floating,transparent:s.bg===null},background:s.mode==='studio'?color(s.ground):null,
      camera:Object.fromEntries(['angle','elev','cameraRoll','zoom','fov','px','py'].map(k=>[k,numeric(s[k]??(k==='cameraRoll'||k==='px'||k==='py'?0:null))])),
      light:{look:Object.hasOwn(looks,s.look)?s.look:'studio',power:numeric(s.power??100),direction:numeric(s.direction??0),shadowSharpness:100-shadowSoftness(s),shadowFade:shadowFade(s),kelvin:numeric(s.kelvin??6500),iblPower:numeric(s.iblPower??100),iblAngle:numeric(s.iblAngle??0),bounce:numeric(s.bounce??lightPreset(s).bounce??0),lightCard:numeric(s.lightCard??lightPreset(s).card??(lightPreset(s).width?100:0)),bankWidth:numeric(s.bankWidth??lightPreset(s).width??65),slit:numeric(s.slit??72),tintShadows:s.tintShadows!==false},
      itemCount:s.items.filter(o=>!o.hidden).length,items:s.items.slice(0,32).map((o,i)=>({o,i})).filter(x=>!x.o.hidden).map(({o,i})=>({item:i+1,kind:sceneKind(o.kind),visible:true,
        material:{color:color(o.color),gloss:numeric(o.gloss),metal:numeric(metalOf(o)),finishMap:['none','paper','ribs'].includes(o.finishMap)?o.finishMap:null,bump:numeric(o.bump),normalMap:numeric(o.normalMap),repeatMap:numeric(o.repeatMap),ribFull:!!o.ribFull,ribOffset:numeric(o.ribOffset??0),ribHeight:numeric(o.ribHeight??45.8),glass:!!o.glass,frost:!!o.frost,...Object.fromEntries(['glassBlur','refraction','ior','reflect','through','density','wallScale','baseScale','shine'].map(k=>[k,numeric(o[k])]))},
        pose:{x:numeric(o.x),y:numeric(o.z),z:numeric(o.y),yaw:numeric(o.yaw),pitch:numeric(o.pitch),roll:numeric(o.roll),scale:numeric(o.scale)}}))}
  }
  // Stable ordering for replay equivalence. Request IDs are session-scoped and bounded.
  const canonical=x=>x&&typeof x==='object'&&!Array.isArray(x)?Object.fromEntries(Object.keys(x).sort().map(k=>[k,canonical(x[k])])):x
  window.mogupLocalScene.listen((op,a)=>{
    if(op==='revoke'){selected=null;return {ok:true}}
    if(op==='select'){
      if(!openVisibleFrame()||cur.rendering)return no('NO_ACTIVE_FRAME')
      if(a?.visit!==undefined&&a.visit!==frameVisit)return no('FRAME_CHANGED')
      selected={id:crypto.randomUUID(),frame:cur,project,visit:frameVisit,rev:1,seen:new Map(),lastEdit:null,active:false,snapshot:JSON.stringify(cur.s),dirtyStamp:mcpSceneMutationStamp}
      return {ok:true,value:{document:selected.id,label:String(cur.s.name||'Frame').slice(0,80),visit:selected.visit}}
    }
    if(!live())return no('NO_SHARED_FRAME')
    if(op==='grant'){
      if(a.document!==selected.id||selected.active)return no('WRONG_DOCUMENT')
      selected.active=true;selected.write=a.write===true;selected.image=a.image===true;return {ok:true}
    }
    if(!selected.active)return no('NO_SHARED_FRAME')
    if(!validate(op,a))return no('INVALID_ARGUMENT')
    if(op==='scene_summary')return {ok:true,value:summary()}
    if(a.document!==selected.id)return no('WRONG_DOCUMENT')
    if(isWrite(op)&&!selected.write||op==='scene_render'&&!selected.image)return no('PERMISSION_DENIED')
    if(cur.rendering||drag||gesture||angleDrag)return no('BUSY')
    const r=revision()
    const signature=JSON.stringify([op,canonical(a)])
    const old=selected.seen.get(a.requestId)
    if(old)return old.signature===signature&&old.to===r?{ok:true,value:summary()}:no('CONFLICT')
    if(r!==a.revision)return no('CONFLICT')
    if(op==='scene_generate_image'||op==='scene_image_exchange'){
      if(selected.seen.size>=256)return no('SESSION_EDIT_LIMIT')
      const binding={document:selected.id,revision:r,visit:selected.visit}
      let x;try{x=op==='scene_image_exchange'?window.mogupGeneration?.exchange(a,binding):window.mogupGeneration?.step(a.requestId,binding)}catch{return no('INVALID_IMAGE_TRANSFER')}
      if(!x?.ok)return no(x?.error||'GENERATION_UNAVAILABLE')
      if(x.jpeg)return {ok:true,jpeg:x.jpeg,target:x.target}
      if(x.received)return {ok:true,value:{document:selected.id,revision:r,generation:'uploading',received:x.received}}
      if(x.pending)return {ok:true,value:{document:selected.id,revision:r,generation:'pending'}}
      const value={...summary(),generation:'applied'}
      if(value.revision<=r)return no('BAD_SCENE_RECEIPT')
      selected.lastEdit={rev:value.revision,undoEntry:cur.undo.at(-1)}
      selected.seen.set(a.requestId,{signature,to:value.revision})
      return {ok:true,value}
    }
    if(op==='scene_render'){
      if(dlg.open||document.querySelector('#panel .compare')||backEditing()||render?.unavailable?.()||!photo.isConnected||!photo.checkVisibility())return no('PREVIEW_NOT_CURRENT')
      // Capture only actual current viewport pixels. Never the desktop/window,
      // hidden layers, file data, project history, compare view or previous RT pose.
      if(rtMode&&!activeTreatment(cur.s)){
        if(rtPresented?.owner!==cur||rtPresented.mode!==rtMode||rtPresented.stamp!==JSON.stringify(cur.s)||photo.dataset.frameState!=='current'||photo.dataset.renderer!=='cycles')return no('PREVIEW_NOT_CURRENT')
      }else draw(false,false)
      if(!live()||r!==revision()||!selected.image||!photo.width||!photo.height)return no('PREVIEW_NOT_CURRENT')
      const ratio=Math.min(1,1024/Math.max(photo.width,photo.height)),canvas=document.createElement('canvas')
      canvas.width=Math.max(1,Math.round(photo.width*ratio));canvas.height=Math.max(1,Math.round(photo.height*ratio))
      const ctx=canvas.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(photo,0,0,canvas.width,canvas.height)
      const jpeg=canvas.toDataURL('image/jpeg',.88).split(',')[1]
      return jpeg?.startsWith('/9j/')&&jpeg.length<=3000000&&!render?.unavailable?.(true) ? {ok:true,jpeg} : no('RENDER_UNAVAILABLE')
    }
    if(!isWrite(op))return no('INVALID_ARGUMENT')
    if(selected.seen.size>=256)return no('SESSION_EDIT_LIMIT')
    if(op==='scene_undo_edit'){
      const last=selected.lastEdit
      if(!last||last.rev!==r||cur.undo.at(-1)!==last.undoEntry)return no('NO_REMOTE_EDIT_TO_UNDO')
      run('undo')
      selected.lastEdit=null
    }else if(op==='scene_remove_object'){
      // Use the editor's own removal path so local item selection also stays valid.
      const o=cur.s.items[a.item-1]
      if(!o||o.hidden)return no('ITEM_NOT_FOUND')
      if(sceneKind(o.kind)==='custom')return no('UNSUPPORTED_ITEM')
      if(dlg.open)return no('BUSY')
      run('delete:'+String(a.item-1))
      if(revision()===r)return no('NO_CHANGE')
      selected.lastEdit={rev:revision(),undoEntry:cur.undo.at(-1)}
    }else{
      const copyScene=copy(cur.s)
      const target='item' in a?copyScene.items[a.item-1]:null
      if('item' in a&&(!target||target.hidden))return no('ITEM_NOT_FOUND')
      if(target&&sceneKind(target.kind)==='custom')return no('UNSUPPORTED_ITEM')
      try {
        const fields=op==='scene_set_background'?{ground:a.color}:{...a.patch}
        if(op==='scene_set_camera'&&'angle' in fields&&'elev' in fields&&!('cameraRoll' in fields))fields.cameraRoll=copyScene.cameraRoll??0
        if(op==='scene_add_object'||op==='scene_duplicate_object'){
          if(copyScene.items.length>=32)return no('ITEM_LIMIT')
          const adding=op==='scene_add_object', added=appendSceneItem(copyScene,adding?sceneProduct(libraryKind(a.kind)):copy(target),adding)
          placeNewItems(copyScene)
          if(adding)showWhole(copyScene,[added])
        }else if(op==='scene_set_material'){
          const ribs=['ribFull','ribHeight','ribOffset'].filter(k=>Object.hasOwn(fields,k))
          if(ribs.length){
            if((fields.finishMap??target.finishMap)!=='ribs'||target.heightMap||target.tangentMap||target.maskMap||activeTextileId(target))return no('RIBS_REQUIRED')
            if((fields.ribFull??target.ribFull)&&ribs.some(k=>k!=='ribFull'))return no('BAND_MODE_REQUIRED')
          }
          const ribPatch=Object.fromEntries(ribs.map(k=>[k,fields[k]]))
          ribs.forEach(k=>delete fields[k])
          // A body-color change must never recolor a built-in mark or clear artwork,
          // as the general chat editor's automatic contrast behavior can do.
          if('color' in fields){target.color=fields.color;delete fields.color}
          if('finishMap' in fields){
            if(target.heightMap||target.tangentMap||target.maskMap)return no('CUSTOM_TEXTURE_PRESENT')
            const spot=target.spot
            agentPatch(copyScene,target,fields)
            if(spot===undefined)delete target.spot
            else target.spot=spot
          }else agentPatch(copyScene,target,fields)
          Object.assign(target,ribPatch)
        }else agentPatch(copyScene,target,fields)
      } catch{return no('INVALID_ARGUMENT')}
      if(JSON.stringify(copyScene)!==JSON.stringify(cur.s)){
        record();cur.s=copyScene;redraw()
        selected.lastEdit={rev:revision(),undoEntry:cur.undo.at(-1)}
      }
    }
    const value=summary()
    selected.seen.set(a.requestId,{signature,to:value.revision})
    return {ok:true,value}
  })
})()
