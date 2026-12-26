// Agent-side reference adapter. NEVER bundle in the editor. The imagegen tool
// is a hosted Dot capability, not an OpenAI API endpoint Mogup can call itself.
// The caller injects the actual code-mode generation and scoped MCP functions.
import {mkdtemp,writeFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
export async function renderOne({claim,callMogup,imagegen,now=Date.now,sleep=ms=>new Promise(r=>setTimeout(r,ms)),deadline=now()+285000}){
 const {job_id,claim_id,document,revision,image_request_id:requestId,prompt}=claim
 const b={job_id,claim_id,document,revision,requestId}
 const receipt=r=>{
   if(!r||r.isError||r.error)throw Error('MOGUP_TRANSFER_REFUSED')
   return JSON.parse(r.content.find(c=>c.type==='text').text)
 }
 const ex=async fields=>{if(now()>=deadline)throw Error('JOB_EXPIRED');return callMogup({...b,...fields})}
 const response=await ex({phase:'guide'}), g=receipt(response), img=response.content.find(c=>c.type==='image')
 if(!img||img.mimeType!=='image/jpeg'||typeof img.data!=='string'||!img.data.startsWith('/9j/')||img.data.length>2500000||g.part_bytes!==32766||g.max_bytes!==8388608)throw Error('BAD_GUIDE')
 const tasks={
  decal:'Generate only the requested decal artwork on transparent background. No product mockup. Do not reproduce existing brand marks.',
  background:'Generate an empty background plate, without any product, logo or lettering. Match the reference camera.',
  frame:'Edit the reference frame. Preserve the product shape, camera and positions. Leave surfaces free of logos; the editor restores original art locally.'
 }
 if(!Object.hasOwn(tasks,g.target))throw Error('BAD_TARGET')
 const dir=await mkdtemp(join(tmpdir(),'mogup-owner-guide-'))
 let result
 try{
   const file=join(dir,'guide.jpg');await writeFile(file,Buffer.from(img.data,'base64'),{mode:0o600,flag:'wx'})
   // Exactly this owner-approved guide, never a most-recent unrelated image, URL or library folder.
   result=await imagegen({prompt:tasks[g.target]+' Owner brief: '+JSON.stringify(prompt),referenced_image_paths:[file],transparent_background:g.target==='decal'})
 }catch(e){
   const quota=/usage_limit_reached|\b429\b/.test(String(e?.message))
   return {outcome:'no_change',revision,reply:quota?'The GPT Image limit of Dot is used up. The frame is not changed.':'GPT Image returned no image. The frame is not changed.'}
 }finally{await rm(dir,{recursive:true,force:true})}
 const s=result?.image_url
 if(typeof s!=='string'||s.length>4*Math.ceil(g.max_bytes/3)+30)throw Error('GENERATED_IMAGE_OUT_OF_BOUNDS')
 const m=/^data:(image\/(?:png|jpeg));base64,([A-Za-z0-9+/]+={0,2})$/.exec(s)
 if(!m)throw Error('NO_GENERATED_IMAGE')
 const bytes=Buffer.from(m[2],'base64')
 if(bytes.length<32||bytes.length>g.max_bytes||bytes.toString('base64')!==m[2])throw Error('GENERATED_IMAGE_OUT_OF_BOUNDS')
 const meta={size:bytes.length,mime:m[1],sha256:createHash('sha256').update(bytes).digest('hex')}
 for(let pos=0,part=0;pos<bytes.length;pos+=g.part_bytes,part++){
   const end=Math.min(pos+g.part_bytes,bytes.length), data=bytes.subarray(pos,end).toString('base64')
   const x=receipt(await ex({phase:'part',part,data,...meta}));if(x.generation!=='uploading'||x.received!==end)throw Error('BAD_UPLOAD_RECEIPT')
 }
 for(;;){
   const x=receipt(await ex({phase:'finish'}))
   if(x.generation==='applied'&&x.document===document&&x.revision>revision)return {outcome:'edited',revision:x.revision,reply:'Done: the image is applied. You can undo the change.'}
   if(x.generation!=='pending')throw Error('NO_EDIT_RECEIPT')
   await sleep(Math.max(100,Math.min(x.retry_after_ms||1000,5000)))
 }
}
