// Trust root is from the installed signed release bootstrap, never from
// renderer input or a Windows local credential file. Publisher verifies
// upstream OpenAI archive provenance before signing this generic manifest.
import {createPublicKey,verify,createHash} from 'node:crypto'
const sha=b=>createHash('sha256').update(b).digest('hex')
const refuse=()=>{throw Error('DOT_TUNNEL_MANIFEST_INVALID')}
export function verifyTunnelManifest(raw,publisherPublicKey,binary,{arch=process.arch}={}){
 if(typeof raw!=='string'||Buffer.byteLength(raw)>4096||!Buffer.isBuffer(binary)||binary.length<1||binary.length>150_000_000)refuse()
 try{
  const o=JSON.parse(raw)
  if(Object.keys(o).length!==2||typeof o.payload!=='string'||typeof o.signature!=='string')refuse()
  const payload=Buffer.from(o.payload,'base64'),signature=Buffer.from(o.signature,'base64')
  if(payload.toString('base64')!==o.payload||signature.length!==64||signature.toString('base64')!==o.signature)refuse()
  const pub=createPublicKey({key:Buffer.from(publisherPublicKey,'base64'),type:'spki',format:'der'})
  if(pub.asymmetricKeyType!=='ed25519'||!verify(null,payload,pub,signature))refuse()
  const m=JSON.parse(payload.toString('utf8'))
  if(JSON.stringify(m)!==payload.toString('utf8')||Object.keys(m).length!==6||m.version!==1||m.source!=='openai/tunnel-client'||
     !/^v\d+\.\d+\.\d+$/.test(m.release)||m.platform!=='win32'||m.arch!==arch||!['x64','arm64'].includes(arch)||m.sha256!==sha(binary))refuse()
  return Object.freeze(m)
 }catch{refuse()}
}
