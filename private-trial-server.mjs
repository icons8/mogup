// Private acceptance server: only bundled static assets, disconnected model config and,
// when the test build passes it in, the local Cycles renderer.
// This module does not import Codex, browser/network providers, user settings or CLI.
import {createServer} from 'node:http'
import {files,mime,readStaticAsset} from './static-assets.mjs'
export function privateTrialServer({version,key,finalFrame}){
 if(typeof key!=='string'||key.length<32)throw Error('PRIVATE_TRIAL_AUTH_REQUIRED')
 return createServer(async(req,res)=>{
  const host='127.0.0.1:'+req.socket.localPort
  const json=(status,data)=>res.writeHead(status,{'Content-Type':'application/json'}).end(JSON.stringify(data))
  res.setHeader('Cache-Control','no-store')
  res.setHeader('X-Frame-Options','DENY')
  res.setHeader('X-Content-Type-Options','nosniff')
  if(req.headers['x-mogup-desktop']!==key||req.headers.host!==host||(req.headers.origin!==undefined&&req.headers.origin!=='http://'+host))return json(403,{error:'The request origin is not allowed.'})
  const path=req.url.split('?')[0]
  if(finalFrame&&req.method==='POST'&&path==='/render/final'){
   if(req.headers['content-type']?.split(';')[0].trim().toLowerCase()!=='application/json')return json(415,{error:'Invalid request format.'})
   const chunks=[];let size=0
   try{for await(const chunk of req){if((size+=chunk.length)>96*1024*1024)return json(413,{error:'The scene is too large.'});chunks.push(chunk)}}catch{return res.destroy()}
   return finalFrame(res,Buffer.concat(chunks)).catch(e=>{console.error('Cycles: local render failed',e);res.headersSent?res.destroy():json(500,{error:'Could not start the local render.'})})
  }
  if(req.method!=='GET')return json(403,{error:path==='/render/final'?'Rendering is turned off in this test copy of Mogup.':'Not available in the isolated Mogup test.'})
  if(path==='/agent')return json(200,{providers:[],version,voice:false,codex:'offline',privateTrial:true})
  const file=path==='/'?'index.html':path.slice(1)
  if(!files.has(file))return json(404,{error:'File not found.'})
  try{const data=await readStaticAsset(file);return res.writeHead(200,{'Content-Type':mime[file.split('.').pop()]}).end(data)}catch{return json(404,{error:'File not found.'})}
 })
}
