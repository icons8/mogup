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
  c=pw.chromium.launch_persistent_context(profile,executable_path=os.environ.get('MOGUP_CHROMIUM') or shutil.which('chromium'),headless=True,args=['--no-sandbox','--num-raster-threads=1','--renderer-process-limit=1','--disable-dev-shm-usage','--use-angle=swiftshader','--enable-unsafe-swiftshader'],viewport={'width':960,'height':700})
  c.route('https://**/*',lambda r:r.abort());p=c.pages[0];p.set_default_timeout(90000);p.on('pageerror',lambda e:errors.append(str(e)));p.goto(url);ev=p.evaluate;print('Editor opened',flush=True)
  p.wait_for_function('window.studioStarted');ev("""()=>{viewQuality='eco';let s=startScene('can',null,580,580),o=s.items[0];applyLightPreset(s,'gallery');s.angle=-22;s.elev=14;Object.assign(o,{color:'#27857e',cap:'#c7ab64',ring:'#553b77',finishMap:'ribs',repeatMap:75,bump:14,normalMap:17});beginProject(s);run('tab:material');setRT('')}""")
  def click(k):p.locator('#panel [data-do="'+k+'"]').first.evaluate('el=>el.click()')
  def slider(k,v):p.locator('[data-bind="'+k+'"]').first.evaluate("(el,v)=>{el.value=v;el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}))}",str(v))
  def stamp(name):
   b=ev("()=>{draw(false,false);return photo.toDataURL('image/png').split(',')[1]}")
   data=base64.b64decode(b);(out/(name+'.png')).write_bytes(data);return data
  def unchanged():return ev("()=>{let o=structuredClone(current());for(let k of ['ribOffset','ribHeight','ribFull'])delete o[k];return JSON.stringify([o,cur.s.angle,cur.s.elev,cur.s.zoom,cur.s.look])}")
  click('catalogGroup:metal');click('catalogFinish:zinc');p.wait_for_function("current().catalogFinishId==='zinc'")
  def state():
   return ev("()=>{let o=structuredClone(current());delete o.repeatMap;return JSON.stringify([o,cur.s.angle,cur.s.elev,cur.s.zoom,cur.s.look])}")
  def density():return ev("current().repeatMap")
  def count():return ev("Math.round(92*current().repeatMap/100)")
  initial=state();original=stamp('original');ok('Old saved density 75 is unchanged and shown as 133% pitch',density()==75 and count()==69 and p.locator('[data-bind=ribScale]').input_value()=='133' and p.locator('#panel [data-bind=repeatMap]').count()==0)
  slider('ribScale',50);fine=stamp('fine');ok('50% creates 184 narrow ribs without changing zinc, band, logo, tint or camera',density()==200 and count()==184 and state()==initial and diff(fine,original)>.35)
  slider('ribScale',333);coarse=stamp('coarse');ok('333% creates 28 wide ribs with same image/UV, material, band and camera',density()==30 and count()==28 and state()==initial and diff(coarse,original)>.35)
  ok('Pitch is a display alias, not a new saved property',ev("!('ribScale' in current())"))
  ev("run('undo')");ok('Undo restores fine pitch',density()==200 and diff(stamp('fine-undo'),fine)<.45);ev("run('undo')");ok('Undo restores exact legacy density and scene',density()==75 and state()==initial);ev("run('redo');run('redo')");ok('Redo restores coarse',density()==30 and state()==initial)
  click('ribMode:full');ok('Pitch is also available for the whole surface',p.locator('#panel [data-bind=ribScale]').count()==1)
  click('part:1');ok('Lid has no body pitch setting',p.locator('#panel [data-bind=ribScale]').count()==0);click('part:0');click('ribMode:band')
  slider('ribScale',100);ok('100% maps back to the exact old default, 92 ribs',density()==100 and count()==92)
  slider('ribScale',333);ev('markDirty();saveStudio()');p.wait_for_function('!writing&&!dirty');p.reload();p.wait_for_function('window.studioStarted')
  ok('Cold reload preserved historical density, brand, zinc and component data',ev("projects.some(p=>p.frames.some(f=>f.s.items.some(o=>o.repeatMap===30&&!('ribScale' in o)&&o.catalogFinishId==='zinc'&&o.color==='#27857e'&&o.cap==='#c7ab64'&&o.ring==='#553b77')))"))
  ok('No page exception',not errors);(out/'receipt.json').write_text(json.dumps({'checks':checks,'errors':errors,'renderer':'ordinary Filament / Chromium / SwiftShader'},ensure_ascii=False,indent=2));c.close()
finally:h.terminate()
