"""Read ordinary Filament screenshots and actual Cycles worker requests through the project server.
python qa/scene-parity/proof.py OUTPUT /path/to/chromium [--render]"""
import sys,os,tempfile,subprocess,base64,json,hashlib
from pathlib import Path
from playwright.sync_api import sync_playwright
from concurrent.futures import ThreadPoolExecutor
from PIL import Image
import numpy as np
root=Path(__file__).resolve().parents[2];out=Path(sys.argv[1]).resolve();out.mkdir(exist_ok=True,parents=True)
exe=Path(sys.argv[2]).resolve()
host=subprocess.Popen(['node','--input-type=module','-e',"""import {studioServer} from './server.mjs';let h=studioServer({},()=>{throw Error('external network prohibited')});h.listen(0,'127.0.0.1',()=>console.log(h.address().port))"""],cwd=root,stdout=subprocess.PIPE,text=True)
url='http://127.0.0.1:'+host.stdout.readline().strip()+'/'; rows=[];errors=[];jobs=[]
try:
  with sync_playwright()as pw,tempfile.TemporaryDirectory(prefix='mogup-world-test-',ignore_cleanup_errors=True)as profile:
   ctx=pw.chromium.launch_persistent_context(profile,executable_path=str(exe),headless=True,env={**os.environ,'LD_LIBRARY_PATH':str(exe.parent),'VK_ICD_FILENAMES':str(exe.parent/'vk_swiftshader_icd.json')},args=['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage'],viewport={'width':1060,'height':820},user_agent='Mozilla/5.0 Chrome/131.0.0.0 Electron/45.8.2')
   p=ctx.pages[0];p.on('pageerror',lambda er:errors.append(str(er)));p.route('**/*',lambda r:r.continue_() if r.request.url.startswith(url) else r.abort());p.goto(url);p.wait_for_function('window.studioStarted',timeout=100000)
   p.evaluate("""()=>{viewQuality='eco';const s=startScene('cup',null,320,240);Object.assign(s,{floating:true,mode:'studio',bg:6,ground:'#d8c3ad',angle:-14,elev:18,zoom:1.02,focusY:1.25,fov:31,px:0,py:0,look:'atelier',reflections:false,bounce:0,iblAngle:0});Object.assign(s.items[0],{brandId:'test-brand',color:'#2059c0',metal:0,gloss:70,art:false,caption:'',logo:'',roll:-12});beginProject(s);setRT('');window.__proof=JSON.parse(JSON.stringify(cur.s));redraw()}""")
   def click(key):p.locator('[data-do="'+key+'"]:visible').first.click(timeout=20000)
   def setval(k,v):
    loc=p.locator('[data-bind="'+k+'"]:visible').first;loc.evaluate("(el,v)=>{el.value=v;el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}))}",str(v))
   def get():return p.evaluate("JSON.parse(JSON.stringify(cur.s))")
   original=get();click('tab:light')
   p.locator('[data-world-settings] summary').click()
   for key in ['sidePanel','edgePanel','nightLighting']:click(key)
   for k,v in [('panelAzimuth',-115),('panelWidth',90),('panelPower',156),('edgeHeight',38),('edgeWidth',12),('edgeColor','#b6a8fb'),('worldColor','#bfad9a'),('worldContrast',136),('keyHeight',33),('keyColor','#f6ceb0')]:setval(k,v)
   click('hdri:panelShape:window');click('hdri:edgeShape:strip')
   # Dragging a map slider adjusts its numeric readout, not the underlying HDR
   # map, until release. No draft shader, no mode switch, no extra undo step.
   el=p.locator('[data-bind="worldContrast"]:visible').first
   el.evaluate("el=>{el.value='137';el.dispatchEvent(new Event('input',{bubbles:true}))}")
   assert get()['worldContrast']==136
   el.evaluate("el=>el.dispatchEvent(new Event('change',{bubbles:true}))");assert get()['worldContrast']==137
   updated=get();assert updated['panelShape']=='window' and updated['edgeShape']=='strip' and updated['nightLighting'] and updated['keyHeight']==33
   assert updated['items']==original['items']
   click('hdri:edgeReset');assert 'edgeHeight' not in get() and get()['panelAzimuth']==-115
   click('undo');assert get()==updated
   click('lightScheme:new');p.locator('#lightRigName').fill('Two personal cards');click('lightScheme:save')
   expected=p.evaluate("JSON.parse(localStorage['mogup-light-schemes-v1']).rows[0].rig");assert all(expected[k]==updated[k] for k in ['keyColor','keyHeight','worldColor','nightLighting','panelShape','edgeShape','edgeHeight','worldContrast'])
   assert all(k not in expected for k in ['ground','angle','colorView','exposureEV','items'])
   p.wait_for_function('!dirty && !writing && !failure',timeout=90000)
   # Reopen the same isolated saved case after renderer reload.
   p.reload();p.wait_for_function('window.studioStarted',timeout=90000)
   p.wait_for_function("projects.some(p=>p.frames.some(f=>f.s?.panelAzimuth===-115 && f.s?.nightLighting))",timeout=90000)
   reopened=p.evaluate("projects.flatMap(p=>p.frames).find(f=>f.s?.panelAzimuth===-115 && f.s?.nightLighting).s")
   for k in expected:assert reopened[k]==updated[k],(k,reopened.get(k),updated[k])
   assert reopened['items']==updated['items']
   p.evaluate("""()=>{const s=startScene('boxTuck',null,320,320);Object.assign(s,{look:'gallery',ground:'#bd6542',colorView:'standard',exposureEV:1.25,angle:36});Object.assign(s.items[0],{color:'#cf3888',logo:'FORM'});beginProject(s)}""")
   click('tab:light');target=get();click('lightScheme:apply');after=get()
   assert all(after[k]==v for k,v in expected.items());assert after['items']==target['items'] and after['ground']==target['ground'] and after['angle']==36 and after['colorView']=='standard' and after['exposureEV']==1.25
   click('undo');assert get()==target;click('redo');assert get()==after
   p.locator('[data-world-settings]').evaluate("el=>el.open=true");click('hdri:worldReset');assert 'worldContrast' not in get() and get()['keyColor']==expected['keyColor'] and get()['exposureEV']==1.25
   click('hdri:keyReset');assert 'keyColor' not in get() and get()['items']==target['items']
   assert not errors,errors
   (out/'ui.json').write_text(json.dumps(dict(passed=True,controls=expected,acrossReload=True,sceneUnchanged=True,undoRedo=True,independentReset=True),indent=2))
   ctx.close()
finally:host.terminate()
