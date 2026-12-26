// No renderer endpoint. Pinned binary remains at one fixed path between app updates.
import {lstatSync,realpathSync,readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {join} from 'node:path'
import {homedir} from 'node:os'
import {spawn,execFileSync} from 'node:child_process'
const digest=b=>createHash('sha256').update(b).digest('hex')
const fail=()=>{throw Error('DOT_BROKER_IDENTITY_DENIED')}
export function openBrokerClient({sha,requirement,verifier}){
 if(process.platform!=='darwin'||!/^[0-9a-f]{64}$/.test(sha)||!/^cdhash H"[0-9a-f]{40}"$/.test(requirement)||typeof verifier!=='string')fail()
 const root=join(homedir(),'.local','share','mogup-dot-broker-v1'),exe=join(root,'mogup-dot-storage')
 const valid=()=>{const d=lstatSync(root),s=lstatSync(exe);if(realpathSync.native(root)!==root||!d.isDirectory()||d.uid!==process.getuid()||(d.mode&0o777)!==0o700||!s.isFile()||s.nlink!==1||s.uid!==process.getuid()||(s.mode&0o777)!==0o700||s.size>4e6||digest(readFileSync(exe))!==sha)fail()}
 valid();execFileSync('/usr/bin/codesign',['--verify','--strict','-R='+requirement,exe],{stdio:'ignore',timeout:4000})
 return async request=>{
  valid();const payload=Buffer.from(JSON.stringify(request));if(payload.length<1||payload.length>23000)fail()
  return new Promise((ok,no)=>{
   const c=spawn(exe,[],{stdio:['ignore','ignore','ignore','pipe'],env:{PATH:'/usr/bin:/bin'}}),sock=c.stdio[3]
   let done=false,got=0,parts=[],sent=false
   const stop=(err,value)=>{if(done)return;done=true;clearTimeout(t);if(err){if(c.exitCode===null&&c.signalCode===null)c.kill();no(Error(err))}else ok(value)}
   const t=setTimeout(()=>stop('DOT_BROKER_TIMEOUT'),request.op==='authorize'?120000:5500);t.unref()
   c.once('error',()=>stop('DOT_BROKER_START_FAILED'))
   c.once('spawn',()=>{try{
    // PID is a directly owned live child. Validate actual OS code, not argv, before sending any record.
    execFileSync(verifier,[String(c.pid),requirement],{stdio:'ignore',env:{PATH:'/usr/bin:/bin'},timeout:1500});valid()
    const h=Buffer.alloc(4);h.writeUInt32BE(payload.length);sent=true;sock.write(Buffer.concat([h,payload]))
   }catch{stop('DOT_BROKER_PEER_DENIED')}})
   sock.on('data',b=>{if(!sent||got+b.length>24004)return stop('DOT_BROKER_REPLY_INVALID');got+=b.length;parts.push(b)})
   sock.on('error',()=>stop('DOT_BROKER_TRANSPORT'))
   c.once('close',code=>{try{
    const b=Buffer.concat(parts);if(code!==0||b.length<6||b.readUInt32BE()!==b.length-4)throw Error()
    const r=JSON.parse(b.subarray(4));if(r?.ok!==true)return stop(r?.code==='AUTHORIZATION_REQUIRED'?'DOT_BROKER_AUTHORIZATION_REQUIRED':'DOT_BROKER_DENIED');stop(null,r)
   }catch{stop('DOT_BROKER_REPLY_INVALID')}})
  })
 }
}
