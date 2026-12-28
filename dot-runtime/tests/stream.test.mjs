import test from 'node:test'
import assert from 'node:assert/strict'
import {PassThrough} from 'node:stream'
import {verifiedStream} from '../../server/dot-stream.mjs'
test('stream refuses unverified peers before any data transfer',()=>assert.throws(()=>verifiedStream(new PassThrough(),new PassThrough()),/NOT_VERIFIED/))
test('authenticated stream handles split/coalesced frames, then invalid input closes safely',()=>{
 const incoming=new PassThrough(),outgoing=new PassThrough(),messages=[]
 const a=verifiedStream(incoming,outgoing,{verified:true});a.on('message',m=>messages.push(m))
 incoming.write('{"a"');incoming.write(':1}\n{"b":2}\n')
 assert.deepEqual(messages,[{a:1},{b:2}])
 incoming.write('not json\n');assert.equal(a.connected,false)
 incoming.write('{"ignored":1}\n');assert.equal(messages.length,2)
})
test('authenticated stream caps frames before parse and closes',()=>{
 const i=new PassThrough(),o=new PassThrough();const a=verifiedStream(i,o,{verified:true})
 i.write(Buffer.alloc(4_000_001,65));assert.equal(a.connected,false)
})
