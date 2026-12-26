// Build-time only: public installer update config is not the owner's publishing config.
import {createPublicKey} from 'node:crypto'
import {lstat,readFile,open} from 'node:fs/promises'
import {constants} from 'node:fs'
import {homedir} from 'node:os'
import {join} from 'node:path'
import {PUBLIC_URL} from './releases.mjs'
// The one line that turns updates on: the Icons8 Ed25519 public key, SPKI DER in Base64.
// While it is empty, the app is built without a channel. The private key never goes here.
export const PUBLIC_KEY='MCowBQYDK2VwAyEAvZRmZomK0peRgPdvMrkXYV71gTc6Ypl3EtEdAKTf3lE='
const PUBLIC_FEED=PUBLIC_KEY?{url:PUBLIC_URL,channel:'stable',pub:PUBLIC_KEY}:null
// Public production origins must be explicitly verified, reviewed and checked in.
// The legacy private relay/channel is NOT silently promoted to a public endpoint.
// PUBLIC_URL is the only address with a path. It is compared as a whole string.
const PUBLIC_ORIGINS=Object.freeze([PUBLIC_URL])
const SYNTHETIC_ORIGIN='https://updates.fixture.invalid'
const CHANNELS=new Set(['stable','beta'])
const bad=()=>{throw Error('INVALID_PUBLIC_UPDATE_CONFIG')}
export function parsePublicFeed(raw,{synthetic=false}={}){
 if(typeof raw!=='string'||Buffer.byteLength(raw)>2048||raw.includes('\\'))bad()
 // Restricted JSON: no escaped fields, duplicate keys or unknown fields. All values ASCII.
 const keys=[...raw.matchAll(/"([^"\r\n]+)"\s*:/g)].map(m=>m[1])
 if(keys.length!==3||new Set(keys).size!==3||!['url','channel','pub'].every(k=>keys.includes(k)))bad()
 let x;try{x=JSON.parse(raw)}catch{bad()}
 if(!x||Array.isArray(x)||Object.keys(x).length!==3||!keys.every(k=>typeof x[k]==='string'))bad()
 if(!CHANNELS.has(x.channel))bad()
 const urls=synthetic?[SYNTHETIC_ORIGIN]:PUBLIC_ORIGINS
 if(!urls.includes(x.url))bad()
 try {
  const u=new URL(x.url)
  if(u.protocol!=='https:'||u.username||u.password||u.port||u.search||u.hash||
   (x.url===PUBLIC_URL?u.href!==x.url:u.origin!==x.url||u.pathname!=='/'))bad()
 }catch{bad()}
 if(!/^[A-Za-z0-9+/]{48,64}={0,2}$/.test(x.pub))bad()
 try{
   const der=Buffer.from(x.pub,'base64')
   const key=createPublicKey({key:der,format:'der',type:'spki'})
   if(key.asymmetricKeyType!=='ed25519'||key.export({format:'der',type:'spki'}).toString('base64')!==x.pub)bad()
 }catch{bad()}
 return Object.freeze({url:x.url,channel:x.channel,pub:x.pub})
}
export async function readPublicFeed(file,{synthetic=false}={}){
 if(typeof file!=='string'||!file.endsWith('.json'))bad()
 let handle
 try{
  // No private fallback. Never read symlinks or arbitrary large files.
  const meta=await lstat(file);if(!meta.isFile()||meta.size>2048||meta.isSymbolicLink())bad()
  handle=await open(file,constants.O_RDONLY|(constants.O_NOFOLLOW||0))
  const now=await handle.stat();if(!now.isFile()||now.size>2048||meta.dev!==now.dev||meta.ino!==now.ino)bad()
  const raw=await handle.readFile('utf8')
  return parsePublicFeed(raw,{synthetic})
 }catch{bad()}finally{await handle?.close()}
}
export function explicitFeedArgument(args){
 const choices=args.filter(x=>x.startsWith('--public-feed='))
 if(choices.length!==1||!choices[0].slice(14))bad()
 return choices[0].slice(14)
}
// The publisher's own channel, from ~/.mogup only. Errors never contain its address or identifier.
export async function readPrivateFeed(file=join(homedir(),'.mogup','release-channel.json')){
 const refuse=why=>{throw Error('INVALID_PRIVATE_UPDATE_CONFIG: '+why+' in ~/.mogup/release-channel.json')}
 let x;try{x=JSON.parse(await readFile(file,'utf8'))}catch(e){refuse(e.code==='ENOENT'?'no file':'unreadable JSON')}
 if(!x||!['url','channel','pub'].every(k=>typeof x[k]==='string'&&x[k]))refuse('url, channel or pub is missing')
 let u;try{u=new URL(x.url)}catch{refuse('bad url')}
 if(u.protocol!=='https:'||u.username||u.password||u.search||u.hash||x.url.endsWith('/')||x.url===PUBLIC_URL)refuse('bad url')
 if(!/^[!-~]{1,256}$/.test(x.channel))refuse('bad channel')
 let key;try{key=createPublicKey({key:Buffer.from(x.pub,'base64'),format:'der',type:'spki'})}catch{refuse('bad pub')}
 if(key.asymmetricKeyType!=='ed25519'||key.export({format:'der',type:'spki'}).toString('base64')!==x.pub||x.pub===PUBLIC_KEY)refuse('bad pub')
 return Object.freeze({url:x.url,channel:x.channel,pub:x.pub})
}
// The feed of a build: the private channel, an explicit file, the channel configured above, or none.
export async function buildFeed(args,{synthetic=false,configured=PUBLIC_FEED,privateFile}={}){
 const explicit=args.some(x=>x.startsWith('--public-feed'))
 if(args.some(x=>x.startsWith('--private-channel'))){
  if(!args.includes('--private-channel')||explicit||synthetic||args.includes('--no-channel'))bad()
  return readPrivateFeed(privateFile)
 }
 if(args.includes('--no-channel')){if(explicit||synthetic)bad();return null}
 if(explicit||synthetic)return readPublicFeed(explicitFeedArgument(args),{synthetic})
 return configured?parsePublicFeed(JSON.stringify(configured)):null
}
