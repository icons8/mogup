import assert from 'node:assert/strict'
import { once } from 'node:events'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { studioServer } from '../../server.mjs'

test('artwork comes back after the browser blanked its canvas', async () => {
  const asked=[], drawn=[], on={}
  const context=new Proxy({},{get:(_,name)=>(...a)=>{ if(name==='drawImage') drawn.push(a[0]) }})
  const canvas={getContext:(...a)=>{ asked.push(a); return context },addEventListener:(name,f)=>{ on[name]=f },toBlob:done=>done('png')}
  const {artworkDraft,keepArtwork}=Function('document','createImageBitmap',readFileSync(new URL('../../src/artwork.js',import.meta.url),'utf8')+'\nreturn {artworkDraft,keepArtwork}')(
    {createElement:()=>canvas,addEventListener() {}},async png=>'picture of '+png)
  // The first getContext decides where the canvas lives.
  assert.deepEqual(asked[0],['2d',{willReadFrequently:true}])
  let shown=0
  artworkDraft.refresh=()=>{ shown++ }
  keepArtwork()
  await on.contextrestored()
  assert.deepEqual(drawn,['picture of png'])
  assert.equal(shown,1)
})

test('new artwork on the box and the notebook keeps its proportions, and a saved one is drawn as it was', () => {
  const source=readFileSync(new URL('../../src/studio.js',import.meta.url),'utf8')
  const from=source.indexOf('const wallStretch'), to=source.indexOf('function dimensions')
  const {layerStretch,restretch}=Function(source.slice(from,to)+'\nreturn {layerStretch,restretch}')()
  const box=layerStretch('box',{}), move=(layer,was,now)=>{ restretch(layer,was,now); return +layer.sy.toFixed(4) }
  // The front is 2.2 by 3.56 and takes 2048/2.7 by 1152 print units.
  assert.ok(Math.abs(box-(2.2*2.7/2048)/(3.56/1152))<.0005)
  assert.equal(layerStretch('book',{}),box) // Its cover has the same size.
  assert.equal(layerStretch('box',{anchor:{}}),1)
  // New artwork keeps its look on another side and on another object.
  assert.equal(move({sx:1,sy:box},box,1),1)
  assert.equal(move({sx:1,sy:box},box,1.55),1.55)
  assert.equal(move({sx:1,sy:1},1,box),box)
  // Artwork of a saved project has equal scales: it stays so on the box and gets the proportions of a mug there.
  assert.equal(move({sx:1,sy:1},box,box),1)
  assert.equal(move({sx:1,sy:1},box,1),1)
  assert.equal(move({sx:1,sy:1},box,1.55),1.55)
  // As before for the mug.
  assert.equal(move({sx:1,sy:1},1.55,1),1)
})

test('artwork keeps its proportions when it is turned, a saved one with equal scales only turns', () => {
  const source=readFileSync(new URL('../../src/studio.js',import.meta.url),'utf8')
  const from=source.indexOf('const wallStretch'), to=source.indexOf('function dimensions')
  const {layerStretch,restretch,turnLayer}=Function(source.slice(from,to)+'\nreturn {layerStretch,restretch,turnLayer}')()
  const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-5,a+' '+b)
  for (const kind of ['book','box','cup','bottle']) {
    const k=layerStretch(kind,{}), layer={sx:1,sy:k,angle:0}
    // A quarter turn swaps the sides: as wide on the wall as it was high.
    turnLayer(kind,layer,90); near(layer.sx,k); near(layer.sy,1)
    // Through 45 degrees, where both scales are the same, and back.
    turnLayer(kind,layer,45); near(layer.sy/layer.sx,1); turnLayer(kind,layer,-90); near(layer.sy/layer.sx,1/k)
    // Turned artwork moved to a side without the stretch.
    const moved={...layer}; restretch(moved,k,1); near(moved.sy/moved.sx,1)
    turnLayer(kind,layer,0); near(layer.sx,1); near(layer.sy,k)
    const saved={sx:1,sy:1,angle:0}; turnLayer(kind,saved,90); assert.deepEqual(saved,{sx:1,sy:1,angle:90})
  }
  const sheet={sx:1,sy:2,angle:0}; turnLayer('sheetA4',sheet,90); assert.deepEqual(sheet,{sx:1,sy:2,angle:90})
})

test('library lettering keeps its corner when it gets longer or takes a new line', () => {
  const source=readFileSync(new URL('../../src/studio.js',import.meta.url),'utf8')
  const from=source.indexOf('const letteringCorner'), to=source.indexOf('// Artwork dragged from another object')
  const size=t=>{ const lines=t.split('\n'); return [Math.max(...lines.map(l=>l.length))*10,lines.length*20] }
  const setLettering=Function('blockText','extraKeys',source.slice(from,to)+'\nreturn setLettering')((o,key)=>size(o[key]),o=>Object.keys(o.layers))
  const lettering=(x,y,angle=0)=>({name:'Eva Rossi',layers:{name:{x,y,sx:2,sy:2,angle,samplePose:{x,y,sx:2,sy:2,angle}}}})
  const edge=(o,right,bottom)=>{ const l=o.layers.name, [w,h]=size(o.name); return [l.x+(right?1:-1)*w*l.sx/2,l.y+(bottom?1:-1)*h*l.sy/2] }
  for (const [x,y] of [[-400,870],[500,240],[-300,200],[500,1040],[2,350]]) {
    const o=lettering(x,y), right=x>20, bottom=y>576, l=o.layers.name, held=edge(o,right,bottom)
    // A long name crosses the middle of the sheet, and the next edit still holds the same corner.
    for (const text of ['Eva\nRossi','Alexandra Maria Montgomery-Rossi of the North and the South','Eva','Eva Rossi']) {
      setLettering(o,'name',text); assert.equal(o.name,text); assert.deepEqual(edge(o,right,bottom),held,text)
      assert.deepEqual([l.samplePose.x,l.samplePose.y],[l.x,l.y],'it still counts as not moved by hand')
    }
    assert.deepEqual([l.x,l.y],[x,y])
  }
  // The library says itself which edge its lettering stands on: here the left one, right of the middle, and the middle.
  for (const [corner,x] of [[[-1,1],50],[[0,-1],50]]) {
    const o=lettering(x,900); o.layers.name.corner=corner; setLettering(o,'name','Eva')
    assert.equal(o.layers.name.x,corner[0] ? x-60 : x)
  }
  // Under a name in an upper corner the next line makes room and comes back. A line moved by hand or of another corner stays.
  const card=lettering(500,240), line=(x,y)=>({x,y,sx:1,sy:1,angle:0,samplePose:{x,y}})
  Object.assign(card,{role:'Designer',own:'Own',other:'Other'})
  Object.assign(card.layers,{role:line(600,320),own:{...line(600,320),y:330},other:line(-600,320)})
  const rows=()=>['role','own','other'].map(k=>card.layers[k].y)
  setLettering(card,'name','Eva\nRossi'); assert.deepEqual(rows(),[360,330,320]); assert.equal(card.layers.role.samplePose.y,360)
  setLettering(card,'role','Lead\ndesigner'); assert.equal(card.layers.name.y,260,'a line further from the corner moves nothing before it')
  setLettering(card,'role','Designer'); setLettering(card,'name','Eva Rossi'); assert.deepEqual(rows(),[320,330,320])
  // Turned lettering grows along its own lines.
  const turned=lettering(-400,870,90); setLettering(turned,'name','Eva Rossi!')
  assert.ok(Math.abs(turned.layers.name.x+400)<1e-9 && Math.abs(turned.layers.name.y-880)<1e-9)
  // Lettering moved by hand holds its corner too, and its library place is not touched.
  const moved=lettering(-400,870); moved.layers.name.x=100; setLettering(moved,'name','Eva')
  assert.equal(moved.layers.name.x,40); assert.equal(moved.layers.name.samplePose.x,-400)
  // A person's own words grow from the middle, as before.
  const own={name:'Eva',layers:{name:{x:5,y:6,sx:1,sy:1,angle:0}}}; setLettering(own,'name','Eva Rossi')
  assert.deepEqual(own,{name:'Eva Rossi',layers:{name:{x:5,y:6,sx:1,sy:1,angle:0}}})
})

test('artwork requests use a flat artwork prompt and validate input', async t => {
  const calls=[]
  const server=studioServer({}, fetch, async (...args)=>{ calls.push(args); return Buffer.from('fake png') }, {state:'ready'}).listen(0,'127.0.0.1')
  t.after(()=>server.close())
  await once(server,'listening')
  const origin='http://127.0.0.1:'+server.address().port
  const post=body=>fetch(origin+'/artwork',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify(body)})
  assert.equal((await post({idea:''})).status,400)
  assert.equal((await post({idea:'flowers',preset:'minimal',sender:'invalid'})).status,400)
  const response=await post({idea:'orange flowers',preset:'abstract'})
  assert.equal(response.status,200)
  assert.equal(response.headers.get('content-type'),'image/png')
  assert.equal(calls.length,1)
  assert.match(calls[0][0],/standalone flat graphic artwork/)
  assert.match(calls[0][0],/No product, mockup, photography/)
  assert.match(calls[0][0],/orange flowers/)
  assert.match(calls[0][0],/Style: abstract/)
  assert.equal(calls[0][1],true)
  assert.deepEqual(calls[0][2],[])
  assert.equal(calls[0][3],'low')
})
