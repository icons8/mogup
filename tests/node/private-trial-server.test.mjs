import test from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {privateTrialServer} from '../../server/private-trial-server.mjs'
import {randomUUID} from 'node:crypto'
test('private acceptance serves production static assets and offline providers only; all external/CLI/login/update posts denied',async()=>{
 const key=randomUUID(),server=privateTrialServer({version:'fixture',key});server.listen(0,'127.0.0.1');await once(server,'listening')
 try{
  const origin='http://127.0.0.1:'+server.address().port,headers={'x-mogup-desktop':key,origin,'content-type':'application/json'}
  assert.equal((await fetch(origin+'/agent')).status,403)
  const config=await (await fetch(origin+'/agent',{headers})).json()
  assert.deepEqual(config,{providers:[],version:'fixture',voice:false,codex:'offline',privateTrial:true})
  assert.equal((await fetch(origin+'/',{headers})).status,200)
  for(const path of ['/login','/agent','/voice','/connections','/brand-site','/haven','/hdri','/artwork','/shoot','/background','/render/final','/updates/install']){
   assert.equal((await fetch(origin+path,{method:'POST',headers,body:'{}'})).status,403,path)
  }
  assert.equal((await fetch(origin+'/updates',{headers})).status,404)
  assert.equal((await fetch(origin+'/server/dot-trusted-manager.mjs',{headers})).status,404)
  assert.equal((await fetch(origin+'/server.mjs',{headers})).status,404)
 }finally{server.close();await once(server,'close')}
})
