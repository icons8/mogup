"""Compare the original .41 White Studio button with the candidate's untouched fresh shots.
Usage: python qa/white-studio/check.py /clean/v0.2.41 /output /path/to/chromium
Runs two production servers sequentially on the same loopback origin, two independent
browser processes, a single test profile. No user's files, network or existing editor.
"""
import base64,json,os,socket,subprocess,sys,tempfile
from pathlib import Path
from PIL import Image,ImageDraw,ImageFont
import numpy as np
from playwright.sync_api import sync_playwright
base,out,exe=map(lambda x:Path(x).resolve(),sys.argv[1:])
src=Path(__file__).resolve().parents[2];out.mkdir(parents=True,exist_ok=True)
with socket.socket() as sock:sock.bind(('127.0.0.1',0));port=sock.getsockname()[1]
url=f'http://127.0.0.1:{port}/'
kinds=['mugClassic','ampoule','can','boxGift','toteCotton','card90']
labels=['Mug','Vial','Can','Box','Tote','Business card']
errors=[];report={};oldState={};before={}
with sync_playwright() as pw,tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as profile:
 for mode,folder in [('manual',base),('default',src)]:
  host=subprocess.Popen(['node','--input-type=module','-e',f"""import {{studioServer}} from './server.mjs';let s=studioServer({{}},()=>{{throw Error('No external requests')}});s.listen({port},'127.0.0.1',()=>console.log('ready'));"""],cwd=folder,stdout=subprocess.PIPE,text=True)
  try:
   assert host.stdout.readline().strip()=='ready'
   ctx=pw.chromium.launch_persistent_context(profile,headless=True,executable_path=str(exe),viewport={'width':1180,'height':850},env={**os.environ,'LD_LIBRARY_PATH':str(exe.parent),'VK_ICD_FILENAMES':str(exe.parent/'vk_swiftshader_icd.json')},args=['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage'],user_agent='Mozilla/5.0 Chrome/131.0.0.0 Electron/45.8.2')
   p=ctx.pages[0];p.on('pageerror',lambda er:errors.append(str(er)));p.route('**/*',lambda r:r.continue_() if r.request.url.startswith(url) else r.abort());p.goto(url);p.wait_for_function('window.studioStarted',timeout=120000)
   ev=p.evaluate;ev("viewQuality='eco'");print(mode,'ready',flush=True)
   click=lambda k:p.locator('[data-do="'+k+'"]:visible').first.click(timeout=20000)
   initial=ev("""manual=>Object.fromEntries(Object.entries({samples,variants,sets,covers}).map(([name,rows])=>[name,rows.map(s=>{const clone=copy(s);if(manual)applyLightPreset(clone,'white');return clone})]))""",mode=='manual')
   assert all(s['look']=='white' for group in initial.values() for s in group)
   if mode=='manual':before=initial;report['templates']={k:len(v) for k,v in initial.items()}
   else:
    assert initial==before,'Non-light field changed in at least one catalogue seed'
    saved=ev("projects.find(p=>p.name==='QA old .41 custom').frames[0].s");assert saved==oldState
    assert ev("localStorage.getItem('mogup-light-schemes-v1')")==oldRig
    assert ev("lightPreset({})===lighting.studio")  # old unversioned fallback remains historical
    report['oldSavedAndCustomRigExact']=True
   for k in kinds:
    print(mode,k,flush=True)
    idx=ev("k=>samples.findIndex(s=>s.items[0].kind===k)",k);assert idx>=0,k
    ev("i=>{run('start:'+i);setRT('');redraw()}",idx)
    if mode=='manual':
     click('tab:light');click('look:white')
    assert ev("cur.s.look==='white'&&environmentId(cur.s)==='silk'")
    if k=='mugClassic' and mode=='default':
     click('tab:light');p.locator('#panel [data-group=light] > summary').click()
     assert p.locator('[data-do="look:white"].on:visible').count()==1
     p.screenshot(path=str(out/'Mogup-white-studio-editor.png'))
    img=ev("""()=>{const c=surface(640,640);paint(cur.s,c.canvas,640,false,false,false);paint(cur.s,c.canvas,640,false,false,false);return c.canvas.toDataURL()}""");dst=out/(mode+'-'+k+'.png');dst.write_bytes(base64.b64decode(img.split(',')[1]))
    a=np.asarray(Image.open(dst).convert('RGB'));assert np.mean(np.max(a,axis=2)-np.min(a,axis=2))>3 and a.std()>10
    if mode=='default':
     b=np.asarray(Image.open(out/('manual-'+k+'.png')).convert('RGB'));d=np.abs(a.astype('i2')-b);report.setdefault('rawRGB',{})[k]=dict(max=int(d.max()),mae=round(float(d.mean()),4),pctGt2=round(float((d.max(axis=2)>2).mean()*100),4))
   if mode=='manual':
    ev("""()=>{const s=startScene('cup');Object.assign(s,{look:'beam',direction:27,softness:13,ground:'#a683c5',keyColor:'#ffcda9',angle:39,sidePanel:true,panelPower:116});s.name='QA old .41 custom';beginProject(s)}""")
    click('tab:light');click('lightScheme:new');p.locator('#lightRigName').fill('QA saved rig');click('lightScheme:save')
    oldState=ev("JSON.parse(JSON.stringify(cur.s))");oldRig=ev("localStorage.getItem('mogup-light-schemes-v1')");assert oldRig
   else:
    ev("""()=>{project=projects.find(p=>p.name==='QA old .41 custom');selectFrame(project.frames[0]);run('insert:can')}""")
    fromInsert=ev("JSON.parse(JSON.stringify(cur.s))");assert len(fromInsert['items'])==len(oldState['items'])+1
    for k in ['look','direction','softness','ground','keyColor','sidePanel','panelPower']:assert fromInsert[k]==oldState[k]
    ev("run('make:ampoule')");assert ev("cur.s.look==='white'&&environmentId(cur.s)==='silk'")
    ev("selectFrame(project.frames[0]);run('copy:0')");assert ev("cur.s.look==='beam'&&cur.s.keyColor==='#ffcda9'")
    click('tab:light');click('hdri:default')
    assert ev("cur.s.look==='white'&&environmentId(cur.s)==='silk'&&!('softness' in cur.s)&&!('keyColor' in cur.s)&&cur.s.ground==='#a683c5'")
    click('undo');assert ev("cur.s.look==='beam'&&cur.s.softness===13&&cur.s.keyColor==='#ffcda9'")
    report['insertPreservesRig']=report['newFrame']=report['duplicatePreservesRig']=report['resetUndo']=True
   p.wait_for_function('!dirty && !writing && !failure',timeout=90000)
   ctx.close()
  finally:host.terminate();host.wait(timeout=15)
assert not errors,errors
assert all(v['mae']<.5 and v['pctGt2']<2 for v in report['rawRGB'].values()),report
canvas=Image.new('RGB',(1200,725),'#eeeae4');draw=ImageDraw.Draw(canvas)
try:font=ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',18);title=ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',25)
except OSError:font=title=ImageFont.load_default()
draw.text((25,14),'White studio',font=title,fill='#232624')
for i,(k,title) in enumerate(zip(kinds,labels)):
 im=Image.open(out/('default-'+k+'.png')).convert('RGB');im.thumbnail((378,266),Image.Resampling.LANCZOS)
 x=16+(i%3)*395;y=60+(i//3)*330;canvas.paste(im,(x+(378-im.width)//2,y+(266-im.height)//2));draw.text((x+9,y+276),title,font=font,fill='#232624')
canvas.save(out/'Mogup-white-studio-six.png')
(out/'receipt.json').write_text(json.dumps(report,ensure_ascii=False,indent=2))
print(json.dumps(report,ensure_ascii=False))
