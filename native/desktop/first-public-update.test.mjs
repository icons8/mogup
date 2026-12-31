import test from 'node:test'
import assert from 'node:assert/strict'
import {firstBaseline,installerReleases} from './dot-promotion-gate.mjs'
import {PUBLIC_KEY} from './public-feed.mjs'

const sha='a'.repeat(64),other='b'.repeat(64),record={version:'0.3.0',sha256:sha,size:15000000}
const release=(version,names=['Mogup-arm64.dmg','Mogup-Setup-x64.exe','Mogup-amd64.deb'],rest={})=>({tag_name:'v'+version,
  published_at:'2026-12-26T18:00:00Z',draft:false,prerelease:false,assets:names.map(name=>({name})),...rest})
const signed=version=>release(version,['editor-'+version+'.asar','editor-'+version+'.asar.json'])
const packed=(digest,size)=>release('0.3.0',[],{assets:[{name:'editor-0.3.0.asar',digest:'sha256:'+digest,size}]})
const first=(over={})=>firstBaseline({pub:PUBLIC_KEY,history:[release('0.3.0')],version:'0.4.0',list:[record],readChannelHead:async()=>({status:404}),...over})

test('the first public update starts from the listed installer release',async()=>{
  assert.deepEqual(await first(),record)
  // The files of the new version wait in a draft, with a description if an earlier run got that far.
  assert.deepEqual(await first({history:[{...signed('0.4.0'),draft:true,published_at:null},release('0.3.0')]}),record)
  assert.deepEqual(await first({history:[packed(sha,record.size)]}),record)
  // release.yml checks once more after it published the new version and before the channel shows it.
  assert.deepEqual(await first({history:[signed('0.4.0'),release('0.3.0')]}),record)
  // A second release of installers only may come before the first update.
  const next={version:'0.4.0',sha256:other,size:5}
  assert.deepEqual(await first({version:'0.5.0',history:[release('0.4.0'),release('0.3.0')],list:[record,next]}),next)
})

test('only 0.3.0, 0.3.1 and 0.3.2 are listed, and the rule lets nothing else through',async()=>{
  assert.deepEqual(installerReleases,[
    {version:'0.3.0',sha256:'cef38b03f74df8c5bff9720d3dedfe5c09e727db1c49b0348ad42b679cfca340',size:16598323},
    {version:'0.3.1',sha256:'249713ff5fdc854fd31f2f7975539db1253ac7540e0fd2f7f641dc4974aa6a72',size:18055195},
    {version:'0.3.2',sha256:'f8b302a05522d0f2343479ee12534b13ad57262a6782aab9b75aa1f7c61ab483',size:18069733}])
  assert(Object.isFrozen(installerReleases) && installerReleases.every(Object.isFrozen))
  assert.deepEqual(await first({list:undefined}),installerReleases[0])
  assert.deepEqual(await first({history:[release('0.3.1'),release('0.3.0')],list:undefined}),installerReleases[1])
  assert.deepEqual(await first({history:[release('0.3.2'),release('0.3.1'),release('0.3.0')],list:undefined}),installerReleases[2])
  // Another release of installers only has to be listed after it, before an update can start from it.
  await assert.rejects(first({version:'0.3.4',history:[release('0.3.3'),release('0.3.2'),release('0.3.1'),release('0.3.0')],list:undefined}),/DOT_PROMOTION_HOLD/)
})

const refused={
  'the list is empty':{list:[]},
  'the version is not listed':{list:[{...record,version:'0.2.0'}]},
  'the version is listed twice':{list:[record,{...record,sha256:other}]},
  'the SHA-256 is not one':{list:[{...record,sha256:'A'.repeat(64)}]},
  'the size is not one':{list:[{...record,size:0}]},
  'the release holds a package with another SHA-256':{history:[packed(other,record.size)]},
  'the release holds a package of another size':{history:[packed(sha,record.size+1)]},
  'the listed version is not the last published one':{version:'0.5.0',history:[release('0.4.0'),release('0.3.0')]},
  'the channel shows the new version already':{history:[signed('0.4.0'),release('0.3.0')],readChannelHead:async()=>({status:200})},
  'a newer version is published':{history:[release('0.5.0'),release('0.3.0')]},
  'the last release has a signed description':{history:[signed('0.3.0')]},
  'an earlier release has a signed description':{history:[release('0.3.0'),signed('0.2.0')]},
  'a published trial release has a signed description':{history:[release('0.3.0'),{...signed('0.4.0'),prerelease:true}]},
  'GitHub did not say what a release holds':{history:[{...release('0.3.0'),assets:undefined}]},
  'nothing is published':{history:[]},
  'the channel is a private one':{pub:'private'},
  'the channel answers 200':{readChannelHead:async()=>({status:200})},
  'the channel answers 500':{readChannelHead:async()=>({status:500})},
  'the channel answers 403':{readChannelHead:async()=>({status:403})},
  'the connection breaks':{readChannelHead:async()=>{throw TypeError('fetch failed')}},
  'the channel does not answer in time':{readChannelHead:async()=>{throw new DOMException('timeout','TimeoutError')}},
  'there is no answer':{readChannelHead:async()=>undefined},
}
for(const [name,over] of Object.entries(refused))test('refused: '+name,()=>assert.rejects(first(over),/DOT_PROMOTION_HOLD/))
