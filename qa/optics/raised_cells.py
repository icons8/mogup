"""Local Mogup production editor; no network/backend. Grid is an actual editor object, not a painted test result."""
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
  c.route('**/*',lambda r:r.continue_() if r.request.url.startswith(url) else r.abort());p=c.pages[0];p.on('pageerror',lambda e:errors.append(str(e)));p.goto(url,wait_until='commit');p.wait_for_function('window.studioStarted',timeout=150000)
  if visit:
   assert p.evaluate("projects.flatMap(p=>p.frames).flatMap(f=>f.s.items).some(o=>o.bubbleRelief&&o.bubbleSize===12&&o.bubbleDepth===55&&o.logo==='F'&&o.color==='#4b899c')");c.close();break
  p.evaluate("""()=>{let s=startScene('ampoule',null,550,580),o=s.items[0];Object.assign(o,{glass:false,gloss:77,color:'#4b899c',logo:'F',ink:1,art:false,caption:'SURFACE',normalMap:0,bump:0});Object.assign(s,{ground:'#d7d4ca',look:'atelier',angle:18,elev:8,zoom:1.18,mode:'studio'});beginProject(s);setRT('');run('tab:material');viewQuality='eco';draw(false,false)}""")
  def snap(name):
   img,h,m=p.evaluate("""()=>{draw(false,false);let o=current(),a=models[0].gpu.atlas;return [photo.toDataURL(),print(o,false).canvas.toDataURL(),[o.bubbleRelief||false,o.bubbleSize??7,o.bubbleDepth??55,!!a?.reliefUnit,models[0].gpu.tracing]]}""")
   assert not m[4];data=base64.b64decode(img.split(',')[1]);(out/(name+'.png')).write_bytes(data);rows.append([name,m]);print(name,flush=True);return h,data
  def same_unmapped(pair):
   import io,numpy as np
   from PIL import Image
   ink,b=pair;assert ink==baseline and not rows[-1][1][3]
   x=np.asarray(Image.open(io.BytesIO(off)),dtype=float);y=np.asarray(Image.open(io.BytesIO(b)),dtype=float);d=np.abs(x-y);assert os.getenv('MOGUP_RELIEF_AB') or (d.mean()<.16 and d.max()<=3),(d.max(),d.mean())
  baseline,off=snap('smooth');p.locator('details.mapAdjust summary').filter(has_text='Texture').first.click();p.click('[data-do=bubbleRelief]');snap('7mm')
  def control(key,v):
   p.evaluate("""([k,n])=>{const t=document.querySelector('[data-bind="'+k+'"]');if(!t)throw Error('slider not found: '+k);t.value=n;t.dispatchEvent(new Event('input',{bubbles:true}));t.dispatchEvent(new Event('change',{bubbles:true}))}""",[key,v])
  if os.getenv('MOGUP_RELIEF_AB'):
   p.evaluate("Object.assign(cur.s,{look:'atelier',angle:0,elev:3,direction:0,probeBlur:10,ground:'#b9bfc0',rimPower:0});redraw()")
   for strength in [-75,0,75]:
    control('bubbleDepth',strength);snap('signed-'+str(strength))
   control('bubbleDepth',55)
  for pitch in [3,12]:
   control('bubbleSize',pitch);ink,_=snap(str(pitch)+'mm');assert ink==baseline
  control('bubbleDepth',0);same_unmapped(snap('depth-zero'))
  control('bubbleDepth',55);p.evaluate("run('bubbleRelief')");same_unmapped(snap('off-again'))
  p.evaluate("run('undo')");snap('recovered');p.evaluate('markDirty();saveStudio()');p.wait_for_function('!dirty&&!writing',timeout=50000);c.close()
assert not errors,errors;(out/'receipt.json').write_text(json.dumps(rows));s.terminate();s.wait(timeout=8)
