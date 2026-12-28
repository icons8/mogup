import base64,os,json,sys,tempfile,subprocess,atexit
from pathlib import Path
from playwright.sync_api import sync_playwright
qa=Path(__file__).resolve().parent;root=qa.parents[2];exe=Path(sys.argv[2]).resolve();out=Path(sys.argv[1]).resolve();out.mkdir(exist_ok=True)
s=subprocess.Popen(['node','--input-type=module','-e',"import {studioServer} from './server.mjs';const s=studioServer({},()=>{throw Error('outgoing request blocked')},null,null,[]);s.listen(0,'127.0.0.1',()=>console.log(s.address().port));"],cwd=root,stdout=subprocess.PIPE,text=True);atexit.register(s.terminate);url='http://127.0.0.1:'+s.stdout.readline().strip()+'/'
env={**os.environ,'LD_LIBRARY_PATH':str(exe.parent)+':'+os.environ.get('LD_LIBRARY_PATH',''),'VK_ICD_FILENAMES':str(exe.parent/'vk_swiftshader_icd.json')};errors=[];rows=[]
with sync_playwright() as pw:
 c=pw.chromium.launch(executable_path=str(exe),headless=True,env=env,args=['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage'])
 p=c.new_page(viewport={'width':1050,'height':820},user_agent='Mozilla/5.0 Chrome/131.0.0.0 Electron/33.0.0');p.on('pageerror',lambda e:errors.append(str(e)))
 def route(r):
  if not r.request.url.startswith(url):return r.abort()
  if r.request.url.split('?')[0].endswith('/renderer.js'):
   src=(root/'src/renderer.js').read_text();needle='if (!reflectionPass) return frame()';assert src.count(needle)==1;return r.fulfill(content_type='text/javascript',body=src.replace(needle,(qa/'hookup.js').read_text()+'\n'+needle))
  return r.continue_()
 p.route('**/*',route);p.goto(url,wait_until='commit');p.wait_for_function('window.studioStarted',timeout=150000)
 p.add_script_tag(content=(qa/'shape.js').read_text());p.evaluate('d=>window.__starData=d',base64.b64encode((qa/'star.filamat').read_bytes()).decode())
 p.evaluate("""()=>{const id='starPolyTest';products[id]={...products.cup,id,name:'Optical sample',material:'plastic',shape:'probe',size:[88,88,18],color:'#3866ed'};const old=buildObject;buildObject=function(k){return k===id?starBody():old(k)};const s=startScene('cup',null,450,450),o=s.items[0];Object.assign(o,{kind:id,color:'#3866ed',glass:false,art:false,logo:'',caption:'',metal:0,gloss:69,x:0,y:0,z:0,yaw:0,pitch:0,roll:0,scale:1,height:1});Object.assign(s,{angle:4,elev:3,zoom:1.23,focusY:1.68,mode:'studio',look:'atelier',ground:'#d6dfe8',floating:true,power:18,iblPower:12,lightCard:0,bounce:0,px:0,py:0});beginProject(s);setRT('');viewQuality='eco';draw(false,false)}""")
 for light,pos,lum in [('back',[.83,2.32,-.55],2900000),('side',[-1.68,2.09,.22],450000),('reverse',[-.86,.97,-.55],2900000),('off',[.84,2.13,-.68],0)]:
  for k,amount,reach in [('opaque',0,3.4),('polymer',.74,11.7),('dense',.74,3.6)]:
   q=dict(hex='#3866ed',amount=amount,reach=reach,wall=18.,position=pos,energy=lum)
   data,info=p.evaluate("""([q,light])=>{globalThis.__starCase=q;cur.s.power=light==='off'?0:65;cur.s.iblPower=light==='off'?0:63;draw(false,false);return [photo.toDataURL(),{selected:current().kind,realTime:models[0].gpu.tracing,shaderBound:!!window.__ssgpu?.mat,viewport:[photo.width,photo.height]}]}""",[q,light]);assert info['shaderBound'] and not info['realTime'];name=k+'-'+light;(out/(name+'.png')).write_bytes(base64.b64decode(data.split(',')[1]));rows.append([name,q,info]);print(name,flush=True)
 c.close()
assert not errors,errors;(out/'receipt.json').write_text(json.dumps(rows,indent=2))
