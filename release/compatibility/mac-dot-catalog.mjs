// Pure release preflight, not a trust verifier and not shipped in the editor.
// Input comprises the publicly advertised tools and events only. Array order is
// significant except for the two top-level named catalogs (same as Catalog64).
import {createHash} from 'node:crypto'
import {createDotService} from '../../dot-runtime/dot-v3-service.mjs'
const stable = v => Array.isArray(v) ? v.map(stable) : v!==null && typeof v==='object' ? Object.fromEntries(Object.keys(v).sort().map(k=>[k,stable(v[k])])) : v
function list(v){
 if(!Array.isArray(v)||v.some(x=>typeof x?.name!=='string')||new Set(v.map(x=>x.name)).size!==v.length)throw Error('INVALID_CATALOG')
 return [...v].sort((a,b)=>a.name<b.name?-1:a.name>b.name?1:0)
}
export const fingerprint=({tools,events})=>createHash('sha256').update(JSON.stringify(stable({tools:list(tools),events:list(events)}))).digest('hex')
export async function standardCatalog(){
 const token='synthetic-catalog-fixture-'.repeat(2),s=createDotService({host:{},deviceId:'synthetic',deviceToken:token,deliver:()=>{throw Error('NO_CALLBACKS')}})
 const read=async name=>(await s.dispatch({jsonrpc:'2.0',id:1,method:name+'/list'},token)).result[name]
 return {tools:await read('tools'),events:await read('events')}
}
