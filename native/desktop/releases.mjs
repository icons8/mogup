import { createHash, verify } from 'node:crypto'
import { createRequire } from 'node:module'
import { join } from 'node:path'

// Electron treats a .asar path as a directory. Verify the raw bytes before importing it.
const fs=createRequire(import.meta.url)(process.versions.electron ? 'original-fs' : 'node:fs').promises
const valid=v=>typeof v==='string' && /^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/.test(v)
export const compare=(a,b)=>a.localeCompare(b,'en',{numeric:true})
// A package above this size is refused by every installed app. Do not raise it: build.mjs stops first.
export const PACKAGE_LIMIT=24000000
// The public channel. GitHub Pages holds only the signed description /v1/latest,
// the package is an asset of the GitHub release. Its address is built from the verified version.
export const PUBLIC_URL='https://icons8.github.io/mogup'
export const RELEASES='https://github.com/icons8/mogup/releases'
const LATEST_RELEASE='https://api.github.com/repos/icons8/mogup/releases/latest'
// GitHub serves release assets from a subdomain of this domain and may change which one.
// Other people's files live there too: the signature, digest and size decide what is accepted.
const ASSET_DOMAIN='.githubusercontent.com'
export const packageName=version=>'editor-'+version+'.asar'
export const packageURL=(feed,version)=>feed.url===PUBLIC_URL
  ? RELEASES+'/download/v'+version+'/'+packageName(version) : feed.url+'/v1/'+version
// Only the build's own feed.json tells the channel. Without one, or with an incomplete one, it is not private.
export const privateChannel=feed=>['url','channel','pub'].every(k=>typeof feed?.[k]==='string' && !!feed[k]) &&
  feed.url.startsWith('https://') && feed.url!==PUBLIC_URL
// Accepted packages of the two channels stay apart. A package signed with another key, or a higher
// number from the other channel, would otherwise stop the app at launch.
export const packageFolder=feed=>feed?.url===PUBLIC_URL ? 'editor-public' : 'editor-v1'
// Public versions start here and private builds stay below, so a number is never used twice.
export const FIRST_PUBLIC='0.3.0'
export const channelNumber=(feed,version)=>valid(version) && (compare(version,FIRST_PUBLIC)>=0)===(feed.url===PUBLIC_URL)
// The public app and a private one stand on the same computer and may be open together. Projects belong to
// the profile and the port, so after a release neither may change. A build without a channel counts as private.
// 28174 is below 32768: from there up a system lends ports to any program's outgoing connections.
export const program=feed=>feed?.url===PUBLIC_URL
  ? {profile:'Mogup Public',port:28174,bundleId:'studio.mogup.public'}
  : {profile:null,port:49173,bundleId:'studio.mogup.editor'}
export const channelId=({url,channel,pub})=>digest(JSON.stringify([url,channel,pub]))
export const digest=bytes=>createHash('sha256').update(bytes).digest('hex')
export const message=({version,size,sha256})=>Buffer.from(['mogup-v1',version,size,sha256].join(':'))
export function authentic(meta,pub) {
  return valid(meta?.version) && Number.isInteger(meta.size) && meta.size>0 && meta.size<=PACKAGE_LIMIT &&
    typeof meta.sha256==='string' && /^[a-f0-9]{64}$/.test(meta.sha256) && typeof meta.signature==='string' &&
    verify(null,message(meta),{key:Buffer.from(pub,'base64'),type:'spki',format:'der'},Buffer.from(meta.signature,'base64'))
}
const WRITABLE=2 // fs.constants.W_OK
const accepted = names => names.filter(n=>n.endsWith('.ok')).map(n=>n.slice(0,-3)).filter(valid).sort(compare).at(-1)
// A version with .ok has opened. One with .trial was started and did not open: it is never started again.
// With `twice` a new version has two launches, because a power cut, a program closed too early or an antivirus
// holding a file is not the fault of the package: .first marks the first launch, .trial the second.
export async function available(dir,base,pub,{probe=false,twice=false}={}) {
  const names=await fs.readdir(dir).catch(e=>{if(e.code==='ENOENT')return [];throw e})
  const floor=accepted(names)
  const versions=names.filter(n=>n.endsWith('.json')).map(n=>n.slice(0,-5))
    .filter(v=>valid(v) && compare(v,base)>0).sort((a,b)=>compare(b,a))
  for (const v of versions) {
    const file=join(dir,v+'.asar'), marker=join(dir,v+(twice && !names.includes(v+'.first')?'.first':'.trial'))
    if(names.includes(v+'.trial') || (floor && compare(v,floor)<0)) continue
    try {
      const m=JSON.parse(await fs.readFile(join(dir,v+'.json'),'utf8'))
      if(m.version!==v || !authentic(m,pub) || (await fs.stat(file)).size!==m.size ||
         digest(await fs.readFile(file))!==m.sha256) continue
      const tested=names.includes(v+'.ok')
      // Without a mark a new version is not started, so in a folder closed for writing it is not ready either.
      if(probe) { await fs.access(dir,WRITABLE); return {version:v} }
      if (!tested) await fs.writeFile(marker,'',{flag:'wx'})
      return {version:v,file,trial:!tested,retry:()=>fs.unlink(marker).catch(()=>{}),accept:async()=>{
        // An antivirus may hold the mark for a moment. The person already works in this editor, so a mark
        // that cannot be written is not an error and must not close it.
        for(let left=5;!tested;left--) {
          try { await fs.rename(marker,join(dir,v+'.ok')); break }
          catch { if(!left) return; await new Promise(resolve=>setTimeout(resolve,200)) }
        }
        await fs.unlink(join(dir,v+'.first')).catch(()=>{})
        for(const old of versions.slice(versions.indexOf(v)+2)) {
          for(const ext of ['asar','json','ok','first','trial']) await fs.unlink(join(dir,old+'.'+ext)).catch(()=>{})
        }
      }}
    } catch { /* Incomplete trial. Only previously accepted or newer builds may run. */ }
  }
  if(floor && compare(floor,base)>0) return {repair:floor}
}

function assetLocation(location) {
  let u; try { u=new URL(location) } catch { return false }
  return u.protocol==='https:' && u.hostname.endsWith(ASSET_DOMAIN) && !u.port && !u.username && !u.password
}
// A GitHub release asset answers with one redirect to ASSET_DOMAIN. net.fetch does not show where
// a redirect leads, so net.request checks the address before anything is sent there.
// No cookies and no channel header: neither host needs them.
function assetRequest(net,url,signal) {
  if(typeof net.request!=='function') throw Error('SYSTEM_UPDATE_TRANSPORT_UNAVAILABLE')
  return new Promise((resolve,reject)=>{
    signal?.throwIfAborted()
    const request=net.request({method:'GET',url,redirect:'manual',credentials:'omit',useSessionCookies:false,cache:'no-store'})
    let redirects=0, body
    const stop=error=>{ reject(error); body?.destroy?.(error); request.abort() }
    signal?.addEventListener('abort',()=>stop(signal.reason),{once:true})
    request.on('redirect',(status,method,location)=>{
      if(redirects++ || method!=='GET' || !assetLocation(location)) return stop(Error('UPDATE_REDIRECT_REFUSED'))
      request.followRedirect()
    })
    request.on('error',stop)
    request.on('response',response=>{
      body=response
      resolve({status:response.statusCode,body:(async function*(){
        try { yield* response } finally { request.abort() }
      })()})
    })
    request.end()
  })
}

// Electron net.fetch uses Chromium's default (system-aware) network stack.
// Confine private channel header to the exact embedded feed base and allowed
// paths. No credentials/cookies, redirects, proxy changes or Node fallback.
export function systemUpdateRequest(net,feed) {
  if(typeof net?.fetch!=='function') throw Error('SYSTEM_UPDATE_TRANSPORT_UNAVAILABLE')
  const base=new URL(feed.url)
  if(base.protocol!=='https:'||base.username||base.password||base.search||base.hash||base.port||feed.url.endsWith('/'))throw Error('UPDATE_FEED_INVALID')
  const pages=feed.url===PUBLIC_URL
  return async (url,options={})=>{
    if(pages && url.startsWith(RELEASES+'/')) {
      const version=url.slice((RELEASES+'/download/v').length).split('/')[0]
      if(!valid(version) || url!==packageURL(feed,version)) throw Error('UPDATE_ROUTE_REFUSED')
      if(Object.keys(options.headers||{}).length) throw Error('UPDATE_HEADER_REFUSED')
      return assetRequest(net,url,options.signal)
    }
    const target=new URL(url)
    const prefix=feed.url+'/v1/'
    if(!url.startsWith(prefix)||target.origin!==base.origin||target.username||target.password||target.search||target.hash)throw Error('UPDATE_ROUTE_REFUSED')
    const item=url.slice(prefix.length)
    if(item!=='latest'&&(pages||!valid(item)))throw Error('UPDATE_ROUTE_REFUSED')
    const headers=options.headers
    if(!headers||Object.keys(headers).length!==1||headers['x-mogup-channel']!==feed.channel)throw Error('UPDATE_HEADER_REFUSED')
    const response=await net.fetch(url,{method:'GET',headers,signal:options.signal,redirect:'error',credentials:'omit',cache:'no-store',bypassCustomProtocolHandlers:true})
    // Electron may enforce redirect itself; also refuse mismatching final origin.
    if(response.redirected||(response.status>=300&&response.status<400)||response.url&&response.url!==target.href)throw Error('UPDATE_REDIRECT_REFUSED')
    return response
  }
}

// For a build without a channel, and for a channel that has nothing newer.
// It asks GitHub only for the number of the latest release;
// downloading and installing stay with the user. Any failure is silent.
export function releaseNotice({version,request}) {
  let status={status:'manual'},pending
  async function look() {
    const response=await request(LATEST_RELEASE,{headers:{Accept:'application/vnd.github+json'},
      redirect:'error',credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(15000)})
    if(response.status!==200) return
    const latest=(await response.json())?.tag_name?.replace(/^v/,'')
    if(valid(latest) && compare(latest,version)>0) status={status:'release',latest}
  }
  return {
    state:()=>status,
    check:()=>pending??=look().catch(()=>{}).then(()=>{pending=null;return status}),
    install:async()=>({status:'error'}),
  }
}

export function updates({dir,version,feed,request=fetch,restart,notice,wait=15000,stall=60000,signal}) {
  let status={status:'idle'},pending
  const get=(url,limit)=>request(url,{
    headers:url.startsWith(feed.url+'/v1/')?{'x-mogup-channel':feed.channel}:{},
    redirect:'error',signal:signal?AbortSignal.any([signal,limit]):limit,cache:'no-store',
  })
  async function download() {
    const local=await available(dir,version,feed.pub,{probe:true})
    const ready=local?.version && {status:'ready',latest:local.version}
    let info
    try { info=await get(feed.url+'/v1/latest',AbortSignal.timeout(wait)) } catch(e) { if(ready) return ready; throw e }
    // GitHub Pages answers 404 until the first update is published.
    if (info.status===204 || info.status===404 && feed.url===PUBLIC_URL) return ready || {status:'empty'}
    if (info.status!==200) return ready || {status:'unavailable'}
    const meta=await info.json()
    if(!authentic(meta,feed.pub)) return {status:'error'}
    const latest=meta.version
    if(ready && compare(latest,local.version)<=0) return ready
    if(compare(latest,version)<=0) return {status:'current'}
    await fs.mkdir(dir,{recursive:true,mode:0o700})
    await fs.access(dir,WRITABLE)
    const floor=accepted(await fs.readdir(dir))
    if(floor && compare(latest,floor)<0) return {status:'error'}
    if(await fs.stat(join(dir,latest+'.trial')).then(()=>true,()=>false)) return {status:'error'}
    status={status:'downloading',latest,percent:0}
    // A slow connection may take its time: only a download that stands still for `stall` or runs for an hour is stopped.
    const still=new AbortController(), stop=()=>still.abort(new DOMException('The download stopped','TimeoutError'))
    let timer=setTimeout(stop,stall), received=0
    const bytes=Buffer.alloc(meta.size)
    try {
      const response=await get(packageURL(feed,latest),AbortSignal.any([still.signal,AbortSignal.timeout(3600000)]))
      if(response.status!==200) return {status:'unavailable'}
      for await(const chunk of response.body) {
        if(received+chunk.length>meta.size) return {status:'error'}
        bytes.set(chunk,received)
        received+=chunk.length
        status.percent=Math.floor(received*100/meta.size)
        clearTimeout(timer); timer=setTimeout(stop,stall)
      }
    } finally { clearTimeout(timer) }
    if(received!==meta.size || digest(bytes)!==meta.sha256) return {status:'error'}
    const base=join(dir,latest)
    for(const [ext,data] of [['asar',bytes],['json',JSON.stringify(meta)]]) {
      const file=base+'.'+ext
      await fs.writeFile(file+'.part',data,{mode:0o600})
      await fs.rename(file+'.part',file)
    }
    return {status:'ready',latest}
  }
  // The channel has nothing newer or does not answer: a newer installer on GitHub is still worth a link.
  // A refused signature, digest or size stays an error, and so does a version that did not open or could not be saved.
  // With an error only the number of the latest release is added: Settings then shows the link, whose address is fixed there.
  async function orNotice(result) {
    if(!notice || !['empty','current','unavailable','offline','error'].includes(result.status)) return result
    const found=await notice.check()
    return found.status!=='release' ? result : result.status==='error' ? {...result,latest:found.latest} : found
  }
  return {
    state:()=>status,
    check() {
      if(status.status==='ready') return status
      if(!pending) {
        status={status:'checking'}
        // A timeout is no answer, like a lost connection. Its code is a number.
        pending=download().catch(e=>({status:typeof e.code==='string'?'error':'offline'})).then(orNotice).then(s=>status=s).finally(()=>{pending=null})
      }
      return pending
    },
    async install() {
      if(status.status!=='ready') return {status:'error'}
      return {status:await restart()?'restarting':'busy'}
    }
  }
}
