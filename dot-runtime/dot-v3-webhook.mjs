import https from 'node:https'
import http from 'node:http'
import tls from 'node:tls'
import dns from 'node:dns/promises'
import net from 'node:net'
import {createHmac} from 'node:crypto'
const allowedHost=h=>['openai.com','chatgpt.com'].some(d=>h===d||h.endsWith('.'+d))
function publicIP(ip){
  if(net.isIP(ip)===4){
    const [a,b,c]=ip.split('.').map(Number)
    return a!==0&&a!==10&&a!==127&&a<224&&!(a===100&&b>=64&&b<=127)&&!(a===169&&b===254)&&!(a===172&&b>=16&&b<=31)&&!(a===192&&(b===168||b===0||b===2||b===88&&c===99))&&!(a===198&&(b===18||b===19||b===51&&c===100))&&!(a===203&&b===0&&c===113)
  }
  if(net.isIP(ip)!==6||!/[23]/.test(ip[0]))return false
  const [first,second]=ip.toLowerCase().split(':');const group=parseInt(second||'0',16)
  return !(first==='2001'&&(group<0x200||group===0xdb8))&&first!=='2002'&&first!=='3fff'
}
export function callbackURL(raw){
  let u
  try{u=new URL(raw)}catch{throw Error('CALLBACK_NOT_ALLOWED')}
  if(u.protocol!=='https:'||!allowedHost(u.hostname)||u.username||u.password||u.hash||(u.port&&u.port!=='443')||u.href.length>2048)throw Error('CALLBACK_NOT_ALLOWED')
  return u.href
}
export function proxyFromProfile(source){
  const lines=source.split(/\r?\n/),start=lines.indexOf('control_plane:')
  if(start<0)throw Error('CALLBACK_PROXY_CONFIG')
  const matches=[]
  for(const line of lines.slice(start+1)){
    if(line&&!/^\s/.test(line))break
    const m=/^\s+http_proxy\s*:\s*(.*?)\s*$/.exec(line);if(m)matches.push(m[1])
  }
  if(!matches.length)return null
  if(matches.length!==1)throw Error('CALLBACK_PROXY_CONFIG')
  const raw=matches[0].replace(/^"([^"]*)"$/,'$1').replace(/^'([^']*)'$/,'$1')
  let u
  try{u=new URL(raw)}catch{throw Error('CALLBACK_PROXY_CONFIG')}
  if(u.protocol!=='http:'||!['127.0.0.1','[::1]'].includes(u.hostname)||!u.port||u.username||u.password||u.pathname!=='/'||u.search||u.hash)throw Error('CALLBACK_PROXY_CONFIG')
  return u.href
}
export function keyFrom(raw){
  if(typeof raw!=='string'||!/^whsec_[A-Za-z0-9+/]+={0,2}$/.test(raw))throw Error('INVALID_WEBHOOK_KEY')
  const key=Buffer.from(raw.slice(6),'base64')
  if(key.length<24||key.length>64||key.toString('base64')!==raw.slice(6))throw Error('INVALID_WEBHOOK_KEY')
  return key
}
export function signed(sub,payload,id,now=Date.now()){
  const body=Buffer.from(JSON.stringify(payload))
  if(body.length>262144)throw Error('ENVELOPE_TOO_LARGE')
  const ts=String(Math.floor(now/1000))
  const sign=key=>'v1,'+createHmac('sha256',key).update(id+'.'+ts+'.').update(body).digest('base64')
  const signatures=[sign(sub.key)]
  if(sub.previousKey&&sub.previousUntil>now)signatures.push(sign(sub.previousKey))
  return {url:sub.url,body,headers:{'content-type':'application/json','content-length':String(body.length),'webhook-id':id,'webhook-timestamp':ts,'webhook-signature':signatures.join(' '),'x-mcp-subscription-id':sub.id}}
}
export function callbackReason(e){
  const code=e?.message
  if(code==='CALLBACK_TIMEOUT'||code==='CALLBACK_DNS_TIMEOUT')return 'timeout'
  if(['CALLBACK_NOT_ALLOWED','CALLBACK_ADDRESS_REJECTED','CALLBACK_PROXY_CONFIG','CALLBACK_REDIRECT_REJECTED'].includes(code))return 'invalid_destination'
  if(code==='CALLBACK_CHALLENGE_FAILED')return 'challenge_failed'
  if(code==='CALLBACK_PROXY_REJECTED')return 'proxy_connect_failed'
  if(code==='CALLBACK_TLS_FAILED')return 'tls_failed'
  if(code==='CALLBACK_RESPONSE_TOO_LARGE')return 'response_too_large'
  return 'connection_failed'
}
function connectProxy(proxy,pinned,hostname,signal,ca){
  return new Promise((resolve,reject)=>{
    const p=new URL(proxy)
    const authority=(pinned.family===6?'['+pinned.address+']':pinned.address)+':443'
    let socket,secure,done=false
    const finish=(error,value)=>{if(done)return;done=true;signal.removeEventListener('abort',abort);if(error){req.destroy();secure?.destroy();socket?.destroy();reject(error)}else resolve(value)}
    const abort=()=>finish(Error('CALLBACK_TIMEOUT'))
    // CONNECT carries a numeric, validated destination. Proxy never resolves callback hostname.
    const req=http.request({host:p.hostname.replace(/^\[|\]$/g,''),port:p.port,method:'CONNECT',path:authority,headers:{host:authority},agent:false})
    signal.addEventListener('abort',abort,{once:true});if(signal.aborted){abort();return}
    req.on('connect',(response,s,head)=>{
      socket=s
      if(response.statusCode!==200||head.length!==0){finish(Error('CALLBACK_PROXY_REJECTED'));return}
      // TLS certificate/SNI MUST be the original callback host, never numeric IP or proxy.
      secure=tls.connect({socket,servername:hostname,rejectUnauthorized:true,...(ca?{ca}:{})})
      secure.once('secureConnect',()=>{if(!secure.authorized)finish(Error('CALLBACK_TLS_FAILED'));else finish(null,secure)})
      secure.once('error',()=>finish(Error('CALLBACK_TLS_FAILED')))
    })
    req.on('response',r=>{r.resume();finish(Error('CALLBACK_PROXY_REJECTED'))})
    req.on('error',()=>finish(Error('CALLBACK_PROXY_REJECTED')))
    req.end()
  })
}
// Only main's explicitly read, loopback-only private pilot proxy may be used.
// resolve and ca are test seams; default production path uses system DNS and trusted CA.
// Proxy does not receive callback host/secret HTTP request; CONNECT numeric, TLS end-to-end.
export async function deliverWebhook(packet,{proxy=null,resolve=dns.lookup,ca,timeoutMs=10000}={}){
  const u=new URL(callbackURL(packet.url))
  if(proxy!==null)proxy=proxyFromProfile('control_plane:\n  http_proxy: "'+proxy+'"')
  let timer
  const addresses=await Promise.race([resolve(u.hostname,{all:true,verbatim:true}),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('CALLBACK_DNS_TIMEOUT')),4000)})]).finally(()=>clearTimeout(timer))
  if(!Array.isArray(addresses)||!addresses.length||addresses.some(x=>!publicIP(x.address)||net.isIP(x.address)!==x.family))throw Error('CALLBACK_ADDRESS_REJECTED')
  const pinned=addresses[0],controller=new AbortController(),deadline=setTimeout(()=>controller.abort(),timeoutMs)
  let socket,agent
  try{
    if(proxy){
      socket=await connectProxy(proxy,pinned,u.hostname,controller.signal,ca)
      agent=new https.Agent({keepAlive:false,maxSockets:1})
      agent.createConnection=()=>socket
    }
    return await new Promise((resolve,reject)=>{
      let req
      const abort=()=>req?.destroy(Error('CALLBACK_TIMEOUT'))
      const finish=(error,value)=>{controller.signal.removeEventListener('abort',abort);error?reject(error):resolve(value)}
      if(controller.signal.aborted){finish(Error('CALLBACK_TIMEOUT'));return}
      req=https.request(u,{method:'POST',headers:packet.headers,agent:agent??false,rejectUnauthorized:true,...(ca?{ca}:{}),lookup:(_host,options,done)=>{
        if(options?.all)done(null,[pinned]);else done(null,pinned.address,pinned.family)
      }},res=>{
        const status=res.statusCode||0
        if(status>=300&&status<400){res.resume();finish(Error('CALLBACK_REDIRECT_REJECTED'));return}
        let chunks=[],n=0
        res.on('data',b=>{n+=b.length;if(n>4096){res.destroy();finish(Error('CALLBACK_RESPONSE_TOO_LARGE'))}else chunks.push(b)})
        res.on('end',()=>{let body=null;try{body=JSON.parse(Buffer.concat(chunks).toString())}catch{}
          const after=res.headers['retry-after'],retryAfterMs=typeof after==='string'&&/^\d+$/.test(after)?Math.min(60000,+after*1000):0
          finish(null,{status,body,retryAfterMs})
        })
        res.on('error',e=>finish(e))
      })
      controller.signal.addEventListener('abort',abort,{once:true})
      req.on('error',e=>finish(e));req.end(packet.body)
    })
  }finally{clearTimeout(deadline);agent?.destroy();socket?.destroy()}
}
export const isPublicIP=publicIP
