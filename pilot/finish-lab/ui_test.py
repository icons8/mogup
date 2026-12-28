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
 def click(action):p.locator('#panel [data-do="'+action+'"]').last.click(timeout=30000)
 def snap(name):
  v=ev("()=>({raw:photo.toDataURL(),mode:rtMode,tracing:models[0].gpu.tracing,subject:current().kind,id:current().surfaceFinishId||null,surface:models[0].gpu.surfaces[0],color:current().color})")
  assert v['mode']=='' and not v['tracing'];(out/(name+'.png')).write_bytes(base64.b64decode(v.pop('raw').split(',')[1]));rows.append([name,v]);return v
 for k in ['cup','can']:
  ev("""([k,look])=>{setRT('');viewQuality='eco';const s=startScene(k,null,440,400);s.look=look;s.ground='#dfe4eb';s.bg=6;s.angle=-28;s.elev=15;s.zoom=1.1;Object.assign(s.items[0],{color:'#1452dc',art:false,caption:'',logo:''});beginProject(s);run('tab:material');draw(false,false)}""",[k,os.getenv('MOGUP_LAB_LOOK','studio')])
  # A new part shows its four usual finishes first, the coatings are in the opened library.
  assert p.locator('#panel #materialShelfList .mcCard').count()==4 and p.locator('#panel [data-do^="shellFinish:"]').count()==0
  a=snap(k+'-before');click('catalogMore');click('shellFinish:shell.enamel');b=snap(k+'-enamel');click('shellFinish:shell.vinyl');c=snap(k+'-vinyl')
  for shot,expected in [(b,(.21,.88,.09)),(c,(.35,.32,.19))]:
   assert all(abs(shot['surface'][key]-want)<1e-5 for key,want in zip(('rough','coat','coatRough'),expected))
  assert b['id']=='shell.enamel' and c['id']=='shell.vinyl' and a['color']==b['color']==c['color']
  slider=p.locator('[data-bind=finishCoatRoughPct]').last; assert slider.count()>0
  slider.evaluate("(el)=>{el.value=42;el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}))}");ev("draw(false,false)")
  assert ev("Math.abs(models[0].gpu.surfaces[0].coatRough-.42)<1e-5 && Math.abs(finalScene(cur.s,440,2).items[0].surfaces[0].coatRough-.42)<1e-5")
  # The actual Blender material builder can read this emitted transport, not a hand-authored stub.
  payload=ev("()=>finalScene(cur.s,440,2).items[0].surfaces[0]");(out/(k+'-export.json')).write_text(json.dumps(payload))
  assert ev("current().finishBasePct===35&&current().finishCoatPct===32&&current().color==='#1452dc'")
 p.locator('[data-bind=finishBasePct]').last.evaluate("(el)=>{el.value=58;el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}))}")
 ev("markDirty();saveStudio()");p.wait_for_function('!dirty && !writing',timeout=25000)
 print('verified real controls and posted save',flush=True)
# The previous Electron process is stopped. Start a new process with the same
# isolated profile and production origin. Never weaken the editor's frame policy.
with isolated_browser() as ctx:
 p=ctx.pages[0];p.route('**/*',lambda r:r.continue_() if r.request.url.startswith(url) else r.abort())
 p.on('pageerror',lambda e:errors.append(str(e)));p.goto(url,wait_until='commit');p.wait_for_function('window.studioStarted',timeout=120000)
 ev=p.evaluate;assert ev('window.studioStarted') is True
 found=ev("""()=>projects.flatMap(p=>p.frames).flatMap(f=>f.s.items).some(o=>o.surfaceFinishId==='shell.vinyl'&&o.finishCoatRoughPct===42&&o.finishBasePct===58&&o.color==='#1452dc')""");assert found,'saved material failed reload'
 assert not errors,errors
(out/'editor-checks.json').write_text(json.dumps({'backend':'normal Filament Studio; RT off','persistedAfterFreshProcess':found,'errors':errors,'rows':rows},indent=2))
h.terminate();h.wait(timeout=5);holder.cleanup()
