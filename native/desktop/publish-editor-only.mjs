// Publisher machine only. Explicit authorized editor-only update. Local private
// configuration is compared to the verified installed bootstrap in process,
// never printed or copied to an editor artifact.
import {readFile,realpath} from 'node:fs/promises'
import {execFileSync,spawnSync} from 'node:child_process'
import {join,basename} from 'node:path'
import {extractFile,listPackage} from '@electron/asar'
import {createPublicKey} from 'node:crypto'
import {authentic,digest} from './releases.mjs'
import {verifyAllowance} from '../../server/dot-trust.mjs'
import {assertOrdinaryPromotion} from './dot-promotion-gate.mjs'
import {systemPublisherRequest} from './publisher-system-request.mjs'
import {publisherConfig,PublisherConfigError} from './publisher-config.mjs'
const installed='/Applications/Mogup.app'
const must=(ok)=>{if(!ok)throw Error('EDITOR_ONLY_RELEASE_REFUSED')}
const validVersion=v=>typeof v==='string'&&/^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/.test(v)
const compare=(a,b)=>a.localeCompare(b,'en',{numeric:true})
const sameMeta=(a,b)=>a?.version===b.version&&a?.size===b.size&&a?.sha256===b.sha256&&a?.signature===b.signature
function validFeed(x){
 must(x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===3&&['url','channel','pub'].every(k=>typeof x[k]==='string'&&x[k].length>0))
 let u;try{u=new URL(x.url)}catch{must(false)}
 // Accept canonical HTTPS base path, but no alternate path, authority, query,
 // credentials, fragment or encoded ambiguity; exact byte equality below.
 must(u.protocol==='https:'&&!u.username&&!u.password&&!u.search&&!u.hash&&!u.port&&!x.url.endsWith('/')&&u.href===(u.pathname==='/'?x.url+'/':x.url)&&!/%|\\s/.test(x.url)&&!/[\r\n]/.test(x.channel))
 let key;try{key=createPublicKey({key:Buffer.from(x.pub,'base64'),type:'spki',format:'der'})}catch{must(false)}
 must(key.asymmetricKeyType==='ed25519'&&key.export({type:'spki',format:'der'}).toString('base64')===x.pub)
 return x
}
export function bindFeed(provider,bootstrap){
 const a=validFeed(provider),b=validFeed(bootstrap)
 must(['url','channel','pub'].every(k=>a[k]===b[k]))
 return Object.freeze({url:b.url,channel:b.channel,pub:b.pub})
}
export function verifyRecipient(info,repo){must(typeof repo==='string'&&info?.nameWithOwner===repo&&info.visibility==='PRIVATE'&&info.owner?.login===repo.split('/')[0])}
export function verifyReleaseAssets(release,{tag,assets,expectedDraft}){
 must(release&&release.tag_name===tag&&!release.prerelease&&release.draft===expectedDraft&&Array.isArray(release.assets)&&release.assets.length===assets.size)
 const names=new Set()
 for(const a of release.assets){must(a&&typeof a.name==='string'&&assets.has(a.name)&&!names.has(a.name));names.add(a.name)
  const expected=assets.get(a.name)
  must(a.size===expected.size)
  if(a.digest!==undefined&&a.digest!==null&&a.digest!=='')must(a.digest==='sha256:'+expected.sha)
 }
}
async function boundedResponse(response,expectedSize){
 must(response.status===200)
 const chunks=[];let size=0
 for await(const chunk of response.body){size+=chunk.length;must(size<=expectedSize);chunks.push(chunk)}
 must(size===expectedSize)
 return Buffer.concat(chunks)
}
async function checkHead(io,feed,meta){
 const response=await io.mirror('latest')
 if(response.status===204)return false
 must(response.status===200)
 const prior=await response.json()
 must(authentic(prior,feed.pub)&&validVersion(prior.version)&&compare(prior.version,meta.version)<=0)
 if(prior.version!==meta.version)return false
 must(sameMeta(prior,meta))
 const bytes=await boundedResponse(await io.mirror(meta.version),meta.size)
 must(digest(bytes)===meta.sha256)
 return true
}
export async function publishEditor({version,body,meta,metaBytes,provider,bootstrap,io,editorPath}){
 const privateBody=Buffer.from(body);body=privateBody
 const feed=bindFeed(provider,bootstrap)
 must(validVersion(version)&&meta.version===version&&authentic(meta,feed.pub)&&meta.size===body.length&&meta.sha256===digest(body))
 const gate=()=>assertOrdinaryPromotion({version,body:privateBody,editor:editorPath,pub:feed.pub,readChannelHead:()=>io.mirror('latest')})
 const tag='v'+version,editor='editor-'+version+'.asar',metadata=editor+'.json'
 const assets=new Map([[editor,{sha:digest(body),size:body.length}],[metadata,{sha:digest(metaBytes),size:metaBytes.length}]])
 await gate()
 verifyRecipient(await io.repoInfo(),publisherConfig(['repository']).repository)
 // Check current signed head before any GitHub mutation; refuse collisions and downgrades.
 await checkHead(io,feed,meta)
 let release=await io.getRelease(tag)
 if(!release){
  await io.createDraft(tag)
  release=await io.getRelease(tag)
  must(release&&release.draft===true)
 }
 async function verifyRemote(expectedDraft){
  const fresh=await io.getRelease(tag);verifyReleaseAssets(fresh,{tag,assets,expectedDraft})
  const downloaded=await io.download(tag,[editor,metadata])
  must(downloaded instanceof Map&&downloaded.size===assets.size)
  for(const [name,a] of assets){const bytes=downloaded.get(name);must(Buffer.isBuffer(bytes)&&bytes.length===a.size&&digest(bytes)===a.sha)}
  const readMeta=JSON.parse(downloaded.get(metadata).toString('utf8'))
  must(sameMeta(readMeta,meta)&&authentic(readMeta,feed.pub))
  return fresh
 }
 if(release.draft===true){
  await verifyRemote(true)
  await checkHead(io,feed,meta) // race check before promotion
  await gate()
  await io.promote(tag)
 }else must(release.draft===false)
 await verifyRemote(false)
 const mirrored=await checkHead(io,feed,meta)
 if(!mirrored){
  await gate()
  const response=await io.mirror('latest',{method:'POST',headers:{'x-mogup-release':JSON.stringify(meta)},body})
  must([201,409].includes(response.status))
 }
 must(await checkHead(io,feed,meta))
 // An identical existing release resumes verification/mirror; never uploads,
 // replaces, deletes or creates duplicate version assets.
 await verifyRemote(false)
 return {verified:true}
}
async function main(){
 const {repository:repo}=publisherConfig(['repository'])
 const [editor,privateFeedFile,allowanceFile,confirm]=process.argv.slice(2)
 must(confirm==='--authorized-editor-only-release'&&[editor,privateFeedFile,allowanceFile].every(x=>typeof x==='string'&&x.startsWith('/')))
 const m=/^editor-(\d+\.\d+\.\d+)\.asar$/.exec(basename(editor));must(m)
 const version=m[1],metaFile=editor+'.json'
 const bootstrapPath=await realpath(installed)
 execFileSync('/usr/bin/codesign',['--verify','--deep','--strict',bootstrapPath],{stdio:'ignore'})
 const embedded=JSON.parse(extractFile(join(bootstrapPath,'Contents','Resources','app.asar'),'feed.json').toString('utf8'))
 const provider=JSON.parse(await readFile(privateFeedFile,'utf8'))
 const feed=bindFeed(provider,embedded)
 const allowance=verifyAllowance(await readFile(allowanceFile,'utf8'),feed.pub)
 const pinOutput=spawnSync('/usr/bin/codesign',['-dv','--verbose=4',bootstrapPath],{encoding:'utf8'})
 const p=/CDHash=([a-f0-9]{40})/.exec(pinOutput.stderr)
 must(allowance.version===2&&allowance.editor.bundle===bootstrapPath&&allowance.editor.activeVersion===version&&p&&allowance.editor.requirement==='cdhash H"'+p[1]+'"'&&allowance.editor.asarSHA===digest(await readFile(join(bootstrapPath,'Contents','Resources','app.asar'))))
 const body=await readFile(editor),metaBytes=await readFile(metaFile),meta=JSON.parse(metaBytes)
 must(allowance.editor.activeAsarSHA===digest(body)&&!body.includes(Buffer.from(allowance.expectedDeviceDigest)))
 must(!listPackage(editor).some(n=>/(feed\.json|allowance|fixture|connection\.enc)/.test(n)))
 const gh=(...args)=>execFileSync('gh',[...args,'--repo',repo],{encoding:'utf8',timeout:600000,stdio:['ignore','pipe','pipe']})
 const io={
  repoInfo:async()=>JSON.parse(execFileSync('gh',['repo','view',repo,'--json','nameWithOwner,visibility,owner'],{encoding:'utf8',stdio:['ignore','pipe','pipe']})),
  getRelease:async tag=>{
   // Listing includes drafts whose Git tag may not yet exist. Require exactly
   // one matching release; any auth/network/error aborts, never infer absence.
   const r=spawnSync('gh',['api','--paginate','--slurp','repos/'+repo+'/releases?per_page=100'],{encoding:'utf8',timeout:60000,maxBuffer:8*1024*1024})
   must(r.status===0)
   const pages=JSON.parse(r.stdout);must(Array.isArray(pages)&&pages.every(Array.isArray))
   const matches=pages.flat().filter(x=>x?.tag_name===tag);must(matches.length<=1)
   return matches[0]??null
  },
  createDraft:async tag=>{gh('release','create',tag,'--draft','--title','Mogup '+version,'--notes','Signed editor update for existing installations. The installers have not changed.',editor,metaFile)},
  promote:async tag=>{gh('release','edit',tag,'--draft=false')},
  download:async(tag,names)=>{
   const release=await io.getRelease(tag);must(release?.assets)
   const result=new Map()
   for(const name of names){
    const asset=release.assets.find(a=>a.name===name);must(Number.isSafeInteger(asset?.id)&&asset.id>0)
    // Download authenticated exact asset ID (drafts included), bounded to the
    // editor cap; never trust listing digest alone or download unrelated assets.
    const bytes=execFileSync('gh',['api','repos/'+repo+'/releases/assets/'+asset.id,'--header','Accept: application/octet-stream'],{timeout:180000,maxBuffer:26*1024*1024,stdio:['ignore','pipe','pipe']})
    result.set(name,bytes)
   }
   return result
  },
  mirror:(name,options={})=>systemPublisherRequest(feed,name,options)
 }
 await publishEditor({version,body,meta,metaBytes,provider,bootstrap:embedded,io,editorPath:editor})
 console.log('EDITOR_ONLY_SIGNED_UPDATE_PUBLISHED_AND_VERIFIED')
}
if(import.meta.main)main().catch(error=>{console.error(error instanceof PublisherConfigError?error.message:'EDITOR_ONLY_PUBLICATION_FAILED_OR_REFUSED; check existing exact release/mirror before retry');process.exitCode=1})
