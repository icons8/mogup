import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,writeFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {generateKeyPairSync} from 'node:crypto'
import {digest} from './releases.mjs'
import {publishInstallers,names} from './install-feed.mjs'
import {relayWorker} from './relay/scripts/build.mjs'
const downloads='/get/'+'0'.repeat(32)+'/'

test('only complete signed releases become available, including multi-part downloads',async t=>{
  const dir=await mkdtemp(tmpdir()+'/mogup-test-')
  t.after(()=>rm(dir,{recursive:true,force:true}))
  const {privateKey:key,publicKey}=generateKeyPairSync('ed25519')
  const feed={url:'https://example.org',channel:'fixture'}
  const code=await relayWorker({config:{downloads},feed:{...feed,pub:publicKey.export({format:'der',type:'spki'}).toString('base64')}})
  const worker=(await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'))).default
  const db=new Map()
  const BUCKET={put(k,b){db.set(k,b);return true},get(k){const b=db.get(k);return b&&new Response(b)},head(k){const b=db.get(k);return b&&{size:b.byteLength}},delete(keys){keys.forEach(k=>db.delete(k))}}
  const request=(url,options={})=>{
    const req=new Request(url,options)
    if(options.body)req.headers.set('content-length',options.body.length)
    return worker.fetch(req,{BUCKET})
  }
  const options={version:'1.0.0',feed,downloads,key,request,dir}
  await assert.rejects(publishInstallers({...options,downloads:undefined}),/not configured/)
  await writeFile(dir+'/'+names[0],Buffer.alloc(16*1024*1024+20,99))
  await assert.rejects(publishInstallers(options),/ENOENT/)
  const url=feed.url+downloads+names[0]
  assert.equal((await request(url)).status,404)
  await writeFile(dir+'/'+names[1],'windows')
  await assert.rejects(publishInstallers(options),/ENOENT/)
  assert.equal((await request(url)).status,404)
  await writeFile(dir+'/'+names[2],'linux')
  await assert.rejects(publishInstallers({...options,key:generateKeyPairSync('ed25519').privateKey}),/403/)
  // Existing installations were published before the Linux package was available.
  const old = {version:'0.9.8',files:{[names[0]]:{parts:['mac']},[names[1]]:{parts:['win']}}}
  db.set('installers-v1', JSON.stringify(old))
  assert.equal((await request(feed.url+downloads+names[2])).status,404)
  await publishInstallers(options)
  assert.deepEqual(JSON.parse(db.get('installers-v1')).prior,['mac','win'])
  assert.equal((await request(feed.url+downloads+'probe.exe')).status,404)
  await assert.rejects(publishInstallers({...options,version:'0.9.9'}),/Wrong download/)
  assert.equal((await request(url,{method:'HEAD'})).headers.get('x-mogup-version'),'1.0.0')
})
