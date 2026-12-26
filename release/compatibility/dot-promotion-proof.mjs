import {createPublicKey,verify} from 'node:crypto'
import {authentic,digest} from '../../native/desktop/releases.mjs'
export const domain=Buffer.from('mogup/installed-editor-upgrade/v1\0')
const hex=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x)
const version=x=>typeof x==='string'&&/^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/.test(x)
export const vcmp=(a,b)=>a.localeCompare(b,'en',{numeric:true})
const refEq=(a,b)=>a?.version===b.version&&a?.sha256===b.sha256&&a?.size===b.size
const keys=(x,list)=>x!==null&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===list.length&&list.every(k=>Object.hasOwn(x,k))
export function need(ok,msg){if(!ok)throw Error('DOT_PROMOTION_HOLD: '+msg)}
const modes=['scene-only','preview','revoked','unpaired']
const exactBytes=(s,limit)=>{
 need(typeof s==='string'&&s.length>0&&s.length<=limit,'invalid receipt encoding')
 const b=Buffer.from(s,'base64');need(b.toString('base64')===s,'invalid receipt encoding');return b
}

// prev is authenticated by selectHistory + publisher-signed metadata readback,
// not chosen by the receipt. OS test values are recorded by each trusted runner.
export function verifyOSResults({repo,receipts,roots,chain,catalog,traceHashes,installers=null,now=Date.now()}){
 need(chain?.length===3&&chain.every(a=>version(a.version)&&hex(a.sha256)&&Number.isSafeInteger(a.size)&&a.size>0&&a.size<=24e6)&&new Set(chain.map(a=>a.sha256)).size===3&&chain.every((a,i)=>!i||vcmp(chain[i-1].version,a.version)<0),'invalid upgrade chain')
 need(typeof repo==='string'&&/^[^/]+\/[^/]+$/.test(repo),'release repository not configured')
 need(hex(catalog)&&Number.isSafeInteger(now),'invalid catalog/clock')
 need(roots.macos&&roots.windows&&roots.macos!==roots.windows,'both independent installed-OS attesters must be enrolled')
 need(installers===null||keys(installers,['macos','windows'])&&Object.values(installers).every(hex),'bad installer targets')
 need(keys(traceHashes,['macos','windows'])&&Object.values(traceHashes).every(hex),'verified traces required')
 need(keys(receipts,['macos','windows']),'both OS receipts required')
 for(const os of ['macos','windows']){
  const env=receipts[os];need(keys(env,['payload','signature']),'missing signed '+os+' result')
  const p=exactBytes(env.payload,120000),sig=exactBytes(env.signature,100)
  const der=exactBytes(roots[os],128),k=createPublicKey({key:der,type:'spki',format:'der'})
  need(k.asymmetricKeyType==='ed25519'&&k.export({type:'spki',format:'der'}).equals(der)&&sig.length===64&&verify(null,Buffer.concat([domain,p]),k,sig),'untrusted '+os+' result')
  const r=JSON.parse(p.toString('utf8'))
  need(keys(r,['schema','repo','platform','channel','completedAt','chain','catalog','profiles','traceSha256','testedInstaller'])&&r.schema===1&&r.repo===repo&&r.platform===os&&r.channel==='ordinary-stable-updater'&&r.catalog===catalog&&r.traceSha256===traceHashes[os]&&r.testedInstaller===(installers?.[os]??null),'wrong installed result scope/installer')
  need(Number.isSafeInteger(r.completedAt)&&r.completedAt<=now&&r.completedAt>=now-7*86400000,'stale result')
  need(Array.isArray(r.chain)&&r.chain.length===3&&r.chain.every((ref,i)=>keys(ref,['version','sha256','size'])&&refEq(ref,chain[i])),'tested bytes/versions differ')
  need(keys(r.profiles,modes),'all four profiles must be tested')
  const seen=new Set()
  for(const mode of modes){
   const x=r.profiles[mode]
   need(keys(x,['initial','hops'])&&keys(x.initial,['fixtureId','device','subscription','holder'])&&hex(x.initial.fixtureId)&&!seen.has(x.initial.fixtureId)&&hex(x.initial.holder),'bad initial profile')
   seen.add(x.initial.fixtureId)
   const paired=mode!=='unpaired',canEdit=paired&&mode!=='revoked',hasPixels=mode==='preview'
   need(paired?hex(x.initial.device)&&hex(x.initial.subscription):x.initial.device===null&&x.initial.subscription===null,'bad baseline identity')
   need(Array.isArray(x.hops)&&x.hops.length===2,'both ordinary update hops required')
   for(let i=0;i<2;i++){
    const h=x.hops[i]
    need(keys(h,['after','fixtureId','device','subscription','holder','coldLaunch','updateSignatureVerified','promptCount','paired','read','editApplied','editReverted','pixelTransfers','imageRequestDenied','permissionWriteCount','attempts','recatalog'])&&refEq(h.after,chain[i+1]),'hop target mismatch')
    need(h.fixtureId===x.initial.fixtureId&&h.device===x.initial.device&&h.subscription===x.initial.subscription&&h.holder===x.initial.holder&&h.coldLaunch===true&&h.updateSignatureVerified===true&&h.promptCount===0&&h.permissionWriteCount===0,'fixture, credential holder, grant or prompt changed')
    need(keys(h.attempts,['read','edit','preview'])&&Object.values(h.attempts).every(n=>Number.isSafeInteger(n)&&n>0),'read, edit and pixel operations must actually be attempted')
    need(h.paired===paired&&h.read===canEdit&&h.editApplied===canEdit&&h.editReverted===canEdit&&h.imageRequestDenied===!hasPixels,'permissions or edit readback changed')
    need(Number.isSafeInteger(h.pixelTransfers)&&(hasPixels?h.pixelTransfers>0:h.pixelTransfers===0),'preview proof inconsistent')
    need(h.recatalog===catalog,'installed catalog differs')
   }
  }
 }
}
// Provider listing must contain the real stable tags in numeric order. No
// fabricated fallback for fresh repositories or unavailable historical builds.
export function selectHistory(list,candidate){
 need(version(candidate)&&Array.isArray(list),'invalid release history')
 const stable=list.filter(x=>x?.draft===false&&x?.prerelease===false&&x.published_at&&x.tag_name?.startsWith('v')&&version(x.tag_name.slice(1))).map(x=>({...x,version:x.tag_name.slice(1)}))
 stable.sort((a,b)=>vcmp(b.version,a.version))
 need(stable.length>0&&vcmp(stable[0].version,candidate)<=0&&new Set(stable.map(x=>x.version)).size===stable.length,'downgrade or ambiguous history')
 const baseline=stable.find(x=>vcmp(x.version,candidate)<0)
 need(baseline,'verified published baseline required')
 return {baseline,current:stable.find(x=>x.version===candidate)}
}
export function verifyPublished({release,metadata,bytes,pub}){
 const file='editor-'+release.version+'.asar'
 need(metadata?.version===release.version&&authentic(metadata,pub)&&metadata.size===bytes.length&&metadata.sha256===digest(bytes),'published predecessor not authentic')
 for(const n of [file,file+'.json'])need(release.assets?.filter(a=>a.name===n).length===1,'missing or duplicate published asset')
 return {version:metadata.version,sha256:metadata.sha256,size:metadata.size}
}

// Normal feed and GitHub must agree. After draft promotion, reruns can see
// either the still-current baseline or the exact already-published candidate.
export function verifyFeedHead(meta,pub,baseline,candidate,alreadyPublished){
 need(authentic(meta,pub)&&(refEq(meta,baseline)||alreadyPublished&&refEq(meta,candidate)),'ordinary updater feed and published baseline disagree')
}
