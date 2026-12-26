"""Capture the editor's actual live Filament canvas, not a mock renderer. Isolated Electron or Chromium. No network except the private HTTP server."""
import argparse,ast,base64,json,os,shutil,socket,subprocess,tempfile,time,threading,uuid
from contextlib import contextmanager
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from functools import partial
from pathlib import Path
from playwright.sync_api import sync_playwright
from statistics import median
ap=argparse.ArgumentParser();ap.add_argument('--out',type=Path,required=True);ap.add_argument('--electron',type=Path);ap.add_argument('--root',type=Path,default=Path(__file__).resolve().parents[2]);ap.add_argument('--looks',nargs='+',default=['studio','white','atelier']);ap.add_argument('--quick',action='store_true');ap.add_argument('--acceptance',action='store_true')
opt=ap.parse_args();root=opt.root.resolve();out=opt.out.resolve();out.mkdir(exist_ok=True,parents=True)
with (root/'pilot/rt_interaction_test.py').open() as f:
 source=f.read().replace("TemporaryDirectory(prefix='mogup-qa-profile-')","TemporaryDirectory(prefix='mogup-qa-profile-', ignore_cleanup_errors=True)")
 tree=ast.parse(source)
# Reuse existing isolated Electron launcher only, never import/run its separate Cycles test suite.
tree.body=[n for n in tree.body if isinstance(n,ast.FunctionDef) and n.name=='isolated_browser'];exec(compile(tree,'<existing editor QA launcher>','exec'))
class Quiet(SimpleHTTPRequestHandler):
 def log_message(self,*a):pass
s=ThreadingHTTPServer(('127.0.0.1',0),partial(Quiet,directory=str(root)));threading.Thread(target=s.serve_forever,daemon=True).start();url=f'http://127.0.0.1:{s.server_port}/'
ap_marker='receiver'
def save(n):
 a=ev('photo.toDataURL()');(out/(n+'.png')).write_bytes(base64.b64decode(a.split(',')[1]))
try:
 with isolated_browser() as ctx:
  p=ctx.pages[0];p.set_viewport_size({'width':1280,'height':820});ev=p.evaluate;errors=[];p.on('pageerror',lambda e:errors.append(str(e)))
  p.route('**/*',lambda r:r.continue_() if r.request.url.startswith(url) else r.abort());p.route('**/render/final',lambda r:r.fulfill(status=503,body='live-only'))
  p.goto(url);p.wait_for_function('window.studioStarted',timeout=120000);assert ev('window.studioStarted') is True
  ev("viewQuality='eco';beginProject(startScene('cup',null,512,384));setRT('simple');draw();window.bounceImpl=receiverBounce;window.worldPass=[]")
  for n,kind,col in [('blue','cup','#1654ed'),('orange','boxTuck','#fc730d'),('white','cup','#efefef'),('black','boxTuck','#171717')]:
   for zone,ground in ([('neutral','#e4e4e4'),('warm','#efd8bf'),('cool','#c8dded')] if n in ['blue','orange'] else [('neutral','#e4e4e4')]):
    ev("""([kind,col,ground])=>{const scene=startScene(kind,null,512,384),o=scene.items[0];Object.assign(o,{art:false,logo:'',caption:'',yaw:0,roll:0,pitch:0,color:col,metal:0,gloss:kind==='cup'?74:6});Object.assign(scene,{angle:-20,elev:21,zoom:1.03,px:0,py:0,ground,bg:6,mode:'studio',look:'atelier',floating:false});beginProject(scene)}""",[kind,col,ground])
    for a in ([-20,42] if zone=='neutral' and n in ['blue','orange'] else [-20]):
     ev("a=>{cur.s.angle=a;draw(false,false)}",a)
     for mode in ['off','on']:
      ev("""mode=>{receiverBounce=mode==='off'?()=>{}:window.bounceImpl;draw(false,false)}""",mode)
      assert ev("models.every(m=>m.gpu.tracing&&!m.gpu.preview)")
      save(f'{n}-{zone}-{a}-{mode}')
     # Actual receiver mask before drawing the subject; classify visible receiver vs object.
     cov=ev("()=>{const c=surface(photo.width,photo.height);c.drawImage(floorSubject.canvas,0,0);return c.canvas.toDataURL()}")
     (out/(f'{n}-{zone}-{a}-subject.png')).write_bytes(base64.b64decode(cov.split(',')[1]))
     print(n,zone,a,flush=True)
  assert not errors,errors
finally:s.shutdown()
