// Publisher only. No credential access, signing or writes to the channel.
// Never import executable code from a candidate artifact on the signing host.
import {readFile,writeFile,mkdtemp,rm,stat} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {isDeepStrictEqual} from 'node:util'
import {join,dirname} from 'node:path'
import {fileURLToPath} from 'node:url'
import {execFileSync} from 'node:child_process'
import {digest} from './releases.mjs'
import {fingerprint,standardCatalog} from '../../release/compatibility/mac-dot-catalog.mjs'
import {catalog64} from '../../release/compatibility/mac-dot-renewal.mjs'
import {publisherConfig} from './publisher-config.mjs'
import {PUBLIC_KEY} from './public-feed.mjs'
import {vcmp,need,selectHistory,verifyPublished,verifyOSResults,verifyFeedHead} from '../../release/compatibility/dot-promotion-proof.mjs'
import {installedFixturePublicKeys} from '../../release/compatibility/dot-installed-fixtures.mjs'
const source= fileURLToPath(new URL('../../',import.meta.url))
const controlMarker='fixture-upgrade-control.json'
const modules=['dot-runtime/dot-v3-service.mjs','dot-runtime/editor/mcp-contract.js','mcp-contract.js','dot-runtime/dot-v3-store.mjs','dot-runtime/dot-v3-webhook.mjs']
export async function inspectPackagedCatalog(body){
 need(Buffer.isBuffer(body)&&body.length>0&&body.length<=24e6,'editor ASAR size')
 const asar=await import('@electron/asar'),{transform}=await import('esbuild')
 const dir=await mkdtemp(join(tmpdir(),'mogup-publisher-catalog-')),archive=join(dir,'candidate.asar')
 try{
  await writeFile(archive,body,{mode:0o600,flag:'wx'})
  need(!asar.listPackage(archive).includes('/'+controlMarker),'fixture controls must never be signed or promoted on a public channel')
  for(const name of modules){
   let path=''
   for(const segment of name.split('/')){
    path=path?path+'/'+segment:segment;const entry=asar.statFile(archive,path,false)
    need(entry&&entry.link===undefined&&!entry.unpacked,'catalog must be inside the signed ASAR')
   }
   const {code}=await transform(await readFile(join(source,name),'utf8'),{minify:true,target:'es2023'})
   need(asar.extractFile(archive,name,false).equals(Buffer.from(code)),'packaged catalog module differs from reviewed source: '+name)
  }
  const hash=fingerprint(await standardCatalog())
  need(hash===catalog64,'full tools/events fingerprint changed; incompatible with installed helper')
  return hash
 }finally{asar.uncache(archive);await rm(dir,{recursive:true,force:true})}
}
// Confirm independently, not by trusting a statement that two builds came from
// the same source. Control has identical packed files and executable flags;
// its only extra file is inert provenance data. Never execute/extract either.
export async function verifyControl(candidate,body,control,controlBody){
 need(control&&Object.keys(control).length===3&&typeof control.version==='string'&&/^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/.test(control.version)&&vcmp(candidate.version,control.version)<0&&control.size===controlBody.length&&control.size>0&&control.size<=24e6&&digest(controlBody)===control.sha256&&digest(body)===candidate.sha256&&candidate.sha256!==control.sha256,'bad forward control reference')
 const asar=await import('@electron/asar'),dir=await mkdtemp(join(tmpdir(),'mogup-control-proof-')),a=join(dir,'candidate.asar'),b=join(dir,'control.asar')
 function files(file){
  const paths=new Map()
  for(const name of asar.listPackage(file)){
   need(name[0]==='/'&&!name.includes('\\')&&name.slice(1).split('/').every(x=>x&&x!=='.'&&x!=='..')&&!paths.has(name),'ambiguous archive member')
   const entry=asar.statFile(file,name.slice(1),false);need(entry&&!entry.unpacked&&entry.link===undefined,'control must contain only packed directories and regular files')
   paths.set(name,entry)
  }
  return paths
 }
 try{
  await writeFile(a,body,{mode:0o600,flag:'wx'});await writeFile(b,controlBody,{mode:0o600,flag:'wx'})
  const x=files(a),y=files(b),marker='/'+controlMarker,tag=y.get(marker)
  need(!x.has(marker)&&tag&&!tag.files&&!tag.executable&&y.size===x.size+1,'control must add exactly its inert marker')
  const expected=JSON.stringify({schema:'mogup-fixture-control-v1',candidate:{version:candidate.version,sha256:candidate.sha256,size:candidate.size},version:control.version})
  need(asar.extractFile(b,controlMarker,false).equals(Buffer.from(expected)),'control provenance mismatch')
  for(const [name,old] of x){
   const current=y.get(name);need(current&&!!old.files===!!current.files&&!!old.executable===!!current.executable,'control structure differs')
   if(!old.files)need(old.size===current.size&&isDeepStrictEqual(old.integrity,current.integrity)&&asar.extractFile(a,name.slice(1),false).equals(asar.extractFile(b,name.slice(1),false)),'control content differs: '+name)
  }
 }finally{asar.uncache(a);asar.uncache(b);await rm(dir,{recursive:true,force:true})}
}
function gh(...args){return execFileSync('gh',args,{maxBuffer:30*1024*1024,timeout:120000,stdio:['ignore','pipe','pipe']})}
function publicHistory(repo){
 const pages=JSON.parse(gh('api','--paginate','--slurp','repos/'+repo+'/releases?per_page=100'))
 need(Array.isArray(pages)&&pages.every(Array.isArray),'invalid repository release history');return pages.flat()
}
function remote(repo,release,name){
 const a=release.assets?.filter(x=>x.name===name)
 need(a?.length===1&&Number.isSafeInteger(a[0].id)&&a[0].id>0&&a[0].size>0&&a[0].size<=(name.endsWith('.json')?16384:24e6),'invalid release asset')
 const b=gh('api','repos/'+repo+'/releases/assets/'+a[0].id,'--header','Accept: application/octet-stream')
 need(b.length===a[0].size&&(!a[0].digest||a[0].digest==='sha256:'+digest(b)),'published asset readback')
 return b
}
function predecessor(repo,release,pub){
 const name='editor-'+release.version+'.asar'
 return verifyPublished({release,pub,metadata:JSON.parse(remote(repo,release,name+'.json')),bytes:remote(repo,release,name)})
}
// Public versions released as installers only, without a signed package: {version,sha256,size} of
// editor-X.Y.Z.asar, the reference package with the same contents. An entry is added by a reviewed pull request after that release.
export const installerReleases=Object.freeze([
 Object.freeze({version:'0.3.0',sha256:'cef38b03f74df8c5bff9720d3dedfe5c09e727db1c49b0348ad42b679cfca340',size:16598323}),
 Object.freeze({version:'0.3.1',sha256:'249713ff5fdc854fd31f2f7975539db1253ac7540e0fd2f7f641dc4974aa6a72',size:18055195}),
 Object.freeze({version:'0.3.2',sha256:'f8b302a05522d0f2343479ee12534b13ad57262a6782aab9b75aa1f7c61ab483',size:18069733}),
])
// Has any published version but the one being checked a signed description?
const signedBefore=(history,version)=>history.some(x=>x?.draft===false&&(x.prerelease||x.tag_name!=='v'+version)&&(!Array.isArray(x.assets)||x.assets.some(a=>/\.asar\.json$/i.test(a?.name))))
// The first update of the public channel has no signed predecessor and no channel head to compare with.
// Only here the predecessor comes from the list above. After the first signed version this never applies again.
export async function firstBaseline({pub,history,version,readChannelHead,list=installerReleases}){
 need(pub===PUBLIC_KEY,'only the public channel may start from an installer release')
 const {baseline}=selectHistory(history,version)
 need(!signedBefore(history,version),'a signed public version exists already')
 const listed=list.filter(x=>x?.version===baseline.version),[{sha256,size}={}]=listed
 need(listed.length===1&&/^[0-9a-f]{64}$/.test(sha256)&&Number.isSafeInteger(size)&&size>0&&size<=24e6,'the last published version is not a listed installer release')
 need(baseline.assets.every(a=>a.name!=='editor-'+baseline.version+'.asar'||a.size===size&&a.digest==='sha256:'+sha256),'the published package is not the listed one')
 let head;try{head=await readChannelHead()}catch{}
 need(head?.status===404,'before its first signed version the public channel must answer 404')
 return {version:baseline.version,sha256,size}
}
async function receipt(path){
 try{need((await stat(path)).size<=150000,'oversize installed result');return JSON.parse(await readFile(path,'utf8'))}
 catch{throw Error('DOT_PROMOTION_HOLD: installed fixture receipt missing or unreadable')}
}
// Only canonical entry point for sign, release, mirror and editor-only promotion.
// No caller-supplied trust roots, history, clock, test results or skip flag.
export async function assertOrdinaryPromotion({editor,version,body,pub,readChannelHead,installers=null}){
 const catalog=await inspectPackagedCatalog(body)
 need(installedFixturePublicKeys.macos&&installedFixturePublicKeys.windows,'protected Mac/Windows installed runners must be enrolled before any stable release')
 const candidate={version,sha256:digest(body),size:body.length}
 const dir=join(dirname(editor),'installed-upgrade-results',candidate.sha256,installers?'installers':'editor-only')
 const receipts={macos:await receipt(join(dir,'macos.json')),windows:await receipt(join(dir,'windows.json'))}
 const traceHashes={}
 for(const os of ['macos','windows']){const name=join(dir,os+'.trace.jsonl'),s=await stat(name);need(s.isFile()&&s.size>0&&s.size<=8e6,'missing or oversized installed trace');traceHashes[os]=digest(await readFile(name))}
 const fixture=join(dirname(editor),'installed-upgrade-results',candidate.sha256,'control')
 const control=await receipt(join(fixture,'manifest.json'))
 const controlPath=join(fixture,'editor.control.asar')
 need((await stat(controlPath)).size<=24e6,'oversize control')
 await verifyControl(candidate,body,control,await readFile(controlPath))
 const {repository:repo}=publisherConfig(['repository'])
 const history=publicHistory(repo),{baseline,current}=selectHistory(history,version)
 const first=pub===PUBLIC_KEY&&!signedBefore(history,version)
 const chain=[first?await firstBaseline({pub,history,version,readChannelHead}):predecessor(repo,baseline,pub),candidate,control]
 if(current){const published=predecessor(repo,current,pub);need(published.sha256===candidate.sha256&&published.size===candidate.size,'published candidate collision')}
 if(!first){
  const head=await readChannelHead();need(head?.status===200,'signed ordinary updater head required')
  verifyFeedHead(await head.json(),pub,chain[0],candidate,!!current)
 }
 verifyOSResults({repo,roots:installedFixturePublicKeys,receipts,chain,catalog,installers,traceHashes})
 return candidate
}
