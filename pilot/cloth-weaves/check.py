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

 p.evaluate("""()=>{viewQuality='high';const s=shot('Fibre QA','toteCotton',0,6,{w:340,h:340});const o=s.items[0];o.logo='FORM';o.color='#896955';beginProject(s);selected='object';panel='material';redraw();window.logoBytes=print(current(),false).canvas.toDataURL();}""")
 ids=['jersey','linen','satin','knit','pique','sportMesh']
 assert p.evaluate("""[...document.querySelectorAll('[data-do^="textile:"]')].length""")==7
 read=[]
 for id in ids:
  p.evaluate("""id=>document.querySelector('[data-do="textile:'+id+'"]').click()""",id)
  r=p.evaluate("""()=>{const o=current(),c=document.createElement('canvas');paint(cur.s,c,256,false,false);const g=models[0].gpu;return [o.textileId,o.color,print(o,false).canvas.toDataURL()===logoBytes,g.fibreLive?g.fibreTriangles:0]}""")
  assert r[:3]==[id,'#896955',True],r
  assert r[3]==0,r
  read.append(r)
 p.evaluate("""()=>{document.querySelector('[data-do="textile:knit"]').click();let el=document.querySelector('input[data-bind="texScale"]');el.value=170;el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));}""")
 assert p.evaluate('current().texScale===170&&current().texBump===52')
 p.evaluate("run('undo')");assert p.evaluate("current().texScale===100")
 p.evaluate("run('redo');saveStudio()");p.wait_for_function('!dirty&&!writing&&!!db',timeout=60000)
 assert p.evaluate("""async()=>{const r=db.transaction('studio').objectStore('studio').getAll();const rows=await new Promise((ok,no)=>{r.onsuccess=()=>ok(r.result);r.onerror=no});return rows.find(x=>x.projects).projects.flatMap(p=>p.frames).some(f=>f.s.items.some(i=>i.textileId==='knit'&&i.texScale===170&&i.logo==='FORM'))}""")
 p.evaluate("openFinal()");assert p.locator('#ptMaterialNotice').is_visible()
 (out/'production.json').write_text(json.dumps(dict(materials=read,printedPixelsUnchanged=True,scaleUndoPersisted=True,finalFallbackVisible=True)));print(read,flush=True)
 b.close()
server.terminate()
