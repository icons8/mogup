// Transport adapter for an already authenticated OS-local helper. Never exposes
// a socket path or trust config to the renderer. New stream = new private session.
import {EventEmitter} from 'node:events'
const MAX=4_000_000
export function verifiedStream(readable,writable,{closePeer=()=>{},verified=false}={}){
 if(verified!==true)throw Error('DOT_PEER_NOT_VERIFIED')
 const ch=new EventEmitter();ch.connected=true
 let pending=Buffer.alloc(0)
 function close(){
  if(!ch.connected)return
  ch.connected=false;pending=Buffer.alloc(0);readable.off('data',receive)
  try{writable.end()}catch{};try{closePeer()}catch{}
  ch.emit('disconnect')
 }
 function receive(chunk){
  if(!ch.connected)return
  // One frame may span chunks, or many frames share a chunk.
  const data=Buffer.concat([pending,Buffer.from(chunk)]);let begin=0
  for(let i=0;i<data.length;i++)if(data[i]===10){
   if(i-begin>MAX||i===begin){close();return}
   let parsed;try{parsed=JSON.parse(data.subarray(begin,i).toString('utf8'))}catch{close();return}
   begin=i+1;ch.emit('message',parsed)
   if(!ch.connected)return
  }
  pending=data.subarray(begin)
  if(pending.length>MAX)close()
 }
 ch.send=(obj,callback)=>{if(!ch.connected){callback?.(Error('DOT_DISCONNECTED'));return}
  let frame;try{frame=Buffer.from(JSON.stringify(obj)+'\n')}catch{callback?.(Error('DOT_FRAME_INVALID'));close();return}
  if(frame.length>MAX+1){callback?.(Error('DOT_FRAME_TOO_LARGE'));close();return}
  // Do not build unbounded outgoing request backlog.
  if(writable.writableLength>2*MAX){callback?.(Error('DOT_BACKPRESSURE'));close();return}
  writable.write(frame,callback)
 }
 ch.disconnect=close
 readable.on('data',receive);readable.once('end',close);readable.once('error',close)
 writable.once('error',close);writable.once('close',close)
 return ch
}
