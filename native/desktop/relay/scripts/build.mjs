// Fill the worker template with the publisher's settings. Values stay in dist/.
import {readFile,writeFile,mkdir,rm} from 'node:fs/promises'
import {join} from 'node:path'
import {homedir} from 'node:os'
import {createHash,createPublicKey} from 'node:crypto'
import {fileURLToPath} from 'node:url'
import {publisherConfig,PublisherConfigError} from '../../publisher-config.mjs'

const root=fileURLToPath(new URL('../',import.meta.url))
export async function relayWorker({config,feed}){
  let key
  try{key=createPublicKey({key:Buffer.from(feed.pub,'base64'),type:'spki',format:'der'})}catch{}
  if(key?.asymmetricKeyType!=='ed25519'||key.export({type:'spki',format:'der'}).toString('base64')!==feed.pub)throw Error('Invalid public key in the release channel')
  if(typeof feed.channel!=='string'||!feed.channel)throw Error('Invalid release channel')
  const values={
    __MOGUP_PUBLIC_KEY__:feed.pub,
    __MOGUP_CHANNEL_HASH__:createHash('sha256').update(feed.channel).digest('hex'),
    __MOGUP_DOWNLOADS__:config.downloads,
  }
  let code=await readFile(join(root,'worker/index.js'),'utf8')
  for(const [name,value] of Object.entries(values)){
    if(code.split(name).length!==2)throw Error('Worker template must contain '+name+' once')
    code=code.replace(name,()=>value)
  }
  return code
}
export async function buildRelay({out=join(root,'dist'),config,feed}){
  const code=await relayWorker({config,feed})
  await rm(out,{recursive:true,force:true})
  await mkdir(join(out,'server'),{recursive:true});await mkdir(join(out,'.openai'))
  await writeFile(join(out,'server/index.js'),code)
  await writeFile(join(out,'.openai/hosting.json'),JSON.stringify({d1:null,r2:'BUCKET',project_id:config.relayProject},null,2)+'\n')
}
if(import.meta.main){
  try{
    const config=publisherConfig(['downloads','relayProject'])
    const feed=JSON.parse(await readFile(join(homedir(),'.mogup','release-channel.json'),'utf8'))
    await buildRelay({config,feed})
    console.log('Built relay/dist')
  }catch(error){
    console.error(error instanceof PublisherConfigError?error.message:'Relay build failed: '+error.message);process.exitCode=1
  }
}
