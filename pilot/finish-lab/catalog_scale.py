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
 ev("""()=>{setRT('');viewQuality='eco';const s=startScene('can',null,420,450);applyLightPreset(s,'gallery');Object.assign(s,{ground:'#434955',bg:6,elev:13,angle:-22,zoom:1.22});Object.assign(s.items[0],{color:'#81929b',ink:4,art:false,caption:'',logo:'O'});beginProject(s);run('tab:material');draw(false,false)}""")
 def click(key):
  p.locator('#panel [data-do="'+key+'"]').last.click(timeout=40000)
 def state():return ev("""()=>{draw(false,false);const o=current(),m=models[0],a=catalogValues(o,catalogRecipe(o));return {mode:rtMode,stock:m.gpu.stock,shader:a.profile,rough:a.rough,metal:a.metal,color:o.color,ink:o.ink,logo:o.logo,uv:JSON.stringify(o.layers),pos:[o.x,o.y,o.z,o.angle,o.pitch,o.roll],kind:o.kind}}""")
 def no_move(x,y):
  for k in ('mode','stock','rough','metal','color','ink','logo','uv','pos','kind'):assert x[k]==y[k],k
  for i in [0,2,3]:assert x['shader'][i]==y['shader'][i],(x,y)
 assert ev('catalogPack===null')
 p.locator('#panel [data-do="catalogGroup:metal"]').click()
 for id in ['zinc','leaf','brushed']:
  click('catalogFinish:'+id);p.wait_for_function("id=>current().catalogFinishId===id && !!models[0].gpu.stock",arg=id,timeout=45000)
  b=state();assert b['shader'][1]==1 and b['color']=='#81929b'
  for sc in [50,100,200]:
   click('catalogSize:'+str(sc));v=state();no_move(b,v);assert v['shader'][1]==sc/100
   raw=ev('photo.toDataURL()');(out/(id+'-'+str(sc)+'.png')).write_bytes(base64.b64decode(raw.split(',')[1]));rows.append([id,sc,v]);print(id,sc,flush=True)
 # Test the actual continuous control, not only the three buttons. Independent single undo edit.
 slide=p.locator('#panel [data-bind=catalogSize]').last
 slide.evaluate("""el=>{el.value=173;el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}))}""")
 assert ev('current().catalogSize===173')
 p.locator('[data-do=undo]').first.click();assert ev('current().catalogSize===200')
 p.locator('[data-do=redo]').first.click();assert ev('current().catalogSize===173')
 top=state(); no_move(b,top);ev('markDirty();saveStudio()');p.wait_for_function('!dirty&&!writing',timeout=30000)
with isolated_browser() as ctx:
 p=ctx.pages[0];p.on('pageerror',lambda e:errors.append(str(e)));p.route('**/*',lambda r:r.continue_() if r.request.url.startswith(url) else r.abort());p.goto(url,wait_until='commit');p.wait_for_function('window.studioStarted',timeout=120000)
 found=p.evaluate("projects.flatMap(p=>p.frames).flatMap(f=>f.s.items).some(o=>o.catalogFinishId==='brushed'&&o.catalogSize===173&&o.catalogAmount===78&&o.color==='#81929b'&&o.logo==='O'&&o.ink===4)");assert found and not errors,(found,errors)
(out/'receipt.json').write_text(json.dumps({'freshElectronProcess':found,'undoRedoContinuousSlider':True,'nonScaleValuesUnchanged':True,'renderer':'Filament normal viewport','errors':errors,'rows':rows},indent=2))
h.terminate();h.wait(timeout=8);holder.cleanup()
