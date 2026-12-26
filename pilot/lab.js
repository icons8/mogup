// Plain Mogup frames. Only custom optics and studio settings are optional.
function pilotScenes() {
  function piece(kind, color, x, z, scale, other={}) {
    return {...item(kind,0,false),color,x,z,scale,height:scale,metal:0,gloss:62,...other}
  }
  const neutral='#e9e9e6'
  const clear={glass:true, gloss:97, refraction:36,glassBlur:0,metal:0}
  const satin={...clear,glassBlur:48,gloss:78,frost:true}
  const label={logo:'velo',caption:'DAILY  CARE     /     075 ML',ink:2,captionInk:2}
  const control=shot('Light test', 'box',0,6,{ground:neutral,angle:8,elev:13,zoom:.69,focusY:1.55,items:[
    piece('box','#ec6646',-3.37,-.65,.82,{yaw:62,height:1.08}),
    piece('box','#348bc6',3.38,-.85,.83,{yaw:-62,height:1.08}),
    piece('box','#777777',-1.36,-1.1,.79,{...label,yaw:-12}),
    piece('box','#fafafa',.63,-1.35,.84,{...label,logo:'0123',caption:'||| ||| ||| |||| |||||'}),
    piece('bottle','#e0f4fd',.56,.64,.86,{...satin,cap:'#9babb4',caption:'01 / GLASS',captionInk:2}),
    piece('can','#efbc44',-2.1,.88,.55,{gloss:15}),
    piece('can','#efbc44',-1,.94,.47,{gloss:87}),
    piece('can','#c7c9cc',1.94,.42,.56,{metal:99,gloss:84}),
  ]})
  const box=shot('Paper', 'box',0,6,{ground:neutral,angle:21,elev:13,items:[
    piece('box','#f6f4ec',0,0,1,{...label,finishMap:'paper',bump:55,normalMap:30,spot:80})
  ]})
  const trio=copy(sets[2])
  const glass=shot('Two glasses','bottle',0,6,{ground:'#d1e5f1',zoom:.94,items:[
    piece('box','#fd9762',-.85,-1,.87,{...label,yaw:6}),
    piece('box','#5f86e7',1.01,-1.46,.9,{...label,ink:4,captionInk:4,yaw:-9}),
    piece('bottle','#ecf9ff',-.82,.78,.84,{...clear}),
    piece('bottle','#ecf9ff',.86,.84,.86,{...satin})
  ]})
  return {box,trio,glass,control}
}

// Test fixtures only, loaded by the comparison script outside the shipping page.
function testScene(id,k=0) {
  const {box,glass,control}=pilotScenes()
  const light={look:'white'}
  const cube=(color,x,y,z,scale,height,other={})=>({...item('box',0,false),color,x,y,z,scale,height,metal:0,...other})
  const white='#f9f9f9'
  const frost={glass:true,glassBlur:60,gloss:85,frost:true,refraction:60}
  const label={logo:'M 93',caption:'|||  |  |||||||  |  |',ink:2,captionInk:2}
  const base={...box,...light,angle:0,elev:7}
  if(id==='occluded')return {...base,items:[cube(white,0,0,0,1,1,{...label})],
    direction:171,ground:'#ff5633',iblPower:0,lightCard:0,power:155,bounce:100,softness:0}
  if(id==='detail')return {...base,angle:21,direction:-31,items:[{...box.items[0],bump:k&1?85:0,normalMap:k&2?50:0,spot:0,gloss:74}]}
  if(id==='offscreen')return {...base,items:[{...item('can',0,false),color:'#dcdcdc',metal:100,gloss:100},
    cube('#ff2500',3.7,0,5,1,1.2,{hidden:!!k})],optics:true}
  if(id==='slab')return {...base,angle:k,items:[cube('#ffac60',-.4,.3,-.69,.61,.67,label),
    cube('#64d7ce',.6,.42,-1.96,.67,.68,label),{...cube('#f9f9ff',0,.1,.72,1.34,.9,frost),kind:'glassPanel'}]}
  if(id==='block')return {...base,angle:k,items:[cube('#ed543d',0,1,0,.45,.38,label),
    {...cube('#f0f9ff',0,.21,0,1.35,.9,frost),kind:'glassCase'}]}
  if(id==='cap')return {...base,angle:k,items:[{...item('ampoule',0,false),color:'#eefbff',cap:'#c6c7ca',...frost},
    {...item('can',0,false),color:'#e4e4e4',metal:97,gloss:74,scale:.49,height:.6,y:.4}]}
  if(id==='overlap')return {...base,angle:k,items:[{...glass.items[2],x:-.3,z:-1},{...glass.items[3],x:.48,z:.82},
    cube('#ffa64e',-.15,0,-2.6,.88,1,label)]}
  if(id==='row')return {...base,zoom:.73,items:Array.from({length:18},(_,i)=>({
    ...item('can',0,false),x:(i%9-4)*.85,y:i<9?.2:1.92,z:0,height:.41,scale:.36,
    color:'#d6d6d6',metal:i<9?0:100,gloss:100-i%9*12.5}))}
  if(id==='lift')return {...base,items:[{...box.items[0],y:k}]}
  if(id==='control')return {...control,...light}
  return {...glass,angle:k,...light}
}
