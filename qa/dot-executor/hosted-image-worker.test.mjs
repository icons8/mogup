import test from 'node:test';import assert from 'node:assert/strict';import {renderOne} from './hosted-image-worker.mjs'
import {stat,readFile} from 'node:fs/promises';import {dirname} from 'node:path';import {createHash} from 'node:crypto'
const windows=process.platform==='win32' // it has no access rights of 0600 and no /bin/sh
test('explicit synthetic guide, one owner capability, bounded output, cleanup and no-change when hosted generator quota denies',async()=>{
 const claim={job_id:'job',claim_id:'claim',document:'current',revision:3,image_request_id:'request',prompt:'draw a star decal'}
 for(const mode of ['ok','quota','path']){
  let path,refs,rights,guide,parts=0,seen=0,finishes=0,runs=0
  const b=Buffer.alloc(140000,67)
  const reply=v=>({content:[{type:'text',text:JSON.stringify(v)}]})
  const callMogup=async a=>{
   assert.equal(a.job_id,claim.job_id);assert.equal(a.requestId,claim.image_request_id)
   if(a.phase==='guide')return {content:[...reply({target:'decal',part_bytes:32766,max_bytes:8388608}).content,{type:'image',mimeType:'image/jpeg',data:'/9j/2Q=='}]}
   if(a.phase==='part'){parts++;const raw=Buffer.from(a.data,'base64');assert(raw.equals(b.subarray(seen,seen+raw.length)));seen+=raw.length
     assert.equal(a.sha256,createHash('sha256').update(b).digest('hex'));return reply({generation:'uploading',received:seen})}
   assert.equal(a.phase,'finish');return ++finishes===1?reply({generation:'pending'}):reply({generation:'applied',document:claim.document,revision:4})
  }
  const imagegen=async a=>{runs++;refs=a.referenced_image_paths;path=refs[0];rights=(await stat(path)).mode&0o777;guide=(await readFile(path)).toString('base64');if(mode==='quota')throw Error('429 usage_limit_reached');return {image_url:mode==='path'?'file:///private/other':'data:image/png;base64,'+b.toString('base64')}}
  const res=renderOne({claim,callMogup,imagegen,sleep:async()=>{}})
  if(mode==='ok'){assert.equal((await res).outcome,'edited');assert.equal(parts,5)}else if(mode==='quota'){assert.equal((await res).outcome,'no_change');assert.equal(parts,0)}else{await assert.rejects(res,/NO_GENERATED_IMAGE/);assert.equal(parts,0)}
  // Checked here: renderOne takes any error of imagegen for a refusal, a failed check in it would not be seen.
  assert.equal(refs.length,1);assert.equal(guide,'/9j/2Q==');if(!windows)assert.equal(rights,0o600)
  assert.equal(runs,1);await assert.rejects(stat(dirname(path)),{code:'ENOENT'})
 }
})
import {runCodeModeImage} from './codemode-worker.mjs'
import {execFile as ef,spawn} from 'node:child_process';import {promisify} from 'node:util'
const shell=promisify(ef)
test('portable Dot code-mode bridge uses private generated ref, no Node globals in adapter, truthful result and removes scratch on both exits',{skip:windows && 'the scratch computer is a POSIX one'},async()=>{
 const b=Buffer.alloc(78000,77)
 for(const stop of [true,false]){
   let tmp,rights,guide,progress=0
   const claim={image_tool:'scene_image_exchange',image_backend:'dot_gpt_image',image_request_id:'req',document:'doc',revision:4,prompt:'synthetic'}
   const reply=v=>({content:[{type:'text',text:JSON.stringify(v)}]})
   let session,limit
   const result=await runCodeModeImage(claim,{
    execCommand:async({cmd,tty})=>{
      if(!tty){const {stdout}=await shell('/bin/sh',['-c',cmd]);return {output:stdout,exit_code:0}}
      limit=Number(cmd.match(/buffer.read\((\d+)\)/)[1]);session=spawn('/bin/sh',['-c',cmd],{stdio:['pipe','pipe','pipe']});await new Promise((resolve,reject)=>{session.stdout.once('data',d=>{try{assert.equal(d.toString().trim(),'READY');resolve()}catch(e){reject(e)}});session.once('error',reject)});return {session_id:1,output:'READY'}
    },
    writeStdin:async({chars})=>{limit-=chars.length;if(limit){session.stdin.write(chars);return {session_id:1,output:''}}const result=new Promise((resolve,reject)=>{let out='';session.stdout.on('data',d=>out+=d);session.once('error',reject);session.once('exit',c=>resolve({exit_code:c,output:out}))});session.stdin.end(chars);return result},
    imagegen:async a=>{tmp=dirname(a.referenced_image_paths[0]);rights=(await stat(tmp)).mode&0o777;guide=(await readFile(a.referenced_image_paths[0])).toString('base64');if(stop)throw Error('429 usage_limit_reached');return {image_url:'data:image/png;base64,'+b.toString('base64')}},
    callScene:async a=>{
     if(a.phase==='guide')return {content:[...reply({target:'frame',part_bytes:32766,max_bytes:8388608}).content,{type:'image',mimeType:'image/jpeg',data:'/9j/2Q=='}]}
     if(a.phase==='part'){assert.equal(a.sha256,createHash('sha256').update(b).digest('hex'));progress+=Buffer.from(a.data,'base64').length;return reply({generation:'uploading',received:progress})}
     return reply({generation:'applied',revision:5,document:'doc'})
    }
   })
   assert.equal(rights,0o700);assert.equal(guide,'/9j/2Q==')
   assert.equal(result.outcome,stop?'no_change':'edited');assert.equal(progress,stop?0:b.length);await assert.rejects(stat(tmp),{code:'ENOENT'})
 }
})
