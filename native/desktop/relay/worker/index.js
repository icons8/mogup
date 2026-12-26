// No GitHub credentials or source requests. Signed editor and full installers in R2.
const publicKey='__MOGUP_PUBLIC_KEY__'
const channelHash='__MOGUP_CHANNEL_HASH__'
const hex = b => Array.from(new Uint8Array(b), n=>n.toString(16).padStart(2,'0')).join('')
const hash = async b => hex(await crypto.subtle.digest('SHA-256',b))
const decode = s => Uint8Array.from(atob(s), c=>c.charCodeAt(0))
const utf8 = new TextEncoder()
const reply = (status,body=null) => new Response(body,{status,headers:{'Cache-Control':'private, no-store','Content-Type':'application/octet-stream'}})
const key='stable-v1'
// Initial installation is by unlisted link. App updates keep the existing channel.
const downloads='__MOGUP_DOWNLOADS__'
const names=['Mogup-arm64.dmg','Mogup-Setup-x64.exe','Mogup-amd64.deb']
const manifestKey='installers-v1'
const partKey=id=>'installers-v1/'+id
async function installer(req,bucket,name){
  if(!names.includes(name)||!['GET','HEAD'].includes(req.method)) return reply(404)
  const current=await bucket.get(manifestKey)
  if(!current) return reply(404)
  const {version,files}=await current.json()
  if (!files[name]) return reply(404)
  const {parts,size,sha256}=files[name]
  const headers={'Content-Disposition':'attachment; filename="'+name+'"','Content-Type':'application/octet-stream',
    'Cache-Control':'private, no-store','X-Robots-Tag':'noindex, nofollow','X-Mogup-Version':version,'X-Mogup-SHA256':sha256}
  if(req.method==='HEAD')return new Response(null,{headers:{...headers,'Content-Length':String(size)}})
  let index=0
  const stream=new ReadableStream({
    async pull(controller){
      if(index===parts.length)return controller.close()
      const chunk=await bucket.get(partKey(parts[index++]))
      if(!chunk)throw Error('Missing installer part')
      controller.enqueue(new Uint8Array(await chunk.arrayBuffer()))
    }
  })
  return new Response(stream,{headers})
}
async function upload(req,bucket,id){
  if(req.method!=='POST'||!/^([a-f0-9]{64}|publish)$/.test(id))return reply(404)
  const size=Number(req.headers.get('content-length'))
  if(!size||size>(id==='publish'?16384:16*1024*1024))return reply(400)
  const pk=await crypto.subtle.importKey('spki',decode(publicKey),'Ed25519',false,['verify'])
  const signature=req.headers.get('x-mogup-signature')||''
  const digest=id==='publish'?req.headers.get('x-mogup-digest'):id
  if(!/^[A-Za-z0-9+/]{86}==$/.test(signature)||!await crypto.subtle.verify('Ed25519',pk,decode(signature),utf8.encode('mogup-install:'+id+':'+digest)))return reply(403)
  const bytes=await req.arrayBuffer()
  if(bytes.byteLength!==size||await hash(bytes)!==digest)return reply(400)
  if(id!=='publish'){
    await bucket.put(partKey(id),bytes)
    return reply(201)
  }
  const {version,files}=JSON.parse(new TextDecoder().decode(bytes))
  const old=await bucket.get(manifestKey)
  const previous=old && await old.json()
  const rank=v=>v.split('.').map(n=>n.padStart(6,'0')).join('')
  if(!/^\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(version)||!files)return reply(400)
  if(previous && rank(previous.version)>=rank(version))return reply(409)
  for(const name of names){
    const file=files[name]
    if(!file?.parts?.length||!file.parts.every(p=>/^[a-f0-9]{64}$/.test(p)))return reply(400)
    const parts=await Promise.all(file.parts.map(p=>bucket.head(partKey(p))))
    if(parts.some(p=>!p)||parts.reduce((n,p)=>n+p.size,0)!==file.size)return reply(400)
  }
  // The previous release may predate a platform. Keep its files for ongoing downloads.
  const prior=previous?names.flatMap(n=>previous.files[n]?.parts || []):[]
  const saved=await bucket.put(manifestKey,JSON.stringify({version,files,prior}),
    {onlyIf:old?{etagMatches:old.etag}:{etagDoesNotMatch:'*'}})
  if(!saved)return reply(409)
  const keep=new Set([...prior,...names.flatMap(n=>files[n].parts)])
  const obsolete=(previous?.prior||[]).filter(p=>!keep.has(p))
  if(obsolete.length)await bucket.delete(obsolete.map(partKey))
  return reply(201)
}

export default {
  async fetch(req,{BUCKET}) {
    const path=new URL(req.url).pathname
    if(path.startsWith(downloads))return installer(req,BUCKET,path.slice(downloads.length))
    if (!path.startsWith('/v1/') || await hash(utf8.encode(req.headers.get('x-mogup-channel')||''))!==channelHash) return reply(404)
    if(path.startsWith('/v1/install/'))return upload(req,BUCKET,path.slice('/v1/install/'.length))
    if (req.method==='GET') {
      if (path==='/v1/latest') {
        const latest=await BUCKET.head(key)
        return latest ? reply(200,latest.customMetadata.manifest) : reply(204)
      }
      const current=await BUCKET.get(key)
      if (!current || path!=='/v1/'+current.customMetadata.version) return reply(404)
      return reply(200,current.body)
    }
    if (path!=='/v1/latest' || req.method!=='POST') return reply(404)
    let meta
    try {
      const {version,size,sha256,signature}=JSON.parse(req.headers.get('x-mogup-release'))
      if (!/^\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(version) || !Number.isInteger(size) || size<1 || size>24000000 ||
          !/^[a-f0-9]{64}$/.test(sha256) || Number(req.headers.get('content-length'))!==size) return reply(400)
      const pk=await crypto.subtle.importKey('spki',decode(publicKey),'Ed25519',false,['verify'])
      const valid=await crypto.subtle.verify('Ed25519',pk,decode(signature),utf8.encode(['mogup-v1',version,size,sha256].join(':')))
      if(!valid) return reply(403)
      meta={version,size,sha256,signature}
    } catch { return reply(400) }
    const old=await BUCKET.head(key)
    const rank=v=>v.split('.').map(n=>n.padStart(6,'0')).join('')
    if(old && rank(old.customMetadata.version)>=rank(meta.version)) return reply(409)
    const bytes=await req.arrayBuffer()
    if(bytes.byteLength!==meta.size || await hash(bytes)!==meta.sha256) return reply(400)
    const saved=await BUCKET.put(key,bytes,{onlyIf:old?{etagMatches:old.etag}:{etagDoesNotMatch:'*'},
      customMetadata:{version:meta.version,manifest:JSON.stringify(meta)}})
    return reply(saved?201:409)
  },
}
