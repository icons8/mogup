import fs from 'node:fs'
import vm from 'node:vm'
import {randomUUID} from 'node:crypto'
import {privateIPC} from '../../server/dot-ipc.mjs'
import {launchRelay} from './connect-relay.mjs'
let cb, currentJob
const ctx=vm.createContext({window:{addEventListener:()=>{},mogupLocalScene:{listen:fn=>cb=fn}},document:{visibilityState:'visible',addEventListener:()=>{}},crypto:{randomUUID},page:'editor',cur:{s:{name:'Synthetic frame',w:100,h:100,mode:'studio',ground:'#ffffff',look:'studio',items:[{kind:'box',color:'#abcdef'},{kind:'box',hidden:true,color:'#123456'}]},undo:[]},project:{},frameVisit:1,mcpSceneMutationStamp:0,samples:[{items:[{kind:'box'}]}],designs:[],lightPreset:()=>({}),looks:{studio:'Studio'},shadowSoftness:()=>50,shadowFade:()=>20,drag:false,gesture:false,angleDrag:false,pendingTakes:new Map()})
vm.runInContext("const copy=x=>JSON.parse(JSON.stringify(x));const record=()=>{cur.undo.push(copy(cur.s));mcpSceneMutationStamp++};const agentPatch=(s,t,fields)=>Object.assign(t||s,fields);const redraw=()=>{};const run=()=>{cur.s=cur.undo.pop();mcpSceneMutationStamp++};const reviewImage=()=>'';",ctx)
vm.runInContext('const products={};'+fs.readFileSync(new URL('../../src/packaging-finishes.js',import.meta.url),'utf8').match(/const metalSleeps=[\s\S]*?\nconst metalOf=.*/)[0],ctx)
vm.runInContext(fs.readFileSync(new URL('../../mcp-contract.js',import.meta.url),'utf8'),ctx)
vm.runInContext(fs.readFileSync(new URL('../../src/mcp-scene-editor.js',import.meta.url),'utf8'),ctx)
ctx.cb=cb
const relay=process.argv[2]==='--synthetic-socket'?launchRelay(process.argv[3],'connect',process.argv[4],process.argv[5]==='PINNED_LOCAL_FIXTURE'?null:process.argv[5]):null
const channel=relay?await relay.verified:process
const rpc=privateIPC(channel,{role:'editor',handle:(op,arg)=>{
 ctx.op=op;ctx.argJson=JSON.stringify(arg)
 return vm.runInContext('cb(op,JSON.parse(argJson))',ctx)
}})
process.on('message',async m=>{
 if(m?.fixture!=='command')return
 let result
 if(m.action==='close'){rpc.close();process.disconnect();return}
 else if(m.action==='switch'){vm.runInContext("frameVisit++;cur={s:{...cur.s,ground:'#eeffee'},undo:[]}",ctx);result=true}
 else if(m.action==='hide'){ctx.document.visibilityState='hidden';result=true}
 else if(m.action==='status'){result=await rpc.call('status')}
 else if(m.action==='submit'){result=await rpc.call('submit',{prompt:m.prompt,visit:ctx.frameVisit});currentJob=result.value?.id}
 else if(m.action==='job'){result=await rpc.call('job',currentJob)}
 else if(m.action==='disconnect'){result=await rpc.call('disconnect')}
 process.send({fixture:'receipt',id:m.id,result})
})
process.send({fixture:'ready'})
