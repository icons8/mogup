"""Bake product-rendered samples once. No external requests or dynamic thumbnail canvases.

python bake-catalog.py <out> [id ...]   without ids it bakes every sample listed below
MOGUP_CHROMIUM  path to Chrome or Chromium
MOGUP_ANGLE     ANGLE backend: swiftshader (default), or d3d11, metal, gl for a real GPU
"""
from pathlib import Path
import os,base64,sys,subprocess,shutil
from playwright.sync_api import sync_playwright
from PIL import Image,ImageDraw
from io import BytesIO
root=Path(__file__).resolve().parents[2];out=Path(sys.argv[1]);out.mkdir(parents=True,exist_ok=True);only=set(sys.argv[2:])
text=lambda name:(root/name).read_text(encoding='utf8')
wanted=lambda id:not only or id in only
image=lambda url:Image.open(BytesIO(base64.b64decode(url.split(',')[1]))).convert('RGB')
small=lambda im:im.resize((144,144),Image.Resampling.LANCZOS)
def lens(tile,crop,size,edge=2,radius=7,border='#eef1f0'):
 """Put a magnified crop of the same material into the lower right corner."""
 at=143-size;ImageDraw.Draw(tile).rounded_rectangle((at-edge,at-edge,143,143),radius=radius+2,fill=border)
 mask=Image.new('L',(size,size),0);ImageDraw.Draw(mask).rounded_rectangle((0,0,size-1,size-1),radius=radius,fill=255)
 tile.paste(crop.resize((size,size),Image.Resampling.LANCZOS),(at,at),mask)
def save(tile,id):
 tile.save(out/f'swatch-{id}-v2.webp',quality=94,method=6);print(id,flush=True)
# Fabrics keep their own reference colours; paper is the warm white of unprinted stock.
earth=['knit','pique','sportMesh'];pile=['stretch','plush','velour']
server=subprocess.Popen(['node','--input-type=module','-e',"import {studioServer} from './server.mjs';const s=studioServer({},()=>{throw Error('offline')},null,null,[]);s.listen(0,'127.0.0.1',()=>console.log(s.address().port))"],cwd=root,stdout=subprocess.PIPE,text=True)
url=f'http://127.0.0.1:{int(server.stdout.readline())}/'
try:
 with sync_playwright() as pw:
  angle=os.environ.get('MOGUP_ANGLE','swiftshader')
  b=pw.chromium.launch(executable_path=os.environ.get('MOGUP_CHROMIUM') or shutil.which('chromium'),args=['--no-sandbox','--use-angle='+angle,'--ignore-gpu-blocklist']+(['--enable-unsafe-swiftshader'] if angle=='swiftshader' else []));p=b.new_page()
  errors=[];p.on('pageerror',lambda e:errors.append(str(e)))
  p.route('**/*',lambda r:r.continue_() if r.request.url.startswith((url,'blob:','data:')) else r.abort());p.goto(url);p.wait_for_function('window.studioStarted',timeout=180000)
  p.evaluate('globalThis.MOGUP_TEXTILE_PILE_LAB=false;loadCatalogPack()')
  # Paper is baked on the stock models, before the calibration shape replaces the can.
  for id in ['paperSatin','paperSilk','paperCoated']:
   if not wanted('paper.'+id):continue
   a=p.evaluate("""id=>{const s=startScene('sheetA4',null,576,576),o=s.items[0];Object.assign(o,{yaw:0,pitch:0,roll:0,metal:0,gloss:12,bendX:80});
   if(!selectPaperFinish(o,id))throw Error(id);applyLightPreset(s,'gallery');Object.assign(s,{ground:'#8f98a1',bg:6,mode:'studio',angle:25,elev:16,direction:75,power:200,iblPower:200,zoom:1.22,px:0,py:0});
   const can=document.createElement('canvas');paint(s,can,576,false,false,false,false,true);return can.toDataURL()}""",id)
   save(small(image(a)),'paper.'+id)
  if wanted('paper.fine20'):
   a=p.evaluate("""()=>[[.9,200],[3.2,100]].map(([zoom,light])=>{const s=startScene('card90',null,576,576),o=s.items[0];
   if(!selectPaperFinish(o,'fine20'))throw Error('fine20');applyLightPreset(s,'gallery');Object.assign(s,{ground:'#8f98a1',bg:6,mode:'studio',power:light,iblPower:light,zoom,px:0,py:0});
   const can=document.createElement('canvas');paint(s,can,576,false,false,false,false,true);return can.toDataURL()})""")
   tile=small(image(a[0]));lens(tile,image(a[1]).crop((235,235,341,341)),53);save(tile,'paper.fine20')
  js=text('pilot/material-swatches/bake.py').split('shape="""',1)[1].split('"""',1)[0]
  p.evaluate('buildObject=('+p.evaluate('buildObject.toString()').replace('function buildObject(kind) {','function buildObject(kind) {'+js)+')')
  # Fabric uses the existing documented folded calibration swatch with rest-coordinate cloth UVs.
  cloth=text('pilot/cloth/proof.py').split('p.evaluate("""()=>{',1)[1].split(';}""")',1)[0]
  p.evaluate('()=>{'+cloth+';}')
  for k in p.evaluate('Object.keys(finishCatalog)')+['shell.resin']:
   id=k if '.' in k else 'stock.'+k
   if not wanted(id):continue
   a=p.evaluate("""id=>{const s=startScene('can',null,288,288),o=s.items[0],shell=id.includes('.');for(const k of extraKeys(o)){delete o.layers[k];delete o[k]}
   Object.assign(o,{color:shell?'#46b69f':finishCatalog[id].swatch,art:false,logo:null,caption:'',glass:false});if(shell)Object.assign(o,{cap:'#ffffff',pitch:0,roll:0,yaw:0,scale:1,height:1,x:0,y:0,z:0,backLabel:null});
   if(!(shell?selectShellFinish(o,id):setCatalog(o,id)))throw Error(id);
   Object.assign(s,{angle:22,elev:10,focusY:1.48,zoom:1.44,px:0,py:0,bg:6,ground:'#edf0ef',floating:false});applyLightPreset(s,'gallery');const can=document.createElement('canvas');paint(s,can,288,false,false,false,false,true);
   if(!shell&&!models[0]?.gpu?.stock)throw Error('stock shader missing');return can.toDataURL()}""",k)
   src=image(a);tile=small(src)
   # Cropped from this same 288px Filament frame, not a texture image or a second renderer.
   if k in ['steel','turned','brushed','zinc','leaf','ocean','soft']:lens(tile,src.crop((88,66,146,124)),61)
   save(tile,id)
  for k in p.evaluate('textileReadyIds'):
   if not wanted('cloth.'+k):continue
   colour='#a78772' if k in earth else '#79968f'
   a=p.evaluate("([id,colour])=>clothCapture({id,frame:'fold',angle:25,colour,w:288,h:288})",[k,colour]);assert a['active'] and a['bound'],a.keys()
   tile=small(image(a['png']))
   w,h=(640,462) if k in pile else (720,720)
   d=p.evaluate("([id,colour,w,h])=>clothCapture({id,frame:'macro',angle:0,colour,w,h})",[k,'#798e7e' if k in pile else '#b39988' if k in earth else colour,w,h]);assert d['active'] and d['bound'],d.keys()
   macro=image(d['png'])
   if k in pile:lens(tile,macro.crop((278,189,362,273)),74,3,7,'#f0f1ea')
   else:lens(tile,macro.crop((322,322,398,398)),64,2,6)
   save(tile,'cloth.'+k)
  if wanted('polymer.scatter'):
   # A solid six-lobed body shows the depth of the resin better than a flat keyring. The shader and the recipe are the shipped ones.
   p.add_script_tag(content=text('qa/polymer/star/shape.js'))
   a=p.evaluate("""()=>{const id='starPolyTest',build=buildObject,allow=canUsePolymer;products[id]={...products.cup,id,name:'Optical sample',material:'plastic',shape:'probe',size:[88,88,18],color:'#3866ed'};
   buildObject=kind=>kind===id?starBody():build(kind);canUsePolymer=o=>o?.kind===id||allow(o);
   const s=startScene('cup',null,450,450),o=s.items[0];for(const k of extraKeys(o)){delete o.layers[k];delete o[k]}
   Object.assign(o,{kind:id,color:'#3866ed',glass:false,art:false,logo:'',caption:'',metal:0,gloss:69,x:0,y:0,z:0,yaw:0,pitch:0,roll:0,scale:1,height:1});if(!choosePolymer(o))throw Error('polymer');
   Object.assign(s,{angle:4,elev:3,zoom:1.34,focusY:1.68,mode:'studio',look:'atelier',ground:'#d6dfe8',floating:true,power:65,iblPower:63,lightCard:0,bounce:0,px:0,py:0});
   const can=document.createElement('canvas');paint(s,can,450,false,false,false,false,true);if(!models[0]?.gpu?.polymer)throw Error('polymer shader missing');return can.toDataURL()}""")
   save(small(image(a)),'polymer.scatter')
  assert not errors,errors
finally:server.terminate()
