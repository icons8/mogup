// The Dot helper on macOS is a separate process. The editor may read the one-word stage the helper
// reports, and ask macOS to start the owner's own launch agent again. Nothing else: no paths, keys,
// raw errors or free arguments, and the signature check of the connection stays where it is.
import {execFile} from 'node:child_process'
import {constants,openSync,fstatSync,closeSync,readFileSync,lstatSync} from 'node:fs'
import {join} from 'node:path'
import {homedir,userInfo} from 'node:os'
export const HELPER_AGENT='studio.mogup.dot-helper'
const FAILED={DOT_BROKER_STATE_DENIED:'storage',DOT_BROKER_TIMEOUT:'keychain',DOT_BROKER_AUTHORIZATION_REQUIRED:'approval',DOT_BROKER_MIGRATION_REQUIRED:'approval',DOT_LEGACY_AUTHORIZATION_REQUIRED:'approval',DOT_BROKER_PEER_DENIED:'approval',LOCK_REFUSED:'busy'}
const STARTING=new Set(['ENTRY','LOCK_OK','WAIT_READY','APP_READY','MANAGER_BEGIN','MANAGER_OK','STORE_BEGIN','BROKER_MIGRATION_BEGIN','BROKER_MIGRATION_VERIFIED','STORE_OK','PAIR_RESTORED','PAIR_REQUIRED','HTTP_BOUND','RELAY_BEGIN','RELAY_LISTENING'])
// Why the helper is not answering, in one word. Only called while there is no connection.
export function helperReason(record,now=Date.now()){
 const at=Date.parse(record?.at)
 if(typeof record?.stage!=='string'||!Number.isFinite(at))return 'unknown'
 if(Object.hasOwn(FAILED,record.stage))return FAILED[record.stage]
 // Helpers built before this change stop when the owner has disconnected Dot or the subscription has ended.
 if(record.stage==='START_FAILED')return record.previous==='STORE_OK'?'unpaired':record.previous==='MANAGER_BEGIN'?'approval':'failed'
 if(record.stage==='HTTP_READY')return 'stopped'
 return STARTING.has(record.stage)?now-at<60000?'starting':'failed':'unknown'
}
function readStage(path){
 let fd
 try{
  fd=openSync(path,constants.O_RDONLY|(constants.O_NOFOLLOW??0))
  const s=fstatSync(fd);if(!s.isFile()||s.size>1024)return 'unknown'
  return helperReason(JSON.parse(readFileSync(fd,'utf8')))
 }catch(e){return e.code==='ENOENT'?'absent':'unknown'}
 finally{if(fd!==undefined)closeSync(fd)}
}
export function localHelper({platform=process.platform,home=homedir(),uid=userInfo().uid,run=execFile}={}){
 if(platform!=='darwin')return null
 const plist=join(home,'Library','LaunchAgents',HELPER_AGENT+'.plist')
 function canRestart(){try{const s=lstatSync(plist);return s.isFile()&&(platform!==process.platform||s.uid===uid)}catch{return false}}
 return {
  reason:()=>readStage(join(home,'Library','Application Support','Mogup MCP Pilot V3 Private','startup-status.json')),
  canRestart,
  restart:()=>new Promise((ok,no)=>{
   if(!canRestart())return no(Error('DOT_HELPER_RESTART_UNAVAILABLE'))
   run('/bin/launchctl',['kickstart','-k',`gui/${uid}/${HELPER_AGENT}`],{timeout:15000,env:{PATH:'/usr/bin:/bin'}},e=>e?no(Error('DOT_HELPER_RESTART_FAILED')):ok())
  })
 }
}
