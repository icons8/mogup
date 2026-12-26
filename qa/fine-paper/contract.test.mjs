import {strict as assert} from 'node:assert'
import {test} from 'node:test'
import vm from 'node:vm'
import {readFileSync as read} from 'node:fs'
const code=read(new URL('../../fine-paper.js',import.meta.url),'utf8')
const studio=read(new URL('../../studio.js',import.meta.url),'utf8')
const policy=studio.slice(studio.indexOf('let inkDeviceEdge='),studio.indexOf('function backIsFlat'))
function run(expr){return vm.runInNewContext(code+'\n'+policy+'\n'+expr,{products:{},flatModel:()=>false,flowSheets:()=>0,backIsFlat:()=>false})}
test('untouched project keeps the entire old budget; one resident physical image reserves all ten mips, even after deselection',()=>{
  assert.equal(run("fineInkRoom(1234567,false,[{kind:'noteWire'}])"),1234567)
  assert.equal(run("fineInkRoom(1234567,true,[])"),1234567-349525)
  assert.equal(run("fineInkRoom(1234567,false,Array(16).fill({kind:'card90',paperFinishId:'fine20'}))"),1234567-349525)
})
test('eligibility never extends to cotton, glass or unknown forms',()=>{
  assert.equal(run("['noteWire','boxTuck','card90','mug','tee'].map(kind=>Number(finePaperActive({kind,paperFinishId:'fine20'}))).join('')"),'11100')
  assert.equal(run("finePaperActive({kind:'boxTuck',glass:true,paperFinishId:'fine20'})"),false)
})
test('constrained promotion accounts for shared RGBA and does not exceed cap',()=>{
  const v=run("const b=24*1024**2,items=Array(5).fill({kind:'box'}),t=textureSize('box',false),s=inkSceneScale(items,8192,fineInkRoom(b,true,items));({s,used:items.length*t[0]*t[1]*s*s+349525,b})")
  assert.ok(v.s>1&&v.s<3&&v.used<=v.b+.0000001)
})
test('catalogue ships the local 144 px proof sample via the production HTTP allowlist', async()=>{
 const f='assets/swatch-paper.fine20-v2.webp';
 const {files,readStaticAsset}=await import('../../server.mjs');assert(files.has(f));const b=await readStaticAsset(f);assert.equal(b.toString('ascii',0,4),'RIFF');assert.equal(b.toString('ascii',8,16),'WEBPVP8 ');assert.equal(b.readUInt16LE(26)&0x3fff,144);assert.equal(b.readUInt16LE(28)&0x3fff,144)
})
