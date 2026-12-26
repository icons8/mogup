"""Cold-open a temporary project saved with .42; its poses and ink must remain byte-identical."""
import argparse, json, os, socket, subprocess, tempfile, shutil
from pathlib import Path
from playwright.sync_api import sync_playwright
arg=argparse.ArgumentParser()
arg.add_argument('base',type=Path);arg.add_argument('out',type=Path)
arg.add_argument('--chromium',default=os.environ.get('MOGUP_QA_CHROMIUM') or shutil.which('chromium') or next(iter(Path.home().glob('Library/Caches/ms-playwright/chromium-*/chrome-mac-arm64/*app/Contents/MacOS/Google Chrome for Testing')),None))
a=arg.parse_args(); src=Path(__file__).resolve().parents[2];result={}
with socket.socket() as sock:sock.bind(('127.0.0.1',0));port=sock.getsockname()[1]
url=f'http://127.0.0.1:{port}/'
with sync_playwright() as pw,tempfile.TemporaryDirectory(prefix='mogup-42-floor-') as profile:
 for mode,base in [('old',a.base),('new',src)]:
  server=subprocess.Popen(['node','--input-type=module','-e',f"""import {{studioServer}} from './server.mjs';studioServer({{}},()=>{{throw Error('external request')}}).listen({port},'127.0.0.1',()=>console.log('ready'));"""],cwd=base,stdout=subprocess.PIPE,text=True)
  try:
   assert server.stdout.readline().strip()=='ready';errors=[]
   ctx=pw.chromium.launch_persistent_context(profile,executable_path=str(a.chromium) if a.chromium else None,headless=True,viewport={'width':900,'height':640},args=['--disable-background-networking'])
   p=ctx.pages[0];p.route('**/*',lambda r:r.continue_() if r.request.url.startswith((url,'blob:','data:')) else r.abort());p.on('pageerror',lambda e: errors.append(str(e)))
   p.goto(url);p.wait_for_function('window.studioStarted',timeout=90000);ev=p.evaluate
   tag='QA original .42 notebook'; ev("viewQuality='eco';setRT('')")
   def measures():return ev("""()=>{draw();let objects=models.map(m=>({kind:m.item.kind,min:new T.Box3().setFromObject(m,true).min.y}));return {objects,meshFloor:Math.min(0,...objects.map(o=>o.min))-.002}}""")
   if mode=='old':
    ev("""tag=>{let s=copy(sets.find(v=>v.name==='Notebook set'));s.w=480;s.h=360;s.name=tag;s.items[1].color='#6d3974';s.angle+=13;beginProject(s);draw()}""",tag)
    snapshot=ev("JSON.stringify(cur.s)");old=measures();assert old['meshFloor']<-.09
    p.wait_for_function('!dirty && !writing && !failure');result['old']=old
   else:
    ev("""tag=>{let pr=projects.find(o=>o.name===tag);project=pr;selectFrame(pr.frames[0]);draw()}""",tag)
    assert ev("JSON.stringify(cur.s)")==snapshot
    def check_floor():
     metrics=measures()
     plane=ev("finalScene(cur.s,320,8).receiverY")
     assert abs(plane-metrics['meshFloor'])<1e-6,(metrics,plane)
     return dict(**metrics,cyclesRequestedY=plane)
    opened=check_floor();assert abs(opened['meshFloor']-old['meshFloor'])<1e-8
    assert ev("JSON.stringify(cur.s)")==snapshot;result['reopened']=opened
    ev("cur.s.angle+=21;draw()");assert abs(check_floor()['meshFloor']-opened['meshFloor'])<1e-8
    ev("cur.s.items.find(o=>o.kind==='card90').y-=.4;draw()")
    edited=check_floor();assert edited['meshFloor']<opened['meshFloor']-.39;result['moved']=edited
    ev("""let s=copy(sets.find(v=>v.name==='Notebook set'));s.w=480;s.h=360;beginProject(s);draw()""")
    fresh=check_floor();assert all(abs(o['min'])<1e-6 for o in fresh['objects']),fresh
    result.update(fresh=fresh,savedSceneExact=True,orbitFloorStable=True)
    p.wait_for_function('!dirty && !writing && !failure')
   assert not errors,errors;ctx.close()
  finally:server.terminate();server.wait(timeout=10)
a.out.parent.mkdir(parents=True,exist_ok=True);a.out.write_text(json.dumps(result,indent=2));print(json.dumps(result))
