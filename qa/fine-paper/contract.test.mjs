import {strict as assert} from 'node:assert'
import {test} from 'node:test'
import vm from 'node:vm'
import {readFileSync as read} from 'node:fs'
const code=read(new URL('../../src/packaging-finishes.js',import.meta.url),'utf8').match(/const metalSleeps=[\s\S]*?\nconst metalOf=.*/)[0]+'\n'+read(new URL('../../src/fine-paper.js',import.meta.url),'utf8')
const studio=read(new URL('../../src/studio.js',import.meta.url),'utf8')
const policy=studio.slice(studio.indexOf('let inkDeviceEdge='),studio.indexOf('function backIsFlat'))
const library=vm.runInNewContext(read(new URL('../../assets/products.js',import.meta.url),'utf8')+'\n;products')
// As described by the models of the other branches of this update.
const coming={
  brochureOpen:{category:'print',material:'paper',shape:'book',style:'spread'},
  envelopeDL:{category:'print',material:'paper',shape:'card',style:'envelope'},
  stickerRound:{category:'print',material:'paper',shape:'card',style:'sticker'},
  bagPaper:{category:'package',material:'paper',shape:'box',style:'carrier'},
}
const paperRecipes={fine20:1,paperSatin:1,paperSilk:1,paperCoated:1}
function run(expr,products={...library,...coming}){return vm.runInNewContext(code+'\n'+policy+'\n'+expr,{products,modelScale:()=>1/35,ownScale:(o,v=o.scale)=>v/(o.fit||1),
  catalogRecipe:o=>o.catalogFinishId,selectedShellFinish:o=>o.surfaceFinishId,paperFinishRecipe:o=>paperRecipes[o.paperFinishId],metalOf:o=>o.metal||0,clearPaperFinish:o=>{delete o.paperFinishId},flatModel:()=>false,flowSheets:()=>0,backIsFlat:()=>false})}
test('untouched project keeps the entire old budget; one resident physical image reserves all ten mips, even after deselection',()=>{
  assert.equal(run("fineInkRoom(1234567,false,[{kind:'noteWire'}])"),1234567)
  assert.equal(run("fineInkRoom(1234567,true,[])"),1234567-349525)
  assert.equal(run("fineInkRoom(1234567,false,Array(16).fill({kind:'card90',paperFinishId:'fine20'}))"),1234567-349525)
})
test('every paper and board model takes fibres by its material; film, plastic, cloth, glass and metal never do',()=>{
  const paper=Object.keys(library).filter(kind=>library[kind].material==='paper'&&!library[kind].film)
  assert.ok(paper.length>=25)
  for(const kind of [...paper,...Object.keys(coming),'box','book','poster'])assert.equal(run(`finePaperEligible({kind:'${kind}'})`),true,kind)
  for(const kind of [...Object.keys(library).filter(kind=>!paper.includes(kind)),'cup','can','bottle','unknown'])assert.equal(run(`finePaperEligible({kind:'${kind}'})`),false,kind)
  assert.equal(run("finePaperActive({kind:'boxTuck',glass:true,paperFinishId:'fine20'})"),false)
})
test('new stationery starts on fibres, packaging only offers them',()=>{
  const start=kind=>run(`startFinePaper({kind:'${kind}'}).paperFinishId`)
  for(const kind of ['card90','flyerDL','sheetA4','posterA2','bookletA5','folderClosed','folderPFI','noteWire','brochureOpen','envelopeDL','stickerRound','book','poster'])assert.equal(start(kind),'fine20',kind)
  for(const kind of ['boxTuck','bagPaper','cupLatte','box','packPouch','badgeEvent','signWall'])assert.equal(start(kind),undefined,kind)
})
test('a finish somebody picked stays',()=>{
  assert.equal(run("startFinePaper({kind:'card90',paperFinishId:'paperSilk'}).paperFinishId"),'paperSilk')
  assert.equal(run("startFinePaper({kind:'card90',catalogFinishId:'foil'}).paperFinishId"),undefined)
  assert.equal(run("startFinePaper({kind:'card90',surfaceFinishId:'film'}).paperFinishId"),undefined)
  assert.equal(run("(()=>{const o={kind:'card90',paperFinishId:'fine20',gloss:88,metal:0};glossOverPaper(o);return o.paperFinishId})()"),undefined)
  assert.equal(run("(()=>{const o={kind:'card90',paperFinishId:'fine20',gloss:6,metal:0};glossOverPaper(o);return o.paperFinishId})()"),'fine20')
})
test('a size given by hand adds paper, it does not stretch the fibres',()=>{
  assert.equal(run("finePaperSpan({kind:'card90',scale:1,height:1}).join()"),'1,1')
  assert.equal(run("finePaperSpan({kind:'card90',scale:2,height:3,fit:.5}).join()"),'4,6')
  assert.equal(run("finePaperUnit({kind:'card90',fit:.5})*35"),.5)
})
test('constrained promotion accounts for shared RGBA and does not exceed cap',()=>{
  const v=run("const b=24*1024**2,items=Array(5).fill({kind:'box'}),t=textureSize('box',false),s=inkSceneScale(items,8192,fineInkRoom(b,true,items));({s,used:items.length*t[0]*t[1]*s*s+349525,b})")
  assert.ok(v.s>1&&v.s<3&&v.used<=v.b+.0000001)
})
test('catalogue ships the local 144 px proof sample via the production HTTP allowlist', async()=>{
 const f='assets/swatch-paper.fine20-v2.webp';
 const {files,readStaticAsset}=await import('../../server.mjs');assert(files.has(f));const b=await readStaticAsset(f);assert.equal(b.toString('ascii',0,4),'RIFF');assert.equal(b.toString('ascii',8,16),'WEBPVP8 ');assert.equal(b.readUInt16LE(26)&0x3fff,144);assert.equal(b.readUInt16LE(28)&0x3fff,144)
})
