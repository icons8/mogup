import test from 'node:test'
import assert from 'node:assert/strict'
import {systemUpdateRequest,updates,digest,message} from './releases.mjs'
import {generateKeyPairSync,sign} from 'node:crypto'
import {mkdtemp,rm,realpath} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
const feed={url:'https://updates.example.invalid',channel:'synthetic',pub:'not-valid-in-this-test'}
const req={headers:{'x-mogup-channel':'synthetic'},signal:AbortSignal.timeout(1000)}
test('Chromium adapter invokes only explicit system stack, no cookies/redirect/custom protocol or fallback',async()=>{
 const calls=[];const net={fetch:async(...args)=>{calls.push(args);return new Response('{}',{status:200})}}
 const request=systemUpdateRequest(net,feed)
 await request(feed.url+'/v1/latest',req)
 assert.equal(calls.length,1)
 assert.deepEqual(calls[0][1],{method:'GET',headers:req.headers,signal:req.signal,redirect:'error',credentials:'omit',cache:'no-store',bypassCustomProtocolHandlers:true})
 for(const url of [feed.url+'/v1/../other',feed.url+'/v1/latest?foo=bar','https://evil.example/v1/latest',feed.url+'/v1/latest#where',feed.url+'/v1/0.02.45','file:///secret']){
  await assert.rejects(request(url,req))
 }
 await assert.rejects(request(feed.url+'/v1/latest',{...req,headers:{...req.headers,Authorization:'bad'}}))
 assert.equal(calls.length,1)
})
test('redirect response, mismatched final URL and unavailable Electron denied',async()=>{
 const u=feed.url+'/v1/latest'
 assert.throws(()=>systemUpdateRequest({},feed))
 for(const response of [{status:302},{status:200,redirected:true},{status:200,url:'https://external.example'}]){
  const request=systemUpdateRequest({fetch:async()=>response},feed)
  await assert.rejects(request(u,req))
 }
})
test('system transport signed download verification and offline/invalid digest classification',async t=>{
 const dir=await realpath(await mkdtemp(join(tmpdir(),'mogup-net-update-test-')));t.after(()=>rm(dir,{force:true,recursive:true}))
 const {publicKey,privateKey}=generateKeyPairSync('ed25519')
 const f={...feed,pub:publicKey.export({type:'spki',format:'der'}).toString('base64')}
 const body=Buffer.from('synthetic release')
 const meta={version:'0.2.45',size:body.length,sha256:digest(body)}
 meta.signature=sign(null,message(meta),privateKey).toString('base64')
 let variant='bad';const net={fetch:async (url)=>{if(variant==='offline')throw Error('offline');return url.endsWith('/latest')?new Response(JSON.stringify(meta)):new Response(variant==='bad'?Buffer.alloc(body.length,1):body)}}
 const make=()=>updates({dir,version:'0.2.42',feed:f,request:systemUpdateRequest(net,f),restart:async()=>true})
 assert.deepEqual(await make().check(),{status:'error'})
 variant='offline';assert.deepEqual(await make().check(),{status:'offline'})
 variant='good';assert.deepEqual(await make().check(),{status:'ready',latest:'0.2.45'})
})
