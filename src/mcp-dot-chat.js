// A separate transport, not an AI provider/model fallback. Actual reply comes
// only from job_result in the paired Dot subscription. No credentials in renderer.
(() => {
 const api=window.mogupDot||{status:async()=>({ok:true,value:{paired:false,runtimeUnavailable:true}})}
 let pollBusy=false,panelState=null,ownJob=null,refreshPromise=null,proof=false
 const sleep=ms=>new Promise(r=>setTimeout(r,ms))
 const frameLoss=new Set(['NO_SHARED_FRAME','NO_ACTIVE_FRAME','FRAME_CHANGED','SCENE_CHANGED'])
 const sceneTransportLoss=new Set(['EDITOR_TIMEOUT','UNAVAILABLE','DOT_TIMEOUT','DOT_DISCONNECTED','DOT_LOCAL_UNAVAILABLE'])
 const labels=()=>({queued:tr('mcpDotChat.theJobIsWaitingFor'),event_accepted:tr('mcpDotChat.theEventIsDeliveredWaiting'),claimed:tr('mcpDotChat.dotIsWorkingOnThe'),complete:tr('export.done'),failed:tr('mcpDotChat.deliveryFailed'),expired:tr('mcpDotChat.timedOut'),cancelled:tr('mcpDotChat.jobCancelled')})
 // Every code the helper or the editor returns to a person, as a reason and the next step.
 const problems=()=>({
  DOT_PREVIEW_CONSENT_REQUIRED:tr('mcpDotChat.toWorkWithTheImage'),
  DOT_RUNTIME_UNAVAILABLE:tr('mcpDotChat.helperNotAnswering'),DOT_TRUSTED_RUNTIME_UNAVAILABLE:tr('mcpDotChat.helperNotAnswering'),DOT_DISCONNECTED:tr('mcpDotChat.helperNotAnswering'),DOT_TIMEOUT:tr('mcpDotChat.helperNotAnswering'),
  DOT_PEER_IDENTITY_DENIED:tr('mcpDotChat.helperRefused'),DOT_RUNTIME_UPDATE_REQUIRED:tr('mcpDotChat.helperOlder'),
  DOT_HELPER_RESTART_UNAVAILABLE:tr('mcpDotChat.helperNoAgent'),DOT_HELPER_RESTART_FAILED:tr('mcpDotChat.helperRestartFailed'),
  DOT_STORAGE_UNAVAILABLE:tr('mcpDotChat.storageWriteFailed'),DOT_SECURE_STORAGE_UNAVAILABLE:tr('mcpDotChat.storageWriteFailed'),DOT_BROKER_TIMEOUT:tr('mcpDotChat.storageWriteFailed'),DOT_BROKER_STATE_DENIED:tr('mcpDotChat.storageWriteFailed'),
  ALREADY_PAIRED:tr('mcpDotChat.alreadyPaired'),BUSY:tr('mcpDotChat.busy'),
  NO_SHARED_FRAME:tr('mcpDotChat.openAFrame'),DOT_ACTIVE_FRAME_NOT_ALLOWED:tr('mcpDotChat.allowTheFrame'),DOT_CONNECTION_CONSENT_REQUIRED:tr('mcpDotChat.allowTheFrame')
 })
 const helperReason=s=>s.link==='refused'?tr('mcpDotChat.helperRefused'):s.link==='missing'?tr('mcpDotChat.helperMissing'):({
  absent:tr('mcpDotChat.helperNeverStarted'),starting:tr('mcpDotChat.helperStarting'),stopped:tr('mcpDotChat.helperStopped'),unpaired:tr('mcpDotChat.helperUnpaired'),
  storage:tr('mcpDotChat.helperStorage'),keychain:tr('mcpDotChat.helperKeychain'),approval:tr('mcpDotChat.helperApproval'),busy:tr('mcpDotChat.helperBusy'),failed:tr('mcpDotChat.helperFailed')
 })[s.helper]||tr('mcpDotChat.theLocalHelperIsNot')
 async function invoke(fn){
  try{const r=await fn();if(!r.ok&&r.error!=='CANCELLED')toast(problems()[r.error]||'Dot: '+r.error);return r}
  catch{toast(tr('mcpDotChat.theConnectionToTheLocal'));return {ok:false}}
 }
 function show(s){
  const conversationNode=document.querySelector('#conversation')
  if(!conversationNode)return
  let footer=document.querySelector('#dotChatStatusBar'),state=document.querySelector('#dotInlineStatus'),cancel=document.querySelector('#dotCancelInline')
  if(!state){
   footer=document.createElement('div');footer.id='dotChatStatusBar';conversationNode.append(footer)
   state=document.createElement('button');state.id='dotInlineStatus';state.type='button';state.className='dotInline';state.onclick=()=>window.mogupDotSettings('');footer.append(state)
   cancel=document.createElement('button');cancel.id='dotCancelInline';cancel.type='button';cancel.textContent=tr('hdri.cancel');cancel.onclick=async()=>{if(ownJob){window.mogupGeneration?.cancelLocal();await invoke(()=>api.cancel(ownJob))}};footer.append(cancel)
  }
  const active=connections[modelIndex]?.provider==='dot'
  footer.hidden=!active;state.hidden=!active;cancel.hidden=!active||!ownJob
  if(!active)return
  const ready=!!s?.paired&&!!s?.activeFrameConsent&&!s.storageUnavailable&&!s.storageFault&&!s.policyFault&&!s.runtimeUnavailable&&(!s.restored||proof)
  state.dataset.ready=String(ready)
  const offline=!s||s.runtimeUnavailable,locked=s?.storageUnavailable||s?.storageFault||s?.policyFault
  state.textContent=offline?tr('mcpDotChat.noConnection'):locked?tr('mcpDotChat.storageUnavailable'):ready?(s.previewAllowed===false?tr('mcpDotChat.dotConnectedNoPreview'):tr('mcpDotChat.dotConnected')):s.paired?(s.activeFrameConsent?tr('mcpDotChat.check'):tr('mcpDotChat.frameClosed')):tr('mcpDotChat.connect')
  state.title=offline?tr('mcpDotChat.checkTheConnectionToThe'):locked?tr('mcpDotChat.checkTheDotStorage'):ready?(s.previewAllowed===false?tr('mcpDotChat.theFrameContentsAndEdits'):tr('mcpDotChat.dotConnectedAccessToThe')):s.paired?(s.activeFrameConsent?tr('mcpDotChat.checkTheConnectionWithA'):tr('mcpDotChat.allowTheOpenFrameIn')):tr('mcpDotChat.connectYourPersonalDot')
  state.setAttribute('aria-label',state.title)
  state.setAttribute('role','button')
 }
 async function refresh(){
  if(connections[modelIndex]?.provider!=='dot'){show(panelState);return}
  if(refreshPromise)return refreshPromise
  refreshPromise=(async()=>{try{const r=await api.status();if(r.ok){panelState=r.value;if(!panelState.paired||!panelState.activeFrameConsent||panelState.runtimeUnavailable||panelState.storageUnavailable||panelState.storageFault||panelState.policyFault)proof=false;show(panelState)}else{panelState=null;proof=false;show(null)}}catch{panelState=null;proof=false;show(null)}})()
  try{await refreshPromise}finally{refreshPromise=null}
 }
 window.mogupDotRefreshPanel=()=>{show(panelState);void refresh()}
 setInterval(()=>void refresh(),1800)
 // Connection, lasting consent and revocation live under Settings → Connections → Dot.
 window.mogupDotSettings=nav=>{
  modal(tr('settings.settings'),nav+'<section id="dotSettings"><h3>Dot</h3><p id="dotSettingsStatus" role="status">'+tr('mcpDotChat.checkingTheConnection')+'</p><div id="dotSettingsActions"></div></section>',null)
  const section=document.querySelector('#dotSettings'),actions=section.querySelector('#dotSettingsActions'),status=section.querySelector('#dotSettingsStatus')
  function btn(label,fn,primary=false){const b=document.createElement('button');b.type='button';b.className=primary?'primary':'outline';b.textContent=label;b.onclick=fn;actions.append(b)}
  function text(value){const p=document.createElement('small');p.textContent=value;actions.append(p)}
  // The steps outside Mogup. Closed for a person whose connection already worked: a fault never needs a new tunnel or key.
  function firstSetup(open){
   const box=document.createElement('details'),title=document.createElement('summary'),list=document.createElement('ol');box.className='dotFirstSetup';box.open=open;title.textContent=tr('mcpDotChat.firstSetup')
   for(const [step,url,label] of [
    [tr('mcpDotChat.setupHelper')],
    [tr('mcpDotChat.setupTunnel'),'https://platform.openai.com/settings/organization/tunnels',tr('mcpDotChat.openTunnels')],
    [tr('mcpDotChat.setupPlugin'),'https://chatgpt.com/plugins',tr('mcpDotChat.openChatgptPlugins')],
    [tr('mcpDotChat.setupPairing')]
   ]){const li=document.createElement('li');li.textContent=step;if(url){const a=document.createElement('a');a.href=url;a.target='_blank';a.rel='noopener noreferrer';a.textContent=label;li.append(document.createElement('br'),a)}list.append(li)}
   box.append(title,list);actions.append(box)
  }
  // The helper comes back, a code expires and a pairing is confirmed without a click here: repaint only when that happens.
  const mark=s=>JSON.stringify([s.runtimeUnavailable,s.link==='connecting'?'waiting':s.link,s.helper,s.canRestart,s.paired,s.restored,s.pairingCode,s.storageUnavailable,s.storageFault,s.policyFault,s.activeFrameConsent,s.previewAllowed])
  let watch=null
  function follow(shown){
   clearTimeout(watch);watch=setTimeout(async()=>{
    if(!section.isConnected)return
    let r;try{r=await api.status()}catch{}
    if(!section.isConnected)return
    if(r?.ok&&mark(r.value)!==shown)await paint();else follow(shown)
   },2000)
  }
  async function paint(){
   if(!section.isConnected)return
   const r=await invoke(()=>api.status());if(!r.ok||!section.isConnected)return
   const s=r.value;panelState=s;show(s);actions.replaceChildren();follow(mark(s))
   if(api.delegation&&api.saveDelegation){
     const pref=await invoke(()=>api.delegation());if(!section.isConnected)return
     if(pref.ok&&MogupMcpContract.validDelegation(pref.value)){
       const wrap=document.createElement('fieldset');wrap.className='dotDelegation'
       const title=document.createElement('legend');title.textContent=tr('mcpDotChat.internalAgent');wrap.append(title)
       const row=document.createElement('label'),cb=document.createElement('input');row.className='dotPolicyRow';cb.type='checkbox';cb.id='dotDelegate';cb.checked=pref.value.enabled
       row.append(cb,tr('mcpDotChat.delegateCreativeDecisions'));wrap.append(row)
       const label=document.createElement('label'),sel=document.createElement('select');sel.id='dotDelegateModel';label.htmlFor=sel.id;label.textContent=tr('mcpDotChat.agentModel')
       const names=['Astra 6.2 Ultra','Astra 6.2 High','Sol 6.2 High']
       for(const [i,key] of MogupMcpContract.choices.entries()){const opt=document.createElement('option');opt.value=key;opt.textContent=names[i];sel.append(opt)}
       sel.value=pref.value.model+':'+pref.value.effort;sel.disabled=!cb.checked;label.append(sel);wrap.append(label);actions.append(wrap)
       async function save(){const [model,effort]=sel.value.split(':');cb.disabled=sel.disabled=true;await invoke(()=>api.saveDelegation({enabled:cb.checked,model,effort}));await paint()}
       cb.onchange=sel.onchange=save
     }else if(!pref.ok){text(tr('mcpDotChat.agentPreferencesAreUnavailableSending'))}
   }
   if(s.runtimeUnavailable){status.textContent=tr('mcpDotChat.theConnectionIsNotReady');text(helperReason(s))
    if(s.canRestart&&api.restart)btn(tr('mcpDotChat.restartHelper'),async()=>{const done=await invoke(()=>api.restart());if(done.ok)toast(tr('mcpDotChat.helperRestarting'));await paint()},true)
    btn(tr('mcpDotChat.checkConnection'),async()=>{if(api.reconnect)await invoke(()=>api.reconnect());await paint()},!s.canRestart);firstSetup(s.link==='missing'||s.helper==='absent');return}
   if(s.storageUnavailable||s.storageFault||s.policyFault){status.textContent=tr('mcpDotChat.secureStorageIsUnavailable');text(tr('mcpDotChat.restoreAccessToTheSecure'));btn(tr('mcpDotChat.connectMyDotAgain'),async()=>{await invoke(()=>s.paired?api.consent(true):api.pairing());await paint()},true);btn(tr('mcpDotChat.disconnectDot'),async()=>{await invoke(()=>api.disconnect());await paint()});return}
   if(!s.paired){
    status.textContent=tr('mcpDotChat.connectYourPersonalDot2')
    text(tr('mcpDotChat.whenYouConnectDotYou'))
    btn(tr('mcpDotChat.connectMyDot'),async()=>{const p=await invoke(()=>api.pairing());if(p.ok)await paint()},true)
    if(s.pairingCode){
     const guide=document.createElement('textarea');guide.className='dotGuide';guide.readOnly=true
     // The user sends this to their own Dot, so it stays in English in every interface language.
     guide.value='@Mogup: subscribe to job.ready for device_id '+s.deviceId+' and pairing_code '+s.pairingCode+'. When a job arrives, read job_get by job_id, then repeat job_get with the same request_id and intent question or edit after reading the request. Only an explicit edit request from the owner permits changes. With delegation_preference.enabled=false Dot works alone; with enabled=true direct commands stay with Dot and creative choices go to the selected internal agent. Without this setting follow the previous explicit choice of the owner. For image_request_id use only the image_tool returned by job_get: for scene_image_exchange guide → your own GPT Image → part → finish; for scene_generate_image poll until applied. On a quota error return no_change with the reason, without switching the provider. In job_result return outcome answer, edited (only with a real edit receipt) or no_change. Do not run old or cancelled jobs.'
     text(tr('mcpDotChat.codeIsShortLived'));actions.append(guide);btn(tr('mcpDotChat.copyTheInstructions'),async()=>{guide.focus();guide.select();try{await navigator.clipboard.writeText(guide.value);toast(tr('mcpDotChat.instructionsCopiedSendThemIn'))}catch{toast(tr('mcpDotChat.instructionsSelectedCopyThemTo'))}})
    }else firstSetup(false)
   }else{
    status.textContent=s.restored?tr('mcpDotChat.subscriptionSavedCheckTheConnection'):tr('mcpDotChat.dotConnected')
    const row=document.createElement('label');row.className='dotPolicyRow'
    const cb=document.createElement('input');cb.type='checkbox';cb.checked=!!s.activeFrameConsent
    cb.onchange=async()=>{if(!cb.checked)window.mogupGeneration?.cancelLocal();cb.disabled=true;await invoke(()=>api.consent(cb.checked));await paint()}
    row.append(cb,s.activeFrameConsent&&s.previewAllowed===false?' '+tr('mcpDotChat.allowEditsToTheOpen'):' '+tr('mcpDotChat.allowDotToSeeAnd'));actions.append(row)
    if(s.activeFrameConsent&&s.previewAllowed===false){
      text(tr('mcpDotChat.theConnectionIsSavedDot'))
      btn(tr('mcpDotChat.allowFramePreview'),async()=>{await invoke(()=>api.consent(true));await paint()})
    }else if(s.activeFrameConsent){text(tr('mcpDotChat.atYourRequestDotSees'))}
    if(Number.isFinite(s.subscriptionExpires)){
     const date=new Date(s.subscriptionExpires).toLocaleString('en-US',{dateStyle:'medium',timeStyle:'short'})
     text(s.subscriptionExpires-Date.now()<7200000?tr('mcpDotChat.subscriptionEndsSoon',{date}):tr('mcpDotChat.subscriptionSavedUntil',{date}))
    }
    text(tr('mcpDotChat.disconnectingNeedsANewCode'))
    btn(tr('mcpDotChat.disconnectDot'),async()=>{window.mogupGeneration?.cancelLocal();const r=await invoke(()=>api.disconnect());if(r.ok){proof=false;toast(tr('mcpDotChat.theConnectionAndPermissionsAre'))}await paint()})
   }
  }
  void paint()
 }
 async function guide(){
   if(!chatOwner)return
   const history=thread(), last=history.at(-1)
   const reason=panelState?.runtimeUnavailable||!panelState?'runtime':panelState.storageUnavailable||panelState.storageFault||panelState.policyFault?'storage':panelState.paired?'frame':'pair'
   if(last?.dotSetupReason!==reason){
     const hint={runtime:tr('mcpDotChat.couldNotReachTheLocal'),storage:tr('mcpDotChat.theConnectionStorageIsUnavailable'),frame:tr('mcpDotChat.dotIsAlreadyLinkedTo'),pair:tr('mcpDotChat.linkYourChatgptAccountTo')}
     history.push({role:'assistant',text:tr('mcpDotChat.connectionMogupNotAReply',{value:hint[reason]}),dotSetup:true,dotSetupReason:reason})
     markDirty()
   }
   conversation(true);sendState()
 }
 window.mogupDotSelected=async()=>{await refresh();if(connections[modelIndex]?.provider==='dot'&&(!panelState?.paired||!panelState?.activeFrameConsent))await guide()}
 let starting=false
 window.mogupDotSend=async args=>{if(starting)return toast(tr('mcpDotChat.alreadySending'));starting=true;try{return await send(args)}finally{starting=false}}
 async function send({query,owner,entries,editing,media,revision,queued,point,visit}){
  const from=owner, draft=owner.draft, inputMedia=Array.from(media), fromPage=page
  await refresh()
  if(document.hidden||owner!==chatOwner||entries!==thread()||page!==fromPage||visit!==frameVisit||draft!==owner.draft||inputMedia.length!==(owner.media?.length||0)||inputMedia.some((m,i)=>m!==owner.media[i]))return
  if(!panelState?.paired||!panelState.activeFrameConsent||panelState.runtimeUnavailable||panelState.storageUnavailable||panelState.storageFault||panelState.policyFault){await guide();return}
  const notice=text=>{if(entries.at(-1)?.text!==text)entries.push({role:'assistant',text});conversation(true);sendState()}
  if(media.length&&(api.referenceImagesVersion!==1||panelState.referenceImagesVersion!==1))return notice(tr('mcpDotChat.filesNotSupported'))
  let referenceImages
  if(media.length){
    if(panelState.previewAllowed!==true)return notice(tr('mcpDotChat.referencePixelsOff'))
    if(media.length>6||media.some(m=>m.pdf||m.frames?.length!==1||typeof m.frames[0]!=='string'))return notice(tr('mcpDotChat.referencePhotosOnly'))
    referenceImages=media.map(m=>m.frames[0])
    if(referenceImages.some(b=>!b.length||b.length>1500000)||referenceImages.reduce((n,b)=>n+b.length,0)>2800000)return notice(tr('mcpDotChat.referencePhotosTooLarge'))
  }
  if(point||revision||queued)return notice(tr('mcpDotChat.plainMessageOnly'))
  if(!query.trim())return
  if(ownJob||entries.at(-1)?.waiting)return toast(tr('mcpDotChat.waitForTheReplyOr'))
  if(!editing){
    if(page!=='projects'||brief||!window.mogupDrafts?.openForAgent()||page!=='editor'||!cur||chatOwner===from||frameVisit===visit)
      return notice(tr('mcpDotChat.couldNotOpenDraft'))
    owner=chatOwner;entries=thread();visit=frameVisit
    from.draft='';if(referenceImages){owner.media=inputMedia;from.media=[]}setDraft(query);showAttachments();markDirty()
  }
  const submittedDraft=owner.draft
  let imageRequest;const backend=window.mogupGeneration?.backend(query)||'dot'
  try{imageRequest=window.mogupGeneration?.authorize(query,visit,backend)}catch(e){return toast(e.message)}
  const r=await invoke(()=>api.submit(query,visit,imageRequest,backend,referenceImages))
  if(!r.ok){window.mogupGeneration?.dismiss(imageRequest);await refresh();return}
  if(referenceImages&&r.value.referenceCount!==referenceImages.length){await api.cancel(r.value.id);window.mogupGeneration?.dismiss(imageRequest);return notice(tr('mcpDotChat.filesNotSupported'))}
  ownJob=r.value.id
  // No generated local or simulated AI response. Pending UI only after a real job exists.
  entries.push({role:'user',text:query})
  const reply={role:'assistant',text:labels().queued,waiting:true}
  entries.push(reply)
  if(owner===chatOwner){if(owner.draft===submittedDraft&&!owner.preparing&&inputMedia.length===(owner.media?.length||0)&&inputMedia.every((m,i)=>m===owner.media[i])){if(referenceImages)owner.media=[];setDraft('')}showAttachments();conversation(true)}
  markDirty();show(panelState)
  const limit=Date.now()+305000
  let terminal=false,completed=false
  try{
   while(Date.now()<limit){
    const result=await api.job(ownJob)
    if(!result.ok){reply.text=tr('mcpDotChat.theLocalDotBridgeIs');break}
    const j=result.value
    if(j.state==='complete'){terminal=true;completed=true;proof=true;reply.text=j.reply||tr('mcpDotChat.dotReturnedAnEmptyReply');break}
    reply.text=frameLoss.has(j.error)?tr('mcpDotChat.theFrameChangedOrWas'):sceneTransportLoss.has(j.error)?tr('mcpDotChat.theConnectionToTheOpen'):labels()[j.state]||tr('mcpDotChat.waitingForDot')
    if(['cancelled','expired','failed'].includes(j.state)){terminal=true;break}
    if(owner===chatOwner&&connections[modelIndex]?.provider==='dot'){conversation(true);sendState()}
    await sleep(1200)
   }
   if(!terminal&&Date.now()>=limit){await api.cancel(ownJob);reply.text=tr('mcpDotChat.dotTimedOut')}
  }catch{reply.text=tr('mcpDotChat.theConnectionToTheLocal2')}
  finally{window.mogupGeneration?.dismiss(imageRequest);reply.waiting=false;ownJob=null
   if(!completed){if(!owner.draft&&!owner.media?.length&&!owner.preparing){owner.draft=query;if(referenceImages)owner.media=inputMedia;if(owner===chatOwner){setDraft(query);showAttachments()}}else{reply.retry={query,media:inputMedia,point:null}}}
   markDirty();if(owner===chatOwner&&connections[modelIndex]?.provider==='dot'){conversation(true);sendState();show(panelState)}}
 }
})()
