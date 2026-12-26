"""End-to-end, fresh local profile. Click real controls and read real editor pixels."""
import atexit,sys,threading,os,tempfile,subprocess,shutil,socket,uuid,ast,argparse,time,json,base64
from contextlib import contextmanager,nullcontext
from pathlib import Path
from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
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
 p=ctx.pages[0];p.set_viewport_size({'width':1536,'height':960});ev=p.evaluate;p.on('pageerror',lambda e:errors.append(str(e)));p.route('**/*',lambda r:r.continue_() if r.request.url.startswith(url) else r.abort())
 p.goto(url);p.wait_for_function('window.studioStarted',timeout=120000);assert ev('window.studioStarted') is True
 ev("""()=>{const s=startScene('can',null,360,410);applyLightPreset(s,'atelier');Object.assign(s,{ground:'#8d9196',bg:6,angle:-13,elev:14});Object.assign(s.items[0],{color:'#4a6580',logo:'O',caption:'',art:false,ink:4});beginProject(s);run('tab:material');draw(false,false)}""")
 def click(action):p.locator('#panel [data-do="'+action+'"]').last.click(timeout=40000)
 p.locator('#panel [data-do="catalogMore"]').click();p.locator('#panel [data-do="catalogGroup:metal"]').click()
 click('catalogFinish:turned');p.wait_for_function("current().catalogFinishId==='turned' && !!models[0].gpu.stock",timeout=45000)
 for mode,angle in [('',-13),('simple',-13),('simple',34),('',-13)]:
  v=ev("""([mode,a])=>{setRT(mode);cur.s.angle=a;draw(false,false);let o=current(),g=models[0].gpu;return [o.catalogFinishId,g.tracing,!!g.stock,rtMode,photo.toDataURL(),opticalWarningText(cur.s),g.surfaces[0].rough]}""",[mode,angle]);assert v[0]=='turned' and v[1]==bool(mode) and v[2] and v[3]==mode and v[5] and abs(v[6]-.399)<1e-5
  (out/(str(len(rows))+'.png')).write_bytes(base64.b64decode(v[4].split(',')[1]));rows.append([v[0],mode,angle,v[5],v[6]])
 click('catalogGroup:base');click('shellFinish:shell.enamel');assert ev("!catalogRecipe(current()) && !models[0].gpu.stock && selectedShellFinish(current())")
 assert not errors,errors
(out/'receipt.json').write_text(json.dumps({'switchConfirmed':True,'errors':errors,'rows':rows},indent=2));h.terminate();h.wait(timeout=5);holder.cleanup()
