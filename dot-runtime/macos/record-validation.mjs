import {createHash} from 'node:crypto'
const VERSION=1
const id=s=>typeof s==='string'&&/^[\w-]{1,128}$/.test(s)
const digest=s=>createHash('sha256').update(s).digest('hex')
function validState(s,binding){
  if(!s||s.version!==VERSION||s.ownerBinding!==binding||!id(s.deviceId)||![4,5].includes(Object.keys(s).length)||('activeFrameConsent' in s&&typeof s.activeFrameConsent!=='boolean'))throw Error('DOT_STORE_OWNER_OR_VERSION_MISMATCH')
  const sub=s.subscription
  if(sub===null)return s
  if(!sub||Object.keys(sub).length!==8||!id(sub.id)||typeof sub.url!=='string'||sub.url.length>2048||
     typeof sub.signingKey!=='string'||!/^[A-Za-z0-9+/]+={0,2}$/.test(sub.signingKey)||
     !/^[a-f0-9]{64}$/.test(sub.pairingHash)||!Number.isSafeInteger(sub.expires)||sub.expires<1||
     !Number.isSafeInteger(sub.verifiedAt)||sub.verifiedAt<1)throw Error('DOT_STORE_CORRUPT')
  function validKey(raw){
    if(typeof raw!=='string')return false
    const bytes=Buffer.from(raw,'base64')
    return bytes.length>=24&&bytes.length<=64&&bytes.toString('base64')===raw
  }
  if(!validKey(sub.signingKey)||!(sub.previousSigningKey===null&&sub.previousUntil===null||
      validKey(sub.previousSigningKey)&&Number.isSafeInteger(sub.previousUntil)&&sub.previousUntil>0&&sub.previousUntil<=sub.expires))throw Error('DOT_STORE_CORRUPT')
  return s
}
// Narrow export for the private Mac broker migration. No file/Keychain access here.
export function validatePairedRecord(record,binding,expectedDeviceDigest,now=Date.now()){
 const s=validState(structuredClone(record),binding)
 if(!/^[a-f0-9]{64}$/.test(expectedDeviceDigest)||digest(s.deviceId)!==expectedDeviceDigest||!s.subscription||s.subscription.expires<=now)throw Error('DOT_UPGRADE_EXISTING_PAIR_REQUIRED')
 if(!('activeFrameConsent' in s))s.activeFrameConsent=false
 if(s.subscription.previousSigningKey!==null&&s.subscription.previousUntil<=now)s.subscription={...s.subscription,previousSigningKey:null,previousUntil:null}
 return s
}
export function validateStoredRecord(record,binding,expectedDeviceDigest){const s=validState(structuredClone(record),binding);if(digest(s.deviceId)!==expectedDeviceDigest)throw Error('DOT_UPGRADE_DEVICE_MISMATCH');return s}
