import assert from 'node:assert/strict'
import { once } from 'node:events'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { studioServer } from './server.mjs'

test('artwork comes back after the browser blanked its canvas', async () => {
  const asked=[], drawn=[], on={}
  const context=new Proxy({},{get:(_,name)=>(...a)=>{ if(name==='drawImage') drawn.push(a[0]) }})
  const canvas={getContext:(...a)=>{ asked.push(a); return context },addEventListener:(name,f)=>{ on[name]=f },toBlob:done=>done('png')}
  const {artworkDraft,keepArtwork}=Function('document','createImageBitmap',readFileSync(new URL('./artwork.js',import.meta.url),'utf8')+'\nreturn {artworkDraft,keepArtwork}')(
    {createElement:()=>canvas,addEventListener() {}},async png=>'picture of '+png)
  // The first getContext decides where the canvas lives.
  assert.deepEqual(asked[0],['2d',{willReadFrequently:true}])
  let shown=0
  artworkDraft.refresh=()=>{ shown++ }
  keepArtwork()
  await on.contextrestored()
  assert.deepEqual(drawn,['picture of png'])
  assert.equal(shown,1)
})

test('artwork requests use a flat artwork prompt and validate input', async t => {
  const calls=[]
  const server=studioServer({}, fetch, async (...args)=>{ calls.push(args); return Buffer.from('fake png') }, {state:'ready'}).listen(0,'127.0.0.1')
  t.after(()=>server.close())
  await once(server,'listening')
  const origin='http://127.0.0.1:'+server.address().port
  const post=body=>fetch(origin+'/artwork',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify(body)})
  assert.equal((await post({idea:''})).status,400)
  assert.equal((await post({idea:'flowers',preset:'minimal',sender:'invalid'})).status,400)
  const response=await post({idea:'orange flowers',preset:'abstract'})
  assert.equal(response.status,200)
  assert.equal(response.headers.get('content-type'),'image/png')
  assert.equal(calls.length,1)
  assert.match(calls[0][0],/standalone flat graphic artwork/)
  assert.match(calls[0][0],/No product, mockup, photography/)
  assert.match(calls[0][0],/orange flowers/)
  assert.match(calls[0][0],/Style: abstract/)
  assert.equal(calls[0][1],true)
  assert.deepEqual(calls[0][2],[])
  assert.equal(calls[0][3],'low')
})
