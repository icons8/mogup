"""Exercise actual editor and renderer bridge in a fresh, offline Chromium profile.
Provider returns explicit fixture PNGs only. No real account, tunnel or owner app."""
from pathlib import Path
from io import BytesIO
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright
from PIL import Image, ImageDraw
import base64, os
root=Path(__file__).resolve().parents[1]
shots=Path(os.environ['MOGUP_IMAGE_QA_PROOF']) if os.environ.get('MOGUP_IMAGE_QA_PROOF') else None
if shots: shots.mkdir(parents=True,exist_ok=True)
calls=[]; errors=[]; providers=[]; limit=[]; dialogs=[]; panel=[]
def accept(d):
 dialogs.append(d.message); d.accept()
def serve(route):
 req=route.request; u=urlparse(req.url)
 if u.netloc!='127.0.0.1:49172':return route.abort()
 name=u.path.lstrip('/') or 'index.html'
 if name=='agent':return route.fulfill(json={'codex':'ready','providers':[{'id':'codex','name':'Codex','models':['fixture-model'],'imageGeneration':True},
  {'id':'mmx-minimax','name':'MiniMax','models':['chat'],'textOnly':True,'imageGeneration':True,'imageModel':'MiniMax-H3-Image','transparentImages':False,'paid':False}]})
 if name=='shoot/scoped':
  body=req.post_data_json; assert set(body)-{'provider'}=={'kind','idea','format','guide','products','floating'},set(body)
  if body.get('provider'):
   providers.append(body['provider'])
   if limit:return route.fulfill(status=429,json={'error':limit[0]})
  calls.append(body['kind']); guide=Image.open(BytesIO(base64.b64decode(body['guide']))).convert('RGB')
  if body['kind']=='frame': image=guide
  elif body['kind']=='background':
   image=Image.new('RGB',guide.size,'#286493');d=ImageDraw.Draw(image)
   for y in range(image.height):d.line((0,y,image.width,y),fill=(45,90+int(85*y/image.height),135+int(65*y/image.height)))
  else:
   image=Image.new('RGBA',(512,512),(0,0,0,0));d=ImageDraw.Draw(image)
   d.ellipse((40,40,472,472),fill='#E36F45');d.polygon([(256,75),(293,204),(424,256),(293,292),(256,427),(218,292),(84,256),(218,204)],fill='white')
  o=BytesIO();image.save(o,'PNG');return route.fulfill(body=o.getvalue(),content_type='image/png')
 if name in ('shoot/plan','shoot'):
  body=req.post_data_json;panel.append((name,body['provider'],body['model'],body.get('sender')))
  if name=='shoot/plan':return route.fulfill(json={'direction':'soft light'})
  return route.fulfill(body=base64.b64decode(body['images'][0]),content_type='image/jpeg')
 if req.method!='GET':return route.abort()
 candidate=root/name
 if not candidate.is_file() or root not in candidate.resolve().parents:return route.fulfill(status=404)
 return route.fulfill(path=candidate)
with sync_playwright() as pw:
 browser=pw.chromium.launch(headless=True,channel='chrome',args=['--disable-background-networking','--disable-sync'])
 p=browser.new_page(viewport={'width':1200,'height':810});p.set_default_timeout(60000)
 p.route('**/*',serve);p.on('dialog',accept);p.on('pageerror',lambda e:errors.append(str(e)))
 p.add_init_script('window.mogupLocalScene={listen:f=>window.testScene=f};')
 p.goto('http://127.0.0.1:49172');p.wait_for_function('window.studioStarted && connections.some(x=>x.imageGeneration)')
 ev=p.evaluate
 ev("createFromPrompt('Mug',['cup'])")
 p.wait_for_function("page==='editor'&&cur?.s?.items?.length>0")
 orig=ev('JSON.stringify(cur.s)')
 ev("""async()=>{window.g=await testScene('select',{visit:frameVisit});await testScene('grant',{document:g.value.document,write:true,image:false});window.summary=()=>testScene('scene_summary',{}).value}""")
 def shot(name):
  if shots:p.screenshot(path=shots/(name+'.png'))
 def submit(query):
  return ev("""q=>{const id=mogupGeneration.authorize(q,frameVisit);window.imageArgs={requestId:id,document:g.value.document,revision:summary().revision};return testScene('scene_generate_image',imageArgs)}""",query)
 def complete():
  p.wait_for_function("""()=>{window.lastImage=testScene('scene_generate_image',imageArgs);return !lastImage.ok||lastImage.value.generation!=='pending'}""",timeout=30000)
  return ev('lastImage')
 shot('01-original')
 for kind,q in [('background','Generate a light blue studio background'),('decal','Generate a sticker: a white star on an orange circle'),('frame','Generate a frame in the studio, keep the logo')]:
  x=submit(q);assert x['ok'] and x['value']['generation']=='pending',x
  x=complete();assert x['ok'] and x['value']['generation']=='applied',(kind,x,errors)
  shot('02-'+kind)
  if kind=='decal':assert ev("""()=>{const l=current().layers[extraKeys(current()).at(-1)];return l.sy/l.sx}""")==1.55
  assert ev("""()=>testScene('scene_undo_edit',{requestId:crypto.randomUUID(),document:g.value.document,revision:summary().revision}).ok""")
  assert ev('JSON.stringify(cur.s)')==orig
 # Drop response on local edit and refuse stale poll. No derived history or pixels inserted.
 old=ev('cur.history.length')
 assert submit('Generate a background')['ok']
 ev("change(s=>s.angle+=5)")
 p.wait_for_timeout(400)
 assert ev("!testScene('scene_generate_image',imageArgs).ok&&cur.history.length")==old
 assert ev("cur.s.mode!=='generate'")
 ev('mogupGeneration.cancelLocal()')
 # New owner prompt is cancellable even after the provider returned: no
 # detached callback may insert anything until another valid poll commits.
 before=ev('JSON.stringify(cur.s)')
 assert submit('Generate a background')['ok']
 p.wait_for_timeout(400)
 ev('mogupGeneration.cancelLocal()')
 assert not ev("testScene('scene_generate_image',imageArgs).ok")
 assert ev('JSON.stringify(cur.s)')==before and ev('cur.history.length')==old
 # An unauthorized UUID cannot start another provider request or read a pixel.
 assert not ev("testScene('scene_generate_image',{...imageArgs,requestId:crypto.randomUUID()}).ok")
 assert calls==['background','decal','frame','background','background'],calls
 assert ev("mogupGeneration.target('Can you generate an image?')===null")
 assert ev("mogupGeneration.target('Generate an image as a sticker')==='decal'")
 assert ev("mogupGeneration.target('Generate an image for the background')==='background'")
 # A hidden object and a previously uploaded photo must not enter the guide.
 ev("""()=>{const orig=frameGuide;window.guideFiltered=false;
 frameGuide=(base,bg)=>{window.guideFiltered=base.mode==='studio'&&base.items.every(o=>!o.hidden)
 &&!base.overlay&&!base.treatment&&!base.original;return orig(base,bg)};
 const c=document.createElement('canvas');c.width=8;c.height=8;customImages.set(203,c);
 change(s=>{s.mode='photo';s.bg=203;s.original={privateContent:'fixture'};const hidden=copy(current());hidden.hidden=true;s.items.push(hidden)})}""")
 # Exercise the actual ordinary Agent composer Send path, not just scene IPC.
 ev("modelIndex=connections.findIndex(c=>c.provider==='codex')")
 p.fill('#question','Generate a blue studio background')
 p.click('#send')
 p.wait_for_function("thread().at(-1)?.text?.includes('Image applied')&&!thread().at(-1)?.waiting")
 assert calls[-1]=='background' and len(calls)==6 and ev("cur.s.mode==='generate'&&guideFiltered")
 # Another image model takes the same path, and its own reason reaches the chat.
 assert not providers
 ev("modelIndex=connections.findIndex(c=>c.provider==='mmx-minimax')")
 def send(query):
  p.fill('#question',query);p.click('#send')
  p.wait_for_function("thread().at(-1)?.role==='assistant'&&!thread().at(-1).waiting")
  return ev('thread().at(-1).text')
 assert 'Image applied' in send('Generate a green studio background')
 assert providers==['mmx-minimax'] and 'MiniMax' in dialogs[-1] and ev("cur.history.at(-1).shoot.model")=='MiniMax-H3-Image'
 limit.append('The MiniMax limit is used up.');before=ev('JSON.stringify(cur.s)')
 answer=send('Generate a red studio background')
 assert limit[0] in answer and len(providers)==2 and ev('JSON.stringify(cur.s)')==before,answer
 # The Generate button of the panel: plan and image both go to the selected provider.
 ev("cur.idea='Morning light';cur.shootMode='frame';panel='shoot';inspector()");count=ev('cur.history.length')
 p.click('[data-do=shootNow]')
 p.wait_for_function("n=>cur.history.length>n&&!cur.rendering",arg=count)
 assert panel==[('shoot/plan','mmx-minimax','chat',None),('shoot','mmx-minimax','chat',None)],panel
 assert ev("cur.history.at(-1).shoot.model")=='MiniMax-H3-Image'
 # A sent request waits longer than the permission and in a hidden window, and is applied when the window is back.
 limit.clear();count=ev('cur.history.length')
 ev("""()=>{window.hid=false;Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>window.hid?'hidden':'visible'});window.realNow=Date.now}""")
 p.fill('#question','Generate a yellow studio background');p.click('#send')
 ev('hid=true;Date.now=()=>realNow()+360000');p.wait_for_timeout(1600)
 assert ev("thread().at(-1).waiting&&cur.history.length")==count and len(providers)==3
 ev('hid=false')
 p.wait_for_function("!thread().at(-1).waiting")
 assert 'Image applied' in ev('thread().at(-1).text') and ev('cur.history.length')==count+1
 ev('Date.now=realNow')
 # An edit during the wait still wins, and the answer mentions the charge.
 p.fill('#question','Generate a grey studio background');p.click('#send');ev('change(s=>{s.angle=(s.angle||0)+3})')
 p.wait_for_function("!thread().at(-1).waiting")
 assert 'may still be charged' in ev('thread().at(-1).text') and ev('cur.history.length')==count+1
 assert not errors,errors
 print('PASS: ordinary composer Send; 3 actual renderer commits, 3 exact undos, stale, unapproved and cancelled results denied; provider synthetic; no external network')
 browser.close()
