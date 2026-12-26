import test from 'node:test'
import assert from 'node:assert/strict'
import {chmod,mkdir,mkdtemp,readFile,rm,symlink,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {gzipSync} from 'node:zlib'
import {createPackage} from '@electron/asar'
import {comparePackages,contents} from './compare-packages.mjs'

const data=Buffer.from('some data that packs well, '.repeat(200))
const gz=(bytes,level=9)=>{ const packed=gzipSync(bytes,{level}); packed[8]=2; return packed }
async function pack(t,change=async()=>{}) {
  const root=await mkdtemp(join(tmpdir(),'mogup-compare-')), dir=join(root,'editor')
  t.after(()=>rm(root,{recursive:true,force:true}))
  await mkdir(join(dir,'assets'),{recursive:true})
  await writeFile(join(dir,'main.mjs'),'main'); await writeFile(join(dir,'run.sh'),'run'); await writeFile(join(dir,'assets/empty'),'')
  await writeFile(join(dir,'assets/twin.mjs'),'main')
  await writeFile(join(dir,'assets/data.js.gz'),gz(data))
  await change(dir)
  await createPackage(dir,join(root,'x.asar'))
  return readFile(join(root,'x.asar'))
}
// The same package with another header text.
function reheader(archive,edit) {
  const size=archive.readUInt32LE(12), start=16+Math.ceil(size/4)*4, text=edit(archive.subarray(16,16+size).toString())
  const length=Buffer.byteLength(text), padded=Math.ceil(length/4)*4, head=Buffer.alloc(16+padded)
  head.writeUInt32LE(4,0); head.writeUInt32LE(8+padded,4); head.writeUInt32LE(4+padded,8); head.writeUInt32LE(length,12); head.write(text,16)
  return Buffer.concat([head,archive.subarray(start)])
}

test('the same files packed by another zlib are the same package',async t=>{
  const first=await pack(t), second=await pack(t,async dir=>{ const other=gz(data,1); other[9]=19; await writeFile(join(dir,'assets/data.js.gz'),other) })
  assert.notDeepEqual(first,second)
  assert.equal(comparePackages(first,second),7)
})

test('a changed byte, an extra, missing or renamed file and another flag are named',async t=>{
  const good=await pack(t), changed=Buffer.from(data); changed[100]^=1
  for(const [change,reason] of [
    [dir=>writeFile(join(dir,'assets/data.js.gz'),gz(changed)),/^\/assets\/data\.js\.gz has other contents$/m],
    [dir=>writeFile(join(dir,'main.mjs'),'Main'),/^\/main\.mjs has other contents$/m],
    [dir=>writeFile(join(dir,'assets/extra.js'),''),/^\/assets\/extra\.js is only in the second package$/m],
    [dir=>mkdir(join(dir,'extra')),/^\/extra is only in the second package$/m],
    [dir=>rm(join(dir,'run.sh')),/^\/run\.sh is only in the first package$/m],
    // Windows keeps no executable flag.
    ...(process.platform==='win32' ? [] : [[dir=>chmod(join(dir,'run.sh'),0o755),/^\/run\.sh has another type or executable flag$/m]]),
  ]) {
    const other=await pack(t,change)
    assert.throws(()=>comparePackages(good,other),reason)
  }
})

test('a package that could be read in two ways is refused',async t=>{
  const good=await pack(t), refuse=(archive,reason)=>assert.throws(()=>contents(archive),reason)
  const odd=async(bytes)=>pack(t,dir=>writeFile(join(dir,'assets/data.js.gz'),bytes))
  refuse(await odd(Buffer.concat([gz(data),gz(Buffer.from('second'))])),/more than one packed file/)
  refuse(await odd(Buffer.concat([gz(data),Buffer.from('tail')])),/more than one packed file/)
  refuse(await odd(data),/not packed the way/)
  refuse(await pack(t,dir=>symlink('main.mjs',join(dir,'link'))),/link is not a plain file/)
  refuse(Buffer.concat([good,Buffer.from('hidden')]),/bytes outside of the files/)
  refuse(reheader(good,text=>text.replace('{"files":{','{"files":{"main.mjs":{"size":0,"offset":"0"},')),/repeats a name/)
  refuse(reheader(good,text=>text.replace('"main.mjs":{','"main.mjs":{"unpacked":true,')),/main\.mjs is not a plain file/)
  refuse(reheader(good,text=>text.replace('"main.mjs"','"../main.mjs"')),/Unexpected file name/)
  const wrong=Buffer.from(good); wrong[wrong.indexOf('main',16+wrong.readUInt32LE(12))]^=1; refuse(wrong,/does not match its own hashes/)
  for(const [from,to] of [['"algorithm":"SHA256"','"algorithm":"SHA512"'],['"blockSize":4194304','"blockSize":4194305'],[/"blocks":\["./,'"blocks":["x'],['"blocks":[','"note":1,"blocks":[']])
    refuse(reheader(good,text=>text.replace(from,to)),/does not match its own hashes/)
  refuse(reheader(good,text=>text.replace(/"offset":"(\d+)"/,'"offset":["$1"]')),/is not a plain file/)
  refuse(reheader(good,text=>text.replace('"offset":"0"','"offset":"0","executable":1')),/is not a plain file/)
  refuse(reheader(good,text=>text.replace('"files":{','"files":[],"x":{')),/is not a plain folder/)
  refuse(good.subarray(0,-1),/cut off/)
  refuse(Buffer.from('not a package, only some text'),/Not an asar package/)
})
