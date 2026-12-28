"""Cold-open a temporary project saved by an earlier version with objects under zero.
Its poses must remain byte-identical, its floor and its picture where they were, and no edit moves that floor."""
import argparse, json, os, socket, subprocess, tempfile, shutil
from pathlib import Path
from playwright.sync_api import sync_playwright
arg=argparse.ArgumentParser()
arg.add_argument('base',type=Path);arg.add_argument('out',type=Path)
arg.add_argument('--chromium',default=os.environ.get('MOGUP_QA_CHROMIUM') or shutil.which('chromium') or next(iter(Path.home().glob('Library/Caches/ms-playwright/chromium-*/chrome-mac-arm64/*app/Contents/MacOS/Google Chrome for Testing')),None))
a=arg.parse_args(); src=Path(__file__).resolve().parents[2];result={}
# Two pictures of one frame differ by grain, up to 9 of 255. An object that moved differs by far more.
GRAIN=24
APART="""async ([a,b])=>{
 const [p,q]=await Promise.all([a,b].map(async url=>{const i=new Image();i.src=url;await i.decode();
  const c=document.createElement('canvas');c.width=i.width;c.height=i.height;
  const g=c.getContext('2d');g.drawImage(i,0,0);return g.getImageData(0,0,c.width,c.height).data}));
 let most=p.length===q.length?0:255;for(let i=0;i<p.length;i++)most=Math.max(most,Math.abs(p[i]-q[i]));return most}"""
with socket.socket() as sock:sock.bind(('127.0.0.1',0));port=sock.getsockname()[1]
url=f'http://127.0.0.1:{port}/'
with sync_playwright() as pw,tempfile.TemporaryDirectory(prefix='mogup-old-floor-') as profile:
 for mode,base in [('old',a.base),('new',src)]:
  server=subprocess.Popen(['node','--input-type=module','-e',f"""import {{studioServer}} from './server.mjs';studioServer({{}},()=>{{throw Error('external request')}}).listen({port},'127.0.0.1',()=>console.log('ready'));"""],cwd=base,stdout=subprocess.PIPE,text=True)
  try:
   assert server.stdout.readline().strip()=='ready';errors=[]
   ctx=pw.chromium.launch_persistent_context(profile,executable_path=str(a.chromium) if a.chromium else None,headless=True,viewport={'width':900,'height':640},args=['--disable-background-networking'])
   p=ctx.pages[0];p.route('**/*',lambda r:r.continue_() if r.request.url.startswith((url,'blob:','data:')) else r.abort());p.on('pageerror',lambda e: errors.append(str(e)))
   tag='QA original notebook under zero'
   def start():
    p.goto(url);p.wait_for_function('window.studioStarted',timeout=90000);p.evaluate("viewQuality='eco';setRT('')")
   def saved():p.wait_for_function('!dirty && !writing && !failure')
   start();ev=p.evaluate
   def measures():return ev("""()=>{draw();let objects=models.map(m=>({kind:m.item.kind,min:new T.Box3().setFromObject(m,true).min.y}));return {objects,low:Math.min(0,...objects.map(o=>o.min))}}""")
   def look():return ev("(()=>{draw();return thumb(copy(cur.s),true)})()")
   if mode=='old':
    ev("""tag=>{let s=copy(sets.find(v=>v.name==='Notebook set'));s.w=480;s.h=360;s.name=tag;s.items[1].color='#6d3974';s.angle+=13;beginProject(s);draw()}""",tag)
    # Sets lie at zero since .43: put this one where a drag down would have left it.
    if measures()['low']>-.09:ev("cur.s.items.forEach(o=>{o.y-=.1});markDirty();draw()")
    snapshot=ev("JSON.stringify(cur.s)");old=measures();assert old['low']<-.09,old
    picture=look();saved();result['old']=old
   else:
    def reopen():ev("""tag=>{let pr=projects.find(o=>o.name===tag);project=pr;selectFrame(pr.frames[0]);draw()}""",tag)
    def floor_at(y):
     metrics=measures();plane=ev("finalScene(cur.s,320,8).receiverY")
     # The floor lies a hair under what stands on it, or z-fighting eats the contact shadow.
     assert y-2e-4<=plane<=y+1e-6,(y,plane,metrics)
     return dict(**metrics,cyclesRequestedY=plane)
    reopen();assert ev("JSON.stringify(cur.s)")==snapshot
    result['reopened']=floor_at(old['low']);grain=ev(APART,[picture,look()]);assert grain<=GRAIN,grain
    nudged=ev(APART,[picture,ev("(()=>{let s=copy(cur.s);s.items.forEach(o=>{o.y+=.01});return thumb(s,true)})()")])
    assert nudged>GRAIN,('the picture must notice a hundredth of a step',nudged)
    assert ev("JSON.stringify(cur.s)")==snapshot;result['picture']=dict(grain=grain,nudged=nudged)
    ev("markDirty()");saved();start();reopen()
    assert ev("JSON.stringify(cur.s)")==snapshot;floor_at(old['low']);assert ev(APART,[picture,look()])<=GRAIN
    ev("cur.s.angle+=21;draw()");floor_at(old['low'])
    card="cur.s.items.find(o=>o.kind==='card90')"
    # Down: the card rests on the floor the project was saved with. Up: it leaves the floor there.
    ev("change(s=>{s.items.find(o=>o.kind==='card90').y-=.4})");result['down']=floor_at(old['low'])
    assert abs(ev(f"lowestPoint({card})")-old['low'])<1e-3,result['down']
    ev("change(s=>{s.items.forEach(o=>{o.y+=.4})})");result['up']=floor_at(old['low'])
    assert min(o['min'] for o in result['up']['objects'])>old['low']+.39,result['up']
    saved();start();reopen();floor_at(old['low'])
    ev("run('stand')");settled=floor_at(0);assert abs(min(o['min'] for o in settled['objects']))<1e-3,settled
    result['onFloor']=settled
    ev("""let s=copy(sets.find(v=>v.name==='Notebook set'));s.w=480;s.h=360;beginProject(s);draw()""")
    fresh=floor_at(0);assert all(abs(o['min'])<1e-6 for o in fresh['objects']),fresh
    result.update(fresh=fresh,savedSceneExact=True,savedPictureSame=True,floorNeverMoves=True)
    saved()
   assert not errors,errors;ctx.close()
  finally:server.terminate();server.wait(timeout=10)
a.out.parent.mkdir(parents=True,exist_ok=True);a.out.write_text(json.dumps(result,indent=2));print(json.dumps(result))
