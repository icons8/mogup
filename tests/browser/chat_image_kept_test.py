"""An image asked for in the chat is never lost: leaving the frame, turning the camera and Undo, with real clicks. Local fixture pictures only.

MOGUP_CHAT_ROOT=<folder> checks another copy of the editor. MOGUP_CHAT_PART=away, undo, group or typing runs one part,
MOGUP_CHAT_ONLY=<words> only the cases of that part with these words in the name.
"""
import base64, json, os
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from io import BytesIO
from pathlib import Path
from threading import Thread
from urllib.parse import urlsplit
from PIL import Image, ImageDraw
from playwright.sync_api import sync_playwright

root = Path(os.getenv('MOGUP_CHAT_ROOT') or Path(__file__).resolve().parents[2])
part = os.getenv('MOGUP_CHAT_PART')


class Static(SimpleHTTPRequestHandler):
    def log_message(self, *args): pass


class LocalHTTP(ThreadingHTTPServer):
    request_queue_size = 128


http = LocalHTTP(('127.0.0.1', 0), partial(Static, directory=str(root)))
Thread(target=http.serve_forever, daemon=True).start()
host = '127.0.0.1:' + str(http.server_port)
jobs, errors, asides = [], [], []


def serve(route):
    req, u = route.request, urlsplit(route.request.url)
    if u.netloc != host: return route.abort()
    name = u.path.lstrip('/') or 'index.html'
    if name == 'shoot/suggest' or name == 'agent' and req.method == 'POST': return asides.append(route)
    if name == 'agent':
        return route.fulfill(json={'codex': 'ready', 'providers': [
            {'id': 'codex', 'name': 'Codex', 'models': ['gpt-6.2-sol'], 'imageGeneration': True}]})
    if name == 'shoot/scoped': return jobs.append(route)
    if req.method != 'GET' or not (root / name).is_file(): return route.fulfill(status=404)
    return route.continue_()


with sync_playwright() as pw:
    browser = pw.chromium.launch(channel='chrome', args=['--disable-background-networking', '--disable-sync',
        *os.getenv('MOGUP_TEST_GL', '--use-angle=metal --enable-gpu').split()])
    p = browser.new_page(viewport={'width': 1280, 'height': 760})
    p.set_default_timeout(20000)
    p.route('**/*', serve)
    p.on('dialog', lambda d: d.accept())
    p.on('pageerror', lambda e: errors.append(str(e)))
    ev = p.evaluate
    # Undo stays for 10 seconds. A slow computer needs more for the steps of the test.
    p.add_init_script("{ const later = setTimeout; window.undoLife = 60000; window.setTimeout = (f, t, ...rest) => later(f, t === 10000 ? undoLife : t, ...rest) }")

    def ask(text='Generate a frame with soft light'):
        p.fill('#question', text)
        p.press('#question', 'Enter')
        for _ in range(100):
            if jobs: return
            p.wait_for_timeout(50)
        raise AssertionError('the request was not sent')

    def answer(glints=False):
        """The provider returns the picture it was sent, so the view matches. glints: bright spots on the product."""
        route = jobs.pop()
        stream = BytesIO()
        picture = Image.open(BytesIO(base64.b64decode(route.request.post_data_json['guide']))).convert('RGB')
        if glints:
            w, h = picture.size
            draw = ImageDraw.Draw(picture)
            for i in range(9):
                x, y = w * (.4 + .035 * (i % 3)), h * (.5 + .045 * (i // 3))
                draw.rectangle([x, y, x + w * .018, y + h * .022], fill='#ffffff', outline='#101010', width=max(2, w // 300))
        picture.save(stream, format='PNG')
        route.fulfill(content_type='image/png', body=stream.getvalue())

    def said():
        """The last answer in the chat of the frame that asked, when it is ready."""
        try:
            p.wait_for_function("""() => { const a = Object.values(chatSessions.get(asked)?.chats || {}).flat().at(-1)
                return a?.role === 'assistant' && !a.waiting }""")
        except Exception:
            raise AssertionError('no answer: %s' % ev('[!!drag, !!gesture, !!angleDrag, !!asked.rendering, mogupGeneration.runningFor(asked), !!$("#axis")?.onpointermove]'))
        return ev("Object.values(chatSessions.get(asked).chats).flat().at(-1).text")

    def board(): p.click('header [data-do=board]'); p.wait_for_function("page === 'board'")

    def grid():
        if ev("page === 'editor'"): board()
        if not p.locator('#overview .card').count(): p.click('#overview [data-do=grid]')
        p.wait_for_selector('#overview .card')

    def open_frame(i): p.click('#overview .card [data-do="frame:%d"]' % i); p.wait_for_function("i => page === 'editor' && cur === frames()[i]", arg=i)

    def home(): p.click('header [data-do=home]'); p.wait_for_function("page === 'projects'")

    def undo():
        ev('document.activeElement.blur()')  # In the message field it would undo the typing.
        p.keyboard.press('Control+z')

    def turn(release=True):
        box = p.locator('#photo').bounding_box()
        p.mouse.move(box['x'] + 25, box['y'] + 25)
        p.mouse.down()
        p.mouse.move(box['x'] + 145, box['y'] + 25, steps=6)
        if release: p.mouse.up()

    def turn_back():
        scene = ev('unnamedState(cur.s)')
        turn()
        assert ev('unnamedState(cur.s)') != scene, 'the camera did not turn'
        undo()
        back = ev('unnamedState(cur.s)')
        assert back == scene, 'the camera did not turn back'

    def hold():
        turn(release=False)
        answer()
        p.wait_for_timeout(1500)
        assert not ev('asked.history.length'), 'the image came in the middle of a gesture'
        p.mouse.up()

    def duplicate():
        grid()
        p.click('#overview .card [data-do="copy:0"]')
        p.wait_for_function('frames().length === 3 && cur === frames()[2]')

    def hide():
        grid()
        shown = ev('!!asked.show')
        p.click('#overview .card [data-do="show:0"]')
        assert ev('!!asked.show') != shown

    def reopen(): ev("run('project:' + projects.indexOf(home))"); grid(); open_frame(0)

    p.goto('http://' + host, wait_until='domcontentloaded')
    p.wait_for_function('window.studioStarted && connections.some(x => x.imageGeneration)')
    ev('window.studioStarted')  # A promise: the wait above only sees that it is there.
    ev("(() => { const full = paint; paint = (f, c, w, clear, exporting) => full(f, c, w, clear, exporting, true) })()")
    failed = []
    elsewhere = "projects.flatMap(x => x.frames).filter(f => f !== asked && (f.history.some(v => v.shoot) || f.s.treatment || f.s.mode === 'generate')).length"

    def check(name, act, kept=True, request='Generate a frame with soft light', hint='', logo=True, held=False):
        """Ask, act while the image is made, then look at the frame. kept: the scene is the same, so the frame gets the image."""
        try:
            jobs.clear()
            ev("""() => { dlg.close(); mogupGeneration.cancelLocal(); project = home; project.frames.splice(2)
                Object.assign(asked, {s: copy(start), history: [], undo: [], redo: [], picked: -1}); selectFrame(asked) }""")
            if not logo: ev("for (const o of asked.s.items) for (const k of layerKeys(o)) delete o[k]; redraw()")
            before = ev('unnamedState(asked.s)')
            p.wait_for_timeout(800)
            others = ev(elsewhere)
            ask(request)
            act()
            if jobs: answer()
            words, now = said(), ev('unnamedState(asked.s)')
            assert ev('asked.history.length') == 1, 'the image is lost: ' + words
            assert ev(elsewhere) == others, 'another frame has the image'
            has = ev("!!activeTreatment(asked.s) || asked.s.mode === 'generate'")
            if held:
                assert not has and now == before and ev('asked.picked') == -1, 'the frame was touched'
                assert ev('asked.history[0].shoot.review') and ev("tr('shoot.checkTheFront')") in words, words
            elif kept:
                assert not ev('asked.history[0].shoot.review'), 'kept for review'
                assert has and words == ev("tr('agent.mogupTheImageIsApplied')") + hint, words
                assert ev('asked.picked === 0 && asked.undo.length === 1'), 'not one step'
                if ev("page !== 'editor' || cur !== asked"): reopen()
                undo()
                assert ev('unnamedState(asked.s)') == before, 'Undo does not bring the frame back'
            else:
                assert not has and words == 'Mogup · ' + ev("tr('shoot.aPreviewIsReadyIn', {name: asked.s.name})"), words
                # The open chat says it itself and clears the toast.
                shown = p.locator('#messages' if ev("page === 'editor' && cur === asked") else '#toast').inner_text()
                assert words.removeprefix('Mogup · ') in shown, 'the person is not told: ' + shown
                picked = ev('asked.picked')
                assert picked == -1 and ev('unnamedState(asked.s)') == now, 'the frame was touched: %s' % picked
        except Exception as e:
            failed.append(name + ': ' + str(e).split('\n')[0])
            p.mouse.up()

    # A frame that is not saved yet asks before it goes, because its image is on the way.
    ev("openTemporaryFrame(freshScene('cup'))")
    assert ev('!!temporary && !temporaryToSave()')
    try:
        ask()
        p.click('header [data-do=home]')
        p.click('#frameSaveDraft', timeout=5000)
        p.wait_for_function("page === 'projects'")
        answer()
        p.wait_for_function("projects.flatMap(x => x.frames).filter(f => f.s.treatment && f.history.length).length === 1")
    except Exception as e: failed.append('a frame not saved yet: ' + str(e).split('\n')[0])
    ev("mogupGeneration.cancelLocal(); dlg.close(); temporary = null; projects.splice(0); page = 'projects'; redraw()")

    ev("openTemporaryFrame(freshScene('cup'))")
    assert not ev("keepTemporaryFrame('case', null, 'Two mugs')")
    ev("""() => { frames().push(frame({...freshScene('cup'), name: 'Second'})); redraw()
        window.home = project; window.asked = frames()[0]; asked.show = true; window.start = copy(asked.s) }""")
    p.wait_for_timeout(500)
    ev('window.start = copy(asked.s)')

    if part in (None, 'away'):
        check('the board', board)
        check('the board and back', lambda: (board(), reopen()))
        check('the grid', grid)
        check('the grid and back', lambda: (grid(), open_frame(0)))
        check('another frame', lambda: (grid(), open_frame(1)))
        check('another frame and back', lambda: (grid(), open_frame(1), grid(), open_frame(0)))
        check('the projects', home)
        check('the projects and back', lambda: (home(), reopen()))
        check('a duplicate', duplicate)
        check('a hidden frame', hide)
        check('a turn and Undo', turn_back)
        check('a background and another frame', lambda: (grid(), open_frame(1)), request='Generate a background with soft light')
        check('a turn', turn, kept=False)
        check('a turn that ends later', hold, kept=False)
        check('a turn and another frame', lambda: (turn(), grid(), open_frame(1)), kept=False)
        glints = ' · Your logo is in place, check for marks that are not yours'
        check('glints on a glossy mug', lambda: answer(True), hint=glints)
        check('glints on a glossy mug and the board', lambda: (board(), answer(True)), hint=glints)
        check('glints on a mug without a logo', lambda: answer(True), hint=' · Check the product for marks that are not yours', logo=False)
        check('glints on a mug without a logo and another frame', lambda: (grid(), open_frame(1), answer(True)), hint=' · Check the product for marks that are not yours', logo=False)
        check('marks when a hand was asked for', lambda: answer(True), request='Generate a frame with a hand holding the mug', held=True)
        check('a clean image when a hand was asked for', lambda: answer(), request='Generate a photo, a hand in front of the mug', held=True)
        check('a new color', lambda: ev("change(s => { s.items[0].color = '#335577' })"), kept=False)

    def fresh():
        """The case with two frames, the second one with a version, and another case."""
        jobs.clear()
        ev("""() => { dlg.close(); mogupGeneration.cancelLocal(); document.querySelector('#toast').textContent = ''
            projects.splice(0, projects.length, home); project = home; home.name = 'Two mugs'
            home.frames.splice(0, home.frames.length, asked, frame({...copy(start), name: 'Second'}))
            home.frames[1].history = [{s: copy(start), label: 'Kept'}]
            Object.assign(asked, {s: copy(start), idea: '', history: [], undo: [], redo: [], picked: -1}); selectFrame(asked)
            const p = {...emptyLibraryDemo, id: crypto.randomUUID(), name: 'Other', kind: 'case', frames: [frame({...copy(start), name: 'Third'})]}
            p.last = p.frames[0]; p.last.history = [{s: copy(start), label: 'Kept'}]; projects.push(p) }""")
        p.wait_for_timeout(800)

    def attempt(name, act):
        if os.getenv('MOGUP_CHAT_ONLY', '') not in name: return
        try: fresh(); act()
        except Exception as e: failed.append(name + ': ' + str(e).split('\n')[0])

    def restored(what, key):
        """Something is deleted while the image is made. After it has come, Undo is still there and brings it back."""
        ask()
        if what.endswith('case'):
            home_page(); card = '[data-do="project:%d"]' % ev("n => projects.findIndex(v => v.name === n)", 'Other' if what == 'another case' else 'Two mugs')
        else: grid(); card = '#overview .card [data-do="frame:%d"]' % (what == 'another frame')
        ev("window.lost = " + {'another case': "projects.find(v => v.name === 'Other')", 'another frame': 'home.frames[1]', 'the frame itself': 'asked', 'its own case': 'home'}[what])
        there = '(projects.includes(lost) || home.frames.includes(lost))'
        p.locator(card).click(button='right')
        p.locator('.groupBar:not(.leaving) [data-group=delete]').click()
        p.locator('#caseDeleteConfirm').click()
        ev('clearTimeout(toastId)')  # Undo leaves after 10 seconds, and a slow computer needs longer for the image.
        assert not ev(there), 'not deleted'
        answer(); said()
        p.wait_for_timeout(700)
        assert p.locator('#toast button').count() == 1, 'Undo is gone'
        if key: p.keyboard.press('ControlOrMeta+z')
        else: p.locator('#toast button').click()
        assert ev(there), 'not restored'
        if what != 'the frame itself':
            assert ev("(lost.frames?.at(-1) || lost).history[0].label") == 'Kept', 'the versions are lost'
        assert ev("asked.history.length === 1 && !!activeTreatment(asked.s)"), 'the image is lost'
        ev("project = home; selectFrame(asked)")
        assert ev("page === 'editor' && cur === asked")

    def group(card, action):
        p.locator(card).click(button='right')
        p.locator('.groupBar:not(.leaving) [data-group=%s]' % action).click()

    def take_back(key):
        assert p.locator('#toast button').count() == 1, 'Undo is gone'
        if key: p.keyboard.press('ControlOrMeta+z')
        else: p.locator('#toast button').click()

    # A brand with a red logo of its own.
    brand = """async () => { const c = surface(600, 200); c.fillStyle = '#cc0044'; c.fillRect(20, 20, 560, 160)
        window.mark = storeBrandImage(await createImageBitmap(c.canvas), 'northline') }"""

    def branded(way, key):
        """The frame gets a brand while its image is made. Undo takes the brand back, the image stays in the variants."""
        ev(brand)
        ev("asked.history.push({s: copy(start), label: 'Before'})")
        ask()
        grid()
        before = ev('[JSON.stringify(asked.s), asked.picked, asked.selected]')
        if way == 'kit':
            ev("brandKits.splice(0, brandKits.length, {id: crypto.randomUUID(), title: 'Northline', colors: ['#68e6ba'], fonts: {}, contacts: {}, entries: [{uploadId: mark, img: uploads.get(mark), name: 'northline', thumb: assetThumb(mark)}]})")
            p.click('[data-do=applyKit]')  # the only kit goes on without a choice
        else:
            ev("Object.assign(projects.find(v => v.name === 'Other'), {mark, colors: ['#68e6ba']})")
            group('#overview .card [data-do="frame:0"]', 'move'); p.click('#caseMoveConfirm')
            assert ev("!home.frames.includes(asked)"), 'not moved'
        assert ev('JSON.stringify(asked.s)') != before[0], 'no brand'
        answer(); said()
        assert ev("asked.history.at(-1).shoot?.model === 'ChatGPT Image'"), 'the image has not come'
        take_back(key)
        assert ev('home.frames[0] === asked'), 'not in its case'
        assert ev('[JSON.stringify(asked.s), asked.picked, asked.selected]') == before, 'the brand stays'
        got = ev('asked.history.map(v => v.shoot?.model || v.label)')
        assert got == ['Before', 'ChatGPT Image'], 'the variants: %s' % got

    def renamed():
        """The move gives only a new name, so the image goes into the frame. Undo brings back the name and leaves the image."""
        ev(brand)
        ev("() => { const o = asked.s.items[0]; o.logo = mark; asked.s.name = productTitle(asked.s); window.mark2 = uploads.get(mark) }")
        ev("async () => { window.other = storeBrandImage(await createImageBitmap(mark2), 'other'); brandKits.splice(0, brandKits.length, {id: crypto.randomUUID(), title: 'Northline', colors: [], fonts: {}, contacts: {}, entries: [{uploadId: other, img: uploads.get(other), name: 'other', thumb: assetThumb(other)}]}) }")
        name = ev('asked.s.name')
        ask()
        grid()
        ev("Object.assign(projects.find(v => v.name === 'Other'), {mark: other, colors: []})")
        group('#overview .card [data-do="frame:0"]', 'move'); p.click('#caseMoveConfirm')
        assert ev('asked.s.name') != name, 'the name is the same'
        answer(); said()
        assert ev('!!activeTreatment(asked.s)'), 'the image is not in the frame'
        take_back(False)
        assert ev('[asked.s.name, !!activeTreatment(asked.s), asked.picked, asked.history.length]') == [name, True, 0, 1], ev('[asked.s.name, !!activeTreatment(asked.s), asked.picked, asked.history.length]')

    def forgotten():
        """The frame stays deleted: nothing is said about its image."""
        ask(); grid()
        ev('window.undoLife = 5000')
        group('#overview .card [data-do="frame:0"]', 'delete'); p.click('#caseDeleteConfirm')
        ev('window.undoLife = 60000')
        answer(); said()
        p.wait_for_function("!document.querySelector('#toast button')", timeout=15000)
        p.wait_for_timeout(800)
        assert not p.locator('#toast').inner_text(), 'said: ' + p.locator('#toast').inner_text()
        assert ev('projects.flatMap(v => v.frames).every(f => !f.history.some(v => v.shoot))'), 'the image is in another frame'

    def background(what):
        """Something else is saved in the background after a frame was deleted."""
        asides.clear()
        if what == 'suggestion':
            ev("panel = 'shoot'; redraw()"); p.locator('#panel [data-do=suggest]').click()
        else: p.fill('#question', 'What is a good light for a mug?'); p.press('#question', 'Enter')
        for _ in range(100):
            if asides: break
            p.wait_for_timeout(50)
        grid()
        group('#overview .card [data-do="frame:1"]', 'delete'); p.click('#caseDeleteConfirm')
        assert ev('home.frames.length') == 1, 'not deleted'
        if what == 'suggestion':
            asides.pop().fulfill(json={'suggestion': 'Soft morning light'}); p.wait_for_function('!suggestingIdea')
            assert ev('asked.idea') == 'Soft morning light', 'no suggestion'
        else:
            asides.pop().fulfill(**({'status': 500, 'json': {'error': 'Busy'}} if what == 'failed answer' else {'json': {'text': json.dumps({'reply': 'A soft one'})}}))
            said()
        p.wait_for_timeout(700)
        take_back(False)
        assert ev('home.frames.length') == 2, 'not restored'

    def home_page(): home(); p.locator('[data-do=myCases]:visible').last.click()

    def named(place, open, name):
        """A name is typed while the image comes."""
        ask()
        place()
        p.locator(open).first.click()
        tool = ev('[tool, asked.s.items.length]')
        answer()
        for letter in 'morninglight': p.keyboard.type(letter); p.wait_for_timeout(200)
        p.keyboard.type('sx'); p.keyboard.press('Backspace')
        assert ev("document.activeElement.value") == 'morninglights', 'typed: %s' % ev("document.activeElement.value")
        p.keyboard.press('Enter')
        said()
        got = ev('[tool, asked.s.items.length]')
        assert got == tool, 'the keys did something else: %s' % got
        assert ev(name) == 'morninglights', 'the name is lost: ' + ev(name)
        assert ev("asked.history.length === 1 && !!activeTreatment(asked.s)"), 'the image is not in its frame'
        p.wait_for_timeout(700)
        assert 'morninglights' in p.locator('body').inner_text(), 'the page shows the old name'

    def kept_after_restart():
        p.wait_for_function('!dirty && !writing && !failure')
        p.reload(wait_until='domcontentloaded')
        p.wait_for_function('window.studioStarted && !!db')
        ev('window.studioStarted')
        assert ev("projects.flatMap(v => v.frames).some(f => f.s.name === 'morninglights' && !!activeTreatment(f.s))"), 'lost after a restart'

    if part in (None, 'undo'):
        for what in ('another frame', 'another case', 'the frame itself', 'its own case'):
            for key in (False, True): attempt('Undo of ' + what + (' with the key' if key else ''), lambda: restored(what, key))
    if part in (None, 'group'):
        for way in ('kit', 'move'):
            for key in (False, True): attempt('Undo of a %s with a brand' % way + (' with the key' if key else ''), lambda: branded(way, key))
        attempt('Undo of a move with a new name', renamed)
        attempt('a frame that stays deleted', forgotten)
        for what in ('answer', 'failed answer', 'suggestion'): attempt('Undo after a background ' + what, lambda: background(what))
    if part in (None, 'typing'):
        def idea():
            """The image comes while the request in the panel is being typed: the keys stay in the field."""
            ask()
            ev("panel = 'shoot'; redraw()")
            p.locator('#idea').click(); p.keyboard.type('Soft morning')
            before = ev('[tool, asked.s.angle, asked.s.items.length]')
            answer(); said()
            p.wait_for_function('!!activeTreatment(asked.s)')
            for key in ('ArrowLeft', 'r', 'ArrowRight', 'ArrowRight'): p.keyboard.press(key)
            got = ev("[document.activeElement.id, document.activeElement.value, document.activeElement.selectionStart, cur === asked, asked.idea]")
            assert got == ['idea', 'Soft morninrg', 13, True, 'Soft morninrg'], got
            assert ev('[tool, asked.s.angle, asked.s.items.length]') == before, 'the keys did something else'
        attempt('the request in the panel', idea)
        second = lambda: (grid(), open_frame(1))
        attempt('the name of another frame in the grid', lambda: named(grid, '#overview [data-do="renameFrame:1"]', 'home.frames[1].s.name'))
        attempt('the name of another frame in the editor', lambda: named(second, '[data-do^=renameFrame]:visible', 'home.frames[1].s.name'))
        attempt('the name of the case', lambda: named(grid, '[data-do=rename]:visible', 'home.name'))
        attempt('the name of the frame in the editor', lambda: named(lambda: None, '[data-do^=renameFrame]:visible', 'asked.s.name'))
        attempt('the name of the frame in the grid', lambda: (named(grid, '#overview [data-do="renameFrame:0"]', 'asked.s.name'), kept_after_restart()))

    assert not failed and not errors, '\n' + '\n'.join(failed + errors)
    browser.close()
print('PASS: an image from the chat reaches its frame or its variants')
