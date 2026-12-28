import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import {EventEmitter} from 'node:events'
import {generateKeyPairSync,sign} from 'node:crypto'
import {mkdir,mkdtemp,readFile,readdir,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {runInNewContext} from 'node:vm'
import {available,channelNumber,digest,FIRST_PUBLIC,message,packageFolder,packageURL,PACKAGE_LIMIT,privateChannel,PUBLIC_URL,releaseNotice,systemUpdateRequest,updates} from './releases.mjs'
import {releaseFolder} from './release-folder.mjs'
import {buildFeed,parsePublicFeed,PUBLIC_KEY} from './public-feed.mjs'

const ASSETS='https://release-assets.githubusercontent.com'
const pair=()=>{
  const {privateKey,publicKey}=generateKeyPairSync('ed25519')
  return {privateKey,pub:publicKey.export({type:'spki',format:'der'}).toString('base64')}
}
// Stands in for Electron's net: sends every https address to the local server and
// reports redirects the way ClientRequest does.
function localNet(port) {
  const open=(url,headers,onResponse,onError)=>{
    const u=new URL(url)
    return http.get({port,host:'127.0.0.1',path:u.pathname+u.search,headers:{...headers,'x-host':u.origin}},onResponse).on('error',()=>onError(Error('net::ERR_CONNECTION_REFUSED')))
  }
  return {
    fetch:(url,{headers,redirect,credentials})=>new Promise((resolve,reject)=>{
      assert.equal(redirect,'error'); assert.equal(credentials,'omit')
      open(url,headers,async res=>{
        if(res.statusCode>=300 && res.statusCode<400) { res.resume(); return reject(Error('redirect')) }
        const parts=[]; for await(const c of res) parts.push(c)
        resolve(new Response(Buffer.concat(parts),{status:res.statusCode}))
      },reject)
    }),
    request:options=>{
      assert.equal(options.redirect,'manual'); assert.equal(options.credentials,'omit')
      const r=new EventEmitter()
      let next,current,aborted=false
      const go=url=>{
        current=open(url,{},res=>{
          if(aborted) return res.destroy()
          if(res.statusCode<300 || res.statusCode>=400) return r.emit('response',res)
          res.resume(); next=null
          const location=new URL(res.headers.location,url).href
          r.emit('redirect',res.statusCode,'GET',location,res.headers)
          if(next) go(location)
          else if(!aborted) r.emit('error',Error('Redirect was cancelled'))
        },e=>{ if(!aborted) r.emit('error',e) })
      }
      r.followRedirect=()=>{next=true}
      r.abort=()=>{aborted=true;current?.destroy()}
      r.end=()=>go(options.url)
      return r
    },
  }
}
async function channel(t) {
  const root=await mkdtemp(join(tmpdir(),'mogup-channel-'))
  const source=join(root,'dist'), out=join(root,'site'), dir=join(root,'profile')
  await mkdir(source)
  const keys=pair(), hits=[]
  let fault=null, location=null
  const server=http.createServer(async (req,res)=>{
    const origin=req.headers['x-host'], path=req.url.split('?')[0]
    hits.push({origin,path,channel:req.headers['x-mogup-channel']})
    try {
      if(origin==='https://icons8.github.io') {
        const body=await readFile(join(out,'gh-pages',path.replace(/^\/mogup\//,'')))
        return res.writeHead(200,{'content-length':body.length}).end(body)
      }
      const asset=path.match(/^\/icons8\/mogup\/releases\/download\/(v[^/]+\/[^/]+)$/)
      if(origin==='https://github.com' && asset) {
        await readFile(join(out,'releases',asset[1]))
        return res.writeHead(302,{location:location||ASSETS+'/'+asset[1]+'?sp=r'}).end()
      }
      if(!origin.endsWith('.githubusercontent.com')) return res.writeHead(200).end('foreign')
      const body=await readFile(join(out,'releases',path))
      if(fault) return fault(res,body)
      res.writeHead(200,{'content-length':body.length}).end(body)
    } catch { res.writeHead(404).end() }
  })
  await new Promise(r=>server.listen(0,'127.0.0.1',r))
  const stop=()=>new Promise(r=>{server.close(r);server.closeAllConnections()})
  t.after(async()=>{await stop();await rm(root,{recursive:true,force:true})})
  const feed=parsePublicFeed(JSON.stringify({url:PUBLIC_URL,channel:'stable',pub:keys.pub}))
  const net=localNet(server.address().port)
  const build=async(version,body=Buffer.alloc(300000,version),key=keys.privateKey)=>{
    const meta={version,size:body.length,sha256:digest(body)}
    meta.signature=sign(null,message(meta),key).toString('base64')
    await writeFile(join(source,'editor-'+version+'.asar'),body)
    await writeFile(join(source,'editor-'+version+'.asar.json'),JSON.stringify(meta))
  }
  return {
    source,out,dir,feed,build,stop,hits,net,
    latest:join(out,'gh-pages/v1/latest'),
    fail:f=>{fault=f},
    redirect:to=>{location=to},
    release:version=>releaseFolder({version,pub:keys.pub,source,out}),
    client:(version,options)=>updates({dir,version,feed,request:systemUpdateRequest(net,feed),restart:async()=>true,...options}),
    boot:version=>available(dir,version,keys.pub),
    staged:()=>readdir(dir).catch(()=>[]),
  }
}

test('an old version updates to the new one: description from Pages, package from Releases',async t=>{
  const c=await channel(t)
  await c.build('1.0.0'); await c.release('1.0.0')
  assert.deepEqual(await c.client('1.0.0').check(),{status:'current'})
  await c.build('1.0.1'); await c.release('1.0.1')
  assert.deepEqual((await readdir(join(c.out,'releases'))).sort(),['v1.0.0','v1.0.1'])
  assert.deepEqual(await readdir(join(c.out,'gh-pages/v1')),['latest'])
  c.hits.length=0
  const client=c.client('1.0.0')
  assert.deepEqual(await client.check(),{status:'ready',latest:'1.0.1'})
  // The channel header stays on Pages.
  assert.deepEqual(c.hits,[
    {origin:'https://icons8.github.io',path:'/mogup/v1/latest',channel:'stable'},
    {origin:'https://github.com',path:'/icons8/mogup/releases/download/v1.0.1/editor-1.0.1.asar',channel:undefined},
    {origin:ASSETS,path:'/v1.0.1/editor-1.0.1.asar',channel:undefined},
  ])
  assert.deepEqual(await client.install(),{status:'restarting'})
  const next=await c.boot('1.0.0')
  assert.equal(next.version,'1.0.1')
  assert.equal(next.trial,true)
  assert.deepEqual(await readFile(next.file),Buffer.alloc(300000,'1.0.1'))
  await next.accept()
  assert.equal((await c.boot('1.0.0')).trial,false)
})

test('a redirect is followed once and only to a GitHub asset host',async t=>{
  const c=await channel(t)
  await c.build('1.0.1'); await c.release('1.0.1')
  const path='/v1.0.1/editor-1.0.1.asar'
  for(const to of [
    'https://evil.example'+path,
    'https://evilgithubusercontent.com'+path,
    'https://githubusercontent.com'+path,
    'https://githubusercontent.com.evil.com'+path,
    'https://release-assets.githubusercontent.com.evil.com'+path,
    'https://evil.com/.githubusercontent.com'+path,
    'https://evil.com?.githubusercontent.com',
    'https://evil.com#.githubusercontent.com',
    'http://release-assets.githubusercontent.com'+path,
    'https://release-assets.githubusercontent.com:8443'+path,
    'https://user:pass@release-assets.githubusercontent.com'+path,
    'https://github.com/other/repo',
  ]) {
    c.hits.length=0; c.redirect(to)
    assert.equal((await c.client('1.0.0').check()).status,'offline',to)
    assert.equal(c.hits.length,2,to+' must not be requested')
    assert.deepEqual(await c.staged(),[])
  }
  // The second redirect is refused even to the same host.
  c.redirect(null); c.hits.length=0
  c.fail(res=>res.writeHead(302,{location:ASSETS+path}).end())
  assert.equal((await c.client('1.0.0').check()).status,'offline')
  assert.equal(c.hits.length,3)
  assert.deepEqual(await c.staged(),[])
  // GitHub may move the assets to another subdomain.
  c.fail(null); c.redirect('https://objects.githubusercontent.com'+path)
  assert.equal((await c.client('1.0.0').check()).status,'ready')
})

test('a redirect of the version file is refused',async t=>{
  const c=await channel(t)
  const net={request(){assert.fail()},fetch:async()=>({status:302})}
  await assert.rejects(systemUpdateRequest(net,c.feed)(PUBLIC_URL+'/v1/latest',{headers:{'x-mogup-channel':'stable'}}),/REDIRECT_REFUSED/)
})

test('only the exact package address of a valid version is requested, without headers',async t=>{
  const c=await channel(t), request=systemUpdateRequest({fetch(){assert.fail()},request(){assert.fail()}},c.feed)
  const good=packageURL(c.feed,'1.0.1')
  for(const url of [good+'?a=1',good+'/x',good.replace('/v1.0.1/','/v1.0.2/'),good.replace('icons8','other'),good.replace('https','http'),
    packageURL(c.feed,'01.0.1'),packageURL(c.feed,'../1'),PUBLIC_URL+'/v1/1.0.1',PUBLIC_URL+'/other'])
    await assert.rejects(request(url,{headers:{}}),/REFUSED/,url)
  await assert.rejects(request(good,{headers:{'x-mogup-channel':'stable'}}),/HEADER_REFUSED/)
})

test('a broken download or a corrupted file stages nothing, the next check recovers',async t=>{
  const c=await channel(t)
  await c.build('1.0.1'); await c.release('1.0.1')
  const faults={
    'connection lost':(res,body)=>{res.writeHead(200,{'content-length':body.length});res.write(body.subarray(0,100000),()=>res.destroy())},
    'short file':(res,body)=>res.end(body.subarray(1)),
    'extra byte':(res,body)=>res.end(Buffer.concat([body,Buffer.from('x')])),
    'changed byte':(res,body)=>{body[5]^=1;res.end(body)},
    'server error':res=>res.writeHead(503).end(),
    'missing file':res=>res.writeHead(404).end(),
  }
  for(const [name,fault] of Object.entries(faults)) {
    c.fail(fault)
    const {status}=await c.client('1.0.0').check()
    assert.match(status,/^(error|offline|unavailable)$/,name)
    assert.deepEqual(await c.staged(),[],name)
    assert.equal(await c.boot('1.0.0'),undefined,name)
  }
  c.fail(null)
  assert.equal((await c.client('1.0.0').check()).status,'ready')
})

test('a slow download is finished, one that stands still is stopped',async t=>{
  const c=await channel(t)
  await c.build('1.0.1'); await c.release('1.0.1')
  // Every limit of the whole request runs 300 times faster here, so these 1.2 seconds stand for six minutes.
  const timeout=AbortSignal.timeout
  t.mock.method(AbortSignal,'timeout',ms=>timeout.call(AbortSignal,ms/300))
  c.fail(async (res,body)=>{
    res.writeHead(200,{'content-length':body.length})
    for(let at=0;at<body.length;at+=25000) { res.write(body.subarray(at,at+25000)); await new Promise(r=>setTimeout(r,100)) }
    res.end()
  })
  assert.deepEqual(await c.client('1.0.0',{wait:1500000,stall:1000}).check(),{status:'ready',latest:'1.0.1'})
  t.mock.restoreAll()
  await rm(c.dir,{recursive:true})
  let sent
  c.fail((res,body)=>{res.writeHead(200,{'content-length':body.length});res.write(body.subarray(0,50000));sent=res})
  assert.notEqual((await c.client('1.0.0',{stall:400}).check()).status,'ready')
  assert.deepEqual(await c.staged(),[])
  if(!sent.closed) await new Promise(r=>sent.once('close',r))
})

test('a foreign or edited signature is refused by the client and by the folder script',async t=>{
  const c=await channel(t)
  await c.build('1.0.1'); await c.release('1.0.1')
  const good=JSON.parse(await readFile(c.latest,'utf8'))
  const foreign={...good,signature:sign(null,message(good),pair().privateKey).toString('base64')}
  c.hits.length=0
  for(const meta of [foreign,{...good,version:'9.0.0'},{...good,size:good.size-1},{...good,size:PACKAGE_LIMIT+1},{...good,signature:''}]) {
    await writeFile(c.latest,JSON.stringify(meta))
    assert.deepEqual(await c.client('1.0.0').check(),{status:'error'})
    assert.deepEqual(await c.staged(),[])
  }
  assert(c.hits.every(h=>h.origin==='https://icons8.github.io'),'no package is requested before the signature is checked')
  await writeFile(c.latest,JSON.stringify(good))
  await c.build('1.0.2',undefined,pair().privateKey)
  await assert.rejects(c.release('1.0.2'),/does not match the public key/)
  await c.build('1.0.2'); await writeFile(join(c.source,'editor-1.0.2.asar'),'changed')
  await assert.rejects(c.release('1.0.2'),/changed after it was signed/)
  await c.build('1.0.0')
  await assert.rejects(c.release('1.0.0'),/already holds version 1\.0\.1/)
  await c.build('1.0.1',Buffer.from('other bytes'))
  await assert.rejects(c.release('1.0.1'),/already holds version 1\.0\.1/)
  assert.deepEqual(JSON.parse(await readFile(c.latest,'utf8')),good)
})

test('Pages before the first update or an unreachable address leave the app working',async t=>{
  const c=await channel(t)
  assert.deepEqual(await c.client('1.0.0').check(),{status:'empty'})
  await c.stop()
  assert.deepEqual(await c.client('1.0.0').check(),{status:'offline'})
  assert.deepEqual(await c.staged(),[])
  assert.equal(await c.boot('1.0.0'),undefined)
})

test('a newer installer on GitHub is announced when the channel has nothing newer',async()=>{
  const {privateKey,pub}=pair(), feed={url:PUBLIC_URL,channel:'stable',pub}
  const run=async(answer,latest,noticeFor=true)=>{
    let asked=0
    const notice=releaseNotice({version:'1.0.0',request:async()=>{asked++;return Response.json({tag_name:latest})}})
    const u=updates({dir:join(tmpdir(),'mogup-no-such-folder'),version:'1.0.0',feed,request:async()=>answer(),restart:async()=>true,...noticeFor&&{notice}})
    const result=await u.check()
    assert.deepEqual(u.state(),result)
    return [result,asked]
  }
  const missing=()=>new Response('no',{status:404}), broken=()=>new Response('no',{status:500}), offline=()=>{throw Error('offline')}
  for(const answer of [missing,broken,offline]) assert.deepEqual(await run(answer,'v1.0.1'),[{status:'release',latest:'1.0.1'},1])
  assert.deepEqual(await run(missing,'v1.0.0'),[{status:'empty'},1])
  assert.deepEqual(await run(offline,'v1.0.0'),[{status:'offline'},1])
  assert.deepEqual(await run(missing,'v1.0.1',false),[{status:'empty'},0])
  // The signed version is already installed, and a fix came out as an installer only.
  const meta={version:'1.0.0',size:1,sha256:digest(Buffer.from('x'))}
  meta.signature=sign(null,message(meta),privateKey).toString('base64')
  const same=()=>Response.json(meta)
  assert.deepEqual(await run(same,'v1.0.1'),[{status:'release',latest:'1.0.1'},1])
  assert.deepEqual(await run(same,'v1.0.0'),[{status:'current'},1])
  // A description that fails its signature check stays an error. The number comes from GitHub, never from the description.
  const foreign=()=>Response.json({version:'9.0.0',url:'https://evil.example',signature:'x'})
  assert.deepEqual(await run(foreign,'v1.0.1'),[{status:'error',latest:'1.0.1'},1])
  assert.deepEqual(await run(foreign,'v1.0.0'),[{status:'error'},1])
  assert.deepEqual(await run(foreign,'v1.0.1',false),[{status:'error'},0])
})

test('an update that cannot arrive, be saved or open here leads to the installer',async t=>{
  const c=await channel(t)
  await c.build('1.0.1'); await c.release('1.0.1')
  const check=(options={})=>c.client('1.0.0',{notice:releaseNotice({version:'1.0.0',request:async()=>Response.json({tag_name:'v1.0.1'})}),...options}).check()
  const late=async()=>{throw new DOMException('timeout','TimeoutError')}
  assert.deepEqual(await check({request:late}),{status:'release',latest:'1.0.1'})
  assert.deepEqual(await c.client('1.0.0',{request:late}).check(),{status:'offline'})
  c.fail((res,body)=>{res.writeHead(200,{'content-length':body.length});res.write(body.subarray(0,50000))})
  assert.deepEqual(await check({stall:200}),{status:'release',latest:'1.0.1'})
  const error={status:'error',latest:'1.0.1'}
  c.fail((res,body)=>{body[5]^=1;res.end(body)})
  assert.deepEqual(await check(),error)
  assert.deepEqual(await c.staged(),[])
  c.fail(null)
  await writeFile(join(c.dir,'file'),'')
  assert.deepEqual(await check({dir:join(c.dir,'file','inside')}),error)
  assert.equal((await check()).status,'ready')
  for(let launch=1;launch<3;launch++) assert((await available(c.dir,'1.0.0',c.feed.pub,{twice:true})).trial)
  assert.deepEqual(await check(),error)
  assert.equal(await available(c.dir,'1.0.0',c.feed.pub,{twice:true}),undefined)
})

test('Settings show the link for a newer release and for an error with one, and take the address from nowhere else',async()=>{
  const settings=await readFile(new URL('../../src/settings.js',import.meta.url),'utf8')
  const [,hidden]=settings.match(/\$\('#newVersion'\)\.hidden=(.+)/)
  const shown=data=>!runInNewContext(hidden,{data})
  assert.deepEqual([{status:'release',latest:'1.0.1'},{status:'error',latest:'1.0.1'}].map(shown),[true,true])
  for(const status of ['idle','checking','empty','current','offline','unavailable','error']) assert.equal(shown({status}),false,status)
  for(const status of ['downloading','ready']) assert.equal(shown({status,latest:'1.0.1'}),false,status)
  assert.match(settings,/const releasesPage='https:\/\/github\.com\/icons8\/mogup\/releases'\n/)
  assert.match(settings,/id="newVersion" hidden href="'\+releasesPage\+'"/)
})

test('the only address with a path is the pinned one',()=>{
  const {pub}=pair(), parse=url=>parsePublicFeed(JSON.stringify({url,channel:'stable',pub}))
  assert.equal(parse(PUBLIC_URL).url,'https://icons8.github.io/mogup')
  for(const url of [PUBLIC_URL+'/',PUBLIC_URL+'/v1',PUBLIC_URL+'?a=1',PUBLIC_URL+'#a','https://icons8.github.io','https://icons8.github.io/Mogup',
    'https://icons8.github.io/other','http://icons8.github.io/mogup','https://icons8.github.io:443/mogup','https://icons8.github.io:8443/mogup',
    'https://user:pass@icons8.github.io/mogup','https://icons8.github.io/x/../mogup','https://icons8.github.io.evil.example/mogup','https://updates.fixture.invalid'])
    assert.throws(()=>parse(url),/INVALID_PUBLIC/,url)
  assert.throws(()=>parsePublicFeed(JSON.stringify({url:PUBLIC_URL,channel:'stable',pub}),{synthetic:true}),/INVALID_PUBLIC/)
})

test('a build has a channel only when one is configured',async()=>{
  const {pub}=pair(), args=['node','build.mjs'], configured={url:PUBLIC_URL,channel:'stable',pub}
  assert.equal(await buildFeed(args,{configured:null}),null)
  assert.deepEqual(await buildFeed(args,{configured}),configured)
  assert.equal(await buildFeed([...args,'--no-channel'],{configured}),null)
  // A configured address passes the same checks as --public-feed.
  await assert.rejects(buildFeed(args,{configured:{...configured,url:'https://unknown.invalid'}}),/INVALID_PUBLIC/)
  for(const bad of [['--no-channel','--public-feed=a.json'],['--public-feed'],['--public-feed='],['--public-feed=missing.json']])
    await assert.rejects(buildFeed([...args,...bad],{configured:null}),/INVALID_PUBLIC/)
  await assert.rejects(buildFeed(args,{synthetic:true,configured:null}),/INVALID_PUBLIC/)
})

test('without a channel only the number of the latest release is read, failures stay silent',async()=>{
  const calls=[]
  const notice=answer=>releaseNotice({version:'1.0.9',request:async(url,options)=>{calls.push([url,options]);return answer()}})
  const tag=name=>()=>Response.json({tag_name:name,assets:[{browser_download_url:'https://evil.invalid'}]})
  for(const [answer,expected] of [
    [tag('v1.0.10'),{status:'release',latest:'1.0.10'}],
    [tag('v1.0.9'),{status:'manual'}],[tag('v1.0.8'),{status:'manual'}],
    [tag('v2.0.0<b>'),{status:'manual'}],[tag(null),{status:'manual'}],[tag(7),{status:'manual'}],
    [()=>new Response('no',{status:404}),{status:'manual'}],
    [()=>new Response('not json'),{status:'manual'}],
    [()=>{throw Error('offline')},{status:'manual'}],
  ]) {
    const n=notice(answer)
    assert.deepEqual(n.state(),{status:'manual'})
    assert.deepEqual(await n.check(),expected)
    assert.deepEqual(n.state(),expected)
    assert.deepEqual(await n.install(),{status:'error'})
  }
  assert.equal(calls.length,9)
  assert(calls.every(([url,o])=>url==='https://api.github.com/repos/icons8/mogup/releases/latest'&&o.credentials==='omit'&&o.redirect==='error'))
})

test('only the feed of a private build gives the editor the Dot API, which is what shows Dot',async()=>{
  const feed={url:'https://relay.fixture.invalid',channel:'opaque-channel-id',pub:pair().pub}
  assert.equal(privateChannel(feed),true)
  const args=['node','build.mjs']
  assert.equal(privateChannel(await buildFeed(args)),false)
  assert.equal(privateChannel(await buildFeed([...args,'--no-channel'])),false)
  for(const unclear of [undefined,{},{...feed,url:PUBLIC_URL},{...feed,url:'http://relay.fixture.invalid'},{...feed,channel:''},{...feed,pub:undefined},{url:feed.url}])
    assert.equal(privateChannel(unclear),false)
  const main=await readFile(new URL('./main.mjs',import.meta.url),'utf8'), preload=await readFile(new URL('../../server/dot-preload.cjs',import.meta.url),'utf8')
  const [,list]=main.match(/additionalArguments:(\[.+\]) \}/)
  for(const [given,shown] of [[feed,true],[{...feed,url:PUBLIC_URL},false],[null,false]]) {
    const argv=runInNewContext(list,{feed:given,privateChannel}), exposed=[]
    runInNewContext(preload,{process:{argv},require:()=>({contextBridge:{exposeInMainWorld:name=>exposed.push(name)},ipcRenderer:{}})})
    assert.deepEqual(exposed,['mogupLocalScene','mogupStorage','mogupExit',...(shown?['mogupDot']:[])])
  }
})

test('a private build takes its channel from the publisher settings and never names it in an error',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'mogup-private-')), privateFile=join(dir,'release-channel.json')
  try {
    const {pub}=pair(), feed={url:'https://relay.fixture.invalid',channel:'opaque-channel-id',pub}, args=['node','build.mjs','--private-channel']
    await writeFile(privateFile,JSON.stringify(feed))
    assert.deepEqual(await buildFeed(args,{privateFile}),feed)
    for(const extra of ['--no-channel','--public-feed=a.json']) await assert.rejects(buildFeed([...args,extra],{privateFile}),/INVALID_PUBLIC/)
    await assert.rejects(buildFeed(args,{privateFile,synthetic:true}),/INVALID_PUBLIC/)
    await assert.rejects(buildFeed(['--private-channel=x'],{privateFile}),/INVALID_PUBLIC/)
    for(const change of [{url:PUBLIC_URL},{url:'http://relay.fixture.invalid'},{url:feed.url+'/'},{channel:''},{channel:'opaque-channel-id\n'},{pub:PUBLIC_KEY},{pub:'secret'}]) {
      await writeFile(privateFile,JSON.stringify({...feed,...change}))
      await assert.rejects(buildFeed(args,{privateFile}),e=>/^INVALID_PRIVATE/.test(e.message) && !/relay\.fixture|opaque|secret/.test(e.message))
    }
    await assert.rejects(buildFeed(args,{privateFile:join(dir,'none.json')}),/no file/)
  } finally { await rm(dir,{recursive:true,force:true}) }
})

test('private and public builds share a profile without breaking each other',async()=>{
  const profile=await mkdtemp(join(tmpdir(),'mogup-profile-'))
  try {
    const own=pair(), open=pair(), relay={url:'https://relay.fixture.invalid',pub:own.pub}, pages={url:PUBLIC_URL,pub:open.pub}
    const accept=async(feed,key,version)=>{
      const dir=join(profile,packageFolder(feed)), body=Buffer.from('editor '+version), meta={version,size:body.length,sha256:digest(body)}
      meta.signature=sign(null,message(meta),key.privateKey).toString('base64')
      await mkdir(dir,{recursive:true})
      await writeFile(join(dir,version+'.asar'),body); await writeFile(join(dir,version+'.json'),JSON.stringify(meta)); await writeFile(join(dir,version+'.ok'),'')
    }
    const start=(feed,base)=>available(join(profile,packageFolder(feed)),base,feed.pub)
    await accept(relay,own,'0.2.67')
    // The installed private app keeps its folder and its key, whatever editor it runs.
    assert.equal(packageFolder(relay),'editor-v1'); assert.equal((await start(relay,'0.2.8')).version,'0.2.67')
    // One folder for both would stop an older public app: it cannot use the private package.
    assert.deepEqual(await available(join(profile,'editor-v1'),'0.2.64',open.pub),{repair:'0.2.67'})
    for(const base of ['0.2.64','0.3.0']) assert.equal(await start(pages,base),undefined)
    await accept(pages,open,'0.4.0')
    assert.equal((await start(pages,'0.3.0')).version,'0.4.0'); assert.equal((await start(relay,'0.2.8')).version,'0.2.67')
  } finally { await rm(profile,{recursive:true,force:true}) }
})

test('public versions start at 0.3.0 and private ones stay below',()=>{
  assert.equal(FIRST_PUBLIC,'0.3.0')
  const relay={url:'https://relay.fixture.invalid'}, pages={url:PUBLIC_URL}
  for(const v of ['0.3.0','0.3.1','0.3.10','0.10.0','1.0.0','1.0.1']) { assert(channelNumber(pages,v)); assert(!channelNumber(relay,v)) }
  for(const v of ['0.0.1','0.2.0','0.2.67','0.2.999999']) { assert(!channelNumber(pages,v)); assert(channelNumber(relay,v)) }
  // Not a version at all: neither channel takes it.
  for(const v of ['01.0.0','0.3','0.3.0.1','0.3.0-beta','v0.3.0','0.3.0\n','',undefined]) for(const feed of [pages,relay]) assert(!channelNumber(feed,v))
})
