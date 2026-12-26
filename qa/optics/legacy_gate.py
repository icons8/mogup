"""Compare unchanged logo/albedo/relief rendering in two real production servers (baseline and candidate)."""
import argparse,os,tempfile,base64,subprocess,atexit,hashlib,json
from pathlib import Path
from playwright.sync_api import sync_playwright
from PIL import Image,ImageChops
import io
a=argparse.ArgumentParser();a.add_argument('old',type=Path);a.add_argument('new',type=Path);a.add_argument('chromium',type=Path);a.add_argument('out',type=Path);a=a.parse_args()
exe=a.chromium.resolve();a.out.mkdir(exist_ok=True)
configs=[('boxTuck',0),('boxTuck',34),('ampoule',0)]
saved={};report={}
with sync_playwright() as w:
 for key,root in [('old',a.old),('new',a.new)]:
  s=subprocess.Popen(['node','--input-type=module','-e',"import {studioServer} from './server.mjs';let s=studioServer({},()=>{throw Error('blocked')},null,null,[]);s.listen(0,'127.0.0.1',()=>console.log(s.address().port));"],cwd=root,stdout=subprocess.PIPE,text=True);atexit.register(s.terminate);url='http://127.0.0.1:'+s.stdout.readline().strip()+'/'
  with tempfile.TemporaryDirectory() as pr:
   c=w.chromium.launch_persistent_context(pr,executable_path=str(exe),headless=True,env={**os.environ,'LD_LIBRARY_PATH':str(exe.parent),'VK_ICD_FILENAMES':str(exe.parent/'vk_swiftshader_icd.json')},args=['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage'],viewport={'width':1000,'height':780})
   c.route('**/*',lambda r:r.continue_() if r.request.url.startswith(url) else r.abort());p=c.pages[0];p.goto(url,wait_until='commit');p.wait_for_function('window.studioStarted',timeout=120000)
   for kind,angle in configs:
    data=p.evaluate("""([k,a])=>{const s=startScene(k,null,440,440),o=s.items[0];Object.assign(o,{art:false,logo:'FORM',caption:'STUDIO',color:'#708a78'});Object.assign(s,{angle:a,look:'atelier',elev:12,mode:'studio'});beginProject(s);setRT('');viewQuality='eco';draw(false,false);return [photo.toDataURL(),print(o,false).canvas.toDataURL()]}""",[kind,angle])
    for what,d in zip(['image','artwork'],data):
     n=f'{kind}-{angle}-{what}';im=Image.open(io.BytesIO(base64.b64decode(d.split(',')[1]))).convert('RGBA')
     if key=='old':saved[n]=im
     else:
      assert im.size==saved[n].size
      maxima=[v[1] for v in ImageChops.difference(im,saved[n]).getextrema()];report[n]=maxima;assert max(maxima)==0,(n,maxima)
    print(key,kind,angle,flush=True)
   c.close()
  s.terminate();s.wait()
(a.out/'legacy.json').write_text(json.dumps(report,indent=2))
