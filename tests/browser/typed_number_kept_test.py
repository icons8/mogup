"""A finished image takes nothing out of the hand: a number half typed in a panel and a tile dragged on Board. Local fixture pictures only.

MOGUP_TYPED_ROOT=<folder> checks another copy of the editor. MOGUP_TYPED_PART=chat, panel or board runs one part.
"""
import base64, os
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from io import BytesIO
from pathlib import Path
from threading import Thread
from urllib.parse import urlsplit
from PIL import Image
from playwright.sync_api import sync_playwright

root = Path(os.getenv('MOGUP_TYPED_ROOT') or Path(__file__).resolve().parents[2])
part = os.getenv('MOGUP_TYPED_PART')


class Static(SimpleHTTPRequestHandler):
    def log_message(self, *args): pass


class LocalHTTP(ThreadingHTTPServer):
    request_queue_size = 128


http = LocalHTTP(('127.0.0.1', 0), partial(Static, directory=str(root)))
Thread(target=http.serve_forever, daemon=True).start()
host = '127.0.0.1:' + str(http.server_port)
held, errors, failed = [], [], []


def serve(route):
    req, u = route.request, urlsplit(route.request.url)
    if u.netloc != host: return route.abort()
    name = u.path.lstrip('/') or 'index.html'
    if name == 'agent':
        return route.fulfill(json={'codex': 'ready', 'providers': [
            {'id': 'codex', 'name': 'Codex', 'models': ['gpt-6.2-sol'], 'imageGeneration': True}]})
    if name == 'shoot/plan': return route.fulfill(json={'direction': 'Studio', 'imagePrompt': 'Studio'})
    if name == 'shoot/scoped': return held.append((route, req.post_data_json['guide']))
    if name == 'shoot': return held.append((route, req.post_data_json['images'][0]))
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
    p.goto('http://' + host, wait_until='domcontentloaded')
    p.wait_for_function('window.studioStarted && connections.some(x => x.imageGeneration)')
    ev("(() => { const full = paint; paint = (f, c, w, clear, exporting) => full(f, c, w, clear, exporting, true) })()")
    ev("openTemporaryFrame(freshScene('cup'))")
    assert not ev("keepTemporaryFrame('case', null, 'Two mugs')")
    ev("""() => { frames().push(frame({...freshScene('cup'), name: 'Second'})); redraw()
        window.asked = frames()[0]; asked.show = true }""")
    p.wait_for_timeout(500)
    ev('window.start = copy(asked.s)')

    def check(name, got, want=True):
        print('ok  ' if got == want else 'FAIL', name, '' if got == want else repr(got)[:200], flush=True)
        if got != want: failed.append(name)

    def ask(chat):
        """Asks for an image in the chat or with the button of the panel, and waits until it is on its way."""
        held.clear()
        ev("""() => { dlg.close(); mogupGeneration.cancelLocal(); pop = ''; frames().splice(2)
            Object.assign(asked, {s: copy(start), history: [], undo: [], redo: [], picked: -1, selected: 0, idea: 'Morning'})
            delete asked.coverPinned; delete asked.s.takeOff; panel = 'scene'; selectFrame(asked) }""")
        p.wait_for_timeout(800)
        if chat:
            p.fill('#question', 'Generate a frame with soft light'); p.press('#question', 'Enter')
        else: ev('void shootFrame()')
        for _ in range(200):
            if held: return
            p.wait_for_timeout(50)
        raise AssertionError('the request was not sent: ' + p.locator('#messages').inner_text()[-200:])

    def answer():
        route, picture = held.pop()
        stream = BytesIO()
        Image.open(BytesIO(base64.b64decode(picture))).convert('RGB').save(stream, format='PNG')
        route.fulfill(content_type='image/png', body=stream.getvalue())

    def broken(name, error):
        """Prints the whole error. MOGUP_TYPED_SHOTS=<folder> gets a picture of the page."""
        print(error, flush=True)
        shots = os.getenv('MOGUP_TYPED_SHOTS')
        if shots: p.screenshot(path=Path(shots) / (name.replace(': ', '-').replace(' ', '-') + '.png'))
        check(name, str(error).split('\n')[0])

    def camera_panel():
        ev("panel = 'camera'; redraw()")
        p.locator('#panel [data-group=cameraPosition] > summary').click()

    def typed(name, chat, show, field, keys, more, text, result, end):
        """Part of a number is typed, the image comes, the rest is typed. Nothing is taken away, and the end applies it."""
        name = ('Chat: ' if chat else 'Panel: ') + name
        try:
            ask(chat); show()
            p.wait_for_timeout(300)
            p.locator(field).click(); p.keyboard.press('ControlOrMeta+a'); p.keyboard.type(keys)
            p.keyboard.press('ArrowLeft')
            answer()
            p.wait_for_function('!!activeTreatment(asked.s) && !shooting')
            p.wait_for_timeout(300)
            p.keyboard.type(more)
            check(name + ': the number, the focus and the cursor stay', ev("s => [document.activeElement.matches(s), document.activeElement.value]", field), [True, text])
            p.keyboard.press('Enter') if end == 'Enter' else p.locator('#question').click()
            p.wait_for_timeout(1500)
            check(name + ': ' + end + ' applies it', ev(result[0]), result[1])
            if not p.locator(field).count():  # The click that left the field closed the menu.
                show(); p.wait_for_timeout(300)
            check(name + ': the field shows it', ev("s => document.querySelector(s).value", field), result[2])
            check(name + ': the image is in Variants', ev('asked.history.some(v => v.shoot)'))
        except Exception as e: broken(name, e)

    side = '#panel [data-side=%s]'
    for chat in (True, False):
        if part not in (None, 'chat' if chat else 'panel'): continue
        typed('Width', chat, lambda: None, side % 'w', '100', '5', '1050', ('asked.s.w', 1050, '1050'), 'Enter')
        typed('Height', chat, lambda: None, side % 'h', '90', '7', '970', ('asked.s.h', 970, '970'), 'leaving')
        if not chat: continue  # The panel applies an angle itself before the image comes, see generation_landing_test.
        typed('Rotation', chat, camera_panel, '#panel [data-angle=angle] input', '31', '2', '321', ('Math.round(asked.s.angle)', -39, '-39°'), 'Enter')
        # The menu is opened with a click: the click also folds the chat, which would cover the menu.
        typed('Tilt in the menu', chat, lambda: p.locator('#context .dock [data-do="popup:camera"]').click(), '#context [data-angle=elev] input', '5', '2', '25', ('Math.round(asked.s.elev)', 25, '25°'), 'leaving')
        typed('The code of a color', chat, lambda: ev("panel = 'bg'; redraw()"), '#panel .hexField', '#1256', '34', '#125346', ('asked.s.ground', '#125346', '#125346'), 'Enter')

    def dragged(name, tiles, order):
        """A tile is in the hand when the image comes. It stays there, and the drop trades the places."""
        try:
            ask(True)
            ev("""name => { asked.show = frames()[1].show = true; run('board'); run(name) }""", 'folio' if name == 'Portfolio' else 'boardView')
            if name == 'Board': p.wait_for_selector('.boardMode[data-ready=all]', state='attached')
            p.wait_for_timeout(800)
            before = ev(order)
            boxes = [p.locator(tiles).nth(i).bounding_box() for i in range(2)]
            (x, y), (to_x, to_y) = [(b['x'] + b['width'] / 2, b['y'] + b['height'] / 2) for b in boxes]
            p.mouse.move(x, y); p.mouse.down(); p.mouse.move((x + to_x) / 2, (y + to_y) / 2, steps=5)
            ev("s => { window.inHand = document.querySelectorAll(s)[0] }", tiles)
            answer()
            p.wait_for_function('!!activeTreatment(asked.s)')
            p.wait_for_timeout(700)
            check(name + ': the tile stays in the hand', ev('inHand.isConnected'))
            p.mouse.move(to_x, to_y, steps=5); p.mouse.up()
            p.wait_for_timeout(1000)
            check(name + ': the drop trades the places', ev(order), before[1::-1] + before[2:])
            check(name + ': then the page is drawn with the image', ev('inHand.isConnected'), False)
        except Exception as e: broken(name, e)

    if part in (None, 'board'):
        dragged('Board', '.boardTile', "(() => { const c = boardContent(project); return c.tiles.map(t => t.type === 'mockup' ? c.frames[t.index].s.name : t.type) })()")
        dragged('Portfolio', '.folioPhoto', "frames().map(f => f.s.name)")

    assert not failed and not errors, '\n' + '\n'.join(failed + errors)
    browser.close()
print('PASS: a finished image takes nothing out of the hand')
