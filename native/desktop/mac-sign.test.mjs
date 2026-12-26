import test from 'node:test'
import assert from 'node:assert/strict'
import {layout,view} from './mac-sign.mjs'
import {digest} from './releases.mjs'

// Reads .DS_Store the way Finder does: from the header to the table of blocks, the tree and its records.
function read(file) {
  const u32=at=>file.readUInt32BE(at), block=address=>({at:4+(address&~31),size:2**(address&31)})
  assert.equal(u32(0),1); assert.equal(file.toString('latin1',4,8),'Bud1'); assert.equal(u32(8),u32(16))
  const root=4+u32(8), blocks=Array.from({length:u32(root)},(_,i)=>block(u32(root+8+i*4)))
  const names=root+8+256*4
  assert.equal(u32(names),1); assert.equal(file.toString('latin1',names+4,names+9),'\x04DSDB')
  // Used and free blocks together cover the whole space once, apart from the header.
  const spans=blocks.map(({at,size})=>[at-4,size])
  let at=names+13
  for(let power=0;power<32;power++) {
    const count=u32(at); at+=4
    for(let i=0;i<count;i++,at+=4) spans.push([u32(at),2**power])
  }
  let end=32
  for(const [start,size] of spans.sort((a,b)=>a[0]-b[0])) { assert.equal(start,end); assert.equal(start%size,0); end+=size }
  assert.equal(end,2**31)
  const tree=blocks[u32(names+9)].at, leaf=blocks[u32(tree)]
  assert.equal(u32(leaf.at),0); assert.equal(u32(leaf.at+4),u32(tree+8))
  const records=[]
  at=leaf.at+8
  for(let i=0;i<u32(tree+8);i++) {
    const length=u32(at)*2, name=Buffer.from(file.subarray(at+4,at+4+length)).swap16().toString('utf16le')
    const [id,type]=[0,4].map(skip=>file.toString('latin1',at+4+length+skip,at+8+length+skip))
    at+=12+length
    const size=type==='blob'?u32(at):4
    if(type==='blob') at+=4
    records.push({name,id,value:file.subarray(at,at+size)}); at+=size
  }
  assert(at<=leaf.at+leaf.size)
  return records
}

test('the window of the disk image: the app on the left, Applications on the right, both inside',()=>{
  const records=read(layout()), keys=records.map(({name,id})=>name.toLowerCase()+'/'+id)
  assert.deepEqual(keys,[...keys].sort()); assert.equal(new Set(keys).size,keys.length)
  const icons=Object.fromEntries(records.filter(({id})=>id==='Iloc').map(({name,value})=>[name,[value.readUInt32BE(0),value.readUInt32BE(4)]]))
  assert.deepEqual(icons,view.at)
  assert(icons['Mogup.app'][0]+view.icon<icons.Applications[0])
  for(const [x,y] of Object.values(icons)) assert(x>=view.icon/2&&x+view.icon/2<=view.window.width&&y>=view.icon/2&&y+view.icon/2+60<=view.window.height)
  const find=id=>records.find(record=>record.id===id).value.toString('latin1')
  assert.equal(find('icvl'),'icnv')
  assert.match(find('bwsp'),/^bplist00.*\{\{240, 300\}, \{540, 320\}\}/s)
  assert.match(find('icvp'),/^bplist00.*backgroundColorRed.*iconSize/s)
})

test('the file is the same on every computer',()=>{
  assert.equal(digest(layout()),'be4391916f16e560f3c2b188714314e4fc65f0548227537af6707f221c61b8da')
})
