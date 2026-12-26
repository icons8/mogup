"""Pointer-driven cross-face placement and one-click label editing on isolated sample cases."""
import json, os, shutil, sys, threading
from pathlib import Path
from functools import partial
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[2]
out=Path(sys.argv[1]);out.mkdir(parents=True,exist_ok=True)
class Quiet(SimpleHTTPRequestHandler):
 def log_message(self,*args):pass
class Server(ThreadingHTTPServer): request_queue_size=128
srv=Server(('127.0.0.1',0),partial(Quiet,directory=str(root)))
threading.Thread(target=srv.serve_forever,daemon=True).start();url='http://127.0.0.1:%s/'%srv.server_port
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.getenv('BROWSER') or shutil.which('chromium'),headless=True,args=['--disable-dev-shm-usage','--num-raster-threads=1','--use-gl=angle'])
 p=b.new_page(viewport={'width':1360,'height':860});ev=p.evaluate;errors=[];p.on('pageerror',lambda e:(errors.append(str(e)),print('ERROR',e,flush=True)));p.route('**/*',lambda r:r.continue_() if r.request.url.startswith(url) else r.abort())
 p.goto(url);p.wait_for_function('window.studioStarted',timeout=120000);print('studio ready',flush=True)
 def click(a):p.locator('[data-do="'+a+'"]:visible').first.click(timeout=12000)
 def layer():return ev('()=>structuredClone(current().layers.logo)')
 def save():ev('()=>{markDirty();saveStudio()}');p.wait_for_function('!dirty&&!writing&&!failure')
 def reopen():
  p.reload();p.wait_for_function('window.studioStarted',timeout=120000);ev('()=>{project=projects.at(-1);selectFrame(project.frames[0]);draw()}')
 receipts=[]
 for kind in (sys.argv[2:] or ['boxTuck','card90']):
  # Use the authored card90 stack from the screencast, not an artificially thickened card.
  params=ev("""kind=>{viewQuality='eco';setRT('');let s=startScene(kind,null,600,530),o=s.items[0];Object.assign(o,{art:false,logo:kind==='boxTuck'?mogupBlack:'Lina Park',caption:'',color:'#cbeac7',backLabel:null,pitch:0,yaw:0,roll:0,x:0,y:0,z:0,scale:1,height:1});for(const k of extraKeys(o)){delete o.layers[k];delete o[k]};Object.assign(s,{angle:41,elev:9,zoom:1.2,px:0,py:0,ground:'#ddd7d0',floating:false});beginProject(s);draw(false,false);o=current();const m=models[0], f=dragPrintFaces(m,0), front=f.find(x=>x.n.z>.99),side=f.find(x=>x.n.x>.99),mp=dragPrintMapping(o,front),D=Math.min(front.w*.14,side.w*.76),t=o.layers.logo,sz=dimensions(o,'logo');
    const origin=front.C.clone();origin.x=front.P[1].x-D;const uv=mp.uv(origin);
    Object.assign(t,{...uv,sx:D/mp.u.length()/sz[0],sy:D/mp.v.length()/sz[0],angle:0});
    selectLayer('logo');draw(false,false);
    const toScreen=P=>{const pt=projectOnCanvas(m.localToWorld(P.clone())),r=photo.getBoundingClientRect();return [pt.x+r.left,pt.y+r.top]};
    const dst=side.C.clone();dst.y=origin.y;dst.z=side.P[0].z-side.w*.40;
    const a=toScreen(origin),b=toScreen(dst);return {a,b,front:front.C.toArray(),dest:dst.toArray(),side:side.C.toArray(),D,frontslot:m.children[0].material[front.group.materialIndex].slot,attach:pick(...a)?.layer,end:pick(...b)?.slot,bar:!!document.querySelector('.decalQuickActions'),sourceDOM:document.elementFromPoint(...a)?.outerHTML.slice(0,180),width:side.w,geo:!!m.gpu}}""",kind)
  print(kind,params,flush=True);assert params['bar'] and params['geo'] and params['attach']=='logo'
  assert p.locator('.decalQuickActions [data-do="selection:layers"]').count()==0
  assert p.locator('.decalQuickActions [data-do="placeFace"]').count()==1
  orig=layer();p.screenshot(path=str(out/(kind+'-before.png')))
  p.mouse.move(*params['a']);p.mouse.down();p.mouse.move(*params['b'],steps=10)
  print('drag',ev('()=>({has:!!drag?.printSurface,op:drag?.op,face:drag?.printSurface?.f.n.toArray(),layer:selected})'),flush=True)
  p.mouse.up();after=layer();print('after',after,flush=True)
  assert after.get('anchor',{}).get('normal')==[1,0,0]
  assert ev("""()=>!!frameBox && !!document.querySelector('.bounds .interior') && !!models[0].gpu.decals.get('logo')""")
  p.screenshot(path=str(out/(kind+'-after.png')))
  click('undo');assert layer()==orig;click('redo');assert layer()==after;save();reopen();assert layer()==after
  ev("()=>{selectLayer('logo');draw()}")
  # Explicit manual placement remains exact, and does not require crossing the seam.
  p.locator('.decalQuickActions [data-do="placeFace"]').click();p.mouse.click(*params['a'])
  placed=layer();assert 'anchor' not in placed;click('undo');assert layer()==after
  # Cancel after crossing restores the complete layer, not only its position.
  ev("()=>{selectLayer('logo');draw()}")
  p.mouse.move(*params['b']);p.mouse.down();p.mouse.move(*params['a'],steps=8);p.keyboard.press('Escape');p.mouse.up()
  assert layer()==after
  receipts.append({'kind':kind,'manualAndEscape':True,'params':params,'after':after,'undoRedoReload':True})
 # Packaging editor controls are the real object inspector and canvas hit target.
 ev("""()=>{let s=startScene('boxGift',null,650,565);beginProject(s);selected='object';panel='material';tool='select';modelIndex=connections.findIndex(c=>c.provider==='local');redraw()}""")
 click('backLabelToggle');d=ev('()=>structuredClone(current().backLabel)')
 assert d['font']=='Geist' and d['market']=='eu' and 'Ingredients' in d['text'] and p.locator('.backLabelFields').is_visible()
 assert p.locator('.backLabelFields [data-do="backLabelApply"],.backLabelFields [data-do="backLabelRemove"]').count()==0
 assert p.locator('[data-do="backLabelRemove"]:visible').count()==1
 p.screenshot(path=str(out/'back-label-added.png'))
 click('undo');assert not ev('()=>!!current().backLabel')
 click('redo');assert ev('()=>current().backLabel')==d
 ev("()=>{panel='material';selected='object';redraw()}")
 p.locator('#backLabelProduct').fill('Apple juice');p.select_option('#backLabelMarket','us');click('backLabelGenerate')
 assert 'Ingredients: water' in ev('()=>current().backLabel.text')
 p.locator('#backLabelText').fill('Custom owner copy');assert ev('()=>current().backLabel.text')=='Custom owner copy'
 p.locator('#backLabelText').blur();save();reopen()
 assert ev('()=>current().backLabel.text')=='Custom owner copy'
 ev("()=>{panel='material';selected='object';redraw()}")
 click('backLabelRemove');assert not ev('()=>!!current().backLabel');click('undo');assert ev('()=>current().backLabel.text')=='Custom owner copy'
 assert ev("()=>labelMarket({language:new Intl.DisplayNames('ru',{type:'language'}).of('ru')})==='ru' && labelMarket({})==='us' && backLabelFamily({design:2})==='Arial, sans-serif'")
 receipts.append({'label':'create, generate, edit, save/reopen, remove, undo, legacy RU','market':d['market']})
 assert not errors,errors
 (out/'receipt.json').write_text(json.dumps(receipts,ensure_ascii=False,indent=2));print('PASS',flush=True)
 b.close()
srv.shutdown()
