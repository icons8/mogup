from pathlib import Path
import ast,argparse,base64,json,os,shutil,subprocess,tempfile,time,threading,socket,uuid,sys
from contextlib import contextmanager
from functools import partial
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
ThreadingHTTPServer.request_queue_size=128   # the page asks for all its scripts at once; the usual 5 are refused on a busy computer
from playwright.sync_api import sync_playwright
lab=Path(__file__).resolve().parent;root=lab.parent.parent;out=Path(os.environ.get('MOGUP_QA_OUT',tempfile.gettempdir()))/'surface-wrap-review';out.mkdir(exist_ok=True);opt=argparse.Namespace(electron=Path(os.environ['MOGUP_ELECTRON']))
tree=ast.parse((root/'pilot/rt_interaction_test.py').read_text().replace("prefix='mogup-qa-profile-'","prefix='mogup-qa-profile-',ignore_cleanup_errors=True"));tree.body=[n for n in tree.body if isinstance(n,ast.FunctionDef) and n.name=='isolated_browser'];exec(compile(tree,'<isolated QA>','exec'))
class Quiet(SimpleHTTPRequestHandler):
 def log_message(self,*a):pass
s=ThreadingHTTPServer(('127.0.0.1',0),partial(Quiet,directory=str(root)));threading.Thread(target=s.serve_forever,daemon=True).start();url=f'http://127.0.0.1:{s.server_port}/'
with isolated_browser() as ctx:
 p=ctx.pages[0];p.set_viewport_size({'width':1440,'height':900});ev=p.evaluate;errs=[];p.on('pageerror',lambda e:errs.append(str(e)));p.route('**/*',lambda r:r.continue_() if r.request.url.startswith(url) else r.abort());p.route('**/render/final',lambda r:r.fulfill(status=503,body='isolated'));p.goto(url);p.wait_for_function('window.studioStarted',timeout=180000);
 ev("""async()=>{viewQuality='eco';setRT('simple');const a=surface(2304,440);a.fillStyle='#f3f2df';a.fillRect(0,0,2304,440);for(let k=0;k<8;k++){a.fillStyle=['#264856','#f17736','#0c8180','#653a8b'][k%4];a.fillRect(k*288+5,10,278,340);a.fillStyle='#fff5df';a.font='bold 141px sans-serif';a.fillText(String.fromCharCode(65+k),k*288+80,222);a.fillStyle='#233c40';a.font='30px sans-serif';a.fillText('MOGUP / 0'+(k+1),k*288+38,405)}uploads.set('band01',await createImageBitmap(a.canvas))}""");
 for kind in ['boxTuck']:
  result=ev("""kind=>{let s=startScene(kind,null,500,450),o=s.items[0];Object.assign(o,{art:false,logo:'band01',caption:'',color:'#d8cfc4',pitch:0,roll:0,yaw:0,scale:1,height:1,x:0,y:0,z:0,backLabel:null});for(const k of extraKeys(o)){delete o.layers[k];delete o[k]};Object.assign(s,{angle:35,elev:13,zoom:1.07,px:0,py:0,bg:6,ground:'#cbd2d1',floating:false});beginProject(s);draw(false,false);const m=models[0],child=m.children[0],geo=child.geometry.clone().applyMatrix4(child.matrix);geo.computeBoundingBox();const b=geo.boundingBox,span=b.getSize(new T.Vector3()),origin=[b.max.x*.73,(b.min.y+b.max.y)/2,b.max.z],unit=span.y/1152;
 const cfg={child:0,origin,normal:[0,0,1],right:[1,0,0],down:[0,-1,0],unit,wrap:{v:1,axis:'y'}};const chart=wrapGeometry(child,cfg);if(!chart)throw Error('no closed shell '+kind);
 const target=cur.s.items[0],l=target.layers.logo;Object.assign(l,{x:0,y:0,sx:chart.w*.84/420,sy:chart.w*.84/420,angle:0,anchor:cfg});draw(false,false);const d=models[0].gpu.decals.get('logo');if(!d?.chart||models[0].gpu.preview)throw Error('no actual wrapped Filament patch');return {kind,period:chart.w*unit,triangles:chart.indices.length/3,children:m.children.length,oneLayer:layerKeys(target),unit}}""",kind)
  print(result,flush=True)
  if kind=='cardUS':
   for tag,angle in [('edge',44),('side',88),('back',-147)]:
    img=ev("n=>{cur.s.angle=n;draw(false,false);return photo.toDataURL()}",angle);(out/f'{kind}-{tag}.png').write_bytes(base64.b64decode(img.split(',')[1]))
  else:
   coords=ev("""()=>{obj=0;cameraMode=false;tool="select";selectLayer("logo");const m=models[0],g=m.children[0].geometry.clone().applyMatrix4(m.children[0].matrix);g.computeBoundingBox();const b=g.boundingBox,cy=(b.min.y+b.max.y)/2;const D=b.max.z-b.min.z,W=b.max.x-b.min.x;function point(x,z){const q=projectOnCanvas(m.localToWorld(new T.Vector3(x,cy,z))),r=photo.getBoundingClientRect();const a=[q.x+r.left,q.y+r.top],h=pick(...a);return {a,dom:document.elementFromPoint(...a)?.outerHTML?.slice(0,180),sz:[innerWidth,innerHeight],slot:h?.slot,child:h?.child,layer:h?.layer,local:h?.localPoint}}return [point(b.max.x-.13*W,b.max.z),point(b.max.x,b.max.z-.18*D)]}""")
   print('pick',coords,flush=True);assert all(h['child']==0 and h['layer']=='logo' for h in coords)
   ev("()=>{const l=cur.s.items[0].layers.logo;delete l.anchor;draw(false,false);panel='item';selectLayer('logo');sidebar();inspector()}")
   ev("""()=>{const o=cur.s.items[0],m=models[0],b=m.children[0].geometry.clone();b.applyMatrix4(m.children[0].matrix);b.computeBoundingBox();const p=b.boundingBox;const layer=o.layers.logo;layer.anchor={child:0,origin:[0,(p.min.y+p.max.y)/2,p.max.z],normal:[0,0,1],right:[1,0,0],down:[0,-1,0],unit:(p.max.y-p.min.y)/1152};layer.x=layer.y=0;layer.sx=layer.sy=1;markDirty();saveStudio()}""");p.wait_for_function('!dirty&&!writing&&!failure',timeout=60000)
   initial=ev("()=>structuredClone(cur.s.items[0].layers.logo)");assert 'wrap' not in initial['anchor']
   p.reload();p.wait_for_function('window.studioStarted',timeout=170000)
   old=ev("""()=>{const pr=projects.at(-1);project=pr;selectFrame(pr.frames[0]);draw(false,false);const d=models[0].gpu.decals.get('logo');requireWrapExport(cur.s,models);return {layer:cur.s.items[0].layers.logo,texture:uploads.has('band01'),oldMesh:d?.indices.length,hasStrip:!!d?.chart}}""");assert old['layer']==initial and old['texture'] and old['oldMesh']>0 and not old['hasStrip'];print('legacy passed',old['oldMesh'],flush=True)
   (out/'legacy.json').write_text(json.dumps(old,indent=2))
 print('errors',errs);assert not errs
s.shutdown()
