import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,mkdir,writeFile,rm,symlink,rename,link,readFile,realpath} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {randomUUID,generateKeyPairSync,sign} from 'node:crypto'
import {digest,message} from '../../../../native/desktop/releases.mjs'
import {verifyProfileSelection,requireActiveImport,nativeCoverage} from './guest-evidence.mjs'
const hex=s=>digest(Buffer.from(s))
async function fixture(t){
 const guestRoot=await realpath(await mkdtemp(join(tmpdir(),'mogup-native-birth-proof-')));t.after(()=>rm(guestRoot,{recursive:true,force:true}))
 const slot=randomUUID(),dir=join(guestRoot,'profiles',slot,'user-data','editor-v1');await mkdir(dir,{recursive:true})
 const candidate=Buffer.from('non-executable fixture ASAR bytes'),ref={version:'1.2.3',size:candidate.length,sha256:digest(candidate)}
 const k=generateKeyPairSync('ed25519'),pub=k.publicKey.export({format:'der',type:'spki'}).toString('base64')
 await writeFile(join(dir,'1.2.3.json'),JSON.stringify({...ref,signature:sign(null,message(ref),k.privateKey).toString('base64')}));await writeFile(join(dir,'1.2.3.asar'),candidate)
 return {dir,slot,ref,pub,guestRoot}
}
test('exact signed file in synthetic physical profile, not a ready marker, then verified correlated active import',async t=>{
 const x=await fixture(t),selected=await verifyProfileSelection(x),expectedChallenge=randomUUID()
 const os={pid:1234,birth:'137000000000000000',executableSha256:hex('signed fixture bootstrap')},receipt={challenge:expectedChallenge,peerPid:os.pid,peerBirth:os.birth,phase:'accepted-entry-running',entry:selected.entry,peerVerified:true,mainObserved:true,traceLost:0,firstSeq:2,lastSeq:7,openedSha256:x.ref.sha256}
 const args={selected,osBefore:os,osAfter:{...os},pinnedExecutable:os.executableSha256,expectedChallenge,receipt}
 assert.deepEqual(requireActiveImport(args),{...x.ref,processStart:os.pid+':'+os.birth})
 for(const patch of [{peerPid:4321},{peerBirth:'123'},{phase:'ready-file'},{challenge:randomUUID()},{peerVerified:false},{mainObserved:false},{firstSeq:7},{lastSeq:1},{traceLost:1},{openedSha256:hex('other')},{entry:join(x.dir,'not-actually-imported')}])assert.throws(()=>requireActiveImport({...args,receipt:{...receipt,...patch}}))
 for(const patch of [{pid:5678},{birth:'9'},{executableSha256:hex('other exe')}])assert.throws(()=>requireActiveImport({...args,osAfter:{...os,...patch}}))
 assert.throws(()=>requireActiveImport({...args,pinnedExecutable:hex('other bootstrap')}))
})
test('wrong bytes or signature, invalid ref or traversal, no file, duplicate link, substitution or alias never pass',async t=>{
 const x=await fixture(t);await writeFile(join(x.dir,'1.2.3.ok'),'')
 for(const change of [{slot:'../outside'},{slot:'mogup'},{ref:{...x.ref,version:'../bad'}},{ref:{...x.ref,size:1}},{pub:generateKeyPairSync('ed25519').publicKey.export({format:'der',type:'spki'}).toString('base64')}])await assert.rejects(verifyProfileSelection({...x,...change}))
 const path=join(x.dir,'1.2.3.asar'),old=await readFile(path);await writeFile(path,'not the candidate');await assert.rejects(verifyProfileSelection(x))
 await writeFile(path,old);const alias=join(x.dir,'copy');await link(path,alias);await assert.rejects(verifyProfileSelection(x));await rm(alias);await rm(path)
 await assert.rejects(verifyProfileSelection(x)); // marker + metadata still present
 if(process.platform!=='win32'){
  const sibling=join(x.guestRoot,'other');await writeFile(sibling,old);await symlink(sibling,path);await assert.rejects(verifyProfileSelection(x))
  await rm(path);await writeFile(path,old);const moved=x.dir+'-old';await rename(x.dir,moved);await symlink(moved,x.dir);await assert.rejects(verifyProfileSelection(x))
 }
})
test('Windows secure-desktop/Session 0 and macOS AX coverage can be unknown; no capability snapshot is ever attestable',()=>{
 const mac={guiLogin:true,axTrustedWithoutPrompt:true,appEvents:true,securityAgentEvents:true},win={interactive:true,defaultInput:true,desktopSwitchHook:true,modalHook:true}
 for(const [name,valid] of [['macos',mac],['windows',win]]){
  assert.deepEqual(nativeCoverage(name,valid),{canProbe:true,attestable:false})
  for(const k of Object.keys(valid)){for(const v of [false,null,undefined])assert.deepEqual(nativeCoverage(name,{...valid,[k]:v}),{canProbe:false,attestable:false})}
 }
 assert.deepEqual(nativeCoverage('other',{}),{canProbe:false,attestable:false})
})

test('fixture-only loader witnesses actual module import/start/accept in order; publisher/ordinary launch remains unchanged',async t=>{
 const {instrumentOrdinaryLaunch,createFixtureBootstrapSource}=await import('./make-observed-launcher.mjs')
 const {pathToFileURL}=await import('node:url')
 const root=await mkdtemp(join(tmpdir(),'mogup-observed-loader-contract-'));t.after(()=>rm(root,{recursive:true,force:true}))
 const realSource=await readFile(new URL('../../../../native/desktop/launch.mjs',import.meta.url),'utf8')
 const staging=join(root,'stage');await createFixtureBootstrapSource(staging);assert.doesNotMatch(realSource,/fixtureWitness/)
 const instrumented=await readFile(join(staging,'launch.mjs'),'utf8');assert.match(instrumented,/fixtureWitness/);assert(instrumented.indexOf('await candidate?.accept()')<instrumented.indexOf('await observeImportAccepted(fixtureWitness)'))
 await assert.rejects(createFixtureBootstrapSource(staging),{code:'EEXIST'})
 assert.throws(()=>instrumentOrdinaryLaunch(realSource.replace('await candidate?.accept()','await changedAcceptance()')))
 const dir=join(root,'synthetic-run');await mkdir(dir)
 // Executes an actual temporary module; no Electron, window, real app, native observer or attestation.
 await writeFile(join(dir,'entry.mjs'),"globalThis.fixtureLog.push('import'); export async function start(){globalThis.fixtureLog.push('start')}")
 await writeFile(join(dir,'bootstrap-witness.mjs'),"export async function observeImportBegin(){globalThis.fixtureLog.push('before');return true}; export async function observeImportAccepted(){globalThis.fixtureLog.push('after')}")
 const fixture="const entry=new URL('./entry.mjs',import.meta.url),candidate={version:'x',accept(){globalThis.fixtureLog.push('accept')}};\n    const {start}=await import(entry.href)\n    await start()\n    await candidate?.accept()\n"
 await writeFile(join(dir,'launch.mjs'),instrumentOrdinaryLaunch(fixture))
 globalThis.fixtureLog=[];try{await import(pathToFileURL(join(dir,'launch.mjs')));assert.deepEqual(globalThis.fixtureLog,['before','import','start','accept','after'])}finally{delete globalThis.fixtureLog}
})
