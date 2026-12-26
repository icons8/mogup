// Pure JS adapter for the actual Dot functions.exec surface. The scratch executor
// is a private, non-shared POSIX cloud computer, NOT the user's phone or project.
// To use: provide the current claim, the discovered tool call wrapper and tools.
// No Node globals or v8 crypto assumption. No shell receives a user prompt/path.
export async function runCodeModeImage(claim,{callScene,imagegen,execCommand,writeStdin,sleep=ms=>new Promise(r=>setTimeout(r,ms)),now=Date.now,deadline=now()+285000}){
 const {job_id,claim_id,document,revision,image_request_id:requestId}=claim
 if(claim.image_tool!=='scene_image_exchange'||claim.image_backend!=='dot_gpt_image'||!requestId)throw Error('NO_HOSTED_IMAGE_GRANT')
 const ex=async fields=>{if(now()>=deadline)throw Error('JOB_EXPIRED');return callScene({job_id,claim_id,document,revision,requestId,...fields})}
 function contents(r){const z=r?.structuredContent?.content?r.structuredContent:r
   if(!z||z.error||z.isError||!Array.isArray(z.content))throw Error('MOGUP_TRANSFER_REFUSED');return z.content}
 const read=r=>JSON.parse(contents(r).find(c=>c.type==='text').text)
 async function run(cmd){const r=await execCommand({cmd,yield_time_ms:10000,max_output_tokens:100});if(r.exit_code!==0)throw Error('PRIVATE_SCRATCH_UNAVAILABLE');return r.output.trim()}
 const guide=await ex({phase:'guide'}),g=read(guide),src=contents(guide).find(c=>c.type==='image')
 const base64=s=>typeof s==='string'&&s.length>0&&s.length%4===0&&/^[A-Za-z0-9+/]+={0,2}$/.test(s)
 if(!src||src.mimeType!=='image/jpeg'||!base64(src.data)||!src.data.startsWith('/9j/')||src.data.length>2500000||g.part_bytes!==32766||g.max_bytes!==8388608)throw Error('INVALID_GUIDE')
 const dir=await run("umask 077; /usr/bin/mktemp -d /tmp/mogup-dot-owner.XXXXXXXX")
 if(!/^\/tmp\/mogup-dot-owner\.[A-Za-z0-9]{8}$/.test(dir))throw Error('PRIVATE_SCRATCH_UNAVAILABLE')
 const accepted={frame:'Edit this frame, preserving camera and geometry. Leave original brand marks absent; Mogup restores them.',background:'Return only the empty background plate, matching the camera. Do not draw the product, lettering or logos.',decal:'Return the decal motif alone on transparent background. Do not draw a product mockup or duplicate its existing mark.'}
 async function stage(s,kind){
   // Never place image data in shell argv or stdout. Write only after observing
   // READY from a no-echo raw PTY (or binary pipe in synthetic tests).
   const program="import os,sys,tty,signal,base64,hashlib,pathlib;signal.alarm(90);tty.setraw(0) if os.isatty(0) else None;os.write(1,b'READY\\n');data=base64.b64decode(sys.stdin.buffer.read("+s.length+"),validate=True);"+(kind==='guide'?"pathlib.Path('guide.jpg').write_bytes(data);print('OK')":"print(hashlib.sha256(data).hexdigest())")
   let r=await execCommand({cmd:"umask 077; cd '"+dir+"' && exec python3 -c "+JSON.stringify(program),tty:true,yield_time_ms:250,max_output_tokens:100})
   for(let i=0;r.session_id&&!r.output.trim()&&i<10;i++)r=await writeStdin({session_id:r.session_id,chars:'',yield_time_ms:250,max_output_tokens:100})
   if(!r.session_id||r.output.trim()!=='READY')throw Error('PRIVATE_SCRATCH_UNAVAILABLE')
   const id=r.session_id
   for(let o=0;o<s.length;o+=192000){
     r=await writeStdin({session_id:id,chars:s.slice(o,o+192000),yield_time_ms:250,max_output_tokens:100})
     if(o+192000<s.length&&(!r.session_id||r.output.trim()))throw Error('PRIVATE_SCRATCH_UNAVAILABLE')
   }
   let out=r.output
   for(let i=0;r.session_id&&i<12;i++){r=await writeStdin({session_id:id,chars:'',yield_time_ms:250,max_output_tokens:100});out+=r.output}
   if(r.exit_code!==0)throw Error('PRIVATE_SCRATCH_UNAVAILABLE')
   return out.trim()
 }
 try{
  if(!Object.hasOwn(accepted,g.target))throw Error('INVALID_TARGET')
  if(await stage(src.data,'guide')!=='OK')throw Error('PRIVATE_SCRATCH_UNAVAILABLE')
  let i
  try{i=await imagegen({prompt:accepted[g.target]+' Owner brief: '+JSON.stringify(claim.prompt),transparent_background:g.target==='decal',referenced_image_paths:[dir+'/guide.jpg']})}
  catch(e){const quota=/usage_limit_reached|\b429\b/.test(String(e?.message||e));return {outcome:'no_change',revision,reply:quota?'The GPT Image limit of Dot is used up. The frame is not changed.':'GPT Image returned no result. The frame is not changed.'}}
  const url=i?.image_url
  if(typeof url!=='string'||url.length>4*Math.ceil(g.max_bytes/3)+30)throw Error('INVALID_GENERATED_IMAGE')
  const ix=url.indexOf(','),mime={'data:image/png;base64':'image/png','data:image/jpeg;base64':'image/jpeg'}[url.slice(0,ix)],s=url.slice(ix+1)
  if(!mime||!base64(s))throw Error('INVALID_GENERATED_IMAGE')
  const size=s.length/4*3-(s.endsWith('==')?2:s.endsWith('=')?1:0)
  if(size<32||size>g.max_bytes)throw Error('INVALID_GENERATED_IMAGE')
  const sha256=await stage(s,'digest')
  if(!/^[a-f0-9]{64}$/.test(sha256))throw Error('BAD_LOCAL_DIGEST')
  const encodedPart=g.part_bytes/3*4
  for(let o=0,part=0;o<s.length;o+=encodedPart,part++){
    const a=read(await ex({phase:'part',part,size,mime,sha256,data:s.slice(o,o+encodedPart)}))
    if(a.generation!=='uploading'||a.received!==Math.min((part+1)*g.part_bytes,size))throw Error('BAD_UPLOAD_RECEIPT')
  }
  for(;;){const v=read(await ex({phase:'finish'}))
    if(v.generation==='applied'&&v.document===document&&v.revision>revision)return {outcome:'edited',revision:v.revision,reply:'The image is applied to the frame. You can undo this.'}
    if(v.generation!=='pending')throw Error('NO_EDIT_RECEIPT')
    await sleep(Math.max(100,Math.min(v.retry_after_ms||1000,5000)))
  }
 }finally{
   // Only our random scratch folder and the one known file. No wildcard or external path.
   await run("cd '"+dir+"' && /bin/rm -f -- guide.jpg && cd / && /bin/rmdir '"+dir+"'")
 }
}
