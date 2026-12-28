import test from 'node:test'
import assert from 'node:assert/strict'
import {EventEmitter} from 'node:events'
import {chmodSync,mkdtempSync,mkdirSync,readFileSync,readdirSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {basename,join} from 'node:path'
import {attachDamagedStorage,setAsideFolder,storageState} from '../../server/damaged-storage.mjs'

const origin='http://127.0.0.1:1234'
function profile(t) {
  const dir=mkdtempSync(join(tmpdir(),'mogup-storage-')); t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const folder=join(dir,'IndexedDB'), database=join(folder,'http_127.0.0.1_1234.indexeddb.leveldb'), blob=join(folder,'http_127.0.0.1_1234.indexeddb.blob')
  mkdirSync(database,{recursive:true}); mkdirSync(join(blob,'1'),{recursive:true})
  // What was left on the computer where this happened.
  for(const [name,text] of [['CURRENT','MANIFEST-000001\n'],['LOCK',''],['LOG',''],['LOG.old','']]) writeFileSync(join(database,name),text)
  writeFileSync(join(blob,'1','7'),'image')
  return {dir,folder,database}
}
// A small database written by Chromium: MANIFEST-000004 names 000005.ldb.
const manifest=Buffer.from('9tAXxwoAAQEIaWRiX2NtcDFbBwDiKgABAgYJAAMHBAMHAAXZAQ0AAAAAAAECAAAAAAAADgAAAAAyAAEBAAAAAAAA','base64')
const table=Buffer.from('AA0BAAAAAAABAgAAAAAAAAUECQUCAQMAAAAAAAAVAAAAEAQKAjIAAQEAAAAAAAAIAQAAAAABAAAAALBH8PKAgzAgTogAMwYAAAAACQAAAAsAWNAjFwAiAmZpbHRlci5sZXZlbGRiLkJ1aWx0aW5CbG9vbUZpbHRlcjI+EgAAAAABAAAAAAdqmEcADgIAAAAAMgABAQAAAAAAAAA5AAAAAAEAAAAAVb1FnlUviQEbAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABX+4CLJHVH2w==','base64')
// One record with its checksum, as LevelDB writes it.
function manifestOf(content) {
  let crc=-1
  for(const byte of [1,...content]) { crc^=byte; for(let bit=8;bit--;) crc=crc&1 ? crc>>>1^0x82f63b78 : crc>>>1 }
  crc=~crc
  const head=Buffer.alloc(7)
  head.writeUInt32LE(((crc>>>15|crc<<17)+0xa282ead8)>>>0); head.writeUInt16LE(content.length,4); head[6]=1
  return Buffer.concat([head,Buffer.from(content)])
}
// A log is written the same way as MANIFEST, only the content of the records differs.
const log=Buffer.concat([manifest,manifest])
function healthy(t) {
  const made=profile(t)
  for(const [name,data] of [['CURRENT','MANIFEST-000004\n'],['MANIFEST-000004',manifest],['000005.ldb',table],['000006.log',log]]) writeFileSync(join(made.database,name),data)
  return made
}
function bridge(dir) {
  const web={isDestroyed:()=>false,getURL:()=>origin+'/',mainFrame:{}}, win=new EventEmitter(), shown=[]
  win.webContents=web
  let handler
  const storage=attachDamagedStorage({win,origin,storagePath:dir,shell:{showItemInFolder:path=>shown.push(path)},
    ipcMain:{handle:(_,h)=>{handler=h},removeHandler:()=>{handler=null}}})
  return {win,web,shown,storage,open:()=>!!handler,call:(name,event={sender:web,senderFrame:web.mainFrame},...rest)=>handler(event,name,...rest)}
}

test('damage that Chromium leaves alone is for the person to decide',t=>{
  const {database}=healthy(t)
  assert.equal(storageState(database),'ok')
  for(const text of ['MANIFEST-000999\n','MANIFEST-000004\r\n','MANIFEST-\n','other text\n']) {
    writeFileSync(join(database,'CURRENT'),text); assert.equal(storageState(database),'damaged')
  }
  writeFileSync(join(database,'CURRENT'),'MANIFEST-000004\n')
  rmSync(join(database,'MANIFEST-000004')); assert.equal(storageState(database),'damaged')
})

// Each of these was tried in Electron 45.8.2: Chromium deleted the files and started an empty database.
const cut=(bytes,size)=>bytes.subarray(0,size), changed=(bytes,at)=>{const copy=Buffer.from(bytes);copy[at]^=1;return copy}
const broken={
  'CURRENT of zeros':['CURRENT',Buffer.alloc(16)],
  'empty CURRENT':['CURRENT',''],
  'cut CURRENT':['CURRENT','MANIFEST-0000'],
  'CURRENT without its line break':['CURRENT','MANIFEST-000004'],
  'CURRENT that names another file':['CURRENT','000005.ldb\n'],
  'no CURRENT beside the data':['CURRENT'],
  'MANIFEST of zeros':['MANIFEST-000004',Buffer.alloc(manifest.length)],
  'empty MANIFEST':['MANIFEST-000004',''],
  'cut MANIFEST':['MANIFEST-000004',cut(manifest,manifest.length-5)],
  'MANIFEST cut after its first record':['MANIFEST-000004',cut(manifest,17)],
  'changed MANIFEST':['MANIFEST-000004',changed(manifest,30)],
  'missing data file':['000005.ldb'],
  'data file of zeros':['000005.ldb',Buffer.alloc(table.length)],
  'cut data file':['000005.ldb',cut(table,100)],
  'log with a changed record':['000006.log',changed(log,60)],
  'log with zeros at its end':['000006.log',Buffer.concat([cut(log,40),Buffer.alloc(log.length-40)])],
}
for(const [what,[name,data]] of Object.entries(broken)) test('set aside before the page opens: '+what,async t=>{
  const {dir,folder,database}=healthy(t), file=join(database,name), b=bridge(dir)
  if(data===undefined) rmSync(file); else writeFileSync(file,data)
  const files=()=>readdirSync(dir,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>[e.name,readFileSync(join(e.parentPath,e.name),'hex')]).sort()
  const before=files()
  assert.equal(storageState(database),'broken')
  await b.storage.saveBroken()
  const [name2,...rest]=readdirSync(dir)
  assert.ok(name2.startsWith('IndexedDB-damaged-')); assert.deepEqual(rest,['IndexedDB-damaged.txt'])
  assert.deepEqual(files().filter(([name])=>name!==rest[0]),before)
  assert.deepEqual(await b.call('check'),{ok:true,state:'unknown',path:join(dir,name2)})
  await b.call('reveal'); assert.deepEqual(b.shown,[join(dir,name2)])
})

test('everything else stays where it is',async t=>{
  const same=async(change,state)=>{
    const {dir,database}=healthy(t), b=bridge(dir)
    change(database); await b.storage.saveBroken()
    assert.equal(storageState(database),state); assert.deepEqual(readdirSync(dir),['IndexedDB'])
    assert.equal('path' in await b.call('check'),false)
  }
  await same(()=>{},'ok')
  // An unused rest of a block and a last record that was not finished are normal.
  await same(database=>writeFileSync(join(database,'MANIFEST-000004'),Buffer.concat([manifest,Buffer.alloc(40000)])),'ok')
  await same(database=>writeFileSync(join(database,'MANIFEST-000004'),Buffer.concat([manifest,cut(manifest,12)])),'ok')
  await same(database=>rmSync(join(database,'MANIFEST-000004')),'damaged')
  // A log that was cut, is empty or belongs to the data files already.
  for(const size of [0,5,40,log.length-1]) await same(database=>writeFileSync(join(database,'000006.log'),cut(log,size)),'ok')
  await same(database=>writeFileSync(join(database,'000003.log'),changed(log,60)),'ok')
  // Files that cannot be read may be readable a minute later.
  for(const name of ['CURRENT','MANIFEST-000004','000005.ldb'])
    await same(database=>{rmSync(join(database,name));mkdirSync(join(database,name))},'unknown')
  // No tables: MANIFEST without its last field, the file. One of the logs holds the work, the other one was only begun.
  const small=manifestOf([1,8,...Buffer.from('idb_cmp1'),2,3,3,5,4,1])
  for(const [size,state] of [[0,'ok'],[5,'ok'],[log.length,'ok']]) await same(database=>{
    rmSync(join(database,'000005.ldb')); writeFileSync(join(database,'MANIFEST-000004'),small); writeFileSync(join(database,'000007.log'),cut(log,size))
  },state)
  // A small database has only a log. Without CURRENT Chromium opens it whole.
  await same(database=>{for(const name of ['CURRENT','000005.ldb'])rmSync(join(database,name));writeFileSync(join(database,'000006.log'),'data')},'unknown')
  // The same with a data file that was left over: the last MANIFEST does not name it.
  await same(database=>{rmSync(join(database,'CURRENT'));writeFileSync(join(database,'MANIFEST-000010'),small)},'unknown')
  // The first launch, and one that ended before there was anything to lose.
  await same(database=>rmSync(database,{recursive:true}),'unknown')
  await same(database=>{for(const name of ['CURRENT','000005.ldb','000006.log'])rmSync(join(database,name))},'unknown')
  const dir=mkdtempSync(join(tmpdir(),'mogup-storage-')); t.after(()=>rmSync(dir,{recursive:true,force:true}))
  await bridge(dir).storage.saveBroken(); assert.deepEqual(readdirSync(dir),[])
})

test('the whole folder is renamed with its files and an existing name is never replaced',async t=>{
  const {dir,folder,database}=profile(t), date=new Date(2026,11,4)
  mkdirSync(folder+'-damaged-2026-12-04')
  const path=await setAsideFolder(folder,{date})
  assert.equal(path,folder+'-damaged-2026-12-04-2')
  assert.deepEqual(readdirSync(dir).sort(),['IndexedDB-damaged-2026-12-04','IndexedDB-damaged-2026-12-04-2'])
  assert.deepEqual(readdirSync(database.replace(folder,path)).sort(),['CURRENT','LOCK','LOG','LOG.old'])
  assert.equal(readFileSync(join(path,'http_127.0.0.1_1234.indexeddb.blob/1/7'),'utf8'),'image')
})

test('busy files: a short lock is waited out, a long one leaves the folder as it was',async t=>{
  const {folder,database}=profile(t), busy=()=>{throw Object.assign(Error('busy'),{code:'EPERM'})}
  let calls=0
  await assert.rejects(setAsideFolder(folder,{attempts:2,rename:()=>{calls++;busy()}}),{code:'EPERM'})
  assert.equal(calls,2); assert.equal(storageState(database),'damaged')
  calls=0
  await setAsideFolder(folder,{rename:()=>{if(!calls++)busy()}})
  assert.equal(calls,2)
})

test('the page can only check, set aside a damaged database and show it',async t=>{
  const {dir,folder,database}=profile(t), b=bridge(dir)
  for(const event of [{sender:{},senderFrame:b.web.mainFrame},{sender:b.web,senderFrame:{}}])
    assert.deepEqual(await b.call('setAside',event),{ok:false,error:'FORBIDDEN'})
  assert.equal((await b.call('setAside',undefined,'/etc')).error,'UNKNOWN')
  assert.equal((await b.call('constructor')).error,'UNKNOWN')
  assert.equal((await b.call('reveal')).ok,false)
  writeFileSync(join(database,'MANIFEST-000001'),manifest); writeFileSync(join(database,'000005.ldb'),table)
  assert.equal((await b.call('setAside')).error,'NOT_DAMAGED')
  rmSync(join(database,'MANIFEST-000001'))
  assert.deepEqual(await b.call('check'),{ok:true,state:'damaged'})
  const [first,second]=await Promise.all([b.call('setAside'),b.call('setAside')])
  assert.equal(first.ok,true); assert.ok(first.path.startsWith(folder+'-damaged-')); assert.equal(second.ok,false)
  await b.call('reveal'); assert.deepEqual(b.shown,[first.path])
  b.web.getURL=()=>'https://example.com/'
  assert.equal((await b.call('check')).error,'FORBIDDEN')
  b.win.emit('closed'); assert.equal(b.open(),false)
})

test('a file that is busy for a moment is looked at again',async t=>{
  const {dir,database}=healthy(t), current=join(database,'CURRENT'), b=bridge(dir)
  rmSync(current); mkdirSync(current)
  setTimeout(()=>{rmSync(current,{recursive:true});writeFileSync(current,'')},300)
  await b.storage.saveBroken()
  assert.match(readdirSync(dir)[0],/^IndexedDB-damaged-[\d-]+$/)
})

test('a broken database that cannot be renamed keeps Mogup from opening',{skip:process.platform==='win32' || process.getuid?.()===0},async t=>{
  const {dir,database}=healthy(t), b=bridge(dir)
  writeFileSync(join(database,'CURRENT'),'')
  chmodSync(dir,0o500)
  try { await assert.rejects(b.storage.saveBroken(),e=>e.code==='STORAGE_BUSY' && e.message.includes(join(dir,'IndexedDB'))) }
  finally { chmodSync(dir,0o700) }
  assert.deepEqual(readdirSync(dir),['IndexedDB']); assert.equal(readdirSync(database).length,7)
})

test('projects that cannot be read: whole files are set aside only by their own request',async t=>{
  const {dir,database}=healthy(t), b=bridge(dir)
  assert.equal((await b.call('setAside')).error,'NOT_DAMAGED')
  rmSync(join(database,'000005.ldb')); mkdirSync(join(database,'000005.ldb')) // cannot be looked at
  assert.equal((await b.call('setAsideUnreadable')).error,'NOT_DAMAGED')
  rmSync(join(database,'000005.ldb'),{recursive:true}); writeFileSync(join(database,'000005.ldb'),table)
  const moved=await b.call('setAsideUnreadable')
  assert.deepEqual(readdirSync(dir).map(name=>join(dir,name)),[moved.path])
})

test('a database without tables is broken when its logs hold only zeros',t=>{
  const {database}=healthy(t)
  rmSync(join(database,'000005.ldb')); writeFileSync(join(database,'MANIFEST-000004'),manifestOf([2,3,3,5,4,1]))
  writeFileSync(join(database,'000006.log'),Buffer.alloc(500)); assert.equal(storageState(database),'broken')
  writeFileSync(join(database,'000007.log'),log); assert.equal(storageState(database),'ok')
})

test('the page tells about the folder at every launch until the person closes that window',async t=>{
  const {dir,database}=healthy(t), first=bridge(dir), note=join(dir,'IndexedDB-damaged.txt')
  writeFileSync(join(database,'CURRENT'),'')
  await first.storage.saveBroken()
  const {path}=await first.call('check')
  const second=bridge(dir)
  await second.storage.saveBroken()
  assert.equal((await second.call('check')).path,path)
  await second.call('reveal'); assert.deepEqual(second.shown,[path])
  await second.call('told'); assert.equal('path' in await second.call('check'),false)
  assert.equal('path' in await bridge(dir).call('check'),false)
  // Only a folder of that kind that is still there.
  for(const text of ['../elsewhere','IndexedDB-damaged-2020-01-01','']) {
    writeFileSync(note,text); assert.equal('path' in await bridge(dir).call('check'),false)
  }
  assert.deepEqual(readdirSync(dir).filter(name=>name!==basename(note)),[basename(path)])
})
