// Synthetic harness only: verify fixed diagnostic from exact test helper before
// handing streams to protocol. Production pins are owned by trusted local manager.
import {spawn} from 'node:child_process'
import {createInterface} from 'node:readline'
import {verifiedStream} from '../../server/dot-stream.mjs'
export function launchRelay(executable,mode,socket,requirement){
 const p=spawn(executable,requirement===null?[mode,socket]:[mode,socket,requirement],{stdio:['pipe','pipe','pipe'],env:{PATH:'/usr/bin:/bin'}})
 const lines=createInterface({input:p.stderr})
 let gotReady=false,gotVerified=false,resolveReady,rejectReady,resolveVerified,rejectVerified
 const ready=new Promise((r,j)=>{resolveReady=r;rejectReady=j})
 const verified=new Promise((r,j)=>{resolveVerified=r;rejectVerified=j})
 // Both are used by harness in controlled order; avoid unhandled rejection on denied peer.
 ready.catch(()=>{});verified.catch(()=>{})
 const timer=setTimeout(()=>{p.kill();rejectReady(Error('RELAY_TIMEOUT'));rejectVerified(Error('RELAY_TIMEOUT'))},5000)
 timer.unref()
 lines.on('line',line=>{
  if(['PARENT_DENIED','SOCKET_PATH_DENIED','SOCKET_EXISTS','SOCKET_MODE_DENIED','SOCKET_DIRECTORY_DENIED','SOCKET_PARENT_ALIAS_DENIED','ACCEPT_TIMEOUT','PEER_DENIED'].includes(line))console.error('FIXTURE_RELAY_'+mode+'_'+line)
  if(line==='READY'){gotReady=true;resolveReady()}
  if(line==='PEER_VERIFIED'){gotVerified=true;clearTimeout(timer);resolveVerified(verifiedStream(p.stdout,p.stdin,{verified:true,closePeer:()=>{const fallback=setTimeout(()=>{if(p.exitCode===null)p.kill()},2500);fallback.unref();p.once('exit',()=>clearTimeout(fallback))}}))}
 })
 p.on('exit',(code)=>{if(code)console.error('FIXTURE_RELAY_EXIT_'+mode+'_'+code);clearTimeout(timer);if(!gotReady)rejectReady(Error('RELAY_EXIT'));if(!gotVerified)rejectVerified(Error('PEER_DENIED'))})
 p.on('error',()=>{clearTimeout(timer);rejectReady(Error('RELAY_START_FAILED'));rejectVerified(Error('RELAY_START_FAILED'))})
 return {p,ready,verified}
}
