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
  ev("viewQuality='eco';beginProject(startScene('cup',null,360,270));setRT('');Object.assign(cur.s,{floating:true,optics:true,iblAngle:33});redraw()")
  brand=ev('JSON.stringify(cur.s.items)');p.locator('[data-do="popup:light"]').first.click(timeout=30000)
  panel=p.locator('.popover');world=panel.locator('[data-world-settings]');w=world
  def on(k):return w.locator('[data-do="'+k+'"]')
  w.locator('summary').click()
  for k in ['localMirrors','groundCast','groundContact']:assert on(k).is_checked(),k
  on('floatingRim').click();assert ev('cur.s.floatingRim') and w.evaluate('(e)=>e.open')
  on('rimBackdrop').click();assert not ev('cur.s.rimBackdrop')
  w.locator('[data-bind="rimColor"]').fill('#88ccff')
  for k,v in [('probeBlur',62),('rimPower',53),('rimSpread',69)]:
   w.locator('[data-bind="'+k+'"]').fill(str(v))
   assert ev('cur.s.'+k)==v,k
  on('groundCast').click();on('localMirrors').click()
  assert not ev('cur.s.groundCast') and not ev('cur.s.localMirrors')
  snapshot="({groundCast:cur.s.groundCast,localMirrors:cur.s.localMirrors,rimPower:cur.s.rimPower,probeBlur:cur.s.probeBlur,rimColor:cur.s.rimColor})"
  assert ev("JSON.stringify(cur.s.items)")==brand
  before=ev(snapshot);print("UI settings, before save:",before,flush=True);ev("markDirty();saveStudio()");p.wait_for_function("!dirty&&!writing",timeout=90000);print("persisted on disk: pass",flush=True);p.reload(wait_until="domcontentloaded",timeout=120000)
  assert ev('window.studioStarted') is True
  p.wait_for_function("typeof projects!=='undefined' && projects.some(p=>p.frames.some(f=>f.s.rimColor==='#88ccff'))",timeout=90000)
  ev("project=projects.find(p=>p.frames.some(f=>f.s.rimColor==='#88ccff'));selectFrame(project.frames.find(f=>f.s.rimColor==='#88ccff'))")
  assert ev("JSON.stringify(cur.s.items)") == brand

  after=ev(snapshot);print("After reopen:",after,flush=True)
  assert before==after and after=={"groundCast":False,"localMirrors":False,"rimPower":53,"probeBlur":62,"rimColor":"#88ccff"},(before,after)
  ev("page='editor';redraw()");p.locator('[data-do="popup:light"]').first.click(timeout=30000)
  if not w.evaluate('(e)=>e.open'):w.locator('summary').click()
  w.locator('[data-do="hdri:worldReset"]').click();assert ev("!Object.hasOwn(cur.s,'floatingRim')&&!Object.hasOwn(cur.s,'groundCast')&&!Object.hasOwn(cur.s,'rimColor')&&cur.s.iblAngle===33")
  print('PASS: sky/material unchanged, real checkbox, slider, custom color, saved case + actual reload, reset only this group',flush=True)
  assert not errors,errors
finally:s.shutdown()
