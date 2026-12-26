import fs from 'node:fs'
import path from 'node:path'
import {createHash,randomBytes} from 'node:crypto'
const VERSION=1,MAX=32768,ASYNC_FORMAT=Buffer.from("MOGUP-DOT-ASYNC-1\n")
const id=s=>typeof s==='string'&&/^[\w-]{1,128}$/.test(s)
const digest=s=>createHash('sha256').update(s).digest('hex')
export const pairingDigest=digest
export const privateOwnerBinding=tunnelId=>{
  if(typeof tunnelId!=='string'||!/^tunnel_(?:[a-z0-9]{4}_)?[a-z0-9]{32}$/.test(tunnelId))throw Error('INVALID_OWNER_BINDING')
  return 'private-tunnel:'+digest(tunnelId)
}
// This is NOT OAuth end-user authentication. The private device is bound to the
// configured user's own tunnel; the cloud task proves possession by one-time pairing.
// Public distribution needs a verified OAuth principal, not a claimed user/device ID.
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
function own(st,dir){
  if((typeof process.getuid==='function'&&st.uid!==process.getuid())||(!process.platform.startsWith('win')&&(st.mode&0o077))||!(dir?st.isDirectory():st.isFile()))throw Error('DOT_STORE_UNSAFE_PATH')
}
function durableDir(dir){
  try{fs.mkdirSync(dir,{mode:0o700})}catch(e){if(e.code!=='EEXIST')throw e}
  own(fs.lstatSync(dir),true)
}
function syncDir(dir){
  if(process.platform==='win32')return
  const fd=fs.openSync(dir,fs.constants.O_RDONLY)
  try{fs.fsyncSync(fd)}finally{fs.closeSync(fd)}
}
export async function createEncryptedStore({safeStorage,dir,ownerBinding,random=()=>randomBytes(24).toString('base64url'),platform=process.platform,now=()=>Date.now(),requireExistingPair=false,expectedDeviceDigest=null,progress=()=>{}}){
  if(requireExistingPair){
    try{
      if(!/^[a-f0-9]{64}$/.test(expectedDeviceDigest||''))throw Error('DOT_UPGRADE_EXPECTED_DEVICE_REQUIRED')
      own(fs.lstatSync(dir),true)
      own(fs.lstatSync(path.join(dir,'connection.enc')),false)
      try{fs.lstatSync(path.join(dir,'connection.revoked'));throw Error('DOT_UPGRADE_PAIR_REVOKED')}catch(e){if(e.code!=='ENOENT')throw e}
    }catch(e){if(['DOT_UPGRADE_PAIR_REVOKED','DOT_UPGRADE_EXPECTED_DEVICE_REQUIRED'].includes(e.message))throw e;throw Error('DOT_UPGRADE_EXISTING_PAIR_REQUIRED')}
  }
  progress('STORE_AVAILABILITY_BEGIN')
  if(typeof ownerBinding!=='string'||!ownerBinding.startsWith('private-tunnel:')||
     !(await safeStorage?.isAsyncEncryptionAvailable?.())||
     (platform==='linux'&&!['gnome_libsecret','kwallet','kwallet5','kwallet6'].includes(safeStorage.getSelectedStorageBackend?.())))throw Error('DOT_SECURE_STORAGE_UNAVAILABLE')
  progress('STORE_AVAILABILITY_OK')
  durableDir(dir)
  const file=path.join(dir,'connection.enc'),revoked=path.join(dir,'connection.revoked')
  let state,migration=false
  async function read(){
    let fd
    try{own(fs.lstatSync(file),false)}catch(e){if(e.code==='ENOENT')return null;throw Error('DOT_STORE_UNSAFE_PATH')}
    try{fd=fs.openSync(file,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW??0))}
    catch{throw Error('DOT_STORE_UNSAFE_PATH')}
    let bytes
    try{const st=fs.fstatSync(fd);own(st,false);if(st.size<1||st.size>MAX)throw Error('DOT_STORE_CORRUPT');bytes=fs.readFileSync(fd)}
    finally{fs.closeSync(fd)}
    try{
      // Electron docs explicitly support decryptStringAsync on legacy sync ciphertext.
      // Honor key-provider rotation and write using async API before acknowledging the device.
      const legacy=!bytes.subarray(0,ASYNC_FORMAT.length).equals(ASYNC_FORMAT)
      const ciphertext=legacy?bytes:bytes.subarray(ASYNC_FORMAT.length)
      progress('STORE_DECRYPT_BEGIN')
      let decoded=await safeStorage.decryptStringAsync(ciphertext)
      progress('STORE_DECRYPT_OK')
      if(decoded?.isTemporarilyUnavailable)throw Error('DOT_SECURE_STORAGE_UNAVAILABLE')
      migration=legacy||!!decoded?.shouldReEncrypt
      if(decoded?.shouldReEncrypt){decoded=await safeStorage.decryptStringAsync(ciphertext);if(decoded?.isTemporarilyUnavailable)throw Error('DOT_SECURE_STORAGE_UNAVAILABLE')}
      return validState(JSON.parse(decoded.result),ownerBinding)
    }catch(e){if(e.message==='DOT_STORE_OWNER_OR_VERSION_MISMATCH'||e.message==='DOT_SECURE_STORAGE_UNAVAILABLE')throw e;throw Error('DOT_STORE_CORRUPT')}
  }
  async function write(next){
    validState(next,ownerBinding)
    const sealed=await safeStorage.encryptStringAsync(JSON.stringify(next))
    if(!Buffer.isBuffer(sealed)||sealed.length<1||sealed.length>MAX-ASYNC_FORMAT.length)throw Error('DOT_STORE_ENCRYPTION_FAILED')
    const tmp=path.join(dir,'.connection-'+random()+'.tmp')
    let fd
    try{
      fd=fs.openSync(tmp,fs.constants.O_CREAT|fs.constants.O_EXCL|fs.constants.O_WRONLY|(fs.constants.O_NOFOLLOW??0),0o600)
      fs.writeFileSync(fd,Buffer.concat([ASYNC_FORMAT,sealed]));fs.fsyncSync(fd);fs.closeSync(fd);fd=undefined
      fs.renameSync(tmp,file);syncDir(dir)
    }finally{if(fd!==undefined)fs.closeSync(fd);try{fs.unlinkSync(tmp)}catch(e){if(e.code!=='ENOENT')throw e}}
  }
  function tombstone(){
    try{
      const fd=fs.openSync(revoked,fs.constants.O_CREAT|fs.constants.O_EXCL|fs.constants.O_WRONLY|(fs.constants.O_NOFOLLOW??0),0o600)
      try{fs.writeFileSync(fd,'revoked\n');fs.fsyncSync(fd)}finally{fs.closeSync(fd)}
      syncDir(dir)
    }catch(e){if(e.code!=='EEXIST')throw Error('DOT_STORE_REVOCATION_UNRESOLVED');own(fs.lstatSync(revoked),false)}
  }
  function clearTombstone(){try{fs.unlinkSync(revoked);syncDir(dir)}catch(e){if(e.code!=='ENOENT')throw e}}
  state=await read()
  let tomb=false
  try{own(fs.lstatSync(revoked),false);tomb=true}catch(e){if(e.code!=='ENOENT')throw Error('DOT_STORE_REVOCATION_UNRESOLVED')}
  if(requireExistingPair&&(tomb||!state?.subscription||state.subscription.expires<=now()))throw Error('DOT_UPGRADE_EXISTING_PAIR_REQUIRED')
  if(requireExistingPair&&digest(state.deviceId)!==expectedDeviceDigest)throw Error('DOT_UPGRADE_DEVICE_MISMATCH')
  if(state===null){state={version:VERSION,ownerBinding,deviceId:'device_'+random(),subscription:null,activeFrameConsent:false};await write(state)}
  else {
    let next='activeFrameConsent' in state?state:{...state,activeFrameConsent:false}
    if(tomb||state.subscription&&state.subscription.expires<=now())next={...next,subscription:null,activeFrameConsent:false}
    else if(state.subscription?.previousSigningKey!==null&&state.subscription?.previousUntil<=now())
      next={...next,subscription:{...state.subscription,previousSigningKey:null,previousUntil:null}}
    // Reencrypt every legacy/rotated cipher at open using supported API, preserving state.
    if(next!==state||migration){progress('STORE_REENCRYPT_BEGIN');await write(next);progress('STORE_REENCRYPT_OK');state=next}
  }
  if(tomb)clearTombstone()
  let queue=Promise.resolve(),pendingRevokes=0
  return {
    load:()=>structuredClone(state),
    saveSubscription(sub){
      // Revocation tombstone precedes any asynchronous encryption/queued write.
      // Crash while an older commit is blocked cannot resurrect a revoked subscription.
      if(sub===null){tombstone();pendingRevokes++}
      const nextSub=sub?structuredClone(sub):null
      const operation=queue.then(async()=>{
        const next={...state,subscription:nextSub,...(nextSub===null?{activeFrameConsent:false}:{})}
        try{await write(next);state=next}
        catch(e){if(nextSub===null)pendingRevokes--;throw e}
        if(nextSub===null){pendingRevokes--;if(pendingRevokes===0)clearTombstone()}
      })
      // Continue after failed older write so a queued revoke can still commit.
      queue=operation.catch(()=>{})
      return operation
    },
    saveActiveFrameConsent(enabled){
      if(typeof enabled!=='boolean')throw Error('INVALID_POLICY')
      if(!enabled){tombstone();pendingRevokes++}
      const operation=queue.then(async()=>{
        const next={...state,activeFrameConsent:enabled}
        try{await write(next);state=next}
        catch(e){if(!enabled)pendingRevokes--;throw e}
        if(!enabled){pendingRevokes--;if(pendingRevokes===0)clearTombstone()}
      })
      queue=operation.catch(()=>{})
      return operation
    }
  }
}
