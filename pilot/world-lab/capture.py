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
  ev("""viewQuality='eco';beginProject(startScene('cup',null,512,384));setRT('');window.wlab=(cfg)=>{const [test,kind,angle,col,v,extra]=cfg;let f=startScene(kind,null,620,460);Object.assign(f,{floating:true,mode:'studio',bg:6,ground:col,angle,elev:16,zoom:1.02,focusY:1.25,fov:31,px:0,py:0,look:'atelier',reflections:false,bounce:0,iblAngle:0});let o=f.items[0];Object.assign(o,{color:'#2059c0',metal:0,gloss:67,art:false,logo:'',caption:'',roll:-12});if(kind==='glassCup'||test==='glass'){Object.assign(o,{glass:true,color:'#efffff',gloss:94,refraction:80,roll:-4})}if(test==='art'){Object.assign(o,{art:true,logo:'mori',caption:'STUDIO FORM  •  CERAMICS',roll:-5});}if(test==='rim'||test==='glass'||test==='art'){Object.assign(f,{floatingRim:v!==0,rimPower:v,rimSpread:55,rimBackdrop:extra!==false});}if(test==='probe'){Object.assign(o,{color:'#b1b3b4',metal:94,gloss:94,roll:0});const n=Object.assign(item('can',1,false),{color:'#fe2018',art:false,logo:'',caption:'',x:extra,z:.5,scale:.85,metal:0,gloss:38,hidden:!extra});f.items.push(n);Object.assign(f,{optics:true,localMirrors:v>=0,probeBlur:Math.max(0,v),zoom:.88,focusY:1.7,angle:0,elev:8});}if(test==='floor'){Object.assign(f,{floating:false,ground:'#e0e0e0',groundCast:!!(v&1),groundContact:!!(v&2),softness:12,focusY:1,angle:-25,elev:23});}paint(f,photo,620);return {scene:f.kind,visible:models.length,probes:models.filter(m=>m.gpu.probe).length,trace:models.some(m=>m.gpu.tracing),pixels:photo.toDataURL(),alpha:test==='floor'?null:render.canvas.toDataURL()}};true""")
  specs=[]
  for col,hex in [('white','#e5e4df'),('green','#65cc7b'),('pink','#f189aa'),('blue','#59a3dc')]:
   for angle in [0,40]:
    for v in [0,65]:
     specs.append((f'rim-{col}-{angle}-{v}',['rim','cup',angle,hex,v,True]))
   specs.append((f'locked-{col}',['rim','cup',0,hex,65,False]))
  for v in [0,65]:specs.append((f'glass-{v}',['glass','bottle',20,'#91bce0',v,True]))
  for nx in [1.65,-1.65,0]:
   for v in [-1,0,100]:
    specs.append((f'probe-{nx}-{v}',['probe','can',0,'#d9d9da',v,nx]))
  for v in [0,1,2,3]:specs.append((f'floor-{v}',['floor','boxTuck',0,'#dddddd',v,True]))
  for v in [0,65]:specs.append((f'art-lettering-{v}',['art','cup',-8,'#d2c3dd',v,True]))
  if os.getenv('CURRENT_SMOKE'):specs=[e for e in specs if e[0] in ('rim-pink-0-65','glass-65','probe-1.65-0','probe-0-0','floor-1','art-lettering-0','art-lettering-65')]
  if os.getenv('SHORT_RUN'):specs=specs[:2]
  data=[]
  for name,cfg in specs:
   result=ev('cfg=>wlab(cfg)',cfg);png=result.pop('pixels');alph=result.pop('alpha');(out/(name+'.png')).write_bytes(base64.b64decode(png.split(',')[1]))
   if alph:(out/(name+'-fg.png')).write_bytes(base64.b64decode(alph.split(',')[1]))
   data.append([name,result]);(out/'receipt.json').write_text(json.dumps(data));print(name,result,flush=True)
  assert not errors,errors
finally:s.shutdown()
