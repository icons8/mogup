"""An image from the chat that comes while the question before closing is open is in its frame after the next start. Local fixture pictures only.

MOGUP_EXIT_ROOT=<folder> checks another copy of the editor.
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

root = Path(os.getenv('MOGUP_EXIT_ROOT') or Path(__file__).resolve().parents[2])


class Static(SimpleHTTPRequestHandler):
    def log_message(self, *args): pass


class LocalHTTP(ThreadingHTTPServer):
    request_queue_size = 128


http = LocalHTTP(('127.0.0.1', 0), partial(Static, directory=str(root)))
Thread(target=http.serve_forever, daemon=True).start()
host = '127.0.0.1:' + str(http.server_port)
jobs, errors, failed = [], [], []


def serve(route):
    req, u = route.request, urlsplit(route.request.url)
    if u.netloc != host: return route.abort()
    name = u.path.lstrip('/') or 'index.html'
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
    images = "projects.filter(v => v.name === 'Mugs').at(-1).frames[0].history.filter(v => v.shoot).length"
    # The main process of the desktop app sends one question and gets the answers. It ends the page at "close", and here
    # the page lives on and could still save, so what it has at that moment is noted: the images, and work not saved yet.
    p.add_init_script("""window.answers = []; window.mogupExit = {listen: h => { window.askExit = h }, answer: v => {
        answers.push(v); if (v === 'close') window.atClose = [%s, dirty || !!writing] }}""" % images)
    p.route('**/*', serve)
    p.on('dialog', lambda d: d.accept())
    p.on('pageerror', lambda e: errors.append(str(e)))
    ev, box = p.evaluate, p.locator('#exitQuestion')
    shown ="!!activeTreatment(projects.filter(v => v.name === 'Mugs').at(-1).frames[0].s)"

    def boot():
        p.goto('http://' + host, wait_until='domcontentloaded')
        p.wait_for_function('window.studioStarted && !!db && connections.some(x => x.imageGeneration)')
        ev('window.studioStarted')
        ev("(() => { const full = paint; paint = (f, c, w, clear, exporting) => full(f, c, w, clear, exporting, true) })()")

    def image():
        route = jobs.pop()
        stream = BytesIO()
        Image.open(BytesIO(base64.b64decode(route.request.post_data_json['guide']))).convert('RGB').save(stream, format='PNG')
        route.fulfill(content_type='image/png', body=stream.getvalue())
        p.wait_for_function("!mogupGeneration.runningFor(cur)")

    def close(want=1):
        assert not ev("answers.includes('close')"), 'closed before the person answered'
        box.get_by_role('button', name='Close Mogup', exact=True).click()
        closed(want)

    def closed(want=1):
        # Half a second later the page is still there and answers "stay", so "close" may not be the last answer.
        p.wait_for_function("answers.includes('close')")
        assert ev('atClose') == [want, False], 'at the close, images and work not saved: %s' % ev('atClose')

    def answered(want): p.wait_for_function('want => answers.at(-1) === want', arg=want)

    def check(name, act, want=1, below=None):
        """A new case, an image asked for in the chat, the question before closing, act, and the next start."""
        try:
            boot(); jobs.clear()
            ev("openTemporaryFrame(freshScene('cup'))")
            assert not ev("keepTemporaryFrame('case', null, 'Mugs')")
            p.wait_for_timeout(800)
            p.fill('#question', 'Generate a frame with soft light'); p.press('#question', 'Enter')
            for _ in range(100):
                if jobs: break
                p.wait_for_timeout(50)
            assert jobs, 'the request was not sent'
            if below: ev(below)
            p.wait_for_function('!dirty && !writing')
            act()
            boot()
            got = ev('[' + images + ', ' + shown + ']')
            assert got == [want, bool(want)], 'after the next start: %s' % got
            print('ok  ', name, flush=True)
        except Exception as e:
            failed.append(name + ': ' + str(e).split('\n')[0]); print('FAIL', failed[-1], flush=True)

    def question():
        ev('void askExit(false)'); answered('shown')
        assert box.locator('p').inner_text() == 'The chat is still answering. Closing Mogup will stop it.'

    def come_and_close(): question(); image(); p.wait_for_timeout(2500); close()
    def close_at_once(): question(); image(); close()
    def come_and_cancel():
        question(); image(); p.wait_for_timeout(2500)
        box.get_by_role('button', name='Cancel', exact=True).click(); answered('stay')
        p.wait_for_function('!!activeTreatment(cur.s)')
        assert not ev("answers.includes('close')"), 'closed after Cancel'
        ev('void askExit(false)'); closed()
        assert not box.is_visible(), 'asked again with nothing to ask about'
    def not_come(): question(); close(want=0)
    def shut_down():
        ev("dlg.showModal()"); image(); ev('void askExit(true)'); answered('saved')

    check('The image comes, then Close', come_and_close)
    check('Close as soon as it has come', close_at_once)
    check('Another window is open under the question', come_and_close, below="modal('Small', '<p>Small</p>')")
    check('Cancel: the image is on the canvas', come_and_cancel)
    check('Close before the image has come', not_come, want=0)
    check('The computer shuts down', shut_down)
    assert not failed and not errors, '\n' + '\n'.join(failed + errors)
    browser.close()
print('PASS: closing Mogup keeps the image from the chat')
