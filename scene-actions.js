// One command layer for every assistant: the built-in chat and an external CLI return the same plan,
// and each command calls the function that the matching control in the interface calls.
// Scene edits work on a copy that the caller commits as one undo step. No files, paths or image contents.
globalThis.MogupSceneActions = (() => {
  const n=(minimum,maximum)=>({type:'number',minimum,maximum})
  const int=(minimum,maximum)=>({type:'integer',minimum,maximum})
  const text=(maxLength,minLength=1)=>({type:'string',minLength,maxLength})
  const one=(...values)=>({type:'string',enum:values})
  const list=(items,maxItems,minItems=1)=>({type:'array',items,minItems,maxItems})
  const bool={type:'boolean'}, color={type:'string',pattern:'^#[0-9a-fA-F]{6}$'}, item=int(1,32)
  const object=(properties,required=[],minProperties=required.length)=>({type:'object',properties,required,additionalProperties:false,minProperties})
  const card=p=>({[p+'Azimuth']:n(-180,180),[p+'Height']:n(-30,85),[p+'Width']:n(5,145),[p+'Power']:n(0,300),[p+'Color']:color,[p+'Shape']:one('box','diffuser','window','strip')})
  // The limits are the limits of the sliders in the Light panel.
  const light={
    look:text(40), scheme:text(64), hdri:text(120), power:n(0,300), direction:n(-180,180), keyHeight:n(1,85), keyColor:color, reflector:color,
    kelvin:n(2500,10000), lightCard:n(0,200), bankWidth:n(5,180), slit:n(10,160), bounce:n(0,100), shadowSharpness:n(0,100), shadowFade:n(0,100), tintShadows:bool,
    iblPower:n(0,300), iblAngle:n(-180,180), reflections:bool, optics:one('soft','detail','off'), probeBlur:n(0,100), localMirrors:bool,
    worldContrast:n(0,150), worldColor:color, nightLighting:bool, groundContact:bool, groundCast:bool,
    floatingRim:bool, rimBackdrop:bool, rimColor:color, rimPower:n(0,100), rimSpread:n(0,100),
    sidePanel:bool, ...card('panel'), edgePanel:bool, ...card('edge'), exposureEV:n(-3,3), colorView:one('legacy','standard')
  }
  const percent=n(0,100)
  const tune={
    catalogRough:n(8,96), catalogMetal:percent, catalogSize:n(30,250), catalogAmount:percent, catalogDirection:n(0,180),
    texScale:n(35,240), texBump:n(0,150), texSheen:n(0,125), texAngle:n(0,360), texPile:n(8,175), texWidth:n(18,85), texDensity:n(5,100), texBend:percent, texJitter:n(0,45),
    finishBasePct:n(8,100), finishCoatPct:percent, finishCoatRoughPct:n(4,100), finishEffectPct:percent,
    polyScatter:percent, polyTransmit:percent, polyRough:percent, glassScatter:percent, bubbleRelief:bool, bubbleSize:n(2,18), bubbleDepth:n(-100,100)
  }
  const layerKey={type:'string',pattern:'^(logo|caption|art|print[1-9][0-9]*)$'}
  // edit: changes the scene copy. ask: runs only when the person asked for it in this message.
  const definitions={
    scene_set_light:{edit:setLight,object:false,about:'All studio light controls. reset runs first, then look or scheme, then the other fields. hdri takes an id from environments or original; iblPower 0 turns the environment off. Panels, worldContrast and worldColor need an HDRI environment. Set shadowSharpness, not softness.',
      schema:object({reset:list(one('all','key','panel','edge','exposure','world','hdri'),7),...light},[],1)},
    scene_set_finish:{edit:setFinish,object:true,about:'A ready material for one object: finish is an id from can.finishes for its kind. tune adjusts only the sliders of the active material family. gloss, metal and the glass fields go in patch.',
      schema:object({object:item,finish:text(60),tune:object(tune,[],1)},[],1)},
    scene_edit_layer:{edit:editLayer,object:true,about:'One layer of artwork on an object. layer is a key from objects[].layers; createText adds a text layer. x and y are percent of the print area. order moves a print layer. A sticker and a wrap keep their place.',
      schema:object({object:item,layer:layerKey,createText:text(72),text:text(72),font:text(80),color,x:percent,y:percent,scaleX:n(.12,10),scaleY:n(.12,10),angle:n(-180,180),locked:bool,remove:bool,order:one('front','back','forward','backward')},[],1)},
    scene_set_back_label:{edit:setBackLabel,object:true,about:'The label on the back. A new label needs product or text. Without text Mogup writes its own template for the product and market. facts, in this order: [kcal, fat g, carbohydrate g, protein g, serving g or ml]; the first four per 100 g or ml, kcal up to 1000, serving 1 to 2000. Use only values the person gave. market intl needs country. remove deletes the label.',
      schema:object({object:item,product:text(120),market:one('neutral','eu','ru','us','mixed','intl'),country:text(80),note:text(400),text:text(1800),amount:text(24),facts:list(n(0,2000),5,5),side:one('left','right'),remove:bool},[],1)},
    scene_add_sticker:{edit:addSticker,object:true,about:'A sticker on the back of a phone, tablet or laptop. image is a number from can.stickerImages. The camera turns to the back.',
      schema:object({object:item,image:int(1,500),x:percent,y:percent,scale:n(.05,4),angle:n(-180,180)},['image'])},
    scene_set_brand:{edit:setBrand,object:true,about:'Brand for one object or for all: a logo from a named kit or a case logo by number, and a case color by number.',
      schema:object({object:item,all:bool,kit:text(200),variant:int(1,500),logo:int(1,500),color:int(1,100)},[],1)},
    scene_set_style:{edit:setStyle,object:false,about:'The photo style of the frame by its title from styles, none to remove it, case to return to the style of the case.',
      schema:object({style:text(200)},['style'])},
    scene_set_render:{run:setRender,ask:'rt',about:'The picture on screen: studio, rt8 (RT, 8 samples), rt32 (RT, 32 samples). Does not change the scene.',
      schema:object({mode:one('studio','rt8','rt32')},['mode'])},
    scene_history:{run:useHistory,about:'undo, redo, save_version, save_view, or restore with a version number.',
      schema:object({action:one('undo','redo','save_version','save_view','restore'),version:int(1,10000)},['action'])},
    scene_frame:{run:useFrame,about:'Frames of the case: create with a catalog kind, duplicate, rename with name, open with a number. frame is the frame to act on, the open one by default.',
      schema:object({action:one('create','duplicate','rename','open'),frame:int(1,10000),kind:text(60),name:text(48)},['action'])},
    scene_settings:{run:useSettings,about:'Preview quality and the RT device. Sign-in, keys, connections and updates stay with the person.',
      schema:object({quality:one('auto','eco','balanced','high'),rtDevice:one('auto','gpu','cpu')},[],1)},
    scene_save_frame:{run:saveFrame,ask:'save',about:'Save the open unsaved frame: to drafts, or to a case by its name. A name that does not exist yet needs newCase:true.',
      schema:object({to:one('drafts','case'),case:text(80),newCase:bool},['to'])},
    scene_discard_frame:{run:discardFrame,ask:'discard',alone:true,about:'Throw away the open unsaved frame. Cannot be undone. Only when the person asked for exactly this.',
      schema:object({})},
    scene_final:{run:renderFinal,ask:'final',about:'Studio Final on this computer: samples 8, 32 or 128. download saves the PNG only when the person asked to download it.',
      schema:object({samples:{type:'integer',enum:[8,32,128]},transparent:bool,download:bool})},
    scene_export:{run:exportFrames,ask:'export',about:'Prepare a file for the person to save. They can still cancel or choose any folder, so never say it is saved. frames: current or all, or numbers. transparent is PNG without the backdrop. rt uses Render HQ. longSide is the long side of the file in pixels, without it the file has the size of the frame.',
      schema:object({format:one('png','jpg','transparent'),frames:one('current','all'),numbers:list(int(1,10000),500),shadows:bool,rt:bool,longSide:int(240,8192)},['format'])}
  }
  const names=Object.keys(definitions)
  const tools=Object.freeze(names.map(name=>Object.freeze({name,description:definitions[name].about,inputSchema:definitions[name].schema})))
  const plain=v=>!!v && typeof v==='object' && !Array.isArray(v)
  function valid(s,x) {
    if(s.type==='object') return plain(x) && Object.keys(x).length>=s.minProperties && s.required.every(k=>Object.hasOwn(x,k)) &&
      Object.keys(x).every(k=>Object.hasOwn(s.properties,k) && valid(s.properties[k],x[k]))
    if(s.type==='array') return Array.isArray(x) && x.length>=s.minItems && x.length<=s.maxItems && x.every(v=>valid(s.items,v))
    if(s.type==='boolean') return typeof x==='boolean'
    if(s.type==='string') return typeof x==='string' && x.trim().length>=(s.minLength||0) && x.length<=(s.maxLength??1e4) && (!s.pattern||new RegExp(s.pattern).test(x)) && (!s.enum||s.enum.includes(x))
    return Number.isFinite(x) && (s.type!=='integer'||Number.isInteger(x)) && (!s.enum||s.enum.includes(x)) && (s.minimum===undefined||x>=s.minimum) && (s.maximum===undefined||x<=s.maximum)
  }
  const validate=(name,args)=>Object.hasOwn(definitions,name) && valid(definitions[name].schema,args)
  function fail(message) {throw Error(message)}

  // ---- What the person asked for -------------------------------------------------------------
  const refused='(?:do not|don\'t|dont|never|no|without|not)\\s+(?:\\w+\\s+){0,2}?'
  const requests={
    rt:[/ray.?trac|\brt\b|\bcycles\b|\breal.?time\b/i],
    // Only the render itself: "make the render brighter" and "the final text" are ordinary edits.
    final:[/\bfinal\s+render|\bstudio final\b|\brender\s+(?:the\s+)?final\b|\b(?:start|run|make|do|launch|get|create)\s+(?:me\s+)?(?:(?:the|a|an|this)\s+)?(?:final|(?:high.quality\s+|new\s+)?render)(?=\s*(?:$|[.,!?;:]|(?:and|with|at|in|of|for|now|please|then)\b))/i,new RegExp(refused+'(?:final|render)','i')],
    export:[/export|download|\bsave\b.{0,20}\b(?:file|png|jpg|zip)\b/i,/\b(?:don't|do not|no|without)\s+(?:export|download|sav)/i],
    save:[/^\s*(?:please\s+)?save(?:\s+(?:it|this))?[\s.!]*$|\bsave\s+(?![^.!?]*\b(?:version|view)\b)[^.!?]{0,30}\b(?:frame|drafts?|case)\b|\bsave (?:it|this)(?=\s*(?:$|[.,!?;]|and\b|to\b|in\b))|\bkeep (?:the|this) (?:frame|draft)\b|\b(?:to|in|into) (?:my |the )?drafts?\b/i,new RegExp(refused+'(?:save|keep)','i')],
    // Discarding cannot be undone, so the words must name the frame itself.
    discard:[/\b(?:discard|delete|remove|drop|throw away)\s+(?:(?:the|this|my|open|current|unsaved|whole)\s+){0,3}(?:frame|draft)(?=\s*(?:$|[.,!?;:]|(?:and|then|now|please|completely)\b))|\bdiscard (?:it|this)(?=\s*(?:$|[.,!?;]|and\b))|\bthrow (?:it|(?:the|this|my) (?:frame|draft)) away\b/i,new RegExp(refused+'(?:discard|throw|delete|remove|drop)','i')]
  }
  function asked(kind,query) {
    const line=String(query??'').replace(/[’‘]/g,"'")
    if(russianRequests.includes(line)) return russianRequests.wantsAction(kind,line)
    const [wants,not]=requests[kind]
    return wants.test(line) && !not?.test(line)
  }
  const unasked=kind=>({
    rt:tr('agentContext.specifyTheRayTracingMode'), final:tr('sceneActions.finalOnRequest'), export:tr('sceneActions.exportOnRequest'),
    save:tr('sceneActions.saveOnRequest'), discard:tr('sceneActions.discardOnRequest')
  })[kind]

  // Names, values and the words of the person are checked before the first change. What depends on the
  // state, such as a case name, is checked by the command itself, and the reply lists what was already done.
  function check(input,query,point) {
    if(!Array.isArray(input) || !input.length || input.length>24) fail(tr('sceneActions.checkTheListOfCommands'))
    let command=false
    for(const tool of input) {
      if(!plain(tool) || Object.keys(tool).some(k=>!['name','args'].includes(k)) || !names.includes(tool.name)) fail(tr('sceneActions.unknownCommand',{name:String(tool?.name).slice(0,60)}))
      const definition=definitions[tool.name]
      if(!valid(definition.schema,tool.args??{})) fail(tr('sceneActions.checkTheParameters',{name:tool.name,fields:wrong(definition.schema,tool.args??{})}))
      if(definition.ask && !asked(definition.ask,query)) fail(unasked(definition.ask))
      // Edits are applied to the open frame first, so an edit after a command would land on the wrong frame.
      if(!definition.edit) command=true
      else if(command) fail(tr('sceneActions.sceneEditsGoFirst'))
      if(definition.alone && input.length>1) fail(tr('sceneActions.runThisCommandAlone'))
      if(point && !definition.object) fail(tr('agentContext.clearThePointToChange'))
    }
    return input.map(({name,args})=>({name,args:args??{}}))
  }
  function wrong(schema,args) {
    if(!plain(args)) return 'args'
    const bad=Object.keys(args).filter(k=>!Object.hasOwn(schema.properties,k)||!valid(schema.properties[k],args[k])).concat(schema.required.filter(k=>!Object.hasOwn(args,k)))
    return bad.join(', ').slice(0,160) || 'args'
  }
  const isEdit=tool=>!!definitions[tool.name].edit
  const edits=input=>(input||[]).filter(isEdit), commands=input=>(input||[]).filter(tool=>!isEdit(tool))
  async function prepare(input) {
    if(input.some(t=>t.name==='scene_set_finish' && t.args.finish?.startsWith('catalogFinish:'))) await loadCatalogPack()
  }

  // ---- Edits of a scene copy -----------------------------------------------------------------
  // out collects what belongs to the frame or the case and is committed together with the scene.
  function edit(s,input,index,brand,point,out={}) {
    for(const {name,args} of edits(input)) {
      const definition=definitions[name]
      let o
      if(definition.object && !args.all) {
        const number=args.object??index+1
        o=s.items[number-1]
        if(!o) fail(tr('agentContext.thereIsNoSuchObject'))
        if(point && number!==index+1) fail(tr('agentContext.thePointRefersToThe'))
      }
      if(point && args.all) fail(tr('agentContext.thePointRefersToThe'))
      definition.edit(s,args,o,brand,out)
    }
    return out
  }
  const studioCard=['Power','Azimuth','Height','Width','Color','Shape']
  const resets={
    key:['power','direction','keyHeight','keyColor','kelvin','lightCard','bankWidth'],
    panel:studioCard.map(k=>'panel'+k), edge:studioCard.map(k=>'edge'+k), exposure:['colorView','exposureEV'],
    world:['localMirrors','groundContact','groundCast','probeBlur','floatingRim','rimPower','rimSpread','rimBackdrop','rimColor','sidePanel',...studioCard.map(k=>'panel'+k),
      'edgePanel',...studioCard.map(k=>'edge'+k),'worldColor','worldContrast','nightLighting'],
    hdri:['iblPower','iblAngle','kelvin','reflections','optics']
  }
  function setLight(s,{reset=[],look,scheme,hdri,optics,shadowSharpness,colorView,...fields}) {
    for(const name of reset) {
      if(name==='all') {applyLightPreset(s,defaultLightPreset);for(const k of ['tintShadows','reflections','optics'])delete s[k]}
      else for(const k of resets[name]) delete s[k]
    }
    if(look!==undefined) {
      if(!['soft','sun'].includes(look) && !Object.hasOwn(looks,look)) fail(tr('sceneActions.noSuchLight',{names:['soft','sun',...Object.keys(looks)].join(', ')}))
      applyLightPreset(s,look); s.look=look
    }
    if(scheme!==undefined && !userLightPresets.use(s,scheme)) fail(tr('sceneActions.noSuchLight',{names:userLightPresets.names().join(', ')||'—'}))
    if(hdri!==undefined) {
      if(hdri!=='original' && !Object.hasOwn(studioMaps,hdri)) fail(tr('sceneActions.noSuchHdri'))
      s.hdri=hdri
      if(s.iblPower===0) s.iblPower=100
    }
    Object.assign(s,fields)
    if(shadowSharpness!==undefined) s.softness=100-shadowSharpness
    if(optics==='soft') delete s.optics
    else if(optics) s.optics=optics==='detail'
    if(colorView==='legacy') delete s.colorView
    else if(colorView) {
      if(!render?.standardView) fail(tr('sceneActions.standardViewIsUnavailable'))
      s.colorView='standard'
    }
    const used=Object.keys(fields), has=pattern=>used.some(k=>pattern.test(k) && fields[k]!==false)
    if(!studioMaps[environmentId(s)] && has(/^(?:panel|edge|sidePanel|world|nightLighting|floatingRim)/)) fail(tr('sceneActions.chooseAnHdriFirst'))
    if(has(/^(?:floatingRim|rim)/) && !s.floating) fail(tr('sceneActions.rimNeedsFloating'))
    if(has(/^slit$/) && s.look!=='beam') fail(tr('sceneActions.slitNeedsBeam'))
    if(has(/^probeBlur$/) && s.optics!==true) fail(tr('sceneActions.probeNeedsDetail'))
  }
  function finishesOf(o) {return finishCards(o,0).map(r=>r.action)}
  function setFinish(s,{finish,tune},o) {
    if(finish!==undefined) {
      if(!finishesOf(o).includes(finish)) fail(tr('sceneActions.noSuchFinish',{names:finishesOf(o).join(', ')}))
      const [kind,id]=finish.split(':')
      let ok=true
      if(kind==='finish') {
        const [,gloss,metal]=finishes[Number(id)]
        clearTextile(o); resetShellFinish(o); Object.assign(o,{gloss,metal,glass:false})
      } else if(kind==='glass') {clearTextile(o);resetShellFinish(o);Object.assign(o,{glass:true,metal:0,gloss:95})}
      else if(kind==='polymer') ok=choosePolymer(o)
      else if(kind==='catalogFinish') {clearTextile(o);o.glass=false;ok=setCatalog(o,id)}
      else if(kind==='shellFinish') {clearTextile(o);resetShellFinish(o);o.glass=false;ok=selectShellFinish(o,id)}
      else if(kind==='textile') {resetShellFinish(o);selectTextile(o,id)}
      else ok=tryExtendedFinish(o,kind,id)
      if(ok===false) fail(tr('sceneActions.noSuchFinish',{names:finishesOf(o).join(', ')}))
    }
    if(!tune) return
    const family=materialSnapshot(o,0)?.family
    const allowed=[...(materialProperties[family]||[]),...(family==='glass'?['bubbleRelief','bubbleSize','bubbleDepth']:[])]
    const extra=Object.keys(tune).filter(k=>!allowed.includes(k))
    if(extra.length) fail(tr('sceneActions.notForThisMaterial',{fields:extra.join(', ')}))
    Object.assign(o,tune)
  }
  function editLayer(s,{object,layer,order,createText,...fields},o) {
    if(!!layer===!!createText) fail(tr('sceneActions.chooseALayer'))
    if(createText || Object.keys(fields).length) agentPatch(s,o,{layer:{...(createText?{createText}:{key:layer}),...fields}})
    if(!order || fields.remove) return
    const key=layer||extraKeys(o).at(-1), keys=extraKeys(o), from=keys.indexOf(key)
    if(from<0) fail(tr('sceneActions.onlyPrintLayersMove'))
    // Later keys are painted over earlier ones.
    const to={front:keys.length-1,back:0,forward:Math.min(from+1,keys.length-1),backward:Math.max(from-1,0)}[order]
    keys.splice(from,1); keys.splice(to,0,key)
    const all=o.layers
    o.layers=Object.fromEntries([...Object.keys(all).filter(k=>!keys.includes(k)),...keys].map(k=>[k,all[k]]))
  }
  function setBackLabel(s,{object,remove,text,facts,...fields},o) {
    if(!supportsBackLabel(o.kind)) fail(tr('agentScene.thisObjectHasNoBack'))
    if(remove) {delete o.backLabel;delete o.backLabelDraft;o.backLabelOpen=false;return}
    const d={...backLabelDraft(o),...fields}
    delete o.backLabelDraft
    if(d.market==='intl' && !d.country?.trim()) fail(tr('backLabel.enterTheProductAndThe'))
    const named=['product','market','country','note'].some(k=>fields[k]!==undefined)
    if(text===undefined && !o.backLabel && !fields.product) fail(tr('sceneActions.nameTheProduct'))
    if(text===undefined && named) {
      const {amount,side,...template}=localBackLabel(d)
      Object.assign(d,template,{amount:fields.amount??amount??d.amount})
    }
    if(text!==undefined || facts) Object.assign(d,parseBackLabel(JSON.stringify({text:text??d.text,amount:d.amount,facts:facts??d.facts,side:d.side})))
    const label={...d,design:2,rect:{...(d.rect||defaultBackRect)}}
    if(!labelCanvas(o,label)) fail(tr('sceneActions.theLabelDoesNotFit'))
    o.backLabel=label
    o.backLabelOpen=false
  }
  function stickerImages() {
    if(page==='projects' || !project) return []
    return [...new Set([...(project.brandAssets||[]),...kit()])].filter(id=>uploads.has(id))
  }
  function addSticker(s,{image,x,y,scale,angle},o) {
    if(!canSticker(o)) fail(tr('sceneActions.stickersNeedADevice'))
    const id=stickerImages()[image-1]
    if(!id) fail(tr('sceneActions.noSuchImage'))
    o.counter??=0
    let key
    do key='print'+ ++o.counter; while(o.layers[key])
    const count=extraKeys(o).filter(k=>o.layers[k].sticker).length
    const sheet=models.find(m=>m.item?.kind===o.kind && m.userData.sheet)?.userData.sheet
    const size=scale??(products[o.kind]?.device==='phone'?.64:1)
    o.layers[key]={...transform(x===undefined?0:(x-50)/100*(sheet?stickerWidth(o,sheet):1152),y===undefined?[576,260,892][count%3]:y*11.52),sticker:true,sx:size,sy:size,angle:angle??0}
    o[key]=id
    if(sheet) fitSticker(o,key,sheet)
    faceSticker(s,o)
  }
  function setBrand(s,{all,kit:title,variant,logo,color:number},o,brand,out) {
    if(title!==undefined && logo!==undefined) fail(tr('agentContext.clarifyTheLogoSource'))
    if(title===undefined && logo===undefined && number===undefined) fail(tr('agentContext.clarifyTheLogo'))
    const value=number===undefined?null:brand.colors?.[number-1]
    if(number!==undefined && !/^#[\da-f]{6}$/i.test(value||'')) fail(tr('sceneActions.noSuchColor'))
    let id
    if(title!==undefined) (out.brandAssets??=[]).push(id=brandImageId(agentKitEntry({kit:title,variant})))
    else if(logo!==undefined && !uploads.has(id=brand.brandAssets?.[logo-1])) fail(tr('agentContext.chooseACaseLogoVariant'))
    for(const target of all?s.items:[o]) {
      if(id) {
        clearSampleText(target)
        target.logo=id
        target.brandSlot=false
        if(!pageImage(target)) delete target.pages
      }
      if(value) setMaterialColor(target,'color',value)
    }
  }
  function setStyle(s,{style},o,brand,out) {
    const title=style.trim().toLowerCase()
    if(title==='none') out.style=-1
    else if(title==='case') out.style=null
    else {
      const found=[...photoStyles,...userStyles].find(p=>[p.title,builtInName(p.title)].some(name=>name.toLowerCase()===title))
      if(!found) fail(tr('agentContext.thereIsNoSuchStyle'))
      out.style=found.id||photoStyles.indexOf(found)
    }
  }
  function putStyle(f,style) {
    if(style===undefined) return
    if(style===null) delete f.photoStyle
    else f.photoStyle=style
  }

  // ---- Commands ------------------------------------------------------------------------------
  const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms))
  const noRT=()=>document.body.classList.contains('noRT') ? tr('sceneActions.rtNeedsTheApp') : ''
  function finalProblem(s) {
    if(noRT()) return noRT()
    if(!s.items.some(o=>!o.hidden)) return tr('final.showAtLeastOneObject')
    if(activeTreatment(s) || s.overlay) return tr('final.finalWorksWithThe3d')
    if(s.w>4096 || s.h>4096) return tr('final.chooseASizeUpTo')
    return ''
  }
  // The close event comes later and would cancel the next window, so wait for it.
  const closeDialog=()=>new Promise(resolve=>{
    if(!dlg.open) return resolve()
    dlg.addEventListener('close',()=>resolve(),{once:true})
    dlg.close()
  })
  async function setRender({mode}) {
    const next={studio:'',rt8:'simple',rt32:'cycles'}[mode], before=rtMode
    if(next && noRT()) fail(noRT())
    setRT(next); draw()
    if(!next) return tr('agentContext.rayTracingIsOff')
    // The renderer answers later. A computer without Blender answers within seconds.
    for(let i=0;i<32 && rtMode===next && !rtFrames.failed && !rtFrames[next]?.img;i++) await wait(250)
    if(rtMode===next && rtFrames.failed===next) {
      const reason=rtFrames.error
      setRT(before===next?'':before); draw()
      fail(tr('sceneActions.rtDidNotStart',{reason}))
    }
    return tr('agentContext.rayTracingRequested')
  }
  // The Studio Final window owns the render: the assistant presses its buttons.
  async function renderFinal({samples=32,transparent,download},{query,update}) {
    const problem=finalProblem(cur.s)
    if(problem) fail(problem)
    if(download && !asked('export',query)) fail(tr('sceneActions.exportOnRequest'))
    await closeDialog()
    openFinal()
    const alpha=$('#ptAlpha'), status=()=>$('#pt [role=status]')?.textContent||''
    $('#pt select').value=String(samples)
    if(transparent!==undefined && !alpha.disabled && alpha.checked!==transparent) {alpha.checked=transparent;alpha.onchange()}
    else if(transparent===false && alpha.disabled) {await closeDialog();fail(tr('sceneActions.theFrameIsTransparent'))}
    const before=lastFinal, stamp=JSON.stringify(cur.s)
    const progress=setInterval(()=>{if(status()) update?.(status())},1000)
    try {await $('#ptStart').onclick()} finally {clearInterval(progress)}
    if(lastFinal===before || lastFinal?.stamp!==stamp) {
      const reason=status()||tr('final.renderCancelled')
      await closeDialog()
      fail(tr('sceneActions.finalDidNotFinish',{reason}))
    }
    if(download) $('#ptSave').onclick()
    return lastFinal.message+(download?' · '+tr('sceneActions.pngSentToDownloads'):'')
  }
  async function exportFrames({format,frames:scope='current',numbers,shadows,rt,longSide}) {
    const chosen=numbers ? [...new Set(numbers)].map(i=>frames()[i-1]) : scope==='all' ? [...frames()] : [cur]
    if(chosen.some(f=>!f)) fail(tr('agentContext.thereIsNoSuchFrame'))
    if(rt && noRT()) fail(noRT())
    if(format==='jpg' && chosen.some(f=>f.s.bg===null && !activeTreatment(f.s))) fail(tr('sceneActions.jpgNeedsABackdrop'))
    await closeDialog()
    let name, reason
    try {name=await exportShot({format:format==='transparent'?'alpha':format,frames:chosen,shadows,rt,longSide})}
    catch(e) {reason=e.message}
    if(name) return tr('agentContext.sentToDownloads',{name})
    reason||=$('#export [role=status]')?.textContent
    await closeDialog()
    fail(reason||tr('agentContext.theExportDidNotFinish'))
  }
  function useHistory({action,version}) {
    if(action==='restore') {
      const v=cur.history[version-1]
      if(!v || v.shoot?.review) fail(tr('agentContext.thisVersionCannotBeRestored'))
      record(); cur.s=copy(v.s); cur.picked=version-1; selectFrame(cur)
      return tr('agentContext.versionRestored')
    }
    if(['undo','redo'].includes(action) && !cur[action].length) fail(tr('agentContext.theEditHistoryIsEmpty'))
    run({save_version:'saveVersion',save_view:'saveCam'}[action]||action)
    return {save_version:tr('agentContext.versionSaved'),save_view:tr('agentContext.viewSaved')}[action]||tr('agentContext.commandDone')
  }
  function useFrame({action,frame:number,kind,name}) {
    const f=number===undefined?cur:frames()[number-1]
    if(!f) fail(tr('agentContext.thereIsNoSuchFrame'))
    if(action==='create') {
      const id=Object.hasOwn(retiredModels,kind||'')?retiredModels[kind]:kind
      if(!samples.some(v=>v.items[0].kind===id)) fail(tr('agentContext.theObjectIsNotIn'))
      run('make:'+id)
      return tr('agentScene.frameCreated',{name:cur.s.name})
    }
    if(action==='rename') {
      const title=name?.trim()
      if(!title) fail(tr('sceneActions.enterAFrameName'))
      f.s.name=title
      if(standalone()) project.name=title
      f.s.ownName=true
      for(const v of [...f.undo,...f.redo,...f.history]) Object.assign(v.s,{name:title,ownName:true})
      markDirty(); redraw()
      return tr('sceneActions.frameRenamed',{name:title})
    }
    if(f!==cur) selectFrame(f)
    if(action==='open') return tr('agentContext.openedFrame',{frame:frames().indexOf(f)+1})
    run('copy')
    return tr('agentScene.frameCreated',{name:cur.s.name})
  }
  function useSettings({quality,rtDevice}) {
    if(rtDevice && !editableCyclesDevice()) fail(tr('sceneActions.rtDeviceIsFixed'))
    if(quality) {
      viewQuality=quality
      try {localStorage.setItem('mogup-quality',quality)} catch {}
      draw()
    }
    if(rtDevice) setCyclesPreference(rtDevice)
    return tr('sceneActions.settingsChanged')
  }
  const unsaved=()=>!!temporary && temporary.owner===project
  async function saveFrame({to,case:title,newCase}) {
    if(!unsaved()) fail(tr('sceneActions.theFrameIsAlreadySaved'))
    let existing=null, name=title?.trim()
    if(to==='case') {
      if(!name) fail(tr('library.newCaseName'))
      const same=p=>p.name.toLocaleLowerCase()===name.toLocaleLowerCase(), found=temporaryTargets().filter(same)
      if(found.length>1) fail(tr('agentContext.chooseOneExistingCaseBy'))
      existing=found[0]||null
      if(existing && newCase) fail(tr('agentContext.chooseAUniqueNameFor'))
      if(!existing && !newCase) fail(tr('sceneActions.thereIsNoSuchCase',{name}))
    }
    await closeDialog()
    const problem=await keepTemporaryFrame(to==='case'?'case':'draft',existing,name)
    if(problem) fail(problem)
    redraw()
    return to==='case'?tr('sceneActions.savedToCase',{name:project.name}):tr('sceneActions.savedToDrafts')
  }
  async function discardFrame() {
    if(!unsaved()) fail(tr('sceneActions.theFrameIsAlreadySaved'))
    if(temporary.owner.frames.some(f=>f.rendering)) fail(tr('agentContext.theFrameIsAlreadyBeing'))
    temporary=null
    await closeDialog(); idleScene(); run('projects')
    return tr('sceneActions.frameDiscarded')
  }
  async function execute(input,context,done=[]) {
    const queue=commands(input)
    for(const [i,{name,args}] of queue.entries()) {
      if(page!=='editor' || !cur) fail(tr('agentScene.openAnAvailableFrame'))
      if(i) await closeDialog()
      const before=cur, waits=['scene_final','scene_export','scene_set_render'].includes(name)
      done.push(await definitions[name].run(args,context))
      if(waits && cur!==before && i<queue.length-1) fail(tr('sceneActions.theFrameChangedStopped'))
    }
    return done
  }

  // ---- One summary for the assistant ---------------------------------------------------------
  const lightOf=s=>Object.fromEntries(Object.keys(light).filter(k=>!['look','scheme','hdri','optics'].includes(k) && s[k]!==undefined).map(k=>[k,s[k]]))
  function summary() {
    const schemes=userLightPresets.names()
    const base={lights:['soft','sun',...Object.keys(looks)],lightSchemes:schemes.length?schemes:undefined,rt:noRT()||true}
    if(page!=='editor' || !cur) return base
    const s=cur.s, finishes={}
    for(const o of s.items) finishes[o.kind]??=finishesOf(o)
    return {...base,screen:{'':'studio',simple:'rt8',cycles:'rt32'}[rtMode],final:finalProblem(s)||true,export:['png','jpg','transparent'],
      unsavedFrame:unsaved(),saveTo:unsaved()?temporaryTargets().map(p=>p.name):undefined,undo:cur.undo.length,redo:cur.redo.length,
      light:lightOf(s),finishes,backLabels:s.items.map(o=>supportsBackLabel(o.kind)?!!o.backLabel:null),
      stickers:s.items.map(o=>canSticker(o)),stickerImages:stickerImages().map((id,i)=>i+1+(project.brandAssets?.includes(id)&&uploads.get(id)?.filename?' '+uploads.get(id).filename:''))}
  }
  const shape=s=>s.type==='object'?'{'+Object.entries(s.properties).map(([k,v])=>k+(s.required.includes(k)?'':'?')+':'+shape(v)).join(', ')+'}':
    s.type==='array'?'['+shape(s.items)+',…]':s.enum?s.enum.join('|'):s.type==='boolean'?'bool':s.pattern?.startsWith('^#')?'#RRGGBB':
    s.type==='string'?'text':s.minimum+'…'+s.maximum
  const instructions=`
For everything below set tools:[{name,args},...] in the same JSON, up to 24. Scene edits (light, material, layer, label, sticker, brand, style) go first and change the frame that is open now, the other commands follow in order. To edit another frame, set frame:N next to tools: the frame opens first and gets the edits. Edits after copying, creating or undoing wait for the next message. The person sees the results of the commands, not your reply, so put what is left undone into later:"one short sentence in the language of the person" next to tools. Object numbers are the numbers after edits. Scene commands of one plan are one undo step. can in the state shows what this frame allows and why something is unavailable: read it, do not guess, and tell the person the reason. Change light, materials and numbers only when the person asks. scene_set_render, scene_final, scene_export, scene_save_frame and scene_discard_frame need a direct request in the current message. If can.unsavedFrame is true, never save or discard the frame on your own; ask the person to write where to save it.
${tools.map(t=>t.name+' '+shape(t.inputSchema)+' '+t.description).join('\n')}
`
  return Object.freeze({tools,validate,check,asked,edits,commands,prepare,edit,putStyle,execute,summary,instructions})
})()
