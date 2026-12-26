"""Bake product-rendered samples once. No external requests or dynamic thumbnail canvases."""
from pathlib import Path
import os,base64,json,sys,subprocess,shutil,threading
from playwright.sync_api import sync_playwright
from PIL import Image,ImageDraw
from io import BytesIO
root=Path(__file__).resolve().parents[2];out=Path(sys.argv[1]);out.mkdir(parents=True,exist_ok=True)
server=subprocess.Popen(['node','--input-type=module','-e',"import {studioServer} from './server.mjs';const s=studioServer({},()=>{throw Error('offline')},null,null,[]);s.listen(0,'127.0.0.1',()=>console.log(s.address().port))"],cwd=root,stdout=subprocess.PIPE,text=True)
url=f'http://127.0.0.1:{int(server.stdout.readline())}/'
try:
 with sync_playwright() as pw:
  b=pw.chromium.launch(executable_path=os.environ.get('MOGUP_CHROMIUM') or shutil.which('chromium'),args=['--no-sandbox','--disable-dev-shm-usage','--disable-gpu-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader']);p=b.new_page(viewport={'width':860,'height':640})
  p.route('**/*',lambda r:r.continue_() if r.request.url.startswith(url) else r.abort());p.goto(url);p.wait_for_function('window.studioStarted',timeout=180000)
  js=(root/'pilot/material-swatches/bake.py').read_text().split('shape="""',1)[1].split('"""',1)[0]
  p.evaluate('buildObject=('+p.evaluate('buildObject.toString()').replace('function buildObject(kind) {','function buildObject(kind) {'+js)+')')
  # Fabric uses the existing documented folded calibration swatch with rest-coordinate cloth UVs.
  cloth=(root/'pilot/cloth/proof.py').read_text().split('p.evaluate("""()=>{',1)[1].split(';}""")',1)[0]
  p.evaluate('()=>{'+cloth+';}')
  p.evaluate("globalThis.MOGUP_TEXTILE_PILE_LAB=false;viewQuality='high'")
  sample=(root/'pilot/material-swatches/bake.py').read_text().split('value=ev("""',1)[1].split('""",id)',1)[0]
  sample=sample.replace("if(id.includes('.'))", "if(id.startsWith('optic.')){if(!tryExtendedFinish(o,'opticFinish',id.slice(6)))throw Error(id);o.color='#d3f1e7'}else if(id.includes('.'))").replace("if(id==='glass'){const bg", "if(id.startsWith('optic.')||id==='glass'){const bg")
  keys=['shell.resin','optic.clear','optic.acid','optic.cells']
  for id in keys:
   if (out/('swatch-'+id+'-v2.webp')).exists():continue
   value=p.evaluate(sample,id);im=Image.open(BytesIO(base64.b64decode(value['png'].split(',')[1]))).convert('RGB');im.save(out/(id+'.png'));im.resize((144,144),Image.Resampling.LANCZOS).save(out/('swatch-'+id+'-v2.webp'),quality=94,method=6);assert value['src']['actual'];print(id,flush=True)
  for id in p.evaluate('textileReadyIds'):
   if os.environ.get('MOGUP_IDS') and id not in os.environ['MOGUP_IDS'].split(','):continue
   for frame in ['hero','macro']:
    a=p.evaluate("j=>clothCapture(j)",dict(id=id,frame=frame,angle=12 if frame=='hero' else 0,w=640,h=462,colour='#798e7e'))
    assert a['active'] and a['bound'] and not a['draft'],{j:v for j,v in a.items() if j!='png'}
    im=Image.open(BytesIO(base64.b64decode(a['png'].split(',')[1]))).convert('RGB');im.save(out/(id+'-'+frame+'.jpg'),quality=94)
   print(id,flush=True)
finally:server.terminate()
