import './editor/mcp-contract.js'
import {createHash,randomBytes,randomUUID,timingSafeEqual} from 'node:crypto'
import {pairingDigest} from './dot-v3-store.mjs'
import {callbackURL,keyFrom,signed,callbackReason} from './dot-v3-webhook.mjs'
const contract=globalThis.MogupMcpContract
const token=()=>randomBytes(24).toString('base64url')
const eq=(a,b)=>{const x=Buffer.from(String(a)),y=Buffer.from(String(b));return x.length===y.length&&timingSafeEqual(x,y)}
const id=s=>typeof s==='string'&&/^[\w-]{1,128}$/.test(s)
const validText=(s,max=2000)=>typeof s==='string'&&s.trim()!==''&&Buffer.byteLength(s,'utf8')<=max
const rev=n=>Number.isSafeInteger(n)&&n>0
const shape=(a,fields)=>a&&typeof a==='object'&&!Array.isArray(a)&&Object.keys(a).length===fields.length&&fields.every(k=>Object.hasOwn(a,k))
const ident={type:'string',maxLength:128,pattern:'^[\\w-]+$'}, revision={type:'integer',minimum:1}, text={type:'string',maxLength:2000}
const schema=properties=>({type:'object',properties,required:Object.keys(properties),additionalProperties:false})
const jobFields={job_id:ident,claim_id:ident}
const tools=[
  ...contract.tools.map(t=>t.name==='scene_summary'?t:{...t,description:t.description+' For Dot V3 first claim a current owner-submitted job using job_get.',inputSchema:{...t.inputSchema,properties:{...t.inputSchema.properties,...jobFields},required:[...t.inputSchema.required,...Object.keys(jobFields)],minProperties:t.inputSchema.minProperties+2}}),
  {name:'job_get',description:'First claim and read the exact user-authored pending job using device_id, job_id and request_id. For an auto job, after reading the prompt call job_get again with the same request_id and intent=question or edit. Choose question for an informational request; edit only when the owner explicitly asks a scene change. Never invent or perform changes for questions. If an image capability was issued, follow image_tool/image_first_phase for your own GPT Image, preserving target and matching job; do not silently switch providers. Use routing_policy on the exact prompt: respect explicit OFF (no internal agent); when enabled, creative choices use the selected model/effort, determined commands stay with Dot. This does not grant permission or mean the worker has run. Return job_result after actual operations.',inputSchema:{...schema({device_id:ident,job_id:ident,request_id:ident}),properties:{device_id:ident,job_id:ident,request_id:ident,intent:{type:'string',enum:['question','edit']}}}},
  {name:'job_result',description:'Return actual response text to Mogup. For auto jobs use outcome=answer (question, no edits), edited (one or more actual scene edit receipts), or no_change (edit requested but nothing changed; say so explicitly). Use latest revision; never claim edits without receipts.',inputSchema:{...schema({...jobFields,device_id:ident,document:ident,revision,request_id:ident,reply:text}),properties:{...jobFields,device_id:ident,document:ident,revision,request_id:ident,reply:text,outcome:{type:'string',enum:['answer','edited','no_change']}}}}
]
for(const t of tools)if(t.name.startsWith('job_'))t.annotations={readOnlyHint:false,destructiveHint:false,idempotentHint:true,openWorldHint:false}
// Advisory only. Real cloud executor chooses its available worker; this cannot grant
// permission, change edit intent, rewrite owner text, choose another image account, or run a local model.
export const routingPolicy=Object.freeze({
  classify:'semantic_in_cloud',
  precedence:'If delegation_preference.enabled is false, Dot handles everything itself and never delegates. If true, use only its validated model + effort for creative work, direct commands stay with Dot. Without a preference honor only the owner’s existing explicit subscription policy. Do not substitute another agent if unavailable.',
  dot:'Direct, determined requests: the owner specified the change. No design choice was delegated; no numbers are required.',
  creative_agent:'Any request to invent, choose, compare, improve creatively or judge design quality in any area, including a single property or a request with numbers. When enabled, delegate internally to the selected model and effort; only claim delegation if it actually runs.',
  mixed:'If any part needs design judgment, when enabled use the selected internal agent for the design decision; Dot may apply the resulting scoped edits. If interpretation is uncertain, reason from the exact prompt and visible frame, never route by a word list, category or number. Ask only if the owner must decide.',
  permission:'Not edit intent or image permission. An informational comparison remains read-only unless a change is explicitly requested.'
})
const event={name:'job.ready',description:'One explicitly submitted task from this owner-device Mogup editor. Subscription requires one-time pairing code shown in the local app. Payload only carries opaque IDs; read job_get.',delivery:['webhook'],inputSchema:schema({device_id:ident,pairing_code:ident}),payloadSchema:schema({device_id:ident,job_id:ident})}
export function createDotService({host,deliver,now=()=>Date.now(),deviceToken,deviceId='device_'+token(),callbackValidator=callbackURL,random=token,diagnostic=()=>{},store=null,leaseMs=3600000,maxLeaseMs=leaseMs}){
  const durable=store?.load()
  if(durable)deviceId=durable.deviceId
  if(typeof deliver!=='function'||typeof deviceToken!=='string'||deviceToken.length<32||!id(deviceId))throw Error('REQUIRE_DEVICE_AUTH')
  if(!Number.isSafeInteger(leaseMs)||!Number.isSafeInteger(maxLeaseMs)||leaseMs<1000||maxLeaseMs<leaseMs)throw Error('INVALID_LEASE')
  let pairing=null, subscription=null, busy=false, activeJob=null, submitting=false, subBusy=false, restored=false, storageFault=false, closed=false, pendingSubscription=null, recoverAt=0
  if(durable?.subscription){
    let prev=durable.subscription
    // Never restore a frame grant, prompt or in-flight job; only the subscription.
    if(prev.expires>now()){
      if(prev.previousSigningKey!==null&&prev.previousUntil<=now())throw Error('DOT_STORE_REFRESH_REQUIRED')
      subscription={id:prev.id,url:callbackValidator(prev.url),key:keyFrom('whsec_'+prev.signingKey),pairingHash:prev.pairingHash,expires:prev.expires,verifiedAt:prev.verifiedAt,previousKey:prev.previousSigningKey&&prev.previousUntil>now()?keyFrom('whsec_'+prev.previousSigningKey):null,previousUntil:prev.previousUntil}
      restored=true
    }else throw Error('DOT_STORE_REFRESH_REQUIRED')
  }
  const jobs=new Map()
  function auth(raw){return typeof raw==='string'&&eq(raw,deviceToken)}
  let maintaining=false
  async function maintenance(){
    if(maintaining||closed||!subscription&&!storageFault||storageFault&&now()<recoverAt)return
    maintaining=true
    try{
      if(activeJob)getJob(activeJob) // expire any remaining volatile image buffers
      if(storageFault){await recover();return}
      if(subscription.expires<=now()){await revoke()}
      else if(subscription.previousKey&&subscription.previousUntil<=now()){
        const prior=subscription,next={...subscription,previousKey:null,previousUntil:null}
        // Update memory before await, preventing obsolete signatures during provider IO.
        subscription=next
        await persist(next)
      }
    }catch{} // status reports storageFault, never fake success
    finally{maintaining=false}
  }
  function localStatus(){
    return {deviceId,referenceImagesVersion:1,delegationPreferenceVersion:1,durable:!!store,storageFault,restored,paired:!closed&&!storageFault&&!!subscription&&subscription.expires>now(),pairingCode:pairing?.expires>now()?pairing.code:null,
      pairingExpires:pairing?.expires??null,subscriptionExpires:subscription?.expires??null,activeJob:activeJob??null}
  }
  function pair(){
    if(subBusy)throw Error('BUSY')
    if(closed||storageFault)throw Error('DOT_STORAGE_UNAVAILABLE')
    if(subscription&&subscription.expires>now())throw Error('ALREADY_PAIRED')
    pairing={code:random(),expires:now()+300000};return localStatus()
  }
  async function currentSummary(expectedVisit=null){
    const r=await host.call('scene_summary',{},expectedVisit)
    if(!r?.ok)throw Error(r?.error||'NO_SHARED_FRAME')
    return r.value
  }
  async function persist(sub){
    if(!store)return
    try{await store.saveSubscription(sub?{id:sub.id,url:sub.url,signingKey:sub.key.toString('base64'),pairingHash:sub.pairingHash,expires:sub.expires,verifiedAt:sub.verifiedAt,previousSigningKey:sub.previousKey?sub.previousKey.toString('base64'):null,previousUntil:sub.previousKey?sub.previousUntil:null}:null)}
    catch{storageFault=true;recoverAt=now()+30000;subscription=null;pairing=null;cancelJobs();throw Error('DOT_STORAGE_UNAVAILABLE')}
  }
  // A failed write closes access at once. It opens again only when a full revocation
  // is really stored, so an interrupted permission never comes back by itself.
  async function recover(){
    if(!storageFault||closed||subBusy)return
    await persist(null)
    if(!closed)storageFault=false
  }
  async function subscribe(p){
    if(closed||storageFault)throw Error('DOT_STORAGE_UNAVAILABLE')
    if(subBusy)throw Error('BUSY')
    subBusy=true
    let proposal=null
    try{
      if(p?.name!==event.name||!shape(p.arguments,['device_id','pairing_code'])||p.arguments.device_id!==deviceId||!id(p.arguments.pairing_code)||p.delivery?.mode!=='webhook'||p.cursor!=null)throw Error('INVALID_SUBSCRIPTION')
      const url=callbackValidator(p.delivery.url),key=keyFrom(p.delivery.secret),hash=pairingDigest(p.arguments.pairing_code)
      const subID='sub_'+createHash('sha256').update(JSON.stringify([deviceId,p.arguments.pairing_code,event.name,url])).digest('hex').slice(0,32)
      const priorSub=subscription,refresh=priorSub?.id===subID&&priorSub.expires>now()&&eq(priorSub.pairingHash,hash)
      if(!refresh&&(!pairing||pairing.expires<=now()||!eq(pairing.code,p.arguments.pairing_code)))throw Error('PAIR_DEVICE_FIRST')
      if(!refresh&&subscription&&subscription.expires>now())throw Error('ALREADY_PAIRED')
      const ttl=p.ttlMs===null?leaseMs:p.ttlMs??leaseMs
      if(!Number.isSafeInteger(ttl)||ttl<1000)throw Error('INVALID_TTL')
      const next={id:subID,url,key,pairingHash:hash,expires:now()+Math.min(ttl,maxLeaseMs),verifiedAt:now()}
      proposal={id:subID,url,pairingHash:hash,cancelled:false,refresh,committing:false};pendingSubscription=proposal
      const challenge=random(),prior=pairing
      let r
      try{r=await deliver(signed(next,{type:'verification',challenge},'verify_'+random(),now()))}
      catch(e){const reason=callbackReason(e);diagnostic('verification_failed',reason);const x=Error('CALLBACK_FAILED');x.callbackReason=reason;throw x}
      if(!r||r.status<200||r.status>=300||!eq(r.body?.challenge,challenge)){
        diagnostic('verification_failed','challenge_failed');const x=Error('CALLBACK_FAILED');x.callbackReason='challenge_failed';throw x
      }
      diagnostic('verification_ok',null)
      if(closed||storageFault||pendingSubscription!==proposal||proposal.cancelled|| (refresh?subscription!==priorSub||priorSub.expires<=now():pairing!==prior||pairing.expires<=now()))throw Error('PAIRING_REVOKED')
      next.verifiedAt=now();next.expires=now()+Math.min(ttl,maxLeaseMs)
      if(refresh){
        if(!eq(priorSub.key.toString('base64'),next.key.toString('base64'))){
          next.previousKey=priorSub.key;next.previousUntil=Math.min(next.expires,now()+300000)
        }else if(priorSub.previousKey&&priorSub.previousUntil>now()){
          next.previousKey=priorSub.previousKey;next.previousUntil=Math.min(next.expires,priorSub.previousUntil)
        }
      }
      // Save encrypted before acknowledging; a persistence failure must never claim a subscription succeeded.
      proposal.committing=true
      await persist(next)
      if(closed||storageFault||pendingSubscription!==proposal||proposal.cancelled)throw Error('PAIRING_REVOKED')
      if(next.expires<=now()){await revoke();throw Error('SUBSCRIPTION_EXPIRED')}
      subscription=next;pairing=null;restored=false
      diagnostic('subscription_accepted',null)
      return {id:next.id,refreshBefore:new Date(next.expires).toISOString(),cursor:null,truncated:false}
    }finally{if(pendingSubscription===proposal)pendingSubscription=null;subBusy=false}
  }
  async function unsubscribe(p){
    if(p?.name!==event.name||!shape(p.arguments,['device_id','pairing_code'])||p.arguments.device_id!==deviceId||!id(p.arguments.pairing_code)||p.delivery?.mode!=='webhook')throw Error('INVALID_SUBSCRIPTION')
    const hash=pairingDigest(p.arguments.pairing_code),url=callbackValidator(p.delivery.url)
    if(pendingSubscription&&eq(hash,pendingSubscription.pairingHash)&&url===pendingSubscription.url){
      pendingSubscription.cancelled=true
      // A cloud unsubscribe can arrive before its verification challenge completes.
      // Revoke the same pending identity now; delayed success cannot persist it.
      await revoke()
    }else if(subscription&&eq(hash,subscription.pairingHash)&&url===subscription.url)await revoke()
    return {}
  }
  function cancelJobs(){
    for(const j of jobs.values())if(!['complete','cancelled','expired','failed'].includes(j.state)){j.state='cancelled';j.references=[]}
    activeJob=null
  }
  async function revoke(){
    if(pendingSubscription)pendingSubscription.cancelled=true
    subscription=null;pairing=null;restored=false;cancelJobs();await persist(null)
  }
  // Closing Mogup cancels volatile jobs and grants; it is NOT a user disconnect.
  function closeSession(){
    if(pendingSubscription){
      pendingSubscription.cancelled=true
      // First subscription not yet acknowledged: write a crash-safe tombstone
      // synchronously at async store boundary, then queue durable null.
      if(pendingSubscription.committing&&!pendingSubscription.refresh)void persist(null).catch(()=>{})
    }
    closed=true;pairing=null;subscription=null;cancelJobs()
  }
  function getJob(jobId){
    const j=jobs.get(jobId);if(!j)throw Error('UNKNOWN_JOB')
    if(j.expires<=now()&&!['complete','cancelled','failed','expired'].includes(j.state)){j.state='expired';j.references=[];if(activeJob===j.id)activeJob=null}
    return j
  }
  function localJob(jobId){
    const j=getJob(jobId)
    // only locally requested job fields; no webhook secret or pairing capability
    return {id:j.id,state:j.state,reply:j.reply??null,editCount:j.edits,revision:j.revision,error:j.error??null}
  }
  function cancel(jobId){
    const j=getJob(jobId);if(['complete','cancelled','failed','expired'].includes(j.state))return localJob(jobId)
    j.state='cancelled';j.references=[];if(activeJob===j.id)activeJob=null;return localJob(jobId)
  }
  // Only canvas-encoded reference pixels selected by the owner for this Send.
  // No File objects, paths, URLs, EXIF, thumbnails, ICC or comment blocks.
  function readReferences(refs){
    if(refs===undefined)return []
    const invalid=()=>{throw Error('INVALID_REFERENCE_IMAGE')}
    if(!Array.isArray(refs)||refs.length<1||refs.length>6)invalid()
    let total=0
    return refs.map(data=>{
      if(typeof data!=='string'||!data.length||(total+=data.length)>2800000||data.length>1500000)invalid()
      const b=Buffer.from(data,'base64')
      if(b.toString('base64')!==data||b.length<16||b.readUInt16BE(0)!==0xffd8)invalid()
      let i=2,frame=false,scan=false
      while(i<b.length){
        if(b[i++]!==255)invalid()
        while(i<b.length&&b[i]===255)i++
        const m=b[i++]
        if(m===217){if(!scan||i!==b.length)invalid();return data}
        if(m===undefined||i+2>b.length)invalid()
        const len=b.readUInt16BE(i),next=i+len
        if(len<2||next>b.length)invalid()
        if(m===224){if(len!==16||b.toString('ascii',i+2,i+7)!=='JFIF\0'||b[i+14]||b[i+15])invalid()}
        else if(m===192||m===194){
          if(frame||len<11||b[i+2]!==8||![1,3].includes(b[i+7])||len!==8+3*b[i+7])invalid()
          const h=b.readUInt16BE(i+3),w=b.readUInt16BE(i+5);if(!w||!h||w>1024||h>1024)invalid()
          frame=true
        }else if(m===218){
          if(!frame||len<8)invalid()
          scan=true;i=next
          while(i<b.length){
            i=b.indexOf(255,i);if(i<0)invalid()
            let j=i+1;while(j<b.length&&b[j]===255)j++
            if(b[j]===0||b[j]>=208&&b[j]<=215){i=j+1;continue}
            break
          }
          continue
        }else if(![196,219,221].includes(m))invalid()
        i=next
      }
      invalid()
    })
  }
  async function submit({prompt,requireEdit=null,visit=null,imageRequestId=null,imageBackend=null,delegationPreference=undefined,previewAllowed=undefined,referenceImages=undefined}){
    if(submitting)throw Error('JOB_BUSY')
    submitting=true
    try{
    const sub=subscription
    if(delegationPreference!==undefined&&!contract.validDelegation(delegationPreference))throw Error('INVALID_DELEGATION_PREFERENCE')
    const delegation=delegationPreference===undefined?undefined:{...delegationPreference}
    if(closed||storageFault||!sub||sub.expires<=now())throw Error('DOT_NOT_PAIRED')
    if(imageBackend!==null&&(!imageRequestId||!['dot_gpt_image','mogup_chatgpt_image'].includes(imageBackend)))throw Error('INVALID_IMAGE_BACKEND')
    if(imageRequestId!==null&&(requireEdit===false||!Number.isSafeInteger(visit)||!(/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(imageRequestId))))throw Error('INVALID_IMAGE_REQUEST');
    if(!validText(prompt)||!(requireEdit===null||typeof requireEdit==='boolean')||visit!==null&&(!Number.isSafeInteger(visit)||visit<0))throw Error('INVALID_PROMPT')
    if(activeJob){const old=getJob(activeJob);if(!['complete','cancelled','expired','failed'].includes(old.state))throw Error('JOB_BUSY')}
    // Fresh owner-submitted job may bind the current active frame via pre-consented summary.
    if(referenceImages!==undefined&&previewAllowed!==true)throw Error('DOT_PREVIEW_CONSENT_REQUIRED')
    const references=readReferences(referenceImages)
    if(previewAllowed!==undefined){
      if(typeof previewAllowed!=='boolean'||!host.beginOwnerJob||!Number.isSafeInteger(visit)||visit<0)throw Error('INVALID_PREVIEW_PREFERENCE')
      const fresh=await host.beginOwnerJob(visit,previewAllowed);if(!fresh?.ok)throw Error(fresh?.error||'NO_SHARED_FRAME')
    }
    const before=host.access?.()
    if(requireEdit!==false&&before&&!before.write)throw Error('SHARE_FRAME_WITH_EDIT_PERMISSION')
    let s
    try{s=await currentSummary(visit)}catch(e){if(e.message==='NO_SHARED_FRAME')throw Error('SHARE_FRAME_WITH_EDIT_PERMISSION');throw e}
    const grant=host.access?.()
    if(!grant||requireEdit!==false&&!grant.write)throw Error('SHARE_FRAME_WITH_EDIT_PERMISSION')
    if(references.length&&!grant.image)throw Error('DOT_PREVIEW_CONSENT_REQUIRED')
    if(subscription!==sub||sub.expires<=now()||grant.document!==s.document||visit!==null&&grant.visit!==visit)throw Error('SHARE_CHANGED')
    const j={id:random(),references,mayPreview:previewAllowed===true&&grant.image===true,delegation,imageRequestId,imageBackend:imageBackend||'dot_gpt_image',document:s.document,revision:s.revision,prompt,requireEdit,intent:requireEdit===null?null:requireEdit?'edit':'question',state:'queued',created:now(),expires:now()+300000,eventId:'evt_'+random(),edits:0,attempts:0,commands:new Map(),subscriptionID:sub.id,grant}
    jobs.set(j.id,j);activeJob=j.id
    // Bounded in-memory history; do not retain user prompts past this app session.
    while(jobs.size>24){const first=jobs.keys().next().value;if(first===activeJob)break;jobs.delete(first)}
    return {id:j.id,state:j.state,...(references.length?{referenceCount:references.length}:{})}
    }finally{submitting=false}
  }
  async function deliverPending(jobId){
    const j=getJob(jobId), sub=subscription
    if(!sub||sub.id!==j.subscriptionID||sub.expires<=now()||j.state!=='queued'||j.delivering||j.nextAttempt>now())return localJob(jobId)
    try{await verifyLive(j)}catch{return localJob(jobId)}
    assertLive(j)
    if(j.delivering||j.state!=='queued'||subscription!==sub)return localJob(jobId)
    j.delivering=true
    try{
      const payload={eventId:j.eventId,name:event.name,timestamp:new Date(j.created).toISOString(),data:{device_id:deviceId,job_id:j.id},cursor:null}
      let result
      try{result=await deliver(signed(sub,payload,j.eventId,now()))}catch{result={status:503}}
      try{assertLive(j)}catch{return localJob(jobId)}
      if(subscription!==sub)return localJob(jobId)
      j.attempts++
      const ok=result.status>=200&&result.status<300
      if(ok&&j.state==='queued'){j.state='event_accepted';restored=false}
      else if(!ok&&j.state==='queued'){
        const transient=result.status===429||result.status>=500&&result.status<=599
        if(!transient||j.attempts>=3){j.state='failed';j.references=[];j.error='EVENT_DELIVERY_FAILED';if(activeJob===j.id)activeJob=null}
        else j.nextAttempt=now()+Math.max(1000*2**(j.attempts-1),result.retryAfterMs??0)
      }
      return localJob(jobId)
    }finally{j.delivering=false}
  }
  function sameGrant(a,b){return !!a&&!!b&&a.document===b.document&&a.generation===b.generation&&a.write===b.write&&a.image===b.image}
  const frameErrors=new Set(['NO_SHARED_FRAME','NO_ACTIVE_FRAME','FRAME_CHANGED','SCENE_CHANGED','EDITOR_TIMEOUT','UNAVAILABLE','DOT_TIMEOUT','DOT_DISCONNECTED','DOT_LOCAL_UNAVAILABLE'])
  function failFrame(j,reason='NO_SHARED_FRAME'){
    if(!['complete','cancelled','expired','failed'].includes(j.state)){
      if(j.expires<=now())j.state='expired'
      else {j.state='failed';j.error=frameErrors.has(reason)?reason:'NO_SHARED_FRAME'}
    }
    j.references=[];if(activeJob===j.id)activeJob=null
  }
  function invalidateFrame(){
    // Local lifecycle only: never revoke standing subscription or global consent.
    if(activeJob){const j=getJob(activeJob);failFrame(j)}
  }
  function assertLive(j){
    if(activeJob===j.id&&!sameGrant(j.grant,host.access?.())){
      failFrame(j);throw Error('JOB_EXPIRED_OR_REVOKED')
    }
    if(closed||storageFault||!subscription||subscription.expires<=now()||subscription.id!==j.subscriptionID||
      j.expires<=now()||activeJob!==j.id||!sameGrant(j.grant,host.access?.())||
      ['complete','cancelled','expired','failed'].includes(j.state)){
      if(j.expires<=now()&&!['complete','cancelled','expired','failed'].includes(j.state)){j.state='expired';j.references=[];if(activeJob===j.id)activeJob=null}
      else if(j.state!=='complete')cancel(j.id)
      throw Error('JOB_EXPIRED_OR_REVOKED')
    }
  }
  async function verifyLive(j){
    assertLive(j)
    let s
    try{s=await currentSummary()}catch(e){failFrame(j,e?.message);throw e}
    assertLive(j)
    if(s.document!==j.document||s.revision!==j.revision){failFrame(j,'SCENE_CHANGED');throw Error('SCENE_CHANGED')}
    return s
  }
  async function get(a){
    if(!(shape(a,['device_id','job_id','request_id'])||shape(a,['device_id','job_id','request_id','intent'])&&['question','edit'].includes(a.intent))||a.device_id!==deviceId||!id(a.request_id))throw Error('INVALID_ARGUMENT')
    const j=getJob(a.job_id);await verifyLive(j)
    if(j.state==='complete')throw Error('JOB_COMPLETE')
    if(j.claim&&j.claim.request!==a.request_id)throw Error('ALREADY_CLAIMED')
    if(!j.claim){
      if(a.intent!==undefined)throw Error('READ_PROMPT_FIRST')
      j.claim={id:random(),request:a.request_id};j.state='claimed'
    }else if(a.intent!==undefined){
      if(j.intent&&j.intent!==a.intent)throw Error('INTENT_ALREADY_SET')
      if(a.intent==='edit'&&!j.grant.write)throw Error('PERMISSION_DENIED')
      j.intent=a.intent
    }
    return {...(j.references.length?{attached_reference_images:j.references.length,reference_source:'Owner-selected photos attached to this message, not the current scene.'}:{}),preview_available:j.mayPreview===true,...(j.delegation===undefined?{}:{delegation_preference:{...j.delegation}}),routing_policy:routingPolicy,...(j.imageRequestId?{image_request_id:j.imageRequestId,image_backend:j.imageBackend,image_tool:j.imageBackend==='dot_gpt_image'?'scene_image_exchange':'scene_generate_image',...(j.imageBackend==='dot_gpt_image'?{image_first_phase:'guide'}:{})}:{}),job_id:j.id,claim_id:j.claim.id,document:j.document,revision:j.revision,prompt:j.prompt,require_edit:j.intent===null?null:j.intent==='edit',mode:j.requireEdit===null?'auto':'explicit',intent:j.intent}
  }
  async function result(a){
    if(!(shape(a,['device_id','job_id','claim_id','document','revision','request_id','reply'])||shape(a,['device_id','job_id','claim_id','document','revision','request_id','reply','outcome'])&&['answer','edited','no_change'].includes(a.outcome))||a.device_id!==deviceId||!validText(a.reply)||!id(a.request_id)||!rev(a.revision))throw Error('INVALID_ARGUMENT')
    const j=getJob(a.job_id)
    if(!j.claim||j.claim.id!==a.claim_id||a.document!==j.document||a.revision!==j.revision)throw Error('CONFLICT')
    if(j.finish){
      if(closed||storageFault||!subscription||subscription.id!==j.subscriptionID||subscription.expires<=now()||j.expires<=now()||!sameGrant(j.grant,host.access?.()))throw Error('JOB_EXPIRED_OR_REVOKED')
      if(j.finish.id!==a.request_id||j.reply!==a.reply||j.finish.outcome!==a.outcome)throw Error('CONFLICT')
      return {id:j.id,state:'complete',editCount:j.edits,revision:j.revision}
    }
    await verifyLive(j)
    if(j.requireEdit===null){
      if(!j.intent)throw Error('JOB_INTENT_REQUIRED')
      if(j.intent==='question'&&(a.outcome!=='answer'||j.edits!==0))throw Error('READ_ONLY_JOB')
      if(j.intent==='edit'&&!((a.outcome==='edited'&&j.edits>0)||(a.outcome==='no_change'&&j.edits===0)))throw Error('ACTUAL_EDIT_REQUIRED')
    }else if(j.requireEdit&&j.edits===0)throw Error('ACTUAL_EDIT_REQUIRED')
    j.reply=a.reply;j.finish={id:a.request_id,outcome:a.outcome};j.state='complete';j.references=[];if(activeJob===j.id)activeJob=null
    return localJob(j.id)
  }
  async function scene(name,a){
    if(name==='scene_summary')return host.call(name,a)
    if(!a||!id(a.job_id)||!id(a.claim_id))throw Error('JOB_CLAIM_REQUIRED')
    const {job_id,claim_id,...args}=a,j=getJob(job_id)
    if(j.state!=='claimed'||j.claim?.id!==claim_id||args.document!==j.document)throw Error('JOB_CLAIM_REQUIRED')
    if(name==='scene_render'&&!j.mayPreview)throw Error('PERMISSION_DENIED')
    const imageOp=name==='scene_generate_image'||name==='scene_image_exchange'
    if(imageOp&&!contract.validate(name,args))throw Error('INVALID_ARGUMENT')
    if(imageOp&&(!j.imageRequestId||args.requestId!==j.imageRequestId||j.intent!=='edit'))throw Error('EXPLICIT_IMAGE_REQUEST_REQUIRED')
    if(imageOp&&(name==='scene_image_exchange')!==(j.imageBackend==='dot_gpt_image'))throw Error('IMAGE_BACKEND_NOT_AUTHORIZED')
    const old=args.requestId&&j.commands.get(args.requestId)
    if(old){
      if(old.name!==name||old.signature!==JSON.stringify(args)||old.to!==j.revision)throw Error('CONFLICT')
      await verifyLive(j);return old.response
    }
    await verifyLive(j)
    if(args.revision!==j.revision)throw Error('CONFLICT')
    if(contract.isWrite(name)&&j.intent===null)throw Error('JOB_INTENT_REQUIRED')
    if(contract.isWrite(name)&&j.intent!=='edit')throw Error('READ_ONLY_JOB')
    assertLive(j)
    let r
    try{r=await host.call(name,args)}catch(e){if(frameErrors.has(e?.message))failFrame(j,e.message);throw e}
    if(!r?.ok&&frameErrors.has(r?.error))failFrame(j,r.error)
    assertLive(j)
    if(name==='scene_render'&&r?.ok){
      if(typeof r.jpeg!=='string'||r.jpeg.length<4||r.jpeg.length>3000000||!r.jpeg.startsWith('/9j/'))throw Error('INVALID_PREVIEW')
      await verifyLive(j);assertLive(j)
    }
    if(name==='scene_image_exchange'&&r?.ok&&args.phase==='guide'){
      if(typeof r.jpeg!=='string'||r.jpeg.length>2500000||!r.jpeg.startsWith('/9j/')||!['frame','background','decal'].includes(r.target))throw Error('BAD_IMAGE_GUIDE')
      return r
    }
    if(name==='scene_image_exchange'&&r?.ok&&args.phase==='part'){
      if(r.value?.generation!=='uploading'||r.value.document!==j.document||r.value.revision!==j.revision||!Number.isSafeInteger(r.value.received)||r.value.received<1||r.value.received>args.size)throw Error('BAD_TRANSFER_RECEIPT')
      return r
    }
    if(imageOp&&r?.ok&&r.value?.generation==='pending'){
      if(r.value.document!==j.document||r.value.revision!==j.revision)throw Error('BAD_SCENE_RECEIPT')
      return {ok:true,value:{document:j.document,revision:j.revision,generation:'pending',retry_after_ms:2500}}
    }
    if(imageOp&&r?.ok&&(r.value?.generation!=='applied'||r.value.revision<=j.revision))throw Error('BAD_IMAGE_RECEIPT')
    if(r?.ok&&contract.isWrite(name)){
      if(!rev(r.value?.revision)||r.value.document!==j.document)throw Error('BAD_SCENE_RECEIPT')
      if(r.value.revision>j.revision)j.edits++
      j.revision=r.value.revision
      if(args.requestId)j.commands.set(args.requestId,{name,signature:JSON.stringify(args),to:j.revision,response:r})
    }
    return r
  }
  async function dispatch(m,authHeader){
    const reply=result=>({jsonrpc:'2.0',id:m.id,result}), err=(code,message,data)=>({jsonrpc:'2.0',id:m?.id??null,error:{code,message,...(data?{data}:{})}})
    if(!auth(authHeader))return err(-32001,'UNAUTHORIZED_DEVICE')
    if(!m||typeof m!=='object'||Array.isArray(m)||m.jsonrpc!=='2.0'||typeof m.method!=='string'||!Object.keys(m).every(k=>['jsonrpc','id','method','params'].includes(k))||('id' in m&&!(typeof m.id==='string'||Number.isSafeInteger(m.id)||m.id===null))||('params' in m&&(!m.params||typeof m.params!=='object'||Array.isArray(m.params))))return err(-32600,'INVALID_REQUEST')
    if(m.id===undefined)return null
    const p=m.params??{}
    const version=p._meta?.['io.modelcontextprotocol/protocolVersion']
    if(version!==undefined&&!['2026-07-28','2025-06-18'].includes(version))return err(-32602,'UNSUPPORTED_PROTOCOL')
    if(m.method==='initialize'&&p.protocolVersion!==undefined&&!['2026-07-28','2025-06-18'].includes(p.protocolVersion))return err(-32602,'UNSUPPORTED_PROTOCOL')
    try{
      if(m.method==='server/discover')return reply({resultType:'complete',supportedVersions:['2026-07-28','2025-06-18'],capabilities:{tools:{},events:{}},_meta:{'io.modelcontextprotocol/serverInfo':{name:'mogup-dot-private-v3',version:'0.3.0'}},ttlMs:0,cacheScope:'private'})
      if(m.method==='initialize')return reply({protocolVersion:p.protocolVersion??'2025-06-18',serverInfo:{name:'mogup-dot-private-v3',version:'0.3.0'},capabilities:{tools:{},events:{}}})
      if(m.method==='ping')return reply({})
      if(m.method==='tools/list')return reply({tools})
      if(m.method==='events/list')return reply({events:[event]})
      if(m.method==='events/subscribe')return reply(await subscribe(p))
      if(m.method==='events/unsubscribe')return reply(await unsubscribe(p))
      if(m.method!=='tools/call')return err(-32601,'METHOD_NOT_FOUND')
      if(busy)return err(-32002,'BUSY')
      busy=true
      try{
        const a=p.arguments??{}
        if(p.name==='job_get'||p.name==='job_result'){
          const v=await (p.name==='job_get'?get(a):result(a))
          const content=[{type:'text',text:JSON.stringify(v)}]
          if(p.name==='job_get'){
            const job=getJob(a.job_id);assertLive(job)
            for(const data of job.references)content.push({type:'image',mimeType:'image/jpeg',data})
          }
          return reply({content,isError:false})
        }
        if(!contract.tools.some(t=>t.name===p.name))return err(-32602,'INVALID_TOOL')
        const r=await scene(p.name,a)
        if(!r?.ok)return reply({isError:true,content:[{type:'text',text:r?.error||'UNAVAILABLE'}]})
        if(p.name==='scene_image_exchange'&&a.phase==='guide')return reply({content:[{type:'text',text:JSON.stringify({target:r.target,part_bytes:32766,max_bytes:8388608})},{type:'image',mimeType:'image/jpeg',data:r.jpeg}],isError:false})
        return reply(p.name==='scene_render'?{content:[{type:'image',mimeType:'image/jpeg',data:r.jpeg}]}:{content:[{type:'text',text:JSON.stringify(r.value)}],isError:false})
      }finally{busy=false}
    }catch(e){return err(e.message==='CALLBACK_FAILED'?-32015:-32602,e.message,e.callbackReason?{reason:e.callbackReason}:undefined)}
  }
  return {auth,dispatch,localStatus,pair,revoke,closeSession,maintenance,recover,submit,localJob,cancel,invalidateFrame,deliverPending}
}
