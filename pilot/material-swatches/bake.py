from pathlib import Path
import ast,argparse,base64,json,os,shutil,subprocess,tempfile,time,threading,socket,uuid,sys
from contextlib import contextmanager
from functools import partial
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[2];out=Path(sys.argv[1]).resolve();out.mkdir(parents=True,exist_ok=True);opt=argparse.Namespace(electron=Path(os.environ['MOGUP_ELECTRON']))
tree=ast.parse((root/'pilot/rt_interaction_test.py').read_text());tree.body=[n for n in tree.body if isinstance(n,ast.FunctionDef) and n.name=='isolated_browser'];exec(compile(tree,'<qa>','exec'))
class Quiet(SimpleHTTPRequestHandler):
 def log_message(self,*a):pass
s=ThreadingHTTPServer(('127.0.0.1',0),partial(Quiet,directory=str(root)));threading.Thread(target=s.serve_forever,daemon=True).start();url=f'http://127.0.0.1:{s.server_port}/'
with isolated_browser() as ctx:
 p=ctx.pages[0];ev=p.evaluate;errs=[];p.on('pageerror',lambda e:errs.append(str(e)))
 p.route('**/*',lambda r:r.continue_() if r.request.url.startswith(url) else r.abort())
 # Offline preview fixture: replace ONLY the calibration shape. Native editor material shaders, optics, lighting, meshes and output stages remain in use.
 def model(r):
  src=(root/'src/studio.js').read_text(); start="function buildObject(kind) {"
  shape="""if(kind==='can'){
   const group=new T.Group();group.name=kind;
   const pts=[];for(let i=0;i<=96;i++){const a=.04+(Math.PI-.08)*i/96,t=i/96;
   const d=1-.026*Math.exp(-Math.pow((t-.53)/.013,2));
   pts.push(new T.Vector2(Math.sin(a)*1.5*d,(1-Math.cos(a))*1.5));}
   const m=new T.Mesh(new T.LatheGeometry(pts,96),{slot:0,side:0});m.position.y=.016;m.rotation.z=-.21;m.position.x=-.31;group.add(m);return group;}
  """
  r.fulfill(body=src.replace(start,start+shape),content_type='text/javascript')
 p.route('**/studio.js',model);p.goto(url);p.wait_for_function('window.studioStarted',timeout=180000)
 for id in ['matte','satin','gloss','metal','shell.enamel','shell.vinyl','film.smooth','film.mica','glass']:
  value=ev("""id=>{let s=startScene('can',null,256,256),o=s.items[0];Object.assign(o,{art:false,logo:null,caption:'',glass:false,color:'#46b69f',cap:'#ffffff',pitch:0,roll:0,yaw:0,scale:1,height:1,x:0,y:0,z:0,backLabel:null});
  for(const k of extraKeys(o)){delete o.layers[k];delete o[k]}
  if(id.includes('.')){if(!selectShellFinish(o,id))throw Error(id); if(id.startsWith('film'))o.color='#a9b4bd';}
  else if(id==='glass'){Object.assign(o,{glass:true,color:'#e7f7f3',gloss:95,metal:0,glassBlur:0,ior:150})}
  else {const data=finishes[['matte','satin','gloss','metal'].indexOf(id)];o.gloss=data[1];o.metal=data[2];if(id==='metal')o.color='#c5c5c1';}
  Object.assign(s,{angle:22,elev:10,focusY:1.48,zoom:1.44,px:0,py:0,bg:6,ground:'#edf0ef',floating:false});applyLightPreset(s,'gallery');
  if(id==='glass'){const bg=surface(512,512);bg.fillStyle='#edf0ef';bg.fillRect(0,0,512,512);bg.fillStyle='#adbdb9';bg.beginPath();bg.moveTo(0,286);bg.lineTo(512,117);bg.lineTo(512,223);bg.lineTo(0,392);bg.closePath();bg.fill();bg.fillStyle='#465c59';bg.beginPath();bg.moveTo(0,343);bg.lineTo(512,174);bg.lineTo(512,186);bg.lineTo(0,355);bg.fill();customImages.set('swatch-check',bg.canvas);Object.assign(s,{mode:'photo',bg:'swatch-check',blur:0,floating:true});}
  beginProject(s);panel='frame';part=0;litPart=null;setRT('simple');draw(false,false);
  const output=document.createElement('canvas');paint(s,output,256,false,false,false,false,true);
  return {png:output.toDataURL('image/png'),src:{id,color:o.color,finish:o.surfaceFinishId,gloss:o.gloss,metal:o.metal,library:!!window.Filament,actual:!!models[0]?.gpu}}}""",id)
  (out/(id+'.png')).write_bytes(base64.b64decode(value['png'].split(',')[1]));print(value['src'],flush=True);
 p.unroute_all(behavior='ignoreErrors');print('errors',errs,flush=True);assert not errs
s.shutdown()

from PIL import Image
for im in sorted(out.glob('*.png')):
 if im.stem in ['matte','satin','gloss','metal','shell.enamel','shell.vinyl','film.smooth','film.mica','glass']:
  Image.open(im).convert('RGB').resize((144,144),Image.Resampling.LANCZOS).save(out/('swatch-'+im.stem+'-v2.webp'),quality=93,method=6)
