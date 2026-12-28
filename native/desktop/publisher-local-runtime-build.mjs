// Local private-channel companion builder. Explicit public key and local
// metadata only; no publisher/private credentials, actual device ID or feed read.
// Output local unsigned allowance draft; operator must sign with authorized
// publisher only after verified editor release metadata exists.
import {packager} from '@electron/packager'
import {createPublicKey,createHash} from 'node:crypto'
import {mkdir,cp,writeFile,readFile,realpath} from 'node:fs/promises'
import {execFileSync,spawnSync} from 'node:child_process'
import {resolve,join,basename} from 'node:path'
const [root,zipDir,inputFile]=process.argv.slice(2)
if(!root||!basename(root).startsWith('stage-publisher-dot-runtime-')||!zipDir||!inputFile)throw Error('LOCAL_COMPANION_ONLY')
const input=JSON.parse(await readFile(inputFile,'utf8'))
const keys=['publisherPublicKey','bootstrapApp','updateASAR','updateVersion','runtimeTarget','socketDir','expectedDeviceDigest']
if(Object.keys(input).length!==keys.length||!keys.every(k=>typeof input[k]==='string')||!/^\d+\.\d+\.\d+$/.test(input.updateVersion)||!/^[a-f0-9]{64}$/.test(input.expectedDeviceDigest)||!input.runtimeTarget.endsWith('/Mogup MCP Pilot.app')||!input.bootstrapApp.endsWith('.app'))throw Error('LOCAL_METADATA_INVALID')
const pub=createPublicKey({key:Buffer.from(input.publisherPublicKey,'base64'),type:'spki',format:'der'})
if(pub.asymmetricKeyType!=='ed25519'||pub.export({type:'spki',format:'der'}).toString('base64')!==input.publisherPublicKey)throw Error('PUBLIC_KEY_INVALID')
const project=resolve('../..'),sha=async f=>createHash('sha256').update(await readFile(f)).digest('hex')
function pin(f){const r=spawnSync('/usr/bin/codesign',['-dv','--verbose=4',f],{encoding:'utf8'});const m=/CDHash=([a-f0-9]{40})/.exec(r.stderr);if(!m||r.status!==0)throw Error('NO_CODE_PIN');return 'cdhash H"'+m[1]+'"'}
execFileSync('codesign',['--verify','--deep','--strict',input.bootstrapApp],{stdio:'ignore'})
const bootstrap=await realpath(input.bootstrapApp)
if(bootstrap!==input.bootstrapApp)throw Error('BOOTSTRAP_PATH_NOT_CANONICAL')
const verifier=join(root,'dot-verify-peer')
execFileSync('xcrun',['swiftc',join(project,'dot-runtime/verify-peer.swift'),'-o',verifier])
execFileSync('codesign',['--force','--sign','-',verifier],{stdio:'ignore'})
const src=join(root,'runtime-src');await mkdir(join(src,'dot-runtime','editor'),{recursive:true})
const stable=resolve(root,'../stage-immutable-dot-broker-v1'),br=JSON.parse(await readFile(join(stable,'immutable-receipt.json'),'utf8'))
if(br.schema!==1||br.publisherSPKISHA!==createHash('sha256').update(Buffer.from(input.publisherPublicKey,'base64')).digest('hex'))throw Error('STABLE_BROKER_REQUIRED')
for(const [name,desc] of Object.entries(br.files)){if(!['mogup-dot-storage','mogup-dot-migrate'].includes(name)||desc.sha!==await sha(join(stable,name))||desc.requirement!==pin(join(stable,name)))throw Error('BROKER_MISMATCH');execFileSync('/usr/bin/codesign',['--verify','--strict',join(stable,name)],{stdio:'ignore'})}
const bd=br.files['mogup-dot-storage'];await mkdir(join(src,'dot-runtime','macos'),{recursive:true})
for(const f of ['broker-client.mjs','broker-store.mjs','record-validation.mjs'])await cp(join(project,'dot-runtime','macos',f),join(src,'dot-runtime','macos',f))
await writeFile(join(src,'dot-runtime','macos','broker-seal.mjs'),'export const BROKER_SHA='+JSON.stringify(bd.sha)+',BROKER_REQUIREMENT='+JSON.stringify(bd.requirement)+'\n')
for(const file of ['runtime-main.mjs','peer-loop.mjs','production-session.mjs','scene-mcp-host.mjs','dot-v3-service.mjs','dot-v3-store.mjs','dot-v3-webhook.mjs','dot-v3-http.mjs','dot-v4-policy.mjs'])await cp(join(project,'dot-runtime',file),join(src,'dot-runtime',file))
await cp(join(project,'dot-runtime/editor/mcp-contract.js'),join(src,'dot-runtime/editor/mcp-contract.js'))
await mkdir(join(src,'server'))
for(const file of ['dot-trust.mjs','dot-trusted-manager.mjs','dot-stream.mjs','dot-ipc.mjs'])await cp(join(project,'server',file),join(src,'server',file))
await writeFile(join(src,'server','dot-trust-root.mjs'),'export const PUBLIC_DOT_TRUST_ROOT='+JSON.stringify(input.publisherPublicKey)+'\n')
await writeFile(join(src,'package.json'),JSON.stringify({name:'mogup-private-runtime',productName:'Mogup MCP Pilot',version:input.updateVersion,type:'module',main:'dot-runtime/runtime-main.mjs'}))
const [out]=await packager({dir:src,name:'Mogup MCP Pilot',executableName:'Mogup MCP Pilot',platform:'darwin',arch:'arm64',electronVersion:'45.8.2',electronZipDir:zipDir,appBundleId:'studio.mogup.private.runtime.candidate',extendInfo:{LSUIElement:true},asar:true,prune:false,out:root,extraResource:[verifier],overwrite:false})
const bundle=await realpath(join(out,'Mogup MCP Pilot.app'))
execFileSync('codesign',['--force','--deep','--sign','-',bundle],{stdio:'ignore'})
execFileSync('codesign',['--verify','--deep','--strict',bundle],{stdio:'ignore'})
const rr=join(bundle,'Contents','Resources'),runtimeRequirement=pin(bundle),editorRequirement=pin(bootstrap)
if(runtimeRequirement===editorRequirement)throw Error('SAME_IDENTITY')
const trust=join(root,'Trust.swift'),relay=join(root,'dot-relay')
await writeFile(trust,'enum PinnedTrust { static let runtimeParent='+JSON.stringify(runtimeRequirement)+'; static let editorParent='+JSON.stringify(editorRequirement)+' }\n')
execFileSync('xcrun',['swiftc',join(project,'dot-runtime/native/pinned-relay.swift'),trust,'-o',relay])
execFileSync('codesign',['--force','--sign','-',relay],{stdio:'ignore'})
execFileSync('codesign',['--verify','--strict',relay],{stdio:'ignore'})
const verifierSHA=await sha(join(rr,'dot-verify-peer'))
const draft={version:2,expires:Date.now()+7*86400000,runtime:{bundle:input.runtimeTarget,asarSHA:await sha(join(rr,'app.asar')),requirement:runtimeRequirement,verifierSHA},editor:{bundle:bootstrap,asarSHA:await sha(join(bootstrap,'Contents','Resources','app.asar')),requirement:editorRequirement,verifierSHA,activeAsarSHA:await sha(input.updateASAR),activeVersion:input.updateVersion},relay:{path:relay,sha:await sha(relay),requirement:pin(relay)},socketDir:input.socketDir,expectedDeviceDigest:input.expectedDeviceDigest}
await writeFile(join(root,'unsigned-local-allowance.json'),JSON.stringify(draft),{mode:0o600})
await writeFile(join(root,'receipt.json'),JSON.stringify({runtimeASAR:draft.runtime.asarSHA,activeEditorASAR:draft.editor.activeAsarSHA,relaySHA:draft.relay.sha,verifierSHA,strictCodeSign:true,allowanceSigned:false,actualLaunch:false},null,2))
console.log('LOCAL_RUNTIME_SEALED_UNSIGNED_ALLOWANCE_REQUIRES_AUTHORIZED_PUBLISHER')
