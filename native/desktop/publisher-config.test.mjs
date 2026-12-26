import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,mkdir,writeFile,readFile,rm} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {generateKeyPairSync} from 'node:crypto'
import {publisherConfig,publisherConfigPath,PublisherConfigError} from './publisher-config.mjs'
import {verifyRecipient} from './publish-editor-only.mjs'

const synthetic={repository:'example-owner/example-releases',downloads:'/get/'+'0'.repeat(32)+'/',relayProject:'example_project_1'}
async function folder(t){
  const dir=await mkdtemp(join(tmpdir(),'mogup-publisher-config-'))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  return dir
}

test('settings come from the home folder or an absolute path in the variable',()=>{
  assert.equal(publisherConfigPath({},'/home/p'),join('/home/p','.mogup','publisher.json'))
  const file=join(tmpdir(),'other.json')
  assert.equal(publisherConfigPath({MOGUP_PUBLISHER_CONFIG:file},'/home/p'),file)
  assert.throws(()=>publisherConfigPath({MOGUP_PUBLISHER_CONFIG:'other.json'},'/home/p'),/absolute/)
})

test('missing, broken and incomplete settings are refused without printing values',async t=>{
  const path=join(await folder(t),'publisher.json')
  assert.throws(()=>publisherConfig(['repository'],path),error=>error instanceof PublisherConfigError&&/not found.*UPDATES\.md/.test(error.message))
  await writeFile(path,'{')
  assert.throws(()=>publisherConfig(['repository'],path),/not valid JSON/)
  await writeFile(path,JSON.stringify(synthetic))
  assert.deepEqual(publisherConfig(['repository','downloads','relayProject'],path),synthetic)
  for(const [name,value] of [['repository','no-owner'],['repository','a/b/c'],['repository','--repo/x'],['repository',''],['downloads','/get/short/'],['downloads','https://example.org/'],['relayProject','a b']]){
    await writeFile(path,JSON.stringify({...synthetic,[name]:value}))
    assert.throws(()=>publisherConfig([name],path),error=>error.message.includes('"'+name+'"')&&(!value||!error.message.includes('"'+value+'"')))
  }
  await writeFile(path,'null')
  assert.throws(()=>publisherConfig(['repository'],path),/missing or invalid/)
})

test('release scripts stop with a clear message when the settings are missing',async t=>{
  const dir=await folder(t),env={...process.env,MOGUP_PUBLISHER_CONFIG:join(dir,'none.json')}
  for(const [script,...args] of [['publish.mjs','sign','1.2.3'],['publish.mjs','release','1.2.3'],['publish.mjs','mirror','1.2.3'],['publish-editor-only.mjs'],['relay/scripts/build.mjs']]){
    const run=spawnSync(process.execPath,[fileURLToPath(new URL(script,import.meta.url)),...args],{cwd:dir,env,encoding:'utf8',timeout:30000})
    assert.notEqual(run.status,0,script);assert.match(run.stderr,/Publisher settings not found/,script)
  }
})

test('only the configured private repository of its own owner is accepted',()=>{
  const good={nameWithOwner:synthetic.repository,visibility:'PRIVATE',owner:{login:'example-owner'}}
  assert.doesNotThrow(()=>verifyRecipient(good,synthetic.repository))
  for(const bad of [{...good,nameWithOwner:'other/example-releases'},{...good,visibility:'PUBLIC'},{...good,owner:{login:'other'}},null])
    assert.throws(()=>verifyRecipient(bad,synthetic.repository))
  assert.throws(()=>verifyRecipient({visibility:'PRIVATE'},undefined))
})

test('the relay build fills in the worker and leaves no placeholder',async t=>{
  const {buildRelay}=await import('./relay/scripts/build.mjs')
  const out=await folder(t),pub=generateKeyPairSync('ed25519').publicKey.export({format:'der',type:'spki'}).toString('base64')
  await mkdir(out,{recursive:true})
  await buildRelay({out,config:synthetic,feed:{pub,channel:'fixture'}})
  const code=await readFile(join(out,'server/index.js'),'utf8')
  assert(!code.includes('__MOGUP_')&&code.includes(pub)&&code.includes(synthetic.downloads)&&!code.includes("'fixture'"))
  assert.equal(JSON.parse(await readFile(join(out,'.openai/hosting.json'))).project_id,synthetic.relayProject)
  await assert.rejects(buildRelay({out,config:synthetic,feed:{pub:"x';evil",channel:'fixture'}}),/public key/)
})
