import test from 'node:test'
import assert from 'node:assert/strict'
import {generateKeyPairSync} from 'node:crypto'
import {mkdtemp,writeFile,symlink,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {parsePublicFeed,readPublicFeed,explicitFeedArgument} from './public-feed.mjs'
const {publicKey,privateKey}=generateKeyPairSync('ed25519')
const pub=publicKey.export({format:'der',type:'spki'}).toString('base64')
const good={url:'https://updates.fixture.invalid',channel:'stable',pub}
const raw=x=>JSON.stringify(x)
const parse=x=>parsePublicFeed(raw(x),{synthetic:true})
test('only explicit synthetic public manifest is available, canonical exactly three fields',()=>{
 assert.deepEqual(parse(good),good)
 assert.throws(()=>parsePublicFeed(raw(good)),/INVALID_PUBLIC/)
 assert.throws(()=>explicitFeedArgument([]),/INVALID_PUBLIC/)
 assert.throws(()=>explicitFeedArgument(['--public-feed=a.json','--public-feed=b.json']),/INVALID_PUBLIC/)
 assert.equal(explicitFeedArgument(['--public-feed=public.json']),'public.json')
})
test('reject private and unknown fields, duplicate or escaped key, credentials, arbitrary hosts, queries and private file URLs',()=>{
 for(const x of [{...good,path:'/synthetic/path'},{...good,token:'secret'},{...good,email:'private@example.invalid'},{...good,channel:'private_channel_opaque'},{...good,pub:privateKey.export({format:'der',type:'pkcs8'}).toString('base64')},...['https://unknown.invalid','https://127.0.0.1','https://updates.fixture.invalid/','https://user:pass@updates.fixture.invalid','https://updates.fixture.invalid?key=abc','http://updates.fixture.invalid','file:///synthetic/path','https://updates.fixture.invalid:444','https://updates.fixture.invalid#secret'].map(url=>({...good,url}))])assert.throws(()=>parse(x),/INVALID_PUBLIC/)
 assert.throws(()=>parsePublicFeed(raw(good).replace('{','{"channel":"stable",'),{synthetic:true}),/INVALID_PUBLIC/)
 assert.throws(()=>parsePublicFeed(raw(good).replace('"url"','"\\u0075rl"'),{synthetic:true}),/INVALID_PUBLIC/)
})
test('reject symlink and oversized file without reading substitute and preserve exact public values',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'public-feed-test-'))
 try{
  const real=join(dir,'real.json'),link=join(dir,'link.json'),large=join(dir,'large.json')
  await writeFile(real,raw(good));await symlink(real,link);await writeFile(large,'x'.repeat(3000))
  assert.deepEqual(await readPublicFeed(real,{synthetic:true}),good)
  await assert.rejects(()=>readPublicFeed(link,{synthetic:true}),/INVALID_PUBLIC/)
  await assert.rejects(()=>readPublicFeed(large,{synthetic:true}),/INVALID_PUBLIC/)
 }finally{await rm(dir,{recursive:true,force:true})}
})
