import test from 'node:test'
import assert from 'node:assert/strict'
import {generateKeyPairSync,sign} from 'node:crypto'
import {domain,verifyOSResults,verifyPublished,selectHistory,verifyFeedHead} from './dot-promotion-proof.mjs'
import {catalog64} from './mac-dot-renewal.mjs'
import {digest,message} from '../../native/desktop/releases.mjs'
import {installedFixturePublicKeys} from './dot-installed-fixtures.mjs'
const repo='example-owner/example-releases'

// Only synthetic keys, bytes and records. Version labels exercise the .45 and
// .64 transition, not claims those bytes or receipts came from production.
const versions=['0.2.64','0.2.65','0.2.66'],chain=versions.map(v=>({version:v,size:v.length,sha256:digest(Buffer.from(v))}))
const now=1700000000000,osNames=['macos','windows'],h=s=>digest(Buffer.from(s))
const traceHashes=Object.fromEntries(osNames.map(os=>[os,h(os+'trace')]))
const key=()=>{const k=generateKeyPairSync('ed25519');return {private:k.privateKey,public:k.publicKey.export({type:'spki',format:'der'}).toString('base64')}}
const ids=Object.fromEntries(osNames.map(os=>[os,key()])),roots=Object.fromEntries(osNames.map(os=>[os,ids[os].public]))
function record(os){
 const profiles={}
 for(const mode of ['scene-only','preview','revoked','unpaired']){
   const paired=mode!=='unpaired',edit=paired&&mode!=='revoked',image=mode==='preview'
   const initial={fixtureId:h(os+mode),device:paired?h(mode+'device'):null,subscription:paired?h(mode+'sub'):null,holder:h('helper '+os)}
   profiles[mode]={initial,hops:chain.slice(1).map(after=>({...initial,after,coldLaunch:true,updateSignatureVerified:true,promptCount:0,permissionWriteCount:0,attempts:{read:1,edit:1,preview:1},paired,read:edit,editApplied:edit,editReverted:edit,pixelTransfers:image?1:0,imageRequestDenied:!image,recatalog:catalog64}))}
 }
 return {schema:1,repo,platform:os,channel:'ordinary-stable-updater',completedAt:now-1,chain:structuredClone(chain),catalog:catalog64,profiles,traceSha256:h(os+'trace'),testedInstaller:null}
}
function envelope(r,k){const body=Buffer.from(JSON.stringify(r));return {payload:body.toString('base64'),signature:sign(null,Buffer.concat([domain,body]),k).toString('base64')}}
function prepare(){const records=Object.fromEntries(osNames.map(os=>[os,record(os)]));return {records,check:(extra={})=>verifyOSResults({repo,roots,receipts:Object.fromEntries(osNames.map(os=>[os,envelope(records[os],ids[os].private)])),catalog:catalog64,chain,traceHashes,now,...extra})}}
test('independently signed fixture on each OS binds both upgrades, all four scopes, bytes and elapsed time',()=>{prepare().check()})
const bad={
 'absent OS':x=>delete x.windows,
 'reused OS signer':(_x,o)=>o.roots={...roots,windows:roots.macos},
 'no production enrollment':(_x,o)=>o.roots=installedFixturePublicKeys,
 'wrong candidate metadata':(_x,o)=>o.chain=chain.map((a,i)=>i===1?{...a,size:55}:a),
 'unexpected earlier target':x=>x.macos.chain[0].version='0.2.43',
 'old receipt':x=>x.windows.completedAt=now-8*86400000,
 'untrusted measured catalog':x=>x.macos.catalog=h('wrong catalog'),
 'different candidate installed catalog':x=>x.macos.profiles.preview.hops[1].recatalog=h('changed description'),
 'test channel':x=>x.windows.channel='demo',
 'missing negative test':x=>delete x.macos.profiles.revoked,
 'only one update':x=>x.windows.profiles.preview.hops.pop(),
 'same profile twice':x=>x.macos.profiles.revoked.initial.fixtureId=x.macos.profiles.preview.initial.fixtureId,
 'new device':x=>x.macos.profiles.preview.hops[0].device=h('new'),
 'new subscription':x=>x.windows.profiles.preview.hops[1].subscription=h('new'),
 'changed helper':x=>x.macos.profiles['scene-only'].hops[1].holder=h('changed holder'),
 'ordinary updater did not verify signature':x=>x.windows.profiles.preview.hops[1].updateSignatureVerified=false,
 'new dialog':x=>x.macos.profiles.preview.hops[1].promptCount++,
 'rewrote permission':x=>x.windows.profiles.revoked.hops[1].permissionWriteCount++,
 'invisible permanent edit':x=>x.macos.profiles.preview.hops[0].editReverted=false,
 'missing measured trace':x=>x.windows.traceSha256=h('not actual trace'),
 'did not attempt denied operation':x=>x.macos.profiles.revoked.hops[1].attempts.edit=0,
 'revoked could read':x=>x.macos.profiles.revoked.hops[0].read=true,
 'legacy screenshot':x=>x.macos.profiles['scene-only'].hops[0].pixelTransfers++,
 'fresh app paired':x=>x.windows.profiles.unpaired.hops[0].paired=true,
 'wrong OS installer':(_x,o)=>o.installers={macos:h('dmg'),windows:h('exe')},
 'wrong repo':x=>x.macos.repo='other',
 'wrong attester role':x=>x.windows.platform='macos'
}
for(const [name,mutate] of Object.entries(bad))test('hold: '+name,()=>{const {records}=prepare(),over={}; mutate(records,over)
 const receipts=Object.fromEntries(Object.entries(records).map(([os,r])=>[os,envelope(r,ids[os].private)]))
 assert.throws(()=>verifyOSResults({repo,roots,receipts,chain,catalog:catalog64,traceHashes,now,...over}),/DOT_PROMOTION_HOLD/)
})
test('wrong signer and data changed after signing are rejected; full installers bind both digests',()=>{
 const {records}=prepare(),receipts=Object.fromEntries(osNames.map(os=>[os,envelope(records[os],ids[os].private)]))
 const args={repo,roots,receipts,chain,catalog:catalog64,traceHashes,now}
 receipts.windows=envelope(records.windows,ids.macos.private);assert.throws(()=>verifyOSResults(args),/untrusted windows/)
 receipts.windows=envelope(records.windows,ids.windows.private);const edited={...records.windows,completedAt:now};receipts.windows.payload=Buffer.from(JSON.stringify(edited)).toString('base64')
 assert.throws(()=>verifyOSResults(args),/untrusted windows/)
 args.installers={macos:h('dmg'),windows:h('exe')}
 for(const os of osNames){records[os].testedInstaller=args.installers[os];receipts[os]=envelope(records[os],ids[os].private)}
 assert.doesNotThrow(()=>verifyOSResults(args))
})
test('last actually published baseline: prospective .64 -> candidate -> private control, not a gate on broken .45 -> .64',()=>{
 const mk=(v,rest={})=>({tag_name:'v'+v,published_at:'2026-12-22T02:00:00Z',draft:false,prerelease:false,...rest})
 const list=[mk('0.2.63',{draft:true}),mk('0.2.64'),mk('0.2.62',{prerelease:true}),mk('0.2.45'),mk('0.2.43')]
 assert.equal(selectHistory(list,versions[1]).baseline.version,versions[0])
 const resume=selectHistory([...list,mk(versions[1])],versions[1]);assert.equal(resume.current.version,versions[1]);assert.equal(resume.baseline.version,versions[0])
 for(const l of [[],[mk('0.2.64',{draft:true})],[...list,mk('0.2.66')],[...list,mk('0.2.64')]])assert.throws(()=>selectHistory(l,versions[1]),/DOT_PROMOTION_HOLD/)
})
test('predecessor: original publisher signature, exact metadata, actual ASAR bytes and both named assets',()=>{
 const bytes=Buffer.from(versions[0]),version=versions[0],meta={version,sha256:digest(bytes),size:bytes.length}
 meta.signature=sign(null,message(meta),ids.macos.private).toString('base64')
 const file='editor-'+version+'.asar',release={version,assets:[{name:file},{name:file+'.json'}]},args={release,metadata:meta,bytes,pub:ids.macos.public}
 assert.deepEqual(verifyPublished(args),chain[0])
 for(const over of [{bytes:Buffer.from('changed')},{pub:ids.windows.public},{metadata:{...meta,version:'0.2.70'}},{release:{version,assets:[{name:file}]}}])assert.throws(()=>verifyPublished({...args,...over}),/DOT_PROMOTION_HOLD/)
})

test('ordinary feed authentication and race: only baseline, or identical published candidate on resume',()=>{
 const metadata=chain.map(x=>({...x,signature:sign(null,message(x),ids.macos.private).toString('base64')}));const [a,b,c]=metadata
 const check=(m,resume,pub=ids.macos.public)=>verifyFeedHead(m,pub,a,b,resume)
 check(a,false);check(a,true);check(b,true)
 for(const [value,resume,pub] of [[b,false],[c,true],[a,false,ids.windows.public]])assert.throws(()=>check(value,resume,pub),/DOT_PROMOTION_HOLD/)
})
