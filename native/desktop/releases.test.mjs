import test from 'node:test'
import assert from 'node:assert/strict'
import {generateKeyPairSync,sign} from 'node:crypto'
import {mkdtemp,rm,writeFile,readdir} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {updates,available,message,digest} from './releases.mjs'

const {privateKey,publicKey}=generateKeyPairSync('ed25519')
const pub=publicKey.export({type:'spki',format:'der'}).toString('base64')
const bytes=Buffer.from('signed editor')
function manifest(version){
  const m={version,size:bytes.length,sha256:digest(bytes)}
  return {...m,signature:sign(null,message(m),privateKey).toString('base64')}
}
async function fixture(t){
  const dir=await mkdtemp(join(tmpdir(),'mogup-test-'))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  const load=(meta,body=bytes)=>updates({dir,version:'0.2.0',feed:{pub,url:'https://example.org',channel:'local'},restart:async()=>false,
    request:async(url,options)=>{
      assert.equal(options.redirect,'error')
      assert.equal(options.headers['x-mogup-channel'],'local')
      return url.endsWith('/latest')?Response.json(meta):new Response(body)
    }})
  return {dir,load,boot:()=>available(dir,'0.2.0',pub)}
}
test('signed editor update, busy restart guard and first boot rollback',async t=>{
  const {load,boot}=await fixture(t)
  const client=load(manifest('0.2.9'))
  assert.equal((await client.install()).status,'error')
  assert.deepEqual(await client.check(),{status:'ready',latest:'0.2.9'})
  assert.equal((await client.install()).status,'busy')
  const one=await boot()
  assert.equal(one.trial,true)
  await one.accept()
  await load(manifest('0.2.10')).check()
  assert.equal((await boot()).version,'0.2.10')
  assert.equal((await boot()).version,'0.2.9')
  assert.equal((await load(manifest('0.2.10')).check()).status,'error')
})
test('reject tampering before staging and reverify after download',async t=>{
  const {dir,load,boot}=await fixture(t)
  const m=manifest('0.2.1')
  for(const result of [load({...m,version:'9.0.0'}),load({...m,version:'../../x'}),load(m,bytes.subarray(1)),load(m,Buffer.alloc(m.size)),load(m,Buffer.alloc(m.size+1))]) {
    assert.equal((await result.check()).status,'error')
  }
  assert.equal((await load(manifest('0.1.99')).check()).status,'current')
  assert.deepEqual(await readdir(dir),[])
  await load(m).check()
  await writeFile(join(dir,'0.2.1.asar'),Buffer.alloc(m.size))
  assert.equal(await boot(),undefined)
})
test('a damaged accepted version requires repair, never silent downgrade',async t=>{
  const {load,boot,dir}=await fixture(t)
  for(const v of ['0.2.1','0.2.3']) {
    await load(manifest(v)).check()
    await (await boot()).accept()
  }
  await rm(join(dir,'0.2.3.json'))
  assert.deepEqual(await boot(),{repair:'0.2.3'})
  assert.equal((await load(manifest('0.2.2')).check()).status,'error')
  assert.equal((await load(manifest('0.2.3')).check()).status,'ready')
  assert.equal((await boot()).version,'0.2.3')
})
test('check finds a signed local update offline without starting a trial',async t=>{
  const {dir,load,boot}=await fixture(t)
  await load(manifest('0.2.5')).check()
  assert.deepEqual(await load(manifest('0.2.2')).check(),{status:'ready',latest:'0.2.5'})
  const offline=()=>updates({dir,version:'0.2.4',feed:{pub},request:async()=>{throw new Error('offline')}})
  assert.deepEqual(await offline().check(),{status:'ready',latest:'0.2.5'})
  assert.deepEqual((await readdir(dir)).sort(),['0.2.5.asar','0.2.5.json'])
  assert.equal((await boot()).trial,true)
  assert.equal((await offline().check()).status,'offline')
})
