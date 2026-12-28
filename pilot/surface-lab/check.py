"""Run from checkout. Chromium renders only local production assets in an ephemeral profile."""
import base64, json, os, sys, threading, shutil
from pathlib import Path
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
ThreadingHTTPServer.request_queue_size=128   # the page asks for all its scripts at once; the usual 5 are refused on a busy computer
from playwright.sync_api import sync_playwright
from PIL import Image, ImageDraw, ImageFont
out=Path(sys.argv[1]);out.mkdir(exist_ok=True,parents=True)
class Handler(SimpleHTTPRequestHandler):
 def log_message(self,*a):pass
server=ThreadingHTTPServer(('127.0.0.1',0),Handler)
threading.Thread(target=server.serve_forever,daemon=True).start()
url=f'http://127.0.0.1:{server.server_port}/'
def started(p):
 # studioStarted is a promise: it is there long before the renderer, and says false when the renderer did not start.
 p.wait_for_function('window.studioStarted!==undefined',timeout=120000)
 assert p.evaluate('window.studioStarted'),'The 3D view did not start: '+p.evaluate("document.querySelector('#toast')?.textContent||''")
with sync_playwright() as pw:
 import subprocess,tempfile,time,socket,atexit
 holder=tempfile.TemporaryDirectory(prefix='press-proof-')
 with socket.socket() as sk:sk.bind(('127.0.0.1',0));port=sk.getsockname()[1]
 cmd=[str(Path(os.environ['MOGUP_ELECTRON']).resolve()),'--no-sandbox','--headless','--ozone-platform=headless','--disable-gpu-sandbox',f'--remote-debugging-port={port}',str(Path(__file__).with_name('offscreen.cjs').resolve())]
 proc=subprocess.Popen(cmd,env={**os.environ,'TEST_PROFILE':holder.name,'TEST_MARKER':'mogup-press-qa'},stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL);atexit.register(proc.terminate)
 for _ in range(40):
  try:b=pw.chromium.connect_over_cdp(f'http://127.0.0.1:{port}',timeout=1500);break
  except Exception:time.sleep(.4)
 else:raise RuntimeError('No isolated Electron')
 p=b.contexts[0].pages[0];p.wait_for_function("document.title==='mogup-press-qa'")
 p.set_viewport_size({'width':1220,'height':900})
 p.route('**/*',lambda r:r.continue_() if r.request.url.startswith(url) else r.abort())
 p.on('pageerror',lambda e: print('PAGE ERROR',e,flush=True))
 p.goto(url);started(p)
 p.evaluate("""()=>{viewQuality='eco';beginProject(startScene('box',null,640,640));window.probeScene=(kind,mode,stock,direction,zoom)=>{
 let s=shot('Print finish QA',kind,0,6,{w:640,h:640,floating:true,angle:kind==='box'?2:8,elev:6,zoom,look:'white',direction,power:180,iblPower:78,ground:'#eee9e2'}),o=s.items[0];
 Object.assign(o,{color:'#e7d6bd',art:false,logo:'FORM',caption:'',gloss:35,metal:0});
 Object.assign(o.layers.logo,{x:0,y:565,sx:.88,sy:.88});
 if(stock)o.stock={v:1,id:stock};
 if(mode!=='ink')o.layers.logo.press={v:1,depth:mode==='down'||mode==='rim'?-.44:.44,shoulder:.55,profile:mode==='rim'?'rim':'solid',fill:mode==='blind'||mode==='rim'?0:1};
 return s};
 window.paintProbe=(s)=>{let c=document.createElement('canvas');paint(s,c,640,false,false,false);return c.toDataURL()};
 }""")
 checks=p.evaluate("""()=>{let o=probeScene('box','blind',null,-70,1).items[0], f=o.layers.logo.press;
 let atlas=()=>pressMap(o,finishAtlas(o)).data, A=atlas();f.fill=1;let B=atlas(), same=A.every((v,i)=>v===B[i]);
 f.depth*=-1;let C=atlas(),sum=0,count=0;for(let i=0;i<A.length;i+=4)if(Math.abs(A[i]-128)>5){sum+=Math.abs(A[i]+C[i]-255);count++};
 f.fill=0;let plain=print(o,false).getImageData(0,0,512,512).data;
 let canv=print(o,false),img=canv.getImageData(0,0,canv.canvas.width,canv.canvas.height).data;let set=new Set();for(let i=0;i<img.length;i+=4)set.add((img[i]<<16)|(img[i+1]<<8)|img[i+2]);
 let other=structuredClone(o);other.caption='UNCHANGED';let D=pressMap(other,finishAtlas(other)).data;
 let bare=probeScene('box','ink',null,0,1).items[0];let legacy=pressMap(bare,finishAtlas(bare))===undefined;
 return {independentFill:same,flatBlindAlbedo:set.size,oppositeSlopeTexels:count,oppositeSlopeMeanError:sum/count,unrelatedCaptionDoesNotAffectPress:A.every((v,i)=>v===D[i]||(i%4<2&&Math.abs(v+D[i]-255)<=1)),legacyNoMap:legacy}
 }""")
 assert checks['independentFill'] and checks['flatBlindAlbedo']==1 and checks['oppositeSlopeTexels']>500 and checks['oppositeSlopeMeanError']<=1 and checks['unrelatedCaptionDoesNotAffectPress'] and checks['legacyNoMap'],checks
 (out/'checks.json').write_text(json.dumps(checks,indent=2))
 def shot(kind,mode,stock,light,zoom,name):
  img=p.evaluate("a=>paintProbe(probeScene(...a))",[kind,mode,stock,light,zoom])
  (out/(name+'.png')).write_bytes(base64.b64decode(img.split(',')[1]));print(name,flush=True)
 # Real controls and existing edit history / persistence in this disposable profile.
 p.evaluate("""()=>{beginProject(probeScene('box','ink',null,-7,1));selected='logo';tool='select';panel='item';redraw();}""")
 # Exercise the actual dynamically mounted application panel, not a test control.
 p.evaluate("()=>{run('logoFinish:open');run('logoFinish:up')}")
 assert p.evaluate("panel==='material' && current().layers.logo.press.fill===0")
 p.evaluate("run('undo')");assert p.evaluate("!current().layers.logo.press")
 p.evaluate("run('redo')");assert p.evaluate("current().layers.logo.press.fill===0")
 assert not p.locator('[data-press=stock]').count()
 p.evaluate('saveStudio()');p.wait_for_function('!dirty&&!writing&&!!db',timeout=35000)
 receipt=p.evaluate("""async()=>{let record=await new Promise((resolve,reject)=>{let r=db.transaction('studio').objectStore('studio').getAll();r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});let got=record.find(r=>r.projects)?.projects.flatMap(p=>p.frames).some(f=>f.s.items.some(o=>o.layers.logo?.press?.fill===0));const saved=structuredClone(current().layers.logo.press);return {indexedDBReadback:got,press:saved,undoRedo:true}}""")
 assert receipt['indexedDBReadback'];(out/'ui-checks.json').write_text(json.dumps(receipt,indent=2))
 # Use Mogup's own file decoder for an SVG and a transparent PNG with a hole.
 formatsResult=p.evaluate("""async()=>{const c=surface(150,120);c.fillStyle='#eef';c.fillRect(25,20,100,80);c.clearRect(60,45,30,30);
 const png=new File([await new Promise(ok=>c.canvas.toBlob(ok))],'shape.png',{type:'image/png'});
 const svg=new File(['<svg xmlns="http://www.w3.org/2000/svg" width="150" height="120"><path fill="#eef" fill-rule="evenodd" d="M25 20h100v80H25zM60 45v30h30V45z"/></svg>'],'shape.svg',{type:'image/svg+xml'});
 const ret={};for(const file of [png,svg]){let im=await decodeArtwork(file,await importFormat(file)),id='QA'+file.name;uploads.set(id,im);let o=probeScene('can','blind',null,0,1).items[0];o.logo=id;
 const full=pressMap(o,undefined).data;let count=0;for(let i=0;i<full.length;i+=4)if(Math.abs(full[i]-128)>4||Math.abs(full[i+1]-128)>4)count++;
 const coverage=print(o,false,null,0,'logo'),alpha=coverage.getImageData(0,0,coverage.canvas.width,coverage.canvas.height).data;let loX=1e6,loY=1e6,hiX=0,hiY=0;
 for(let i=3;i<alpha.length;i+=4)if(alpha[i]>128){let n=(i-3)/4,x=n%coverage.canvas.width,y=Math.floor(n/coverage.canvas.width);loX=Math.min(loX,x);hiX=Math.max(hiX,x);loY=Math.min(loY,y);hiY=Math.max(hiY,y)}
 const hole=alpha[4*(Math.round((loY+hiY)/2)*coverage.canvas.width+Math.round((loX+hiX)/2))+3];ret[file.name]={count,hole};uploads.delete(id);im.close()}
 return ret}""")
 assert all(v['count']>50 and v['hole']==0 for v in formatsResult.values()),formatsResult
 (out/'formats.json').write_text(json.dumps(formatsResult,indent=2))
 guard=p.evaluate("""()=>{const o=probeScene('box','ink',null,0,1).items[0];o.stock={v:1,id:'felt',rough:.05};return !hasPress(o)&&pressMap(o,undefined)===undefined&&typeof stockControls==='undefined'}""")
 assert guard,'experimental stock must not alter standard paper or activate a material'
 (out/'stock-exclusion.json').write_text(json.dumps({'unknownStockIgnored':guard}))
 if '--quick' in sys.argv:print('PASS · live UI, undo/redo, indexedDB and PNG/SVG masks',flush=True);b.close();server.shutdown();sys.exit()
 for kind in ['box','can']:
  for d in [-7,112]:
   for mode in ['ink','up','down','blind','rim']:
    shot(kind,mode,None,d,1.35,f'{kind}-{d}-{mode}')
 for mode in ['ink','up','down','blind']:
  # Exact same mask and physical settings as the Filament contact sheet.
  shotdata=p.evaluate("mode=>finalScene(probeScene('box',mode,null,-7,1.35),512,32)",mode)
  (out/(mode+'.json')).write_text(json.dumps(shotdata))
 # Confirm restoration through the actual load path, not just JSON/IndexedDB.
 p.reload();started(p)
 assert p.evaluate("projects.some(p=>p.frames.some(f=>f.s.items.some(o=>o.layers.logo?.press?.fill===0)))")
 receipt['reopened']=True;(out/'ui-checks.json').write_text(json.dumps(receipt,indent=2));b.close()
server.shutdown()
