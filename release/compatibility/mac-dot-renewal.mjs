// Validation-only release fixture. No I/O, keys, installation, process control or
// trust-policy mutation. Caller must separately verify old/new manifests against
// the installed bootstrap trust root, verify artifacts' bytes, and native pins.
// The normal editor-only lane cannot silently add rights or switch runtime.
import{isDeepStrictEqual as same}from'node:util'
import{fingerprint}from'./mac-dot-catalog.mjs'
export const catalog64='7a0a2c123b106a59235a3cc7f4a8d9ef86555d98ee42bc0c97fde8f3e5c178f2'
export function candidate({prior,next,issuer,nextIssuer,artifact,catalog,now,revoked=false,paired,ordinaryClosed,drained,renewalWindowMs=7*86400000}){
 const stop=reason=>({action:'hold',reason})
 if(revoked||paired!==true)return stop('device-not-authorized')
 if(!Number.isSafeInteger(now)||!Number.isSafeInteger(renewalWindowMs)||renewalWindowMs<=0||renewalWindowMs>7*86400000||!(prior.expires>now&&issuer.expires>now&&next.expires>now&&next.expires<=now+renewalWindowMs&&next.expires>=prior.expires))return stop('lease-not-eligible')
 if(prior.version!==2||next.version!==2||issuer.version!==1||nextIssuer.version!==1||issuer.device!==prior.expectedDeviceDigest||issuer.expires!==prior.expires||nextIssuer.expires!==next.expires||!same({...issuer,expires:next.expires},nextIssuer))return stop('issuer-drift')
 const newEditor=next.editor
 if(!same({...prior,expires:next.expires,editor:{...prior.editor,activeVersion:newEditor.activeVersion,activeAsarSHA:newEditor.activeAsarSHA}},next))return stop('local-scope-drift')
 const semver=/^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/
 if(!semver.test(prior.editor.activeVersion)||!semver.test(newEditor.activeVersion)||newEditor.activeVersion!==artifact.version||newEditor.activeAsarSHA!==artifact.sha256||!Number.isSafeInteger(artifact.size)||artifact.size<1||artifact.size>24000000)return stop('artifact-not-matched')
 const a=prior.editor.activeVersion.split('.').map(Number),b=newEditor.activeVersion.split('.').map(Number),idx=a.findIndex((n,i)=>n!==b[i]);if(idx>=0&&b[idx]<a[idx]||idx===-1&&newEditor.activeAsarSHA!==prior.editor.activeAsarSHA)return stop('downgrade-or-collision')
 let expected=false;try{expected=fingerprint(catalog)===catalog64}catch{}if(!expected)return stop('protocol-generation-change')
 if(!ordinaryClosed||!drained)return stop('wait-for-normal-quit')
 return {action:'eligible-for-verified-transaction',keychainAction:'none',helperChange:'none'}
}
