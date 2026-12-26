// Owner publisher: bounded system-aware HTTPS transport, no Node direct fallback.
import {readFile} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import {spawnSync,execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
const expected="064f579e22b3c2eef3ee5be9779632d171a6c17ee2ea0c7dcde28be46a873353"
const helper=fileURLToPath(new URL('./publisher-system-transport',import.meta.url))
export async function systemPublisherRequest(feed,name,options={}){
 if(name!=='latest'&&!/^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/.test(name))throw Error('PUBLISHER_ROUTE_REFUSED')
 if(createHash('sha256').update(await readFile(helper)).digest('hex')!==expected)throw Error('PUBLISHER_HELPER_MISMATCH')
 execFileSync('/usr/bin/codesign',['--verify','--strict',helper],{stdio:'ignore'})
 const method=options.method??'GET'
 const request={url:feed.url+'/v1/'+name,method,channel:feed.channel}
 if(method==='POST'){
  if(name!=='latest'||!Buffer.isBuffer(options.body)||options.body.length>24_000_000||typeof options.headers?.['x-mogup-release']!=='string')throw Error('PUBLISHER_ROUTE_REFUSED')
  request.release=options.headers['x-mogup-release'];request.body=options.body.toString('base64')
 }else if(method!=='GET'||options.body||options.headers)throw Error('PUBLISHER_ROUTE_REFUSED')
 const result=spawnSync(helper,[],{input:JSON.stringify(request),encoding:'utf8',timeout:135000,maxBuffer:34_000_000,stdio:['pipe','pipe','ignore']})
 if(result.status!==0)throw Error('PUBLISHER_SYSTEM_TRANSPORT_FAILED')
 const r=JSON.parse(result.stdout)
 if(!Number.isInteger(r.status)||r.status<200||r.status>599||typeof r.body!=='string')throw Error('PUBLISHER_RESPONSE_INVALID')
 const data=Buffer.from(r.body,'base64')
 if(data.length>24_000_000||data.toString('base64')!==r.body)throw Error('PUBLISHER_RESPONSE_INVALID')
 return new Response([204,205,304].includes(r.status)?null:data,{status:r.status})
}
