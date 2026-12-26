"""Actual editor chrome and generation lifecycle; only local fixture providers."""
import os, base64
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from functools import partial
from threading import Thread
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[2]
out = Path(os.environ['MOGUP_MOTION_PROOF']) if os.getenv('MOGUP_MOTION_PROOF') else None
if out: out.mkdir(parents=True, exist_ok=True)
class Static(SimpleHTTPRequestHandler):
    def log_message(self,*args): pass
class LocalHTTP(ThreadingHTTPServer):
    request_queue_size = 128  # the editor requests its scripts in a parallel startup burst
http=LocalHTTP(('127.0.0.1',0), partial(Static,directory=str(root)))
Thread(target=http.serve_forever,daemon=True).start()
host='127.0.0.1:'+str(http.server_port)
jobs, errors = [], []
def serve(route):
    req = route.request
    u = urlsplit(req.url)
    if u.netloc != host: return route.abort()
    name = u.path.lstrip('/') or 'index.html'
    if name == 'agent': return route.fulfill(json={'codex':'ready','providers':[{'id':'codex','name':'Codex','models':['gpt-6.2-sol'],'imageGeneration':True}]})
    if name == 'shoot/plan': return route.fulfill(json={'direction':'Studio','imagePrompt':'Studio'})
    if name in ('shoot','shoot/scoped'):
        jobs.append(route)
        return
    target = root/name
    if req.method!='GET' or not target.is_file() or root not in target.resolve().parents: return route.fulfill(status=404)
    return route.continue_()

with sync_playwright() as pw:
    b = pw.chromium.launch(channel='chrome',args=['--disable-background-networking','--disable-sync','--use-angle=swiftshader','--enable-unsafe-swiftshader'])
    p = b.new_page(viewport={'width':1280,'height':760})
    p.set_default_timeout(60000)
    p.route('**/*',serve)
    p.on('dialog',lambda d:d.accept())
    p.on('pageerror',lambda e:(errors.append(str(e)),print('renderer error:',e,flush=True)))
    p.on('requestfailed',lambda r:print('asset failed:',urlsplit(r.url).path,r.failure,flush=True) if r.url.startswith('http://'+host) else None)
    print('Loading editor',flush=True);p.goto('http://'+host,wait_until='domcontentloaded',timeout=90000)
    p.wait_for_function('window.studioStarted && connections.some(x=>x.imageGeneration)')
    print("Editor loaded",flush=True);ev=p.evaluate
    ev("createFromPrompt('Mug',['cup'])")
    p.wait_for_function("page==='editor' && cur?.s?.items?.length")
    surface=p.locator('mogup-take-surface')
    trigger=p.locator('.shootOpen')
    moving="document.querySelector('.takeRim i').getAnimations().length>0"
    assert not ev(moving)
    trigger.focus();p.keyboard.press('Enter')
    p.wait_for_selector('#takeStrip')
    trigger.focus();p.keyboard.press('Tab')
    assert ev("document.activeElement.dataset.do==='shootOpen:new'")
    def geometry():
        p.wait_for_function("document.querySelector('#takeSilhouette')?.hasAttribute('d')")
        ev("Promise.all($('#takeStrip').getAnimations().map(a=>a.finished))")
        assert ev("""()=>{const a=$('#takeStrip').getBoundingClientRect(),b=$('.shootOpen').getBoundingClientRect();
          const c=$('mogup-take-surface').getBoundingClientRect();return a.left>=0 && b.right<=innerWidth &&
           Math.abs(a.right-b.right)<1 && Math.abs(b.top-a.bottom)<=2 && a.top>=0 && Math.abs(c.bottom-b.bottom)<1 &&
           getComputedStyle($('#takeStrip')).boxShadow==='none' && !!$('#takeSilhouette').getAttribute('d')}"""),ev("""['#takeStrip','.shootOpen','mogup-take-surface'].map(k=>[k,$(k).getBoundingClientRect().toJSON(),getComputedStyle($(k)).boxShadow])""")
    def shot(name):
        if out: surface.screenshot(path=out/(name+'.png'),animations='allow')
    geometry()
    ev("document.documentElement.dataset.theme='light'");p.wait_for_timeout(300);shot('01-open-light')
    ev('toggleTheme()'); assert ev("document.documentElement.dataset.theme==='dark'"); geometry();shot('02-open-dark');ev('toggleTheme()')
    p.keyboard.press('Escape')
    assert trigger.get_attribute('aria-expanded')=='false'
    # Run the real submit code; retain its stubbed image response while taking evidence.
    ev("modelIndex=connections.findIndex(c=>c.provider==='codex'); writerId=connections[modelIndex].model; cur.idea='Studio background'; cur.shootMode='background'; void shootFrame()")
    p.wait_for_function(moving)
    p.wait_for_timeout(500)
    geometry();print('Provider stages',len(jobs),flush=True);assert len(jobs)==1
    # Three small stars, each twinkling at its own pace.
    assert ev("$('.shootOpen .sparks').getBoundingClientRect().width<=24")
    assert ev("new Set($('.shootOpen .sparks').getAnimations({subtree:true}).map(a=>a.effect.getTiming().duration)).size===3")
    # The motion may only touch what the compositor can move.
    assert ev("""$('mogup-take-surface').getAnimations({subtree:true}).filter(a=>a.animationName?.startsWith('take'))
      .every(a=>a.effect.getKeyframes().every(k=>Object.keys(k).every(p=>['transform','opacity','offset','computedOffset','easing','composite'].includes(p))))""")
    if out:
        for i in range(14):
            # Capture deterministic points in a single live CSS animation cycle.
            ev("(t)=>{for(const a of $('mogup-take-surface').getAnimations({subtree:true})){if(a.animationName){a.pause();a.currentTime=t}}}",i*150)
            shot('motion-%02d'%i)
    p.emulate_media(reduced_motion='reduce')
    assert not ev(moving)
    assert ev("getComputedStyle($('.takeGlow')).display!=='none'")
    assert not ev("$('.shootOpen .sparks').getAnimations({subtree:true}).length")
    p.emulate_media(reduced_motion='no-preference')
    p.set_viewport_size({'width':850,'height':630})
    p.wait_for_timeout(100);geometry()
    jobs.pop().fulfill(status=502,json={'error':'Fixture unavailable'})
    p.wait_for_function("!cur.rendering && !document.querySelector('mogup-take-surface').hasAttribute('data-running')")
    assert 'Error' in trigger.get_attribute('title')
    # Explicit authorization by itself is not a job, and cancel stops the indicator.
    ev("window.key=mogupGeneration.authorize('Generate a background',frameVisit)")
    assert not ev(moving)
    ev("window.binding={document:'fixture',revision:1,visit:frameVisit}; mogupGeneration.step(key,binding)")
    p.wait_for_function(moving);p.wait_for_timeout(150)
    ev('mogupGeneration.cancelLocal()')
    assert not ev(moving)
    if jobs: jobs.pop().abort()
    # Ordinary image success + post-completion idle drawer.
    ev("void shootFrame()")
    p.wait_for_function(moving);p.wait_for_timeout(300)
    print('Provider stages',len(jobs),flush=True);assert len(jobs)==1
    img=base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAIAAAD8GO2jAAAANklEQVR4nO3NMQEAMAjEwKfmaqs6UFsJYWHLCUjqvs6ms1qPgwEHyAFygBwgB8gBcoAcIAchH0Y5AaFC34/WAAAAAElFTkSuQmCC')
    jobs.pop().fulfill(content_type='image/png',body=img)
    p.wait_for_function('!cur.rendering')
    assert not ev(moving)
    assert ev("cur.history.some(v=>v.shoot)")
    if trigger.get_attribute('aria-expanded')!='true': trigger.click()
    geometry()
    assert not errors,errors
    print('PASS: real editor; joined outline; keyboard; narrow; idle, image request, error, cancel, success, reduced motion')
    b.close()
