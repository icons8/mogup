import './editor/mcp-contract.js'
const {validate,isWrite}=globalThis.MogupMcpContract
// The request port is private to the app main process. The MCP client never controls grant/select.
export function createSceneHost(exchange,{allowAutomatic=()=>false,accessAllowed=()=>true}={}) {
  let grant=null,generation=0,preparing=null
  async function revoke(){
    generation++;grant=null
    try{await exchange('revoke',{})}catch{}
  }
  async function share(confirm,expectedVisit=null){
    const generationAtStart=++generation
    grant=null
    await exchange('revoke',{})
    if(generationAtStart!==generation)return {ok:false,error:'CANCELLED'}
    const proposal=await exchange('select',expectedVisit===null?{}:{visit:expectedVisit})
    if(!proposal?.ok)return {ok:false,error:proposal?.error==='FRAME_CHANGED'?'FRAME_CHANGED':'NO_ACTIVE_FRAME'}
    if(expectedVisit!==null&&proposal.value.visit!==expectedVisit)return {ok:false,error:'FRAME_CHANGED'}
    const choice=await confirm(proposal.value.label)
    if(generationAtStart!==generation)return {ok:false,error:'CANCELLED'}
    if(!choice)return revoke()
    const candidate={document:proposal.value.document,write:choice.write===true,image:choice.image===true,visit:proposal.value.visit}
    const result=await exchange('grant',{document:candidate.document,write:candidate.write,image:candidate.image})
    if(result?.ok && generationAtStart===generation)grant=candidate
    return result
  }
  async function prepareActive(expectedVisit=null){
    if(!accessAllowed()||!allowAutomatic())return {ok:false,error:'NO_SHARED_FRAME'}
    if(preparing){const result=await preparing;return expectedVisit!==null&&grant?.visit!==expectedVisit?{ok:false,error:'FRAME_CHANGED'}:result}
    preparing=share(async()=>accessAllowed()&&allowAutomatic()?{write:true,image:false}:null,expectedVisit)
    try{return await preparing}finally{preparing=null}
  }
  // Native owner-local Settings action only. Never exported as an MCP tool.
  // A new grant generations-fences every older job; disabling does not regrant.
  async function beginOwnerJob(expectedVisit,image){
    const arg={visit:expectedVisit,enabled:image}
    if(!arg||Object.keys(arg).length!==2||typeof arg.enabled!=='boolean'||!Number.isSafeInteger(arg.visit)||arg.visit<0)return {ok:false,error:'INVALID_PREVIEW_PREFERENCE'}
    if(!accessAllowed()||!allowAutomatic())return {ok:false,error:'NO_SHARED_FRAME'}
    if(grant&&grant.visit===arg.visit&&grant.image===arg.enabled){
      // Keep revision, idempotence and last remote undo entry on consecutive Send.
      const existing=grant,r=await exchange('scene_summary',{})
      if(existing===grant&&accessAllowed()&&r?.ok&&r.value?.document===existing.document)return {ok:true}
      if(existing!==grant||!accessAllowed())return {ok:false,error:'NO_SHARED_FRAME'}
    }
    const result=await share(async()=>accessAllowed()&&allowAutomatic()?{write:true,image:arg.enabled}:null,arg.visit)
    if(!result?.ok||!accessAllowed()||!grant||grant.image!==arg.enabled||grant.visit!==arg.visit)return {ok:false,error:result?.error||'NO_SHARED_FRAME'}
    return {ok:true}
  }
  async function call(op,args,expectedVisit=null){
    if(!validate(op,args))return {ok:false,error:'INVALID_ARGUMENT'}
    if(!accessAllowed()){if(grant)await revoke();return {ok:false,error:'NO_SHARED_FRAME'}}
    if(expectedVisit!==null&&(!Number.isSafeInteger(expectedVisit)||expectedVisit<0||op!=='scene_summary'))return {ok:false,error:'FRAME_CHANGED'}
    if(op==='scene_summary'&&allowAutomatic()&&(!grant||expectedVisit!==null&&grant.visit!==expectedVisit)){
      const fresh=await prepareActive(expectedVisit)
      if(!fresh?.ok)return {ok:false,error:fresh?.error||'NO_SHARED_FRAME'}
    }
    const current=grant
    if(!current)return {ok:false,error:'NO_SHARED_FRAME'}
    if(expectedVisit!==null&&current.visit!==expectedVisit)return {ok:false,error:'FRAME_CHANGED'}
    if(op!=='scene_summary'&&args.document!==current.document)return {ok:false,error:'WRONG_DOCUMENT'}
    if(op==='scene_render'&&!current.image||isWrite(op)&&!current.write)return {ok:false,error:'PERMISSION_DENIED'}
    const result=await exchange(op,args)
    if(grant!==current||!accessAllowed())return {ok:false,error:'NO_SHARED_FRAME'}
    if(result?.error==='NO_SHARED_FRAME'){
      grant=null
      // Only fresh summary can rebind current active frame; old writes never re-target.
      if(op==='scene_summary'&&allowAutomatic()&&accessAllowed()){
        const fresh=await prepareActive(expectedVisit);if(expectedVisit!==null&&(!fresh?.ok||grant?.visit!==expectedVisit))return {ok:false,error:'FRAME_CHANGED'};if(fresh?.ok&&grant&&accessAllowed()){
          const next=grant,summary=await exchange(op,args)
          if(grant===next&&accessAllowed())return summary
        }
      }
    }
    return result
  }
  return {call,share,revoke,beginOwnerJob,prepareActive,access:()=>grant&&accessAllowed()?{...grant,generation}:null}
}
