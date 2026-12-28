"""The history of generations: a click returns the frame of that moment. Local fixture pictures only.

MOGUP_HISTORY_PROOF=<folder> also saves screenshots and a video of one click.
"""
import base64, json, os
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from io import BytesIO
from pathlib import Path
from threading import Thread
from time import time
from urllib.parse import urlsplit
from zipfile import ZipFile
from PIL import Image, ImageChops
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[2]
out = Path(os.environ['MOGUP_HISTORY_PROOF']) if os.getenv('MOGUP_HISTORY_PROOF') else None
if out: out.mkdir(parents=True, exist_ok=True)


class Static(SimpleHTTPRequestHandler):
    def log_message(self, *args): pass


class LocalHTTP(ThreadingHTTPServer):
    request_queue_size = 128


http = LocalHTTP(('127.0.0.1', 0), partial(Static, directory=str(root)))
Thread(target=http.serve_forever, daemon=True).start()
host = '127.0.0.1:' + str(http.server_port)
calls, held, errors, started = [], [], [], time()
answer = {'kind': 'frame', 'tint': '#ffffff'}


def picture(payload):
    """The guide in another light keeps every outline; a plain field does not."""
    guide = Image.open(BytesIO(base64.b64decode(payload['images'][0]))).convert('RGB')
    if answer['kind'] == 'other': guide = Image.new('RGB', guide.size, answer['tint'])
    elif payload['mode'] == 'background': guide = Image.linear_gradient('L').resize(guide.size).convert('RGB')
    stream = BytesIO()
    ImageChops.multiply(guide, Image.new('RGB', guide.size, answer['tint'])).save(stream, format='PNG')
    return stream.getvalue()


def serve(route):
    req, u = route.request, urlsplit(route.request.url)
    if u.netloc != host: return route.abort()
    name = u.path.lstrip('/') or 'index.html'
    if name == 'agent':
        return route.fulfill(json={'codex': 'ready', 'providers': [
            {'id': 'codex', 'name': 'Codex', 'models': ['gpt-6.2-sol', 'gpt-6-luna'], 'imageGeneration': True}]})
    if name == 'shoot/plan': return route.fulfill(json={'direction': 'Studio', 'imagePrompt': 'Studio'})
    if name == 'shoot':
        calls.append(req.post_data_json)
        body = picture(calls[-1])
        if answer.get('hold'): return held.append((route, body))
        return route.fulfill(content_type='image/png', body=body)
    if req.method != 'GET' or not (root / name).is_file(): return route.fulfill(status=404)
    return route.continue_()


with sync_playwright() as pw:
    browser = pw.chromium.launch(channel='chrome', args=['--disable-background-networking', '--disable-sync',
        *os.getenv('MOGUP_TEST_GL', '--use-angle=metal --enable-gpu').split()])
    video = dict(record_video_dir=str(out), record_video_size={'width': 1280, 'height': 760}) if out else {}
    context = browser.new_context(viewport={'width': 1280, 'height': 760}, accept_downloads=True, **video)
    p = context.new_page()
    p.set_default_timeout(90000)
    p.route('**/*', serve)
    p.on('pageerror', lambda e: errors.append(str(e)))
    ev = p.evaluate

    def click(action): p.locator('[data-do="' + action + '"]:visible').last.click()

    def shot(name):
        if out: p.wait_for_timeout(500); p.screenshot(path=str(out / (name + '.png')))

    def step(text): print('%5.1f' % (time() - started), text, flush=True)

    def scene(): return ev('JSON.stringify(cur.s)')

    def saved(): p.wait_for_function('!dirty && !writing && !failure && !cur.rendering')

    def generate():
        before = ev('cur.history.length')
        ev('void shootFrame()')
        try: p.wait_for_function('n => cur.history.length > n && !cur.rendering', arg=before)
        except Exception: raise AssertionError([ev('[cur.rendering, document.querySelector("#toast").textContent]'), len(calls), errors])

    # Everything a person sees in the scene, without the switch itself.
    fields = """s => JSON.stringify([...cameraKeys, 'direction', 'power', 'softness', 'ground', 'w', 'h', 'items', 'mode', 'bg', 'blur']
        .map(k => [k, s[k]]))"""

    def same_scene(i):
        now, then = ev('(' + fields + ')(cur.s)'), ev('(' + fields + ')(cur.history[' + str(i) + '].shoot.source)')
        assert now == then, (now, then)

    def exported(*frames):
        """Download through the real dialog and return the pictures."""
        ev('exportShot()')
        if frames: p.locator('[data-export=all]').click()
        with p.expect_download() as event: p.locator('[data-export=start]').click()
        path = event.value.path()
        if frames:
            with ZipFile(path) as z: result = [Image.open(BytesIO(z.read(n))).convert('RGB') for n in sorted(z.namelist())]
        else: result = Image.open(path).convert('RGB')
        ev('dlg.close()')
        return result

    def tone(image):
        """Red minus blue of the picture: every fixture picture has its own tint."""
        r, g, b = image.resize((1, 1), Image.BOX).getpixel((0, 0))
        return r - b

    p.goto('http://' + host, wait_until='domcontentloaded', timeout=90000)
    p.wait_for_function('window.studioStarted && connections.some(x => x.imageGeneration)', timeout=90000)
    # This test is about the state of the scene, so the draft quality of a drag is enough.
    if not out: ev("(() => { const full = paint; paint = (f, c, w, clear, exporting) => full(f, c, w, clear, exporting, true) })()")
    ev("createFromPrompt('Mug',['cup'])")
    p.wait_for_function("page==='editor' && cur?.s?.items?.length")
    assert not ev("keepTemporaryFrame('case', null, 'History')")
    ev("modelIndex=connections.findIndex(c=>c.provider==='codex'); writerId=connections[modelIndex].model")
    assert not p.locator('.takeView').count(), 'no generations, no switch'

    # Three generations with their own camera, light, format, material and settings.
    step('Three generations')
    moments = [
        dict(angle=-25, elev=8, direction=20, power=90, w=800, h=600, ground='#d9c7b0', color='#b4532a', idea='Warm morning', tint='#ffd9a0'),
        dict(angle=30, elev=35, direction=140, power=130, w=600, h=750, ground='#c3d3de', color='#2a5bb4', idea='Cold noon', tint='#a9c8ff'),
        dict(angle=5, elev=18, direction=300, power=70, w=800, h=450, ground='#c9d8c0', color='#3c7a4a', idea='Green shade', tint='#ffb9b0'),
    ]
    for n, m in enumerate(moments):
        answer['tint'] = m['tint']
        ev("""([m, n]) => { change(s => { for (const k of ['angle','elev','direction','power','w','h','ground']) s[k] = m[k]
            s.items[0].color = m.color }); cur.idea = m.idea; cur.photoStyle = n; cur.takeCount = 1; cur.shootMode = 'frame' }""", [m, n])
        generate()
        assert ev('showsGeneration(cur.s) && !cur.history.at(-1).shoot.review'), n
    assert p.locator('#takeStrip').is_visible(), 'the menu stays open and new pictures appear in it'
    labels = p.locator('#takeStrip .takeStripList button span').all_inner_texts()
    assert labels[0].endswith('3') and labels[-1].endswith('1'), labels
    first, second, third = [i for i in range(ev('cur.history.length')) if ev('i => !!cur.history[i].shoot', i)]

    # The scene moves on. One click on any of them returns all of it, in this frame, with one undo.
    step('One click')
    name = ev("(() => { change(s => { s.angle=70; s.elev=3; s.power=40; s.ground='#ffffff'; s.items[0].color='#111111'; s.name='Hero shot' }); return cur.s.name })()")
    ev("cur.idea='What I type now'; cur.photoStyle=4; cur.takeCount=2; cur.shootMode='background'; redraw()")
    before, frames_before = scene(), ev('frames().length')
    assert ev('!showsGeneration(cur.s)'), 'an edit of the scene leaves 3D on the canvas'
    shot('01-open-menu-before-click')
    for i, m, n in [(first, moments[0], 0), (third, moments[2], 2), (second, moments[1], 1)]:
        undo = ev('cur.undo.length')
        click('galleryTake:' + str(i))
        same_scene(i)
        assert ev('showsGeneration(cur.s) && cur.s.treatment.id') == ev('i => cur.history[i].s.treatment.id', i)
        assert ev('[cur.idea, cur.photoStyle, cur.takeCount, cur.shootMode, cur.s.w, cur.s.h, cur.s.name]') == \
            [m['idea'], n, 1, 'frame', m['w'], m['h'], name]
        assert ev('cur.undo.length') == undo + 1 and ev('frames().length') == frames_before
        assert p.locator('#takeStrip').is_visible() and not p.locator('#takeDecision').count()
        assert ev("document.activeElement.dataset.do") == 'galleryTake:' + str(i)
        assert p.locator('.takeStripList button.on').get_attribute('data-do') == 'galleryTake:' + str(i)
        if i == first: shot('02-after-click')
    click('galleryTake:' + str(second))
    assert ev('cur.undo.length') == undo + 1, 'a second click on the same picture adds no undo step'
    p.keyboard.press('ArrowUp')
    same_scene(third)
    p.keyboard.press('ArrowDown')
    same_scene(second)

    step('Undo and redo')
    for _ in range(5): click('undo')
    assert scene() == before and ev('[cur.idea, cur.photoStyle, cur.takeCount, cur.shootMode]') == ['What I type now', 4, 2, 'background']
    shot('05-after-undo')
    click('redo')
    same_scene(first)
    assert ev('showsGeneration(cur.s) && cur.idea') == 'Warm morning'

    # The switch changes only what the canvas shows, and the export follows it.
    step('Switch and export')
    buttons = p.locator('.takeView button')
    assert buttons.all_inner_texts() == ['3D', 'Generation']
    kept, undo = ev('(' + fields + ')(cur.s)'), ev('cur.undo.length')
    shot('04-generation')
    generated = exported()
    click('takeView:scene')
    assert ev('!showsGeneration(cur.s) && !activeTreatment(cur.s)') and buttons.first.get_attribute('aria-pressed') == 'true'
    shot('03-3d')
    three_d = exported()
    assert tone(generated) - tone(three_d) > 25, (tone(generated), tone(three_d))
    assert generated.size == three_d.size == (800, 600)
    assert kept == ev('(' + fields + ')(cur.s)') and ev('cur.undo.length') == undo
    click('takeView:picture')
    assert ev('showsGeneration(cur.s) && cur.s.treatment.id') == ev('i => cur.history[i].s.treatment.id', first)
    # An edit in 3D keeps 3D; the picture stays in the menu.
    click('takeView:scene')
    ev('change(s => { s.power = 55 })')
    assert ev('!showsGeneration(cur.s)') and p.locator('.takeStripList button').count() == 3
    click('undo')
    assert ev('!showsGeneration(cur.s)')

    # A duplicate has its own switch, and the series takes each frame as it is on its canvas.
    step('Series')
    ev("run('copy')")
    p.wait_for_function("page==='editor' && frames().length===2")
    assert ev('cur.history.filter(v => v.shoot).length') == 3
    click('takeView:picture')
    assert ev('frames().map(f => showsGeneration(f.s))') == [False, True]
    series = exported('all')
    assert len(series) == 2 and tone(series[1]) - tone(series[0]) > 25, [tone(x) for x in series]
    grid = ev("""async () => Promise.all(frames().map(async f => { const i = new Image(); i.src = thumb(f.s); await i.decode()
        const c = surface(1, 1); c.drawImage(i, 0, 0, 1, 1); const d = c.getImageData(0, 0, 1, 1).data; return d[0] - d[2] }))""")
    assert grid[1] - grid[0] > 25, grid

    # A picture that did not keep the view: marked, not put on the canvas by itself, applied by a click.
    step('Check frame')
    if not p.locator('#takeStrip').is_visible(): click('shootOpen')
    answer.update(kind='other', tint='#ddcc44')
    unchanged = scene()
    generate()
    review = ev('cur.history.length - 1')
    assert scene() == unchanged and ev('cur.history.at(-1).shoot.review')
    tile = p.locator('[data-do="galleryTake:' + str(review) + '"]')
    assert tile.locator('small').inner_text() and p.locator('.takeStripList button small').count() == 1
    tile.click()
    assert ev('showsGeneration(cur.s)') and tile.locator('small').count() == 1
    same_scene(review)
    shot('06-not-checked')

    # Only a background: the backdrop comes back with the camera and the objects of that moment.
    step('Background')
    answer.update(kind='frame', tint='#88ffcc')
    ev("change(s => { s.angle = -50 }); cur.shootMode = 'background'; cur.idea = 'Soft wall'")
    generate()
    plate = ev('cur.history.length - 1')
    assert ev("cur.s.mode === 'generate' && showsGeneration(cur.s)")
    ev("change(s => { s.angle = 15; s.items[0].color = '#ff00ff' })")
    click('takeView:scene')
    assert ev("cur.s.mode === 'studio' && !showsGeneration(cur.s) && cur.s.items[0].color") == '#ff00ff'
    click('takeView:picture')
    assert ev("cur.s.mode === 'generate' && cur.s.bg === cur.history[" + str(plate) + "].s.bg && cur.s.angle") == 15
    click('galleryTake:' + str(plate))
    assert ev("cur.s.angle === -50 && cur.s.mode === 'generate' && cur.shootMode") == 'background'

    # An old picture has no scene saved: only the picture is shown, the camera is not invented.
    step('Old picture, deleted photo and model')
    ev("i => { delete cur.history[i].shoot.source; delete cur.history[i].shoot.settings; delete cur.history[i].shoot.refIds }", first)
    camera = ev('JSON.stringify(cameraKeys.map(k => cur.s[k]))')
    click('galleryTake:' + str(first))
    assert ev('JSON.stringify(cameraKeys.map(k => cur.s[k]))') == camera and ev('showsGeneration(cur.s)')
    assert 'picture' in p.locator('#toast:not(.leaving)').inner_text()
    ev("""i => { const v = cur.history[i]; v.shoot.settings.writer = 'gone'; v.shoot.settings.photoStyle = 'deleted'
        v.shoot.refs = ['a.png']; v.shoot.refIds = ['deleted'] }""", second)
    click('galleryTake:' + str(second))
    same_scene(second)
    assert ev('cur.idea') == 'Cold noon' and ev('connections.some(c => c.model === writerId)')
    # An object that is no longer in the library must not break the rest.
    ev("i => { cur.history[i].s.items.push({...copy(cur.history[i].s.items[0]), kind:'deletedModel'}) }", third)
    click('galleryTake:' + str(third))
    p.wait_for_timeout(300)
    assert ev('cur.s.w') == 800 and not errors, errors
    ev("i => { cur.history[i].s.items.pop() }", third)
    click('galleryTake:' + str(second))

    # A click while another picture is being made: the job goes on, its picture goes into the frame and Undo brings the choice back.
    step('During a generation')
    answer.update(tint='#ff9090', hold=True)
    ev("change(s => { s.power = 61 }); cur.shootMode = 'frame'; void shootFrame()")
    p.wait_for_function('!!cur.rendering')
    for _ in range(200):
        if held: break
        p.wait_for_timeout(50)
    click('galleryTake:' + str(review))
    chosen, count = scene(), ev('cur.history.length')
    assert ev('!!cur.rendering')
    route, body = held.pop()
    route.fulfill(content_type='image/png', body=body)
    p.wait_for_function('n => cur.history.length === n + 1 && !cur.rendering', arg=count)
    p.wait_for_function('!shooting')
    assert scene() != chosen and ev('showsGeneration(cur.s) && !!cur.history[cur.picked].shoot') and p.locator('#takeStrip').is_visible()
    click('undo')
    assert scene() == chosen
    answer.pop('hold')

    # Every picture and every setting survives a restart.
    step('Restart')
    ev("run('frame:1')")
    pictures = ev('frames().map(f => f.history.filter(v => v.shoot).length)')
    state = ev('JSON.stringify([frames().map(f => f.s), frames().map(f => f.history.map(v => [v.s, v.shoot, v.idea]))])')
    markup = "document.querySelectorAll('.takeStripList button').length"
    saved()
    p.reload(wait_until='domcontentloaded')
    p.wait_for_function('window.studioStarted', timeout=90000)
    ev("project = [...projects, temporary].find(v => v?.frames?.some(f => f.history.some(h => h.shoot))); selectFrame(project.frames[1])")
    assert ev('JSON.stringify([frames().map(f => f.s), frames().map(f => f.history.map(v => [v.s, v.shoot, v.idea]))])') == state
    assert ev('frames().every(f => f.history.every(v => !v.s.treatment || uploads.has(v.s.treatment.id)))')
    click('shootOpen')
    assert ev(markup) == pictures[1]
    click('galleryTake:' + str(second))
    same_scene(second)
    click('takeView:scene')
    ev("run('frame:0')")
    ev("run('frame:1')")
    assert ev('!showsGeneration(cur.s)'), 'each frame remembers its own view'

    # A long history scrolls, draws its tiles as they appear and keeps its place after a click.
    step('Forty generations')
    click('shootOpen')
    ev("i => { for (let n = 0; n < 34; n++) cur.history.push(copy(cur.history[i])); context() }", second)
    listing = p.locator('.takeStripList')
    p.wait_for_function("document.querySelectorAll('.takeStripList img[src]').length > 1")
    drawn = ev("document.querySelectorAll('.takeStripList img[src]').length")
    assert drawn < 25, drawn
    scroller = "[...document.querySelectorAll('#takeStrip, .takeStripList')].find(n => n.scrollHeight > n.clientHeight + 4)"
    ev('(' + scroller + ').scrollTop = 900')
    p.wait_for_timeout(300)
    top = ev('(' + scroller + ').scrollTop')
    visible = ev("""(() => { const r = document.querySelector('#takeStrip').getBoundingClientRect()
        return [...document.querySelectorAll('.takeStripList button')].find(b => b.getBoundingClientRect().top > r.top + 20).dataset.do })()""")
    p.locator('[data-do="' + visible + '"]').click()
    assert abs(ev('(' + scroller + ').scrollTop') - top) < 60
    shot('07-long-list')
    assert not errors, errors
    context.close()
    browser.close()
    print('PASS · history of generations: camera, light, format, settings, switch, export, undo, restart')
http.shutdown()
