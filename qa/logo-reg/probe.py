from pathlib import Path
import ast,sys,argparse,base64,json,os,shutil,subprocess,tempfile,time,threading,socket,uuid
from contextlib import contextmanager
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from functools import partial
from playwright.sync_api import sync_playwright
lab=Path(__file__).parent;root=Path(os.environ.get('MOGUP_ROOT',lab.parents[1]));out=Path(os.environ.get('MOGUP_QA_OUT',lab))/sys.argv[1];out.mkdir(exist_ok=True)
native=Path(os.environ['MOGUP_ELECTRON']);opt=argparse.Namespace(electron=native)
tree=ast.parse((root/'pilot/rt_interaction_test.py').read_text());tree.body=[n for n in tree.body if isinstance(n,ast.FunctionDef) and n.name=='isolated_browser'];exec(compile(tree,'<isolated QA>','exec'))
class Quiet(SimpleHTTPRequestHandler):
 def log_message(self,*a):pass
server=ThreadingHTTPServer(('127.0.0.1',0),partial(Quiet,directory=str(root)));threading.Thread(target=server.serve_forever,daemon=True).start();url=f'http://127.0.0.1:{server.server_port}/'
def save(path,s):path.write_bytes(base64.b64decode(s.split(',')[1]))
with isolated_browser() as ctx:
 p=ctx.pages[0];ev=p.evaluate;errs=[];p.on('pageerror',lambda e:errs.append(str(e)));p.route('**/*',lambda r:r.continue_() if r.request.url.startswith(url) else r.abort());p.route('**/render/final',lambda r:r.fulfill(status=503,body='test blocks final'));p.goto(url);p.wait_for_function('window.studioStarted',timeout=90000);ev((lab/'scene.js').read_text());save(out/'chart.png',ev('qaMark'));r=[]
 for k in (['bottle','ampoule','mugClassic','can','boxTuck','boxGift','card90','bordeaux'] if sys.argv[1]=='raw' else ['bottle','ampoule','boxTuck']):
  ev('k=>makeQA(k)',k);cases=[('front',0,False,0),('orbit',45,False,0),('back',177,False,0),('return',0,False,0)]
  if k in ['bottle','ampoule']:cases += [('seam',174,True,0),('slant',174,True,23)]
  for name,angle,seam,spin in cases:
   t=ev('a=>frameQA(a)',[angle,seam,spin]);save(out/f'{k}-{name}.png',t.pop('img'));v=t.pop('atlas');
   if name in ['front','seam','slant']:save(out/f'{k}-{name}-atlas.png',v)
   r.append(dict(kind=k,view=name,**t));print(k,name,flush=True);(out/'metrics.json').write_text(json.dumps(r))
 (out/'errors.json').write_text(json.dumps(errs));print('errors',errs)
server.shutdown()
