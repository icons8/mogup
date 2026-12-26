import os,sys,socket,tempfile,json,hashlib,time,base64,subprocess,secrets,shutil
from pathlib import Path
from playwright.sync_api import sync_playwright
from PIL import Image
import numpy as np
base=Path(sys.argv[1]);out=Path(sys.argv[2]);out.mkdir(exist_ok=True)
old='--old' in sys.argv; name=sys.argv[3]
secret=secrets.token_hex(24)
server=subprocess.Popen(['node','--input-type=module','-e',"""import {studioServer} from './server.mjs';import {finalFrame} from './pilot/cycles.mjs';const s=studioServer({},fetch,null,{state:'absent',finalFrame},[],process.env.QA_KEY);s.listen(0,'127.0.0.1',()=>console.log('http://127.0.0.1:'+s.address().port+'/'))"""],cwd=base,env={**os.environ,'QA_KEY':secret},stdout=subprocess.PIPE,stderr=(out/(name+'-server.log')).open('w'),text=True)
url=server.stdout.readline().strip();assert url.startswith('http://127.0.0.1:')
exe=os.environ.get('MOGUP_QA_CHROMIUM') or shutil.which('chromium') or next(iter(Path.home().glob('Library/Caches/ms-playwright/chromium-*/chrome-mac-arm64/*app/Contents/MacOS/Google Chrome for Testing')),None)
cases=sys.argv[4:] or ['notebook']
cases=[x for x in cases if not x.startswith('--')]
rep={};err=[]
def png(s,path):
 path.write_bytes(base64.b64decode(s.split(',')[1]))
try:
 with sync_playwright() as pw,tempfile.TemporaryDirectory(prefix='mogup-042-proof-') as profile:
  ctx=pw.chromium.launch_persistent_context(profile,executable_path=str(exe) if exe else None,headless=True,viewport={'width':1080,'height':760},user_agent='Mozilla/5.0 (Macintosh) Chrome/145.0.0.0 Electron/45.8.2',args=['--disable-features=Translate','--disable-background-networking'],extra_http_headers={'X-Mogup-Desktop':secret})
  p=ctx.pages[0];p.set_default_timeout(80000)
  p.route('**/*',lambda r:r.continue_() if r.request.url.startswith(url) or r.request.url.startswith(('blob:','data:')) else r.abort())
  p.on('pageerror',lambda e:err.append(str(e)));p.on('request',lambda r:(out/(name+'-shot.json')).write_text(r.post_data) if r.url==url+'render/final' and r.method=='POST' and r.post_data and '"meshes":' in r.post_data and r.post_data_json.get('samples')==32 else None);p.goto(url);p.wait_for_function('async()=>await window.studioStarted===true',timeout=90000)
  ev=p.evaluate;print('ready',url,flush=True)
  for kind in cases:
   print('case',kind,flush=True);ev("""kind=>{setRT('');viewQuality='eco';const s=kind==='notebook'?copy(sets.find(f=>f.name==='Notebook set')):startScene(kind,null,480,360);s.h=360;s.w=480;if(kind==='notebook')s.ground='#c5e9e2';beginProject(s);draw()}""",kind)
   snap=ev("JSON.stringify(cur.s)");rows=rep[kind]={};ev('draw()');png(ev('photo.toDataURL()'),out/(name+'-'+kind+'-studio.png'))
   for choice in (['cycles'] if old else ['simple','cycles']):
    ev("m=>{setRT(m);draw()}",choice)
    t=time.monotonic()
    try:p.wait_for_function("rtFrames.failed===rtMode || rtFrames[rtMode]?.done===true",timeout=180000)
    except Exception:
     print('timeout',ev("({badge:$('#rtSetup').textContent,job:rtJob&&{stamp:!!rtJob.stamp,live:rtJob.live,ready:rtJob.ready,rev:rtJob.revision,pose:rtJob.pose},frame:rtFrames[rtMode]?.frame,failure:rtFrames.error,old:rtFrames.failed,keys:Object.keys(rtFrames)})"),flush=True);raise
    if ev('rtFrames.failed===rtMode'):raise ValueError(ev("$('#rtSetup').title || $('#rtSetup').textContent"))
    row=rows[choice]=ev("({stamp:rtFrames.stamp===JSON.stringify(cur.s),spp:rtFrames[rtMode].frame,device:rtFrames[rtMode].device,source:photo.dataset.renderer||'legacy',status:$('#rtSetup').textContent})")
    for typ,js in [('screen','photo.toDataURL()'),('cycles','rtFrames[rtMode].img.src')]:
     png(ev(js),out/(name+'-'+kind+'-'+choice+'-'+typ+'.png'))
    a,b=[np.asarray(Image.open(out/(name+'-'+kind+'-'+choice+'-'+k+'.png')).convert('RGB')).astype('int16') for k in ('screen','cycles')];delta=abs(a-b);row.update(mae=float(delta.mean()),max=int(delta.max()),seconds=round(time.monotonic()-t,2));print(choice,row,flush=True)
    assert old or row['max']==0
    assert ev("JSON.stringify(cur.s)")==snap
   if not old and kind=='notebook':
    p.screenshot(path=str(out/(name+'-editor.png')))
    ev('window.__oldPose=[cur.s.angle,cur.s.zoom];cur.s.angle+=24;cur.s.zoom*=1.12;draw(true)')
    assert ev("photo.dataset.frameState==='pending' && photo.dataset.renderer==='studio'")
    ev('draw()');p.wait_for_function("rtFrames[rtMode]?.lowRes",timeout=60000)
    rows['motion']=ev("({source:photo.dataset.renderer,frame:rtPresented.frame,w:rtPresented.img.naturalWidth,h:rtPresented.img.naturalHeight})")
    assert rows['motion']==dict(source='cycles',frame=1,w=240,h=180),rows['motion']
    p.wait_for_function("rtFrames[rtMode]?.done && photo.dataset.frameState==='current'",timeout=180000)
    png(ev('photo.toDataURL()'),out/(name+'-orbit.png'));rows['orbit']=ev("({spp:rtFrames[rtMode].frame,source:photo.dataset.renderer,backend:rtPresented.backend,matched:rtPresented.stamp===JSON.stringify(cur.s),revision:rtPresented.revision})");assert rows['orbit']['matched']
   if not old:
    # Independently re-export the actual same scene through the production final endpoint.
    live=ev('rtFrames[rtMode].img.src')
    fin=ev("async()=>{stopRT();const d=finalScene(cur.s,cur.s.w,32,false,false);d.singlePass=true;return (await renderCycles(d,new AbortController().signal)).url}")
    png(fin,out/(name+'-'+kind+'-final.png'));png(live,out/(name+'-'+kind+'-live-ref.png'))
    a,b=[np.asarray(Image.open(out/(name+'-'+kind+'-'+k+'.png')).convert('RGB')).astype('int16') for k in ('final','live-ref')];delta=abs(a-b)
    rows['independentFinal']=dict(mae=float(delta.mean()),max=int(delta.max()),p99=float(np.percentile(delta,99)));print('live vs final',kind,rows['independentFinal'],flush=True)
   ev("setRT('');draw()");(out/(name+'-receipt.json')).write_text(json.dumps(rep,ensure_ascii=False,indent=2))
  ctx.close()
 assert not err,err
finally:server.terminate();server.wait(timeout=10)
