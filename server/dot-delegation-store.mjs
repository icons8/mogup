// One nonsecret profile-local preference, separate from pairing, credentials,
// projects, accounts and update feeds. Caller selects the native profile, never a renderer.
import {constants,openSync,fstatSync,closeSync,readFileSync,writeFileSync,renameSync,unlinkSync,fsyncSync} from 'node:fs'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import '../mcp-contract.js'
const {defaultDelegation,validDelegation}=globalThis.MogupMcpContract
function setting(dir,name,initial,validate){
 const path=join(dir,name)
 function read(missing){
   let fd
   try{fd=openSync(path,constants.O_RDONLY|(constants.O_NOFOLLOW??0));const s=fstatSync(fd);if(!s.isFile()||s.nlink!==1||s.size>256)throw Error()
    const p=JSON.parse(readFileSync(fd,'utf8'));if(!validate(p))throw Error();return p
   }catch(e){if(e.code==='ENOENT')return structuredClone(missing);throw Error('DOT_DELEGATION_PREFERENCE_UNREADABLE')}
   finally{if(fd!==undefined)closeSync(fd)}
 }
 return {
  read:()=>read(initial),
  readIfPresent:()=>read(null), // null only for ENOENT; explicit false and read faults remain distinct
  save(pref){
   if(!validate(pref))throw Error('INVALID_DELEGATION_PREFERENCE')
   const tmp=join(dir,'.dot-preference-'+randomUUID()+'.tmp');let fd
   try{fd=openSync(tmp,'wx',0o600);writeFileSync(fd,JSON.stringify(pref));fsyncSync(fd);closeSync(fd);fd=undefined;renameSync(tmp,path);return structuredClone(pref)}
   finally{if(fd!==undefined)closeSync(fd);try{unlinkSync(tmp)}catch(e){if(e.code!=='ENOENT')throw e}}
  }
 }
}

export const localDelegationStore=dir=>setting(dir,'dot-delegation-v1.json',defaultDelegation,validDelegation)
// Upgrades must not reinterpret former text-only consent as permission to read pixels.
export const localConnectionDisclosure=dir=>setting(dir,'dot-visible-frame-connection-v2.json',false,v=>typeof v==='boolean')
