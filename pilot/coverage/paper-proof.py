import os,time,subprocess,sys,base64,json
from pathlib import Path
from playwright.sync_api import sync_playwright
out=Path(sys.argv[1]);out.mkdir(exist_ok=True,parents=True)
root=Path(__file__).resolve().parents[2];s=subprocess.Popen(['node','--input-type=module','-e',"import{studioServer}from './server.mjs';const s=studioServer({});s.listen(0,'127.0.0.1',()=>console.log('http://127.0.0.1:'+s.address().port+'/'))"],cwd=root,stdout=subprocess.PIPE,text=True)
rows=[];errors=[]
try:
 u=s.stdout.readline().strip()
 with sync_playwright() as pw:
  b=pw.chromium.launch(executable_path=os.environ.get('MOGUP_CHROMIUM') or 'chromium',headless=True,args=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox','--disable-dev-shm-usage'])
  p=b.new_page(user_agent='Mozilla/5.0 Chrome/158.0.0.0 Electron/45.0.0',viewport={'width':1010,'height':820});p.route('**/*',lambda r:r.continue_() if r.request.url.startswith(u) or r.request.url.startswith(('blob:','data:')) else r.abort());p.on('pageerror',lambda e:errors.append(str(e)));p.goto(u);p.wait_for_function('async()=>await window.studioStarted === true',timeout=120000)
  for kind in ['sheetA4','boxTuck','book']:
   p.evaluate("""k=>{viewQuality='eco';setRT('');const s=startScene(k,null,800,720);Object.assign(s.items[0],{color:'#283d6e',yaw:0,pitch:0,roll:0,metal:0,gloss:12,logo:'MOGUP',caption:'PAPER / SERIES',ink:1,captionInk:1,art:false,bendX:k==='sheetA4'?29:0});applyLightPreset(s,'gallery');Object.assign(s,{ground:'#6f7985',bg:6,mode:'studio',angle:-13,elev:16,zoom:1.12,px:0,py:0});beginProject(s)}""",kind)
   for key in ['baseline','paperSatin','paperSilk','paperCoated','restore']:
    a=p.evaluate("""key=>{const f=cur.s,o=f.items[0];const brand=JSON.stringify([o.color,o.logo,o.caption,o.layers,o.ink,o.captionInk]);if(key==='restore') clearPaperFinish(o);else if(key!=='baseline'&&!selectPaperFinish(o,key))throw Error('recipe refused');paint(f,photo,800);paint(f,photo,800);const g=models[0].gpu,actual=g.surfaces[0];if(brand!==JSON.stringify([o.color,o.logo,o.caption,o.layers,o.ink,o.captionInk]))throw Error('brand changed');return [photo.toDataURL(),{id:o.paperFinishId,kind:o.kind,surfaces:g.surfaces,tracing:g.tracing,brand,recipe:paperFinishRecipe(o),slots:[...(g.paperCoatingSlots||[])]}]}""",key)
    d=a[1]
    if key not in ['baseline','restore']:
     assert d['id']==key and abs(d['recipe']['rough']-d['surfaces'][0]['rough'])<1e-9 and d['surfaces'][0]['metal']==0 and d['tracing']==False,d
    assert not errors,errors
    (out/(kind+'-'+key+'.png')).write_bytes(base64.b64decode(a[0].split(',')[1]));rows.append([kind,key,d]);print(kind,key,d['surfaces'][0],flush=True)
   assert rows[-5][2]['surfaces']==rows[-1][2]['surfaces']
  assert p.evaluate("!selectPaperFinish({kind:'cup'},'paperSatin')&&!selectPaperFinish({kind:'sheetA4',glass:true},'paperSatin')&&!selectPaperFinish({kind:'sheetA4'},'__proto__')")
  b.close()
finally:
 s.terminate();s.wait()
(out/'receipt.json').write_text(json.dumps({'rows':rows,'errors':errors,'renderer':'Real editor Filament through Chromium/software GL'},indent=2))
