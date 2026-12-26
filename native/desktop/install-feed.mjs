import {readFile} from 'node:fs/promises'
import {sign} from 'node:crypto'
import {digest} from './releases.mjs'

export const names=['Mogup-arm64.dmg','Mogup-Setup-x64.exe','Mogup-amd64.deb']
const chunk=16*1024*1024

export async function publishInstallers({version,feed,downloads,key,dir='dist',request=fetch,expectedHashes=null,beforeActivate=null}){
  if(typeof downloads!=='string'||!/^\/get\/[a-f0-9]{32}\/$/.test(downloads))throw Error('Installer download path is not configured')
  async function send(id,body){
    const sha=digest(body)
    const signature=sign(null,Buffer.from('mogup-install:'+id+':'+sha),key).toString('base64')
    const headers={'x-mogup-channel':feed.channel,'x-mogup-digest':sha,'x-mogup-signature':signature}
    const response=await request(feed.url+'/v1/install/'+id,{method:'POST',headers,body,redirect:'error',signal:AbortSignal.timeout(180000)})
    if(response.status!==201 && !(id==='publish'&&response.status===409))throw Error('Installer upload HTTP '+response.status)
  }
  const files={}
  for(const name of names){
    const bytes=await readFile(dir+'/'+name)
    if(expectedHashes&&digest(bytes)!==expectedHashes[name])throw Error('Installer changed after preflight')
    const parts=[]
    for(let pos=0;pos<bytes.length;pos+=chunk){
      const part=bytes.subarray(pos,pos+chunk)
      parts.push(digest(part))
      await send(parts.at(-1),part)
    }
    files[name]={size:bytes.length,sha256:digest(bytes),parts}
  }
  if(beforeActivate)await beforeActivate()
  await send('publish',Buffer.from(JSON.stringify({version,files})))
  for(const name of names){
    const res=await request(feed.url+downloads+name,{redirect:'error',signal:AbortSignal.timeout(240000)})
    if(res.status!==200||res.headers.get('x-mogup-version')!==version||digest(Buffer.from(await res.arrayBuffer()))!==files[name].sha256)throw Error('Wrong download for '+name)
    console.log('Verified',name,version)
  }
}
