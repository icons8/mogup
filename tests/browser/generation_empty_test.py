"""Generation with nothing written: a ready request goes to the server and stays out of sight. Local fixture pictures only."""
import base64, os
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from io import BytesIO
from pathlib import Path
from threading import Thread
from urllib.parse import urlsplit
from PIL import Image
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[2]


class Static(SimpleHTTPRequestHandler):
    def log_message(self, *args): pass


class LocalHTTP(ThreadingHTTPServer):
    request_queue_size = 128


http = LocalHTTP(('127.0.0.1', 0), partial(Static, directory=str(root)))
Thread(target=http.serve_forever, daemon=True).start()
host = '127.0.0.1:' + str(http.server_port)
plans, calls, errors, fail = [], [], [], []
frame = 'Keep the same product, artwork, camera angle and composition. Only make it look better and more realistic, like a professional product photograph.'
background = 'A clean, realistic studio background that suits the product, its colors and materials. Leave the product itself untouched.'


def serve(route):
    req, u = route.request, urlsplit(route.request.url)
    if u.netloc != host: return route.abort()
    name = u.path.lstrip('/') or 'index.html'
    if name == 'agent':
        return route.fulfill(json={'codex': 'ready', 'providers': [
            {'id': 'codex', 'name': 'Codex', 'models': ['gpt-6.2-sol', 'gpt-6-luna'], 'imageGeneration': True}]})
    if name == 'shoot/plan':
        plans.append(req.post_data_json)
        return route.fulfill(json={'direction': 'Studio', 'imagePrompt': 'Request: ' + plans[-1]['idea']})
    if name == 'shoot':
        calls.append(req.post_data_json)
        if fail: return route.fulfill(status=502, json={'error': fail.pop()})
        picture = Image.open(BytesIO(base64.b64decode(calls[-1]['images'][0]))).convert('RGB')
        stream = BytesIO()
        picture.save(stream, format='PNG')
        return route.fulfill(content_type='image/png', body=stream.getvalue())
    if req.method != 'GET' or not (root / name).is_file(): return route.fulfill(status=404)
    return route.continue_()


with sync_playwright() as pw:
    browser = pw.chromium.launch(channel='chrome', args=['--disable-background-networking', '--disable-sync',
        *os.getenv('MOGUP_TEST_GL', '--use-angle=metal --enable-gpu').split()])
    p = browser.new_page(viewport={'width': 1280, 'height': 760})
    p.set_default_timeout(60000)
    p.route('**/*', serve)
    p.on('pageerror', lambda e: errors.append(str(e)))
    ev = p.evaluate
    button = p.locator('#panel [data-do=shootNow]')

    def saved(): p.wait_for_function('!dirty && !writing && !failure && !cur.rendering')

    def generate(mode, idea='', setup='', works=True):
        """Press the real button with these settings and return what reached the server."""
        ev("([mode, idea]) => { cur.shootMode = mode; cur.idea = idea; cur.photoStyle = -1; cur.skipRefs = (project.refs || []).map(r => r.id) }", [mode, idea])
        if setup: ev(setup)
        ev("panel = 'shoot'; redraw()")
        assert button.is_enabled(), (mode, idea, 'the button is locked')
        before = ev('cur.history.length')
        button.click()
        p.wait_for_function('n => !cur.rendering && ' + ('cur.history.length > n' if works else 'shootNotices.get(cur)?.error'), arg=before)
        assert plans[-1]['idea'] == calls[-1]['idea'] and calls[-1]['mode'] == mode
        return calls[-1]['idea']

    def unseen():
        """Neither the page nor the stored project has the ready request."""
        stored = ev('JSON.stringify(cur.history) + JSON.stringify(cur.s) + cur.idea')
        for text in (frame, background):
            assert text not in stored and text not in ev('document.documentElement.outerHTML')

    p.goto('http://' + host, wait_until='domcontentloaded')
    p.wait_for_function('window.studioStarted && connections.some(x => x.imageGeneration)')
    ev("(() => { const full = paint; paint = (f, c, w, clear, exporting) => full(f, c, w, clear, exporting, true) })()")
    ev("createFromPrompt('Mug',['cup'])")
    p.wait_for_function("page==='editor' && cur?.s?.items?.length")
    assert not ev("keepTemporaryFrame('case', null, 'Empty')")
    ev("modelIndex=connections.findIndex(c=>c.provider==='codex'); writerId=connections[modelIndex].model")

    for mode, text in (('frame', frame), ('background', background)):
        assert generate(mode) == text
        assert generate(mode, '  \n') == text, 'spaces are not a request'
        fail.append('Test error')
        assert generate(mode, works=False) == text
        assert generate(mode) == text, 'and again after an error'
        unseen()
        last = ev('cur.history.length - 1')
        ev("run('history'); run('version:%d')" % last)
        assert p.locator('#versionPreview').inner_text()
        unseen()
        ev('dlg.close()')
        ev("run('galleryTake:%d')" % last)
        ev("panel = 'shoot'; redraw()")
        assert p.locator('#idea').input_value() == ''
        unseen()

    # Typing and erasing leaves the button on; a model without images still locks it.
    p.fill('#idea', 'x')
    p.fill('#idea', '')
    assert button.is_enabled()
    ev('connections[modelIndex].imageGeneration = false')
    p.fill('#idea', 'x')
    p.fill('#idea', '')
    assert button.is_disabled()
    ev('connections[modelIndex].imageGeneration = true')

    # Own words, a style and photos are sent as before.
    assert generate('frame', ' On wet stone ') == 'On wet stone'
    assert ev('cur.history.at(-1).idea === "On wet stone" && cur.history.at(-1).shoot.direction === "Request: On wet stone"')
    assert generate('background', 'On wet stone') == 'On wet stone'
    style = 'cur.photoStyle = 1'
    description = ev('photoStyles[1].description')
    assert generate('frame', setup=style) == ''
    assert generate('background', setup=style) == (description or 'Product photography in the style of the chosen photos.')
    assert generate('background', 'On wet stone', style) == ' '.join(filter(None, ['On wet stone', description]))
    ev("""() => { const c = document.createElement('canvas'); c.width = c.height = 64; c.getContext('2d').fillRect(0, 0, 64, 64)
        project.refs = [{id: 'photo', name: 'photo.jpg', jpeg: c.toDataURL('image/jpeg').split(',')[1]}] }""")
    photo = 'cur.skipRefs = []'
    assert generate('frame', setup=photo) == '' and len(calls[-1]['images']) == 2
    assert generate('background', setup=photo) == 'Product photography in the style of the chosen photos.'

    ev("cur.idea = ''; markDirty()")
    saved()
    takes = ev('cur.history.length')
    p.reload(wait_until='domcontentloaded')
    p.wait_for_function('window.studioStarted')
    ev("run('project:' + projects.findIndex(x => x.frames.some(f => f.history.some(v => v.shoot))))")
    ev("run('frame:' + frames().findIndex(f => f.history.some(v => v.shoot)))")
    p.wait_for_function("page==='editor' && cur?.history?.length === " + str(takes))
    unseen()
    for i in ev('cur.history.map((v, i) => v.shoot && !v.idea ? i : -1).filter(i => i >= 0)'):
        ev("i => run('galleryTake:' + i)", i)
        ev("panel = 'shoot'; redraw()")
        assert p.locator('#idea').input_value() == ''
        unseen()
    assert not errors, errors
    browser.close()
    print('PASS · empty request: both modes, nothing shown or stored, own words, style and photos as before')
http.shutdown()
