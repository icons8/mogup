"""Local Mogup production editor; no network/backend. A QA-only movable point light is injected; the material/shader/UI are actually shipped by the local candidate server."""
import sys,os,tempfile,threading,subprocess,atexit,json,base64
from pathlib import Path
from playwright.sync_api import sync_playwright
out=Path(sys.argv[1]);out.mkdir(parents=True,exist_ok=True)
exe=Path(sys.argv[2]).resolve();root=Path(__file__).resolve().parents[2]
s=subprocess.Popen(['node','--input-type=module','-e',"import {studioServer} from './server.mjs';const s=studioServer({},()=>{throw Error('outgoing request blocked')},null,null,[]);s.listen(0,'127.0.0.1',()=>console.log(s.address().port));"],cwd=root,stdout=subprocess.PIPE,text=True);atexit.register(s.terminate);url='http://127.0.0.1:'+s.stdout.readline().strip()+'/'
env={**os.environ,'LD_LIBRARY_PATH':str(exe.parent)+':'+os.environ.get('LD_LIBRARY_PATH',''),'VK_ICD_FILENAMES':str(exe.parent/'vk_swiftshader_icd.json')}
errors=[];rows=[]
with sync_playwright() as pw,tempfile.TemporaryDirectory(prefix='mogup-optic-proof-') as profile:
 for visit in [0,1]:
  c=pw.chromium.launch_persistent_context(profile,executable_path=str(exe),headless=True,env=env,args=['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage'],viewport={'width':1100,'height':860},user_agent='Mozilla/5.0 Chrome/131.0.0.0 Electron/33.0.0')
  def route(r):
   if not r.request.url.startswith(url):return r.abort()
   if r.request.url.split('?')[0].endswith('/renderer.js'):
    source=(root/'renderer.js').read_text();marker='if (!reflectionPass) return frame()';assert source.count(marker)==1
    lamp="""if(globalThis.__proofLamp){const q=globalThis.__proofLamp,z=window.__polyLamp||={};if(!z.li){z.e=entities.create();F.LightManager.Builder(F.LightManager$Type.POINT).color([1,1,1]).falloff(5).build(engine,z.e);scene.addEntity(z.e);z.li=lights.getInstance(z.e)}lights.setIntensity(z.li,q[3]);lights.setPosition(z.li,q.slice(0,3));}"""
    return r.fulfill(content_type='text/javascript',body=source.replace(marker,lamp+'\n'+marker))
   return r.continue_()
  c.route('**/*',route);p=c.pages[0];p.on('pageerror',lambda e:errors.append(str(e)));p.goto(url,wait_until='commit');p.wait_for_function('window.studioStarted',timeout=150000)
  if visit:
   assert p.evaluate("projects.flatMap(p=>p.frames).flatMap(f=>f.s.items).some(o=>o.polymerId==='polymer.scatter' && o.polyTransmit===44&&o.polyScatter===74&&o.logo==='F'&&o.color==='#3866ed')");c.close();break
  p.evaluate("""()=>{let s=startScene('keyHeart',null,460,520),o=s.items[0];Object.assign(o,{glass:false,gloss:75,color:'#3866ed',logo:'F',ink:4,art:false,caption:'',normalMap:0,bump:0,yaw:0,pitch:0,roll:0});Object.assign(s,{ground:'#aab8c2',look:'gallery',angle:8,elev:5,direction:128,power:76,iblPower:54,zoom:1.2,mode:'studio',floating:true});beginProject(s);setRT('');run('tab:material');viewQuality='eco';draw(false,false)}""")
  def snap(name):
   image,art,m=p.evaluate("""()=>{draw(false,false);let o=current();return [photo.toDataURL(),print(o,false,null,0,null,true).canvas.toDataURL(),{polymer:activePolymer(o),gpu:models[0].gpu.polymer,scatter:o.polyScatter,reach:o.polyTransmit,rough:o.polyRough,warning:cyclesMaterialFallbacks([cur.s]),trace:models[0].gpu.tracing,colour:o.color,logo:o.logo}]}""");assert m['colour']=='#3866ed' and m['logo']=='F';(out/(name+'.png')).write_bytes(base64.b64decode(image.split(',')[1]));rows.append([name,m]);print(name,m,flush=True);return art,m
  art,normal=snap('old');assert not normal['gpu'];p.locator('[data-do="polymer:scatter"]').click();art2,m=snap('polymer');assert m['gpu'] and art==art2 and m['rough']==30 and 'polymer-scatter:studio-only' in m['warning']
  def control(key,v):
   p.evaluate("""([k,n])=>{const t=document.querySelector('[data-bind="'+k+'"]');if(!t)throw Error('no '+k);t.value=n;t.dispatchEvent(new Event('input',{bubbles:true}));t.dispatchEvent(new Event('change',{bubbles:true}))}""",[key,v])
  control('polyScatter',0);assert snap('no-scatter')[1]['scatter']==0;control('polyScatter',74);control('polyTransmit',8);assert snap('dense')[1]['reach']==8;control('polyTransmit',44)
  for where,lamp in [('right',[.72,1.40,-.35,830000]),('left',[-.75,1.05,-.40,830000])]:
   p.evaluate("q=>{globalThis.__proofLamp=q;cur.s.power=45;cur.s.iblPower=35;draw(false,false)}",lamp)
   control('polyScatter',0);snap('opaque-'+where);control('polyScatter',74);snap('resin-'+where)
  p.evaluate("globalThis.__proofLamp=[0,0,0,0]")
  p.evaluate("cur.s.angle=-20;cur.s.direction=-75;redraw()");snap('turn');p.evaluate("run('resetMat')");assert not snap('restored-default')[1]['gpu'];p.evaluate("run('undo')");assert snap('recovered')[1]['gpu']
  p.evaluate("setRT('simple');draw(false,false)");a,v=snap('rt');assert v['trace'] and v['gpu'] and a==art
  p.evaluate("setRT('');markDirty();saveStudio()");p.wait_for_function('!dirty&&!writing',timeout=50000)
  assert p.request.get(url+'assets/polymer.js').status==200 and p.request.get(url+'qa/polymer/product.py').status==404
  c.close()
assert not errors,errors;(out/'receipt.json').write_text(json.dumps(rows,indent=2));s.terminate();s.wait(timeout=8)
