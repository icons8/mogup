"""Local pilot only. Launch MOGUP_TEST=1 pilot/pilot.command --remote-debugging-port=19386."""
from pathlib import Path
import base64, subprocess, sys, time
from playwright.sync_api import sync_playwright

out=Path('dist/evidence')
out.mkdir(exist_ok=True,parents=True)
def worker():
    return subprocess.run(['pgrep','-f',r'Blender .*--python .*/mogup-pt-[^/]+/cycles\.py -- .*/mogup-pt-'],capture_output=True,text=True).stdout.strip()

with sync_playwright() as pw:
    b=pw.chromium.connect_over_cdp('http://127.0.0.1:19386')
    p=b.contexts[0].pages[0]
    assert p.url=='http://127.0.0.1:43861/'
    # Do not make test cases in the primary pilot profile.
    commands=subprocess.check_output(['ps','-A','-o','command='],text=True)
    assert '/dist/pilot/test-profile' in commands and '--remote-debugging-port=19386' in commands
    ev=p.evaluate
    errors=[]
    p.on('pageerror',lambda err:errors.append(str(err)))
    def click(selector):
        p.locator(selector).first.click(timeout=15000)
    def write(name,url):
        (out/(name+'.png')).write_bytes(base64.b64decode(url.split(',')[1]))
    p.reload()
    p.wait_for_function('window.studioStarted',timeout=90000)
    click('[data-do="category:3"]')
    click('[data-do="folder:ampoule"]')
    click('[data-do="start:'+str(ev('vialIndex'))+'"]')
    assert ev("current().kind==='ampoule' && isMogupMark(current().logo) && cur.s.look==='white'")
    assert ev("caseScene('mampoule',{mark:mogupWhite},0).items[0].logo===mogupWhite")
    click('[data-do="tab:material"]')
    assert not p.locator('[data-do=frost]').count()
    assert p.locator('[data-bind=glassBlur]').first.get_attribute('aria-label')=='Interior blur'
    # A saved 0.2.32 preset has frost set but no PNG. It should match full-wall
    # frosting, even with an unrelated surface texture.
    assert ev("""()=>{
      for(const kind of ['ampouleSatin','glassCase','glassPanel']) {
        const s=startScene(kind), o=s.items[0]
        o.frost=true
        // Presets of that time had flat ink. Raised ink of new frames has a map of its own.
        for(const layer of Object.values(o.layers)) delete layer.press
        const [face,,,inside]=finalScene(s,320,8).items[0].surfaces
        if(!face.blur || face.blur!==inside.blur || face.detail || face.frost) return false
      }
      const o=startScene('ampouleSatin').items[0]
      Object.assign(o,{frost:true,bump:10})
      const atlas=finishAtlas(o)
      if(!atlas.data.every((v,i)=>i%4!==3 || v===255)) return false
      const mask=surface(2,1)
      mask.fillStyle='#fff'
      mask.fillRect(0,0,1,1)
      o.maskMap='test-frost'
      uploads.set(o.maskMap,mask.canvas)
      try {
        const pixels=finishAtlas(o).data
        return frostMask(o) && pixels[3]===255 && pixels[4095]===0
      } finally { uploads.delete(o.maskMap) }
    }""")
    ev("draw()")
    for key in ['baseScale','wallScale']:
        slider=p.locator('input[data-bind="'+key+'"]').first
        for value in [30,180,100]:
            slider.evaluate("(e,v)=>{e.value=v;for(const type of ['input','change']) e.dispatchEvent(new Event(type,{bubbles:true}))}",value)
            assert ev('current().'+key)==value
    click('[data-do="popup:back"]')
    click('[data-do=glassGrid]')
    assert ev("cur.s.bg===7 && cur.s.mode==='photo'")
    if not p.locator('[data-do=glassGrid]').count():click('[data-do="popup:back"]')
    click('[data-do=glassGrid]')
    assert ev("cur.s.bg===6 && cur.s.mode==='studio'")
    if ev('pop'):click('[data-do="popup:back"]')
    print('catalogue, replaceable logo, thickness, grid OK',flush=True)
    snapshot=ev('JSON.stringify(cur.s)')
    if '--gpu' in sys.argv:
        # On a solid ground the camera must not see the edge of the lighting plane.
        result=ev("""async()=>{
          const s=startScene('glassCase')
          s.ground='#c9deea'
          const data=finalScene(s,520,8)
          Object.assign(data,{viewport:true,singlePass:true,rgbOnly:true})
          const frame=await renderCycles(data,new AbortController().signal)
          const img=new Image()
          img.src=frame.url
          await img.decode()
          const c=surface(data.width,data.height)
          c.drawImage(img,0,0)
          draw()
          return [5,85,145].map(y=>Array.from(c.getImageData(4,y,1,1).data))
        }""")
        assert all(max(abs(a-b) for a,b in zip(pixel,[201,222,234,255]))<6 for pixel in result),result
        print('grounded glass background OK',result,flush=True)
    simple='[data-do="rt:simple"]'
    cycles='[data-do="rt:cycles"]'
    assert p.locator('#rtModes button').count()==3
    click('header [data-do=export]')
    assert not p.is_checked('#exportRT')
    click('#exportRT')
    assert p.is_checked('.export-list input') and not p.is_disabled('[data-export=start]')
    p.keyboard.press('Escape')
    assert ev("rtMode===''")
    if '--gpu' in sys.argv:
        def glass_color():
            return ev("""Array.from(photo.getContext('2d').getImageData(
                Math.floor(photo.width*.48), Math.floor(photo.height*.62), 1,1).data.slice(0,3))""")
        studio=glass_color()
        click(simple)
        p.wait_for_function("rtFrames.simple?.done",timeout=420000)
        assert ev("(i=>(i.naturalWidth??i.width)===cur.s.w && (i.naturalHeight??i.height)===cur.s.h)(rtFrames.simple.img)")
        assert max(abs(a-b) for a,b in zip(studio,glass_color()))<25
        assert ev("Array.from(photo.getContext('2d').getImageData(4,4,1,1).data)")==[246,245,242,255]
        click(cycles)
        click('header [data-do=export]')
        assert p.is_checked('#exportRT') and ev('!rtJob')
        click('[data-export=start]')
        for i in range(100):
            if worker():break
            time.sleep(.1)
        assert worker()
        click('[data-export=cancel]')
        p.wait_for_function('!activeExports')
        assert not p.is_visible('#exportDone')
        p.keyboard.press('Escape')
        click(simple)
        assert ev("rtMode==='simple' && !!rtJob && photo.dataset.renderer==='studio'")
        click('[data-do="rt:off"]')
        assert ev("rtMode==='' && !rtJob")
        for i in range(100):
            if not worker():break
            time.sleep(.05)
        assert not worker()
    assert snapshot==ev('JSON.stringify(cur.s)')
    click('[data-do=final]')
    assert ev("document.querySelector('#ptSave').disabled")
    if '--gpu' in sys.argv:
        assert not worker()
        click('#ptStart')
        for i in range(80):
            if worker():break
            time.sleep(.1)
        assert worker()
        t=time.monotonic()
        click('#ptStart')
        for i in range(80):
            if not worker():break
            time.sleep(.05)
        assert not worker()
        print('cancel, worker exit',round(time.monotonic()-t,3),flush=True)
        t=time.monotonic()
        click('#ptStart')
        p.wait_for_function("document.querySelector('#ptStart').textContent==='Start final'",timeout=420000)
        print('UI elapsed',round(time.monotonic()-t,2),ev("document.querySelector('#pt').innerText"),flush=True)
        assert ev("!document.querySelector('#ptSave').disabled")
        write('mogup-pt',ev("document.querySelector('#pt img').src"))
        p.screenshot(path=str(out/'mogup-final.png'))
        click('#ptStudio')
        assert ev("document.querySelector('#ptSave').disabled")
        click('#ptResult')
        assert ev("!document.querySelector('#ptSave').disabled")
        previous=ev("document.querySelector('#pt img').src")
        click('#ptStart')
        for i in range(100):
            if worker():break
            time.sleep(.1)
        assert worker()
        click('#ptStart')
        assert ev("!document.querySelector('#ptSave').disabled && document.querySelector('#pt img').src") == previous
        print('previous image retained after cancel')
        p.keyboard.press('Escape')
        click('[data-do=final]')
        assert ev("!document.querySelector('#ptSave').disabled")
    assert snapshot==ev('JSON.stringify(cur.s)')
    p.keyboard.press('Escape')
    if '--gpu' in sys.argv:
        ev('change(s=>s.angle+=5)')
        click('[data-do=final]')
        assert ev("document.querySelector('#ptSave').disabled")
        p.keyboard.press('Escape')
    # Live RT survives navigation and a real right-button orbit, even on Eco.
    click('[data-do=settings]')
    click('[data-do="settings:render"]')
    live=p.locator('[data-role=realtime]')
    live.check()
    p.keyboard.press('Escape')
    assert ev("rtMode==='cycles' && localStorage.getItem('mogup-rt-mode')==='cycles'")
    # A single frame has no list of frames: the way out is the library, the way back is its draft.
    click('[data-do=home]')
    click('#frameSaveDraft')
    p.wait_for_function("page==='projects'")
    click('[data-do=myDrafts]')
    # The latest draft is first. Its number depends on what else the profile holds.
    click('.recentCase [data-do^="project:"]')
    p.wait_for_function("page==='editor'")
    session=ev("rtJob?.live")
    assert session and ev("rtMode==='cycles' && !models[0].gpu.preview")
    quality=ev("viewQuality")
    ev("viewQuality='eco'")
    rect=p.locator('#photo').bounding_box()
    x,y=rect['x']+rect['width']/2,rect['y']+rect['height']/2
    # Clicking the glass must never tint its absorbing volume. Compare
    # the actual model, without the handles in the DOM overlay.
    tint=ev('models[0].gpu.surfaces[0].tint')
    p.mouse.click(x,y-rect['height']*.15)
    assert ev("selected==='object' && part===0")
    assert ev('models[0].gpu.surfaces[0].tint')==tint
    p.mouse.click(rect['x']+rect['width']*.08,y)
    assert ev("!selected && rtJob.live")==session
    angle=ev('cur.s.angle')
    p.mouse.move(x,y)
    p.mouse.down(button='right')
    try:
        for offset in [29,53,76]:
            p.mouse.move(x+offset,y+12)
            ev('()=>new Promise(requestAnimationFrame)')
            assert ev("cur.s.angle!=="+str(angle)+" && rtMode==='cycles' && !rtJob.pose")
            assert ev("rtJob.live")==session
            # The 3D view of this very camera is on the canvas, never the old frame.
            assert ev("photo.dataset.renderer==='studio' && photo.dataset.frameState==='pending' && !models[0].gpu.preview")
    finally:
        p.mouse.up(button='right')
        p.evaluate('q=>viewQuality=q',quality)
    assert ev('rtJob.live')==session
    assert ev("!rtJob.signal.aborted")
    if '--gpu' in sys.argv:
        ev("draw()")
        p.wait_for_function("rtFrames.cycles?.done",timeout=420000)
        session=ev("rtJob.live")
        pid=worker()
        assert pid
        ev("cur.s.angle+=12; current().yaw+=15; draw(true)")
        assert ev("rtJob.live")==session and ev("!rtFrames.cycles && photo.dataset.frameState==='pending'")
        ev("cur.s.angle-=6; draw(true); cur.s.angle-=6; draw()")
        assert ev("rtJob.live")==session and ev("rtJob.sent.samples===1 && rtJob.sent.renderScale===50")
        p.wait_for_function("rtFrames.cycles?.lowRes && !rtFrames.cycles.denoised",timeout=180000)
        p.wait_for_function("rtFrames.cycles?.frame===16 && !rtFrames.cycles.denoised",timeout=180000)
        assert ev("(i=>(i.naturalWidth??i.width)===cur.s.w && (i.naturalHeight??i.height)===cur.s.h)(rtFrames.cycles.img)")
        p.wait_for_function("rtFrames.cycles?.done && rtFrames.cycles.denoised",timeout=420000)
        assert ev("rtFrames.cycles.frame===32 && photo.width===cur.s.w && photo.height===cur.s.h")
        assert ev('rtJob.live')==session and worker()==pid
        assert ev("(i=>(i.naturalWidth??i.width)===cur.s.w && (i.naturalHeight??i.height)===cur.s.h)(rtFrames.cycles.img)")
        assert ev("photo.dataset.renderer==='cycles' && photo.dataset.frameState==='current'")
    # A refused render must leave the 3D view and must not loop on one pose.
    attempts=[]
    def unavailable(route):
        attempts.append(1)
        route.fulfill(status=503,body='Cycles unavailable')
    p.route('**/render/final',unavailable)
    try:
        ev("stopRT(); cur.s.angle+=1; draw()")
        p.wait_for_function("rtFrames.failed==='cycles'",timeout=15000)
        ev("draw(); cur.s.angle+=2; draw(true)")
        assert ev("rtMode==='cycles' && photo.dataset.renderer==='studio' && !rtJob")
        assert len(attempts)==1
    finally:
        p.unroute('**/render/final',unavailable)
    click('[data-do="rt:off"]')
    assert ev("!rtJob && !rtMode && !photo.dataset.renderer")
    assert not errors,errors
    print('OK')
