// Publisher only. The names and addresses of the publisher's private release
// infrastructure live outside the repository: in ~/.mogup/publisher.json, or in
// the file named by MOGUP_PUBLISHER_CONFIG. Never print their values.
//   repository    owner/name of the private repository with signed releases
//   downloads     path of the unlisted installer downloads on the relay
//   relayProject  project identifier of the hosted relay
import {readFileSync} from 'node:fs'
import {homedir} from 'node:os'
import {join,isAbsolute} from 'node:path'

const valid={
  repository:/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/[A-Za-z0-9_][A-Za-z0-9._-]{0,99}$/,
  downloads:/^\/get\/[a-f0-9]{32}\/$/,
  relayProject:/^[A-Za-z0-9_-]{8,128}$/,
}
export class PublisherConfigError extends Error{}
export function publisherConfigPath(env=process.env,home=homedir()){
  const custom=env.MOGUP_PUBLISHER_CONFIG
  if(custom&&!isAbsolute(custom))throw new PublisherConfigError('MOGUP_PUBLISHER_CONFIG must be an absolute path')
  return custom||join(home,'.mogup','publisher.json')
}
export function publisherConfig(fields,path=publisherConfigPath()){
  let value
  try{value=JSON.parse(readFileSync(path,'utf8'))}
  catch(error){
    const reason=error.code==='ENOENT'?'not found':error instanceof SyntaxError?'not valid JSON':'cannot be read'
    throw new PublisherConfigError('Publisher settings '+reason+': '+path+'. Only the publisher can release Mogup; see "Publisher settings" in UPDATES.md')
  }
  const result={}
  for(const name of fields){
    if(!Object.hasOwn(valid,name))throw Error('Unknown publisher setting '+name)
    if(typeof value?.[name]!=='string'||!valid[name].test(value[name]))throw new PublisherConfigError('Publisher setting "'+name+'" is missing or invalid in '+path)
    result[name]=value[name]
  }
  return Object.freeze(result)
}
