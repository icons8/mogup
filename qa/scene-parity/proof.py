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
cases=[('legacy',{}),('rim',{'floatingRim':True,'rimPower':80}),('gray0',{'colorView':'standard','color':'#767676','gloss':4}),('grayMinus',{'colorView':'standard','color':'#767676','gloss':4,'exposureEV':-1}),('grayPlus',{'colorView':'standard','color':'#767676','gloss':4,'exposureEV':1}),('white',{'colorView':'standard','color':'#e4e4e4','gloss':4}),('brand',{'colorView':'standard','color':'#2059c0','gloss':4})]
if '--holdout' in sys.argv:cases+= [(name,dict(colorView='standard',gloss=4,**params)) for name,params in [('grayOpposite',dict(color='#767676',angle=22)),('brandOpposite',dict(color='#2059c0',angle=22)),('grayYaw',dict(color='#767676',iblAngle=38)),('galleryLegacy',dict(color='#767676',look='gallery'))]]
if '--cards' in sys.argv:cases=[('base',{}),('secondary-left',{'sidePanel':True,'panelAzimuth':-70}),('secondary-right',{'sidePanel':True,'panelAzimuth':70}),('secondary-broad',{'sidePanel':True,'panelAzimuth':-70,'panelWidth':100}),('env-soft',{'worldContrast':35}),('env-hard',{'worldContrast':100}),('reset',{})]
if '--panels' in sys.argv:cases=[('reset',{}),('night',dict(nightLighting=True)),('nightRim',dict(nightLighting=True,edgePanel=True,edgePower=190,edgeAzimuth=-5)),('keyOnly',dict(iblPower=0,keyColor='#ffa080',keyHeight=8)),('violetWorld',dict(worldColor='#a790ed')),('contrast150',dict(worldContrast=150)),('twoCards',dict(sidePanel=True,panelShape='window',edgePanel=True,edgeColor='#a0beff',edgeWidth=8,edgeAzimuth=10)),('reset2',{})]
if '--objects' in sys.argv:cases=[('printed-base',dict(kind='boxTuck',color='#bf4970',logo='FORM',angle=-21,gloss=16,colorView='standard')),('printed-fill',dict(kind='boxTuck',color='#bf4970',logo='FORM',angle=-21,gloss=16,colorView='standard',sidePanel=True)),('silver-base',dict(kind='can',metal=90,color='#787c80',angle=29,gloss=73,colorView='standard')),('silver-edge',dict(kind='can',metal=90,color='#787c80',angle=29,gloss=73,colorView='standard',edgePanel=True,edgeWidth=12,edgeAzimuth=45,edgePower=130))]
if '--yaw' in sys.argv:cases=[(f'yaw{deg}-{side}',dict(iblAngle=deg,angle=20,**({'sidePanel':True,'panelAzimuth':-55} if side=='new' else {}))) for deg in [-55,0,55] for side in ['base','new']]
with ThreadPoolExecutor(max_workers=2) as pool:
 try:
  with sync_playwright()as pw,tempfile.TemporaryDirectory(prefix='mogup-world-test-',ignore_cleanup_errors=True)as profile:
   ctx=pw.chromium.launch_persistent_context(profile,executable_path=str(exe),headless=True,env={**os.environ,'LD_LIBRARY_PATH':str(exe.parent),'VK_ICD_FILENAMES':str(exe.parent/'vk_swiftshader_icd.json')},args=['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage'],viewport={'width':1060,'height':820},user_agent='Mozilla/5.0 Chrome/131.0.0.0 Electron/45.8.2')
   p=ctx.pages[0];p.on('pageerror',lambda er:errors.append(str(er)));p.route('**/*',lambda r:r.continue_() if r.request.url.startswith(url) else r.abort());p.goto(url);p.wait_for_function('window.studioStarted',timeout=100000)
   p.evaluate("""()=>{viewQuality='eco';const s=startScene('cup',null,320,240);Object.assign(s,{floating:true,mode:'studio',bg:6,ground:'#d8c3ad',angle:-14,elev:18,zoom:1.02,focusY:1.25,fov:31,px:0,py:0,look:'atelier',reflections:false,bounce:0,iblAngle:0});Object.assign(s.items[0],{color:'#2059c0',metal:0,gloss:70,art:false,caption:'',logo:'',roll:-12});beginProject(s);setRT('');window.__proof=JSON.parse(JSON.stringify(cur.s));redraw()}""")
   for name,params in cases:
    q=out/name;q.mkdir(exist_ok=True)
    p.evaluate("""obj=>{cur.s=structuredClone(__proof);for(const [k,v]of Object.entries(obj)){if(['kind','color','gloss','metal','logo'].includes(k))cur.s.items[0][k]=v;else cur.s[k]=v} redraw()}""",params)
    p.wait_for_function("""()=>{const c=surface(320,240);paint(cur.s,c.canvas,320,false,false,false);return [...c.getImageData(160,113,1,1).data].slice(0,3).some((v,i)=>Math.abs(v-[216,195,173][i])>20)}""",timeout=90000)
    snapshot=p.evaluate("""()=>{const c=surface(320,240);paint(cur.s,c.canvas,320,false,false,false);let png=c.canvas.toDataURL();let f=finalScene(cur.s,320,48);return {png,f,item:JSON.stringify(cur.s.items),tone:render.displayTone}}""")
    (q/'filament.png').write_bytes(base64.b64decode(snapshot['png'].split(',')[1]));f=snapshot['f']
    (q/'shot.json').write_text(json.dumps(dict(f,devicePolicy='cpu',samples=48,singlePass=True,denoise=False,flatPlate=True)))
    rows.append(dict(name=name,tone=snapshot['tone'],display=f['display'],color=curcol if (curcol:=params.get('color')) else '#2059c0',itemsHash=hashlib.sha256(snapshot['item'].encode()).hexdigest(),envHash=hashlib.sha256(f.get('environment','').encode()).hexdigest()))
    if '--render' in sys.argv:
     def render(dest):
      with open(dest/'cycles.log','w') as o:subprocess.run(['blender','-b','--factory-startup','-t','2','--python-exit-code','12','-P',str(root/'pilot/cycles.py'),'--',str(dest)],stdout=o,stderr=subprocess.STDOUT,check=True)
      assert '"engine": "CYCLES"' in (dest/'cycles.log').read_text() and (dest/'result.png').is_file()
     jobs.append(pool.submit(render,q))
   ctx.close()
 finally:host.terminate()
 for j in jobs:j.result()
assert not errors,errors
def median(path):
 a=np.asarray(Image.open(path).convert('RGB'));return np.median(a[99:131,153:177],axis=(0,1)).tolist()
for row in rows:
 q=out/row['name'];row['ordinaryRGB']=median(q/'filament.png')
 if (q/'result.png').is_file():row['cyclesRGB']=median(q/'result.png')
(out/'receipt.json').write_text(json.dumps(rows,indent=2));print([(r['name'],r['ordinaryRGB'],r.get('cyclesRGB')) for r in rows],flush=True)
if '--cards' not in sys.argv and '--panels' not in sys.argv and '--objects' not in sys.argv and '--yaw' not in sys.argv:
 e={r['name']:r for r in rows}
 for n in ['ordinaryRGB','cyclesRGB'] if '--render' in sys.argv else ['ordinaryRGB']:
  for i in range(3):assert e['grayMinus'][n][i]<e['gray0'][n][i]<e['grayPlus'][n][i],(n,i,e)
 assert e['gray0']['display']['cyclesView']=='Standard' and e['gray0']['tone']=='LINEAR' and e['grayPlus']['itemsHash']==e['grayMinus']['itemsHash']
