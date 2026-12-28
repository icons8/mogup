// Lays out a signed editor release in two folders, ready to be published by hand:
//   <folder>/gh-pages/v1/latest            the signed description, for the gh-pages branch
//   <folder>/releases/v<version>/editor-*  the package, an asset of the GitHub release with that tag
// Works only with an already signed package. It never reads a signing key, publishes or pushes anything.
import {mkdir,readFile,rename,writeFile} from 'node:fs/promises'
import {dirname,join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {authentic,channelNumber,compare,digest,FIRST_PUBLIC,packageName,packageURL,PUBLIC_URL} from './releases.mjs'
import {PUBLIC_KEY} from './public-feed.mjs'

export async function releaseFolder({version,pub,source='dist',out='dist/channel'}) {
  const file=join(source,packageName(version))
  const [bytes,signed]=await Promise.all([readFile(file),readFile(file+'.json','utf8').then(JSON.parse)])
  const meta=Object.fromEntries(['version','size','sha256','signature'].map(k=>[k,signed[k]]))
  if(meta.version!==version || !authentic(meta,pub)) throw Error('The signature of '+file+' does not match the public key of the channel')
  if(bytes.length!==meta.size || digest(bytes)!==meta.sha256) throw Error(file+' changed after it was signed')
  const latest=join(out,'gh-pages','v1','latest'), asset=join(out,'releases','v'+version,packageName(version))
  const current=await readFile(latest,'utf8').then(JSON.parse,e=>{if(e.code==='ENOENT')return null;throw e})
  if(current) {
    if(!authentic(current,pub)) throw Error(latest+' is signed with another key')
    const order=compare(version,current.version)
    if(order<0 || (order===0 && current.sha256!==meta.sha256)) throw Error('The folder already holds version '+current.version)
  }
  // The package goes first: `latest` must never name a file that is not there yet.
  for(const [path,data] of [[asset,bytes],[latest,JSON.stringify(meta)]]) {
    await mkdir(dirname(path),{recursive:true})
    await writeFile(path+'.part',data)
    await rename(path+'.part',path)
  }
  return {latest,asset}
}

if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const [version,out,...rest]=process.argv.slice(2)
  if(rest.length || !/^\d+\.\d+\.\d+$/.test(version||'')) throw Error('Usage: node release-folder.mjs X.Y.Z [folder]')
  if(!channelNumber({url:PUBLIC_URL},version)) throw Error('Public versions start at '+FIRST_PUBLIC)
  if(!PUBLIC_KEY) throw Error('The update channel is off. Set PUBLIC_KEY in public-feed.mjs first.')
  const {latest,asset}=await releaseFolder({version,out,pub:PUBLIC_KEY})
  console.log('1. Attach to the release v'+version+': '+asset+'\n   It must open at '+packageURL({url:PUBLIC_URL},version)+
    '\n2. Then put on the gh-pages branch as v1/latest: '+latest)
}
