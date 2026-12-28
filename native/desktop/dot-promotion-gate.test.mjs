import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,mkdir,rm,writeFile,readFile} from 'node:fs/promises'
import {join,dirname} from 'node:path'
import {tmpdir} from 'node:os'
import {spawnSync} from 'node:child_process'
import {generateKeyPairSync,sign} from 'node:crypto'
import {channelId,digest,message} from './releases.mjs'
import {publishEditor} from './publish-editor-only.mjs'
import {fileURLToPath} from 'node:url'
import {createPackage} from '@electron/asar'
import {transform} from 'esbuild'
import {catalog64} from '../../release/compatibility/mac-dot-renewal.mjs'
import {inspectPackagedCatalog,assertOrdinaryPromotion,verifyControl} from './dot-promotion-gate.mjs'
const root=fileURLToPath(new URL('../../',import.meta.url))
test('actual fixture ASAR catalog bound byte-for-byte; same count and changed description rejected before signing/promoting',{skip:process.platform==='win32'},async t=>{
 const dir=await mkdtemp(join(tmpdir(),'mogup-offline-pkg-gate-'));t.after(()=>rm(dir,{recursive:true,force:true}));const src=join(dir,'src')
 for(const name of ['dot-runtime/dot-v3-service.mjs','dot-runtime/editor/mcp-contract.js','mcp-contract.js','dot-runtime/dot-v3-webhook.mjs','dot-runtime/dot-v3-store.mjs']){
  const {code}=await transform(await readFile(join(root,name),'utf8'),{minify:true,target:'es2023'})
  await mkdir(dirname(join(src,name)),{recursive:true});await writeFile(join(src,name),code)
 }
 const good=join(dir,'good.asar');await createPackage(src,good);const bytes=await readFile(good)
 assert.equal(await inspectPackagedCatalog(bytes),catalog64)
 // Production entry point never accepts caller-controlled trust, never invokes
 // gh, touches Keychain, or reads signing keys when no runner is enrolled.
 await assert.rejects(assertOrdinaryPromotion({editor:good,body:bytes,version:'0.2.65',pub:'synthetic',roots:'irrelevant'}),/must be enrolled|receipt missing or unreadable/)
 // Exercise literal canonical commands with a fresh synthetic HOME, unsigned
 // installers and no app, private .pem, gh executable or network.
 const wt=join(dir,'fake-publisher'),dist=join(wt,'dist'),home=join(dir,'home')
 await mkdir(dist,{recursive:true});await mkdir(join(home,'.mogup'),{recursive:true})
 const version='0.2.65',file='editor-'+version+'.asar',key=generateKeyPairSync('ed25519'),pub=key.publicKey.export({type:'spki',format:'der'}).toString('base64')
 const cfg={url:'https://fixture.invalid',channel:'disposable',pub}
 await writeFile(join(home,'.mogup','release-channel.json'),JSON.stringify(cfg))
 const settings=join(home,'.mogup','publisher.json')
 await writeFile(settings,JSON.stringify({repository:'example-owner/example-releases',downloads:'/get/'+'0'.repeat(32)+'/'}))
 await writeFile(join(dist,file),bytes)
 const pkg={version,size:bytes.length,sha256:digest(bytes)};pkg.signature=sign(null,message(pkg),key.privateKey).toString('base64')
 const hashes={['dist/'+file]:pkg.sha256,channel:channelId(cfg)}
 for(const name of ['Mogup-arm64.dmg','Mogup-Setup-x64.exe','Mogup-amd64.deb']){
   const toy=Buffer.from('SYNTHETIC '+name);await writeFile(join(dist,name),toy);hashes['dist/'+name]=digest(toy)
 }
 await writeFile(join(dist,'paired-'+version+'.json'),JSON.stringify(hashes))
 const script=fileURLToPath(new URL('./publish.mjs',import.meta.url))
 for(const op of ['sign','release','mirror']){
   if(op==='release')await writeFile(join(dist,file+'.json'),JSON.stringify(pkg))
   const res=spawnSync(process.execPath,[script,op,version],{cwd:wt,env:{HOME:home,MOGUP_PUBLISHER_CONFIG:settings,PATH:join(dir,'no-tools')},encoding:'utf8'})
   assert.notEqual(res.status,0);assert.match(res.stderr,/must be enrolled|receipt missing or unreadable/)
 }
 // Installers that look at another channel, and public numbers, stop before the promotion check.
 await writeFile(join(dist,'paired-'+version+'.json'),JSON.stringify({...hashes,channel:channelId({...cfg,channel:'other'})}))
 for(const [args,why] of [[['release',version],/another update channel/],...['0.3.0','0.3.1','0.10.0'].map(number=>[['sign',number],/public versions start at 0\.3\.0/])])
   assert.match(spawnSync(process.execPath,[script,...args],{cwd:wt,env:{HOME:home,MOGUP_PUBLISHER_CONFIG:settings,PATH:join(dir,'no-tools')},encoding:'utf8'}).stderr,why)
 let externalCalls=0
 const io=new Proxy({},{get:()=>()=>{externalCalls++;throw Error('unexpected external action')}})
 await assert.rejects(publishEditor({version,body:bytes,meta:pkg,metaBytes:Buffer.from(JSON.stringify(pkg)),provider:cfg,bootstrap:cfg,io,editorPath:join(dist,file)}),/must be enrolled|receipt missing or unreadable/)
 assert.equal(externalCalls,0)
 const service=join(src,'dot-runtime/dot-v3-service.mjs'),old=await readFile(service,'utf8'),changed=old.replace(/description:"([^"]+)"/,(_,s)=>'description:"'+s+'."')
 assert.notEqual(changed,old);await writeFile(service,changed)
 const bad=join(dir,'bad.asar');await createPackage(src,bad)
 await assert.rejects(inspectPackagedCatalog(await readFile(bad)),/packaged catalog module differs/)
 await writeFile(service,old) // restore original bytes for private forward-only control
 const candidate={version,sha256:digest(bytes),size:bytes.length},next='0.2.66',marker=join(src,'fixture-upgrade-control.json')
 await writeFile(marker,JSON.stringify({schema:'mogup-fixture-control-v1',candidate,version:next}))
 const packageAs=async name=>{const f=join(dir,name+'.asar');await createPackage(src,f);const b=await readFile(f);return [{version:next,sha256:digest(b),size:b.length},b]}
 const [control,cb]=await packageAs('following')
 await verifyControl(candidate,bytes,control,cb)
 await assert.rejects(inspectPackagedCatalog(cb),/never be signed or promoted/)
 await assert.rejects(verifyControl(candidate,bytes,{...control,version},cb),/bad forward control/)
 await writeFile(service,changed);const [drift,driftBytes]=await packageAs('new-code-control')
 await assert.rejects(verifyControl(candidate,bytes,drift,driftBytes),/control content differs/)
 await writeFile(service,old);await writeFile(marker,'{}')
 const [notDerived,ndBytes]=await packageAs('wrong-marker')
 await assert.rejects(verifyControl(candidate,bytes,notDerived,ndBytes),/provenance mismatch/)

})
