"""End-to-end, fresh local profile. Click real controls and read real editor pixels."""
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
 p=ctx.pages[0];p.set_viewport_size({'width':1536,'height':960});ev=p.evaluate;p.on('pageerror',lambda e:errors.append(str(e)));p.route('**/*',lambda r:r.continue_() if r.request.url.startswith(url) else r.abort())
 transport=[];live=[]
 def worker(route):
  d=route.request.post_data_json
  # Before an export the editor only asks whether Blender is there: no scene in it.
  if d.get('check'):return route.fulfill(status=204)
  if d.get('live'):live.append(d)
  if not d.get('live'):transport.append({'warnings':d.get('materialFallbacks',[]),'base':{k:d['items'][0]['surfaces'][0].get(k) for k in ('rough','metal','coat','coatRough')},'single':d.get('singlePass',False)})
  route.fulfill(status=503,body='isolated QA: no runtime worker')
 p.route('**/render/final',worker)
 p.goto(url);p.wait_for_function('window.studioStarted',timeout=120000);assert ev('window.studioStarted') is True
 ev((root/'qa/atelier/lobe.js').read_text().replace("kind!=='tag'","kind!=='mugCamp'"))
 for k in ('mugCamp','can'):
  ev("""k=>{const s=startScene(k,null,520,500),o=s.items[0];Object.assign(o,{color:'#354057',art:false,logo:k==='can'?'TONE':'',caption:'',ink:4,yaw:0,roll:0,pitch:0});Object.assign(s,{angle:-22,elev:13,zoom:k==='can'?1.02:1.27,px:0,py:0,ground:'#e6e9f0',floating:k==='mugCamp',bg:6,mode:'studio',look:'atelier'});beginProject(s);setRT('');viewQuality='eco';run('tab:material');draw(false,false)}""",k)
  p.locator('#panel [data-do="catalogMore"]').click()
  for fx in ['shell.enamel','film.smooth','film.mica']:
   p.locator('#panel [data-do="catalogGroup:'+('optics' if fx.startswith('film.') else 'base')+'"]').click()
   p.locator('#panel [data-do="shellFinish:'+fx+'"]').last.click(timeout=45000)
   for mode in (['','simple'] if k=='can' else ['']):
    asked=len(live);ev("m=>{setRT(m);draw(false,false)}",mode)
    for angle in [-22,32]:
     row=ev("""arg=>{const o=current();cur.s.angle=arg.angle;draw(false,false);const m=models[0];if(rtMode!==arg.mode||m.gpu.tracing||o.surfaceFinishId!==arg.fx)throw Error('Wrong active mode');return {raw:photo.toDataURL(),base:o.color,label:o.logo,surface:m.gpu.surfaces[0],mode:rtMode,film:liveFilm(o)}}""",dict(angle=angle,mode=mode,fx=fx))
     name=f"{k}-{fx}-{mode or 'studio'}-{angle}";(out/(name+'.png')).write_bytes(base64.b64decode(row.pop('raw').split(',')[1]));assert row['base']=='#354057' and (k!='can' or row['label']=='TONE')
     rows.append(dict(name=name,**row));print(name,flush=True)
    # Under Fast lies the ordinary 3D view, the ray traced frame itself is asked of Cycles.
    if mode:
     for _ in range(150):
      if len(live)>asked:break
      p.wait_for_timeout(100)
     assert len(live)>asked,'Fast did not ask Cycles for a frame'
    else:assert len(live)==asked,'The ordinary view asked Cycles for a frame'
 # Cycles traces the colour travel itself, so neither pre-submit path warns. Keep the live scene intact.
 ev("()=>{setRT('');draw(false,false)}")
 p.locator('[data-bind=finishEffectPct]').last.evaluate("(el)=>{el.value=41;el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}))}")
 ev("run('final')");assert not p.locator('#ptMaterialNotice').is_visible()
 p.locator('#ptStart').click();p.wait_for_function("document.querySelector('#pt [role=status]')?.innerText.includes('isolated QA')",timeout=30000)
 assert transport and transport[-1]['warnings']==[];ev('dlg.close()');p.wait_for_timeout(100)
 ev("run('export')");e=p.locator('#exportMaterialNotice');assert not e.is_visible();p.locator('#exportRT').check();assert not e.is_visible();p.locator('[data-export=start]').click();p.wait_for_function("document.querySelector('#export [role=status]')?.innerText.includes('isolated QA')",timeout=30000);assert transport[-1]['single'] and transport[-1]['warnings']==[]
 p.locator('#exportRT').uncheck();assert not e.is_visible();ev('dlg.close()')
 assert ev("current().surfaceFinishId==='film.mica' && current().finishEffectPct===41 && current().logo==='TONE'")
 ev("markDirty();saveStudio()");p.wait_for_function('!dirty && !writing',timeout=30000)
# The previous Electron process is stopped. Start a new process with the same
# isolated profile and production origin. Never weaken the editor's frame policy.
with isolated_browser() as ctx:
 p=ctx.pages[0];p.route('**/*',lambda r:r.continue_() if r.request.url.startswith(url) else r.abort())
 p.on('pageerror',lambda e:errors.append(str(e)));p.goto(url,wait_until='commit');p.wait_for_function('window.studioStarted',timeout=120000)
 ev=p.evaluate;assert ev('window.studioStarted') is True
 found=ev("""()=>projects.flatMap(p=>p.frames).flatMap(f=>f.s.items).some(o=>o.surfaceFinishId==='film.mica'&&o.finishEffectPct===41&&o.color==='#354057'&&o.logo==='TONE')""");assert found,'saved material failed reload'
 assert not errors,errors
(out/'editor-checks.json').write_text(json.dumps({'backend':'Filament ordinary / hybrid; no path-traced claim','persistedAfterFreshProcess':found,'errors':errors,'rows':rows,'submittedFallbacks':transport},indent=2))
h.terminate();h.wait(timeout=5);holder.cleanup()
