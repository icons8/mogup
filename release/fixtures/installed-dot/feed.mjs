// Fixture keys exist in RAM only, are new per run and cannot sign the public feed.
import {generateKeyPairSync,randomUUID,sign} from 'node:crypto'
import {createServer} from 'node:http'
import {digest,message} from '../../../native/desktop/releases.mjs'
import {need,vcmp} from '../../compatibility/dot-promotion-proof.mjs'
export const fixtureOrigin='https://mogup-updates.test'
export function fixtureFeed(artifacts){
 need(artifacts.length===3&&artifacts.every((a,i)=>/^\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(a.version)&&Buffer.isBuffer(a.body)&&a.body.length>0&&a.body.length<=24e6&&(!i||vcmp(artifacts[i-1].version,a.version)<0)),'three monotonic staged fixture artifacts required')
 const keys=generateKeyPairSync('ed25519')
 const pub=keys.publicKey.export({format:'der',type:'spki'}).toString('base64'),channel='fixture-'+randomUUID()
 const records=artifacts.map(a=>{const body=Buffer.from(a.body),meta={version:a.version,size:body.length,sha256:digest(body)};meta.signature=sign(null,message(meta),keys.privateKey).toString('base64');return {body,meta}})
 let stage=0
 const feed=Object.freeze({url:fixtureOrigin,channel,pub})
 function serve(path,header,method='GET'){
  if(method!=='GET'||header!==channel)return new Response(null,{status:403})
  const current=records[stage]
  if(path==='/v1/latest')return Response.json(current.meta)
  if(path==='/v1/'+current.meta.version)return new Response(current.body,{headers:{'content-type':'application/octet-stream'}})
  return new Response(null,{status:404})
 }
 return {feed,stage:()=>stage,advance(){need(stage<2,'fixture feed exhausted');stage++},
  // Headless component driver only. Still uses systemUpdateRequest + unmodified updates().
  request(url,options){const u=new URL(url);need(u.origin===fixtureOrigin&&!u.search&&!u.hash,'fixture origin only');return serve(u.pathname,options.headers?.['x-mogup-channel'],options.method||'GET')},
  // Native lab wiring: isolated VM serves https://mogup-updates.test:443 using
  // its own trusted TLS endpoint reverse-proxying this ephemeral loopback port.
  // No control endpoint and no outbound requests; never modify host trust/DNS.
  async listen(){const s=createServer(async(req,res)=>{try{const r=serve(req.url,req.headers['x-mogup-channel'],req.method);res.writeHead(r.status,Object.fromEntries(r.headers));res.end(Buffer.from(await r.arrayBuffer()))}catch{res.writeHead(500);res.end()}})
    await new Promise((resolve,reject)=>{s.once('error',reject);s.listen(0,'127.0.0.1',resolve)})
    return {port:s.address().port,close:()=>new Promise((resolve,reject)=>s.close(e=>e?reject(e):resolve()))}
  }}
}
