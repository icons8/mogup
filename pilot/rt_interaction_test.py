"""Isolated editor UI regression test (headless software GL, not packaged Windows GPU QA).
Usage: python pilot/rt_interaction_test.py --electron /path/to/electron --context-loss --out /tmp/mogup-rt-evidence
Omit --electron for installed Chromium with desktop UA. Both launch a fresh test profile.
Optional --reference: production Blender worker, explicit CPU device policy, 128 spp with denoising disabled.
Optional --coat-zero: direct test fixture override; no product scene or shader is changed on disk.
"""
from pathlib import Path
import argparse, base64, json, os, shutil, subprocess, tempfile, time, threading, socket, uuid
from contextlib import contextmanager
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from functools import partial
from playwright.sync_api import sync_playwright
from PIL import Image, ImageChops, ImageStat

root=Path(__file__).resolve().parents[1]
args=argparse.ArgumentParser()
args.add_argument('--out',type=Path,default=Path('/tmp/mogup-rt-evidence'))
args.add_argument('--reference',action='store_true')
args.add_argument('--electron',type=Path,help='Existing Electron executable; launch isolated headless software target when Chromium unavailable')
args.add_argument('--context-loss',action='store_true',help='Test real WEBGL_lose_context only after normal checks')
args.add_argument('--coat-zero', action='store_true',help='Test only: override coat weight before constructing new live materials')
args.add_argument('--capture-only',action='store_true',help='Only capture paired fixtures, using direct test state setup')
args.add_argument('--no-ui-screenshots',action='store_true',help='Skip compositor screenshots on unsupported offscreen drivers')
opt=args.parse_args()
out=opt.out; out.mkdir(parents=True,exist_ok=True)
ThreadingHTTPServer.request_queue_size=128   # the page asks for all its scripts at once; the usual 5 are refused on a busy computer
server=ThreadingHTTPServer(('127.0.0.1',0),partial(SimpleHTTPRequestHandler,directory=str(root)))
threading.Thread(target=server.serve_forever,daemon=True).start()
url=f'http://127.0.0.1:{server.server_port}/'
results=[]
def check(name,ok):
    results.append({'name':name,'pass':bool(ok)})
    print(name, bool(ok),flush=True)
    (out/'checks.json').write_text(json.dumps(results,indent=2))
    assert ok,name
def png(path,data):
    path.write_bytes(base64.b64decode(data.split(',',1)[1]))
scenes=[]
@contextmanager
def isolated_browser():
    with sync_playwright() as pw, tempfile.TemporaryDirectory(prefix='mogup-qa-profile-') as profile:
        if not opt.electron:
            with pw.chromium.launch_persistent_context(profile,executable_path=shutil.which('chromium') or shutil.which('google-chrome'),
                headless=True,args=['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'],
                viewport={'width':1440,'height':900},user_agent='Mozilla/5.0 Chrome/131.0.0.0 Electron/33.0.0') as ctx:
                yield ctx
            return
        marker='mogup-qa-'+uuid.uuid4().hex
        with socket.socket() as sock:
            sock.bind(('127.0.0.1',0))
            port=sock.getsockname()[1]
        script=Path(profile)/'offscreen.cjs'
        script.write_text("""
const {app,BrowserWindow}=require('electron');
app.setPath('userData',process.env.MOGUP_QA_PROFILE);
for(const [k,v] of [['headless',null],['ozone-platform','headless'],['use-angle','swiftshader'],['use-gl','angle'],['enable-unsafe-swiftshader',null]])
  app.commandLine.appendSwitch(k,v===null?'':v);
app.whenReady().then(()=>{
  const win=new BrowserWindow({width:1440,height:900,show:false,webPreferences:{offscreen:true}});
  global.win=win;
  win.loadURL('data:text/html,<title>'+process.env.MOGUP_QA_MARKER+'</title>');
});
""")
        with (out/'offscreen-electron.log').open('w') as log:
            proc=subprocess.Popen([str(opt.electron.resolve()),'--no-sandbox','--headless','--ozone-platform=headless',
                '--disable-gpu-sandbox',f'--remote-debugging-port={port}',str(script)],
                env={**os.environ,'MOGUP_QA_PROFILE':profile,'MOGUP_QA_MARKER':marker},stdout=log,stderr=subprocess.STDOUT)
            try:
                # Connect only to an ephemeral loopback port and require a unique test target.
                for _ in range(30):
                    if proc.poll() is not None: raise RuntimeError('isolated Electron exited')
                    try:
                        browser=pw.chromium.connect_over_cdp(f'http://127.0.0.1:{port}',timeout=1000)
                        break
                    except Exception: time.sleep(.5)
                else: raise RuntimeError('isolated Electron CDP unavailable')
                ctx=browser.contexts[0]
                page=ctx.pages[0]
                page.wait_for_function("(marker)=>document.title===marker",arg=marker,timeout=15000)
                assert len(ctx.pages)==1, 'unexpected target'
                yield ctx
            finally:
                proc.terminate()
                try: proc.wait(timeout=5)
                except subprocess.TimeoutExpired: proc.kill();proc.wait()

with isolated_browser() as ctx:
    p=ctx.pages[0]; p.set_viewport_size({'width':1440,'height':900}); ev=p.evaluate; errors=[]; requests=[]
    p.on('pageerror',lambda err:errors.append(str(err)))
    p.on('console',lambda msg:print('console',msg.type,msg.text[:1000],flush=True) if msg.type in ['error','warning'] else None)
    def unavailable(route):
        requests.append(route.request.post_data_json.get("devicePolicy"))
        route.fulfill(status=503,body='TEST: Cycles GPU unavailable')
    p.route('**/*',lambda route: route.continue_() if route.request.url.startswith(url) else route.abort())
    p.route('**/render/final',unavailable)
    p.goto(url)
    p.wait_for_function('window.studioStarted',timeout=120000)
    print('startup',ev('window.studioStarted'),ev('document.body.innerText.slice(0,1000)'),ev('!!document.createElement("canvas").getContext("webgl2")'),flush=True)
    assert ev('window.studioStarted') is True
    (out/'environment.json').write_text(json.dumps({'userAgent':ev('navigator.userAgent'),'softwareGL':True,'editorGit':subprocess.check_output(['git','rev-parse','HEAD'],cwd=root,text=True).strip() if (root/'.git').exists() else 'archived baseline'},indent=2))
    if opt.coat_zero: ev('surfaceCoat=()=>0')
    # Fixture setup with built-in scene data; subsequent controls are real clicks/drags.
    ev("viewQuality='eco';beginProject(startScene('cup',null,400,300))")
    ev("Object.assign(cur.s.items[0],{gloss:100,metal:10});draw()")
    def click(sel): p.locator(sel).first.click(timeout=60000)
    print('viewport',ev('[innerWidth,innerHeight]'),p.locator('#rtModes').bounding_box(),flush=True)
    def state(mode):
        return ev("({mode:rtMode,trace:models.every(m=>!m.gpu.preview)&&['cycles','studio'].includes(photo.dataset.renderer),size:[photo.width,photo.height],stored:localStorage.getItem('mogup-rt-mode')})")
    def active(mode):
        s=state(mode)
        return chosen(mode) and s['trace'] and s['size']==[400,300]
    def chosen(mode):
        s=state(mode)
        return s['mode']==mode and s['stored']==mode and p.locator(f'#rtModes [aria-pressed][data-do="rt:{mode}"]').get_attribute('aria-pressed')=='true'
    def settled(mode):
        # The full frame comes after the release or after a pause that grows with the drawing time.
        for _ in range(120):
            if active(mode): return True
            p.wait_for_timeout(250)
        print('not settled',state(mode),flush=True)
        return False
    if not opt.capture_only:
        click('#rtModes [aria-pressed][data-do="rt:simple"]')
        p.wait_for_function("rtFrames.failed==='simple'",timeout=60000)
        check('simple stays active after refinement refusal',active('simple'))
        if not opt.no_ui_screenshots: p.screenshot(path=str(out/'01-simple-refused.png'),timeout=120000)
        check('refusal visible',p.locator('#rtSetup').is_visible())
        n=len(requests); ev('draw();draw()'); p.wait_for_timeout(400)
        check('same-state refusal does not loop',len(requests)==n)
        click('#rtModes [aria-pressed][data-do="rt:cycles"]')
        p.wait_for_function("rtFrames.failed==='cycles'",timeout=60000)
        check('cycles stays active',active('cycles'))
        click('#rtModes [aria-pressed][data-do="rt:cycles"]')
        check('repeat active dock click keeps mode',active('cycles'))
        r=p.locator('#photo').bounding_box(); x=r['x']+r['width']*.47; y=r['y']+r['height']*.43
        def drag(button,dx,dy):
            p.mouse.move(x,y);p.mouse.down(button=button)
            try:
                p.mouse.move(x+dx,y+dy,steps=3)
                p.wait_for_timeout(250)
                # A moving camera shows the light 3D view; the live render itself waits for the release.
                check(f'{button} drag keeps RT chosen',chosen('cycles'))
            finally:p.mouse.up(button=button)
            check(f'{button} drag RT active after release',settled('cycles'))
        angle=ev('cur.s.angle'); drag('right',46,18)
        check('orbit changes angle',ev('cur.s.angle')!=angle)
        pan=ev('[cur.s.cameraX,cur.s.cameraY,cur.s.cameraZ,cur.s.px,cur.s.py]')
        drag('middle',22,17)
        check('pan changes camera',ev('[cur.s.cameraX,cur.s.cameraY,cur.s.cameraZ,cur.s.px,cur.s.py]')!=pan)
        zoom=ev('cur.s.zoom'); p.mouse.move(x,y); p.mouse.wheel(0,-128); p.wait_for_timeout(350)
        check('wheel changes zoom, RT active',ev('cur.s.zoom')!=zoom and settled('cycles'))
        click('[data-do="object:0"]')
        check('selection RT active',active('cycles'))
        if not opt.no_ui_screenshots: p.screenshot(path=str(out/'02-after-interactions.png'),timeout=120000)
        click('[data-do=settings]'); click('[data-do="settings:render"]')
        check('settings toggle reflects dock',p.locator('[data-role=realtime]').is_checked())
        if ev('editableCyclesDevice()'):
            device=p.locator('[data-role="cycles-device"]')
            check('native device preference defaults Auto',device.input_value()=='auto')
            device.select_option('cpu')
            check('CPU selection persists without switching active RT',ev("cyclesPreference()==='cpu' && rtMode==='cycles'"))
        else:
            check('no editable Cycles device on this platform',not p.locator('[data-role="cycles-device"]').count())
        p.keyboard.press('Escape')
        check('settings exit keeps mode',active('cycles'))
        p.reload(wait_until='commit',timeout=120000);p.wait_for_function('window.studioStarted',timeout=120000)
        check('reload preserves mode',ev("rtMode==='cycles' && localStorage.getItem('mogup-rt-mode')==='cycles'"))
        print('page after reload',ev('page'),flush=True)
        if ev('editableCyclesDevice()'):
            check('device selection survives reload',ev("cyclesPreference()==='cpu'"))
    else: ev("setRT('cycles');draw()")
    # Collect raw paired evidence on controlled fixtures, 400x300 exact pose.
    for name,kind in ([('mug','cup')] if opt.coat_zero else [('mug','cup'),('glass','ampoule')]):
        ev(f"beginProject(startScene('{kind}',null,400,300))")
        if name=='mug': ev("Object.assign(cur.s.items[0],{gloss:100,metal:10});draw()")
        else: ev("Object.assign(cur.s.items[0],{glass:true,gloss:90,color:'#73b5b3',density:80});draw()")
        p.wait_for_timeout(1000)
        check(name+' live tracing',active('cycles'))
        png(out/(name+'-filament.png'),ev('photo.toDataURL()'))
        data=ev("()=>{const d=finalScene(cur.s,cur.s.w,32,false,true);d.flatPlate=!d.alpha&&!d.plate;d.singlePass=true;return d}")
        folder=out/name;folder.mkdir(exist_ok=True)
        (folder/'shot.json').write_text(json.dumps(data))
        check(name+' identifies preview transform',data.get('display',{}).get('previewTone')=='ACES_LEGACY')
        scenes.append((name,folder))
        if not opt.no_ui_screenshots: p.screenshot(path=str(out/(name+'-ui.png')),timeout=120000)
    if not opt.capture_only and ev('editableCyclesDevice()'):
        check('actual selected CPU sent by editor on new RT request','cpu' in requests)
    if opt.capture_only: ev("setRT('');draw()")
    else: click('#rtModes [aria-pressed][data-do="rt:off"]')
    check('explicit off clears tracing',ev("!rtMode && !rtJob && !photo.dataset.renderer"))
    if opt.context_loss:
        ev("setRT('cycles');draw()")
        before=ev('photo.toDataURL()')
        if not opt.no_ui_screenshots: p.screenshot(path=str(out/'context-before-loss.png'),timeout=120000)
        lost=ev("()=>{const ext=render.canvas.getContext('webgl2').getExtension('WEBGL_lose_context');if(!ext)return false;ext.loseContext();return true}")
        check('WebGL context loss injection available',lost)
        p.wait_for_function('render.unavailable()',timeout=30000)
        check('lost context preserves mode',ev("rtMode==='cycles' && localStorage.getItem('mogup-rt-mode')==='cycles'"))
        check('lost context preserves last image',ev('photo.toDataURL()')==before)
        check('lost context has visible status',p.locator('#rtSetup').is_visible() and ev("/GPU/.test($('#rtSetup').textContent)"))
        if not opt.no_ui_screenshots: p.screenshot(path=str(out/'context-lost.png'),timeout=120000)
    check('no page errors',not errors)
server.shutdown()
if opt.reference:
    script=root/'pilot/cycles.py'
    blender_version=subprocess.check_output(['blender','--version'],text=True).splitlines()[0]
    live_backend='Electron offscreen ANGLE/SwiftShader' if opt.electron else 'Chromium ANGLE/SwiftShader, desktop UA'
    for name,folder in scenes:
        shot=folder/'shot.json'
        shot.write_text(json.dumps(dict(json.loads(shot.read_text()),devicePolicy='cpu',samples=128,denoise=False,singlePass=True)))
        with (folder/'blender.log').open('w') as log:
            subprocess.run(['blender','-b','--factory-startup','--disable-autoexec','--python-exit-code','1','-t','8','--python',str(script),'--',str(folder)],stdout=log,stderr=subprocess.STDOUT,check=True,timeout=300)
        raw=Image.open(folder/'result.png').convert('RGBA')
        raw.save(out/(name+'-cycles-raw.png'))
        d=json.loads((folder/'shot.json').read_text())
        if d['flatPlate']:
            merged=Image.new('RGBA',raw.size,d['background']);merged.alpha_composite(raw)
        else: merged=raw
        merged.save(out/(name+'-cycles.png'))
        live=Image.open(out/(name+'-filament.png')).convert('RGB')
        delta=ImageChops.difference(live,merged.convert('RGB'))
        stats=ImageStat.Stat(delta)
        (out/(name+'-metrics.json')).write_text(json.dumps({'size':live.size,'MAE_RGB':stats.mean,'RMS_RGB':stats.rms,'cycles':blender_version+' CPU 128 spp no denoise; raw render, swatch alpha composite only','live':live_backend},indent=2))
        panel=Image.new('RGB',(live.width*2,live.height));panel.paste(live,(0,0));panel.paste(merged.convert('RGB'),(live.width,0));panel.save(out/(name+'-pair.png'))
