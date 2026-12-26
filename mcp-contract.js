// Shared allowlist used at both the MCP parser and trusted renderer boundary.
// No file/URL, arbitrary script, uploaded content or general-purpose JSON patch.
(() => {
  const uuid=/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i, hex=/^#[\da-f]{6}$/i
  const u={type:'string',format:'uuid'}, rev={type:'integer',minimum:1}, c={type:'string',pattern:'^#[0-9a-fA-F]{6}$'}
  const n=(minimum,maximum)=>({type:'number',minimum,maximum})
  const enumStr=(...values)=>({type:'string',enum:values})
  const bool={type:'boolean'}
  const object=(properties,required=Object.keys(properties),minProperties=required.length)=>({type:'object',properties,required,additionalProperties:false,minProperties})
  const patch=properties=>object(properties,[],1)
  const doc={document:u,revision:rev}, edit={...doc,requestId:u}
  const item={type:'integer',minimum:1,maximum:32}
  const stockKinds=Object.freeze(['book', 'box', 'can', 'bottle', 'cup', 'ampoule', 'badgeClip', 'badgeEvent', 'board6', 'bookletA5', 'bordeaux', 'boxDrawer', 'boxGift', 'boxMailer', 'boxSleeve', 'boxTuck', 'card90', 'cardEuro', 'cardPortrait', 'cardSquare', 'cardUS', 'cityBoard', 'cityLight', 'cupGlass', 'cupLatte', 'flyerDL', 'folderClosed', 'folderPFI', 'glassCase', 'glassPanel', 'keyHeart', 'keyMotel', 'keyRound', 'laptopAir', 'laptopAir15', 'laptopPro14', 'laptopPro16', 'laptopThinkPad', 'mirage', 'mugCamp', 'mugClassic', 'mugGlass', 'nalgene', 'noteWire', 'officina', 'penEntity', 'penKovu', 'phone17Pro', 'phoneCompact', 'phonePro', 'pillar', 'posterA2', 'sheetA3', 'sheetA4', 'sheetA5', 'sheetA6', 'siteWide', 'steinie', 'superSite', 'tabletAir', 'toteCanvas', 'toteCotton'])
  const px={type:'integer',minimum:240,maximum:3000}
  const tools=[
    {name:'scene_add_object',description:'Add one unbranded built-in mockup to this frame only. Existing objects and camera stay put. Up to 32 objects.',inputSchema:object({...edit,kind:enumStr(...stockKinds)})},
    {name:'scene_duplicate_object',description:'Duplicate one visible built-in item within the same frame without accessing its private image contents. Use the current index from scene_summary.',inputSchema:object({...edit,item})},
    {name:'scene_remove_object',description:'Only on explicit removal request: remove one visible built-in item by its current index. Other items remain unchanged. Undoable.',inputSchema:object({...edit,item})},
    {name:'scene_set_frame',description:'Set current frame pixel dimensions, transparent backdrop or floating mode. Width/height are independent; omit other fields to preserve them.',inputSchema:object({...edit,patch:patch({width:px,heightPx:px,floating:bool,transparent:bool})})},
    {name:'scene_summary',description:'Read the one shared frame: revision, current camera/light, visible item indices and safe built-in types, body material controls. No uploaded design content, files or paths.',inputSchema:object({})},
    {name:'scene_image_exchange',description:'Direct Dot GPT Image backend. Only with image_request_id from current explicit owner request. Use that id as requestId at every phase. First call phase=guide for the only permissible JPEG reference and target. Run your own hosted image generator once. Transport its actual PNG or JPEG bytes in sequential base64 parts of 32766 raw bytes (except last), each with 0-based part, total raw size, whole-file lowercase SHA-256 and mime. No paths, URLs, other pictures or extra prompts. Call phase=finish and repeat while pending; only applied is an edit. On generator quota/error return no_change with its reason; never substitute a provider.',inputSchema:object({...edit,phase:enumStr('guide','part','finish'),part:{type:'integer',minimum:0,maximum:256},size:{type:'integer',minimum:32,maximum:8388608},mime:enumStr('image/png','image/jpeg'),sha256:{type:'string',minLength:64,maxLength:64},data:{type:'string',minLength:4,maxLength:43688}},[...Object.keys(edit),'phase'])},
    {name:'scene_generate_image',description:'Use only the image_request_id returned by job_get for an explicitly authorized image generation. Set requestId to that ID. This uses the image provider connected in Mogup; no pixels, URLs, paths or additional prompt are accepted. Call again with identical arguments while generation is pending, not sooner than retry_after_ms. Report edited only after the applied revision receipt.',inputSchema:object(edit)},
    {name:'scene_set_background',description:'Set studio background color (#RRGGBB) only. Requires edit permission, current revision and unique requestId. Undoable.',inputSchema:object({...edit,color:c})},
    {name:'scene_set_camera',description:'Edit camera only, absolute degrees and zoom. Omit fields to preserve them. Use current scene revision and a unique requestId; undoable.',inputSchema:object({...edit,patch:patch({angle:n(-180,180),elev:n(-89.9,89.9),cameraRoll:n(-180,180),zoom:n(.2,3),fov:n(15,85),px:n(-1,1),py:n(-1,1)})})},
    {name:'scene_set_light',description:'Edit studio lighting only. A look changes the preset and resets preset settings; power, direction and sharpness override the selected preset. Undoable.',inputSchema:object({...edit,patch:patch({look:enumStr('atelier','white','gallery','beam','cyclo','studio','contour','window','horizon'),power:n(10,200),direction:n(-180,180),shadowSharpness:n(0,100),shadowFade:n(0,100),kelvin:n(2500,10000),iblPower:n(0,250),iblAngle:n(-180,180),lightCard:n(0,200),bankWidth:n(5,180),slit:n(10,160),bounce:n(0,100),tintShadows:bool})})},
    {name:'scene_set_material',description:'Edit body finish, glass and ribbed band controls (ribOffset/Height only in band mode), or a supported surface texture of one visible item by its 1-based index from scene_summary. No files or artwork. Undoable.',inputSchema:object({...edit,item,patch:patch({color:c,gloss:n(0,100),metal:n(0,100),finishMap:enumStr('none','paper','ribs'),bump:n(0,100),normalMap:n(0,100),repeatMap:n(30,200),ribFull:bool,ribOffset:n(-100,100),ribHeight:n(5,95),glass:bool,frost:bool,glassBlur:n(0,100),refraction:n(0,100),ior:n(100,210),reflect:n(0,200),through:n(0,100),density:n(0,200),wallScale:n(30,180),baseScale:n(30,180),shine:n(0,100)})})},
    {name:'scene_set_object',description:'Edit one visible item by its 1-based index from scene_summary: absolute position (X right, Y toward viewer, Z up), angles in degrees, scale or hidden. Does not create/delete objects. Undoable.',inputSchema:object({...edit,item,patch:patch({x:n(-4,4),y:n(-4,4),z:n(-4,4),yaw:n(-180,180),pitch:n(-180,180),roll:n(-180,180),scale:n(.2,3),hidden:bool})})},
    {name:'scene_undo_edit',description:'Undo the latest remote change only if it is still the latest current scene change. Never undoes an unrelated local action. Requires edit permission and current revision.',inputSchema:object(edit)},
    {name:'scene_render',description:'Return a bounded JPEG of the currently displayed frame, only inside the current owner-submitted job and current revision on a connection permitting visible-frame access. Never captures the desktop, another frame, history or previous RT pose.',inputSchema:object(doc)}
  ]
  for(const t of tools){
    const readOnly=['scene_summary','scene_render'].includes(t.name)
    t.annotations={readOnlyHint:readOnly,destructiveHint:t.name==='scene_remove_object',idempotentHint:true,openWorldHint:false}
  }
  const byName=new Map(tools.map(t=>[t.name,t]))
  const isObject=x=>x!==null&&typeof x==='object'&&!Array.isArray(x)&&[Object.prototype,null].includes(Object.getPrototypeOf(x))
  function valid(s,x){
    if(s.type==='object'){
      if(!isObject(x)||Object.keys(x).length<s.minProperties)return false
      return s.required.every(k=>Object.hasOwn(x,k))&&Object.keys(x).every(k=>Object.hasOwn(s.properties,k)&&valid(s.properties[k],x[k]))
    }
    if(s.type==='string')return typeof x==='string'&&(!s.minLength||x.length>=s.minLength)&&(!s.maxLength||x.length<=s.maxLength)&&(!s.format||uuid.test(x))&&(!s.pattern||hex.test(x))&&(!s.enum||s.enum.includes(x))
    if(s.type==='boolean')return typeof x==='boolean'
    return Number.isFinite(x)&&(s.type!=='integer'||Number.isSafeInteger(x))&&x>=s.minimum&&(s.maximum===undefined||x<=s.maximum)
  }
  const validate=(op,args)=>byName.has(op)&&valid(byName.get(op).inputSchema,args)&&(op!=='scene_image_exchange'||
    args.phase==='part'&&Object.keys(args).length===9&&/^[a-f0-9]{64}$/.test(args.sha256)&&/^[A-Za-z0-9+/]+={0,2}$/.test(args.data)||op==='scene_image_exchange'&&args.phase!=='part'&&Object.keys(args).length===4)
  const isWrite=op=>byName.has(op)&&!['scene_summary','scene_render'].includes(op)
  const defaultDelegation=Object.freeze({enabled:false,model:'gpt-6.2-astra',effort:'ultra'})
  const choices=Object.freeze(['gpt-6.2-astra:ultra','gpt-6.2-astra:high','gpt-6.2-sol:high'])
  const validDelegation=p=>isObject(p)&&Object.keys(p).length===3&&['enabled','model','effort'].every(k=>Object.hasOwn(p,k))&&typeof p.enabled==='boolean'&&typeof p.model==='string'&&typeof p.effort==='string'&&choices.includes(p.model+':'+p.effort)
  globalThis.MogupMcpContract=Object.freeze({tools,validate,isWrite,stockKinds,defaultDelegation,choices,validDelegation})
})()
