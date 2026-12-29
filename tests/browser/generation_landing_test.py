"""A finished image always goes into its frame, whatever the person did while it was made. Local fixture pictures only.

MOGUP_LANDING_ROOT=<folder> checks another copy of the editor. MOGUP_LANDING_PART=canvas, typing or undo runs one part.
"""
import base64, os
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from io import BytesIO
from pathlib import Path
from threading import Thread
from time import time
from urllib.parse import urlsplit
from PIL import Image, ImageChops, ImageDraw
from playwright.sync_api import sync_playwright

part = os.getenv('MOGUP_LANDING_PART')
root = Path(os.getenv('MOGUP_LANDING_ROOT') or Path(__file__).resolve().parents[2])


class Static(SimpleHTTPRequestHandler):
    def log_message(self, *args): pass


class LocalHTTP(ThreadingHTTPServer):
    request_queue_size = 128


http = LocalHTTP(('127.0.0.1', 0), partial(Static, directory=str(root)))
Thread(target=http.serve_forever, daemon=True).start()
host = '127.0.0.1:' + str(http.server_port)
held, errors, wrong, started = [], [], [], time()
answer = {'tint': '#ffd9a0', 'marks': False, 'shift': 0}


def picture(payload):
    """The guide in another light. marks: small bright windows on the product, clear of its print. shift: another framing."""
    guide = Image.open(BytesIO(base64.b64decode(payload['images'][0]))).convert('RGB')
    guide = ImageChops.multiply(guide, Image.new('RGB', guide.size, answer['tint']))
    if answer['shift']: guide = ImageChops.offset(guide, int(guide.width * answer['shift']), 0)
    if answer['marks']:
        w, h = guide.size
        draw = ImageDraw.Draw(guide)
        for i in range(3):
            for j in range(3):
                x, y = w * (.4 + .035 * i), h * (.28 + .045 * j)
                draw.rectangle([x, y, x + w * .018, y + h * .022], fill='#ffffff', outline='#101010', width=max(2, w // 300))
    stream = BytesIO()
    guide.save(stream, format='PNG')
    return stream.getvalue()


def serve(route):
    req, u = route.request, urlsplit(route.request.url)
    if u.netloc != host: return route.abort()
    name = u.path.lstrip('/') or 'index.html'
    if name == 'agent':
        return route.fulfill(json={'codex': 'ready', 'providers': [
            {'id': 'codex', 'name': 'Codex', 'models': ['gpt-6.2-sol', 'gpt-6-luna'], 'imageGeneration': True}]})
    if name == 'shoot/plan': return route.fulfill(json={'direction': 'Studio', 'imagePrompt': 'Studio'})
    if name == 'shoot': return held.append((route, picture(req.post_data_json)))
    if req.method != 'GET' or not (root / name).is_file(): return route.fulfill(status=404)
    return route.continue_()


def check(name, got, want=True):
    ok = got == want
    print('%5.1f' % (time() - started), 'ok  ' if ok else 'FAIL', name, '' if ok else repr(got)[:200], flush=True)
    if not ok: wrong.append(name)


with sync_playwright() as pw:
    browser = pw.chromium.launch(channel='chrome', args=['--disable-background-networking', '--disable-sync',
        *os.getenv('MOGUP_TEST_GL', '--use-angle=metal --enable-gpu').split()])
    p = browser.new_page(viewport={'width': 1280, 'height': 760})
    p.set_default_timeout(20000)
    p.route('**/*', serve)
    p.on('pageerror', lambda e: errors.append(str(e)))
    ev = p.evaluate
    p.goto('http://' + host, wait_until='domcontentloaded')
    p.wait_for_function('window.studioStarted && connections.some(x => x.imageGeneration)')
    ev('window.studioStarted')  # A promise: the wait above only sees that it is there.
    ev("(() => { const full = paint; paint = (f, c, w, clear, exporting) => full(f, c, w, clear, exporting, true) })()")
    ev("createFromPrompt('Mug',['cup'])")
    p.wait_for_function("page==='editor' && cur?.s?.items?.length")
    ev("keepTemporaryFrame('case', null, 'Landing')")
    ev("modelIndex=connections.findIndex(c=>c.provider==='codex'); writerId=connections[modelIndex].model")
    ev("frames().push(frame(copy(cur.s))); window.plain = JSON.stringify(cur.s)")
    plain = ev('plain')

    shown = 'showsGeneration(cur.s)'
    toast = "document.querySelector('#toast').textContent"
    versions = "cur.history.filter(v => v.label === 'Before restoring').length"

    def arrive(done=True):
        """The held image comes. done: wait for the end of the whole job."""
        for _ in range(200):
            if held: break
            p.wait_for_timeout(50)
        route, body = held.pop()
        route.fulfill(content_type='image/png', body=body)
        if done: p.wait_for_function('!shooting')

    def begin(count=1, mode='frame', logo=True):
        ev("""([count, mode, logo]) => {
          selectFrame(frames()[0])
          cur.s = JSON.parse(plain); cur.history = []; cur.undo = []; cur.redo = []; cur.picked = -1; cur.selected = 0; delete cur.coverPinned
          cur.shootMode = mode; cur.takeCount = count; cur.idea = 'Morning'; panel = 'shoot'; tool = 'select'
          if (!logo) for (const o of cur.s.items) for (const k of layerKeys(o)) delete o[k]
          document.querySelector('#toast').textContent = ''
          redraw(); void shootFrame()
        }""", [count, mode, logo])
        p.wait_for_function('!!cur.rendering')
        for _ in range(200):
            if held: break
            p.wait_for_timeout(50)

    def wheel(times=3):
        box = p.locator('#photo').bounding_box()
        p.mouse.move(box['x'] + box['width'] / 2, box['y'] + box['height'] / 2)
        for _ in range(times): p.mouse.wheel(0, -80)
        p.wait_for_timeout(100)

    def undo(): p.locator('[data-do="undo"]:visible').first.click()

    def landed(name, field, value):
        """The image is on the canvas, the edit comes back with Undo and is kept as a version."""
        check(name + ': the image is on the canvas', ev(shown))
        check(name + ': one short line says so', ev(toast), 'Image added to “' + ev('cur.s.name') + '”. Undo brings back your changes')
        check(name + ': the edit is a version', ev("[" + versions + ", cur.history.at(-1).s" + field + "]"), [1, value])
        undo()
        check(name + ': Undo brings the edit back', ev('[' + shown + ', cur.s' + field + ']'), [False, value])

    def reopen():
        p.wait_for_function('!dirty && !writing && !failure')
        p.reload(wait_until='domcontentloaded')
        p.wait_for_function('window.studioStarted && !!db')
        ev('window.studioStarted')
        ev("text => { window.plain = text; project = projects.find(v => v.name === 'Landing'); selectFrame(project.frames[0]) }", plain)

    # The image comes while the person types somewhere else: letter by letter, the word is whole and the cursor stays.
    # The letters are also the keys of the tools, and Backspace deletes objects.
    def typed(name, field, away, open=None):
        begin(); ev(away)
        p.wait_for_timeout(300)
        p.locator(open or field).first.click()
        if not open: p.keyboard.press('ControlOrMeta+a')
        before = ev('[tool, cur.s.items.length]')
        arrive(done=False)
        for letter in 'morninglight':
            p.keyboard.type(letter); p.wait_for_timeout(250)
        p.wait_for_function('!shooting || cur.rendering')
        p.keyboard.type('sx'); p.keyboard.press('Backspace')
        check(name + ': the word and the cursor stay', ev("s => [document.activeElement.matches(s), document.activeElement.value]", field), [True, 'morninglights'])
        check(name + ': the keys do nothing else', ev('[tool, cur.s.items.length]'), before)
        p.keyboard.press('Enter')
        ev("document.activeElement.blur()")
        p.wait_for_function('!shooting')

    def grid(i): return "run('frame:%d'); run('board'); run('grid')" % i

    if part in (None, 'typing'):
        ev("frames()[1].s.items[0].logo = undefined; selectFrame(frames()[1]); obj = 0; redraw(); run('object:0'); addPrint('Tea')")
        text = "run('frame:1'); panel = 'material'; obj = 0; selected = extraKeys(current()).at(-1); redraw()"
        typed('A field of another frame', '#lettering', text)
        typed('Text on the canvas of another frame', '#canvasText', text)
        typed('The idea of another frame', '#idea', "run('frame:1'); panel = 'shoot'; redraw()")
        typed('Search in the projects', '#librarySearch', "run('projects')")
        ev("document.querySelector('#librarySearch').value = ''; run('project:' + projects.findIndex(v => v.name === 'Landing'))")
        typed('The name of another frame in the grid', '#overview input', grid(0), '#overview [data-do="renameFrame:1"]')
        check('The name of another frame in the grid is kept', ev('frames()[1].s.name'), 'morninglights')
        ev("frames()[1].s.name = 'Second'")
        typed('The name of another frame in the editor', 'input', "run('frame:1')", '[data-do^=renameFrame]:visible')
        check('The name of another frame in the editor is kept', ev('frames()[1].s.name'), 'morninglights')
        typed('The name of the case', 'input', grid(0), '[data-do=rename]:visible')
        check('The name of the case is kept', ev('project.name'), 'morninglights')
        ev("project.name = 'Landing'")
        typed('The name of its own frame in the grid', '#overview input', grid(0), '#overview [data-do="renameFrame:0"]')
        check('Typing elsewhere: the image is in its own frame', ev('showsGeneration(frames()[0].s)'))
        named = '[frames()[0].s.name, showsGeneration(frames()[0].s)]'
        check('The name of its own frame is kept, with the image', ev(named), ['morninglights', True])
        reopen()
        check('Restart: the name and the image', ev(named), ['morninglights', True])

    # The case deleted meanwhile comes back with Undo after the image has come.
    if part in (None, 'undo'):
        for way in ('the button', 'the key'):
            ev("""() => { const p = {...emptyLibraryDemo, id: crypto.randomUUID(), name: 'Other', kind: 'case', frames: [frame(copy(frames()[1].s))]}
              p.last = p.frames[0]; p.last.history = [{s: copy(p.last.s), label: 'Kept'}]; projects.push(p); saveStudio() }""")
            begin()
            p.locator('header [data-do=home]').click()
            p.locator('[data-do=myCases]:visible').last.click()
            p.locator('[data-do="project:%d"]' % ev("projects.findIndex(v => v.name === 'Other')")).click(button='right')
            p.locator('.groupBar:not(.leaving) [data-group=delete]').click()
            p.locator('#caseDeleteConfirm').click()
            ev('clearTimeout(toastId)')  # Undo leaves after 10 seconds, and a slow computer needs longer for the image.
            check('Undo with ' + way + ': the case is deleted', ev("projects.some(v => v.name === 'Other')"), False)
            arrive()
            p.wait_for_timeout(700)
            check('Undo with ' + way + ': offered after the image has come', p.locator('#toast button').count(), 1)
            if way == 'the key': p.keyboard.press('ControlOrMeta+z')
            elif p.locator('#toast button').count(): p.locator('#toast button').click()
            check('Undo with ' + way + ': the case is back with its versions', ev("projects.find(v => v.name === 'Other')?.frames[0].history[0].label"), 'Kept')
            p.wait_for_timeout(700)
            check('Undo with ' + way + ': then the message about the image', bool(ev(toast)))
            ev("projects.splice(0, projects.length, ...projects.filter(v => v.name !== 'Other')); project = projects.find(v => v.name === 'Landing'); selectFrame(project.frames[0])")
            check('Undo with ' + way + ': the image is in its frame', ev(shown))

    if part in (None, 'canvas'):
        begin(); arrive()
        check('Nothing touched: on the canvas', ev(shown))
        check('Nothing touched: no message and no extra version', [ev(toast), ev('cur.history.length')], ['', 1])
        undo()
        check('Nothing touched: Undo', ev("JSON.stringify(cur.s) === plain"))

        begin(); wheel(); zoom = ev('cur.s.zoom')
        check('The wheel changed the camera', zoom != ev('JSON.parse(plain).zoom'))
        arrive(); landed('Wheel', '.zoom', zoom)

        # The image comes in the middle of a gesture and waits for its end.
        begin()
        box = p.locator('#photo').bounding_box()
        x, y = box['x'] + box['width'] / 2, box['y'] + box['height'] / 2
        ev("run('tool:rotate')")
        p.mouse.move(x, y); p.mouse.down(); p.mouse.move(x + 60, y, steps=4)
        arrive(done=False)
        p.wait_for_function('cur.history.length > 0')
        p.wait_for_timeout(900)
        check('Drag: the frame is not replaced under the hand', ev('[' + shown + ', !!drag]'), [False, True])
        p.mouse.move(x + 90, y, steps=3)
        turned = ev('JSON.stringify(cur.s)')
        p.mouse.up()
        p.wait_for_function('!shooting')
        check('Drag: the image is on the canvas after it', ev(shown))
        check('Drag: the edit is a version', ev(versions), 1)
        undo()
        check('Drag: Undo brings the turn back', ev('JSON.stringify(cur.s)') == turned)

        begin()
        ball = p.locator('#axis').bounding_box()
        x, y = ball['x'] + ball['width'] / 2, ball['y'] + ball['height'] / 2
        p.mouse.move(x, y); p.mouse.down(); p.mouse.move(x + 25, y + 5, steps=4)
        arrive(done=False)
        p.wait_for_function('cur.history.length > 0')
        p.wait_for_timeout(900)
        check('Axis ball: not under the hand', ev(shown), False)
        angle = ev('cur.s.angle')
        p.mouse.up()
        p.wait_for_function('!shooting')
        landed('Axis ball', '.angle', angle)

        begin()
        p.wait_for_timeout(600)
        arrive(done=False)
        # Until it is there: after a pause it goes into the frame, and a later turn would be a new edit over it.
        for _ in range(300):
            if ev('cur.history.length > 0'): break
            wheel(1)
        p.wait_for_function('!shooting')
        check('The wheel at the moment it comes: on the canvas', ev(shown))

        # A setting on the right, a field with the cursor in it, the theme, a saved version, an edit of the chat.
        begin()
        ev("run('tab:material')")
        p.wait_for_timeout(300)
        ev("[...document.querySelectorAll('#panel input[type=range]:not(:disabled)')].find(v => v.offsetParent && +v.value > +v.min + 2).focus()")
        p.keyboard.press('ArrowLeft'); p.keyboard.press('ArrowLeft')
        before = ev('JSON.stringify(cur.s)')
        check('The slider changed the frame', before != ev('plain'))
        arrive()
        check('Slider: the image is on the canvas', ev(shown))
        undo()
        check('Slider: Undo', ev('JSON.stringify(cur.s)') == before)

        begin(); ev("run('theme')"); arrive()
        check('Theme: on the canvas without a message', ev('[' + shown + ', ' + toast + ']'), [True, ''])
        ev("run('theme')")

        begin(); ev("run('saveVersion')"); arrive()
        check('Saved version: on the canvas', ev('[' + shown + ', ' + versions + ']'), [True, 0])

        begin(); ev("change(s => { s.items[0].color = '#00ff00' })"); arrive()
        landed('Edited object', '.items[0].color', '#00ff00')

        begin()
        p.locator('#idea').focus(); p.keyboard.type(' light')
        ev("record(); cur.s.power = 55")
        arrive()
        check('Typing the idea: the cursor and the text stay', ev("[document.activeElement.id, cur.idea.includes('light'), " + shown + "]"), ['idea', True, True])

        # A field of the scene is not replaced under the cursor. One left alone writes its text down first.
        begin()
        ev("run('object:0'); addPrint('Tea')")
        field = p.locator('#lettering:visible, #canvasText:visible').first
        field.click(); p.keyboard.type('7')
        arrive(done=False)
        p.wait_for_function("cur.history.some(v => v.shoot)")
        for _ in range(5): p.keyboard.type('5'); p.wait_for_timeout(400)
        check('Text field: not replaced while typing', ev("[" + shown + ", document.activeElement.matches('input,textarea')]"), [False, True])
        p.wait_for_function('!shooting')
        check('Text field: on the canvas after it', ev(shown))
        undo()
        check('Text field: Undo keeps the text', ev("JSON.stringify(cur.s).includes('5555')"))

        begin(); wheel(); zoom = ev('cur.s.zoom')
        ev("modal('Test', '<p>Test</p>')")
        arrive(done=False)
        p.wait_for_function('cur.history.length > 0')
        p.wait_for_timeout(900)
        check('Dialog: waits', ev(shown), False)
        ev("run('saveVersion'); document.querySelector('dialog[open]')?.close()")
        p.wait_for_function('!shooting')
        check('Dialog: on the canvas, a version saved meanwhile is not mixed up', ev("[" + shown + ", !!cur.history[cur.picked].shoot, cur.history.length]"), [True, True, 2])

        # Another frame, another page, and back.
        begin(); wheel(); zoom = ev('cur.s.zoom')
        ev("run('frame:1')")
        other = ev('JSON.stringify(cur.s)')
        arrive()
        check('Away: the open frame is not touched', ev('JSON.stringify(cur.s)') == other)
        ev("run('frame:0')")
        landed('Away', '.zoom', zoom)
        begin(); ev("run('frame:1')"); ev("run('frame:0')"); arrive()
        check('There and back: on the canvas', ev(shown))
        begin(); ev("run('board')"); arrive()
        ev("run('frame:0')")
        check('Another page: on the canvas', ev(shown))

        # The later variants follow only while nobody touched the first one.
        begin(3); wheel(); arrive(False); p.wait_for_function('cur.picked === 0')
        arrive(False); p.wait_for_function('cur.picked === 2')
        arrive()
        check('Three: the last one is on the canvas', ev('[' + shown + ', cur.picked, cur.undo.length]'), [True, 3, 2])
        begin(3); arrive(False); p.wait_for_function('cur.picked === 0')
        wheel(); zoom = ev('cur.s.zoom')
        arrive(False); arrive()
        check('Three: the edit after the first one stays', ev('[' + shown + ', cur.s.zoom, cur.history.length]'), [False, zoom, 3])
        check('Three: the message says where the others are', ev(toast), 'New image in “' + ev('cur.s.name') + '”. Open Variants to use it')

        begin(mode='background'); wheel(); zoom = ev('cur.s.zoom'); arrive()
        landed('Background', '.zoom', zoom)

        # Bright windows on a glossy product are not a reason to hold the image. Another framing is.
        answer['marks'] = True
        begin(); arrive()
        check('Glints: on the canvas, with the real logo', ev("[" + shown + ", cur.history[0].label, " + toast + "]"),
            [True, 'Frame 1', 'Your logo is in place, check for marks that are not yours'])
        undo()
        check('Glints: Undo', ev('JSON.stringify(cur.s) === plain'))
        begin(logo=False); blank = ev('JSON.stringify(cur.s)'); arrive()
        check('Glints without a logo: on the canvas', ev("[" + shown + ", cur.history.at(-1).shoot.review, " + toast + "]"),
            [True, False, 'Check the product for marks that are not yours'])
        undo()
        check('Glints without a logo: Undo', ev('JSON.stringify(cur.s)'), blank)
        answer.update(marks=False, shift=.12)
        begin(); wheel(); zoom = ev('cur.s.zoom'); arrive()
        check('Another framing: waits for the person', ev("[" + shown + ", cur.history[0].shoot.review, cur.s.zoom, cur.history.length]"), [False, True, zoom, 1])
        answer['shift'] = 0

        # The same with nothing asked for: a style first, then the request is cleared and the button pressed again.
        begin(); arrive()
        ev("cur.photoStyle = 1; cur.idea = ''; panel = 'shoot'; redraw(); void shootFrame()")
        arrive()
        check('Style: on the canvas', ev('[' + shown + ', cur.picked, !!cur.history[1].shoot.style]'), [True, 1, True])
        ev("resetIdea(); cur.photoStyle = -1; redraw()")
        button = p.locator('#panel [data-do=shootNow]')
        check('Empty request: nothing is chosen, the button works', [ev('cur.idea + (selectedStyle()?.title || "")'), button.is_enabled()], ['', True])
        button.click(); arrive()
        check('Empty request: the image is on the canvas', ev('[' + shown + ', cur.picked]'), [True, 2])

        # After a restart there is no Undo, the version is there.
        begin(); wheel(); zoom = ev('cur.s.zoom'); arrive()
        reopen()
        check('Restart: the image is on the canvas', ev(shown))
        check('Restart: the edit is a version', ev("cur.history.at(-1).s.zoom"), zoom)

    check('No errors', errors, [])
    browser.close()
http.shutdown()
assert not wrong, wrong
print('PASS · a finished image goes into its frame')
