// The steps of .github/workflows/release.yml: node release-actions.mjs <step>
// Nothing is built here. The files come from a draft release, their hashes from the person who built them.
// Values come from the environment. Uses Node's own modules only, so the job with the signing key installs nothing.
// The Dot compatibility check is the publisher's own and is called unchanged.
import {createPrivateKey,sign} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {appendFileSync,closeSync,openSync} from 'node:fs'
import {mkdir,readFile,readdir,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {setTimeout as wait} from 'node:timers/promises'
import {pathToFileURL} from 'node:url'
import {authentic,channelNumber,compare,digest,FIRST_PUBLIC,message,packageName,packageURL,PUBLIC_URL,RELEASES} from './releases.mjs'
import {parsePublicFeed,PUBLIC_KEY} from './public-feed.mjs'

export const REPOSITORY=new URL(RELEASES).pathname.split('/').slice(1,3).join('/')
export const MAC='Mogup-arm64.dmg', WINDOWS='Mogup-Setup-x64.exe', LINUX='Mogup-amd64.deb'
const hex=(value,size)=>typeof value==='string' && RegExp('^[0-9a-f]{'+size+'}$').test(value)
const same=(a,b)=>JSON.stringify([...a].sort())===JSON.stringify([...b].sort())
const need=(ok,text)=>{ if(!ok) throw Error(text) }
const built=version=>[packageName(version),MAC,WINDOWS,LINUX]
const description=version=>packageName(version)+'.json'

// The hashes as shasum or sha256sum prints them, on one line or several: every built file exactly once.
export function parseSums(text,version) {
  const words=(text||'').trim().split(/\s+/), sums={}
  for(let i=0;i<words.length;i+=2) {
    const name=(words[i+1]||'').replace(/^\*/,'')
    need(hex(words[i],64) && built(version).includes(name) && !Object.hasOwn(sums,name),'The list of SHA-256 is not readable at: '+[words[i],words[i+1]].join(' ').slice(0,100))
    sums[name]=words[i]
  }
  need(same(Object.keys(sums),built(version)),'The list must hold the SHA-256 of exactly '+built(version).join(', '))
  return sums
}

export function checkRequest({version,sums,repository,ref,pub,packages}) {
  need(/^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/.test(version||''),'The version must look like 1.2.0')
  need(channelNumber({url:PUBLIC_URL},version),'Public versions start at '+FIRST_PUBLIC+'. Lower numbers are for private builds.')
  need(repository===REPOSITORY && ref==='refs/heads/main','Releases are made only from the main branch of '+REPOSITORY)
  need(pub,'The update channel is off. Set PUBLIC_KEY in public-feed.mjs first.')
  parsePublicFeed(JSON.stringify({url:PUBLIC_URL,channel:'stable',pub}))
  need(packages.every(found=>found===version),'package.json and package-lock.json must hold version '+version)
  return parseSums(sums,version)
}

// `expected` is the draft the first job looked at: its id and its commit must stay the same until the end.
async function findRelease({version,github,expected}) {
  const found=(await github.releases()).filter(release=>release.tag_name==='v'+version)
  need(found.length===1 && !found[0].prerelease,'There must be exactly one release v'+version+', a draft with the built files')
  const [release]=found, tagged=await github.tag('v'+version)
  if(expected) need(release.id===expected.id && release.target_commitish===expected.commit,'The release v'+version+' was replaced or points to another commit since this run started')
  need(hex(release.target_commitish,40),'The draft must point to a full commit: gh release create --target')
  need(await github.inMain(release.target_commitish),'The draft points to a commit that is not in main')
  need(release.draft ? !tagged : tagged===release.target_commitish,'The tag v'+version+(release.draft ? ' already exists' : ' does not point to the commit of the release'))
  return release
}

// Downloads the release into an empty folder and compares every file with the hashes from the request.
// The signed description is there already if an earlier run got that far. A release that is already published passes
// too, if it is complete, so that an interrupted run can be started again with the same request.
export async function checkRelease({version,sums,pub,dir,github,expected,signed=false}) {
  const release=await findRelease({version,github,expected}), names=release.assets.map(asset=>asset.name)
  const complete=[...built(version),description(version)]
  signed||=!release.draft
  need(same(names,complete) || (!signed && same(names,built(version))),'The release must hold exactly '+(signed?complete:built(version)).join(', '))
  await mkdir(dir,{recursive:true})
  need(!(await readdir(dir)).length,'The folder for the release is not empty')
  for(const {id,name,digest:published} of release.assets) {
    await github.download(id,join(dir,name))
    const bytes=await readFile(join(dir,name)), sha=digest(bytes)
    need(published==='sha256:'+sha,name+' was not downloaded as GitHub describes it')
    if(name===description(version)) checkDescription(JSON.parse(bytes),{version,sha256:sums[packageName(version)],pub})
    else need(sha===sums[name],name+' does not have the SHA-256 from the request')
  }
  return release
}
function checkDescription(meta,{version,sha256,pub}) {
  need(authentic(meta,pub) && meta.version===version && meta.sha256===sha256,'The package has no valid signature')
}

// A pass of the Dot compatibility check holds for the very files it looked at and for a short time: a job waiting for
// approval or started again on its own must not rely on an old answer.
const HOUR=3600000
export function checkGate(gate,{sha256,windows,macos,hours=1,now=Date.now()}) {
  need(gate?.sha256===sha256 && (windows===undefined || gate.windows===windows) && (macos===undefined || gate.macos===macos),'The Dot compatibility check looked at other files')
  need(Number.isSafeInteger(gate.at) && gate.at<=now && now-gate.at<hours*HOUR,'The Dot compatibility check is older than '+hours+' h. Start the release again.')
}

// The key is used here and nowhere else.
export async function signPackage({version,sums,gate,key,pub,dir}) {
  const file=join(dir,packageName(version)), bytes=await readFile(file)
  const meta={version,size:bytes.length,sha256:digest(bytes)}
  need(meta.sha256===sums[packageName(version)],packageName(version)+' does not have the SHA-256 from the request')
  // The signature waits for a person after the check, and it publishes nothing yet.
  checkGate(gate,{...meta,hours:24})
  meta.signature=sign(null,message(meta),key).toString('base64')
  need(authentic(meta,pub),'The signing key does not match PUBLIC_KEY, or the package is too large')
  await writeFile(file+'.json',JSON.stringify(meta))
}

// Adds the signed description to the draft. The signature of the same package is always the same.
export async function attachDescription({version,dir,github,expected}) {
  const path=join(dir,description(version)), sha='sha256:'+digest(await readFile(path))
  const look=()=>findRelease({version,github,expected}), attached=release=>release.assets.find(asset=>asset.name===description(version))
  const release=await look()
  if(!attached(release)) {
    need(release.draft,'The release is published without a signed description')
    await github.upload('v'+version,path)
  }
  need(attached(await look())?.digest===sha,'The release holds another '+description(version))
}

// The second person comes from the settings of the two environments, not from this repository. GitHub creates a missing
// environment on its own, without any rules, and the run would go on alone. Anything missing in the answer is a refusal:
// GitHub returns can_admins_bypass but does not describe it in its documentation.
export async function checkEnvironments(github) {
  for(const name of ['release','publish']) {
    const wrong='The environment "'+name+'" ', read=async(what,look)=>{
      try { return await look(name) } catch { throw Error(wrong+'is missing, or GitHub did not return its '+what) }
    }
    const found=await read('settings',github.environment), rule=found?.protection_rules?.find?.(item=>item.type==='required_reviewers')
    const reviewers=rule?.reviewers
    need(Array.isArray(reviewers) && reviewers.length && reviewers.every(item=>['User','Team'].includes(item?.type) && item.reviewer?.id),wrong+'has no required reviewers')
    need(rule.prevent_self_review===true,wrong+'does not prevent self-review')
    need(found.can_admins_bypass===false,wrong+'lets administrators bypass its rules')
    const {protected_branches:protectedOnes,custom_branch_policies:chosen}=found.deployment_branch_policy??{}
    const open=chosen===true && protectedOnes===false ? await read('branches',github.branchPolicies) : null, only=open?.branch_policies
    need(open?.total_count===1 && only?.length===1 && only[0].name==='main' && only[0].type==='branch',wrong+'must be open to the branch main only')
  }
}

export async function publishRelease(options) {
  const {version,sums,github,gate,expected}=options, release=await checkRelease({...options,signed:true})
  checkGate(gate,{sha256:sums[packageName(version)],windows:sums[WINDOWS],macos:sums[MAC]})
  need((await publishedVersions(github)).every(other=>compare(other,version)<=0),'A newer version is published already')
  const unchanged=now=>same(...[now,release].map(({assets})=>assets.map(asset=>asset.name+' '+asset.digest)))
  await checkEnvironments(github)
  // The download above takes a while. Look once more right before publishing.
  need(unchanged(await findRelease({version,github,expected})),'The files of the release changed while they were being checked')
  if(release.draft) await github.publish(release.id)
  try {
    const published=await findRelease({version,github,expected})
    need(!published.draft && unchanged(published),'the files are not the ones that were checked')
  } catch(error) {
    // GitHub cannot check and publish in one step. A release changed in between is taken back at once.
    const back=await github.withdraw(release.id).then(()=>'It is a draft again.',()=>'It could NOT be taken back: delete it by hand now.')
    throw Error('The release was published wrongly: '+error.message+'. '+back)
  }
}

// A Pages job started again after a later release must not take the channel back.
const publishedVersions=async github=>(await github.releases()).filter(release=>!release.draft && !release.prerelease).map(release=>release.tag_name.replace(/^v/,''))
export async function checkNewest(version,github) {
  const versions=await publishedVersions(github)
  need(versions.includes(version) && versions.every(other=>compare(other,version)<=0),'v'+version+' is not the newest published release')
}

// What an installed app sees, without a GitHub sign-in. A fresh release or page may take a while to appear.
async function eventually(look,{attempts=40,pause=15000}={}) {
  for(let attempt=1;;attempt++) {
    try { return await look() } catch(error) {
      if(attempt>=attempts) throw error
      console.log(error.message+', trying again')
      await wait(pause)
    }
  }
}
export async function checkPublicPackage({meta,request=fetch,...retry}) {
  const url=packageURL({url:PUBLIC_URL},meta.version)
  await eventually(async()=>{
    // Apps follow one redirect, to GitHub's asset domain: see assetRequest in releases.mjs.
    const moved=await request(url,{redirect:'manual',signal:AbortSignal.timeout(30000)})
    need([301,302,303,307,308].includes(moved.status),url+' answers '+moved.status)
    const to=new URL(moved.headers.get('location'),url)
    need(to.protocol==='https:' && to.hostname.endsWith('.githubusercontent.com') && !to.port && !to.username && !to.password,'The package is served from an address that apps refuse')
    const response=await request(to.href,{redirect:'error',signal:AbortSignal.timeout(120000)})
    need(response.status===200,'The package on '+to.hostname+' answers '+response.status)
    const bytes=Buffer.from(await response.arrayBuffer())
    need(bytes.length===meta.size && digest(bytes)===meta.sha256,url+' is not the signed package')
  },retry)
}
export async function checkChannel({meta,pub,request=fetch,...retry}) {
  const url=PUBLIC_URL+'/v1/latest'
  await eventually(async()=>{
    // Apps refuse a redirect here.
    const response=await request(url,{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000)})
    need(response.status===200,url+' answers '+response.status)
    const live=await response.json()
    need(authentic(live,pub) && live.signature===meta.signature && live.version===meta.version && live.sha256===meta.sha256,url+' does not show version '+meta.version+' yet')
  },retry)
  await checkPublicPackage({meta,request,...retry})
}

// GitHub through its command line client, which is installed on the runners.
function gh(args,options={}) {
  return execFileSync('gh',args,{encoding:'utf8',maxBuffer:30*1024*1024,timeout:600000,stdio:['ignore','pipe','inherit'],...options})
}
export const githubClient=repository=>({
  releases:async()=>JSON.parse(gh(['api','--paginate','--slurp','repos/'+repository+'/releases?per_page=100'])).flat(),
  // The commit of a tag, or null.
  tag:async name=>{
    const refs=JSON.parse(gh(['api','repos/'+repository+'/git/matching-refs/tags/'+name]))
    const ref=refs.find(item=>item.ref==='refs/tags/'+name)
    return ref ? ref.object.sha : null
  },
  environment:async name=>JSON.parse(gh(['api','repos/'+repository+'/environments/'+name])),
  branchPolicies:async name=>JSON.parse(gh(['api','repos/'+repository+'/environments/'+name+'/deployment-branch-policies?per_page=100'])),
  inMain:async commit=>['ahead','identical'].includes(gh(['api','repos/'+repository+'/compare/'+commit+'...main?per_page=1','--jq','.status']).trim()),
  download:async(id,path)=>{
    const file=openSync(path,'wx',0o600)
    try { gh(['api','repos/'+repository+'/releases/assets/'+id,'--header','Accept: application/octet-stream'],{stdio:['ignore',file,'inherit']}) } finally { closeSync(file) }
  },
  upload:async(tag,path)=>{ gh(['release','upload',tag,path,'--repo',repository]) },
  publish:async id=>{ gh(['api','--method','PATCH','repos/'+repository+'/releases/'+id,'-F','draft=false','-f','make_latest=true']) },
  withdraw:async id=>{ gh(['api','--method','PATCH','repos/'+repository+'/releases/'+id,'-F','draft=true']) },
})

const readDescription=async version=>JSON.parse(await readFile(join('dist',description(version)),'utf8'))
const steps={
  async environments() { await checkEnvironments(githubClient(REPOSITORY)) },
  async check({VERSION:version,SUMS:text,GITHUB_REPOSITORY:repository,GITHUB_REF:ref,GITHUB_STEP_SUMMARY:summary,GITHUB_OUTPUT:output}) {
    const [own,lock]=await Promise.all(['package.json','package-lock.json'].map(async file=>JSON.parse(await readFile(file,'utf8'))))
    const sums=checkRequest({version,sums:text,repository,ref,pub:PUBLIC_KEY,packages:[own.version,lock.version,lock.packages[''].version]})
    const release=await checkRelease({version,sums,pub:PUBLIC_KEY,dir:'dist',github:githubClient(REPOSITORY)})
    appendFileSync(output,'release='+JSON.stringify({id:release.id,commit:release.target_commitish})+'\n')
    // For the person who approves the next steps: not the one who started the run.
    appendFileSync(summary,'Mogup '+version+', commit '+release.target_commitish+'. The files of the release have the hashes from the request:\n\n'+
      Object.entries(sums).map(([name,sha])=>'- '+name+' `'+sha+'`\n').join('')+'\nBefore you approve, compare them with the files on your own computer, not with the draft. '+
      'The person who started this run must have compared '+packageName(version)+' with a second build of this commit in compare-packages.mjs.\n')
  },
  // The publisher's own check, on the terms it sets: before signing without installers, before publishing with them.
  async gate({VERSION:version,SUMS:text,INSTALLERS:installers,GITHUB_OUTPUT:output}) {
    const {assertOrdinaryPromotion}=await import('./dot-promotion-gate.mjs')
    const sums=parseSums(text,version), editor='dist/'+packageName(version)
    const natives=installers==='true' ? {macos:sums[MAC],windows:sums[WINDOWS]} : null
    const {sha256}=await assertOrdinaryPromotion({editor,version,body:await readFile(editor),pub:PUBLIC_KEY,installers:natives,
      readChannelHead:()=>fetch(PUBLIC_URL+'/v1/latest',{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(30000)})})
    appendFileSync(output,'passed='+JSON.stringify({sha256,...natives,at:Date.now()})+'\n')
  },
  async sign({VERSION:version,SUMS:text,GATE:gate,UPDATE_SIGNING_KEY:secret}) {
    need(secret,'The secret UPDATE_SIGNING_KEY is missing in the environment "release"')
    let key
    // An error here could quote the key.
    try { key=createPrivateKey(Buffer.from(secret.trim(),'base64')) } catch { throw Error('UPDATE_SIGNING_KEY is not a private key: PKCS8 PEM in Base64, one line') }
    await signPackage({version,sums:parseSums(text,version),gate:JSON.parse(gate),key,pub:PUBLIC_KEY,dir:'dist'})
  },
  async attach({VERSION:version,RELEASE:release}) { await attachDescription({version,expected:JSON.parse(release),dir:'dist',github:githubClient(REPOSITORY)}) },
  async publish({VERSION:version,SUMS:text,GATE:gate,RELEASE:release}) {
    await publishRelease({version,sums:parseSums(text,version),gate:JSON.parse(gate),expected:JSON.parse(release),pub:PUBLIC_KEY,dir:'dist',github:githubClient(REPOSITORY)})
  },
  async 'check-package'({VERSION:version,GATE:gate}) {
    const meta=await readDescription(version)
    checkGate(JSON.parse(gate),meta)
    await checkNewest(version,githubClient(REPOSITORY))
    await checkPublicPackage({meta})
  },
  async 'check-channel'({VERSION:version}) { await checkChannel({pub:PUBLIC_KEY,meta:await readDescription(version)}) },
}

if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const [step,...rest]=process.argv.slice(2)
  try {
    need(Object.hasOwn(steps,step) && !rest.length,'Usage: node release-actions.mjs '+Object.keys(steps).join('|'))
    await steps[step](process.env)
    console.log(step+': done')
  } catch(error) {
    console.error('::error::'+error.message.replaceAll('%','%25').replaceAll('\r','%0D').replaceAll('\n','%0A'))
    process.exitCode=1
  }
}
