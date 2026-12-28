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

 for name in ['src/cloth-finishes.js','assets/textile-data.js']:
  resp=p.request.get(url+name);assert resp.ok and 'javascript' in resp.headers['content-type']
 p.evaluate("""()=>{const s=shot('Fabric','toteCotton',0,6,{w:256,h:256});Object.assign(s.items[0],{color:'#914451',logo:'FORM',caption:'',art:true});beginProject(s);selected='object';panel='material';redraw();run('textile:jersey');}""")
 assert p.evaluate("current().textileId==='jersey'")
 p.evaluate("openFinal()");notice=p.locator('#ptMaterialNotice')
 assert notice.is_visible() and 'fabric' in notice.inner_text()
 p.evaluate("dlg.close();exportShot()");p.locator('#exportRT').check();n=p.locator('#exportMaterialNotice');assert n.is_visible() and 'fabric' in n.inner_text()
 p.locator('#exportRT').uncheck();assert not n.is_visible()
 p.evaluate("""()=>{HTMLAnchorElement.prototype.click=async function(){if(!this.download||!this.href.startsWith('blob:'))return; const r=await fetch(this.href);const blob=await r.blob();const fr=new FileReader;fr.onload=()=>{window.savedDownload=fr.result};fr.readAsDataURL(blob)};}""")
 p.locator('[data-export=start]').click();p.wait_for_function("window.savedDownload?.startsWith('data:image/png')",timeout=90000)
 (out/'studio-jersey.png').write_bytes(base64.b64decode(p.evaluate('window.savedDownload').split(',')[1]))
 p.evaluate("dlg.close()")
 frame=p.evaluate("""()=>{const s=cur.s;return finalScene(s,256,2)}""")
 assert frame['materialFallbacks']==['textile-weave:base-material']
 (out/'shot.json').write_text(json.dumps(dict(frame,devicePolicy='cpu',samples=2,singlePass=True,denoise=False)))
 p.evaluate("run('textile:none');window.savedDownload=null;exportShot()");p.locator('[data-export=start]').click()
 p.wait_for_function("window.savedDownload?.startsWith('data:image/png')",timeout=90000)
 (out/'studio-base.png').write_bytes(base64.b64decode(p.evaluate('window.savedDownload').split(',')[1]))
 p.evaluate("dlg.close()")
 off=p.evaluate("finalScene(cur.s,256,2)");assert 'materialFallbacks' not in off
 # The Cycles fallback must keep exactly the base mesh, tint, normal artwork and UVs, not just a textual disclosure.
 assert frame['items']==off['items'] and frame['items'][0]['surfaces'][0]['label']
 import numpy as np
 a,b2=[np.array(Image.open(out/q).convert('RGB')).astype(float) for q in ['studio-jersey.png','studio-base.png']]
 changed=int(np.any(a!=b2,axis=2).sum());assert changed>512
 print(dict(productionHTTP='2/2',dialogs='2/2',exportDimensions=list(a.shape[:2]),changedStudioPixels=changed,cyclesPreservesExactBaseAndArtwork=True,flags=frame['materialFallbacks']),flush=True)
 b.close()
server.terminate()
