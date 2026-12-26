import http from 'node:http'
import {once} from 'node:events'
export async function createPrivateHTTP(service,{port=0,host='127.0.0.1'}={}){
  if(host!=='127.0.0.1')throw Error('LOOPBACK_ONLY')
  const server=http.createServer(async(req,res)=>{
    const finish=(status,body)=>{
      res.writeHead(status,{'content-type':'application/json','cache-control':'no-store','x-content-type-options':'nosniff'})
      res.end(body===undefined?'':JSON.stringify(body))
    }
    const authority='127.0.0.1:'+server.address().port
    if(req.headers.host!==authority||req.headers.origin!==undefined&&req.headers.origin!=='http://'+authority)return finish(403,{error:'invalid origin or host'})
    if(req.url!=='/mcp')return finish(404,{error:'not found'})
    if(!service.auth(req.headers['x-mogup-device-key']))return finish(401,{error:'unauthorized device'})
    if(req.method!=='POST')return finish(405,{error:'POST only'})
    if(!String(req.headers['content-type']||'').toLowerCase().startsWith('application/json'))return finish(415,{error:'JSON only'})
    const len=Number(req.headers['content-length']||0)
    if(len>65536)return finish(413,{error:'request too large'})
    let parts=[],n=0
    try{
      for await(const chunk of req){n+=chunk.length;if(n>65536){finish(413,{error:'request too large'});return}parts.push(chunk)}
      let m
      try{m=JSON.parse(Buffer.concat(parts).toString('utf8'))}catch{return finish(400,{jsonrpc:'2.0',id:null,error:{code:-32700,message:'parse error'}})}
      if(Array.isArray(m))return finish(400,{jsonrpc:'2.0',id:null,error:{code:-32600,message:'batch unsupported'}})
      const version=req.headers['mcp-protocol-version']
      if(version!==undefined&&!['2026-07-28','2025-06-18'].includes(version))return finish(400,{error:'unsupported protocol'})
      const metaVersion=m?.params?._meta?.['io.modelcontextprotocol/protocolVersion']
      if(version&&metaVersion&&version!==metaVersion)return finish(400,{error:'protocol mismatch'})
      let result=await service.dispatch(m,req.headers['x-mogup-device-key'])
      if(result===null)return finish(202)
      // MCP2 response completion envelope and protocol metadata, as V2 adapter.
      if(result.result&&m.params?._meta?.['io.modelcontextprotocol/protocolVersion']==='2026-07-28'){
        result.result.resultType='complete'
        result.result._meta={...(result.result._meta||{}),'io.modelcontextprotocol/serverInfo':{name:'mogup-dot-private-v3',version:'0.3.0'}}
        if(['tools/list','events/list'].includes(m.method)){result.result.ttlMs=0;result.result.cacheScope='private'}
      }
      return finish(200,result)
    }catch{return finish(500,{error:'local MCP unavailable'})}
  })
  server.headersTimeout=5000;server.requestTimeout=25000
  server.listen(port,host)
  await once(server,'listening')
  return {port:server.address().port,close:()=>new Promise(resolve=>{server.close(resolve);server.closeAllConnections()})}
}
