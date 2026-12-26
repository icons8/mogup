from pathlib import Path as P
import sys,subprocess,tempfile,json,base64,os
from playwright.sync_api import sync_playwright
from PIL import Image
r=P(__file__).resolve().parents[2];out=P(os.environ['PROOF']);out.mkdir(exist_ok=True)
source=P(__file__).with_name('notebook-scene.json')
s0=json.loads(source.read_text())
host=subprocess.Popen(['node','--input-type=module','-e',"import{studioServer}from './server.mjs';const s=studioServer({});s.listen(0,'127.0.0.1',()=>console.log('http://127.0.0.1:'+s.address().port+'/'))"],cwd=r,stdout=subprocess.PIPE,text=True)
try:
 url=host.stdout.readline().strip();assert url.startswith('http:')
 with sync_playwright() as pw:
  b=pw.chromium.launch(executable_path=os.environ['CHROME'],args=['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'],headless=True);p=b.new_page(viewport={'width':900,'height':680},user_agent='Mozilla/5.0 Chrome/156.0.0.0 Electron/45.8.2');errors=[];p.on('pageerror',lambda e:(errors.append(str(e)),print('error',e,flush=True)));p.on('console',lambda m:print(m.type,m.text[:220],flush=True) if m.type=='error' else None);p.set_default_timeout(120000);p.goto(url);p.wait_for_function('async()=>await window.studioStarted===true');print('ready',flush=True)
  for k in sys.argv[1:] or ['noteWire','boxTuck','card90']:
   p.evaluate('([k,s])=>{setRT("");viewQuality="eco";window.S=k==="noteWire"?s:startScene(k); if(k==="card90"){S.items[0].pitch=35};Object.assign(S,{mode:"studio",w:720,h:540,floating:false,ground:"#c9c9c8",bg:6});window.target=S.items.find(o=>o.kind===k); beginProject(S)}',[k,s0])
   for style in ['A','F']:
    p.evaluate('flag=>{if(flag)tryExtendedFinish(target,"paperFinish","fine20");else clearPaperFinish(target);}',style=='F')
    for name,zoom in [('whole',1.1),('close',3.2)]:
     metrics=p.evaluate("""([z,w])=>{S.zoom=z;const c=surface(w,w*.75);for(let i=0;i<2;i++)paint(S,c.canvas,w,false,false,false,false,true); const model=models.find(m=>m.item.kind===target.kind),o=model.item;const sd=finalScene(S,w,12,false),q=sd.items[S.items.indexOf(target)],gl=render.canvas.getContext('webgl2');return {png:c.canvas.toDataURL().split(',')[1],s:sd,model:!!model.gpu.fine,cover:q.surfaces.map((x,i)=>x?.finePaperUnit?i:null).filter(x=>x!==null),inkScale:model.gpu.inkScale,physical:q.meshes.filter(m=>m.fineUV).length,device:gl.getParameter(gl.RENDERER)}}""",[zoom,720])
     name=f'{k}-{style}-{name}';(out/(name+'.png')).write_bytes(base64.b64decode(metrics.pop('png')));s=metrics.pop('s');(out/name).mkdir(exist_ok=True);s['width']=480;s['height']=360;s['devicePolicy']='cpu';s['singlePass']=True;(out/name/'shot.json').write_text(json.dumps(s,separators=(',',':')));print(name,metrics,flush=True)
     assert (style=='A')==(not metrics['model']);assert (style=='F')==bool(metrics['cover'])
     (out/(name+'.json')).write_text(json.dumps(metrics))
  assert not errors,errors
finally:host.terminate();host.wait()
