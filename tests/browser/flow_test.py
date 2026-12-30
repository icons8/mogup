"""End-to-end interaction in a fresh Chromium profile. No API keys or server."""
from pathlib import Path
from base64 import b64encode
from playwright.sync_api import sync_playwright
from io import BytesIO
from zipfile import ZipFile
from PIL import Image, ImageDraw


def artwork(name, fill):
    image = Image.new('RGBA', (190, 96), (255, 255, 255, 0))
    draw = ImageDraw.Draw(image)
    draw.rectangle((0, 0, 94, 95), fill='#232d51')
    draw.ellipse((95, 0, 189, 95), fill=fill)
    stream = BytesIO()
    image.save(stream, format='PNG')
    return dict(name=name, mimeType='image/png', buffer=stream.getvalue())


def unfold(page, action):
    """Open the panel group that holds a button, by its heading, as a person would."""
    if page.locator(f'[data-do="{action}"]:visible').count():
        return
    group = page.locator('#panel details.sceneGroup:not([open])').filter(has=page.locator(f'[data-do="{action}"]'))
    if group.count():
        group.first.locator('> summary').click()


def run(page):
    page.set_default_timeout(9000)
    errors = []
    page.on('pageerror', lambda e: errors.append(e))
    page.goto(Path(__file__).resolve().parents[2].joinpath('index.html').as_uri())
    assert page.evaluate("""() => {
      const old = Object.keys(retiredModels)
      return [...samples,...sets,...variants].every(s => s.items.every(o => !old.includes(o.kind))) &&
        ['keyHeart', 'keyRound', 'keyMotel', 'tabletAir'].every(id => samples.some(s => s.items[0].kind === id)) &&
        old.every(id => promptKinds(id)[0] === retiredModels[id] && startScene(id).items[0].kind === retiredModels[id]) &&
        [...restorePicks(['s5','mtablet','v14'])].join() === 'mkeyRound,mtabletAir,mphone18Pro'
    }""")

    def control(action):
        return page.locator('[data-do="' + action + '"]:visible').last

    def click(action):
        unfold(page, action)
        control(action).click()

    def upload(action, file):
        with page.expect_file_chooser() as event:
            click(action)
        event.value.set_files(file)

    def saved():
        page.wait_for_function('!dirty && !writing && !failure')

    def request(text):
        page.locator('#question').fill(text)
        page.locator('#send').click()

    def export(fmt):
        click('export')
        page.locator(f'[data-export="{fmt}"]').click()
        with page.expect_download(timeout=45000) as download:
            page.locator('[data-export="start"]').click()
        click('close')
        return download.value.path()

    evaluate = page.evaluate
    assert page.locator('#chat.intro #question').is_visible()
    assert page.is_hidden('#toggle')
    assert page.locator('header [data-do=startCase]').inner_text().strip()=='New case'
    assert page.locator('.homeCases h2').all_text_contents()==['Materials','Popular mockups']
    assert page.locator('.homeCases .homeCollection .product').count()==3
    popular=evaluate("""[...document.querySelectorAll('.homePopular .product')].map(b=>samples[b.dataset.do.split(':')[1]].items[0].kind)""")
    assert popular[:4]==['card90','flyerDL','sheetA4','folderPFI'] and len(popular)==12
    assert evaluate("new Set([...document.querySelectorAll('.homePopular .product')].map(b=>b.offsetTop)).size")==2
    assert evaluate("$('#models').getBoundingClientRect().right <= $('#voice').getBoundingClientRect().left && $('#models').getBoundingClientRect().left > $('#composer').getBoundingClientRect().x + $('#composer').offsetWidth / 2")
    assert evaluate("[...document.querySelectorAll('.recent .product')].every(b=>b.innerText.trim())")
    assert evaluate("Array.from(document.querySelectorAll('.recent .product')).every(b=>b.title && b.getAttribute('aria-label'))")
    # Two rows are taller than this window: the first one shows at once, the last one scrolls clear of the chat.
    assert evaluate("$('.homePopular .product').getBoundingClientRect().bottom <= $('#chat').getBoundingClientRect().top")
    assert evaluate("(()=>{const s=$('.shelf.landing');s.scrollTop=s.scrollHeight;const ok=$('.homePopular').getBoundingClientRect().bottom <= $('#chat').getBoundingClientRect().top;s.scrollTop=0;return ok})()")
    # Up to 960 pixels of height the field is one line, above it there is room for a description.
    page.set_viewport_size({'width':1440,'height':1000})
    assert evaluate("innerHeight-$('#chat').getBoundingClientRect().bottom<=24 && $('#question').offsetHeight>=54")
    page.set_viewport_size({'width':1280,'height':627})
    assert page.locator('.filters .on').get_attribute('data-do')=='projects'
    assert page.is_visible('.filters [data-do=brandKits]')
    assert not page.locator('.landing h1, [data-do=describe]').count()
    assert 'Mockup from a description' not in page.locator('.filters').inner_text()
    page.fill('#question','Text before leaving')
    page.keyboard.press('ControlOrMeta+k')
    assert evaluate("document.activeElement === $('#librarySearch')")
    page.fill('#librarySearch','Mug')
    assert page.is_visible('.searchResults [data-do="set:0"]')
    assert page.is_visible('.searchResults [data-do="start:4"]')
    assert not page.locator('.searchResults [data-do="start:2"]').count()
    page.fill('#librarySearch','NoSuchMockup')
    click('clearSearch')
    assert page.is_visible('.homeCases') and page.input_value('#librarySearch')==''
    click('collapseLibrary')
    click('category:0')
    assert page.locator('.compact .folderCards').is_visible()
    click('projects')
    assert page.input_value('#question')=='Text before leaving'
    assert evaluate("$('#question').offsetHeight<=22 && innerHeight-$('#chat').getBoundingClientRect().bottom<=20")
    click('collapseLibrary')
    for subject in ('a parrot', 'a phone case'):
        request('Make a mockup of ' + subject)
        assert evaluate("page==='projects' && projects.length===1")
        page.keyboard.press("Escape")
        assert not evaluate("expanded")
    assert page.is_visible('#toggle')
    page.locator('#toggle').click()
    assert evaluate("expanded")
    click('startCase')
    page.fill('#caseName', 'Studio 19')
    upload('caseFile:logo', artwork('mark.png', '#ee6934'))
    page.wait_for_selector('#picker')
    click('sample:0')
    upload('caseFile:palette', artwork('palette.png', '#a1c8ea'))
    page.wait_for_function("brief.image!==brief.logo && brief.suggested.length>1")
    page.locator('#picker').click(position={'x': 24, 'y': 24})
    assert evaluate("Array.from(restorePicks(['s2','s13','c0','v2','msheetA5'])).join(',')==='mcan,mboard6,c0,v2,msheetA5'")
    first = control('pickScene:mcan')
    first.press('Enter')
    assert first.evaluate('(el) => document.activeElement === el')
    page.fill('#librarySearch','coffee')
    click('pickScene:c0')
    assert page.input_value('#librarySearch')=='coffee' and evaluate('brief.picked.size===2')
    click('reviewPicks')
    assert page.input_value('#librarySearch')==''
    assert evaluate("[...document.querySelectorAll('.case .product')].map(b=>b.dataset.do)") == ['pickScene:mcan','pickScene:c0']
    click('reviewPicks')
    assert control('pickScene:mcan').get_attribute('aria-pressed')=='true'
    click('cancelCase')
    click('resumeCase')
    assert evaluate("brief.name==='Studio 19' && brief.picked.size===2 && !!brief.logo")
    click('finishCase')
    assert evaluate("page==='board' && frames().length===2 && frames().every(f=>f.s.items.every(o=>o.logo===project.mark))")
    request('How do I add a mug?')
    assert evaluate("page==='board' && frames().length===2")
    request('Add a mug to this case')
    page.wait_for_function('frames().length===3')
    assert evaluate("projects.length===2 && frames()[2].s.items[0].kind==='cup' && frames()[2].s.items[0].logo===project.mark")
    if evaluate('page==="editor"'):
        click('board')
    click('grid')
    click('frame:0')
    initial = evaluate('[cur.s.bg,cur.s.ground,cur.s.mode,environmentId(cur.s)]')
    click('popup:light')
    click('hdri:local')
    assert page.locator('.mapTile').count() >= 12
    click('hdri:apply:stripe')
    assert evaluate('[cur.s.bg,cur.s.ground,cur.s.mode,cur.s.hdri]') == initial[:3]+['stripe']
    start = evaluate('cur.s.iblAngle')
    # The chosen map lights alone, and one click brings the preset back.
    assert evaluate('sceneKeyPower(cur.s)===0')
    page.locator('.mapCurrentRow + button').click()
    assert evaluate('!cur.s.hdri && sceneKeyPower(cur.s)>0')
    assert evaluate('[cur.s.bg,cur.s.ground,cur.s.mode]') == initial[:3]
    click('undo')
    assert evaluate('cur.s.hdri==="stripe" && sceneKeyPower(cur.s)===0')
    click('tab:light')
    handle = page.locator('.mapLight:not(.leaving)').bounding_box()
    x, y = handle['x']+handle['width']/2, handle['y']+handle['height']/2
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(x+70, y-30, steps=5)
    page.mouse.up()
    assert evaluate('cur.s.iblAngle>0 && cur.s.iblPower>100')
    click('undo')
    assert evaluate('cur.s.hdri==="stripe" && cur.s.iblAngle') == start
    click('undo')
    assert evaluate('environmentId(cur.s)') == initial[-1]
    evaluate("createImageBitmap(new ImageData(8,6)).then(img=>{ uploads.set('fixture',img); cur.s.treatment={id:'fixture',mix:100,key:shootKey(cur.s)} })")
    click('tab:bg')
    assert control('colorBackground').is_visible()
    click('colorBackground')
    assert evaluate("cur.s.mode==='studio' && cur.s.bg===6 && !activeTreatment(cur.s)")
    click('undo')
    assert evaluate("activeTreatment(cur.s)?.id==='fixture'")
    evaluate("delete cur.s.treatment")
    click('object:0')
    click('tab:material')
    click('choose:logo')
    click('replaceArtwork')
    page.set_input_files('#replaceBrandFile', artwork('custom.png', '#cbe848'))
    page.wait_for_function('current().logo!==project.mark')
    click('layers')
    click('write')
    page.locator('#lettering').fill('Studio')
    page.click('#font')
    page.fill('#fontPicker input', 'Georgia')
    page.locator('.fontList button').first.click()
    page.keyboard.press('Escape')
    page.wait_for_function("!dlg.open && current().layers[selected].font === 'Georgia'")
    page.locator('#textInk').fill('#1122ff')
    click('lock')
    assert evaluate("current().print1==='Studio' && current().layers.print1.color==='#1122ff' && !current().layers.print1.locked")
    click('history')
    page.fill('#versionName', 'Symbol and caption')
    click('saveVersion')
    saved()
    assert evaluate("cur.history.length===2 && cur.history[1].label==='Symbol and caption' && cur.selected===0")
    click('history')
    click('version:1')
    click('pickVersion:1')
    click('version:0')
    assert evaluate("current().print1==='Studio' && cur.selected===1")
    click('restoreVersion:0')
    assert evaluate("current().print1!=='Studio' && cur.selected===1")
    click('undo')
    assert evaluate("current().print1==='Studio' && cur.selected===1")
    click('theme')
    click('board')
    click('frame:1')
    saved()
    page.reload()
    click('project:1')
    assert evaluate("project.name==='Studio 19' && project.last===frames()[1] && uploads.get(frames()[0].s.items[0].logo).filename==='custom.png' && frames()[0].history.length===2 && frames()[0].selected===1")
    if evaluate('page==="board"'):
        click('grid')
        click('frame:1')
    path = export('alpha')
    with Image.open(path) as png:
        assert png.mode=='RGBA' and png.getpixel((0,0))[3]==0
    click('board')
    with ZipFile(export('png')) as z:
        assert len(z.namelist()) == len(set(z.namelist())) == 3 and z.testzip() is None
        for name in z.namelist():
            with Image.open(BytesIO(z.read(name))) as png:
                assert png.format=='PNG'
                png.verify()
    click('frame:0')
    request('Create a new frame with a mug')
    assert evaluate("projects.length===2 && frames().length===4 && current().kind==='cup' && current().logo===project.mark")
    click('home')
    click('startCase')
    click('pickScene:c3')
    click('pickScene:mcan')
    click('finishCase')
    click('grid')
    click('frame:0')
    click('tab:item')
    upload('pages', [artwork('first.png', '#1144ff'), artwork('second.png', '#88ff00')])
    page.wait_for_function('current().pages?.length===2')
    assert evaluate("cur.s.items.length===5 && cur.s.items.every(o=>o.pages?.length===2)")
    indices = evaluate("cur.s.items.map(o=>o.page)")
    click('flip:1')
    assert evaluate("cur.s.items.map(o=>o.page)") == [1-i for i in indices]
    click('home')
    click('category:1')
    click('set:0')
    click('object:1')
    # Simulate a pre-existing custom text layer in a composition.
    evaluate("current().logo='Text';redraw()")
    click('tab:material')
    click('choose:logo')
    page.fill('#lettering', 'My lettering')
    page.locator('#lettering').blur()
    original = evaluate("cur.history[0].s")
    click('brand')
    page.locator('#question').click()
    assert not page.locator('#conversation').is_visible()
    assert 'brand' in page.locator('#question').get_attribute('placeholder').lower()
    page.keyboard.press('Escape')
    upload('caseFile:logo', artwork('newbrand.png', '#eff8f4'))
    page.wait_for_selector('#picker')
    click('finishCase')
    assert evaluate("project.mark && cur.s.items[0].logo===project.mark")
    assert evaluate("cur.s.items[1].logo") == 'My lettering'
    assert evaluate("cur.history[0].s") == original
    saved()
    assert page.locator('header .brand').inner_text().strip() == 'Mogup'
    click('tab:scene')
    assert 'Effects' in control('tab:overlay').inner_text()
    click('tab:overlay')
    assert 'Leaf shadow' in control('effect:leaves').inner_text()
    click('effect:leaves')
    assert evaluate("cur.s.overlay.effect==='leaves' && !cur.s.overlay.hidden")
    handle=page.locator('.rotateLayer').bounding_box()
    page.mouse.move(handle['x']+15,handle['y']+12)
    page.mouse.down()
    page.mouse.move(handle['x']+95,handle['y']+12,steps=5)
    page.mouse.up()
    assert evaluate('cur.s.overlay.angle')==60
    click('undo')
    assert evaluate('!cur.s.overlay.angle')
    click('redo')
    assert evaluate('cur.s.overlay.angle')==60
    click('showOverlay')
    assert evaluate('cur.s.overlay.hidden')
    click('showOverlay')
    assert evaluate('!cur.s.overlay.hidden')
    layer = evaluate('cur.s.overlay')
    click('clearOverlay')
    assert evaluate('!cur.s.overlay')
    click('undo')
    assert evaluate('cur.s.overlay') == layer
    click('tab:scene')
    assert 'Effects' in control('tab:overlay').inner_text()
    click('tab:bg')
    for mode in ('photo', 'studio'):
        click('mode:' + mode)
        assert not control('leaves').count()
        assert evaluate('[cur.s.mode, cur.s.overlay]') == [mode, layer]
    saved()
    assert not errors, errors


def delete_test(page):
    """Delete indexed items and use both shortcuts without losing the frame."""
    page.goto(Path(__file__).resolve().parents[2].joinpath('index.html').as_uri())
    page.set_default_timeout(12000)
    page.evaluate('window.studioStarted')  # A promise: wait until the editor has loaded.

    def click(action):
        unfold(page, action)
        page.locator('[data-do="'+action+'"]:visible').last.click()

    def items():
        return page.evaluate('cur.s.items.map(o=>o.kind)')

    page.evaluate("run('start:3')")
    initial = items()
    click('insert:cup')
    before = items()
    assert before == initial + ['cup']
    click('object:'+str(len(before)-1))
    page.locator('.sceneList [data-do="delete:0"]').click()
    assert items() == before[1:]
    click('undo')
    assert items() == before
    click('redo')
    assert items() == before[1:]
    click('undo')

    click('object:0')
    click('tab:material')
    click('layers')
    click('write')
    field = page.locator('#lettering')
    field.fill('Studio')
    field.press('End')
    field.press('Backspace')
    field.evaluate('el=>el.setSelectionRange(0,0)')
    field.press('Delete')
    assert field.input_value() == 'tudi' and items() == before

    click('object:0')
    page.keyboard.press('Backspace')
    assert items() == before[1:]
    click('undo')
    assert items() == before
    click('object:0')
    page.keyboard.press('Delete')
    assert items() == before[1:]
    for _ in range(len(items())):
        click('object:0')
        page.keyboard.press('Delete')
    assert items() == []
    assert page.evaluate("page==='editor' && !!cur")
    page.keyboard.press('Backspace')
    page.keyboard.press('Delete')
    assert items() == []
    click('insert:cup')
    assert items() == ['cup']
    click('undo')
    assert items() == []
    click('redo')
    assert items() == ['cup']
    page.close()


def view_quality_test(page):
    page.goto(Path(__file__).resolve().parents[2].joinpath('index.html').as_uri())
    page.wait_for_function('window.studioStarted')
    ev = page.evaluate
    ev("selectFrame(project.frames[0]); settings('render')")
    chosen = page.locator('[data-role=quality]:checked')
    choose = lambda value: page.check(f'[data-role=quality][value={value}]')
    assert chosen.input_value() == 'auto'
    choose('eco')
    low = ev('photo.width')
    choose('high')
    assert ev('photo.width') > low
    page.reload()
    page.wait_for_function('window.studioStarted')
    ev("settings('render')")
    assert chosen.input_value() == 'high'
    choose('auto')
    assert ev("""()=>{
      for(let i=0;i<120;i++) trackMotion(34)
      if(autoLevel!==0) return false
      for(let i=0;i<240;i++) trackMotion(16)
      return autoLevel===1
    }""")
    page.close()


def projection_test(page):
    """Check an off-centre sign against independent world/texture projections."""
    page.goto(Path(__file__).resolve().parents[2].joinpath('index.html').as_uri())
    page.wait_for_function('window.studioStarted')
    ev = page.evaluate
    ev('window.studioStarted')
    ev("""()=>{
      selectFrame(project.frames[0])
      run('swap:board6')
      run('insert:cityBoard')
      Object.assign(cur.s,{angle:23,elev:8,px:.04,py:-.02,zoom:.78,fov:36})
      Object.assign(current(),{yaw:0,x:1.45})
      run('object:1')
    }""")
    for key, name in zip('xyz', 'XZY'):
        assert ev("""([key,name])=>{
          // Even off-centre, the handles use the camera's world basis, including foreshortening.
          const el=document.querySelector('[data-handle=slide][data-axis='+key+']')
          const v=new T.Vector3()
          v[key]=1
          v.applyQuaternion(camera.quaternion.clone().invert())
          const tip=el.querySelector('circle'), compass=$('#axis .axis-'+name+' circle')
          return el.querySelector('text').textContent===name &&
            Math.abs(tip.cx.baseVal.value-v.x*orbitRadius)<1e-4 &&
            Math.abs(tip.cy.baseVal.value+v.y*orbitRadius)<1e-4 &&
            Math.abs(tip.cx.baseVal.value/orbitRadius-compass.cx.baseVal.value/27)<1e-4 &&
            Math.abs(tip.cy.baseVal.value/orbitRadius-compass.cy.baseVal.value/27)<1e-4 && !$('#axis .orbitRing')
        }""", [key, name])
    # A short Y handle can lie on the negative half of the Z arm.
    assert ev("""()=>{
      const {angle,elev}=cur.s
      Object.assign(cur.s,{angle:0,elev:16})
      redraw()
      const tip=$('.transformAxes .axis-Y circle').getBoundingClientRect()
      const hit=document.elementFromPoint(tip.x+tip.width/2,tip.y+tip.height/2)
      const axis=hit?.closest('[data-handle=slide]')?.dataset.axis
      Object.assign(cur.s,{angle,elev})
      redraw()
      return axis==='z'
    }""")
    page.click('#panel nav [data-do="tab:material"]')
    unfold(page, 'layers')
    page.locator('[data-do="layers"]:visible').last.click()
    with page.expect_file_chooser() as chooser:
        page.locator('.printEdit [data-do="upload"]').click()
    chooser.value.set_files(artwork('sign.png', '#d6ff49'))
    page.wait_for_selector('.printBounds')
    ev("Object.assign(current().layers[selected],{sx:1.8,sy:1.8,angle:13,locked:false});redraw()")
    def corners_match():
        return ev("""()=>{
          const r=photo.getBoundingClientRect(),o=current(),t=o.layers[selected]
          const m=models.find(m=>m.item===o),[w,h]=dimensions(o,selected)
          const handles=document.querySelectorAll('.printBounds i')
          return handles.length===8 && [...handles].every(el=>{
            const d=rotate(w*t.sx*el.dataset.x/2,h*t.sy*el.dataset.y/2,t.angle*rad)
            const p=surfacePoint(m,t.x+d.x,t.y+d.y), b=el.getBoundingClientRect()
            return Math.hypot(b.x+b.width/2-r.x-p.x,b.y+b.height/2-r.y-p.y)<1
          })
        }""")
    assert corners_match()
    handle = page.locator('.printBounds i[data-x="1"][data-y="1"]')
    start = handle.bounding_box()
    page.mouse.move(start['x']+5,start['y']+5)
    page.mouse.down()
    page.mouse.move(start['x']+19,start['y']+14,steps=4)
    page.mouse.up()
    after = handle.bounding_box()
    assert abs(after['x']-start['x']-14)<1 and abs(after['y']-start['y']-9)<1
    assert corners_match()
    page.keyboard.press('Delete')
    assert ev("cur.s.items.length===2 && !current().print1")
    # A 74 mm square must render and pick above and below the 35 mm pad-print field.
    assert ev("""async()=>{
      const ink=surface(100,100)
      ink.fillStyle='#e00000'
      ink.fillRect(0,0,100,100)
      // A picture, as in the app: a canvas cannot be saved, and the warning about it would take the keys.
      uploads.set('square',await createImageBitmap(ink.canvas))
      cur.s={...startScene('mugGlass','square'),angle:0,elev:0}
      obj=0
      // The checks below count red pixels to find the print. Amber tea in the mug is as red.
      current().liquid=false
      Object.assign(current().layers.logo,{y:576,sx:8.7,sy:8.7})
      draw()
      const m=models[0],r=photo.getBoundingClientRect(),k=productScale(products.mugGlass)
      return [-350,576,1500].every(y=>{
        const p=surfacePoint(m,0,y),hit=pick(r.x+p.x,r.y+p.y)
        const [red,green]=photo.getContext('2d').getImageData(p.x*photo.width/r.width,p.y*photo.height/r.height,1,1).data
        const mm=m.worldToLocal(surfaceWorld(m,0,y)).y/k
        return hit?.layer==='logo' && Math.abs(hit.uv.y-y)<2 && red>green+65 && Math.abs(mm-(69-y*35/1152))<.001
      })
    }""")
    # A sideways camera move can leave the entire mug body at the same
    # location, but displace its handle. Relighting alone must still pass.
    assert ev("""()=>{
      const s=startScene('mugGlass'),guide=frameGuide(s,false)
      const passes=options=>matchesFraming(frameGuide({...s,...options},false).reference,guide)
      const ok=passes({look:'soft'}) && passes({look:'sun'}) &&
        !passes({angle:s.angle+30}) && !passes({angle:s.angle-30})
      draw()
      return ok
    }""")
    # Moving a box seam without changing the outer silhouette changes its visible face.
    assert ev('''()=>{
      const flat=surface(320,240)
      flat.fillStyle='#eee'
      flat.fillRect(40,30,240,180)
      flat.fillStyle='#555'
      flat.fillRect(195,30,85,180)
      const guide={silhouette:flat.canvas,reference:flat.canvas}
      const wrong=surface(320,240)
      wrong.drawImage(flat.canvas,0,0)
      wrong.fillStyle='#111'
      wrong.font='bold 24px Arial'
      wrong.fillText('ABC',95,100)
      if (matchesFraming(wrong.canvas,guide)) return false
      wrong.drawImage(flat.canvas,0,0)
      wrong.fillStyle='#999'
      wrong.fillRect(96,30,16,180)
      if (!matchesFraming(wrong.canvas,guide)) return false
      wrong.drawImage(flat.canvas,0,0)
      wrong.fillStyle='#555'
      wrong.fillRect(146,30,60,180)
      return matchesFraming(flat.canvas,guide) && !matchesFraming(wrong.canvas,guide)
    }''')
    # A blank frame goes to both models. Recover an undistorted source print
    # on a matching render and flag a rotated camera for manual comparison.
    assert ev("""async ()=>{
      const before=JSON.stringify(cur.s),guide=frameGuide(cur.s,false)
      const src=await createImageBitmap(await (await fetch('data:image/jpeg;base64,'+guide.jpeg)).blob())
      const c=surface(src.width,src.height)
      c.drawImage(src,0,0)
      function red() {
        const pixels=c.getImageData(0,0,c.canvas.width,c.canvas.height).data
        let count=0
        for(let i=0;i<pixels.length;i+=4) if(pixels[i]-pixels[i+1]>65)count++
        return count
      }
      if (red()>5 || !matchesFraming(src,guide)) return false
      c.fillStyle='#101010'
      c.font='bold 74px Arial'
      c.textAlign='center'
      c.fillText('ABC',src.width/2,src.height/2)
      if (matchesFraming(c.canvas,guide)) return false
      c.filter='brightness(112%)'
      c.drawImage(src,0,0)
      c.filter='none'
      if (!matchesFraming(c.canvas,guide)) return false
      c.translate(src.width/2,src.height/2)
      c.rotate(Math.PI/6)
      c.drawImage(src,-src.width/2,-src.height/2)
      c.resetTransform()
      const reject=!matchesFraming(c.canvas,guide)
      const noise=c.getImageData(0,0,src.width,src.height)
      for(let i=0;i<noise.data.length;i+=4) {
        noise.data[i]=noise.data[i+1]=noise.data[i+2]=(i*251+Math.floor(i/src.width)*73)%256
        noise.data[i+3]=255
      }
      c.putImageData(noise,0,0)
      if (matchesFraming(c.canvas,guide)) return false
      if (guide.ink) return false
      const first=await restoreArtwork(src,guide)
      c.drawImage(first,0,0,c.canvas.width,c.canvas.height)
      first.close()
      if (guide.ink.width!==Math.round(3000*cur.s.w/Math.max(cur.s.w,cur.s.h))) return false
      const large=await createImageBitmap(c.canvas,{resizeWidth:2048})
      const largeWidth=large.width,restored=await restoreArtwork(large,guide)
      if (guide.ink.width!==Math.round(3000*cur.s.w/Math.max(cur.s.w,cur.s.h)) || restored.width!==Math.max(largeWidth,cur.s.w)) return false
      restored.close()
      draw()
      return reject && red()>10000 && JSON.stringify(cur.s)===before
    }""")
    ev("""()=>{
      Object.assign(current().layers.logo,{sx:2,sy:2})
      selectLayer('logo')
      redraw()
    }""")
    page.locator('[data-do=placeFace]:visible').first.click()
    x,y=ev("""()=>{
      Object.assign(cur.s,{elev:-80,floating:true})
      redraw()
      const r=photo.getBoundingClientRect(),m=models[0]
      const p=projectOnCanvas(m.localToWorld(new T.Vector3(0,0,0)))
      return [p.x+r.x,p.y+r.y]
    }""")
    page.mouse.click(x,y)
    assert ev("current().layers.logo.anchor.normal[1]<-.99")
    page.mouse.move(x,y)
    page.mouse.down()
    page.mouse.move(x+10,y+9,steps=4)
    page.mouse.up()
    assert ev("current().layers.logo.x>5 && current().layers.logo.y>5")
    page.keyboard.press('Meta+z')
    assert ev("current().layers.logo.x===0 && current().layers.logo.anchor")
    page.keyboard.press('Meta+Shift+z')
    assert ev("current().layers.logo.x>5")
    assert ev("""()=>{
      const c=surface(900,675)
      paint(cur.s,c.canvas,900,false,true,false,true)
      const data=c.getImageData(0,0,900,675).data
      let count=0
      for(let i=0;i<data.length;i+=4) if(data[i]-data[i+1]>65)count++
      return count>100
    }""")

    # A shadow takes the same share of black from every colour. Old projects retain half the original floor colour.
    ev("""()=>{
      beginProject(startScene('can'))
      applyLightPreset(cur.s,'sun')
      Object.assign(cur.s,{look:'sun',hdri:'rim',softness:0,shadowFade:0,ground:'#92dbc0',elev:32,angle:10,zoom:.83})
      panel='scene'; redraw()
    }""")
    assert ev("""()=>{
      function sample(ground,mode,tintShadows,oldShadow) {
        const s={...cur.s,ground,mode,tintShadows,oldShadow}, c=surface(520,390)
        c.fillStyle=ground
        c.fillRect(0,0,520,390)
        floorShadows(c,520,390,s)
        const d=c.getImageData(0,0,520,390).data
        const bins=new Map()
        for(let i=0;i<d.length;i+=4) {
          if(d[i]===d[0] && d[i+1]===d[1])continue
          const rgb=(d[i]<<16)+(d[i+1]<<8)+d[i+2]
          bins.set(rgb,(bins.get(rgb)||0)+1)
        }
        const [rgb,count]=[...bins].sort((a,b)=>b[1]-a[1])[0]
        if(count<1000)throw Error('Missing cast shadow')
        return [rgb>>16,(rgb>>8)&255,rgb&255]
      }
      for (const mode of ['studio','photo']) {
        for(const hex of ['#eeeeee','#f4a383','#92dbc0','#1b5180']) {
          const actual=sample(hex,mode,true,true)
          const base=hex.slice(1).match(/../g).map(part=>parseInt(part,16))
          const expected=base.map(d=>Math.round(.5*d+.5*Math.max(0,.8*d-39)))
          if(actual.some((v,i)=>Math.abs(v-expected[i])>2))return false
          const legacy=sample(hex,mode,false)
          if(actual.some((v,i)=>v<=legacy[i]+2))return false
          const [r,g,b]=base, room=Math.min(1,2.3*(.2126*r+.7152*g+.0722*b)/255)
          const fresh=sample(hex,mode,true)
          // Black at 40 percent, a little less of it in red than in blue: the shadow stays warm and clean.
          if(fresh.some((v,i)=>Math.abs(v-Math.max(0,base[i]-[.74,.785,.835][i]*.4*255*room))>2))return false
        }
        const off=sample('#eeeeee',mode,false)
        if(off.some((v,i)=>Math.abs(v-[95,98,105][i])>2))return false
      }
      return true
    }""")
    # Fade lightens the cast shadow at every softness without removing contact.
    assert ev("""()=>{
      for (const softness of [0,50,100]) for (const tintShadows of [false,true]) {
        function render(shadowFade) {
          const c=surface(520,390)
          c.fillStyle='#eeeeee'; c.fillRect(0,0,520,390)
          floorShadows(c,520,390,{...cur.s,softness,tintShadows,shadowFade})
          return c.getImageData(0,0,520,390).data
        }
        const before=render(0), after=render(100)
        let lighter=0, unchanged=0
        for(let i=0;i<before.length;i+=4) {
          if(after[i]>before[i]+4) lighter++
          if(before[i]<180 && Math.abs(after[i]-before[i])<3) unchanged++
        }
        if(lighter<100 || unchanged<10) return false
      }
      for (const softness of [0,100]) for (const tintShadows of [false,true]) {
        function render(shadowFade) {
          const c=surface(520,390)
          c.fillStyle='#eeeeee'; c.fillRect(0,0,520,390)
          horizon(c,520,390,{...cur.s,look:'horizon',softness,tintShadows,shadowFade})
          return c.getImageData(0,0,520,390).data
        }
        const before=render(0), after=render(100)
        let lighter=0
        for(let i=0;i<before.length;i+=4) if(after[i]>before[i]+2) lighter++
        if(lighter<10) return false
      }
      return true
    }""")
    # Compare the shadow to the unshadowed JPEG, including its local texture.
    plate=Path(__file__).resolve().parents[2].joinpath('assets').joinpath('style-direct.jpg').read_bytes()
    assert ev("""async jpeg=>{
      const pic=new Image()
      pic.src='data:image/jpeg;base64,'+jpeg
      await pic.decode()
      const plate=surface(520,390)
      for(let y=0;y<390;y+=65)for(let x=0;x<520;x+=65)plate.drawImage(pic,x,y,65,65)
      customImages.set(-42,plate.canvas)
      function render(tintShadows,floating=false) {
        const out=surface(520,390)
        paint({...cur.s,mode:'photo',bg:-42,tintShadows,floating,oldShadow:true},out.canvas,520,false,true)
        return out.getImageData(0,0,520,390).data
      }
      const off=render(false),on=render(true),base=render(true,true)
      customImages.delete(-42)
      let red=0,blue=0,detail=0
      for(let i=0;i<off.length;i+=4) {
        const expected=d=>Math.round(.5*d+.5*Math.max(0,.8*d-39))
        const matches=[0,1,2].every(k=>Math.abs(on[i+k]-expected(base[i+k]))<=2)
        if(!matches || on[i]===base[i] || on[i]<=off[i]+2)continue
        if(base[i]>base[i+2]+25 && on[i]>on[i+2]+20) red++
        if(base[i+2]>base[i]+25 && on[i+2]>on[i]+20) blue++
        if(i>=4 && Math.abs(base[i]-base[i-4])>3 &&
          Math.abs((on[i]-on[i-4])-.9*(base[i]-base[i-4]))<=3) detail++
      }
      return red>100 && blue>40 && detail>100
    }""",b64encode(plate).decode())
    page.locator('[data-do="tab:light"]').click()
    group=page.locator('#panel [data-group=lamps]')
    if group.get_attribute('open') is None: group.locator('> summary').click()
    assert ev("localIdea('turn on Plus Darker').patch.tintShadows === true && localIdea('turn off plus darker').patch.tintShadows === false")
    tint=group.locator('[data-do=tintShadows]')
    assert tint.is_checked()
    tint.click()
    assert ev('cur.s.tintShadows===false')
    page.locator('[data-do=undo]:visible').first.click()
    assert ev('cur.s.tintShadows!==false')
    assert ev('''()=>{
      const tabs=[...document.querySelectorAll('#panel nav button')]
      return tabs.map(t=>t.innerText.trim()).join('/')==='Frame/Background/Camera/Light/Effects/Object/Material/Generate' &&
        tabs.every(t=>t.title && t.getAttribute('aria-label') && t.querySelector('svg'))
    }''')
    # The menu and the canvas must use the same orientation, including wrapped angles.
    page.locator('#context [data-do="popup:camera"]').click()
    def preset_click(index):
        page.locator(f'.viewCards .viewCard[data-do="view:{index}"]').click()
        assert ev("$('.viewCard.on').dataset.do") == f'view:{index}'
    for index in [0,4,3,1,2,12,8]:
        preset_click(index)
    assert ev("Array.from(document.querySelectorAll('.positionChart input'),e=>e.value)") == ['45°','35°']
    page.locator('[data-do=saveCam]').click()
    preset_click(0)
    page.locator('.popover.camera > .viewCards [data-do^="saved:"]').click()
    assert ev("$('.viewCard.on').dataset.do") == 'view:8'
    box = page.locator('#axis svg').bounding_box()
    x, y = box['x']+box['width']/2, box['y']+box['height']/2
    page.mouse.move(x,y)
    page.mouse.down()
    page.mouse.move(x+26,y+13,steps=6)
    assert ev("!$('.viewCard.on') && $('.viewStatus').textContent.includes('Free')")
    assert ev("Array.from(document.querySelectorAll('.positionChart input'),e=>e.value)") == ['19°','48°']
    page.mouse.up()
    assert ev("currentView({angle:-180,elev:0})===4 && currentView({angle:360,elev:0})===0")
    page.locator('.popover.camera [data-do="popup:camera"]').click()
    # A view straight along an axis puts its endpoint over the free-orbit centre.
    for preset, opposite in [(0,4), (1,3), (2,12)]:
        ev("i=>run('view:'+i)",preset)
        box = page.locator('#axis svg').bounding_box()
        assert abs(box['y'] - page.locator('#context .dock').evaluate('el=>el.getBoundingClientRect().top')) < 1
        x,y = box['x']+box['width']/2,box['y']+box['height']/2
        initial = ev('[cur.s.angle,cur.s.elev]')
        page.mouse.move(x,y)
        page.mouse.down()
        page.mouse.move(x-21,y-18,steps=4)
        page.mouse.up()
        assert ev('[cur.s.angle,cur.s.elev,cur.s.cameraRoll]') == [initial[0]+21,initial[1]-18,0]
        page.locator('[data-do=undo]:visible').first.click()
        page.mouse.click(x,y)
        assert ev('[cur.s.angle,cur.s.elev]') == ev('i=>views[i].slice(1)',opposite)
    # Pulling an axis moves the camera along it; pulling the knob at its end turns the camera.
    ev('Object.assign(cur.s,{angle:36,elev:24,cameraRoll:0});redraw()')
    angles = ev('[cur.s.angle,cur.s.elev,cur.s.cameraRoll||0]')
    for key in 'XYZ':
        ev('draw()')
        origin = ev("camera.position.toArray()")
        x,y = ev("""key=>{
          const arm = document.querySelector('#axis .axisArm.axis-'+key), line = arm.querySelector('.axisHit')
          const at = part=>new DOMPoint(line.x2.baseVal.value*part,line.y2.baseVal.value*part).matrixTransform(line.getScreenCTM())
          for(const part of [.5,.4,-.5,-.7,-.9]) {
            const p = at(part)
            if (document.elementFromPoint(p.x,p.y)?.closest('.axisArm')===arm) return [p.x,p.y]
          }
          throw Error('No draggable axis '+key)
        }""",key)
        page.mouse.move(x,y)
        page.mouse.down()
        page.mouse.move(x-28,y+36,steps=5)
        page.mouse.up()
        ev('draw()')
        assert ev('[cur.s.angle,cur.s.elev,cur.s.cameraRoll||0]')==angles
        assert ev('''([origin,key])=>camera.position.toArray().every((n,i)=>
          Math.abs(n-origin[i]-(i==='XZY'.indexOf(key)?cur.s['camera'+key]:0))<1e-6)''',[origin,key])
        assert ev("key=>['X','Y','Z'].every(k=>!!cur.s['camera'+k]===(k===key))",key)
        page.locator('[data-do=undo]:visible').first.click()
        assert ev("key=>!cur.s['camera'+key]",key)
        knob = page.locator(f'#axis .axisKnob.axis-{key} .axisTipHit').bounding_box()
        assert min(knob['width'],knob['height'])>=16
        x,y=knob['x']+knob['width']/2,knob['y']+knob['height']/2
        page.mouse.move(x,y)
        page.mouse.down()
        page.mouse.move(x-28,y+20,steps=5)
        page.mouse.up()
        assert ev('[cur.s.angle,cur.s.elev]')!=angles[:2] and ev("['X','Y','Z'].every(k=>!cur.s['camera'+k])")
        page.locator('[data-do=undo]:visible').first.click()
        assert ev('[cur.s.angle,cur.s.elev,cur.s.cameraRoll||0]')==angles
    page.close()


def missing_chat(page):
    """A missing chat bundle must leave the current scene editable."""
    page.set_default_timeout(10000)
    page.route('**/assets/composer.js', lambda route: route.abort(), times=1)
    page.goto(Path(__file__).resolve().parents[2].joinpath('index.html').as_uri())
    page.locator('.homePopular .product', has_text='Mug').click()
    page.click('[data-do="insert:cup"]')
    assert page.evaluate('models.length === 2')
    page.click('#retryChat')
    page.wait_for_selector('#question')
    assert page.evaluate('models.length === 2 && current().kind === "cup"')
    page.close()


def chat_queue_test(page):
    """Hold replies to exercise real Enter, editing, FIFO, branch and frame boundaries."""
    root, pending, calls = Path(__file__).resolve().parents[2], [], []
    def serve(route):
        path = route.request.url.split('49173/')[-1]
        if path == 'agent':
            if route.request.method == 'GET':
                return route.fulfill(json={'codex':'ready','providers':[
                    {'id':'codex','name':'Codex','models':['gpt-6.3-astra','gpt-6.2-sol','gpt-6.3-sol']}]})
            calls.append(route.request.post_data_json)
            pending.append(route)
            return
        route.fulfill(path=root / (path or 'index.html'))
    def send(text):
        page.fill('#question',text)
        page.press('#question','Enter')
    def finish(answer, error=False):
        with page.expect_response('**/agent'):
            pending.pop(0).fulfill(status=502 if error else 200,
                json={'error' if error else 'text':answer})
    def wait():
        page.wait_for_function('!thread().at(-1)?.waiting')
    page.route('**/*',serve)
    page.set_default_timeout(30000)
    page.goto('http://127.0.0.1:49173/')
    page.wait_for_function('window.studioStarted && usingCodex()')
    page.evaluate("beginProject(startScene('can'))")
    for theme,primary in [('dark','rgb(85, 235, 196)'),('light','rgb(43, 20, 32)')]:
        page.evaluate("t=>document.documentElement.dataset.theme=t",theme)
        page.wait_for_function("color=>getComputedStyle($('[data-do=export]')).backgroundColor===color", arg=primary)
        assert page.locator('[data-do=shootOpen]').first.evaluate('e=>getComputedStyle(e).backgroundColor')=='rgb(34, 245, 189)'
    assert page.is_hidden('#conversation') and page.is_hidden('#toggle')
    assert page.is_visible('#context [data-do=fit]') and not page.locator('#tools [data-do=fit]').count()
    assert page.inner_text('.shootOpen')=='' and page.locator('.shootOpen svg').count()==1
    assert page.inner_text('#models').strip()=='Astra 6.3'
    page.click('#models')
    assert page.is_visible('#effortValue')
    page.click('#currentChatModel')
    page.click('[data-model="2"]')
    assert page.inner_text('#models').strip()=='Sol 6.2'
    page.click('#currentChatModel')
    page.click('[data-model="3"]')
    assert page.inner_text('#models').strip()=='Sol 6.3'
    page.click('#currentChatModel')
    page.click('[data-model="1"]')
    assert page.inner_text('#models').strip()=='Astra 6.3'
    page.keyboard.press('Escape')
    page.set_input_files('#media',artwork('mark.png','#22f5bd'))
    page.wait_for_function('chatOwner.media?.length===1')
    assert page.is_hidden('#toggle')
    send('Describe the object')
    page.wait_for_function('thread().at(-1)?.waiting')
    assert page.is_hidden('#toggle') and page.is_visible('#conversation')
    page.click('#collapseChat')
    page.wait_for_selector('#conversation', state='hidden')
    assert page.is_visible('#toggle')
    page.click('#toggle')
    assert page.is_visible('#conversation')
    send('Which background fits?')
    send('We will remove this request')
    send('What about the light?')
    page.click('[data-queue-remove="1"]')
    page.click('[data-queue-edit="0"]')
    page.fill('[data-queue-text]','Suggest two backgrounds')
    assert len(calls)==1
    assert page.locator('#conversation').evaluate('e=>Math.abs(e.getBoundingClientRect().top/innerHeight-.48)<.19')
    finish('A mint can')
    wait()
    assert page.input_value('[data-queue-text]')=='Suggest two backgrounds'
    page.fill('#question','My draft')
    page.click('[data-queue-save]')
    page.wait_for_function('thread().length===4')
    assert len(calls)==2 and calls[-1]['messages'][-1]['content']=='Suggest two backgrounds'
    finish('White or sand')
    page.wait_for_function('thread().length===6')
    assert len(calls)==3 and calls[-1]['messages'][-1]['content']=='What about the light?'
    finish('Soft from the side')
    wait()
    assert page.input_value('#question')=='My draft'
    page.click('[data-chat-edit="0"]')
    page.fill('[data-chat-text]','Describe only the logo')
    page.click('[data-chat-submit]')
    page.wait_for_function('thread().length===2 && thread()[1].waiting')
    assert calls[-1]['images']==calls[0]['images'] and calls[0]['images']
    assert [m['role'] for m in calls[-1]['messages']]==['system','user']
    assert calls[-1]['messages'][-1]['content'].startswith('Describe only the logo')
    finish('A black symbol with two stars')
    wait()
    page.click('[data-chat-prev]')
    assert 'Soft from the side' in page.inner_text('#messages')
    page.click('[data-chat-next]')
    assert 'A black symbol' in page.inner_text('#messages') and len(calls)==4
    assert page.input_value('#question')=='My draft'
    send('First')
    send('Second')
    finish('Test error',True)
    wait()
    assert page.is_visible('[data-queue-resume]') and len(calls)==5
    page.click('[data-queue-resume]')
    page.wait_for_function('thread().at(-1).waiting')
    assert calls[-1]['messages'][-1]['content']=='Second'
    send('Third')
    page.evaluate('''() => {
        project.frames.push(frame(startScene('box')))
        selectFrame(project.frames.at(-1))
    }''')
    finish('A reply to the earlier frame')
    page.evaluate('selectFrame(project.frames[0])')
    wait()
    page.click('#toggle')
    assert len(calls)==6 and page.is_visible('[data-queue-resume]')
    page.click('[data-queue-remove]')
    assert not page.locator('.chatQueue').count()
    # Drag and paste should stay in chat, independently of the editor import router.
    page.evaluate("""async () => {
      const chat=document.querySelector('#question')
      const img=document.createElement('canvas')
      img.width=120; img.height=96
      const c=img.getContext('2d')
      c.fillStyle='#22f5bd'; c.fillRect(0,0,120,96)
      const data=new DataTransfer()
      data.items.add(new File([await new Promise(r=>img.toBlob(r))],'example.png',{type:'image/png'}))
      chat.dispatchEvent(new DragEvent('drop',{dataTransfer:data,bubbles:true,cancelable:true}))
      window.testFile=data
    }""")
    page.wait_for_function('chatOwner.media?.length===1')
    page.evaluate("""() => {
      document.querySelector('#question').dispatchEvent(new ClipboardEvent('paste',
        {clipboardData:window.testFile,bubbles:true,cancelable:true}))
    }""")
    page.wait_for_function('chatOwner.media?.length===2')
    assert not page.evaluate('dlg.open')
    text='Describe the composition. '*106+'Move it to the right'
    send(text)
    page.wait_for_function('thread().at(-1).waiting')
    assert calls[-1]['messages'][-1]['content'].startswith(text) and len(calls[-1]['images'])==2
    send('Change the color')
    finish('{"execute":true,"patch":{"x":0.35}}')
    page.wait_for_function("current().x===0.35 && thread().at(-1).waiting && thread().at(-2).text==='Change the color'")
    finish('{"execute":true,"patch":{"color":"#FF8833"}}')
    wait()
    assert page.evaluate("current().color.toUpperCase()==='#FF8833' && expanded")
    page.click('#collapseChat')
    page.wait_for_selector('#conversation', state='hidden')
    page.click('#toggle')
    assert page.is_visible('#conversation')
    page.click('#resetChat')
    send('Let us discuss a new frame')
    page.wait_for_function('thread().at(-1).waiting')
    assert [m['role'] for m in calls[-1]['messages']]==['system','user']
    finish('Let us start with the frame')
    wait()
    page.close()
    print('PASS · chat edits, attachments, branches, FIFO, errors and frame isolation')


def chat_reset_test(page):
    """Keep history readable without sending it or the old generated background."""
    import json
    import base64
    root = Path(__file__).resolve().parents[2]
    chats, shots = [], []
    def serve(route):
        path = route.request.url.split('49172/')[-1]
        if path == 'agent' and route.request.method == 'GET':
            return route.fulfill(json={'codex':'ready','providers':[
                {'id':'codex','name':'Codex','models':['gpt-6.3-astra','gpt-6.2-sol']}]})
        if path == 'agent':
            chats.append(route.request.post_data_json['messages'])
            return route.fulfill(json={'text':json.dumps({'execute':True,
                'generate':'background' if len(chats)==1 else 'frame','idea':'an old palm tree in the frame'})})
        if path == 'shoot/plan':
            return route.fulfill(json={'direction':'soft light'})
        if path == 'shoot':
            shots.append(route.request.post_data_json)
            if shots[-1]['mode']=='background':
                return route.fulfill(content_type='image/png',body=artwork('palm.png','#ff00ff')['buffer'])
            return route.fulfill(content_type='image/jpeg',body=base64.b64decode(shots[-1]['images'][0]))
        route.fulfill(path=root / (path or 'index.html'))
    page.route('**/*',serve)
    page.set_default_timeout(20000)
    page.goto('http://127.0.0.1:49172/')
    page.wait_for_function('window.studioStarted && usingCodex()')
    page.evaluate("beginProject(startScene('can'))")
    # A command starting with "Generate" now takes its own confirmed image route; this wording stays with the chat agent.
    page.fill('#question','Now generate a background with a palm tree')
    page.click('#send')
    page.wait_for_function("cur.s.mode==='generate' && !thread().at(-1).waiting")
    state=page.evaluate('JSON.stringify([cur.s,cur.history])')
    page.evaluate('conversation(true)')
    draft='Now generate a frame without a palm tree'
    page.fill('#question',draft)
    assert page.input_value('#question')==draft
    assert 'with a palm tree' in page.inner_text('#messages')
    assert page.evaluate('JSON.stringify([cur.s,cur.history])')==state
    # A panel-only background can be reset again without a new chat message.
    page.click('[data-do=shootNow]')
    page.wait_for_function('!cur.rendering && cur.history.length>=3')
    assert page.locator('[data-do=resetIdea]').is_visible()
    page.click('[data-do=resetIdea]')
    assert page.input_value('#idea')=='' and page.input_value('#question')==draft
    assert not page.evaluate('thread().at(-1).endContext')
    assert page.locator('#idea').evaluate("el=>getComputedStyle(el).resize==='none' && el.offsetHeight>=112")
    page.evaluate('''void (window.SpeechRecognition=class {
      start(){ this.onresult({results:[[{transcript:'blue background'}]]});this.onend() }
      abort(){}
    })''')
    page.fill('#idea','Studio')
    page.click('[data-do=ideaVoice]')
    page.click('.voiceInline .voiceAction')
    assert page.input_value('#idea')=='Studio blue background' and page.input_value('#question')==draft
    page.click('[data-do=resetIdea]')
    assert page.input_value('#idea')=='Studio blue background'
    page.click('#send')
    page.wait_for_function('cur.s.treatment && !thread().at(-1).waiting')
    assert [m['role'] for m in chats[-1]]==['system','user','assistant','user']
    assert chats[-1][-1]['content']==shots[-1]['idea']==draft
    with Image.open(BytesIO(base64.b64decode(shots[-1]['images'][0]))) as guide:
        assert min(guide.getpixel((10,10)))>230
    index=page.evaluate('projects.indexOf(project)')
    page.wait_for_function('!dirty && !writing && !failure')
    page.reload()
    page.click(f'[data-do="project:{index}"]')
    if page.evaluate("page==='board'"):
        page.click('[data-do=grid]')
        page.locator('[data-do="frame:0"]:visible').first.click()
    page.click('[data-do="tab:shoot"]')
    assert not page.locator('#useBackdrop').count()
    page.click('[data-do=shootNow]')
    page.wait_for_function('!cur.rendering')
    assert len(shots)==4
    with Image.open(BytesIO(base64.b64decode(shots[-1]['images'][0]))) as guide:
        assert min(guide.getpixel((10,10)))>230
    page.close()


def shoot_test(page):
    """Exercise the browser bridge on an isolated origin with no provider traffic."""
    import base64
    root = Path(__file__).resolve().parents[2]
    calls = []
    plans = []
    suggestions = []
    delayed = []
    refused = []
    import json
    def serve(route):
        path = route.request.url.split('49172/')[-1]
        if path == 'agent' and route.request.method == 'POST':
            payload=route.request.post_data_json
            if payload['messages'][-1]['content']=='Make this object blue':
                state=json.loads(payload['messages'][0]['content'].split(' Current state ')[-1])
                assert state['point']['object']==state['selected']==2 and state['point']['part']
                return route.fulfill(json={'text':json.dumps({'execute':True,'object':1,'patch':{'color':'#4455ff'}})})
            if payload['messages'][-1]['content']=='Build a laptop, set it up and export a PNG':
                assert 'Mogup' in payload['messages'][0]['content'] and 'laptopAir15' in payload['messages'][0]['content']
                refused.append(not refused)
                return route.fulfill(json={'text':json.dumps({'execute':True,'create':'laptopAir15','patch':{
                    'color':'#66ccff','yaw':21,'x':0.3,'softness':72,'overlay':'blinds','overlayAngle':40,
                    'logoScale':1.2,'logoX':50,'logoY':50,'tintShadows':False,'lidAngle':110,
                    **({'power':10000,'unknown':'no'} if refused[-1] else {})},
                    'style':'Daylight','saveVersion':True,'export':'png'})})
            if route.request.post_data_json.get('modelDesign'):
                assert 'a die with creases' in str(route.request.post_data_json['messages'])
                return route.fulfill(json={'text':json.dumps({'reply':'From your projection', 'draft':{
                    'name':'Cone 124', 'profile':[[32,0],[35,4],[47,124]], 'base':7, 'wall':2.5,
                    'print':[15,105], 'material':'glass', 'shape':'cup', 'source':'' if '94 mm' in payload['messages'][-1]['content'] else 'javascript:void(0)'
                }})})
            assert route.request.post_data_json['effort']=='medium'
            return route.fulfill(json={'text':'{"reply":"Lift the object","patch":{"z":0.35}}'})
        if path == 'agent':
            return route.fulfill(json={'codex': 'ready', 'providers': [
                {'id':'codex','name':'Codex','models':['gpt-6.3-astra','gpt-6.2-sol','gpt-6-luna']}]})
        if path == 'shoot/suggest':
            suggestions.append(route)
            return
        if path == 'shoot/plan':
            plans.append(route.request.post_data_json)
            assert route.request.post_data_json['model']=='gpt-6.2-sol'
            return route.fulfill(json={'direction':'Warm side light', 'imagePrompt':'Warm side light\nMANDATORY COMPOSITION LOCK'})
        if path == 'shoot':
            assert route.request.post_data_json['direction']=='Warm side light'
            calls.append(route.request.post_data_json)
            if len(calls) in (6, 7, 8) or calls[-1]['idea']=='Delayed result':
                delayed.append(route)
                return
            if len(calls) == 4:
                return route.fulfill(status=502, json={'error':'Test error'})
            if calls[-1]['idea'].startswith('Wrong camera'):
                return route.fulfill(content_type='image/png', body=artwork('mismatch.png','#ddee00')['buffer'])
            if calls[-1]['mode']=='frame':
                assert 'Camera [' in calls[-1]['subject']
                return route.fulfill(content_type='image/jpeg', body=base64.b64decode(calls[-1]['images'][0]))
            return route.fulfill(content_type='image/png', body=artwork('test.png', '#a3fc56')['buffer'])
        if route.request.method != 'GET':
            return route.abort()
        route.fulfill(path=root / (path or 'index.html'))
    page.route('**/*', serve)
    errors=[]
    page.on('pageerror',lambda e: errors.append(e))
    page.set_default_timeout(48000)
    page.goto('http://127.0.0.1:49172/')
    def click(a):
        unfold(page, a)
        page.locator('[data-do="'+a+'"]:visible').last.click()
    def ready():
        page.wait_for_function('!dirty && !writing && !failure && !cur.rendering')
    ev = page.evaluate
    click('category:1')
    click('startCase')
    with page.expect_file_chooser() as choose:
        click('refAdd')
    choose.value.set_files([artwork('a.png','#ee5a42'),artwork('b.png','#007711')])
    page.wait_for_function('brief.refs.length===2')
    click('pickScene:c0')
    click('pickScene:mcan')
    click('finishCase')
    click('grid')
    click('frame:0')
    inspector = page.get_by_role('navigation', name='Inspector')
    assert inspector.get_by_role('button', name='Object', exact=True).is_visible()
    assert inspector.get_by_role('button', name='Frame', exact=True).is_visible()
    click('tab:camera')
    assert page.locator('#panel .viewCard').count()==7
    page.locator('#panel summary', has_text='Saved views').click()
    initial = page.locator('#panel .viewStatus').inner_text()
    assert initial.endswith('%')
    click('plus')
    assert page.locator('#panel .viewStatus').inner_text()!=initial
    inspector.get_by_role('button', name='Generate', exact=True).click()
    click('tab:scene')
    click('undo')
    # At its usual place the edge of the logo on the can lies on a glint, and even an exact copy gets Check frame there.
    ev("cur.s.items[1].layers.logo.x+=20;markDirty();redraw()")
    click('shootOpen')
    assert not page.locator('#takeStrip .takeStripList button').count()
    assert page.locator('#takeStrip').inner_text().strip() == 'Generate'
    assert page.locator('#takeStrip').bounding_box()['height'] < 90
    click('shootOpen:new')
    assert page.locator('[data-do="shootMode:frame"]').evaluate("n=>n.classList.contains('on')")
    page.locator('[data-group=shootPhotos] > summary').click()
    click('refPick:0')
    # Inspect both modes, including a late reply after the user resumes typing.
    click('suggest')
    page.wait_for_function('suggestingIdea')
    for _ in range(100):
        if suggestions: break
        page.wait_for_timeout(50)
    request=suggestions[-1].request.post_data_json
    assert request['mode']=='frame' and request['model']=='gpt-6.2-sol'
    assert len(request['images'])==2 and request['images'][1]==ev('project.refs[1].jpeg')
    assert base64.b64decode(request['images'][0]).startswith(b'\xff\xd8')
    suggestions[-1].fulfill(json={'suggestion':'Three objects in the light of the setting sun'})
    page.wait_for_function("!suggestingIdea && cur.idea.includes('setting')")
    click('shootMode:background')
    click('suggest')
    for _ in range(100):
        if len(suggestions)>1: break
        page.wait_for_timeout(50)
    assert len(suggestions)==2
    assert suggestions[-1].request.post_data_json['mode']=='background'
    page.fill('#idea','My new text')
    suggestions[-1].fulfill(json={'suggestion':'Old text'})
    page.wait_for_function('!suggestingIdea')
    assert ev('cur.idea')=='My new text'
    click('tab:light')
    click('tab:shoot')
    assert page.input_value('#idea')=='My new text'
    page.fill('#idea','')
    for change in ['erased','refs']:
        with page.expect_request('**/shoot/suggest'):
            click('suggest')
        page.wait_for_function('suggestingIdea')
        if change=='erased':
            page.fill('#idea','Check')
            page.fill('#idea','')
        else:
            ev('project.refs.push({...project.refs[0],id:"extra"})')
        suggestions[-1].fulfill(json={'suggestion':'A stale suggestion'})
        page.wait_for_function('!suggestingIdea')
        assert ev('cur.idea')==''
        if change=='refs': ev('project.refs.pop()')
    click('takeCount:2')
    assert not calls
    click('shootNow')
    page.wait_for_function('cur.history.length===3 && !cur.rendering')
    assert ev("activeTreatment(cur.s) && cur.picked===2 && cur.selected===2 && cur.show")
    assert ev('cur.history.at(-1).shoot.direction') == 'Warm side light\nMANDATORY COMPOSITION LOCK'
    assert page.locator('#context .shootOpen').count()==0
    assert page.locator('#tools .shootOpen').get_attribute('aria-expanded')=='true'
    click('openPortfolio')
    first = ev("frames().indexOf(cur)")
    page.wait_for_function("""()=>{const img=document.querySelector('.portfolio .card > button img')
        return img && Math.max(img.naturalWidth,img.naturalHeight)>=1200}""")
    # Portfolio contains only images. Manage pinned versions in the editing grid.
    assert not page.locator('.portfolio [data-do^="cover:"]').count()
    click('grid')
    assert not page.locator('[data-do^="frameVersions"]').count()
    click(f'frame:{first}')
    click('history')
    click('version:1')
    click('pickVersion:1')
    assert ev('cur.selected===1 && cur.picked===2')
    click('close')
    click('shootOpen')
    click('shootOpen:new')
    assert ev("document.querySelector('[data-do=shootNow]').getBoundingClientRect().bottom <= innerHeight")
    assert len(calls)==2 and len(calls[0]['images'])==2
    assert calls[0]['images'][1]==ev("project.refs[1].jpeg")
    assert plans[0]['images']==calls[0]['images'] and plans[0]['mode']=='frame'
    before=ev('JSON.stringify(cur.s)')
    click('tab:scene')
    click('plus')
    zoom = ev('cur.s.zoom')
    click('shootOpen')
    page.wait_for_function("!document.querySelector('.leaving .takeStripList')")
    assert page.locator('#takeStrip .takeStripList button').count() == 2
    page.evaluate("Promise.all(document.querySelector('#takeStrip').getAnimations().map(a=>a.finished))")
    for width in [1050,1280]:
        page.set_viewport_size({'width':width,'height':627})
        assert ev("""()=>{
          const [left,right,axis,list,chat]=['#tools>.group','.shootOpen','#axis','#takeStrip','#composer'].map(k=>$(k).getBoundingClientRect())
          return Math.abs(chat.top+chat.bottom-right.top-right.bottom)<2 && right.height<=chat.height &&
            Math.abs(chat.left-left.right-10)<1 && Math.abs(right.left-chat.right-10)<1 &&
            (left.right<=chat.left && chat.right<=right.left || chat.top>left.bottom) &&
            Math.abs(list.right-right.right)<1 && Math.abs(list.right-axis.right)<4 && list.top>axis.bottom && list.top-axis.bottom<15 &&
            list.bottom<right.top
        }""")
    click('galleryTake:1')
    assert ev('!!activeTreatment(cur.s) && cur.picked===1') and ev('cur.s.zoom') != zoom
    assert page.locator('#takeStrip').is_visible()
    click('undo')
    assert ev('cur.s.zoom') == zoom
    click('takeOriginal:gallery')
    assert ev('!activeTreatment(cur.s) && cameraKeys.every(k=>cur.s[k]===cur.history[2].shoot.source[k])')
    click('undo')
    click('undo')
    assert ev('JSON.stringify(cur.s)')==before
    click('shootOpen')
    click('tab:shoot')
    click('compareTakes')
    click('compareTakes:2')
    assert page.locator('#takePreview').is_visible()
    assert ev('JSON.stringify(cur.s)')==before
    page.keyboard.press('Escape')
    assert ev('JSON.stringify(cur.s)')==before and not page.locator('#takePreview').is_visible()
    page.locator('#mix').fill('43')
    click('takeFolio')
    assert ev("cur.history[cur.selected].s.treatment.mix===43")
    click('backTo3d')
    click('shootMode:background')
    click('takeCount:1')
    click('shootNow')
    page.wait_for_function('cur.history.length===5 && !cur.rendering')
    assert ev('cur.s.mode==="generate" && cur.picked===4 && cur.selected===3')
    with Image.open(BytesIO(base64.b64decode(calls[2]['images'][0]))) as mask:
        r,g,b=mask.convert('RGB').split()
        assert r.tobytes()==g.tobytes()==b.tobytes() and r.getextrema()[0]<150
    assert ev('cur.s.mode==="generate"')
    assert ev('''() => {
      const source=copy(cur.s)
      cur.history.push({s:{...source,bg:source.bg+1},shoot:{source}})
      const found=comparisonSource()===source
      cur.history.pop()
      return found
    }''')
    click('compareTakes')
    click('compareTakes:original')
    click('takeOriginal')
    assert ev('cur.s.mode==="studio"')
    click('useTake:1')
    click('takeCount:1')
    click('shootNow')
    page.wait_for_function("document.querySelector('#toast').textContent==='Test error'")
    assert ev('cur.history.length===5 && !!activeTreatment(cur.s)')
    click('tab:scene')
    assert 'Error' in page.locator('.shootOpen').get_attribute('title')
    click('shootOpen')
    click('shootOpen:new')
    assert 'Test error' in page.locator('.shootError').inner_text()
    click('backTo3d')
    click('insert:cup')
    click('shootOpen')
    click('shootOpen:new')
    click('compareTakes')
    assert page.locator('#versions').is_visible() and ev('cur.s.items.length===3')
    click('close')
    click('shootMode:frame')
    click('shootNow')
    page.wait_for_function('cur.history.length===6 && !cur.rendering')
    assert ev('cur.picked===5')
    page.locator('#mix').fill('70')
    click('useTake:1')
    assert ev('cur.s.items.length===2 && activeTreatment(cur.s).mix===100')
    click('undo')
    assert ev('cur.s.items.length===3 && activeTreatment(cur.s).mix===70')
    ev('previewTake(1)')
    click('restoreVersion:1')
    assert ev("cur.history.length===7 && cur.history[6].label==='Before restoring'")
    click('shootOpen')
    click('shootOpen:new')
    click('shootNow')
    page.wait_for_function('!!cur.rendering')
    page.locator('#mix').fill('45')
    delayed.pop().fulfill(content_type='image/png', body=artwork('later.png', '#ff8800')['buffer'])
    ready()
    assert ev('activeTreatment(cur.s).mix===45 && cur.history.length===8')
    assert not page.locator('#takePreview').is_visible()
    click('compareTakes')
    assert page.locator('.compare [data-do="compareTakes:1"]').is_visible()
    assert not page.locator('.compare [data-do="compareTakes:5"]').count()
    assert 'Current · 45%' in page.locator('.compare').inner_text()
    page.keyboard.press('Escape')
    click('shootNow')
    page.wait_for_function('!!cur.rendering')
    click('backTo3d')
    delayed.pop().fulfill(content_type='image/png', body=artwork('later.png', '#ff8800')['buffer'])
    ready()
    assert ev('cur.s.items.length===2 && !activeTreatment(cur.s) && cur.history.length===9')
    click('useTake:1')
    click('board')
    click('grid')
    click('frame:1')
    click('shootOpen')
    click('shootOpen:new')
    assert ev('activeRefs().length===2')
    click('shootMode:background')
    ev('cur.show=false')
    assert 'uses your ChatGPT limit' in page.locator('.shootSubmit').inner_text()
    click('shootNow')
    page.wait_for_function('!!cur.rendering')
    assert 'Generating the background' in page.locator('.shootProgress').inner_text()
    assert page.locator('#takeStrip .takeWorkingImage img').is_visible()
    assert 'Generating the background' in page.locator('.takeWorkingStatus').inner_text()
    click('shootOpen')
    page.wait_for_selector('.takeWorking', state='detached')
    click('shootOpen')
    assert page.locator('.takeWorking').is_visible()
    assert 'Don’t close Mogup' in page.locator('.shootSubmit').inner_text()
    click('insert:cup')
    assert 'Generating the background' in page.locator('.shootOpen').get_attribute('title')
    delayed.pop().fulfill(content_type='image/png', body=artwork('plate.png', '#223366')['buffer'])
    ready()
    assert not page.locator('#takePreview').is_visible()
    assert page.locator('#takeStrip [data-do="galleryTake:1"]').is_visible()
    # The image is on the canvas. The frame with the new cup is one Undo away and among the versions.
    assert ev('cur.s.mode==="generate" && cur.s.items.length===1 && !cur.show')
    assert ev('cur.history.at(-1).label==="Before restoring" && cur.history.at(-1).s.items.length===2')
    click('home')
    click('myCases')
    # The image is in its frame, so the page of projects has nothing to open.
    assert page.locator('[data-do="projectShoot:1:1"]').count() == 0
    click('project:1')
    click('grid')
    click('frame:1')
    click('tab:shoot')
    assert ev("panel==='shoot' && cur===project.frames[1]")
    assert ev("cur.shootMode==='frame'")
    click('undo')
    assert ev('cur.s.mode!=="generate" && cur.s.items.length===2')
    click('useTake:1')
    assert ev('cur.s.mode==="generate" && cur.s.items.length===1')
    click('backTo3d')
    assert ev('cur.s.mode==="studio" && cur.s.items.length===1')
    click('undo')
    click('undo')
    assert ev('cur.s.mode==="studio" && cur.s.items.length===2')
    # A response waits for the end of a drag. On a different frame it goes into its own one.
    page.fill('#idea', 'Delayed result')
    for state in ['drag', 'away', 'returned']:
        click('tab:shoot')
        click('shootMode:background')
        before = ev('JSON.stringify(cur.s)')
        takes = ev('cur.history.length')
        with page.expect_request('**/shoot'):
            click('shootNow')
        if state != 'drag':
            click('board')
            click('grid')
            click('frame:0')
            other = ev('JSON.stringify(cur.s)')
            if state == 'returned':
                click('board')
                click('frame:1')
        else:
            ev('drag={moved:false}')
        delayed.pop().fulfill(content_type='image/png', body=artwork('late.png', '#661155')['buffer'])
        if state == 'drag':
            page.wait_for_function('count => cur.history.length > count', arg=takes)
            page.wait_for_timeout(700)
            assert ev('JSON.stringify(cur.s)')==before
            ev('drag=null')
        page.wait_for_function('!project.frames[1].rendering')
        if state == 'away':
            assert ev('JSON.stringify(cur.s)')==other
            click('board')
            click('frame:1')
        assert not page.locator('#takePreview').is_visible()
        assert ev('cur.s.mode==="generate" && cur.picked===cur.history.length-1')
        click('undo')
        assert ev('JSON.stringify(cur.s)')==before
    before = ev('current().z')
    page.click('#models')
    page.locator('#effortRange').fill('1')
    page.click('#models')
    page.fill('#question', 'Lift it by 0.35 along Z')
    page.click('#send')
    page.get_by_role('button', name='Apply', exact=True).click()
    assert ev('current().y===0.35') and ev('current().z') == before
    ready()
    # A pin takes precedence over selection and over a wrong model-supplied index.
    click('object:0')
    coords=ev("""()=>{
      const r=photo.getBoundingClientRect()
      for(let y=.2;y<.85;y+=.025) for(let x=.1;x<.9;x+=.025) {
        const px=r.left+x*r.width, py=r.top+y*r.height
        if(document.elementFromPoint(px,py)===photo && pick(px,py)?.index===1) return [px,py]
      }
    }""")
    assert coords
    first_color=ev('current().color')
    page.click('#pinPoint')
    page.mouse.click(*coords)
    assert ev('obj===0 && chatOwner.point.target===cur.s.items[1]')
    page.fill('#question','Make this object blue')
    page.click('#send')
    page.wait_for_function("cur.s.items[1].color==='#4455ff'")
    assert ev('cur.s.items[0].color')==first_color
    click('undo')
    ready()
    # Old projects could have foliage behind the product, with or without a second overlay.
    ev("""() => {
        const s = project.frames[0].s
        s.leaves = true
        s.leafModes = {studio:true}
        s.treatment.key = shootKey(s)
        cur.s.leaves = true
        cur.s.overlay = effectLayer('blinds')
        markDirty()
    }""")
    ready()
    page.reload()
    click('project:1')
    assert ev('project.refs.length===2 && !!activeTreatment(project.frames[0].s) && uploads.has(project.frames[0].s.treatment.id)')
    assert ev('project.frames[0].s.oldLeaves && !project.frames[0].s.overlay')
    assert ev("project.frames[1].s.oldLeaves && project.frames[1].s.overlay.effect==='blinds'")
    click('home')
    click('startCase')
    click('photoStyle:1')
    assert not page.locator('.packExamples').count()
    assert ev("photoStyles.every(p=>!p.refs) && [...document.querySelectorAll('.stylePacks img')].every(i=>i.src.includes('/assets/style-'))")
    click('pickScene:c0')
    click('finishCase')
    click('shootOpen')
    click('shootOpen:new')
    assert ev('activeRefs().length===0 && selectedStyle()===photoStyles[1]')
    page.locator('[data-group=shootStyles] > summary').click()
    click('photoStyle:2')
    assert not page.locator('.packExamples').count()
    page.fill('#idea','test')
    page.fill('#idea','')
    assert page.locator('[data-do=shootNow]').is_enabled()
    click('shootNow')
    ready()
    assert calls[-1]['preset']=='direct' and len(calls[-1]['images'])==1
    assert plans[-1]['preset']=='direct' and plans[-1]['idea']==calls[-1]['idea']
    assert calls[-1]['idea']==''
    previous=ev('JSON.stringify(cur.s)')
    page.fill('#idea','Wrong camera')
    click('shootNow')
    ready()
    assert ev('cur.history.at(-1).shoot.review && JSON.stringify(cur.s)')==previous
    assert not page.locator('#takePreview').is_visible()
    last=ev('cur.history.length-1')
    assert page.locator('#takeStrip .takeStripList button').count()==ev("cur.history.filter(v=>v.shoot).length")
    assert page.locator('[data-do="galleryTake:'+str(last)+'"] small').is_visible()
    click('galleryTake:'+str(last))
    assert ev('activeTreatment(cur.s) && cur.picked')==last
    click('undo')
    assert ev('JSON.stringify(cur.s)')==previous
    click('compareTakes')
    # A picture that needs a look can be applied too: the person decides.
    assert page.locator('#panel .primary').is_enabled()
    click('compareTakes:close')
    click('useTake:'+str(last))
    assert ev('!!activeTreatment(cur.s)')
    click('undo')
    assert ev('JSON.stringify(cur.s)')==previous
    ev('previewTake()')
    assert page.locator('#versionPreview').is_visible()
    assert not page.locator('#versionPreview [data-do^="restoreVersion:"]').count()
    click('close')
    click('photoStyle:-2')
    assert ev('selectedStyle()===photoStyles[1]')
    click('photoStyle:-1')
    assert ev('activeRefs().length===0')
    ev("project.refs = [{id:'a'}, {id:'b'}]; cur.skipRefs=['a']")
    ev("run('copy')")
    assert ev("cur.photoStyle===-1 && activeRefs().length===1 && activeRefs()[0].id==='b'")
    assert ev("cur.skipRefs!==project.frames[0].skipRefs")
    ev("project.refs=[]")
    click('home')
    page.fill('#question','Make a glass 124 mm high')
    page.click('#send')
    page.wait_for_function("thread().at(-1)?.needsSource && !thread().at(-1).waiting")
    assert ev('!designs.length')
    page.fill('#question','The top is 94 mm wide')
    page.click('#send')
    page.wait_for_function('designs.length===1')
    ready()
    assert ev('current().glass && current().kind===designs[0].id && !designs[0].source')
    assert ev('readDesign({...designs[0],profile:[[0,1],[3,2]]})===null')
    # A case built from a description stays unsaved until the frame is stored through the dialog.
    assert ev('!!temporary && !projects.includes(project)')
    click('saveInfo'); page.click('#frameChooseCase'); page.select_option('#frameCaseTarget','new')
    page.click('#frameSaveCase [type=submit]')
    page.wait_for_function('!temporary && !dlg.open')
    ready()
    index=ev('projects.indexOf(project)')
    page.reload()
    click('project:'+str(index))
    if ev("page==='board'"): click('grid'); click('frame:0')
    assert ev("current().kind===designs[0].id && products[current().kind].profile.at(-1)[1]===124")
    click('object:0')
    click('tab:material')
    click('finish:2')
    assert not ev('current().glass')
    click('catalogMore')
    click('glass')
    assert ev('current().glass')
    assert ev("!isModelRequest('Make the background white') && isModelRequest('Build a folder from this dieline')")
    assert ev("promptKinds('cup')[0]==='cup' && promptKinds('business card 90×50')[0]==='card90'")
    assert ev("!promptKinds('tempered glass').length && !promptKinds('a case for a smartphone').length")
    assert ev("promptKinds('a box for business cards')[0]==='box' && promptKinds('billboard')[0]==='board6'")
    assert ev("!clearCreation('folder 228.6×304.8',promptKinds('folder 228.6×304.8'))")
    assert ev("promptKinds('latte cup')[0]==='cupLatte' && promptKinds('business card 85×55')[0]==='cardEuro'")
    assert ev("promptKinds('create a folder 90×50')[0]==='folderClosed' && !clearCreation('folder 90×50',['folderClosed'])")
    assert page.locator('.transformAxes [data-axis]').count()==6
    page.keyboard.press('r')
    assert page.locator('.transformAxes [data-handle=spin]').count()==3
    page.keyboard.press('g')
    assert page.locator('.transformAxes [data-handle=slide]').count()==3
    click('tool:move')
    assert page.locator('.transformAxes').first.is_visible()
    click('tool:select')
    page.click('.selectionAdd')
    page.click('#selectionMenu [data-do=write]')
    page.fill('#canvasText','Kiwi')
    page.locator('#canvasText').press('Enter')
    assert ev("current()[selected]==='Kiwi'") and page.input_value('#lettering')=='Kiwi'
    assert ev("document.querySelector('.quickActions').getBoundingClientRect().bottom <= document.querySelector('#viewport').getBoundingClientRect().bottom")
    ready()
    assert ev("""samples.filter(s=>isDevice(s.items[0])).every(s=>{
      const o=copy(s.items[0]), cap=o.cap, ring=o.ring
      caseItem(o,{colors:['#ff0000'],mark:'Mark'},0)
      if(o.color!=='#f8f8f8' || o.cap!==cap || o.ring!==ring || parts[o.kind][0]!=='Screen') return false
      setMaterialColor(o,'color','#667788')
      return o.cap===cap && o.ring===ring && o.color==='#667788' && !o.pages
    })""")
    # A plan with values out of range changes nothing; the request returns to the field for another try.
    scene=ev('JSON.stringify(cur.s)')
    page.fill('#question','Build a laptop, set it up and export a PNG')
    page.click('#send')
    page.get_by_text('values out of range: power, unknown').wait_for()
    assert ev('JSON.stringify(cur.s)')==scene
    assert page.input_value('#question')=='Build a laptop, set it up and export a PNG'
    with page.expect_download(timeout=30000) as download:
        page.click('#send')
    assert download.value.path().read_bytes().startswith(b'\x89PNG')
    assert ev("""current().kind==='laptopAir15' && current().color==='#66ccff' && current().cap==='#c5c8cc'
        && current().yaw===21 && current().x===.3 && current().layers.logo.y===576 && cur.s.softness===72
        && cur.s.overlay.angle===40 && cur.s.power!==10000 && !cur.s.unknown && !cur.s.tintShadows && current().lidAngle===110
        && selectedStyle().title==='Daylight' && cur.history.length>1""")
    ready()
    assert not errors, errors
    page.close()


def ev_laptop(page):
    return page.evaluate("""() => {
      const o = copy(current())
      caseItem(o,{colors:['#66ccff'],mark:'Logo'},0)
      return o.color==='#f8f8f8' && o.cap!=='#66ccff' &&
        parts[o.kind][0]==='Screen' && shadowShape(models[0]).points.length===16 &&
        frameBox.w>50 && frameBox.h>50 && Number.isFinite(frameBox.x)
    }""")

def library_test(page):
    """Keep style IDs across cases and verify all six spec-based laptop screens."""
    page.set_default_timeout(18000)
    page.goto(Path(__file__).resolve().parents[2].joinpath('index.html').as_uri())
    def click(action):
        unfold(page, action)
        page.locator('[data-do="'+action+'"]:visible').last.click()
    def saved():
        page.wait_for_function('!dirty && !writing && !failure')
    click('startCase')
    click('styleNew')
    page.fill('#styleName', 'Linen & light')
    with page.expect_file_chooser() as choose:
        click('refAdd')
    choose.value.set_files([artwork('a.png','#bb9955'), artwork('b.png','#e573aa')])
    click('styleSave')
    click('pickScene:c0')
    click('finishCase')
    saved()
    page.reload()
    click('startCase')
    page.locator('[data-do^="photoStyle:style-"]').click()
    click('pickScene:c1')
    click('finishCase')
    click('shootOpen')
    click('shootOpen:new')
    assert page.evaluate("selectedStyle().title==='Linen & light' && activeRefs().length===2 && project.photoStyle===projects[1].photoStyle")
    page.locator('[data-group=shootStyles] > summary').click()
    page.locator('.packExamples summary:visible').click()
    assert page.locator('.packExamples img:visible').count()==2
    saved()
    print('Style restored and reused in a second case')
    click('home')
    click('category:3')
    click('folder:ampoule')
    names = page.locator('.products.singles .product span').all_inner_texts()
    assert {'Glass vial', 'Frosted vial', 'Ribbed vial', 'Dropper bottle', 'Heavy dropper'} == set(names) and len(names) == 5, names
    assert page.locator('[data-do="folder:ampoule"] small').inner_text() == '5'
    assert not page.evaluate("samples.some(s => products[s.items[0].kind]?.dropper && productFolder(s.items[0].kind) !== 'ampoule')")
    # Every built-in enamel mug is glossy, on its card, as a new project and in the sets.
    mugs = page.evaluate("[...samples, ...sets, startScene('mugCamp')].flatMap(s => s.items).filter(o => o.kind === 'mugCamp').map(o => o.surfaceFinishId)")
    assert len(mugs) > 2 and set(mugs) == {'shell.enamel'}, mugs
    for kind in ['laptopAir','laptopAir15','laptopPro14','laptopPro16','laptopSurface','laptopThinkPad']:
        click('home')
        click('category:5')
        click('folder:laptop')
        index=page.evaluate("id=>samples.findIndex(x=>x.items[0].kind===id)",kind)
        click('start:'+str(index))
        click('object:0')
        assert ev_laptop(page)
        assert page.evaluate("id=>shootSubject(cur.s).includes(products[id].ref+' (geometry only, unbranded)')",kind)
        with page.expect_file_chooser() as choose:
            click('pages')
        choose.value.set_files(artwork(kind+'.png','#286bce'))
        page.wait_for_function('current().pages?.length===1')
        assert page.evaluate("id=>current().kind===id && uploads.get(current().pages[0]).filename===id+'.png'",kind)
        # A frame from the library belongs to no case yet: leaving it asks where to keep it.
        click('home')
        page.locator('#frameChooseCase').click()
        page.locator('#frameCaseTarget').select_option('new')
        page.locator('#frameSaveCase [type=submit]').click()
        page.wait_for_function("!temporary && page==='projects'")
        saved()
        print('Artwork applied',kind)
    page.reload()
    click('project:8')
    assert page.evaluate("projects.slice(3).every(p=>uploads.get(p.frames[0].s.items[0].pages[0]).filename===p.frames[0].s.items[0].kind+'.png')")
    page.close()


def popular_test(page):
    """Add object opens with Popular in every project until a person picks another section."""
    page.set_default_timeout(18000)
    page.goto(Path(__file__).resolve().parents[2].joinpath('index.html').as_uri())
    page.wait_for_selector('#question')
    kinds = 'card90 phone17 laptopAir cup badgeEvent sheetA4 penMetal book folderClosed toteCanvas teeClassic cupLatte box bottle can'.split()
    tiles = lambda: page.locator('#catalog .product').evaluate_all("tiles => tiles.map(b => b.dataset.do.split(':')[1])")
    group = page.locator('#modelGroup')
    for start in ('posterA2', 'can'):
        page.evaluate('kind => beginProject(startScene(kind))', start)
        assert group.input_value() == 'popular' and tiles() == kinds
    assert page.locator('#catalog [data-do="insert:phone17"] span').inner_text() == 'Smartphone'
    page.click('#catalog [data-do="insert:phone17"]')
    assert page.evaluate("cur.s.items[1].kind === 'phone17' && !cur.s.items[1].displayName")
    for section, kind in (('office', 'book'), ('package', 'box'), ('drink', 'can'), ('bottle', 'bottle'), ('bottle', 'cup'), ('drink', 'cup')):
        group.select_option(section)
        assert tiles().count(kind) == 1, section
    page.evaluate("beginProject(startScene('posterA2'))")
    assert group.input_value() == 'drink'
    page.close()


def back_label_test(page):
    page.set_default_timeout(8000)
    page.goto(Path(__file__).resolve().parents[2].joinpath('index.html').as_uri())
    page.wait_for_selector('#question')
    def action(name):
        unfold(page, 'backLabel' + name)
        page.click('[data-do=backLabel' + name + ']')
    def drag(x,y,u,v):
        page.mouse.move(x,y)
        page.mouse.down()
        page.mouse.move(u,v,steps=5)
        page.mouse.up()
    def saved():
        page.wait_for_function('!dirty && !writing && !failure')
    page.evaluate("""() => {
        cur.s=startScene('box')
        project.last=cur
        page='editor'; panel='material'; selected='object'; tool='select'; obj=0
        modelIndex=connections.findIndex(c=>c.provider==='local')
        redraw()
    }""")
    assert page.evaluate("['can','bottle'].every(kind => { const d=backLabelDraft({kind}); return d.amount.includes('ml') && d.product==='Fruit drink' && d.market==='eu' })")
    action('Toggle')
    assert page.input_value('#backLabelProduct') and page.input_value('#backLabelAmount')
    assert page.evaluate('!!current().backLabel?.text && cur.undo.length > 0')
    assert page.locator('[data-do=backLabelApply]').count()==0
    action('Generate')
    assert page.evaluate('cur.s.angle===backView(current()).angle && cur.s.elev===backView(current()).elev')
    zone=page.locator('.backRegion .limit').bounding_box()
    before_rect=page.evaluate('current().backLabel.rect')
    drag(zone['x']+zone['width']*.5,zone['y']+zone['height']*.5,zone['x']+zone['width']*.54,zone['y']+zone['height']*.5)
    moved=page.evaluate('current().backLabel.rect')
    assert moved != before_rect
    stage=page.locator('#viewport').bounding_box()
    page.mouse.click(stage['x']+5,stage['y']+stage['height']-5)
    assert page.evaluate('!!current().backLabel?.text')
    assert page.evaluate('current().backLabel.rect') == moved
    page.click('[data-do=undo]')
    page.click('[data-do=undo]')
    assert page.evaluate('!!current().backLabel')  # new label was already committed on Add
    page.click('[data-do=undo]')
    assert page.evaluate('!current().backLabel')
    page.click('[data-do=redo]')
    page.evaluate("selected='object'; panel='material'; redraw()")
    r=page.locator('.backRegion .limit').bounding_box()
    assert page.evaluate('''()=>{
      const polygon = document.querySelector('.backRegion [data-zone]')
      return Array.from(document.querySelectorAll('.backRegion circle')).every(c =>
        Array.from(polygon.points).some(p=>Math.hypot(p.x-c.cx.baseVal.value,p.y-c.cy.baseVal.value)<.1))
    }''')
    for corner,u,v in [('00',.18,.21),('11',.80,.76)]:
        c=page.locator(f'.backRegion [data-corner="{corner}"]').bounding_box()
        drag(c['x']+c['width']/2,c['y']+c['height']/2,r['x']+r['width']*u,r['y']+r['height']*v)
    before=page.evaluate('current().backLabelDraft.rect')
    assert abs(before['w']-.62)<.02
    x,y=r['x']+r['width']*.5,r['y']+r['height']*.5
    drag(x,y,x+r['width']*.07,y+10)
    after=page.evaluate('current().backLabelDraft.rect')
    assert after['x'] > before['x']+.04 and after['w']==before['w']
    page.fill('#backLabelProduct','\u0428\u043e\u043a\u043e\u043b\u0430\u0434')
    page.select_option('#backLabelMarket','us')
    action('Generate')
    text=page.input_value('#backLabelText')
    assert 'Ingredients' in text and not any('\u0400'<=c<='\u04ff' for c in text)
    assert page.evaluate("""()=>{
      const o=current(), d=o.backLabelDraft
      // Read the quiet zone on the printed layer before compositing it on the box.
      function coverage(color,glass,side){
        const img=labelCanvas({...o,color,glass},{...d,side})
        const w=img.width,h=img.height,pad=Math.min(w,h)*.05
        const codeW=Math.min((w-2*pad)*.46,h*.55)
        const x=side==='left'?pad+codeW*.03:w-pad-codeW*.03
        return img.getContext('2d').getImageData(x,h-pad-codeW*.25,1,1).data[3]
      }
      return d.market==='us' && coverage('#e3c69a',false,'right')===0 &&
        coverage('#212121',false,'right')===255 && coverage('#e3c69a',true,'left')===255
    }""")
    saved()
    page.reload()
    page.wait_for_selector('#question')
    assert page.evaluate('current().backLabelDraft.text')==text
    page.evaluate("page='editor';panel='material';selected='object';tool='select';redraw()")
    unfold(page, 'backLabelToggle')
    if not page.locator('#backLabelText').is_visible(): page.locator('[data-group=backLabelContent] > summary').click()
    page.fill('#backLabelText','Changed print')
    assert page.evaluate('current().backLabel.text')=='Changed print'
    page.locator('#backLabelText').blur()
    page.click('[data-do=undo]')
    assert page.evaluate('current().backLabel.text')==text
    assert page.evaluate('JSON.stringify(current().backLabel.rect)===JSON.stringify('+str(after)+')')
    assert page.evaluate("""()=>{
      const a=copy(cur.s), b=copy(cur.s)
      delete b.items[0].backLabel
      function pixels(s){
        const c=document.createElement('canvas')
        paint(s,c,760,false,true,false,true)
        return new Uint32Array(c.getContext('2d').getImageData(0,0,c.width,c.height).data.buffer)
      }
      const printed=pixels(a), blank=pixels(b)
      return printed.filter((p,i)=>p!==blank[i]).length>150
    }""")
    print('PASS · back label area, drag, locale, live edit, undo, reload, Filament export')


def my_cases_test(page):
    page.goto(Path(__file__).resolve().parents[2].joinpath('index.html').as_uri())
    def click(action):
        unfold(page, action)
        page.locator('[data-do="'+action+'"]:visible').last.click()
    page.evaluate("""() => {
      const base=copy(projects[0])
      projects.splice(0,projects.length,...Array.from({length:5},(_,i)=>{
        const p=copy(base); p.name='Case '+i; p.opened=i+1; return p
      }))
      project=projects[0]; overview()
    }""")
    click('startCase'); page.fill('#caseName','Draft fixture'); click('pickScene:mcan'); click('cancelCase')
    page.wait_for_function('!dirty && !writing && !failure')
    # Existing versions persisted only the newest draft.
    page.evaluate("""()=>new Promise(resolve=>{
      const tx=db.transaction('studio','readwrite'), store=tx.objectStore('studio')
      const request=store.get('projects')
      request.onsuccess=()=>{const value=request.result; delete value.olderDrafts; store.put(value,'projects')}
      tx.oncomplete=resolve.bind(null,true)
    })""")
    page.reload()
    click('startCase'); page.fill('#caseName','Second draft'); click('cancelCase')
    page.wait_for_function('!dirty && !writing && !failure')
    page.reload()
    click('myCases')
    assert page.locator('.shelf .projectRow').count()==5
    drafts=page.locator('.shelf .draftRow')
    assert drafts.count()==0
    page.locator('.projectRow').first.click(button='right')
    assert page.locator('.groupBar').is_visible()
    page.keyboard.press('Escape')
    click('myDrafts')
    assert drafts.count()==2 and 'Draft fixture' in drafts.last.inner_text()
    click('resumeCase:1'); assert page.input_value('#caseName')=='Draft fixture'
    assert page.evaluate("brief.picked.has('mcan')")
    click('cancelCase')
    assert drafts.count()==2 and 'Second draft' in drafts.last.inner_text()
    click('discardCase:1'); click('deleteDraft:1')
    page.wait_for_function('!dirty && !writing && !failure')
    page.reload(); click('myDrafts')
    assert drafts.count()==1 and 'Draft fixture' in drafts.first.inner_text()
    click('resumeCase'); click('finishCase'); click('home')
    assert page.locator('.homeCases').is_visible()
    click('myCases')
    assert drafts.count()==0 and page.locator('.shelf .projectRow').count()==6
    page.locator('.projectRow').first.click()
    click('home'); assert page.locator('.homeCases').is_visible()


def old_phone_test(page):
    """A saved phoneCompact had a 16:9 screen. Its layers keep their place over the picture, and are fitted once."""
    page.goto(Path(__file__).resolve().parents[2].joinpath('index.html').as_uri())
    page.wait_for_selector('#question')
    items = """frames().at(-1).s.items"""
    page.evaluate("""async () => {
        await studioStarted
        const picture=async h=>{
            const c=surface(900,h); c.fillStyle='#2458c8'; c.fillRect(0,0,900,h)
            const img=await createImageBitmap(c.canvas), id='\\u0000asset'+uploads.size
            img.filename='screen.png'; uploads.set(id,img); return id
        }
        const short=await picture(1600), long=await picture(3600), mark=await picture(500)
        const s=startScene('phone17'), blank=s.items[0]
        delete blank.pages
        const phone=(kind,fields)=>{
            const o={...copy(blank),kind,color:'#ffadd0',logo:mark,print1:'Summer sale',...fields}
            o.layers.logo={...transform(120,300),sx:.8,sy:.8}
            o.layers.print1={...transform(0,576),sx:1.1,sy:1.1}
            o.layers.print2={...transform(20,900),sticker:true}
            return o
        }
        s.items=[phone('phoneCompact',{pages:[short],page:0,scroll:0}), phone('phoneCompact',{pages:[short],page:0,scroll:0,color:'#123456'}),
            phone('phoneCompact',{}), phone('phoneCompact',{pages:[long,long],page:1,scroll:30}), phone('phonePro',{pages:[short],page:0,scroll:0}),
            phone('phone17',{pages:[short],page:0,scroll:0})]
        project.frames.push({...cur,s,history:[{s:copy(s),label:'Old'}],undo:[],redo:[]})
        markDirty()
    }""")
    before = page.evaluate(items)
    page.wait_for_function('!dirty && !writing && !failure')

    def reload():
        page.reload()
        page.evaluate('studioStarted')
        return page.evaluate(items)

    after = reload()
    assert [o['kind'] for o in after] == ['phone17'] * 4 + ['phone18Pro', 'phone17']
    assert page.evaluate('JSON.stringify(frames().at(-1).history[0].s.items)===JSON.stringify(' + items + ')')
    old, new = 103.94 / 58.44, page.evaluate('formats.phone17[2]/formats.phone17[1]')

    def place(o, key, screen, picture):
        # Center from the left and from the top of the picture, and size, all in screen widths.
        layer, top = o['layers'][key], (screen - picture) * (o['scroll'] / 100 if picture > screen else .5)
        unit = screen / 1152
        return [layer['x'] * unit, layer['y'] * unit - top, layer['sx'] * unit, layer['sy'] * unit]

    for i, picture in enumerate([16 / 9, 16 / 9, old, 4]):
        for key in ['logo', 'print1']:
            a, b = place(before[i] | {'scroll': before[i].get('scroll', 0)}, key, old, picture), place(after[i] | {'scroll': after[i].get('scroll', 0)}, key, new, picture)
            assert all(abs(x - y) < 1e-6 for x, y in zip(a, b)), (i, key, a, b)
        assert after[i]['layers']['print2'] == before[i]['layers']['print2']
    assert [o['color'] for o in after] == ['#000000', '#123456'] + [before[i]['color'] for i in range(2, 6)]
    assert after[4] == before[4] | {'kind': 'phone18Pro'} and after[5] == before[5]
    # Saving again, a copy of the object and undo keep the fitted layers.
    page.evaluate("""() => {
        cur=project.last=project.frames.at(-1); page='editor'; panel='item'; obj=0; selected='object'
        change(s=>s.items.push(copy(s.items[0])))
    }""")
    assert page.evaluate('cur.s.items.at(-1).layers') == after[0]['layers']
    page.wait_for_function('!dirty && !writing && !failure')
    assert reload() == after + [after[0]]
    page.evaluate("() => { cur=project.last=project.frames.at(-1); page='editor'; change(s=>s.items.pop()); run('undo') }")
    assert page.evaluate('cur.s.items') == after + [after[0]]


def axes_page(page):
    """The editor with a mug, and a real drag of a ring or an arrow."""
    page.set_default_timeout(30000)
    errors = []
    page.on('pageerror', lambda e: errors.append(e))
    page.goto(Path(__file__).resolve().parents[2].joinpath('index.html').as_uri())
    page.wait_for_function('window.studioStarted')
    ev = page.evaluate
    ev('window.studioStarted')
    ev("""()=>{
      window.open1=(turn,camera)=>{
        const s=startScene('cup')
        Object.assign(s,{floating:true,angle:0,elev:8},camera)
        Object.assign(s.items[0],turn)
        beginProject(s)
        selectLayer('object')
      }
      // The axes of the model on the canvas, not those the handles are drawn from.
      window.axesNow=()=>{
        draw()
        return [0,1,2].map(i=>new T.Vector3().setFromMatrixColumn(models[0].matrixWorld,i).normalize().toArray())
      }
      window.degrees=(a,b)=>new T.Vector3(...a).angleTo(new T.Vector3(...b))/rad
      window.place=()=>['x','y','z','scale','height'].map(k=>current()[k])
      window.turnNow=()=>['pitch','yaw','roll'].map(k=>current()[k]||0)
    }""")

    def drag(handle, axis, dx, dy, button='left'):
        # A ring that is edge-on lies behind the arrows: turn the camera until there is a place to take it.
        for angle in (-30, 0, 30, 60, 90):
            spot = ev("""([handle,axis,angle])=>{
              cur.s.angle=angle
              draw()
              const el=$('.transformAxes [data-handle='+handle+'][data-axis='+axis+']')
              const path=handle==='spin'?el.querySelector('path'):null, m=el.ownerSVGElement.getScreenCTM()
              for (let k=0;k<40;k++) {
                const c=el.querySelector('circle'), p=path ? path.getPointAtLength(path.getTotalLength()*((.1+k/40)%1))
                  : {x:c.cx.baseVal.value,y:c.cy.baseVal.value}
                const q=new DOMPoint(p.x,p.y).matrixTransform(m)
                if (document.elementFromPoint(q.x,q.y)?.closest('[data-handle]')===el) return [q.x,q.y]
              }
            }""", [handle, axis, angle])
            if spot: break
        x, y = spot
        page.mouse.move(x, y)
        page.mouse.down(button=button)
        page.mouse.move(x + dx, y + dy, steps=4)
        path = ev('drag.path')
        reading = page.locator('.readout').inner_text()
        page.mouse.up(button=button)
        return path, reading
    return ev, drag, errors


def reset_place_test(page):
    """The reset button covers neither the lock nor the other handles of a small mug, wherever it stands."""
    ev, drag, errors = axes_page(page)
    page.set_viewport_size({'width': 1280, 'height': 800})
    spots = ev("""async()=>{
      const out=[]
      for (const scale of [.12,.2,.35]) for (const px of [-.6,-.5,0,.5,.55,.6]) for (const py of [-.55,0,.2,.55]) {
        if (px===-.6 && py===-.55) open1({roll:30,scale,height:scale},{floating:false,mode:'studio',bg:6})
        Object.assign(cur.s,{px,py})
        draw()
        await new Promise(requestAnimationFrame)
        const button=$('.resetTurn'), area=stage.getBoundingClientRect()
        if (!button) { out.push([scale,px,py,'none']); continue }
        const r=button.getBoundingClientRect()
        const over=[...document.querySelectorAll('.bounds .lock,.bounds .rotation,.bounds i,.bounds .partTag,.selectionAdd,.transformAxes [data-handle] circle')]
          .filter(node=>{
            const n=node.getBoundingClientRect()
            return n.width && n.right>r.left && n.left<r.right && n.bottom>r.top && n.top<r.bottom
          }).map(node=>node.className.baseVal ?? node.className)
        if (over.length || r.left<area.left || r.right>area.right || r.top<area.top || r.bottom>area.bottom) out.push([scale,px,py,over])
      }
      return out
    }""")
    assert not spots, spots
    assert not errors, errors
    page.close()


def own_axes_test(page):
    """The rings and the arrows follow the axes of a turned object, and a button in the frame returns its first turn."""
    ev, drag, errors = axes_page(page)
    # The usual tilt, three turns in a row, and the pitch where the stored angles lose one of their axes.
    for turn in ({'yaw': 12, 'pitch': 18, 'roll': 36}, {'pitch': 90}, {'pitch': -89.99, 'yaw': 30}):
        ev('turn=>open1(turn,{elev:20})', turn)
        for i, axis in enumerate('xyz'):
            before = ev('axesNow()')
            path, reading = drag('spin', axis, 40, 25)
            after = ev('axesNow()')
            turned = [ev('([a,b])=>degrees(a,b)', pair) for pair in zip(before, after)]
            assert turned[i] < .1, (turn, axis, turned)
            assert abs(path) > 3 and all(abs(turned[j] - abs(path)) < .1 for j in range(3) if j != i), (turn, axis, path, turned)
            assert reading.endswith(f'{round(path)}°'), (path, reading)

    # The rings and the round handle stop at every 10°, from any start, and leave no long fractions.
    for axis, key in (('x', 'pitch'), ('y', 'yaw'), ('z', 'roll')):
        ev('turn=>open1(turn,{elev:20})', {'yaw': 13.0000000000000018 if axis == 'y' else 0})
        _, reading = drag('spin', axis, 40, 25)
        value = ev(f'current().{key}')
        assert value % 10 == 0 and abs(value) >= 10 and reading.endswith('°') and '.' not in reading, (axis, value, reading)
    ev("open1({yaw:13},{elev:20}); run('tool:rotate')")
    box = page.locator('.rotation').bounding_box()
    page.mouse.move(box['x'] + 5, box['y'] + 5)
    page.mouse.down()
    page.mouse.move(box['x'] + 45, box['y'] + 5, steps=8)
    page.mouse.up()
    assert ev('current().yaw % 10 === 0 && current().yaw > 13'), ev('turnNow()')
    ev("run('tool:select')")

    # An arrow of a tilted object moves it along its own axis.
    ev('open1({yaw:12,pitch:18,roll:36})')
    for i, axis in enumerate('xyz'):
        before, along = ev('place()'), ev('axesNow()')[i]
        path, _ = drag('slide', axis, 30, 20)
        after = ev('place()')
        assert abs(path) > .01 and all(abs(b - a - d * path) < 1e-6 for a, b, d in zip(before, after, along)), (axis, before, after)

    # Reset keeps the place and the size, is one step of undo and leaves with the turn.
    button = page.locator('.bounds [data-do=resetTurn]')
    before, turn = ev('place()'), ev('turnNow()')
    assert button.get_attribute('aria-label') == 'Reset rotation'
    assert ev("""()=>{
      const r=$('.resetTurn').getBoundingClientRect(), b=$('.bounds').getBoundingClientRect()
      return r.left>b.left+b.width/2 && r.right<b.right && r.top>b.top && r.bottom<b.top+b.height/2 &&
        [...document.querySelectorAll('.bounds .partTag,.bounds i,.rotation,.lock,.selectionAdd')].every(node=>{
          const n=node.getBoundingClientRect()
          return n.right<=r.left || n.left>=r.right || n.bottom<=r.top || n.top>=r.bottom
        })
    }""")
    button.click()
    assert ev('turnNow()') == [0, 0, 0] and ev('place()') == before and not button.count()
    # Undo and redo clear the selection.
    ev("run('undo'); selectLayer('object')")
    assert ev('turnNow()') == turn and ev('place()') == before and button.count() == 1
    ev("run('redo'); selectLayer('object')")
    assert ev('turnNow()') == [0, 0, 0] and not button.count()

    # A mug lying on the floor stands on it again.
    ev("open1({yaw:0},{floating:false,mode:'studio',bg:6})")
    drag('spin', 'z', 60, 60)
    assert ev('Math.abs(current().roll)>5 && Math.abs(lowestPoint(current()))<1e-3')
    button.focus()
    page.keyboard.press('Enter')
    assert ev('turnNow()') == [0, 0, 0] and ev('current().y') == 0

    # A notebook lying in a composition was never turned, and it returns to lying in its place.
    ev("beginProject(sets.find(s=>s.name==='Mug and pen')); obj=1; selectLayer('object')")
    before = ev('place()')
    assert ev('turnNow()') == [-90, 0, 0] and not button.count()
    drag('spin', 'x', 40, 40)
    assert ev('turnNow()') != [-90, 0, 0]
    button.click()
    assert ev('turnNow()') == [-90, 0, 0] and not button.count()
    assert all(abs(a - b) < 1e-5 for a, b in zip(before, ev('place()')))
    # A project saved before the turn was recorded has nothing to return it to.
    ev("delete current().start; selectLayer('object')")
    assert not button.count()

    # Panning that starts on an arrow or a ring moves the frame. The outline stays and the object is not touched.
    ev('open1({yaw:20})')
    for handle, mouse in (('slide', 'left'), ('spin', 'left'), ('slide', 'middle')):
        ev('cur.s.px=cur.s.py=0; draw()')
        before = ev('JSON.stringify(current())')
        if mouse == 'left': page.keyboard.down('Space')
        drag(handle, 'x', 50, 30, mouse)
        if mouse == 'left': page.keyboard.up('Space')
        assert ev('cur.s.px>.02 && cur.s.py>.02') and page.locator('.bounds').count() == 1, (handle, mouse)
        assert ev('JSON.stringify(current())') == before and not errors, (handle, mouse, errors)
    page.close()


def round_handle_test(page):
    """Whatever the tilt, the round handle turns the object around the vertical and leaves it on the floor."""
    ev, drag, errors = axes_page(page)
    button = page.locator('.bounds [data-do=resetTurn]')
    def round_handle(dx):
        r = page.locator('.rotation').bounding_box()
        x, y = r['x'] + r['width'] / 2, r['y'] + r['height'] / 2
        page.keyboard.down('Shift')
        page.mouse.move(x, y)
        page.mouse.down()
        page.mouse.move(x + dx, y + 15, steps=6)
        path = ev('drag.path')
        page.mouse.up()
        page.keyboard.up('Shift')
        return path

    for turn in ({}, {'pitch': -90}, {'pitch': 20, 'yaw': 10, 'roll': 30}, {'roll': 180}):
        ev("""turn=>{
          open1(turn,{floating:false,mode:'studio',bg:6})
          settleScene(cur.s)
          keepTurn(current())
          selectLayer('object')
        }""", turn)
        before, axes, first, steps = ev('place()'), ev('axesNow()'), ev('turnNow()'), ev('cur.undo.length')
        assert round_handle(94) == 75
        expected = ev("""axes=>axes.map(a=>new T.Vector3(...a).applyAxisAngle(new T.Vector3(0,1,0),75*rad).toArray())""", axes)
        assert all(ev('([a,b])=>degrees(a,b)', pair) < .1 for pair in zip(expected, ev('axesNow()'))), turn
        assert abs(ev('lowestPoint(current())')) < 1e-5 and ev('cur.undo.length') == steps + 1, turn
        assert button.count() == 1
        ev("run('resetTurn')")
        assert ev('turnNow()') == first and all(abs(a - b) < 1e-5 for a, b in zip(before, ev('place()'))), turn
        assert round_handle(452) == 360
        assert all(ev('([a,b])=>degrees(a,b)', pair) < .1 for pair in zip(axes, ev('axesNow()'))) and not button.count(), turn
        assert all(abs(a - b) < 1e-5 for a, b in zip(before, ev('place()'))), turn

    assert not errors, errors
    page.close()


def floor_moves_test(page):
    """Above a floor the arrows keep the height, except the steep one, and that one stops at the floor."""
    ev, drag, errors = axes_page(page)
    for turn in ({}, {'pitch': -90}, {'yaw': 25, 'roll': 40}, {'pitch': 20, 'roll': 30}):
        for lift in (0, 1) if len(turn) == 2 else (0,):
            ev("""([turn,lift])=>{
              open1(turn,{floating:false,mode:'studio',bg:6,elev:20})
              settleScene(cur.s)
              current().y+=lift
              cur.s.items.push({...startScene('can').items[0],x:3.3,z:-2.1})
              selectLayer('object')
            }""", [turn, lift])
            low = ev('lowestPoint(current())')
            floor, neighbour = ev('receiverFloorY()'), ev('JSON.stringify(cur.s.items[1])')
            assert abs(low - lift) < 1e-3, (turn, low)
            for i, axis in enumerate('xyz'):
                steep = abs(ev('axesNow()')[i][1]) > .7
                for dx, dy in ((40, 30), (-40, -30)):
                    before, steps = ev('place()'), ev('cur.undo.length')
                    path, _ = drag('slide', axis, dx, dy)
                    after, now = ev('place()'), ev('lowestPoint(current())')
                    assert ev('cur.undo.length') == steps + 1 and now > -1e-5, (turn, lift, axis, now)
                    # The drawn floor goes down after an object under it, and the neighbour would hang above it.
                    assert abs(ev('receiverFloorY()') - floor) < 1e-5 and ev('JSON.stringify(cur.s.items[1])') == neighbour, (turn, axis)
                    assert before[3:] == after[3:] and (abs(path) > .01 or steep), (turn, axis, path)
                    if not steep: assert abs(now - low) < 1e-5 and before[1] == after[1], (turn, lift, axis, now)
                    # Undo clears the selection.
                    if dx > 0: ev("run('undo'); selectLayer('object')")
                    else: ev("([x,y,z])=>{Object.assign(current(),{x,y,z}); draw()}", before[:3])
                    assert ev('place()') == before
    # The steep arrow lifts a tilted mug and brings it back to the floor, not under it.
    ev("""()=>{
      open1({roll:40},{floating:false,mode:'studio',bg:6,elev:10})
      settleScene(cur.s)
      selectLayer('object')
    }""")
    drag('slide', 'y', -40, -60)
    assert ev('lowestPoint(current())') > .1
    drag('slide', 'y', 120, 180)
    assert abs(ev('lowestPoint(current())')) < 1e-5
    assert not errors, errors
    page.close()


def cans_test(page):
    """The plain can is one tile. Its other two views are not listed, and saved picks of them open as before."""
    page.set_default_timeout(9000)
    errors = []
    page.on('pageerror', lambda e: errors.append(e))
    page.goto(Path(__file__).resolve().parents[2].joinpath('index.html').as_uri())
    page.wait_for_function('window.studioStarted')
    ev = page.evaluate
    tiles = lambda: ev("[...document.querySelectorAll('.products .product')].map(b=>b.dataset.do)")

    assert page.locator('.filters [data-do="category:4"]').inner_text().strip() == 'Bottles and cans'
    page.click('.filters [data-do="category:4"]')
    compositions = ev("sets.filter(s=>s.items.some(o=>o.kind==='can')).length")
    assert page.locator('[data-do="folder:can"] small').inner_text() == str(1 + compositions)
    page.click('[data-do="folder:can"]')
    assert [a for a in tiles() if not a.startswith('set:')] == ['start:2']
    page.fill('#librarySearch', 'can')
    assert 'start:2' in tiles() and not {'mockup:4', 'mockup:5'} & set(tiles())
    page.fill('#librarySearch', '')

    page.click('[data-do=startCase]')
    assert page.locator('[data-do=moreScenes]').inner_text().strip().endswith('· 8')
    page.click('[data-do=moreScenes]')
    views = [a for a in tiles() if a.startswith('pickScene:v')]
    assert views == ['pickScene:v' + n for n in '01236789']
    page.fill('#librarySearch', 'can')
    assert 'pickScene:mcan' in tiles() and not {'pickScene:v4', 'pickScene:v5'} & set(tiles())
    page.fill('#librarySearch', '')

    # A case setup saved before this update can hold the two hidden views, by number.
    ev("brief.picked = new Set(['v4', 'v5', 'v6', 'v9']); markDirty()")
    page.wait_for_function('!dirty && !writing && !failure')
    page.reload()
    page.wait_for_function('window.studioStarted')
    page.click('[data-do=resumeCase]')
    page.click('[data-do=reviewPicks]')
    assert tiles() == ['pickScene:v4', 'pickScene:v5', 'pickScene:v6', 'pickScene:v9']
    page.click('[data-do=finishCase]')
    made = """frames().map(f=>[f.s.items[0].kind, f.s.ground, f.s.items[0].color])"""
    expected = ev("['v4','v5','v6','v9'].map(id=>{const s=caseTemplate(id); return [s.items[0].kind, s.ground, s.items[0].color]})")
    assert ev(made) == expected and [e[0] for e in expected] == ['can', 'can', 'bottle', 'cup']
    assert ev("['v4','v5','v6','v7','v8','v9'].map(id=>caseTemplate(id).name)") == [
        'Can · Front', 'Can · Floating', 'Bottle · Front', 'Bottle · Floating', 'Mug · Front', 'Mug · Floating']
    # The project with these cans opens as it was.
    page.wait_for_function('!dirty && !writing && !failure')
    page.reload()
    page.wait_for_function('window.studioStarted')
    page.click('[data-do^="project:"]')
    assert ev(made) == expected
    assert not errors, errors
    print('PASS · one plain can tile, saved views keep their numbers', flush=True)
    page.close()


def print_names_test(page):
    """Printed things carry their size on the tile. Search, the agent and the names of frames keep working."""
    page.set_default_timeout(9000)
    errors = []
    page.on('pageerror', lambda e: errors.append(e))
    page.goto(Path(__file__).resolve().parents[2].joinpath('index.html').as_uri())
    page.wait_for_function('window.studioStarted')
    ev = page.evaluate
    names = {'card90': 'B-card 90 × 50', 'cardEuro': 'B-card 85 × 55', 'cardUS': 'B-card 88.9 × 50.8',
             'cardPortrait': 'B-card 50 × 90', 'cardSquare': 'B-card 65 × 65', 'flyerDL': 'DL flyer 99 × 210',
             'posterA2': 'A2 poster 420 × 594', 'sheetA3': 'A3 sheet 297 × 420', 'sheetA4': 'A4 sheet 210 × 297',
             'sheetA5': 'A5 sheet 148 × 210', 'sheetA6': 'A6 sheet 105 × 148', 'bookletA5': 'A5 brochure 148 × 210',
             'badgeClip': 'Clip badge 90 × 60', 'badgeEvent': 'Event badge 90 × 120'}
    assert ev('kinds=>kinds.map(kindName)', list(names)) == list(names.values())
    # The names of the named spans that do not fit in one line.
    broken = """([root, names]) => [...document.querySelectorAll(root + ' .product span')]
        .filter(e => names.includes(e.textContent.replaceAll('\\u00a0', ' ')))
        .filter(e => e.scrollWidth > e.clientWidth || e.clientHeight > 1.6 * parseFloat(getComputedStyle(e).fontSize)).map(e => e.textContent)"""
    # The names that are cut or have their size broken. A second line between the name and the size is fine.
    wrong = """([root, names]) => [...document.querySelectorAll(root + ' .product span')].filter(e => {
        const text = e.textContent.replaceAll('\\u00a0', ' ')
        if (!names.includes(text)) return false
        const size = document.createRange()
        size.setStart(e.firstChild, text.search(/[\\d.]+ × [\\d.]+$/))
        size.setEnd(e.firstChild, text.length)
        return e.scrollWidth > e.clientWidth || e.scrollHeight > e.clientHeight + 1 || size.getClientRects().length > 1
      }).map(e => e.textContent)"""
    shown = lambda root: ev('([root, names]) => [...document.querySelectorAll(root + " .product span")].map(e=>e.textContent.replaceAll("\\u00a0", " ")).filter(t => names.includes(t))',
                            [root, list(names.values())])

    # Popular on Home is one line at a usual width. The smallest window of the app wraps a long name, never cuts it.
    for width, height, check in [(1280, 735, broken), (1024, 680, wrong)]:
        page.set_viewport_size({'width': width, 'height': height})
        assert len(shown('.homePopular')) == 5 and not ev(check, ['.homePopular', list(names.values())]), (
            width, shown('.homePopular'), ev(check, ['.homePopular', list(names.values())]))
    page.set_viewport_size({'width': 1280, 'height': 735})

    # A thing is named the same in both Popular blocks: on Home and in Add object.
    home = ev("""Object.fromEntries([...document.querySelectorAll('.homePopular .product')]
        .map(b => [samples[b.dataset.do.split(':')[1]].items[0].kind, b.querySelector('span').textContent.replaceAll('\\u00a0', ' ')]))""")
    page.click('.filters [data-do="category:7"]')
    assert sorted(shown('.shelf')) == sorted(names.values()) and not ev(broken, ['.shelf', list(names.values())])
    found = """q => samples.filter(s => matchesMockup(s, q)).map(s => s.items[0].kind)"""
    cards = {'card90', 'cardEuro', 'cardUS', 'cardPortrait', 'cardSquare'}
    assert cards <= set(ev(found, 'business card'))
    # The old words still find the same things.
    for query, kind in [('rounded card', 'cardEuro'), ('portrait card', 'cardPortrait'), ('square card', 'cardSquare'),
                        ('us card', 'cardUS'), ('flyer', 'flyerDL'), ('sheet', 'sheetA4'), ('badge', 'badgeEvent')]:
        assert kind in ev(found, query), query
    assert set(ev(found, 'b-card')) >= cards
    # A size is found however it is typed: with ×, with x from either keyboard, with or without spaces.
    for typed, kind in [('90 × 60', 'badgeClip'), ('90 × 50', 'card90'), ('88.9 × 50.8', 'cardUS'), ('210 × 297', 'sheetA4')]:
        size = ev(found, typed)
        assert kind in size, typed
        for other in ['x', ' x ', '\u0445', '×']:
            assert ev(found, typed.replace(' × ', other)) == size, typed.replace(' × ', other)
    assert 'badgeClip' in ev(found, 'clip badge 90x')
    assert ev("['add a business card','add a rounded business card','add a flyer','add a badge'].map(t=>promptKinds(t))") == [
        ['card90'], ['cardEuro'], ['flyerDL'], ['badgeClip']]
    # The chat understands every name on a tile.
    assert ev("names => Object.fromEntries(Object.entries(names).map(([k,n])=>[k,promptKinds(n)]))", names) == {
        k: [k] for k in names}
    assert ev("promptKinds('add a B-card')") == ['card90']
    # A draft named like its tile is found by the old words and by its size typed any way.
    assert ev("""(() => { const s = startScene('cardEuro'), p = {kind: 'draft', name: s.name, frames: [{s}]}
        return ['85x55', 'business card', 'rounded card', 'b-card', '65x65'].map(q => projectFound(p, q)) })()""") == [
        True, True, True, True, False]

    # A case is named by the brand and the product, without the size. Frames saved under the old tile names are too.
    assert ev("['card90','flyerDL','posterA2','sheetA4','bookletA5','badgeEvent'].map(k=>productTitle(startScene(k)))") == [
        'Business card', 'DL flyer', 'A2 poster', 'A4 sheet', 'A5 brochure', 'Event badge']
    assert ev("""['Business cards','Rounded card','US card','Portrait card','Square card','DL flyer','A2 poster','A3 sheet','A4 sheet',
        'A5 sheet','A6 sheet','A5 brochure','Clip badge','Event badge','B-card 90 × 50','A4 sheet 210 × 297']
        .every(name=>standardName({name, items:[{kind:'card90'}]}))""")

    ev("beginProject(startScene('card90'))")
    added = ev("""Object.fromEntries([...document.querySelectorAll('#catalog .product')]
        .map(b => [b.dataset.do.split(':')[1], b.querySelector('span').textContent.replaceAll('\\u00a0', ' ')]))""")
    both = home.keys() & added.keys()
    assert {'card90', 'sheetA4', 'badgeEvent'} <= both and all(home[k] == added[k] for k in both), (home, added)
    ev("run('library:print')")
    # The narrow tiles of the editor may wrap a long name to a second line. They never cut it or break its size.
    assert sorted(shown('#catalog')) == sorted(names.values()) and not ev(wrong, ['#catalog', list(names.values())])
    ev("run('add')")
    assert sorted(shown('dialog')) == sorted(names.values()) and not ev(wrong, ['dialog', list(names.values())])
    # New frame calls the things the same, and keeps their sizes whole.
    ev("run('newFrame')")
    tiles = ev("""names => [...document.querySelectorAll('#newFrame .product')].map(b => {
        const node = b.lastChild, text = node.textContent.replaceAll('\\u00a0', ' ')
        if (!names.includes(text)) return null
        const size = document.createRange()
        size.setStart(node, text.search(/[\\d.]+ × [\\d.]+$/))
        size.setEnd(node, text.length)
        return [text, size.getClientRects().length === 1 && b.scrollWidth <= b.clientWidth]
      }).filter(Boolean)""", list(names.values()))
    assert sorted(t for t, _ in tiles) == sorted(names.values()) and all(whole for _, whole in tiles), tiles
    # So does the choice of things for a new case, down to the smallest window.
    ev("document.querySelector('dialog[open]').close()")
    ev("run('startCase')")
    for width, height in [(1280, 735), (1024, 680)]:
        page.set_viewport_size({'width': width, 'height': height})
        assert 'B-card 88.9 × 50.8' in [t.replace('\u00a0', ' ') for t in shown('.case')]
        assert not ev(wrong, ['.case', list(names.values())]), (width, ev(wrong, ['.case', list(names.values())]))
    assert not errors, errors
    print('PASS · print tiles carry their sizes, and none is cut', flush=True)
    page.close()


def new_frame_answer_test(page, subject, kind):
    """A request at home opens a frame, and the chat of that frame holds the finished answer."""
    page.set_default_timeout(9000)
    errors, text = [], 'Make a mockup of ' + subject
    page.on('pageerror', lambda e: errors.append(e))
    page.goto(Path(__file__).resolve().parents[2].joinpath('index.html').as_uri())
    page.wait_for_function('window.studioStarted')
    page.locator('#question').fill(text)
    page.locator('#send').click()
    page.wait_for_function("page==='editor'")
    assert page.evaluate('cur.s.items.map(o=>o.kind)') == [kind]
    page.locator('#toggle.unread').click()
    assert page.locator('#messages .chatMessage p').all_text_contents() == [text, 'Applied']
    assert not errors, errors
    print('PASS · the answer follows', subject, 'to its new frame', flush=True)
    page.close()


if __name__ == '__main__':
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(channel='chrome')
        cans_test(browser.new_page(viewport={'width':1280, 'height':735}, offline=True))
        print_names_test(browser.new_page(viewport={'width':1280, 'height':735}, offline=True))
        own_axes_test(browser.new_page(offline=True))
        round_handle_test(browser.new_page(offline=True))
        floor_moves_test(browser.new_page(offline=True))
        reset_place_test(browser.new_page(offline=True))
        old_phone_test(browser.new_page(offline=True))
        my_cases_test(browser.new_page(viewport={'width':1280,'height':735},offline=True))
        view_quality_test(browser.new_page(offline=True))
        chat_queue_test(browser.new_page(viewport={'width':1280,'height':720}))
        chat_reset_test(browser.new_page(viewport={'width':1280,'height':627}))
        shoot_test(browser.new_page(viewport={'width':1280,'height':627}))
        popular_test(browser.new_page(offline=True))
        library_test(browser.new_page(viewport={'width':1280,'height':735},offline=True))
        missing_chat(browser.new_page(offline=True))
        delete_test(browser.new_page(offline=True))
        back_label_test(browser.new_page(offline=True))
        projection_test(browser.new_page(offline=True))
        for subject, kind in (('a bank card', 'plasticCardChip'), ('a mug', 'cup')):
            new_frame_answer_test(browser.new_page(viewport={'width':1280, 'height':735}, offline=True), subject, kind)
        run(browser.new_page(viewport={'width':1280, 'height':627}, offline=True))
        browser.close()
        print('PASS · project, draft, artwork, versions, reload, alpha, ZIP, chat and screen cascade')
