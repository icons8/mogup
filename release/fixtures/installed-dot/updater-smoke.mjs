// Real signed-update client; temp profile only, no Electron / GUI / OS credentials.
// Output is diagnostic only. It deliberately cannot produce an OS fixture receipt.
import {mkdtemp,readFile,rm} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {pathToFileURL} from 'node:url'
import {updates,available,digest,systemUpdateRequest} from '../../../native/desktop/releases.mjs'
import {fixtureFeed} from './feed.mjs'
import {need} from '../../compatibility/dot-promotion-proof.mjs'
export async function signedUpdateSmoke(artifacts,modifyWire=null){
 const dir=await mkdtemp(join(tmpdir(),'mogup-nonattesting-updater-'))
 try{
  const server=fixtureFeed(artifacts),seen=[]
  const request=systemUpdateRequest({fetch:async(u,o)=>{const r=await server.request(u,o);return modifyWire?modifyWire(u,r):r}},server.feed)
  let last='0.0.0'
  for(let index=0;index<3;index++){
   if(index)server.advance()
   const current=artifacts[index],check=await updates({dir,version:last,feed:server.feed,request}).check()
   need(check.status==='ready'&&check.latest===current.version,'normal updater refused fixture')
   const load=await available(dir,'0.0.0',server.feed.pub)
   need(load?.trial&&load.version===current.version&&digest(await readFile(load.file))===digest(current.body),'selected genuine signed trial required')
   // No app starts here: accept only inside this disposable disk fixture. A
   // native runner never calls this; ordinary main must own acceptance there.
   await load.accept();const reopen=await available(dir,'0.0.0',server.feed.pub)
   need(reopen?.version===current.version&&!reopen.trial,'cold selection did not persist')
   seen.push({version:current.version,sha256:digest(current.body),size:current.body.length});last=current.version
  }
  return {kind:'updater-component-only',attestable:false,seen}
 }finally{await rm(dir,{recursive:true,force:true})}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const a=['1.0.0','1.0.1','1.0.2'].map(version=>({version,body:Buffer.from('synthetic fixture bytes '+version)}))
 process.stdout.write(JSON.stringify(await signedUpdateSmoke(a))+'\n')
}
