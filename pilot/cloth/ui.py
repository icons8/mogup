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
 import subprocess,tempfile,time,socket,atexit
 holder=tempfile.TemporaryDirectory(prefix='press-proof-')
 with socket.socket() as sk:sk.bind(('127.0.0.1',0));port=sk.getsockname()[1]
 cmd=[str(Path(os.environ['MOGUP_ELECTRON']).resolve()),'--no-sandbox','--headless','--ozone-platform=headless','--disable-gpu-sandbox',f'--remote-debugging-port={port}',str(Path(__file__).with_name('offscreen.cjs').resolve())]
 proc=subprocess.Popen(cmd,env={**os.environ,'TEST_PROFILE':holder.name,'TEST_MARKER':'mogup-press-qa'},stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL);atexit.register(proc.terminate)
 for _ in range(40):
  try:b=pw.chromium.connect_over_cdp(f'http://127.0.0.1:{port}',timeout=1500);break
  except Exception:time.sleep(.4)
 else:raise RuntimeError('No isolated Electron')
 p=b.contexts[0].pages[0];p.wait_for_function("document.title==='mogup-press-qa'")
 p.set_viewport_size({'width':1220,'height':900})
 p.route('**/*',lambda r:r.continue_() if r.request.url.startswith(url) else r.abort())
 p.on('pageerror',lambda e: print('PAGE ERROR',e,flush=True))
 p.goto(url);p.wait_for_function('window.studioStarted',timeout=120000)

 p.evaluate("""()=>{const s=shot('Fabric test','toteCotton',0,6);s.items[0].logo='FORM';beginProject(s);selected='object';tool='select';panel='material';redraw();}""")
 p.locator('#panel [data-do="catalogGroup:cloth"]').click()
 assert p.evaluate("""[...document.querySelectorAll('#panel [data-do^="textile:"]')].map(b=>b.dataset.do).join(',')===textileReadyIds.filter(id=>textileAvailable(id)).map(id=>'textile:'+id).join(',')""")
 p.evaluate("""()=>{document.querySelector('[data-do="textile:jersey"]').click()}""")
 assert p.evaluate("current().textileId==='jersey'")
 p.evaluate("""()=>{let el=document.querySelector('input[data-bind="texBump"]');el.value=70;el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}))}""")
 assert p.evaluate('current().texBump===70')
 p.evaluate("run('undo')");assert p.evaluate("current().texBump===46")
 p.evaluate("run('redo')");assert p.evaluate("current().texBump===70")
 p.evaluate("""()=>{window.originalArt=print(current(),false).canvas.toDataURL();window.captureScale=()=>{const s=structuredClone(cur.s),k=productScale(products.toteCotton),w=384,h=256;Object.assign(s,{w,h,angle:0,elev:0,floating:true,cameraY:23*k,focusY:210*k,zoom:4.92/((h/32)*k),fov:12});const cv=document.createElement('canvas');paint(s,cv,w,false,false,false);return cv.toDataURL()}}""")
 assert p.evaluate("current().texScale===100&&current().texBump===70")
 before=p.evaluate("captureScale()")
 p.evaluate("""()=>{let el=document.querySelector('input[data-bind="texScale"]');el.value=200;el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}))}""")
 assert p.evaluate("current().texScale===200&&current().texBump===70&&print(current(),false).canvas.toDataURL()===originalArt")
 bigger=p.evaluate("captureScale()");assert before!=bigger
 p.evaluate("run('undo')");assert p.evaluate("current().texScale===100&&current().texBump===70")
 p.evaluate("run('redo')");assert p.evaluate("current().texScale===200&&current().texBump===70")
 for name,data in [('100',before),('200',bigger)]:(out/('pattern-'+name+'.png')).write_bytes(base64.b64decode(data.split(',')[1]))
 import numpy as np
 from scipy.signal import find_peaks
 periods=[]
 for zoom in (100,200):
  a=np.array(Image.open(out/f'pattern-{zoom}.png').convert('L'),dtype=float)[20:210,10:275];a-=a.mean(1)[:,None]
  corr=np.array([(a[:,:-i]*a[:,i:]).mean() for i in range(1,60)])
  peaks=find_peaks(corr)[0];periods.append(int(1+max(peaks,key=lambda i:corr[i])))
 assert abs(periods[1]/periods[0]-2)<.15,periods
 p.evaluate('saveStudio()');p.wait_for_function('!dirty&&!writing&&!!db',timeout=35000)
 receipt=p.evaluate("""async()=>{const all=await new Promise((ok,no)=>{const r=db.transaction('studio').objectStore('studio').getAll();r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)});const items=all.find(r=>r.projects).projects.flatMap(p=>p.frames).flatMap(f=>f.s.items);return {stored:items.some(o=>o.textileId==='jersey'&&o.texBump===70&&o.texScale===200&&o.logo==='FORM'),scaleIndependent:true,logoPixelsUnchanged:true,undoRedo:true,bodyOnly:cur.s.items.length}}""")
 receipt['measuredRepeatPixels']=periods
 assert receipt['stored'];p.evaluate("run('resetMat')");assert p.evaluate("!current().textileId")
 p.evaluate("run('undo')");assert p.evaluate("current().textileId==='jersey'")
 (out/'ui.json').write_text(json.dumps(receipt));print(receipt,flush=True);b.close()
server.terminate()
