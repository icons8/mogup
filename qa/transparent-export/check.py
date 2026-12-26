"""Run the shipped export UI on production HTTP, then measure the downloaded PNGs."""
import argparse, os, subprocess, tempfile, json
from pathlib import Path
from playwright.sync_api import sync_playwright
from PIL import Image,ImageDraw
import numpy as np
pa=argparse.ArgumentParser();pa.add_argument('--browser',default=None);pa.add_argument('--out',required=True,type=Path);args=pa.parse_args();out=args.out.resolve();out.mkdir(exist_ok=True,parents=True)
root=Path(__file__).resolve().parents[2]
server=subprocess.Popen(['node','--input-type=module','-e',"import{studioServer}from './server.mjs';const s=studioServer({});s.listen(0,'127.0.0.1',()=>console.log('http://127.0.0.1:'+s.address().port+'/'))"],cwd=root,stdout=subprocess.PIPE,text=True)
try:
 url=server.stdout.readline().strip();assert url.startswith('http://127.0.0.1:')
 with sync_playwright() as pw:
  environ=dict(os.environ)
  if args.browser:
   folder=Path(args.browser).resolve().parent
   if (folder/'vk_swiftshader_icd.json').is_file():environ.update(LD_LIBRARY_PATH=str(folder)+':'+environ.get('LD_LIBRARY_PATH',''),VK_ICD_FILENAMES=str(folder/'vk_swiftshader_icd.json'))
  b=pw.chromium.launch(env=environ,headless=True,executable_path=args.browser,args=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox','--disable-dev-shm-usage'])
  p=b.new_page(viewport={'width':800,'height':620},user_agent='Mozilla/5.0 Chrome/131.0.0.0 Electron/33.0.0',accept_downloads=True)
  errors=[];p.set_default_timeout(180000);p.on('pageerror',lambda e:errors.append(str(e)));p.route('**/*',lambda r:r.continue_() if r.request.url.startswith(url) or r.request.url.startswith(('data:','blob:')) else r.abort());p.on('console',lambda m:print('error:',m.text,flush=True) if m.type=='error' else None);p.goto(url,wait_until='load');print('loading',flush=True);p.wait_for_function('async()=>await window.studioStarted === true',timeout=120000)
  for kind in ['can','cup','bottle','boxTuck']:
   # A fresh page per model releases GPU scene resources on low-memory CI.
   if kind!='can':
    p.reload(wait_until='load');p.wait_for_function('async()=>await window.studioStarted === true',timeout=180000)
   p.evaluate("""kind=>{viewQuality='eco';setRT('');const s=startScene(kind,null,416,320),o=s.items[0];if(kind==='bottle')Object.assign(o,{glass:true,through:100,refraction:60,ior:150,glassBlur:0});Object.assign(o,{yaw:0,roll:0,pitch:0,x:0,y:0,z:0});Object.assign(s,{mode:'studio',ground:'#efa364',bg:6,angle:-20,elev:18,look:'atelier',zoom:1,px:0,py:0,floating:false});beginProject(s)}""",kind)
   for name,cast,contact,catch in [('matte',1,1,1),('cutout',1,1,0)]+([('cast',1,0,1),('contact',0,1,1),('disabled',0,0,1),('floating',1,1,1),('floating-cutout',1,1,0)] if kind=='boxTuck' else []):
    p.evaluate("([cast,contact,floating])=>Object.assign(cur.s,{groundCast:!!cast,groundContact:!!contact,floating})",[cast,contact,name.startswith('floating')])
    p.evaluate("exportShot()");p.locator('[data-export=alpha]').click();p.locator('#exportRT').uncheck();p.locator('#exportCatcher').set_checked(bool(catch))
    with p.expect_download(timeout=240000) as download:p.evaluate("setTimeout(()=>document.querySelector('[data-export=start]').click(),0)")
    download.value.save_as(out/f'{kind}-{name}.png');p.locator('#exportDone').click()
    print(kind,name,flush=True)
  assert p.request.get(url+'qa/transparent-export/check.py').status==404
  assert not errors,errors
  b.close()
finally:server.terminate();server.wait()
stats={}
def rgba(k,n):return np.array(Image.open(out/f'{k}-{n}.png').convert('RGBA'))
def check(name,test):
 if not test:raise AssertionError(name)
for kind in ['boxTuck','can','cup','bottle']:
 a,o=rgba(kind,'matte'),rgba(kind,'cutout');pure=o[:,:,3]==0;shadow=pure & (a[:,:,3]>2);obj=o[:,:,3]==255
 check('visible subject coverage '+kind, int(np.count_nonzero(o[:,:,3]>2))>1000);check('visible opaque subject areas '+kind,int(np.count_nonzero(obj))>500);check('real ground coverage '+kind,shadow.sum()>40);check('neutral attenuation',np.max(a[shadow,:3])==0);check('subject preserved',np.array_equal(a[obj],o[obj]));check('uncovered corners',not a[0,:,3].any());check('premultiplied subject light remains unchanged',np.abs((a[:,:,:3].astype(float)*a[:,:,3,None]-o[:,:,:3].astype(float)*o[:,:,3,None])/255).max()<1.6);check('alpha increased only', np.all(a[:,:,3]>=o[:,:,3]));stats[kind]={'shadowPixels':int(shadow.sum()),'maxMatteAlpha':int(a[shadow,3].max()),'opaqueSubjectPixels':int(obj.sum()),'translucentSubjectPixels':int(((o[:,:,3]>2)&(o[:,:,3]<250)).sum())}
check('clear glass interior not flattened',stats['bottle']['translucentSubjectPixels']>1000)
imgs={n:rgba('boxTuck',n) for n in ['matte','cutout','cast','contact','disabled','floating','floating-cutout']}
check('no shadow backwards compatible',np.array_equal(imgs['disabled'],imgs['cutout']));check('floating',np.array_equal(imgs['floating'],imgs['floating-cutout']))
for ch in ['cast','contact']:
 check(ch, np.count_nonzero(imgs[ch][:,:,3]>imgs['cutout'][:,:,3])>25)
check('independent controls', np.count_nonzero(imgs['cast'][:,:,3]!=imgs['contact'][:,:,3])>100)
board=Image.new('RGB',(416*4,342*4),'#e4e6e7');bd=ImageDraw.Draw(board)
for y,kind in enumerate(stats):
 im=Image.open(out/(kind+'-matte.png')).convert('RGBA');arr=np.array(im);s=arr[:,:,3]/255
 for x,bg in enumerate(['#ffffff','#262830','#d89ae6','checker']):
  bgim=Image.new('RGBA',im.size,bg if bg!='checker' else '#f5f5f5')
  if bg=='checker':
   d=ImageDraw.Draw(bgim)
   for j in range(0,320,16):
    for i in range(0,416,16):
     if (j//16+i//16)%2:d.rectangle([i,j,i+15,j+15],fill='#b1b7c0')
  comp=Image.alpha_composite(bgim,im);expect=np.rint(arr[:,:,:3]*s[:,:,None]+np.array(bgim)[:,:,:3]*(1-s[:,:,None]));check('straight alpha on '+bg,np.max(np.abs(expect-np.array(comp)[:,:,:3]))<=1)
  board.paste(comp.convert('RGB'),(416*x,342*y+22));bd.text((416*x+9,342*y+5),kind+' / '+bg,fill='#15191c')
board.thumbnail((1248,1026));board.save(out/'composites.jpg',quality=92);(out/'stats.json').write_text(json.dumps(stats,indent=2));print(stats)
