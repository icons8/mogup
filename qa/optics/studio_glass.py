"""Local Mogup production editor; no network/backend. Grid is an actual editor object, not a painted test result."""
import sys,os,tempfile,threading,subprocess,atexit,json,base64
from pathlib import Path
from playwright.sync_api import sync_playwright
out=Path(sys.argv[1]);out.mkdir(parents=True,exist_ok=True)
exe=Path(sys.argv[2]).resolve();root=Path(__file__).resolve().parents[2]
s=subprocess.Popen(['node','--input-type=module','-e',"import {studioServer} from './server.mjs';const s=studioServer({},()=>{throw Error('outgoing request blocked')},null,null,[]);s.listen(0,'127.0.0.1',()=>console.log(s.address().port));"],cwd=root,stdout=subprocess.PIPE,text=True);atexit.register(s.terminate);url='http://127.0.0.1:'+s.stdout.readline().strip()+'/'
env={**os.environ,'LD_LIBRARY_PATH':str(exe.parent)+':'+os.environ.get('LD_LIBRARY_PATH',''),'VK_ICD_FILENAMES':str(exe.parent/'vk_swiftshader_icd.json')}
errors=[];rows=[]; fixture="""async()=>{const s=startScene('ampoule',null,480,500),o=s.items[0];Object.assign(o,{color:'#a6d8c6',glass:true,refraction:49,ior:151,reflect:100,density:100,through:100,wallScale:100,baseScale:100,glassBlur:0,gloss:94,cap:'#334651',ink:4,logo:'O',caption:'',art:false,roll:0,pitch:0,yaw:0});
Object.assign(s,{ground:'#a2aab0',bg:6,angle:0,elev:4,focusY:1.6,zoom:1.05,fov:32,px:0,py:0,floating:true,look:'atelier',mode:'studio'});
const grid=surface(680,660);grid.fillStyle='#e3daaf';grid.fillRect(0,0,680,660);
for(let i=0;i<680;i+=100){grid.fillStyle='#273544';grid.fillRect(i,0,19,660)}
for(let i=0;i<660;i+=100){grid.fillStyle='#273544';grid.fillRect(0,i,680,10)}
grid.fillStyle='#3366bd';grid.fillRect(274,0,28,660);grid.fillStyle='#c64222';grid.fillRect(0,309,680,25);uploads.set('optical-target-grid',await createImageBitmap(grid.canvas));
const p=blankItem('posterA2','optical-target-grid');Object.assign(p,{color:'#ede4d5',glass:false,gloss:0,metal:0,x:0,z:-2.8,y:-2,scale:3,height:2,roll:0,yaw:0,pitch:0});Object.assign(p.layers.logo,{x:0,y:576,sx:5,sy:5});s.items.push(p);beginProject(s);setRT('');viewQuality='eco';run('tab:material');draw(false,false)}"""
with sync_playwright() as pw,tempfile.TemporaryDirectory(prefix='mogup-optic-proof-') as profile:
 for visit in [0,1]:
  c=pw.chromium.launch_persistent_context(profile,executable_path=str(exe),headless=True,env=env,args=['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage'],viewport={'width':1100,'height':860},user_agent='Mozilla/5.0 Chrome/131.0.0.0 Electron/33.0.0')
  c.route('**/*',lambda r:r.continue_() if r.request.url.startswith(url) else r.abort());p=c.pages[0];p.on('pageerror',lambda e:errors.append(str(e)));p.goto(url,wait_until='commit');p.wait_for_function('window.studioStarted',timeout=150000)
  if visit:
   assert p.evaluate("projects.flatMap(p=>p.frames).flatMap(f=>f.s.items).some(o=>o.glass&&o.glassBlur===66&&o.glassScatter===22&&o.ior===151&&o.color==='#a6d8c6'&&['O','M'].includes(o.logo))");c.close();break
  p.evaluate(fixture)
  if os.getenv("MOGUP_GLASS_LOOK")=="studio":p.evaluate((root/"qa/optics/product-light.js").read_text())
  def snap(name):
   a=p.evaluate("""()=>{draw(false,false);const o=cur.s.items[0];return [photo.toDataURL(),{color:o.color,logo:o.logo,blur:o.glassBlur,scatter:o.glassScatter,rough:o.gloss,wall:o.wallScale,ior:o.ior,mode:rtMode,tracing:models[0].gpu.tracing}]}""")
   assert a[1]['mode']=='' and not a[1]['tracing'];(out/(name+'.png')).write_bytes(base64.b64decode(a[0].split(',')[1]));rows.append([name,a[1]]);print(name,flush=True)
  for angle in [0,20]:
   p.evaluate('n=>{cur.s.angle=n;draw(false,false)}',angle)
   for k in ['clear','acid']:
    p.locator('[data-do="studioGlass:'+k+'"]').last.click(timeout=35000);snap(k+'-'+str(angle))
  if os.getenv('MOGUP_GLASS_GATE'):
   def state():return p.evaluate("(()=>{const o=current();return [o.glassScatter??null,o.glassBlur??null,o.logo,o.color]})()")
   proof=state();p.evaluate("run('undo')");assert state()[:2]==[0,0];p.evaluate("run('redo')");assert state()==proof
   p.evaluate("run('resetMat')");assert state()[0] is None;p.evaluate("run('undo')");assert state()==proof
   p.evaluate("exportShot()");p.click('[data-export=png]')
   with p.expect_download(timeout=100000) as d:p.click('[data-export=start]')
   target=out/'studio-export.png';d.value.save_as(target);assert target.read_bytes().startswith(b'\x89PNG');p.click('#exportDone')
   assert p.request.get(url+'qa/optics/product-light.js').status==404
  p.evaluate('markDirty();saveStudio()');p.wait_for_function('!dirty&&!writing',timeout=45000);c.close()
assert not errors,errors;(out/'receipt.json').write_text(json.dumps({'rows':rows,'errors':errors,'cleanProductionRestart':True},indent=2));s.terminate();s.wait(timeout=8)
