"""Exercise canvas tools through the library, with an isolated offline Chrome profile."""
from pathlib import Path
from playwright.sync_api import expect, sync_playwright
from flow_test import artwork


def zoom_test(page):
    """A poster next to a small object takes the camera far away. After a closer look the whole view comes back."""
    page.goto(Path(__file__).resolve().parents[2].joinpath('index.html').as_uri())
    page.wait_for_function('window.studioStarted')
    ev = page.evaluate
    label = lambda: page.inner_text('#tools .zoom')

    def wheel(dy):
        zoom = ev('cur.s.zoom')
        page.mouse.wheel(0, dy)
        page.wait_for_function('z=>cur.s.zoom!==z', arg=zoom, timeout=5000)
        assert label() == f"{ev('Math.round(cur.s.zoom*100)')}%"

    def press(key):
        before = label()
        page.click(f'#tools [data-do={key}]')
        assert label() != before, (key, before)

    for kind in ['keyRound', 'mugClassic']:
        ev("kind=>{beginProject(startScene(kind));run('insert:posterA2')}", kind)
        whole = ev('cur.s.zoom')
        assert whole < .3
        first = label()
        box = page.locator('#photo').bounding_box()
        page.mouse.move(box['x'] + box['width']/2, box['y'] + box['height']/2)
        steps = 0
        while ev('cur.s.zoom') < whole*2.6:
            wheel(-120)
            steps += 1
        near = label()
        for _ in range(steps):
            wheel(120)
        assert abs(ev('cur.s.zoom') - whole) < 1e-6 and label() == first, (first, near, label())
        for _ in range(3):
            press('plus')
        pressed = label()
        for _ in range(3):
            press('minus')
        assert abs(ev('cur.s.zoom') - whole) < 1e-6 and label() == first, (first, pressed, label())
        # The limit never moves and never reads zero.
        page.mouse.move(box['x'] + box['width']/2, box['y'] + box['height']/2)
        for _ in range(12):
            page.mouse.wheel(0, 600)
        page.wait_for_function('cur.s.zoom===minZoom')
        assert label() == '2%'
        page.click('#tools [data-do=minus]')
        assert label() == '2%'
        press('plus')
        page.click('#tools [data-do=zoom]')
        assert label() == '100%'
        # A saved far view opens with the same number.
        ev("z=>{cur.s.zoom=z;const s=copy(cur.s);beginProject(s)}", whole)
        assert ev('cur.s.zoom') == whole and label() == first
        print(f'PASS far view of {kind} and a poster: {first} > wheel {near} > {first} > buttons {pressed} > {first}')


def wheel_undo_test(page):
    """Slow turns of the wheel are one undo. The insertion before them and any other action keep their own."""
    page.goto(Path(__file__).resolve().parents[2].joinpath('index.html').as_uri())
    page.wait_for_function('window.studioStarted')
    ev = page.evaluate
    scene = lambda: ev('JSON.stringify(cur.s)')
    steps = lambda: ev('cur.undo.length')
    undo = lambda: ev("run('undo')")
    ev("beginProject(startScene('mugClassic'))")
    alone, start = scene(), steps()
    ev("run('insert:posterA2')")
    inserted = scene()
    assert steps() == start+1
    box = page.locator('#photo').bounding_box()
    page.mouse.move(box['x'] + box['width']/2, box['y'] + box['height']/2)

    def turn(times, gap=0, dy=-120):
        for _ in range(times):
            zoom = ev('cur.s.zoom')
            page.mouse.wheel(0, dy)
            page.wait_for_function('z=>cur.s.zoom!==z', arg=zoom, timeout=5000)
            page.wait_for_timeout(gap)

    for gap in [100, 300, 600]:
        turn(4, gap)
        assert steps() == start+2, (gap, steps()-start)
        undo()
        assert scene() == inserted, gap
        ev("run('redo')")
        assert scene() != inserted
        undo()
    # A press of a button and a saved version end the row of turns.
    turn(2)
    ev("run('plus')")
    pressed = scene()
    turn(2)
    assert steps() == start+4
    undo()
    assert scene() == pressed
    undo(), undo()
    assert scene() == inserted
    turn(1)
    ev("run('saveVersion')")
    saved = scene()
    turn(1)
    assert steps() == start+3 and ev('cur.picked') == -1
    undo()
    assert scene() == saved
    undo()
    assert scene() == inserted
    # A lock, typed text, a saved view and a visit to another frame leave no undo of their own, but they end the row too.
    for between in ["selected='object';run('lock')", "cur.s.prompt=(cur.s.prompt||'')+'a'",
                    "run('saveCam')", "selectFrame(cur)"]:
        turn(1)
        ev(f"()=>{{{between}}}")
        kept, before = scene(), steps()
        turn(1)
        assert steps() == before+1, between
        undo()
        assert scene() == kept, between
        undo()
    assert scene() == inserted
    undo()
    assert scene() == alone and steps() == start
    print('PASS slow turns of the wheel are one undo, the insertion keeps its own')


def outline_test(page):
    """A finish slider leaves the outline alone. A turn moves its parts to where the release draws them anew."""
    page.goto(Path(__file__).resolve().parents[2].joinpath('index.html').as_uri())
    page.wait_for_function('window.studioStarted')
    ev = page.evaluate
    ev("()=>{beginProject(startScene('mugClassic'));run('object:0');run('tab:material')}")
    place = "[...overlay.querySelectorAll('*')].map(e=>{const r=e.getBoundingClientRect();return [r.x,r.y,r.width,r.height].join()}).join(' ')"
    outline = lambda code: ev("()=>{const a=overlay.firstChild;" + code + ";return overlay.firstChild===a}")
    anew = "()=>{const a=" + place + ";drawnFrame='';showSelection();return a===" + place + "}"
    ev('()=>{draw();draw(true)}')
    first = ev(place)
    assert outline('current().gloss=12;draw(true)') and ev(place) == first
    assert not outline('draw()')
    ev('()=>{draw(true);current().yaw+=10;draw(true)}')   # the first step brings the reset button
    assert outline('current().yaw+=10;draw(true)') and ev(place) != first
    assert ev(anew), 'the moved outline is not where a new one stands'
    ev("()=>{tool='scale';draw(true)}")
    assert ev(anew)
    ev("()=>{tool='select';selected=null;draw(true)}")
    assert not ev('overlay.childNodes.length')
    ev("()=>{selected='object';current().yaw-=20;draw(true)}")
    assert ev(place) == first
    # At the right edge the camera axes stand on the left. During a slider they come back to the corner, where the reset button was.
    ev("()=>{Object.assign(current(),{yaw:30});selected='object'}")
    apart = '''()=>{const [a,b]=['#axis','.resetTurn'].map(q=>document.querySelector(q).getBoundingClientRect())
      return a.right<=b.left || b.right<=a.left || a.bottom<=b.top || b.bottom<=a.top}'''
    moved = 0
    for x in (.6, .9, 1.2, 1.5, 1.8):
        ev("x=>{Object.assign(current(),{x,y:0,z:.5});draw()}", x)
        if not ev("document.querySelector('#axis').classList.contains('opposite')"):
            continue
        assert ev(apart), x
        side = ev("document.querySelector('#axis').getBoundingClientRect().x")
        for gloss in (20, 30, 40):
            ev('gloss=>{current().gloss=gloss;draw(true)}', gloss)
        moved += ev("document.querySelector('#axis').getBoundingClientRect().x") != side
        assert ev(apart), f'the axes cover the reset button at {x}'
        ev('draw()')
        assert ev(apart), x
    assert moved, 'the axes never changed sides'
    print('PASS a finish slider keeps the outline, a turn moves it')


def lettering_test(page):
    """Both text fields are one line high, and the line breaks of library lettering stay in the artwork."""
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.goto(Path(__file__).resolve().parents[2].joinpath('index.html').as_uri())
    page.wait_for_function('window.studioStarted')
    ev = page.evaluate
    # Measured once the bar has finished growing in.
    height = lambda selector: ev("""async s=>{await Promise.allSettled(document.getAnimations()
      .filter(a=>isFinite(a.effect.getComputedTiming().endTime)).map(a=>a.finished));return $(s).getBoundingClientRect().height}""", selector)
    words = lambda: ev('current()[selected]')
    # The layer as it is printed.
    ink = lambda: ev("""()=>{const c=document.createElement('canvas');c.width=1200;c.height=700
      const x=c.getContext('2d');x.translate(600,350);blockText(current(),selected,x);return c.toDataURL()}""")

    def open_text(kind, key=None):
        ev("""([kind,key])=>{document.activeElement.blur();const s=startScene(kind),o=s.items[0];beginProject(s);obj=0;page='editor'
          run('object:0');run('edit:'+(key||extraKeys(o).find(k=>o[k].includes('\\n'))||extraKeys(o)[0]))}""", [kind, key])
        page.wait_for_selector('#canvasText')

    # Every text of the library goes through the field unchanged.
    checked = ev(r"""()=>{let all=0,broken=0
      for(const s of samples) for(const o of s.items) for(const k of layerKeys(o)) {
        if(!o[k] || typeof o[k]!=='string' || printImage(o[k])) continue
        const box=document.createElement('div');box.innerHTML=letteringField(o,k,'x','x')
        if(box.firstChild.tagName!=='INPUT' || artworkText(box.firstChild.value)!==o[k]) throw Error(o.kind+' '+k)
        all++; broken+=o[k].includes('\n')
      }
      return [all,broken]}""")
    assert checked[0] > 50 and checked[1] > 5, checked

    ev("()=>{beginProject(startScene('mugClassic'));run('object:0')}")
    bar = height('.quickActions')
    for kind in ['card90', 'cardEuro', 'boxMailer', 'sheetA4', 'bookletA5', 'posterA2']:
        if not ev('kind=>extraKeys(startScene(kind).items[0]).length', kind):
            continue
        open_text(kind)
        assert height('#canvasText') <= 32 and height('.quickActions') <= bar + 1, (kind, height('.quickActions'), bar)
        assert abs(height('#lettering') - height('#font')) <= 6, (kind, height('#lettering'), height('#font'))
    ev("()=>{beginProject(startScene('mugClassic'));run('object:0');run('write')}")
    plain = height('#canvasText'), height('#lettering')

    open_text('sheetA4')
    assert (height('#canvasText'), height('#lettering')) == plain
    before, picture = words(), ink()
    assert '\n' in before
    shown = lambda: [page.input_value(s).replace('\u2028', '\n') for s in ('#canvasText', '#lettering')]
    assert shown() == [before, before], (shown(), before)
    # A visit without an edit, then a letter typed and removed: the same words and the same pixels.
    def to_end(field):
        page.focus(field)
        ev('s=>$(s).setSelectionRange(99,99)', field)

    page.click('#canvasText')
    to_end('#lettering')
    page.keyboard.type('x')
    assert words() == before + 'x', words()
    page.keyboard.press('Backspace')
    page.locator('#lettering').blur()
    assert words() == before and ink() == picture and shown() == [before, before]
    # An edit on the canvas keeps the break, and both fields agree.
    to_end('#canvasText')
    page.keyboard.type('!')
    assert words() == before + '!' and shown() == [before + '!'] * 2
    # Escape brings the words back. Enter adds a line, with Cmd or Ctrl it finishes.
    page.keyboard.press('Escape')
    assert words() == before and ink() == picture and shown() == [before, before]
    for field in ['#canvasText', '#lettering']:
        to_end(field)
        page.keyboard.press('Enter')
        page.keyboard.type('more')
        assert words() == before + '\nmore', field
        if field == '#canvasText':
            page.keyboard.press('Control+Enter')
            assert ev("document.activeElement.id!=='canvasText'")
        else:
            page.locator(field).blur()
        assert words() == before + '\nmore' and height(field) == plain[field == '#lettering']
        ev("run('undo')")
        ev("()=>{obj=0;run('edit:'+extraKeys(current()).find(k=>current()[k].includes('\\n')))}")
        assert words() == before and ink() == picture, field
    # Pasted lines stay lines.
    page.locator('#canvasText').select_text()
    ev("""()=>{const data=new DataTransfer();data.setData('text/plain','One\\r\\nTwo')
      $('#canvasText').dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}))}""")
    assert words() == 'One\nTwo' and shown() == ['One\nTwo'] * 2
    # A whole line copied elsewhere comes without the line break after it.
    page.locator('#canvasText').select_text()
    ev("""()=>{const data=new DataTransfer();data.setData('text/plain','One\\r\\nTwo\\r\\n')
      $('#canvasText').dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}))}""")
    assert words() == 'One\nTwo' and shown() == ['One\nTwo'] * 2, words()
    # Dragged lines stay lines too, and land where they are dropped.
    drop = lambda text, end: ev("""([text,end])=>{const el=$('#canvasText'),r=el.getBoundingClientRect(),data=new DataTransfer();data.setData('text/plain',text)
      el.dispatchEvent(new DragEvent('drop',{dataTransfer:data,clientX:end?r.right-3:r.left+2,clientY:r.top+r.height/2,bubbles:true,cancelable:true}))}""", [text, end])
    drop('A\nB\n', True)
    assert words() == 'One\nTwoA\nB', words()
    drop('0\n1', False)
    assert words() == '0\n1One\nTwoA\nB' and shown() == [words()] * 2, words()
    page.locator('#canvasText').select_text()
    ev("document.execCommand('insertText',false,'One\\u2028Two')")
    # Copied and cut lines leave as ordinary line breaks.
    taken = lambda kind: ev("""kind=>{const el=$('#canvasText'),data=new DataTransfer();el.focus();el.select()
      el.dispatchEvent(new ClipboardEvent(kind,{clipboardData:data,bubbles:true,cancelable:true}))
      return [data.getData('text/plain'),el.value.replaceAll('\\u2028','\\n')]}""", kind)
    assert taken('copy') == ['One\nTwo', 'One\nTwo']
    assert taken('cut') == ['One\nTwo', '']
    # An emptied field gives the words back, with their lines.
    page.fill('#lettering', '')
    page.locator('#lettering').blur()
    assert '\n' in words() and '\u2028' not in ev('JSON.stringify(cur.s)')
    # Escape brings the words back in the panel too, and the next edit is a step of undo of its own.
    kept, steps = words(), 'cur.undo.length'
    to_end('#lettering')
    page.keyboard.type('zz')
    page.keyboard.press('Escape')
    assert words() == kept and ev("document.activeElement.id!=='lettering' && selected!=='object' && !!selected"), words()
    count = ev(steps)
    to_end('#lettering')
    page.keyboard.type('y')
    assert ev(steps) == count + 1
    # A click on the canvas field right after an edit in the panel puts the caret there.
    page.click('#canvasText')
    assert ev("document.activeElement.id==='canvasText'")
    page.keyboard.press('End')
    page.keyboard.type('w')
    assert words() == kept + 'yw', words()
    # The frame of the artwork has a light edge under its line, as the frame of an object has around it.
    assert ev("document.querySelector('.printBounds .halo').getAttribute('points')===document.querySelector('.printBounds .interior').getAttribute('points')")
    # A name of two lines keeps its edge and its distance to the job title, above it and below it. Undo brings the card back.
    layout = lambda name, role: ev("""keys=>{const o=current(),box=k=>{const l=o.layers[k],[w,h]=dimensions(o,k)
      return [l.x-w*l.sx/2,l.x+w*l.sx/2,l.y-h*l.sy/2,l.y+h*l.sy/2].map(Math.round)},[a,b]=keys.map(box);return [a[0],a[1],b[2]-a[3],b[0],b[1]]}""", [name, role])
    for kind, side in [('card90', 0), ('cardEuro', 0), ('cardUS', 1), ('cardPortrait', 0), ('cardSquare', 0)]:
        open_text(kind, 'print2')
        was, card = layout('print2', 'print3'), ev('JSON.stringify(cur.s)')
        first, last = words().split(' ')
        page.click('#canvasText')
        page.keyboard.press('Home')
        for _ in first:
            page.keyboard.press('ArrowRight')
        page.keyboard.press('Delete')
        page.keyboard.press('Enter')
        page.locator('#canvasText').blur()
        assert words() == first + '\n' + last, (kind, words())
        now = layout('print2', 'print3')
        same = [abs(a - b) <= 1 for a, b in zip(was, now)]
        assert same[side] and all(same[2:]) and not same[1 - side], (kind, was, now)
        ev("run('undo')")
        assert ev('JSON.stringify(cur.s)') == card, kind
    # A logo of two lines is not library lettering. Its words leave with an ordinary line break and can be put back.
    ev("""()=>{document.activeElement.blur();const s=startScene('mugClassic');s.items[0].logo='Northern\\nLight';beginProject(s);obj=0;page='editor';run('object:0');run('edit:logo')}""")
    page.wait_for_selector('#canvasText')
    assert ev("!('lines' in $('#canvasText').dataset)")
    assert taken('copy') == ['Northern\nLight', 'Northern\nLight']
    assert taken('cut') == ['Northern\nLight', '']
    ev("""()=>{const data=new DataTransfer();data.setData('text/plain','Northern\\nLight\\n')
      $('#canvasText').dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}))}""")
    assert words() == 'Northern\nLight' and shown() == [words()] * 2, words()
    assert not errors, errors
    print(f'PASS one-line text fields: {checked[0]} library texts, {checked[1]} with line breaks')


def to_end(page, field):
    # The End key does not move the caret of a text field on macOS.
    page.locator(field).evaluate('f=>f.setSelectionRange(f.value.length,f.value.length)')


def next_lettering_test(page):
    """A press on the canvas ends the edit of the words: the next letters never go to another artwork."""
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.goto(Path(__file__).resolve().parents[2].joinpath('index.html').as_uri())
    page.wait_for_function('window.studioStarted')
    ev = page.evaluate
    ev("()=>{beginProject(startScene('book'));page='editor';redraw()}")
    page.wait_for_timeout(500)
    # Two texts of the notebook that a click finds.
    spots = ev("""()=>{const o=cur.s.items[0],r=photo.getBoundingClientRect()
      return layerKeys(o).filter(k=>k!=='logo'&&typeof o[k]==='string'&&o[k]&&!printImage(o[k])).map(k=>{const b=layerFrame(models[0],o,k);return [k,r.x+b.x,r.y+b.y]})
        .filter(([k,x,y])=>pick(x,y)?.layer===k)}""")
    assert len(spots) > 1, spots
    (first, *one), (second, *two) = spots[:2]
    text = lambda key: ev('k=>cur.s.items[0][k]', key)
    was, other, steps = text(first), text(second), ev('cur.undo.length')

    def write(letter):
        page.click('#canvasText')
        to_end(page, '#canvasText')
        page.keyboard.type(letter)

    page.mouse.click(*one)
    write('x')
    assert text(first) == was + 'x'
    page.mouse.click(*two)
    assert ev('selected') == second and ev("document.activeElement.id!=='canvasText'")
    assert page.input_value('#canvasText').replace('\u2028', '\n') == other == page.input_value('#lettering').replace('\u2028', '\n')
    write('y')
    assert (text(first), text(second)) == (was + 'x', other + 'y') and ev('cur.undo.length') == steps + 2
    # Beside the object nothing is selected, and the letters go nowhere.
    empty = ev("()=>{const r=photo.getBoundingClientRect();for(const [x,y] of [[.03,.5],[.97,.5],[.5,.97]]){const at=[r.x+r.width*x,r.y+r.height*y];if(!pick(...at)&&document.elementFromPoint(...at)===photo)return at}}")
    page.mouse.click(*empty)
    page.keyboard.type('77')
    assert ev('selected') is None and (text(first), text(second)) == (was + 'x', other + 'y')
    ev("run('undo')")
    assert (text(first), text(second)) == (was + 'x', other)
    ev("run('undo')")
    assert (text(first), text(second)) == (was, other)
    # The same from the field of the panel.
    page.mouse.click(*one)
    page.focus('#lettering')
    to_end(page, '#lettering')
    page.keyboard.type('z')
    page.mouse.click(*two)
    page.keyboard.type('77')
    assert (text(first), text(second)) == (was + 'z', other)
    # The plus stays clear of the lock, also at the smallest text.
    for key, *at in spots:
        page.mouse.click(*at)
        page.wait_for_timeout(100)
        assert ev("""()=>{const [a,b]=['.selectionAdd','.bounds .lock'].map(q=>document.querySelector(q).getBoundingClientRect())
          return a.right<=b.left || b.right<=a.left || a.bottom<=b.top || b.bottom<=a.top}"""), key
    assert not errors, errors
    print('PASS a press on the canvas ends the edit of one text before the next')


def run(page):
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.set_default_timeout(30000)
    page.goto(Path(__file__).resolve().parents[2].joinpath('index.html').as_uri())
    ev = page.evaluate
    page.fill('#librarySearch', 'Mug')
    page.click('.searchResults [data-do="start:4"]')

    def click(key):
        if key in ('selection:upload','selection:generate','selection:brand','selection:comment'):
            page.click('.selectionAdd')
        page.locator(f'[data-do="{key}"]:visible').first.click()

    def upload(file):
        with page.expect_file_chooser() as pick:
            click('selection:upload')
        pick.value.set_files(file)

    def select_cup():
        box = page.locator('#photo').bounding_box()
        page.mouse.click(box['x'] + box['width']*.39, box['y'] + box['height']*.40)
        assert ev("selected==='object'")

    def keep_frame():
        # A new case is refused while the open frame is unsaved, so store it through the dialog first.
        if ev('!!temporary'):
            click('saveInfo')
            page.click('#frameSaveDraft')
            page.wait_for_function('!temporary && !dlg.open')

    assert page.is_visible('#panel nav') and not page.locator('.selectionAdd').count()
    # The left panel closes from its own heading and opens from the bar over the frame. Focus follows the button.
    toggle = page.locator('[data-do=collapseSeries]:visible')
    assert not page.locator('header [data-do=collapseSeries]').count() and ev("!!$('.sceneList [data-do=collapseSeries]')")
    toggle.focus()
    page.keyboard.press('Enter')
    page.wait_for_selector('#series', state='hidden')  # it slides out first
    assert page.is_hidden('#series') and toggle.count()==1 and toggle.get_attribute('title')=='Expand menu'
    assert ev("document.activeElement===document.querySelector('#context .dock').firstElementChild")
    page.keyboard.press('Enter')
    assert page.is_visible('#series') and toggle.count()==1 and toggle.get_attribute('title')=='Collapse menu'
    assert ev("!!document.activeElement.closest('.sceneList')")
    select_cup()
    assert page.is_hidden('#selectionMenu') and not page.locator('.quickActions [data-do=write]').count()
    ev('highlightMaterial(0)')
    page.click('.selectionAdd')
    page.wait_for_function('!litPart')
    expect(page.locator('#selectionMenu button:visible')).to_have_count(6)
    assert page.is_visible('#selectionMenu [data-do="selection:backLabel"]')
    assert page.text_content('[data-do="selection:brand"]')=='From brand kit'
    page.wait_for_function("Math.abs($('#selectionMenu').getBoundingClientRect().left-$('.selectionAdd').getBoundingClientRect().left)<2")
    page.keyboard.press('Escape')
    expect(page.locator('#selectionMenu')).to_be_hidden()
    assert ev("selected==='object'")
    page.click('.selectionAdd')
    page.click('#selectionMenu [data-do=write]')
    assert page.input_value('#canvasText')=='Text'
    page.locator('#canvasText').press('Enter')
    click('undo')
    select_cup()
    before=ev('JSON.stringify(cur.s)')
    handle=page.locator('.finishDrag').bounding_box()
    page.mouse.move(handle['x']+15,handle['y']+12)
    page.mouse.down()
    page.mouse.move(handle['x']+42,handle['y']+12,steps=4)
    page.mouse.up()
    assert page.is_hidden('dialog') and ev('JSON.stringify(cur.s)')!=before
    click('undo')
    select_cup()
    page.click('.finishDrag')
    assert page.is_visible('#panel .mogupCatalog') and page.is_visible('dialog .quickFinish')
    page.click('dialog [data-do="finish:3"]')
    expect(page.locator('#action')).to_be_hidden()
    assert ev('current().metal===96 && !current().glass')
    assert page.is_visible('#panel [data-do="finish:3"].chosen[aria-pressed=true]')
    click('undo')
    assert ev('JSON.stringify(cur.s)')==before
    select_cup()
    assert not page.inner_text('#pinPoint').strip()
    assert page.text_content('[data-do="selection:comment"]')=='Comment'
    assert page.is_visible('#attach')
    assert ev("""() => {
      const [a,b]=['#pinPoint','#attach'].map(q=>$(q).getBoundingClientRect())
      return a.width===36 && a.width===a.height && a.width===b.width && a.height===b.height && a.y===b.y &&
        ['#pinPoint svg','#attach svg'].every(q=>$(q).getBoundingClientRect().width===18)
    }""")
    # Editor and React composer share the same size scale, even on active buttons.
    # The eye and the bin on a row of the frame are the one exception: 14 px and bold.
    assert ev("""()=>{
      const samples = document.createElement('div')
      samples.innerHTML = [16,20,24,32,48].map(size=>icon('Camera',size)).join('')
      document.body.append(samples)
      const glyphs = [...document.querySelectorAll('svg.uiIcon')].filter(svg=>!svg.closest('.sceneItem'))
      const valid = document.querySelector('#attach svg.uiIcon') && document.querySelector('#panel nav .on svg.uiIcon') &&
        [...samples.children].map(svg=>svg.getAttribute('width')).join() === '16,20,24,32,32' &&
        glyphs.every(svg => {
          const size = +svg.getAttribute('width')
          const stroke = size <= 18 ? '1px' : size >= 28 ? '2px' : '1.5px'
          return svg.childElementCount && size >= 16 && size <= 32 && [...svg.children].every(shape => {
            const style = getComputedStyle(shape)
            // The three stars are drawn, not a mask: their outline grows with the icon and is thinner next to the large style.
            if (shape.matches('.sparkles')) return shape.querySelectorAll('path').length === 3 &&
              style.strokeWidth === (svg.matches('#panel > nav *, [width="22"], [width="26"]') ? '1.25px' : '1.65px')
            return style.vectorEffect === 'non-scaling-stroke' && style.strokeWidth === stroke
          })
        })
      samples.remove()
      return valid
    }""")
    page.click('#pinPoint')
    select_cup()
    assert page.is_visible('#chatPointMarker') and 'Point' in page.inner_text('#chatPointLabel')
    click('plus')
    assert page.is_visible('#chatPointMarker')
    page.click('#clearChatPoint')
    click('undo')
    select_cup()
    # Every tool must receive a click even when the selection fills the stage.
    def reachable():
        return ev("""() => {
          const buttons=[...document.querySelectorAll('#gizmos button:not(#selectionMenu button),#tools > .group button')]
          return buttons.length>=4 && buttons.every(node=>{
            const r=node.getBoundingClientRect()
            return node.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))
          })
        }""")

    page.set_viewport_size({'width':1024,'height':680})
    ev("cur.s.px=.15;draw()")
    assert reachable()
    # One plus, outside the bar, and it never covers a handle or the bar.
    assert ev("!$('.quickActions .selectionAdd') && document.querySelectorAll('.selectionAdd').length===1")
    assert ev("""() => {
      const corner=$('.bounds i[data-x="1"][data-y="-1"]'), r=corner.getBoundingClientRect()
      return document.elementFromPoint(r.x+5,r.y+5)===corner
    }""")
    ev("cur.s.px=0;cur.s.zoom=2.5;draw()")
    click('tab:item')
    click('selection:comment')
    assert 'Body' in page.inner_text('#chatPointLabel') and reachable()
    page.click('#clearChatPoint')
    # Every colored part has its own circle, and a circle selects the part it recolors.
    assert ev("document.querySelectorAll('.quickActions .quickColor').length===(parts[current().kind]?.length||1)")
    ev("cur.s.zoom=1.25;draw()")
    page.set_viewport_size({'width':1440,'height':900})
    assert reachable()
    print('PASS edge clearance, comment and all buttons at 250% zoom')

    click('selection:brand')
    assert 'No brand materials yet' in page.inner_text('#sourceKit')
    page.keyboard.press('Escape')
    before = ev('JSON.stringify(cur.s)')
    upload([])
    upload(dict(name='broken.png', mimeType='image/png', buffer=b'bad'))
    page.wait_for_function("$('#toast').textContent.includes('Couldn’t read')")
    assert ev('JSON.stringify(cur.s)') == before
    click('selection:generate')
    page.keyboard.press('Escape')
    assert ev('JSON.stringify(cur.s)') == before
    upload(artwork('Sign.png', '#ff5722'))
    page.wait_for_selector('.printBounds')
    assert ev("selected==='print1' && uploads.get(current().print1).filename==='Sign.png'")
    original = ev('[current().print1,current().layers.print1]')
    click('selection:generate')
    page.select_option('#artPreset','lines')
    page.click('#artUse')
    page.wait_for_function("selected==='print2' && !!frameBox")
    assert ev('[current().print1,current().layers.print1]') == original
    click('selection:comment')
    assert ev("document.activeElement.id==='question' && JSON.parse(mogupContext(chatOwner.point)).point.layer==='print2'")
    assert page.is_hidden('#chatPointMarker')
    assert 'Artwork.png' in page.inner_text('#chatPointLabel')
    assert 'Comment' not in page.inner_text('#chatPointLabel')
    page.click('#clearChatPoint')
    click('undo')
    assert ev("!current().print2 && current().print1")
    click('redo')
    assert ev("!!current().print2")
    ev("selectLayer('print1')")
    click('selection:brand')
    page.locator('[data-asset]').first.click()
    assert ev("current().print3===current().print1 && selected==='print3'")
    click('undo')
    ev("selectLayer('print1')")
    upload(artwork('Other.png', '#2345ff'))
    page.wait_for_function("selected==='print3'")
    assert ev('[current().print1,current().layers.print1]') == original
    print('PASS upload, empty kit, cancellation, error, three layer actions, point context, undo/redo')

    # Own artwork takes the place of a selected built-in mark, in one undo step.
    keep_frame()
    ev("beginProject(startScene('cup'));selectLayer('logo')")
    assert ev('isMogupMark(current().logo)')
    upload(artwork('Keep.png', '#ee2288'))
    page.wait_for_function("selected==='print1'")
    assert ev('!current().logo && current().print1')
    assert ev("current().layers.print1.y===startScene('cup').items[0].layers.logo.y")
    click('undo')
    assert ev('isMogupMark(current().logo) && !current().print1')
    ev("selectLayer('logo');addPrint('Text',null,null,undefined,current().layers.logo)")
    assert ev('isMogupMark(current().logo) && current().print1')
    # A sample text gives its place too, and a person's own logo stays.
    keep_frame()
    ev("beginProject(startScene('card90'));selectLayer(extraKeys(current()).find(k=>isSampleText(current(),k)))")
    upload(artwork('Card.png', '#ee2288'))
    page.wait_for_function("uploads.get(current()[selected])?.filename==='Card.png'")
    assert ev('!current().logo && extraKeys(current()).length===1')
    keep_frame()
    ev("beginProject(startScene('cup'));addPrint([...uploads.keys()].at(-1),'logo');selectLayer('logo')")
    upload(artwork('Second.png', '#ee2288'))
    page.wait_for_function("selected==='print1'")
    assert ev('uploads.has(current().logo) && current().print1')
    # New artwork keeps its proportions on the wall of the mug and the bottle, on the front of the box and the notebook, and on a face of them.
    assert ev("""() => ['cup','bottle','can','box','book'].every(kind => {
      const id=[...uploads.keys()].at(-1), ratio=l=>l.sy/l.sx, near=(a,b)=>Math.abs(a-b)<1e-9
      cur.s=startScene(kind); obj=0
      const o=current(), stretch=ratio(o.layers.logo)
      const anchor={child:0,origin:[0,0,0],normal:[0,-1,0],right:[1,0,0],down:[0,0,1],unit:.003}
      addPrint(id); const key=selected, layer=o.layers[key]
      const added=near(ratio(layer),stretch)
      Object.assign(layer,{sx:2,sy:2}); printAction('resetLayer',key)
      const reset=near(ratio(layer),stretch)
      setFace(o,layer,{anchor}); const face=near(ratio(layer),1)
      setFace(o,layer,{slot:0,uv:{x:0,y:576}}); const back=near(ratio(layer),stretch)
      replaceSceneItem(o,'box'); const box=near(ratio(layer),layerStretch('box',{}))
      replaceSceneItem(o,kind)
      agentPatch(cur.s,o,{layer:{createText:'Hey'}})
      const brand=near(ratio(startScene(kind,id).items[0].layers.logo),stretch)
      const made=near(ratio(layer),stretch) && near(ratio(o.layers[extraKeys(o).at(-1)]),stretch)
      // Artwork of a project saved before this correction stays even on a face and on a box. That of a can was right, so it stays right.
      Object.assign(layer,{sx:2,sy:2}); setFace(o,layer,{anchor}); const oldFace=ratio(layer)===1
      delete layer.anchor; replaceSceneItem(o,'box')
      return brand && added && reset && face && back && box && made && oldFace && near(ratio(layer),stretch===1 ? layerStretch('box',{}) : 1)
    })""")
    print('PASS sample replacement and artwork proportions')
    keep_frame()
    ev("beginProject(startScene('phone18Pro'));selectLayer('object')")
    upload(artwork('screen.png', '#235'))
    page.wait_for_selector('[data-surface=screen]')
    assert page.is_visible('[data-surface=sticker]')
    page.click('[data-surface=sticker]')
    assert ev('current().layers.print1.sticker && !!frameBox')
    click('selection:brand')
    page.locator('[data-asset]').first.click()
    assert ev('current().layers.print2.sticker && !!current().print1')
    print('PASS sample mark preservation and rear stickers')

    # Delay decoding and change selection before the result is ready.
    keep_frame()
    ev("""() => {
      beginProject(sets[0]); selectLayer('object')
      window.realDecode=decodeArtwork
      decodeArtwork=(...args)=>new Promise(resolve=>window.resumeFile=()=>resolve(realDecode(...args)))
    }""")
    upload(artwork('Late.png', '#258'))
    page.wait_for_function('!!window.resumeFile')
    ev("run('object:1');resumeFile();void (decodeArtwork=realDecode)")
    page.wait_for_function("!!cur.s.items[0].print1")
    assert ev("uploads.get(cur.s.items[0].print1).filename==='Late.png' && !cur.s.items[1].print1")
    print('PASS deferred upload kept its original object')

    # A delayed image response belongs to the original layer, even after a selection change.
    ev("""() => {
      connections.push({provider:'codex'})
      const realFetch=window.fetch
      window.fetch=(url,...args)=>url==='/artwork' ?
        new Promise(resolve=>window.finishArt=()=>artworkDraft.canvas.toBlob(blob=>resolve(new Response(blob)))) :
        realFetch(url,...args)
    }""")
    click('selection:generate')
    page.fill('#artIdea','Flowers')
    page.click('#artAI')
    page.wait_for_function('artworkDraft.busy')
    ev("obj=1; selectLayer('object'); finishArt()")
    page.wait_for_function('!artworkDraft.busy')
    page.click('#artUse')
    page.wait_for_function("!!cur.s.items[0].print2")
    assert ev("!!cur.s.items[0].print1 && !cur.s.items[1].print1 && obj===0")
    print('PASS deferred generation kept its original layer')

    click('popup:camera')
    angles=page.locator('.positionChart input')
    def set_angle(i,value):
        control=angles.nth(i)
        control.click()
        control.fill(value)
        control.press('Enter')

    def drag(node,dx,dy):
        box=node.bounding_box()
        x,y=box['x']+box['width']/2,box['y']+box['height']/2
        page.mouse.move(x,y)
        page.mouse.down()
        page.mouse.move(x+dx,y+dy,steps=5)
        page.mouse.up()
        assert ev('!angleDrag && !drag && !String(getSelection())')

    items=ev('cur.s.items')
    drag(page.locator('.popover.camera .positionArm rect').first,18,0)
    before=ev('cur.s.elev')
    drag(angles.nth(1),-12,0)
    assert ev('cur.s.elev')<before and ev('cur.s.elev')%10==0   # a drag goes in steps of 10°
    click('popup:camera')
    click('tab:camera')
    assert page.is_visible('#panel .cameraPanel')
    page.locator('#panel summary', has_text='Camera position').click()
    assert angles.nth(0).is_visible()
    set_angle(0,'179,5')
    # The exact number typed by hand stays in the scene, the field shows whole degrees.
    assert ev('cur.s.angle')==179.5 and angles.nth(0).input_value()=='180°'
    drag(angles.nth(0),20,0)
    assert ev('cur.s.angle')==-170
    drag(angles.nth(0),-40,0)
    assert ev('cur.s.angle')==170
    set_angle(0,'13')
    for key,value in (('ArrowUp',20),('ArrowUp',30),('ArrowDown',20),('Shift+ArrowUp',21),('ArrowDown',20)):
        angles.nth(0).press(key)
        assert ev('cur.s.angle')==value,(key,ev('cur.s.angle'))
    set_angle(0,'0')
    set_angle(1,'0')
    arms=page.locator('.positionArm rect')
    drag(arms.nth(0),20,-8)
    assert ev('cur.s.angle>10')
    drag(arms.nth(0),-30,0)
    assert ev('cur.s.angle<0')
    drag(arms.nth(1),0,-25)
    assert ev('cur.s.elev>15')
    drag(arms.nth(1),0,55)
    assert ev('cur.s.elev<0')
    drag(angles.nth(1),-370,-80)
    assert ev('cur.s.elev')==-89.9
    set_angle(1,'89')
    drag(angles.nth(1),30,0)
    assert ev('cur.s.elev')==89.9
    angles.nth(1).press('ArrowDown')
    assert ev('cur.s.elev')==80
    assert ev('cur.s.items')==items
    print('PASS both camera diagrams and numeric drags, typing, keyboard, wrap and limits')
    assert not errors,errors


if __name__=='__main__':
    with sync_playwright() as pw:
        browser=pw.chromium.launch(channel='chrome')
        zoom_test(browser.new_page(viewport={'width':1440,'height':900},offline=True))
        wheel_undo_test(browser.new_page(viewport={'width':1440,'height':900},offline=True))
        outline_test(browser.new_page(viewport={'width':1440,'height':900},offline=True))
        lettering_test(browser.new_page(viewport={'width':1440,'height':900},offline=True))
        next_lettering_test(browser.new_page(viewport={'width':1440,'height':900},offline=True))
        run(browser.new_page(viewport={'width':1440,'height':900},offline=True))
        browser.close()
