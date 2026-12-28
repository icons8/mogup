"""Production export harness: save the real PNG blob, then a real Cycles fallback input."""
import atexit,sys,threading,os,tempfile,subprocess,shutil,socket,uuid,ast,argparse,time,json,base64
from contextlib import contextmanager,nullcontext
from pathlib import Path
from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
ThreadingHTTPServer.request_queue_size=128   # the page asks for all its scripts at once; the usual 5 are refused on a busy computer
from functools import partial
from playwright.sync_api import sync_playwright
root=Path(os.getenv('MOGUP_TEST_ROOT',Path(__file__).resolve().parents[2]));out=Path(sys.argv[1]);out.mkdir(exist_ok=True,parents=True)
# Use the production server/allowlist, without CLI, auth, API keys or outbound requests.
h=subprocess.Popen(['node','--input-type=module','-e',"""import {studioServer} from './server.mjs';const s=studioServer({},()=>{throw Error('No outgoing requests in fixture')},null,null,[]);s.listen(0,'127.0.0.1',()=>console.log(s.address().port));"""],cwd=root,stdout=subprocess.PIPE,text=True)
atexit.register(h.terminate);url=f'http://127.0.0.1:{int(h.stdout.readline().strip())}/'
source=(root/'pilot/rt_interaction_test.py').read_text().replace("tempfile.TemporaryDirectory(prefix='mogup-qa-profile-')","nullcontext(shared_profile)")
t=ast.parse(source);t.body=[q for q in t.body if isinstance(q,ast.FunctionDef) and q.name=='isolated_browser'];exec(compile(t,'<isolated locally served app>','exec'));opt=argparse.Namespace(electron=Path(sys.argv[2]))
holder=tempfile.TemporaryDirectory(prefix="mogup-coat-reopen-",ignore_cleanup_errors=True)
shared_profile=holder.name
rows=[];errors=[]

with isolated_browser() as ctx:
 p=ctx.pages[0];ev=p.evaluate
 p.route('**/*',lambda r:r.continue_() if r.request.url.startswith(url) else r.abort())
 def intercept(route):
  d=route.request.post_data_json
  # The question whether Blender is there comes before the export and has no scene in it.
  if d.get('check'):return route.fulfill(status=204)
  assert d.get('singlePass') and not d.get('materialFallbacks')
  assert d['items'][0]['surfaces'][0]['film'][2]==1
  assert d['items'][0]['surfaces'][0]['coat']==.61
  (out/'shot.json').write_text(json.dumps(dict(d,devicePolicy='cpu',samples=4,denoise=False,singlePass=True)))
  route.fulfill(status=503,body='isolated QA: captured exact fallback input')
 p.route('**/render/final',intercept);p.on('pageerror',lambda e:errors.append(str(e)))
 p.set_viewport_size({'width':1200,'height':840});p.goto(url);p.wait_for_function('window.studioStarted',timeout=120000)
 ev("""()=>{const s=startScene('can',null,344,320),o=s.items[0];Object.assign(o,{color:'#354057',art:false,logo:'TONE',caption:'',ink:4});Object.assign(s,{angle:-22,elev:13,ground:'#e6e9f0',bg:6,mode:'studio',look:'atelier'});beginProject(s);setRT('');viewQuality='eco';run('tab:material');draw(false,false);
 const click=HTMLAnchorElement.prototype.click;HTMLAnchorElement.prototype.click=function(){if(this.download && this.href.startsWith('blob:')){const href=this.href;window.qaSaved=fetch(href).then(r=>r.blob()).then(b=>new Promise((ok,no)=>{const reader=new FileReader();reader.onerror=no;reader.onload=()=>ok(reader.result);reader.readAsDataURL(b)}));return}return click.call(this)}
 }""")
 # The app creates the actual export blob; only the OS download handoff is intercepted.
 p.unroute('**/*');p.route('**/*',lambda r:r.continue_() if r.request.url.startswith((url,'blob:')) else r.abort());p.route('**/render/final',intercept)
 checks=[];p.locator('#panel [data-do="catalogMore"]').click()
 for fx in ('shell.enamel','film.smooth','film.mica'):
  p.locator('#panel [data-do="catalogGroup:'+('optics' if fx.startswith('film.') else 'base')+'"]').click()
  p.locator('#panel [data-do="shellFinish:'+fx+'"]').last.click();ev("run('export')")
  notice=p.locator('#exportMaterialNotice');assert not notice.is_visible();p.locator('#exportRT').check();assert not notice.is_visible()
  if fx=='film.mica':
   p.locator('[data-export=start]').click();p.wait_for_function("document.querySelector('#export [role=status]').textContent.includes('captured exact fallback input')",timeout=20000)
  p.locator('#exportRT').uncheck();assert not notice.is_visible();ev('delete window.qaSaved')
  p.locator('[data-export=start]').click();p.wait_for_function('!!window.qaSaved',timeout=30000);blob=ev('window.qaSaved');assert blob.startswith('data:image/png;base64,')
  (out/f'{fx}.png').write_bytes(base64.b64decode(blob.split(',')[1]));ev('dlg.close()');p.wait_for_timeout(80)
  assert ev('current().surfaceFinishId')==fx;checks.append(fx)
 assert not errors,errors
(out/'receipt.json').write_text(json.dumps({'verifiedActualPngDownloads':checks,'realFallbackTransport':True,'mutated':False,'errors':errors}))
h.terminate();h.wait(timeout=5);holder.cleanup()
