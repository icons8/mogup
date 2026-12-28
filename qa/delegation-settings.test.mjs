import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {localDelegationStore,localConnectionDisclosure} from '../server/dot-delegation-store.mjs'
import {createDotService} from '../dot-runtime/dot-v3-service.mjs'
const initial={enabled:false,model:'gpt-6.2-astra',effort:'ultra'}
test('new profile is OFF with first-choice Astra 6.2 Ultra; toggle, select, cold reopen and explicit OFF persist; different local profile unaffected',t=>{
 const make=()=>{const dir=mkdtempSync(join(tmpdir(),'mogup-pref-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));return dir}
 const d=make(),e=make(),open=()=>localDelegationStore(d)
 assert.deepEqual(open().read(),initial)
 const choice={enabled:true,model:'gpt-6.2-sol',effort:'high'}
 open().save(choice);assert.deepEqual(open().read(),choice)
 assert.deepEqual(localDelegationStore(e).read(),initial)
 open().save({...choice,enabled:false});assert.equal(open().read().enabled,false)
 for(const v of [{...choice,effort:'ultra'},{...choice,model:'unavailable'},{...choice,enabled:'true'},{...choice,command:'path'}])assert.throws(()=>open().save(v))
 writeFileSync(join(d,'dot-delegation-v1.json'),'{}');assert.throws(()=>open().read(),/UNREADABLE/)
})
test('job preference is snapshotted at submission, legacy absent stays absent, false remains explicit, no quota/account or permission change',async t=>{
 const doc=randomUUID(),deviceId='synthetic_pref',key=randomUUID(),access={document:doc,generation:1,visit:1,write:true,image:false}
 const svc=createDotService({host:{access:()=>access,call:async()=>({ok:true,value:{document:doc,revision:1}})},deviceId,deviceToken:key,deliver:async p=>{const x=JSON.parse(p.body);return x.type==='verification'?{status:200,body:{challenge:x.challenge}}:{status:202}}});t.after(()=>svc.closeSession())
 const rpc=(method,params)=>svc.dispatch({jsonrpc:'2.0',id:1,method,params},key)
 const pair=svc.pair();assert.ok((await rpc('events/subscribe',{name:'job.ready',arguments:{device_id:deviceId,pairing_code:pair.pairingCode},delivery:{mode:'webhook',url:'https://fixture.openai.com/device',secret:'whsec_'+Buffer.alloc(32,1).toString('base64')},cursor:null})).result.id)
 const prompt='  Choose good light  '
 for(const pref of [undefined,{...initial},{...initial,enabled:true,effort:'high'}]){
  const expected=pref?{...pref}:undefined,j=await svc.submit({prompt,visit:1,delegationPreference:pref});if(pref)pref.enabled=!pref.enabled
  await svc.deliverPending(j.id);const r=await rpc('tools/call',{name:'job_get',arguments:{device_id:deviceId,job_id:j.id,request_id:randomUUID()}}),v=JSON.parse(r.result.content[0].text)
  assert.equal(v.prompt,prompt);assert.deepEqual(v.delegation_preference,expected);assert.equal(v.intent,null);assert.equal(v.image_request_id,undefined);svc.cancel(j.id)
 }
 await assert.rejects(svc.submit({prompt,visit:1,delegationPreference:{...initial,model:'gpt-6.3-astra'}}),/INVALID_DELEGATION/)
})

test('legacy/new profile has no broadened consent until ordinary connection confirmation; versioned general consent survives restart and revokes',t=>{
 const d=mkdtempSync(join(tmpdir(),'mogup-visible-pref-'));t.after(()=>rmSync(d,{recursive:true,force:true}))
 assert.equal(localConnectionDisclosure(d).read(),false);localConnectionDisclosure(d).save(true);assert.equal(localConnectionDisclosure(d).read(),true);localConnectionDisclosure(d).save(false);assert.equal(localConnectionDisclosure(d).read(),false)
 assert.throws(()=>localConnectionDisclosure(d).save({enabled:true}));assert.equal(localConnectionDisclosure(d).read(),false)
 writeFileSync(join(d,'dot-visible-frame-connection-v2.json'),'null');assert.throws(()=>localConnectionDisclosure(d).read(),/UNREADABLE/)
})
