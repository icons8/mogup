// Keeps the helper listening for the ordinary editor. Every attempt is a new native
// connection with the full signature check; nothing is remembered from the previous one.
import {once} from 'node:events'
const pause=(ms,signal)=>new Promise(resolve=>{
 const done=()=>{clearTimeout(timer);signal?.removeEventListener('abort',done);resolve()}
 const timer=setTimeout(done,ms);signal?.addEventListener('abort',done,{once:true})
})
const running=child=>!!child&&child.exitCode===null&&child.signalCode===null
export async function servePeers({manager,session,first,report=()=>{},signal=null,sleep=pause,now=Date.now,minMs=2000,maxMs=60000,steadyMs=60000,stopMs=5000}){
 let link=first,wait=minMs
 while(!signal?.aborted){
  const began=now()
  try{
   link??=manager.connect();await link.ready
   const channel=await link.peer
   if(signal?.aborted){channel.disconnect();return 'CLOSED'}
   const peer=session.attach(channel);await peer?.ready
   report('local_peer_attached')
   if(channel.connected)await once(channel,'disconnect')
   if(running(link.child))await once(link.child,'exit')
   if(signal?.aborted)return 'CLOSED'
   if(link.child.exitCode!==0)throw Error('DOT_PEER_RELAY_FAULT')
   link=null;wait=minMs
  }catch(e){
   if(signal?.aborted)return 'CLOSED'
   // A failed identity check is final: only the person restarts the helper after it.
   // The native relay exits with 6 when the signature of the other side does not match.
   if(e?.message==='DOT_PEER_IDENTITY_DENIED'||link?.child?.exitCode===6){report('local_peer_refused');return 'REFUSED'}
   report('local_peer_fault')
   const dead=link,child=dead?.child;link=null
   if(running(child)){
    const gone=once(child,'exit').catch(()=>{})
    child.stdin?.end();await Promise.race([gone,sleep(stopMs,signal)])
    // Never put a second relay next to one that has not confirmed its exit.
    if(running(child)){report('local_peer_stop_unconfirmed');return 'STOP_UNCONFIRMED'}
   }
   // Only our own exited relay can be cleaned up, by the receipt it gave us.
   if(dead?.lease?.())await manager.recover?.(dead).catch(()=>{})
   if(now()-began>=steadyMs)wait=minMs
   await sleep(wait,signal);wait=Math.min(maxMs,wait*2)
  }
 }
 return 'CLOSED'
}
