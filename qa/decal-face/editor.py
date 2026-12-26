"""Ordinary local editor, real Filament and click handlers. No final-render transport."""
import base64,json,os,shutil,sys,tempfile,threading
from functools import partial
from pathlib import Path
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[2];out=Path(sys.argv[1]);out.mkdir(exist_ok=True,parents=True)
class Quiet(SimpleHTTPRequestHandler):
 def log_message(self,*args):pass
srv=ThreadingHTTPServer(('127.0.0.1',0),partial(Quiet,directory=str(root)))
threading.Thread(target=srv.serve_forever,daemon=True).start();url='http://127.0.0.1:%s/'%srv.server_port
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.getenv('BROWSER') or shutil.which('chromium'),headless=True,args=['--no-sandbox','--disable-dev-shm-usage','--renderer-process-limit=2','--num-raster-threads=1','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'])
 p=b.new_page(viewport={'width':1120,'height':700});ev=p.evaluate;errors=[];p.on('pageerror',lambda e:(errors.append(str(e)),print(str(e),flush=True)));p.route('**/*',lambda r:r.continue_() if r.request.url.startswith(url) else r.abort());p.goto(url);p.wait_for_function('window.studioStarted',timeout=120000)
 def click(action):p.locator('[data-do="'+action+'"]').first.click(timeout=45000)
 def layer():return ev('()=>JSON.parse(JSON.stringify(current().layers.logo))')
 def image(name):
  s=ev('()=>{draw(false,false);return photo.toDataURL()}')
  (out/(name+'.png')).write_bytes(base64.b64decode(s.split(',')[1]))
 receipts=[]
 for kind in (sys.argv[2:] or ['boxTuck','cardUS','boxTuck-side']):
  desc=ev("""id=>{const side=id.endsWith('-side'),kind=id.split('-')[0];viewQuality='eco';setRT('');let s=startScene(kind,null,480,400),o=s.items[0];Object.assign(o,{art:false,logo:mogupBlack,caption:'',color:kind==='boxTuck'?'#93dbbf':'#dcebd9',backLabel:null,pitch:0,yaw:0,roll:kind==='cardUS'?12:0,x:0,y:0,z:0,scale:1,height:1});for(const k of extraKeys(o)){delete o.layers[k];delete o[k]};Object.assign(s,{angle:side?68:18,elev:12,zoom:.98,px:0,py:0,ground:'#dde5e2',floating:false});beginProject(s);draw(false,false);o=current();const t=o.layers.logo;Object.assign(t,{angle:31,x:-40,y:610,sx:.48,sy:.55});if(side){const ch=models[0].children[0],P=decalFlatPatch(ch,0).pts.map(a=>a.p.clone().applyMatrix4(ch.matrix)),C=P[0].clone().lerp(P[3],.5),c=Math.cos(.41),n=Math.sin(.41);t.anchor={child:0,origin:C.toArray(),normal:[1,0,0],right:[0,-n,-c],down:[0,-c,n],unit:.003};t.x=15;t.y=10}
    selectLayer('logo');draw(false,false);return {face:selectedDecalFace(o,'logo'),filament:!!models[0].gpu,rt:rtMode}}""",kind)
  print(kind,desc,'pageErrors',errors,flush=True);f=desc['face'];assert 'why' not in f and desc['filament'] and desc['rt']==''
  orig=layer();image(kind+'-before')
  click('decalFace:fit');fit=layer();print('fit clicked',flush=True);assert fit['angle']==orig['angle'] and fit['x']==f['cx'] and fit['y']==f['cy'] and abs(fit['sx']/fit['sy']-orig['sx']/orig['sy'])<1e-7
  click('undo');assert layer()==orig;click('redo');assert layer()==fit
  click('undo');ev("selectLayer('logo')");click('decalFace:align');al=layer();assert all(al[k]==orig[k] for k in ['x','y','sx','sy']) and abs(al['angle']-f['angle'])<1e-8
  if kind.endswith('-side'):assert 15<abs(al['angle'])<30 and al['anchor']==orig['anchor']
  image(kind+'-aligned');click('decalFace:fit');after=layer();image(kind+'-fitted')
  if kind=='cardUS':
   assert ev("()=>{const o=current();o.bendX=20;const refused=!!selectedDecalFace(o,'logo').why;delete o.bendX;return refused}")
  ev('()=>{markDirty();saveStudio()}');p.wait_for_function('!dirty&&!writing&&!failure',timeout=30000);p.reload();p.wait_for_function('window.studioStarted',timeout=120000)
  assert ev('()=>projects.at(-1).frames[0].s.items[0].layers.logo')==after
  receipts.append({'kind':kind,**desc,'orig':orig,'fitAtOriginalAngle':fit,'aligned':al,'fitted':after,'undoRedo':True,'reload':True})
 (out/'receipt.json').write_text(json.dumps(receipts,indent=2));assert not errors,errors;b.close()
srv.shutdown()
