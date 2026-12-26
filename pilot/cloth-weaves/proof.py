"""Run from checkout. Chromium renders only local production assets in an ephemeral profile."""
import base64, json, os, sys, threading, shutil
from pathlib import Path
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from playwright.sync_api import sync_playwright
from PIL import Image, ImageDraw, ImageFont
out=Path(sys.argv[1]);out.mkdir(exist_ok=True,parents=True)
import subprocess,atexit
# Launch the same HTTP handler that the native desktop packager allowlists.
server=subprocess.Popen(['node','--input-type=module','-e',"import {studioServer} from './server.mjs';const s=studioServer({},fetch);s.listen(0,'127.0.0.1',()=>console.log('http://127.0.0.1:'+s.address().port+'/'))"],stdout=subprocess.PIPE,text=True)
atexit.register(server.terminate);url=server.stdout.readline().strip();assert url.startswith('http://127.0.0.1:')
with sync_playwright() as pw:
 import tempfile,time,socket
 exe=os.environ.get('MOGUP_CHROME')
 if exe:
  browser=pw.chromium.launch(executable_path=str(Path(exe).resolve()),headless=True,args=['--no-sandbox','--disable-gpu-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'])
  b=browser;p=b.new_page()
 else:
  holder=tempfile.TemporaryDirectory(prefix='mogup-textile-proof-')
  with socket.socket() as sk:sk.bind(('127.0.0.1',0));port=sk.getsockname()[1]
  cmd=[str(Path(os.environ['MOGUP_ELECTRON']).resolve()),'--no-sandbox','--headless','--ozone-platform=headless','--disable-gpu-sandbox',f'--remote-debugging-port={port}',str((Path(__file__).resolve().parents[1]/'cloth'/'offscreen.cjs').resolve())]
  proc=subprocess.Popen(cmd,env={**os.environ,'TEST_PROFILE':holder.name,'TEST_MARKER':'mogup-press-qa'},stdout=subprocess.DEVNULL,stderr=open(out/'browser.log','w'));atexit.register(proc.terminate)
  from urllib.request import build_opener,ProxyHandler
  opener=build_opener(ProxyHandler({}))
  for i in range(65):
   try:
    with opener.open(f'http://127.0.0.1:{port}/json/version',timeout=2) as local:ws=json.load(local)['webSocketDebuggerUrl']
    b=pw.chromium.connect_over_cdp(ws,timeout=2500);break
   except Exception as e:
    if i in (4,20,40,64):print('browser boot:',str(e)[:500],flush=True)
    time.sleep(.35)
  else:raise RuntimeError('No isolated Electron')
  p=b.contexts[0].pages[0];p.wait_for_function("document.title==='mogup-press-qa'")
 p.set_viewport_size({'width':1220,'height':900})
 p.route('**/*',lambda r:r.continue_() if r.request.url.startswith(url) else r.abort())
 p.on('pageerror',lambda e: print('PAGE ERROR',e,flush=True))
 p.goto(url);p.wait_for_function('window.studioStarted',timeout=120000)

 p.evaluate("""()=>{viewQuality='high'; const original=buildObject;
 buildObject=function(kind) {
  if(kind!=='toteCanvas')return original(kind);
  // Explicit independent lighting swatch, not a catalog garment.
  const p=products[kind],k=productScale(p),cols=120,rows=80,c=cols+1;
  const g=new T.CylinderGeometry(1,1,1,cols,rows,true),pos=g.attributes.position,mm=new Float32Array(2*pos.count),grp=new T.Group();
  for(let i=0;i<pos.count;i++){const u=(i%c)/cols,v=1-Math.floor(i/c)/rows,x=(u-.5)*66,y=(v-.5)*42;
    // Surface arc length, rather than x projection, is the cloth coordinate.
    const q=(x+.40*y+1.7*Math.sin(y/9))/13.7, scallop=Math.sin(q)+.38*Math.sin(q*1.8+.6);
    const z=6.1*scallop+3.25*Math.cos(x/8+y/16)+1.8*Math.exp(-((x-19)**2+(y+13)**2)/80);
    pos.setXYZ(i,x*k,(192+y)*k,z*k);
    if(i%c)mm[2*i]=mm[2*(i-1)]+Math.hypot(pos.getX(i)-pos.getX(i-1),pos.getZ(i)-pos.getZ(i-1))/k;
    mm[2*i+1]=y;
  }
  g.userData.clothMM=mm;g.userData.clothGrid=[cols,rows];g.computeVertexNormals();const m=new T.Mesh(g,{slot:0,side:0});grp.add(m);grp.name=kind;return grp
 };
 window.clothCapture=({id,frame='tote',light=10,angle=0,rot=0,move=false,colour='#b8a89c',w=1000,h=720})=>{
  const probe=frame==='fold'||frame==='edge',kind=probe?'toteCanvas':'toteCotton',p=products[kind],k=productScale(p),macro=frame==='macro';
  let s=shot('Textile',kind,0,6,{w,h,floating:true,angle,elev:frame==='tote'?8:0,look:'white',direction:light,power:150,iblPower:143,ground:'#e8e4dd',kelvin:6200,
    focusY:(probe?192:macro?210:productSize(p)[1]*.51)*k,cameraY:macro?23*k:0,zoom:probe?4.92/(50*k):macro?4.92/((h/48)*k):.96,fov:30});
  if(macro){s.fov=10;s.zoom=4.92/((h/40)*k);s.direction=-47;s.iblPower=95;s.power=115}
  if(frame==='edge'){s.angle=55;s.focusY=192*k;s.cameraX=-31.6*k;s.zoom=4.92/(10*k);s.fov=10;s.direction=55;s.iblPower=130}
  const o=s.items[0];Object.assign(o,{color:colour,cap:colour,ring:colour,art:false,logo:'',caption:'',gloss:30,metal:0});
  if(frame==='hero'){s.focusY=229*k;s.zoom=1.83;s.elev=4;s.direction=-16;s.iblPower=132;
    o.logo='FORM';Object.assign(o.layers.logo,{x:0,y:535,sx:.76,sy:.76,color:'#fff4e3'})}
  if(id!=='off'){selectTextile(o,id);o.texAngle=(o.texAngle+rot)%360}
  const can=document.createElement('canvas');paint(s,can,w,false,false,move)
  const g=models[0].gpu;return {png:can.toDataURL(),native:[can.width,can.height,render.canvas.width,render.canvas.height],tile:g.tileKey||null,shell:g.fibreLive?g.fibreTriangles:0,mesh:id.includes('Mesh'),bound:g.clothParts?.length,active:!!g.clothSig,draft:g.preview}
 };}""")
 ids=['knit','pique','sportMesh']
 jobs=[dict(id=i,frame='macro',angle=0,w=672,h=448,colour='#b39988') for i in ids]+[dict(id=i,frame='fold',angle=20,w=640,h=420,colour='#a78772') for i in ids]
 for job in jobs:
  name=job['id']+'-'+job['frame']
  res=p.evaluate('s=>clothCapture(s)',job);png=res.pop('png');assert res['native'][:2]==res['native'][2:],res
  (out/(name+'.png')).write_bytes(base64.b64decode(png.split(',')[1]));(out/(name+'.json')).write_text(json.dumps(dict(**res,**job)));print(name,res,flush=True)
 b.close()
server.terminate()
