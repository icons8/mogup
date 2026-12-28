import test from 'node:test'
import assert from 'node:assert/strict'
import {generateKeyPairSync,sign} from 'node:crypto'
import {spawnSync} from 'node:child_process'
import {mkdir,mkdtemp,readFile,readdir,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {basename,delimiter,join} from 'node:path'
import {digest,message,packageName,packageURL,PUBLIC_URL} from './releases.mjs'
import {releaseFolder} from './release-folder.mjs'
import {attachDescription,checkChannel,checkEnvironments,checkNewest,checkPublicPackage,checkRelease,checkRequest,LINUX,MAC,parseSums,publishRelease,REPOSITORY,signPackage,WINDOWS} from './release-actions.mjs'

const version='1.2.0', commit='c'.repeat(40), other='0'.repeat(64)
const EDITOR=packageName(version), names=[EDITOR,MAC,WINDOWS,LINUX]
const pair=()=>{
  const {privateKey,publicKey}=generateKeyPairSync('ed25519')
  return {key:privateKey,pub:publicKey.export({type:'spki',format:'der'}).toString('base64')}
}
// An environment set up as release.yml asks, in the form GitHub returns it.
const environment=()=>({can_admins_bypass:false,deployment_branch_policy:{protected_branches:false,custom_branch_policies:true},
  protection_rules:[{type:'branch_policy'},{type:'required_reviewers',prevent_self_review:true,reviewers:[{type:'User',reviewer:{login:'someone',id:1}}]}],
  branches:{total_count:1,branch_policies:[{name:'main',type:'branch'}]}})
// GitHub's releases in memory: one draft with the four built files.
async function setup(t) {
  const root=await mkdtemp(join(tmpdir(),'mogup-release-actions-'))
  t.after(()=>rm(root,{recursive:true,force:true}))
  const files=Object.fromEntries(names.map(name=>[name,Buffer.from('contents of '+name)]))
  const sums=Object.fromEntries(names.map(name=>[name,digest(files[name])]))
  let next=1
  const asset=(name,bytes)=>({id:next++,name,bytes,digest:'sha256:'+digest(bytes)})
  const release={id:7,tag_name:'v'+version,target_commitish:commit,draft:true,prerelease:false,assets:names.map(name=>asset(name,files[name]))}
  const state={releases:[release],tags:{},main:[commit],published:0,uploaded:0,environments:{release:environment(),publish:environment()}}
  const github={
    environment:async name=>structuredClone(state.environments[name]),
    branchPolicies:async name=>structuredClone(state.environments[name].branches),
    releases:async()=>structuredClone(state.releases),
    tag:async name=>state.tags[name]??null,
    inMain:async sha=>state.main.includes(sha),
    download:async(id,path)=>writeFile(path,release.assets.find(a=>a.id===id).bytes),
    upload:async(tag,path)=>{ assert.equal(tag,release.tag_name); release.assets.push(asset(basename(path),await readFile(path))); state.uploaded++ },
    publish:async id=>{ assert.equal(id,release.id); release.draft=false; state.tags[release.tag_name]=release.target_commitish; state.published++ },
    withdraw:async id=>{ assert.equal(id,release.id); release.draft=true },
  }
  const swap=(name,bytes)=>{ release.assets=[...release.assets.filter(a=>a.name!==name),...(bytes?[asset(name,Buffer.from(bytes))]:[])] }
  let folders=0
  const keys=pair(), folder=()=>join(root,'dir'+folders++)
  const gate={sha256:sums[EDITOR],windows:sums[WINDOWS],macos:sums[MAC],at:Date.now()}
  const expected={id:7,commit}
  const options=(over={})=>({version,sums,expected,pub:keys.pub,key:keys.key,gate,github,dir:folder(),...over})
  // The sign job: a folder with the package only.
  const signing=async(over={})=>{ const o=options(over); await mkdir(o.dir); await writeFile(join(o.dir,EDITOR),files[EDITOR]); await signPackage(o); return o }
  return {root,files,sums,state,release,github,swap,gate,...keys,options,signing}
}
const text=sums=>Object.entries(sums).map(([name,sha])=>sha+'  '+name).join('\n')+'\n'

test('the hashes are read as shasum prints them, every file exactly once',async t=>{
  const {sums}=await setup(t)
  assert.deepEqual(parseSums(text(sums),version),sums)
  assert.deepEqual(parseSums(text(sums).replaceAll('\n',' ').replaceAll('  ',' *'),version),sums)
  const {[LINUX]:_,...three}=sums
  for(const bad of ['',undefined,text(three),text(sums)+text({[LINUX]:sums[LINUX]}),text(sums).toUpperCase(),text(sums).replace(LINUX,'../'+LINUX),text(sums).replace(EDITOR,packageName('1.3.0')),text(sums)+sums[MAC]])
    assert.throws(()=>parseSums(bad,version),/list/)
})

test('a request is taken only from main of the public repository, with a channel key and matching versions',async t=>{
  const {sums,pub}=await setup(t), good={version,sums:text(sums),repository:REPOSITORY,ref:'refs/heads/main',pub,packages:[version,version,version]}
  assert.equal(REPOSITORY,'icons8/mogup')
  assert.deepEqual(checkRequest(good),sums)
  for(const [over,reason] of [[{ref:'refs/heads/feature'},/main branch/],[{ref:'refs/tags/v1.2.0'},/main branch/],[{repository:'someone/mogup'},/main branch/],
    [{pub:''},/channel is off/],[{pub:'AAAA'},/INVALID_PUBLIC/],[{version:'1.2'},/look like/],[{version:'1.2.0; id'},/look like/],[{version:'1.2.0\n'},/look like/],
    [{packages:[version,version,'1.1.0']},/must hold version/],[{sums:''},/list/]])
    assert.throws(()=>checkRequest({...good,...over}),reason)
  const numbered=number=>checkRequest({...good,version:number,sums:text(sums).replace(EDITOR,packageName(number)),packages:[number,number,number]})
  for(const number of ['0.3.0','0.3.1','0.3.10','1.0.0','1.2.3']) assert.equal(numbered(number)[packageName(number)],sums[EDITOR])
  // Numbers of private builds are refused even when everything else matches them.
  for(const number of ['0.2.67','0.2.999999']) assert.throws(()=>numbered(number),/Public versions start at 0\.3\.0/)
})

test('nothing is signed or published unless both environments ask a second person',async t=>{
  const s=await setup(t), {state,github}=s, all=state.environments
  await checkEnvironments(github)
  const rule=e=>e.protection_rules[1]
  const cases=[
    [e=>{ e.protection_rules=[] },/has no required reviewers/],                       // what GitHub creates on its own
    [e=>{ delete e.protection_rules },/has no required reviewers/],
    [e=>{ rule(e).reviewers=[] },/has no required reviewers/],
    [e=>{ delete rule(e).reviewers },/has no required reviewers/],
    [e=>{ rule(e).reviewers=[null] },/has no required reviewers/],
    [e=>{ rule(e).reviewers='someone' },/has no required reviewers/],
    [e=>{ rule(e).prevent_self_review=false },/does not prevent self-review/],
    [e=>{ delete rule(e).prevent_self_review },/does not prevent self-review/],
    [e=>{ e.can_admins_bypass=true },/lets administrators bypass/],
    [e=>{ delete e.can_admins_bypass },/lets administrators bypass/],
    [e=>{ e.deployment_branch_policy=null },/branch main only/],
    [e=>{ e.deployment_branch_policy={protected_branches:true,custom_branch_policies:false} },/branch main only/],
    [e=>{ e.branches={} },/branch main only/],
    [e=>{ e.branches.total_count=2 },/branch main only/],
    [e=>{ delete e.branches.total_count },/branch main only/],
    [e=>{ e.branches.branch_policies=[] },/branch main only/],
    [e=>{ e.branches.branch_policies[0].name='*' },/branch main only/],
    [e=>{ e.branches.branch_policies[0].type='tag' },/branch main only/],
    [e=>{ e.branches.branch_policies.push({name:'dev',type:'branch'}) },/branch main only/],
  ]
  for(const name of ['release','publish']) {
    for(const [spoil,reason] of cases) {
      all[name]=environment(); spoil(all[name])
      await assert.rejects(checkEnvironments(github),error=>reason.test(error.message) && error.message.includes('"'+name+'"'))
    }
    all[name]=environment()
  }
  for(const what of ['environment','branchPolicies']) {
    const works=github[what]
    github[what]=async()=>{ throw Error('HTTP 500') }; await assert.rejects(checkEnvironments(github),/"release" is missing, or GitHub did not return/)
    github[what]=async()=>null; await assert.rejects(checkEnvironments(github)); github[what]=works
  }

  // Rules switched off after the approval stop the publication itself.
  await attachDescription({version,dir:(await s.signing()).dir,github})
  rule(all.publish).prevent_self_review=false
  await assert.rejects(publishRelease(s.options()),/"publish" does not prevent self-review/); assert.equal(state.published,0)
  all.publish=environment(); await publishRelease(s.options()); assert.equal(state.published,1)
})

test('the command reads the environments of the public repository and stops on an answer it cannot use',{skip:process.platform==='win32'},async t=>{
  const root=await mkdtemp(join(tmpdir(),'mogup-release-gh-')); t.after(()=>rm(root,{recursive:true,force:true}))
  await writeFile(join(root,'gh'),`#!${process.execPath}
const [api,path,...rest]=process.argv.slice(2), answer=JSON.parse(process.env.ANSWERS)[path]
if(api!=='api'||rest.length||answer===undefined) { console.error('gh: Not Found (HTTP 404)'); process.exit(1) }
process.stdout.write(typeof answer==='string'?answer:JSON.stringify(answer))
`,{mode:0o755})
  const {branches,...settings}=environment(), at=name=>'repos/icons8/mogup/environments/'+name, list='/deployment-branch-policies?per_page=100'
  const good={[at('release')]:settings,[at('release')+list]:branches,[at('publish')]:settings,[at('publish')+list]:branches}
  const run=answers=>spawnSync(process.execPath,[join(import.meta.dirname,'release-actions.mjs'),'environments'],{cwd:root,encoding:'utf8',env:{PATH:root+delimiter+process.env.PATH,ANSWERS:JSON.stringify(answers)}})
  const passed=run(good); assert.equal(passed.status,0,passed.stderr); assert.equal(passed.stdout,'environments: done\n')
  for(const path of Object.keys(good)) for(const answer of [undefined,'','<html>','null']) {
    const {status,stderr}=run({...good,[path]:answer})
    assert.equal(status,1); assert.match(stderr,/^::error::The environment "(release|publish)" /m)
  }
})

test('the draft must hold exactly the files whose hashes were given, for a commit of main',async t=>{
  const s=await setup(t), {release,state,files}=s, refuse=reason=>assert.rejects(checkRelease(s.options({expected:undefined})),reason)
  await checkRelease(s.options())
  for(const name of names) { s.swap(name,'other'); await refuse(/does not have the SHA-256 from the request/); s.swap(name); await refuse(/must hold exactly/); s.swap(name,files[name]) }
  s.swap('extra.txt','x'); await refuse(/must hold exactly/); s.swap('extra.txt')
  s.swap(EDITOR+'.json',JSON.stringify({version,size:1,sha256:s.sums[EDITOR],signature:''})); await refuse(/no valid signature/); s.swap(EDITOR+'.json')
  release.assets[0].digest='sha256:'+other; await refuse(/as GitHub describes/); s.swap(release.assets[0].name,files[release.assets[0].name])
  release.target_commitish='main'; await refuse(/full commit/)
  release.target_commitish='d'.repeat(40); await refuse(/not in main/); release.target_commitish=commit
  state.tags['v'+version]=commit; await refuse(/tag v1\.2\.0 already exists/); state.tags={}
  state.releases.push({...release,id:8}); await refuse(/exactly one release/); state.releases=[]; await refuse(/exactly one release/); state.releases=[release]
  release.prerelease=true; await refuse(/exactly one release/); release.prerelease=false
  await checkRelease(s.options())
})

test('signing needs the right package, the channel key and a fresh pass of the Dot check',async t=>{
  const s=await setup(t)
  await assert.rejects(s.signing({sums:{...s.sums,[EDITOR]:other}}),/SHA-256 from the request/)
  await assert.rejects(s.signing({key:pair().key}),/does not match PUBLIC_KEY/)
  for(const gate of [null,{...s.gate,sha256:other}]) await assert.rejects(s.signing({gate}),/looked at other files/)
  for(const at of [Date.now()-86400000,Date.now()+60000,'now']) await assert.rejects(s.signing({gate:{...s.gate,at}}),/older than 24 h/)
  for(const folder of await readdir(s.root)) assert.deepEqual(await readdir(join(s.root,folder)),[EDITOR],'nothing signed is left behind')
  const {dir}=await s.signing()
  // The same files go through the publisher's own layout script.
  const {latest}=await releaseFolder({version,pub:s.pub,source:dir,out:join(s.root,'channel')})
  assert.equal(JSON.parse(await readFile(latest)).sha256,s.sums[EDITOR])

  // The description is added once. Another run finds the same one.
  await attachDescription({version,dir,github:s.github}); await attachDescription({version,dir:(await s.signing()).dir,github:s.github})
  assert.equal(s.state.uploaded,1)
  await checkRelease(s.options())
  s.swap(EDITOR+'.json','{}'); await assert.rejects(attachDescription({version,dir,github:s.github}),/holds another/)
  // Nothing is added to a release that people can already download.
  s.swap(EDITOR+'.json'); s.release.draft=false; s.state.tags['v'+version]=commit
  await assert.rejects(attachDescription({version,dir,github:s.github}),/published without/); await assert.rejects(checkRelease(s.options()),/must hold exactly/)
  assert.equal(s.state.uploaded,1)
})

test('a release is published only signed, unchanged and with a pass for the same installers',async t=>{
  const s=await setup(t), {state}=s
  await assert.rejects(publishRelease(s.options()),/must hold exactly/)
  await attachDescription({version,dir:(await s.signing()).dir,github:s.github})
  s.swap(WINDOWS,'swapped'); await assert.rejects(publishRelease(s.options()),/Mogup-Setup-x64\.exe does not have/); s.swap(WINDOWS,s.files[WINDOWS])
  for(const change of [{sha256:other},{windows:other},{macos:other}]) await assert.rejects(publishRelease(s.options({gate:{...s.gate,...change}})),/looked at other files/)
  await assert.rejects(publishRelease(s.options({gate:{...s.gate,at:s.gate.at-3600000}})),/older than 1 h/)
  // The draft of the first job, its commit and the newest version must stay what they were.
  state.main.push('d'.repeat(40)); s.release.target_commitish='d'.repeat(40); await assert.rejects(publishRelease(s.options()),/was replaced or points to another commit/); s.release.target_commitish=commit
  await assert.rejects(publishRelease(s.options({expected:{id:6,commit}})),/was replaced/)
  state.releases.push({id:9,tag_name:'v1.10.0',draft:false,prerelease:false,assets:[]}); await assert.rejects(publishRelease(s.options()),/newer version is published/); state.releases.pop()
  await assert.rejects(checkNewest(version,s.github),/not the newest/)
  assert.equal(state.published,0)

  await publishRelease(s.options())
  assert.equal(state.published,1); assert.equal(state.tags['v'+version],commit)
  await checkNewest(version,s.github)
  state.releases.push({id:9,tag_name:'v1.10.0',draft:false,prerelease:false,assets:[]}); await assert.rejects(checkNewest(version,s.github),/not the newest/); state.releases.pop()
  // An interrupted run may be started again: nothing is published twice.
  await checkRelease(s.options()); await publishRelease(s.options()); assert.equal(state.published,1)
  state.tags['v'+version]='d'.repeat(40); await assert.rejects(publishRelease(s.options()),/does not point to the commit/)
})

test('a file swapped during the check stops the release, and one swapped while publishing takes it back',async t=>{
  const s=await setup(t), {publish,download}=s.github
  await attachDescription({version,dir:(await s.signing()).dir,github:s.github})
  let left=5
  s.github.download=async(...args)=>{ await download(...args); if(!--left) s.swap(WINDOWS,'swapped') }
  await assert.rejects(publishRelease(s.options()),/changed while they were being checked/); assert.equal(s.state.published,0)
  s.github.download=download; s.swap(WINDOWS,s.files[WINDOWS])
  s.github.publish=async id=>{ s.swap(WINDOWS,'swapped'); await publish(id) }
  await assert.rejects(publishRelease(s.options()),/published wrongly.*It is a draft again/); assert.equal(s.release.draft,true)
  s.swap(WINDOWS,s.files[WINDOWS]); s.state.tags={}
  s.github.withdraw=async()=>{ throw Error('immutable') }
  await assert.rejects(publishRelease(s.options()),/could NOT be taken back/)
})

test('the live check waits for the right version and refuses other bytes, signatures and addresses',async t=>{
  const s=await setup(t), {dir}=await s.signing()
  const bytes=s.files[EDITOR], meta=JSON.parse(await readFile(join(dir,EDITOR+'.json')))
  const asset='https://release-assets.githubusercontent.com/x', page=PUBLIC_URL+'/v1/latest'
  const reply=(body,status=200,headers={})=>new Response(body,{status,headers})
  const old={...meta,version:'1.1.0'}; old.signature=sign(null,message(old),s.key).toString('base64')
  const site=(pages,file=()=>reply(bytes),location=asset)=>async(url,options)=>{
    if(url===packageURL({url:PUBLIC_URL},version)) { assert.equal(options.redirect,'manual'); return location ? reply(null,302,{location}) : reply('',404) }
    assert.equal(options.redirect,'error')
    if(url===page) return pages.length>1 ? pages.shift()() : pages[0]()
    assert.equal(url,asset); return file()
  }
  const good=()=>reply(JSON.stringify(meta)), quick={meta,pub:s.pub,attempts:3,pause:0}
  t.mock.method(console,'log',()=>{})
  await checkChannel({...quick,request:site([()=>reply('',404),()=>reply(JSON.stringify(old)),good])})
  await assert.rejects(checkChannel({...quick,request:site([()=>reply(JSON.stringify(old))])}),/does not show version 1\.2\.0/)
  await assert.rejects(checkChannel({...quick,pub:pair().pub,request:site([good])}),/does not show version/)
  await assert.rejects(checkChannel({...quick,request:site([good],()=>reply('other'))}),/not the signed package/)
  for(const location of ['https://example.com/x','http://release-assets.githubusercontent.com/x','https://release-assets.githubusercontent.com:8443/x','https://evilgithubusercontent.com/x'])
    await assert.rejects(checkPublicPackage({...quick,request:site([good],undefined,location)}),/address that apps refuse/)
  await assert.rejects(checkPublicPackage({...quick,request:site([good],undefined,null)}),/answers 404/)
})

test('the command never repeats a bad key and prints one error line',async t=>{
  const root=await mkdtemp(join(tmpdir(),'mogup-release-key-')); t.after(()=>rm(root,{recursive:true,force:true}))
  const run=(step,env={})=>spawnSync(process.execPath,[join(import.meta.dirname,'release-actions.mjs'),step],{cwd:root,encoding:'utf8',env:{VERSION:version,SUMS:'',GATE:'{}',...env}})
  const bad=run('sign',{UPDATE_SIGNING_KEY:'not-a-key-1234567890'})
  assert.equal(bad.status,1); assert.match(bad.stderr,/^::error::UPDATE_SIGNING_KEY is not a private key[^\n]*\n$/); assert.doesNotMatch(bad.stderr,/1234567890/)
  assert.match(run('sign').stderr,/is missing/)
  assert.match(run('unknown').stderr,/Usage/)
})

test('the workflow builds nothing, pins every action, shows the key to one step and waits for a person twice',async()=>{
  const root=join(import.meta.dirname,'../..'), workflow=await readFile(join(root,'.github/workflows/release.yml'),'utf8')
  const uses=[workflow,await readFile(join(root,'.github/actions/dot-gate/action.yml'),'utf8')].join('\n').match(/uses: .*/g)
  for(const line of uses) assert.match(line,/^uses: (\.\/\.github\/actions\/dot-gate|actions\/[a-z-]+@[0-9a-f]{40} # v\d+\.\d+\.\d+)$/)
  assert.match(workflow,/^permissions: \{\}$/m)
  assert.doesNotMatch(workflow,/build\.mjs|installers\.mjs|npm (ci|i|install|run)\b/)
  assert.equal(workflow.match(/secrets\./g).length,1)
  const job=name=>workflow.split(/^  (?=[a-z-]+:\n    name:)/m).find(part=>part.startsWith(name+':\n'))
  assert.match(job('sign'),/secrets\.UPDATE_SIGNING_KEY/)
  assert.deepEqual(workflow.match(/environment: .*/g),['environment: release','environment: publish'])
  assert.match(job('sign'),/\n    environment: release\n/)
  // The approval of publishing stands on the check that publishing depends on.
  assert.match(job('gate-release'),/\n    environment: publish\n/); assert.match(job('publish'),/\n    needs: \[check, gate-release\]\n/)
  // Nothing runs outside the public repository: the first job is skipped there, and every other one depends on it.
  assert.match(job('check'),/\n    if: github\.repository == 'icons8\/mogup' && github\.ref == 'refs\/heads\/main'\n/)
  assert.equal(workflow.match(/^    if: /gm).length,1)
  assert.equal(workflow.match(/^    needs: /gm).length,workflow.match(/^    runs-on: /gm).length-1)
  // One person starts, another approves: GitHub's own rule decides that, no step may depend on who it is.
  assert.doesNotMatch(workflow,/github\.(actor|triggering_actor)/)
  // The settings behind that rule are read before anything else and before the key, which never meets the GitHub token.
  const commands=name=>job(name).match(/node release-actions\.mjs .*/g).map(line=>line.split(' ').at(-1))
  assert.deepEqual(commands('check'),['environments','check']); assert.deepEqual(commands('sign'),['environments','sign','attach'])
  for(const name of ['check','sign','publish']) assert.match(job(name),/\n    permissions:\n      actions: read[^\n]*\n      contents: write\n/)
  for(const step of job('sign').split(/^      - /m)) assert(!(step.includes('secrets.') && step.includes('github.token')))
})

test('the rehearsal of the approvals reads no key, writes nothing and checks the environments first',async()=>{
  const workflow=await readFile(join(import.meta.dirname,'../../.github/workflows/release-approval-test.yml'),'utf8')
  assert.match(workflow,/^on: workflow_dispatch$/m); assert.match(workflow,/^permissions: \{\}$/m)
  assert.doesNotMatch(workflow,/secrets|write|dot-gate|inputs\./)
  for(const line of workflow.match(/uses: .*/g)) assert.match(line,/^uses: actions\/[a-z-]+@[0-9a-f]{40} # v\d+\.\d+\.\d+$/)
  const [,first,...others]=workflow.split(/^  (?=[a-z]+:\n    name:)/m)
  assert.match(first,/^environments:\n/); assert.match(first,/node release-actions\.mjs environments\n/)
  assert.match(first,/\n    if: github\.repository == 'icons8\/mogup' && github\.ref == 'refs\/heads\/main'\n/); assert.doesNotMatch(first,/environment: /)
  assert.deepEqual(others.map(job=>job.match(/environment: (.*)/)[1]),['release','publish'])
  for(const job of others) { assert.match(job,/\n    needs: environments\n/); assert.match(job,/\n    permissions: \{\}\n/); assert.doesNotMatch(job,/uses:|token/) }
})
