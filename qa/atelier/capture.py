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
cases=[
('vinyl-probe','tag',{'color':'#186aff','gloss':94,'metal':0}),
('blue-glaze','cup',{'color':'#1758fd','gloss':91,'metal':0}),
('sat-metal','can',{'color':'#bac5ce','gloss':73,'metal':100}),('paper','boxTuck',{'color':'#ff973b','gloss':8,'metal':0}),
('ribbed-plastic','ampouleRibs',{'color':'#2858da','gloss':59,'metal':0,'glass':False,'finishMap':'ribs','bump':18,'normalMap':56}),
('glass','ampoule',{'glass':True,'color':'#c7eff5','gloss':97,'glassBlur':0}),('frost','ampouleSatin',{'glass':True,'color':'#c7eff5','gloss':63,'glassBlur':68}),
('cloth','toteCotton',{'color':'#54a99f','gloss':4,'metal':0}),('matte','cup',{'color':'#1758fd','gloss':4,'metal':0}),
('semigloss','cup',{'color':'#1758fd','gloss':53,'metal':0}),('blue-turned','cup',{'color':'#1758fd','gloss':91,'metal':0}),
('mint-stage','cup',{'color':'#e5e3df','gloss':73,'metal':0}),('rose-stage','cup',{'color':'#e5e3df','gloss':73,'metal':0})]
if opt.quick:cases=cases[:3]
metrics=[]
try:
 with isolated_browser() as ctx:
  p=ctx.pages[0];p.set_viewport_size({'width':1280,'height':820});ev=p.evaluate;errors=[];p.on('pageerror',lambda e:errors.append(str(e)))
  p.route('**/*',lambda r:r.continue_() if r.request.url.startswith(url) else r.abort());p.route('**/render/final',lambda r:r.fulfill(status=503,body='QA: live-only'))
  p.goto(url);p.wait_for_function('window.studioStarted',timeout=120000);assert ev('window.studioStarted') is True
  print('Filament ready',flush=True)
  ev("viewQuality='eco';beginProject(startScene('cup',null,440,400));setRT('simple');draw()")
  ev((Path(__file__).with_name('lobe.js')).read_text())
  if opt.acceptance:
   ev("beginProject(startScene('cup',null,440,400));applyLightPreset(cur.s,'white');Object.assign(cur.s.items[0],{color:'#e6e6e6',metal:0,gloss:90});cur.s.ground='#e6e9f0';draw(false,false)")
   assert ev("cur.s.look==='white' && environmentId(cur.s)==='silk' && rtMode==='simple'")
   assert ev("environmentId(startScene('ampoule',null,440,400))==='bank'")
   ev("applyLightPreset(cur.s,'atelier');draw(false,false)")  # the old lighting remains selectable
   assert ev("studioSettings(cur.s).gain===.35")
   for variant,patch in [('fixed',{}),('rot90',{'iblAngle':90}),('reflect-rose',{'reflector':'#ef8eac'}),('reflect-mint',{'reflector':'#79dfb7'}),('zero',{'iblPower':0})]:
    ev("x=>{delete cur.s.iblAngle;delete cur.s.reflector;delete cur.s.iblPower;Object.assign(cur.s,x);draw(false,false)}",patch)
    assert ev("cur.s.ground==='#e6e9f0' && cur.s.items[0].color==='#e6e6e6'")
    (out/(variant+'.png')).write_bytes(base64.b64decode(ev('photo.toDataURL()').split(',')[1]))
   snapshot=ev("()=>{const d=finalScene(cur.s,440,8,false,true);return [d.envId,d.environment.length,d.display.previewTone,cur.s.look]}")
   print('Real-time mode',ev('rtMode'),'new starter defaults, independent reflector, IBL rotation, original saved parameters, mapped export',snapshot,flush=True)
   assert snapshot[0]=='atelier' and snapshot[1]>600000
   cases=[]
  for name,kind,props in cases:
   state=ev("""([kind,props,name])=>{const scene=startScene(kind==='tag'?'cup':kind,null,440,400),o=scene.items[0];o.kind=kind;Object.assign(o,{art:false,logo:'',caption:'',yaw:0,roll:0,pitch:0},props);Object.assign(scene,{angle:name==='blue-turned'?52:-19,elev:13,zoom:kind==='tag'?1.34:kind==='cup'?1.16:.90,px:0,py:0,ground:name==='mint-stage'?'#81d5bf':name==='rose-stage'?'#e392ab':'#e6e9f0',floating:kind==='tag',bg:6,mode:'studio',look:'studio'});beginProject(scene);return {kind,props,o:o.color}}""",[kind,props,name])
   for look in opt.looks:
    ev("""l=>{applyLightPreset(cur.s,l);draw(false,false)}""",look)
    image=ev("""()=>{if(!models.length||!models.every(m=>m.gpu.tracing&&!m.gpu.preview))throw Error('not live Filament');return photo.toDataURL()}""")
    (out/(name+'-'+look+'.png')).write_bytes(base64.b64decode(image.split(',')[1]))
    met=ev("""()=>{const m=models[0];return {mode:rtMode,engine:render.displayTone,hdri:environmentId(cur.s),surfaces:m.gpu.surfaces.slice(0,4),size:[photo.width,photo.height],color:m.item.color,gloss:m.item.gloss,pose:[cur.s.angle,cur.s.elev],aoLook:cur.s.look}}""")
    met.update(name=name,look=look);metrics.append(met)
    print(name,look,met['size'],flush=True)
  for look in opt.looks:
   ev("l=>{applyLightPreset(cur.s,l);draw(false,false)}",look)
   times=ev("""()=>{const gl=render.canvas.getContext('webgl2'),a=[];for(let i=0;i<7;i++){cur.s.angle+=.4;const t=performance.now();draw(false,false);gl.finish();a.push(performance.now()-t)}return a}""")
   metrics.append({'look':look,'software_median_full_draw_ms':median(times[1:]),'samples':times})
  assert not errors,errors
finally:
 s.shutdown();(out/'results.json').write_text(json.dumps(metrics,indent=2))
