// Run on the owner's Mac. Never copy either the signing key or a GitHub token to the client.
import {sign} from 'node:crypto'
import {readFile,writeFile,mkdtemp,rm} from 'node:fs/promises'
import {join} from 'node:path'
import {homedir,tmpdir} from 'node:os'
import {execFileSync} from 'node:child_process'
import {authentic,channelId,channelNumber,message,digest,FIRST_PUBLIC} from './releases.mjs'
import {assertOrdinaryPromotion} from './dot-promotion-gate.mjs'
import {names,publishInstallers} from './install-feed.mjs'
import {publisherConfig} from './publisher-config.mjs'
const home=join(homedir(),'.mogup')
const [mode,version,...args]=process.argv.slice(2)
if(args.length||!['sign','release','mirror'].includes(mode)||!/^\d+\.\d+\.\d+$/.test(version)) throw Error('publish.mjs sign|release|mirror X.Y.Z')
const {repository:repo,downloads}=publisherConfig(['repository','downloads'])
const tag='v'+version
const feed=JSON.parse(await readFile(join(home,'release-channel.json')))
if(!channelNumber(feed,version))throw Error('The number '+version+' belongs to the other channel: public versions start at '+FIRST_PUBLIC+', private ones stay below')
const file='editor-'+version+'.asar'
const gh=(...args)=>execFileSync('gh',[...args,'--repo',repo],{encoding:'utf8',timeout:600000})
const editor='dist/'+file
const bytes=await readFile(editor)
const gate=(installers=null)=>assertOrdinaryPromotion({editor,body:bytes,version,pub:feed.pub,installers,readChannelHead:()=>fetch(feed.url+'/v1/latest',{headers:{'x-mogup-channel':feed.channel},signal:AbortSignal.timeout(30000),redirect:'error'})})
if(mode==='sign'){
  await gate()
  const meta={version,size:bytes.length,sha256:digest(bytes)}
  meta.signature=sign(null,message(meta),await readFile(join(home,'release-signing.pem'))).toString('base64')
  if(!authentic(meta,feed.pub)) throw Error('Signing key mismatch')
  await writeFile('dist/'+file+'.json',JSON.stringify(meta))
} else {
  const installers=names.map(n=>'dist/'+n)
  const hashes=JSON.parse(await readFile('dist/paired-'+version+'.json'))
  for(const path of ['dist/'+file,...installers])
    if(digest(await readFile(path))!==hashes[path])throw Error('Rebuild the installers for '+version)
  if(hashes.channel!==channelId(feed))throw Error('The installers were built for another update channel. Build them with --private-channel')
  const native={macos:hashes['dist/'+names[0]],windows:hashes['dist/'+names[1]]}
  const signedMetaBytes=await readFile(editor+'.json'),metaAtGate=JSON.parse(signedMetaBytes)
  if(metaAtGate.version!==version||!authentic(metaAtGate,feed.pub)||metaAtGate.size!==bytes.length||metaAtGate.sha256!==digest(bytes)||hashes[editor]!==metaAtGate.sha256)throw Error('Invalid local package')
  await gate(native)
  if(execFileSync('gh',['repo','view',repo,'--json','visibility','--jq','.visibility'],{encoding:'utf8'}).trim()!=='PRIVATE') throw Error('Release repository must be private')
  if(mode==='release'){
    const assets=[editor,editor+'.json'],expectedAssets=new Map([[editor,metaAtGate.sha256],[editor+'.json',digest(signedMetaBytes)]])
    for(const path of installers){
      const image=await readFile(path);if(digest(image)!==hashes[path])throw Error('Installer changed after preflight')
      const signature=Buffer.from(sign(null,image,await readFile(join(home,'release-signing.pem'))).toString('base64'))
      expectedAssets.set(path,hashes[path]);expectedAssets.set(path+'.sig',digest(signature));await writeFile(path+'.sig',signature)
      assets.push(path,path+'.sig')
    }
    gh('release','create',tag,'--draft','--title','Mogup '+version,'--notes','Full editor. Windows x64: Mogup-Setup-x64.exe. Mac with Apple silicon: Mogup-arm64.dmg. Debian x64: Mogup-amd64.deb. The ASAR package is for automatic updates.',...assets)
    // Re-read actual draft hashes before making it discoverable to ordinary users.
    const draft=JSON.parse(gh('release','view',tag,'--json','isDraft,assets'))
    if(!draft.isDraft||draft.assets.length!==assets.length)throw Error('Incomplete draft')
    for(const path of assets){
      const a=draft.assets.filter(x=>x.name===path.slice(5))
      const expected=expectedAssets.get(path)
      if(a.length!==1||a[0].digest!=='sha256:'+expected)throw Error('Draft asset mismatch')
    }
    await gate(native)
    gh('release','edit',tag,'--draft=false')
  }
  const dir=await mkdtemp(join(tmpdir(),'mogup-release-'))
  try{
    if(gh('release','view',tag,'--json','isDraft,isPrerelease','--jq','.isDraft or .isPrerelease').trim()!=='false') throw Error('Not stable')
    const remote=JSON.parse(gh('release','view',tag,'--json','assets')).assets
    for(const name of names)if(!remote.some(a=>a.name===name && a.digest==='sha256:'+hashes['dist/'+name]))throw Error('Missing or incorrect '+name)
    gh('release','download',tag,'--dir',dir,'--pattern',file,'--pattern',file+'.json')
    const body=await readFile(join(dir,file))
    const meta=JSON.parse(await readFile(join(dir,file+'.json')))
    if(meta.version!==version || !authentic(meta,feed.pub) || digest(body)!==meta.sha256 || meta.sha256!==hashes['dist/'+file])throw Error('GitHub asset mismatch')
    await gate(native)
    await publishInstallers({version,feed,downloads,expectedHashes:Object.fromEntries(names.map(n=>[n,hashes['dist/'+n]])),beforeActivate:()=>gate(native),key:await readFile(join(home,'release-signing.pem'))})
    const headers={'x-mogup-channel':feed.channel}
    const request=(name,options={})=>fetch(feed.url+'/v1/'+name,{headers,signal:AbortSignal.timeout(120000),redirect:'error',...options})
    await gate(native)
    const res=await request('latest',{method:'POST',headers:{...headers,'x-mogup-release':JSON.stringify(meta)},body})
    if(![201,409].includes(res.status))throw Error('Mirror HTTP '+res.status)
    const latest=await (await request('latest')).json()
    if(latest.signature!==meta.signature || digest(Buffer.from(await (await request(version)).arrayBuffer()))!==meta.sha256) throw Error('Mirror verification failed')
    console.log('Verified GitHub and signed feed',version)
  } finally {await rm(dir,{recursive:true,force:true})}
}
