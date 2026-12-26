import {closeSync,existsSync,fstatSync,lstatSync,openSync,readFileSync,readSync,readdirSync,renameSync,statSync} from 'node:fs'
import {join} from 'node:path'
import {setTimeout as sleep} from 'node:timers/promises'

const exists=file=>{try{lstatSync(file);return true}catch(e){if(e.code==='ENOENT')return false;throw e}}

const crcTable=Array.from({length:256},(_,n)=>{for(let bit=8;bit--;) n=n&1 ? n>>>1^0x82f63b78 : n>>>1; return n})
function checksum(bytes) { // CRC-32C, turned and shifted the way LevelDB stores it
  let crc=-1
  for(const byte of bytes) crc=crcTable[(crc^byte)&255]^crc>>>8
  crc=~crc
  return ((crc>>>15|crc<<17)+0xa282ead8)>>>0
}
// The records of a LevelDB log, or null where LevelDB reports damage. A cut last record is normal for it.
function readRecords(bytes) {
  const BLOCK=32768, records=[]
  let begun=null
  for(let at=0;at+7<=bytes.length;) {
    const blockEnd=at-at%BLOCK+BLOCK, type=bytes[at+6], end=at+7+bytes.readUInt16LE(at+4)
    if(blockEnd-at<7 || (!type && end===at+7)) { // the unused rest of a block
      if(blockEnd-at>=7 && begun) return null
      at=blockEnd
      continue
    }
    if(end>blockEnd || end>bytes.length) { if(blockEnd<=bytes.length) return null; break }
    if(checksum(bytes.subarray(at+6,end))!==bytes.readUInt32LE(at)) return null
    const data=bytes.subarray(at+7,end), first=type===1 || type===2 // 1 whole, 2 first, 3 middle, 4 last
    if(type>4 || (first ? begun?.length : !begun)) return null
    begun=first ? data : Buffer.concat([begun,data])
    if(type===1 || type===4) { records.push(begun); begun=null }
    at=end
  }
  return records
}
// What MANIFEST says about the database: its data files with their sizes. Null when a required field is missing.
function readManifest(records) {
  const files=new Map(), fields=new Set()
  for(const record of records) {
    let at=0
    const number=()=>{ let n=0; for(let unit=1;;unit*=128) { const byte=record.readUInt8(at++); n+=(byte&127)*unit; if(byte<128) return n } }
    const skip=()=>{ const length=number(); at+=length }
    while(at<record.length) {
      const field=number()
      fields.add(field)
      if(field===1) skip()
      else if([2,3,4,9].includes(field)) number()
      else if(field===5) { number(); skip() }
      else if(field===6) { number(); files.delete(number()) }
      else if(field===7) { number(); files.set(number(),number()); skip(); skip() }
      else throw Error('A newer format')
    }
  }
  return [2,3,4].every(field=>fields.has(field)) ? files : null
}
// Every data file ends with the same eight bytes. A cut or zeroed one does not have them in their place.
const tableEnd=Buffer.from('57fb808b247547db','hex')
function wholeTable(database,number,size) {
  const path=['.ldb','.sst'].map(type=>join(database,String(number).padStart(6,'0')+type)).find(exists)
  if(!path) return false
  const file=openSync(path,'r'), end=Buffer.alloc(8)
  try {
    const stat=fstatSync(file)
    if(!stat.isFile()) throw Error('Not a file') // On a Mac an empty folder is smaller than any data file.
    if(stat.size<size) return false
    if(readSync(file,end,0,8,size-8)!==8) throw Error('Not read')
    return end.equals(tableEnd)
  } finally { closeSync(file) }
}

// 'ok', 'damaged', 'broken' or 'unknown'. Chromium cannot open a damaged database and leaves its files alone: CURRENT
// names a file that is not there. A broken one it silently replaces with an empty one, so it must be set aside before
// a page opens it: only what Chromium is sure to erase counts. A locked or unreadable file may be a passing problem.
export function storageState(database) {
  const current=()=>readFileSync(join(database,'CURRENT'),'utf8')
  try {
    if(!exists(join(database,'CURRENT'))) // It is made anew from the logs, and the data files are erased.
      return readdirSync(database).some(name=>/^\d+\.(ldb|sst)$/.test(name) && statSync(join(database,name)).size) ? 'broken' : 'unknown'
    const name=current(), manifest=join(database,name.slice(0,-1))
    if(!name.endsWith('\n')) return current()===name ? 'broken' : 'unknown'
    const missing=()=>!exists(manifest)
    // A working database replaces its MANIFEST: CURRENT must still name the missing one.
    if(missing()) return current()===name && missing() ? 'damaged' : 'unknown'
    if(!statSync(manifest).isFile()) return 'unknown'
    const bytes=readFileSync(manifest), records=readRecords(bytes), files=records && readManifest(records)
    if(files && [...files].every(([number,size])=>wholeTable(database,number,size))) return 'ok'
    // The same goes for the files that MANIFEST names.
    return current()===name && readFileSync(manifest).equals(bytes) ? 'broken' : 'unknown'
  } catch { return 'unknown' }
}

// Renames the folder next to itself and returns the new path. Nothing is copied, deleted or replaced.
export async function setAsideFolder(folder,{date=new Date(),rename=renameSync,attempts=5}={}) {
  const day=[date.getFullYear(),date.getMonth()+1,date.getDate()].map(n=>String(n).padStart(2,'0')).join('-')
  for(let attempt=1;;attempt++) {
    let target=folder+'-damaged-'+day
    for(let n=2;exists(target);n++) target=folder+'-damaged-'+day+'-'+n
    try { rename(folder,target); return target }
    catch(e) {
      // Windows refuses while an antivirus or Chromium still holds a file; that is usually brief.
      if(attempt>=attempts || !['EBUSY','EPERM','EACCES'].includes(e.code)) throw e
      await sleep(200)
    }
  }
}

// The page can only name one of three operations. The folder is known here, never sent by the page.
export function attachDamagedStorage({win,ipcMain,origin,storagePath,shell}) {
  const web=win.webContents, folder=join(storagePath,'IndexedDB')
  const database=join(folder,origin.replace('://','_').replace(':','_')+'.indexeddb.leveldb')
  let aside=null, moving=false, startedNew=false
  const state=()=>storageState(database).replace('broken','damaged') // for the page both mean the same
  const operations={
    check:()=>({ok:true,state:state(),...(startedNew && {path:aside})}),
    async setAside() {
      if(moving) return {ok:false,error:'BUSY'}
      if(state()!=='damaged') return {ok:false,error:'NOT_DAMAGED'}
      moving=true
      try { aside=await setAsideFolder(folder); return {ok:true,path:aside} }
      catch { return {ok:false,error:'BUSY'} }
      finally { moving=false }
    },
    reveal() { if(!aside) return {ok:false,error:'NOTHING_TO_SHOW'}; shell.showItemInFolder(aside); return {ok:true} },
  }
  ipcMain.handle('mogup-storage:action',(event,name,...rest)=>{
    if(web.isDestroyed() || event.sender!==web || event.senderFrame!==web.mainFrame || web.getURL()!==origin+'/') return {ok:false,error:'FORBIDDEN'}
    if(rest.length || !Object.hasOwn(operations,name)) return {ok:false,error:'UNKNOWN'}
    return operations[name]()
  })
  win.on('closed',()=>ipcMain.removeHandler('mogup-storage:action'))
  return {
    // Before the page is loaded, and only by the copy of Mogup that holds the port.
    async saveBroken() {
      // An antivirus may hold a file for a moment, and Chromium would get to it right after.
      for(let attempt=0;attempt<5 && existsSync(database) && storageState(database)==='unknown';attempt++) await sleep(200)
      if(storageState(database)!=='broken') return
      try { aside=await setAsideFolder(folder); startedNew=true }
      catch { throw Object.assign(Error('The database with your saved work is damaged, and its folder could not be renamed: another program may be using it. '+
        'Mogup did not open, so nothing in it has changed. Restart the computer and open Mogup again.\n\n'+folder),{code:'STORAGE_BUSY'}) }
    },
  }
}
