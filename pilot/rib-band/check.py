"""Production .40 canvas before/after enabling the real material inspector controls."""
from pathlib import Path
import os,sys,tempfile,subprocess,base64,json,shutil,io
from PIL import Image,ImageChops,ImageStat
def diff(a,b):
 a=Image.open(io.BytesIO(a)).convert('RGB');b=Image.open(io.BytesIO(b)).convert('RGB');return max(ImageStat.Stat(ImageChops.difference(a,b)).mean)
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[2];out=Path(sys.argv[1]);out.mkdir(parents=True,exist_ok=True)
h=subprocess.Popen(['node','--input-type=module','-e',"import {studioServer} from './server.mjs';const s=studioServer({},()=>{throw Error('Outside test')},null,null,[]);s.listen(0,'127.0.0.1',()=>console.log(s.address().port))"],cwd=root,stdout=subprocess.PIPE,text=True)
url=f'http://127.0.0.1:{int(h.stdout.readline())}/';checks=[];errors=[]
def ok(case,val):
 assert val,case
 checks.append(case);print(case,flush=True)
try:
 with sync_playwright() as pw,tempfile.TemporaryDirectory() as profile:
  c=pw.chromium.launch_persistent_context(profile,executable_path=os.environ.get('MOGUP_CHROMIUM') or shutil.which('chromium'),headless=True,args=['--no-sandbox','--disable-dev-shm-usage','--use-angle=swiftshader','--enable-unsafe-swiftshader'],viewport={'width':1280,'height':900})
  c.route('https://**/*',lambda r:r.abort());p=c.pages[0];p.set_default_timeout(90000);p.on('pageerror',lambda e:errors.append(str(e)));p.goto(url);ev=p.evaluate
  p.wait_for_function('window.studioStarted');ev("""()=>{viewQuality='eco';let s=startScene('can',null,580,580),o=s.items[0];applyLightPreset(s,'gallery');s.angle=-22;s.elev=14;Object.assign(o,{color:'#27857e',cap:'#c7ab64',ring:'#553b77',finishMap:'ribs',repeatMap:75,bump:14,normalMap:17});beginProject(s);run('tab:material');setRT('')}""")
  def click(k):p.locator('#panel [data-do="'+k+'"]').first.evaluate('el=>el.click()')
  def slider(k,v):p.locator('[data-bind="'+k+'"]').first.evaluate("(el,v)=>{el.value=v;el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}))}",str(v))
  def stamp(name):
   b=ev("()=>{draw(false,false);return photo.toDataURL('image/png').split(',')[1]}")
   data=base64.b64decode(b);(out/(name+'.png')).write_bytes(data);return data
  def unchanged():return ev("()=>{let o=structuredClone(current());for(let k of ['ribOffset','ribHeight','ribFull'])delete o[k];return JSON.stringify([o,cur.s.angle,cur.s.elev,cur.s.zoom,cur.s.look])}")
  click('catalogGroup:metal');click('catalogFinish:zinc');p.wait_for_function("current().catalogFinishId==='zinc'");original=unchanged()
  a=stamp('lower');ok('Ordinary Filament, zinc recipe, original brand and original default band',ev("!rtMode&&!!models[0].gpu.stock&&current().color==='#27857e'&&current().ribOffset===undefined&&current().ribHeight===undefined"))
  slider('ribOffset',84);b=stamp('higher');ok('Offset via inspector changes live pixels without changing zinc, artwork, UVs or pose',diff(a,b)>.5 and unchanged()==original)
  slider('ribHeight',27);small=stamp('narrow');ok('Band height changes actual pixels',diff(small,b)>.3)
  ev("run('undo')");ok('Undo removes only height adjustment',ev("current().ribOffset===84&&current().ribHeight===undefined") and diff(stamp('height-undone'),b)<.45);ev("run('redo')");ok('Redo restores adjusted band height',ev("current().ribOffset===84&&current().ribHeight===27") and diff(stamp('height-redone'),small)<.45)
  slider('ribHeight',45.8);click('ribMode:full');whole=stamp('whole');ok('Full coverage produces new live frame; parameters and scene retained',diff(a,whole)>.5 and diff(b,whole)>.5 and unchanged()==original and ev("current().ribFull===true&&!document.querySelector('#panel [data-bind=ribOffset]')"))
  click('ribMode:band');ok('Full to band restores prior offset and height',ev("!current().ribFull&&current().ribHeight===45.8&&current().ribOffset===84") and diff(stamp('band-restored'),b)<.45);ev("run('undo')");ok('Undo after band restores full',ev('current().ribFull===true') and diff(stamp('full-undone'),whole)<.45);ev("run('redo')");ok('Redo after band restores original shifted band',ev('!current().ribFull&&current().ribOffset===84') and diff(stamp('band-redone'),b)<.45)
  click('part:1');ok('Cap has no body rib controls',p.locator('#panel [data-do="ribMode:full"]').count()==0);click('part:0');click('ribMode:full');ev('markDirty();saveStudio()');p.wait_for_function('!writing&&!dirty');p.reload();p.wait_for_function('window.studioStarted')
  ok('Saved project reopens with preserved full flag, band settings, zinc, logo and cap tint',ev("projects.some(p=>p.frames.some(f=>f.s.items.some(o=>o.ribFull===true&&o.ribOffset===84&&o.ribHeight===45.8&&o.catalogFinishId==='zinc'&&o.color==='#27857e'&&o.cap==='#c7ab64'&&o.ring==='#553b77')))"))
  ok('No renderer or JavaScript error',not errors);(out/'receipt.json').write_text(json.dumps({'checks':checks,'errors':errors,'renderer':'ordinary Filament / Chromium / SwiftShader'},ensure_ascii=False,indent=2));c.close()
finally:h.terminate()
