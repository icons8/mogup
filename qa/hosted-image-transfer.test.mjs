import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import '../src/dot-image-transfer.js'
const {create,maxBytes,partBytes}=globalThis.MogupImageTransfer
function packet(b,o={}){return {size:b.length,sha256:createHash('sha256').update(b).digest('hex'),part:0,data:b.toString('base64'),mime:'image/png',...o}}
function png(size=55){const b=Buffer.alloc(size);b.writeUInt32BE(0x89504e47);b.writeUInt32BE(0x0d0a1a0a,4);b.writeUInt32BE(13,8);b.write('IHDR',12);b.writeUInt32BE(2,16);b.writeUInt32BE(2,20);b.write('IEND',size-8);return b}
function jpeg(){return Buffer.from('ffd8ffc0000b080002000201011100ffda0008010100003f000000000000000000ffd9','hex')}
test('bounded raw PNG/JPEG, checksum, idempotent chunks and bounded actual decode',async t=>{
 let decodes=0;const old=globalThis.createImageBitmap
 globalThis.createImageBitmap=async b=>{decodes++;return {width:2,height:2,close(){}}};t.after(()=>{globalThis.createImageBitmap=old})
 for(const [kind,bytes] of [['image/png',png(partBytes*2+15)],['image/jpeg',jpeg()]]){
  const g=create(),full=packet(bytes,{mime:kind})
  for(let i=0,o=0;o<bytes.length;i++,o+=partBytes){const part={...full,part:i,data:bytes.subarray(o,o+partBytes).toString('base64')};assert.equal(g.append(part),Math.min(o+partBytes,bytes.length));assert.equal(g.append(part),Math.min(o+partBytes,bytes.length))}
  assert.equal((await g.finish()).width,2);await g.finish()
 }
 assert.equal(decodes,2)
 for(const bytes of [Buffer.alloc(80),Buffer.from('<svg>'.repeat(10)),png()]){
  const a=packet(bytes)
  if(bytes[0]===137)bytes.writeUInt32BE(30000,16)
  const g=create();g.append({...a,data:bytes.toString('base64')});await assert.rejects(g.finish(),/INVALID_IMAGE_TRANSFER/)
 }
 const bad=create();bad.append(packet(png(),{sha256:'0'.repeat(64)}));await assert.rejects(bad.finish(),/INVALID_IMAGE_TRANSFER/)
 const cut=create(),multi=png(partBytes+20),decl=packet(multi);cut.append({...decl,data:multi.subarray(0,partBytes).toString('base64')});await assert.rejects(cut.finish())
 const g=create(),b=png();for(const p of [packet(b,{size:maxBytes+1}),packet(b,{mime:'image/svg+xml'}),packet(b,{data:'https://invalid.invalid'}),packet(b,{part:1}),packet(b,{data:'A'.repeat(65000)})])assert.throws(()=>g.append(p))
 assert.equal(decodes,2)
})
