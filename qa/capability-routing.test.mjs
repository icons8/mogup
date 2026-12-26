// Product contract, not a mocked victory over model classification. The real
// cloud subscriber interprets each unchanged prompt and checks actual dispatch.
import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {createDotService,routingPolicy} from '../dot-runtime/dot-v3-service.mjs'
const cases=[
 ['creative_agent','Light it like a god'],['creative_agent','Light it like a professional photographer'],['creative_agent','Rebuild the lighting'],['creative_agent','Make good lighting'],
 ['creative_agent','Build an interesting composition of three objects'],['creative_agent','Come up with a great material'],['creative_agent','Choose the better of two views, but do not change anything'],
 ['creative_agent','Make it look like an ad; keep the power at 70%'],['creative_agent','Choose a shade of red for this packaging'],
 ['dot','Paint the folder red'],['dot','Move the glass to the left'],['dot','Set the light to 40%'],['dot','Turn on the white studio'],['dot','Duplicate the second object'],
 ['semantic_context','Make it like before'],['semantic_context','This one a little differently']
]
for(const [expectation,prompt] of cases)test(expectation+' | '+prompt,async t=>{
 const document=randomUUID(),access={document,generation:1,visit:1,write:true,image:false}
 const key='fixture_'+randomUUID(),deviceId='fixture_semantic',host={access:()=>access,call:async()=>({ok:true,value:{document,revision:1}})}
 const svc=createDotService({host,deviceToken:key,deviceId,deliver:async p=>{const b=JSON.parse(p.body);return b.type==='verification'?{status:200,body:{challenge:b.challenge}}:{status:202}}})
 t.after(()=>svc.closeSession())
 const dispatch=(method,params)=>svc.dispatch({jsonrpc:'2.0',id:1,method,params},key)
 const p=svc.pair();assert.ok((await dispatch('events/subscribe',{name:'job.ready',arguments:{device_id:deviceId,pairing_code:p.pairingCode},delivery:{mode:'webhook',url:'https://fixture.openai.com/device',secret:'whsec_'+Buffer.alloc(32,3).toString('base64')},cursor:null})).result.id)
 const j=await svc.submit({prompt,visit:1});await svc.deliverPending(j.id)
 const r=await dispatch('tools/call',{name:'job_get',arguments:{device_id:deviceId,job_id:j.id,request_id:randomUUID()}})
 const v=JSON.parse(r.result.content[0].text)
 assert.equal(v.prompt,prompt);assert.deepEqual(v.routing_policy,routingPolicy);assert.equal(v.routing_policy.classify,'semantic_in_cloud')
 assert.ok(v.routing_policy[expectation]||expectation==='semantic_context'&&v.routing_policy.mixed)
 assert.equal(v.intent,null);assert.equal(v.require_edit,null);assert.equal(v.image_request_id,undefined)
 assert.equal(v.route,undefined);assert.equal(v.routing_hint,undefined) // no local classifier or fake worker receipt
})
