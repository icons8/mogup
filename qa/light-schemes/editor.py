"""Acceptance on ordinary Mogup index.html in a temporary browser profile; input is local."""
import argparse,contextlib,functools,json,shutil,tempfile,threading
from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
ThreadingHTTPServer.request_queue_size=128   # the page asks for all its scripts at once; the usual 5 are refused on a busy computer
from pathlib import Path
from playwright.sync_api import sync_playwright
class Quiet(SimpleHTTPRequestHandler):
 def log_message(self,*a): pass
root=Path(__file__).resolve().parents[2]
a=argparse.ArgumentParser();a.add_argument('--out',type=Path);opt=a.parse_args()
if opt.out:opt.out.mkdir(exist_ok=True,parents=True)
with contextlib.ExitStack() as resources:
 host=resources.enter_context(ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Quiet,directory=str(root))));threading.Thread(target=host.serve_forever,daemon=True).start();resources.callback(host.shutdown)
 url='http://127.0.0.1:%d/'%host.server_port
 pw=resources.enter_context(sync_playwright())
 profile=resources.enter_context(tempfile.TemporaryDirectory(prefix='mogup-light-schemes-'))
 errors=[]
 def open_profile():
  ctx=pw.chromium.launch_persistent_context(profile,executable_path=shutil.which('chromium') or shutil.which('google-chrome'),headless=True,args=['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'],viewport={'width':1160,'height':720})
  resources.callback(ctx.close)
  page=ctx.pages[0];page.on('pageerror',lambda e:(errors.append(str(e)),print('page',e,flush=True)))
  page.on('console',lambda m:print('console',m.text[:300],flush=True) if m.type=='error' else None)
  page.route('**/*',lambda r:r.continue_() if r.request.url.startswith(url) else r.abort())
  return ctx,page,page.evaluate
 ctx,p,ev=open_profile()
 def load():
  p.goto(url,wait_until='load',timeout=180000);p.wait_for_function("typeof window.studioStarted !== 'undefined'",timeout=120000);assert ev('window.studioStarted') is True, ev("document.querySelector('dialog').innerText");print('Editor loaded',flush=True)
 def click(action):print('UI',action,flush=True);p.locator('[data-do="'+action+'"]:visible').first.click(timeout=25000)
 def rig(action):click('lightScheme:'+action)
 def keyname(s):p.locator('#lightRigName').fill(s);rig('save')
 def book():return ev("JSON.parse(localStorage.getItem('mogup-light-schemes-v1')).rows")
 def snap():return ev("JSON.stringify(cur.s)")
 def restore(j):return json.loads(j)
 def shot(name):
  if opt.out:p.screenshot(path=str(opt.out/(name+'.png')),timeout=180000,animations='disabled')
 load()
 ev("""()=>{viewQuality='eco';const s=startScene('cup',null,440,400);Object.assign(s,{look:'gallery',hdri:'silk',floating:true,floatingRim:true,rimBackdrop:true,rimPower:78,rimSpread:67,direction:21,power:80,bounce:42,groundContact:false,groundCast:true,optics:true,probeBlur:25,shadowFade:71,kelvin:5000,ground:'#ee8844',angle:-9});beginProject(s);setRT('');}""")
 click('tab:light');rig('new');keyname('Product card');assert book()[0]['name']=='Product card'
 rig('manage');rig('rename');keyname('Studio');rig('manage');rig('copy');keyname('Macro');assert [r['name'] for r in book()]==['Studio','Macro']
 rig('manage');rig('rename');keyname('Studio');assert p.locator('#lightRigError').inner_text();click('close')
 rig('manage');rig('delete');click('close');assert len(book())==2;rig('manage');rig('delete');rig('confirmDelete');assert len(book())==1
 shot('source')
 first=book()[0]['rig']
 ev("""()=>{const s=startScene('can',null,512,400);Object.assign(s,{look:'beam',ground:'#61adcf',floating:true,angle:28,elev:19,px:0.15,kelvin:7000,iblAngle:81,lightCard:130});Object.assign(s.items[0],{color:'#286ebd',caption:'BRAND EXAMPLE',roll:7,yaw:-10});beginProject(s)}""")
 click('tab:light');before=snap();orig=restore(before)
 shot('before')
 rig('apply');after=snap();result=restore(after);assert 'Applied' in p.locator('[data-do="lightScheme:apply"]').inner_text()
 # The can comes with a light from behind of its own: a rig saved without one takes it away.
 lights=set(first)|{'iblAngle','lightCard','edgePanel','edgeAzimuth','edgeHeight','edgeWidth','edgePower'}
 assert {k:v for k,v in result.items() if k not in lights}=={k:v for k,v in orig.items() if k not in lights}
 # A library scene turns its light map itself, so the rig may bring its own angle. Nothing of the old light stays.
 missing=object();assert all(result.get(k,missing)==first.get(k,missing) for k in lights) and result.get('iblAngle')!=81 and result.get('lightCard')!=130
 assert result['ground']=='#61adcf' and result['items']==orig['items'];assert ev("floatingPanelSettings(cur.s,environmentId(cur.s)).key.startsWith('#61adcf')")
 click('undo');assert restore(snap())==orig;click('redo');assert restore(snap())==result
 n=ev('cur.undo.length');rig('apply');assert ev('cur.undo.length')==n
 if opt.out:shot('applied')
 assert ev('models.some(m=>m.gpu) && !!render.canvas')
 # A newly opened UI sees the same local library, not the project in which it was authored.
 p.wait_for_function('!dirty && !writing && !failure',timeout=45000);ctx.close();ctx,p,ev=open_profile()
 load();assert book()[0]['rig']==first
 ev("""()=>{beginProject(startScene('cup',null,440,400));}""");click('tab:light');assert p.locator('#myLightRig option:checked').inner_text()=='Studio';rig('apply');assert ev('cur.s.rimPower===78 && !cur.s.floating')
 # Missing IBL refuses to overwrite the destination rig; logo and camera are untouched.
 ev("""()=>{const k='mogup-light-schemes-v1',d=JSON.parse(localStorage[k]);d.rows[0].rig.hdri='removed-test-resource';localStorage[k]=JSON.stringify(d)}""")
 before=snap();rig('apply');assert snap()==before
 assert not errors,errors
 print('PASS: two cases, ordinary Filament editor, create/rename/duplicate/cancel/delete, duplicate-name rejection, directional/IBL/rim/shadow settings propagated, target background-linked rim, camera/items/art/tint untouched, undo/redo, idempotence, reload, missing IBL, no page errors.')
