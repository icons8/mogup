// node compare-packages.mjs BUILT.asar SECOND.asar — before a release is signed: is the package that somebody built the
// same as a second one, built from the same commit on another computer?
// The SHA-256 of the two may differ, because zlib packs the .gz files inside differently on ARM and on x64. So this
// compares the contents: the paths, the executable flags and the SHA-256 of every file, a .gz file after unpacking.
// Whatever apps could read in another way than this script is refused: links, files kept outside the archive, bytes that
// belong to no file, a header with repeated names, a .gz file with anything but one plain stream.
import {createHash} from 'node:crypto'
import {readFile} from 'node:fs/promises'
import {pathToFileURL} from 'node:url'
import {crc32,inflateRawSync} from 'node:zlib'
import {PACKAGE_LIMIT} from './releases.mjs'

const digest=bytes=>createHash('sha256').update(bytes).digest('hex')
const need=(ok,text)=>{ if(!ok) throw Error(text) }
const only=(entry,keys)=>Object.keys(entry).every(key=>keys.includes(key))

function unpack(path,bytes) {
  // The header build.mjs writes: no name, no date, best compression. Byte 9 names the system it was packed on.
  need(bytes.length>18 && bytes.subarray(0,9).equals(Buffer.from([31,139,8,0,0,0,0,0,2])),path+' is not packed the way build.mjs does it')
  let result
  try { result=inflateRawSync(bytes.subarray(10,-8),{info:true,maxOutputLength:64*1024*1024}) } catch { throw Error(path+' cannot be unpacked') }
  const {buffer,engine}=result
  need(engine.bytesWritten===bytes.length-18 && bytes.readUInt32LE(bytes.length-8)===crc32(buffer) && bytes.readUInt32LE(bytes.length-4)===buffer.length%2**32,path+' holds more than one packed file or is damaged')
  return buffer
}

// The hashes @electron/asar writes for every file: of the whole file and of each 4 MB block.
const BLOCK=4*1024*1024
function integrity(bytes) {
  const blocks=[]
  for(let i=0;i===0 || i<bytes.length;i+=BLOCK) blocks.push(digest(bytes.subarray(i,i+BLOCK)))
  return JSON.stringify({algorithm:'SHA256',hash:digest(bytes),blockSize:BLOCK,blocks})
}

// Path => what must be the same in both packages.
export function contents(archive) {
  need(archive.length>16,'Not an asar package')
  need(archive.length<=PACKAGE_LIMIT,'The package is larger than installed apps accept')
  const text=archive.subarray(16,16+archive.readUInt32LE(12)).toString('utf8')
  const size=Buffer.byteLength(text), padded=Math.ceil(size/4)*4, prefix=Buffer.alloc(16+padded)
  prefix.writeUInt32LE(4,0); prefix.writeUInt32LE(8+padded,4); prefix.writeUInt32LE(4+padded,8); prefix.writeUInt32LE(size,12); prefix.write(text,16)
  need(prefix.equals(archive.subarray(0,prefix.length)),'Not an asar package, or its header is damaged')
  let header; try { header=JSON.parse(text) } catch { throw Error('The header of the package is damaged') }
  need(JSON.stringify(header)===text,'The header of the package repeats a name or is written in an unusual way')

  const body=archive.subarray(prefix.length), found=new Map(), places=[]
  const walk=(folder,entry)=>{
    need(entry.files && typeof entry.files==='object' && !Array.isArray(entry.files) && only(entry,['files']),(folder||'/')+' is not a plain folder')
    found.set(folder||'/','folder')
    for(const [name,item] of Object.entries(entry.files)) {
      const path=folder+'/'+name
      need(name && name!=='.' && name!=='..' && !/[\/\\\0]/.test(name),'Unexpected file name '+JSON.stringify(path))
      need(item && typeof item==='object' && !Array.isArray(item),path+' is not a plain file inside the package')
      if(Object.hasOwn(item,'files')) { walk(path,item); continue }
      need(only(item,['size','offset','integrity','executable']) && Number.isSafeInteger(item.size) && item.size>=0 && typeof item.offset==='string' && /^(0|[1-9]\d{0,8})$/.test(item.offset) && [undefined,true].includes(item.executable),path+' is not a plain file inside the package')
      const start=Number(item.offset), bytes=body.subarray(start,start+item.size)
      need(bytes.length===item.size,path+' is cut off')
      need(JSON.stringify(item.integrity)===integrity(bytes),path+' does not match its own hashes in the header')
      places.push([start,item.size,path])
      found.set(path,(item.executable ? 'executable ' : 'file ')+digest(path.endsWith('.gz') ? unpack(path,bytes) : bytes))
    }
  }
  walk('',header)
  // Two files with the same contents share one place in the package.
  let end=0, last=''
  for(const [start,length,path] of places.sort((a,b)=>a[0]-b[0] || a[1]-b[1])) {
    if(last===start+' '+length) continue
    need(start===end,'There are bytes outside of the files before '+path)
    end+=length; last=start+' '+length
  }
  need(end===body.length,'There are bytes outside of the files at the end of the package')
  return found
}

export function comparePackages(built,second) {
  const a=contents(built), b=contents(second), wrong=[]
  for(const path of new Set([...a.keys(),...b.keys()])) {
    if(!b.has(path)) wrong.push(path+' is only in the first package')
    else if(!a.has(path)) wrong.push(path+' is only in the second package')
    else if(a.get(path)!==b.get(path)) wrong.push(path+(a.get(path).split(' ')[0]===b.get(path).split(' ')[0] ? ' has other contents' : ' has another type or executable flag'))
  }
  need(!wrong.length,'The packages differ:\n'+wrong.sort().join('\n'))
  return a.size
}

if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const files=process.argv.slice(2)
  try {
    need(files.length===2,'Usage: node compare-packages.mjs BUILT.asar SECOND.asar')
    const [built,second]=await Promise.all(files.map(file=>readFile(file)))
    console.log('Same contents, '+comparePackages(built,second)+' files and folders.\nThe hash to sign: '+digest(built)+'\nThe second build:  '+digest(second))
  } catch(error) { console.error(error.message); process.exitCode=1 }
}
