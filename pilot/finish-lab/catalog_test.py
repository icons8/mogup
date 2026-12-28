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
 calls=[];p.on('request',lambda r:calls.append(r.url) if r.url.endswith('/assets/catalog-finish-pack.json') else None)
 p.goto(url);p.wait_for_function('window.studioStarted',timeout=120000);assert ev('window.studioStarted') is True
 ev((root/'qa/atelier/lobe.js').read_text().replace("kind!=='tag'","kind!=='mugCamp'"))
 assert ev('catalogPack.length')==2 and len(calls)==1,calls  # the samples need the pack at the start; nothing asks for it again
 def click(key):
  if key.startswith('catalogFinish:'):
   p.locator('#panel [data-do="catalogGroup:'+('base' if key.endswith(':soft') else 'metal')+'"]').click()
  if key=='catalogSwatch' and not p.locator('#panel details[data-group="surfaceSettings"][open]').count():
   p.locator('#panel details[data-group="surfaceSettings"]>summary').click()
  p.locator('#panel [data-do="'+key+'"]').last.click(timeout=40000)
 def snap(label):
  a=ev("""()=>{draw(false,false);const m=models[0],o=current();if(rtMode!==''||m.gpu.tracing||!m.gpu.stock)throw Error('Not real normal editor stock');return [photo.toDataURL(),o.catalogFinishId,o.color,m.gpu.surfaces[0],o.kind]}""")
  (out/(label+'.png')).write_bytes(base64.b64decode(a[0].split(',')[1]));rows.append([label,a[1:]]);print(label,a[1:3],flush=True)
 for kind,look in ([('can','gallery')] if os.getenv('MOGUP_CATALOG_INK') else [('mugCamp','atelier'),('can','gallery')]):
  ev("""([k,look])=>{setRT('');viewQuality='eco';const s=startScene(k,null,420,450);applyLightPreset(s,look);Object.assign(s,{ground:'#434955',bg:6,elev:13,angle:-22,zoom:k==='can'?1.22:1.12});Object.assign(s.items[0],{color:'#81929b',ink:4,art:false,caption:'',logo:k==='can'?'O':''});beginProject(s);run('tab:material');draw(false,false)}""",[kind,look])
  p.locator('#panel [data-do="catalogMore"]').click()
  for id in (['brushed','leaf','zinc'] if os.getenv('MOGUP_CATALOG_DETAIL') else ['soft','steel','turned','brushed','leaf','ocean','zinc','chrome']):
   click('catalogFinish:'+id);p.wait_for_function('id=>current().catalogFinishId===id && !!models[0].gpu.stock',arg=id,timeout=40000);assert ev("current().color==='#81929b'")
   snap(kind+'-'+id)
   if os.getenv('MOGUP_CATALOG_DETAIL') and id=='brushed':
    ev('cur.s.angle=39;draw(false,false)');snap(kind+'-brushed-counter');ev('cur.s.angle=-22;draw(false,false)')
  if kind=='can':
   for id in ['leaf','ocean']:
    click('catalogFinish:'+id);p.wait_for_function('id=>current().catalogFinishId===id',arg=id);click('catalogSwatch');snap(kind+'-'+id+'-swatch')
   click('catalogFinish:zinc');p.wait_for_function("current().catalogFinishId==='zinc'");assert ev("current().color===finishCatalog.ocean.swatch")
 assert len(calls)==1,calls
 p.locator('[data-bind=catalogAmount]').last.evaluate("el=>{el.value=45;el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}))}")
 ev('markDirty();saveStudio()');p.wait_for_function('!dirty&&!writing',timeout=30000)
with isolated_browser() as ctx:
 p=ctx.pages[0];p.on('pageerror',lambda e:errors.append(str(e)));p.route('**/*',lambda r:r.continue_() if r.request.url.startswith(url) else r.abort());p.goto(url,wait_until='commit');p.wait_for_function('window.studioStarted',timeout=120000)
 found=p.evaluate("projects.flatMap(p=>p.frames).flatMap(f=>f.s.items).some(o=>o.catalogFinishId==='zinc'&&o.catalogAmount===45&&o.color===finishCatalog.ocean.swatch)");assert found and not errors,(found,errors)
(out/'receipt.json').write_text(json.dumps({'freshElectronProcess':found,'lazyRequests':len(calls),'realStudioFilament':True,'errors':errors,'rows':rows},indent=2))
h.terminate();h.wait(timeout=5);holder.cleanup()
