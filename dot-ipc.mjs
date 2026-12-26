// A parent's inherited Node IPC channel is an unforgeable local process capability.
// No listeners, network addresses, keys, file tokens, or account secrets are exposed.
// The launcher must choose/verify the exact signed editor process before granting the channel.
import { randomUUID } from 'node:crypto'
const CONTROL=new Set(['status','pairing','consent','submit','job','cancel','disconnect'])
const SCENE=new Set(['select','grant','revoke','scene_summary','scene_set_background','scene_set_camera','scene_set_light','scene_set_material','scene_set_object','scene_add_object','scene_duplicate_object','scene_remove_object','scene_set_frame','scene_render','scene_generate_image','scene_image_exchange','scene_undo_edit'])
const PACKET='mogup-dot-local-v1',MAX=4_000_000
const fail=error=>({ok:false,error})
function bounded(value){try{return Buffer.byteLength(JSON.stringify(value))<=MAX}catch{return false}}
export function privateIPC(channel,{role,handle,onClose=()=>{},timeout=15000}){
 const outbound=role==='runtime'?SCENE:CONTROL,inbound=role==='runtime'?CONTROL:SCENE
 if(!['runtime','editor'].includes(role)||typeof channel.send!=='function'||!channel.connected)throw Error('DOT_IPC_NOT_INHERITED')
 let closed=false;const pending=new Map(),seen=new Set(),running=new Set()
 function send(o){if(closed||!channel.connected)return false;try{channel.send(o,error=>{if(error)close()});return true}catch{close();return false}}
 function close(){if(closed)return;closed=true;channel.off('message',receive);channel.off('disconnect',close);channel.off('exit',close);for(const p of pending.values()){clearTimeout(p.timer);p.resolve(fail('DOT_DISCONNECTED'))}pending.clear();try{if(channel.connected)channel.disconnect()}catch{};onClose()}
 async function receive(m){
  if(!m||m.channel!==PACKET||m.role===role)return
  if(!bounded(m)||typeof m.id!=='string'||!/^[\w-]{1,60}$/.test(m.id)||!['request','response'].includes(m.kind)){close();return}
  if(m.kind==='response'){
   const p=pending.get(m.id);if(!p)return
   pending.delete(m.id);clearTimeout(p.timer);p.resolve(m.value);return
  }
  if(!inbound.has(m.op)||seen.has(m.id)||running.size>=12){close();return}
  // Remember the last 4096 requests; a long session must not close itself on their number.
  seen.add(m.id);running.add(m.id);if(seen.size>4096)seen.delete(seen.values().next().value)
  let result
  try{result=await handle(m.op,m.arg)}catch{result=fail('DOT_LOCAL_FAILED')}
  running.delete(m.id)
  if(!bounded(result))result=fail('DOT_RESULT_TOO_LARGE')
  send({channel:PACKET,role,kind:'response',id:m.id,value:result})
 }
 channel.on('message',receive);channel.on('disconnect',close);channel.on('exit',close)
 function call(op,arg){
  if(closed||!outbound.has(op)||!bounded(arg??null)||pending.size>=12)return Promise.resolve(fail('DOT_LOCAL_UNAVAILABLE'))
  return new Promise(resolve=>{const id=randomUUID();const timer=setTimeout(()=>{pending.delete(id);resolve(fail('DOT_TIMEOUT'));close()},timeout);timer.unref?.();pending.set(id,{resolve,timer});send({channel:PACKET,role,kind:'request',id,op,arg:arg??null})})
 }
 return {call,close,connected:()=>!closed&&channel.connected}
}
