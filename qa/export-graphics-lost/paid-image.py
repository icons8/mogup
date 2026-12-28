"""A generated image that is already paid for stays in the frame's history when the graphics
card stops. Throwaway browser, fixture pictures only, no provider is called.
paid-image.py [folder of another copy] [--browser path] [--shots folder]"""
import base64, json, sys
from argparse import ArgumentParser
from io import BytesIO
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.parse import urlsplit
from PIL import Image, ImageChops, ImageDraw
from playwright.sync_api import sync_playwright

args = ArgumentParser()
args.add_argument('root', nargs='?', default=Path(__file__).resolve().parents[2])
args.add_argument('--browser')
args.add_argument('--shots')
args = args.parse_args()
root, host = Path(args.root).resolve(), '127.0.0.1:49172'
TINT, ADVICE = (255, 214, 160), 'check the logo and the text'
calls, held, errors, failed = [], [], [], []
hold = {'on': False, 'other': False, 'word': False}
LOSE = "render.canvas.getContext('webgl2').getExtension('WEBGL_lose_context').loseContext()"
# The colour in the corner of a stored picture, and its size.
KEPT = """v => { const i = uploads.get(v.s.treatment.id), c = surface(i.width, i.height); c.drawImage(i, 0, 0)
  return [i.width, i.height, ...c.getImageData(3, 3, 1, 1).data] }"""


def serve(route):
    req, u = route.request, urlsplit(route.request.url)
    name = u.path.lstrip('/') or 'index.html'
    if u.netloc != host: return route.abort()
    if name == 'agent': return route.fulfill(json={'codex': 'ready', 'providers': [
        {'id': 'codex', 'name': 'Codex', 'models': ['gpt-6.2-sol', 'gpt-6-luna'], 'imageGeneration': True}]})
    if name == 'shoot/plan': return route.fulfill(json={'direction': 'Studio', 'imagePrompt': 'Studio'})
    if name in ('shoot', 'shoot/scoped'):
        calls.append(name)
        body = req.post_data_json
        guide = Image.open(BytesIO(base64.b64decode(body['guide'] if 'guide' in body else body['images'][0]))).convert('RGB')
        if hold['word']:
            w, h = guide.size
            ImageDraw.Draw(guide).text((w / 2, h * .62), 'NOVA', fill='black', font_size=w // 14, anchor='mm')
        if hold['other']: guide = Image.new('RGB', guide.size, 'white')
        stream = BytesIO()
        ImageChops.multiply(guide, Image.new('RGB', guide.size, TINT)).save(stream, 'PNG')
        answer = lambda: route.fulfill(content_type='image/png', body=stream.getvalue())
        return held.append(answer) if hold['on'] else answer()
    if req.method != 'GET' or not (root / name).is_file(): return route.fulfill(status=404)
    return route.fulfill(path=root / name)


def launch(pw, folder):
    context = pw.chromium.launch_persistent_context(folder, headless=True, viewport={'width': 1250, 'height': 820},
        **({'executable_path': args.browser} if args.browser else {'channel': 'chrome'}))
    context.route('**/*', serve)
    return context


def page(context):
    p = context.new_page()
    p.set_default_timeout(15000)
    p.on('dialog', lambda d: d.accept())
    p.on('pageerror', lambda e: errors.append(str(e)))
    p.goto('http://' + host, wait_until='domcontentloaded')
    p.evaluate('window.studioStarted')  # a promise: evaluate waits for the start, a condition with && does not
    p.wait_for_function('connections.some(x => x.imageGeneration)')
    return p


def mug(context):
    p = page(context)
    p.evaluate("createFromPrompt('Mug',['cup'])")
    p.wait_for_function("page==='editor' && cur?.s?.items?.length")
    p.evaluate("modelIndex=connections.findIndex(c=>c.provider==='codex'); writerId=connections[modelIndex].model")
    return p


def generate(p, way, during=None):
    """Ask in the chat or press Generate. during() runs when the answer is ready to be sent."""
    calls.clear(); held.clear(); hold['on'] = bool(during)
    before = p.evaluate('JSON.stringify(cur.s)')
    if way == 'chat':
        p.fill('#question', 'Generate a frame in the studio, keep the logo'); p.click('#send')
    else:
        p.evaluate("cur.idea='Morning light';cur.shootMode='frame';cur.takeCount=1;void shootFrame()")
    if during:
        for _ in range(200):
            if held: break
            p.wait_for_timeout(50)
        during(); held.pop()(); hold['on'] = False
    p.wait_for_function("way => way==='chat' ? thread().at(-1)?.role==='assistant' && !thread().at(-1).waiting : !shooting && !cur.rendering", arg=way)
    # A second request, if anything started one, would show up here.
    p.wait_for_timeout(900)
    return {'text': p.evaluate("way => way==='chat' ? thread().at(-1).text : document.querySelector('#toast').textContent", way),
        'history': p.evaluate('cur.history.filter(v=>v.shoot).map(v=>v.shoot.review)'), 'same frame': p.evaluate('JSON.stringify(cur.s)') == before,
        'requests': sum(c != 'shoot/plan' for c in calls), 'stopped': p.evaluate('render.unavailable()')}


def check(name, r, good):
    print('ok  ' if good else 'FAIL', name, json.dumps(r), flush=True)
    if not good: failed.append(name)


def kept(p, r):
    if r['history'] != [True] or not r['same frame'] or r['requests'] != 1 or ADVICE not in r['text']: return False
    r['picture'] = p.evaluate('(' + KEPT + ')(cur.history.at(-1))')
    # The provider's own tint, not a blank or black picture.
    return r['picture'][2] > r['picture'][4] + 40


with sync_playwright() as pw, TemporaryDirectory() as folder:
    context = launch(pw, folder)
    for way in ('chat', 'panel'):
        p = mug(context); r = generate(p, way)
        check(way + ', no loss: applied', r, r['history'] == [False] and not r['same frame'])
        p.close()
        p = mug(context); hold['other'] = True; r = generate(p, way); hold['other'] = False
        check(way + ', another view', r, r['same frame'] and r['history'] == [True] and r['requests'] == 1 and 'check the angle' in r['text'] and 'FRAMING' not in r['text'])
        p.close()
        p = mug(context); r = generate(p, way, lambda: p.evaluate(LOSE))
        check(way + ', stopped before the answer', r, kept(p, r))
        p.close()
        p = mug(context)
        p.evaluate("() => { const f = matchesFraming; matchesFraming = (...a) => { const r = f(...a); %s; return r } }" % LOSE)
        r = generate(p, way)
        check(way + ', stopped after the frame matched', r, kept(p, r))
        p.close()
    for logo in (True, False):
        p = mug(context)
        if not logo: p.evaluate('change(s=>{const o=s.items[0];for(const k of layerKeys(o))delete o[k]})')
        marked = p.evaluate('layerKeys(cur.s.items[0]).length')
        hold['word'] = True; r = generate(p, 'chat'); hold['word'] = False
        check('chat, a strange word on a mug ' + ('with' if logo else 'without') + ' a logo', r,
            bool(marked) == logo and not r['same frame'] and r['history'] == [False] and r['requests'] == 1 and
            ('Your logo is in place, check' if logo else 'Check the product') + ' for marks that are not yours' in r['text'])
        if args.shots: p.evaluate('showTake(cur.history.length-1)'); p.wait_for_timeout(1500); p.screenshot(path=Path(args.shots) / f'chat-{"logo" if logo else "blank"}.png')
        p.close()
    p = mug(context); r = generate(p, 'chat', lambda: p.evaluate('change(s=>{s.angle=(s.angle||0)+5})'))
    check('chat, changed frame', r, r['history'] == [])
    context.close()

    # The real thing: this browser's own graphics process dies, and the canvases with the guide are emptied.
    for way in ('panel', 'chat'):
        context = launch(pw, folder); p = mug(context); cdp = context.new_cdp_session(p)
        cdp = context.browser.new_browser_cdp_session() if context.browser else cdp

        def crash():
            try: cdp.send('Browser.crashGpuProcess', {})
            except Exception as error: print('crash:', str(error)[:100])
        r = generate(p, way, crash)
        check(way + ', graphics process crashed', r, kept(p, r))
        if way == 'chat' and r['history'] == [True]:
            # Save and close as a person does, then open the project in a new browser.
            p.evaluate("cur.testId='paid'")
            p.locator('[data-do=saveInfo]:visible').first.click(); p.click('#frameSaveDraft')
            p.wait_for_function('!temporary && !!db && !dirty && !writing && !failure')
            context.close(); context = launch(pw, folder); p = page(context)
            p.evaluate("run('project:'+projects.findIndex(x=>x.frames.some(f=>f.testId==='paid')))")
            p.wait_for_function("page==='editor' && cur.testId==='paid'")
            again = {'review': p.evaluate('cur.history.at(-1).shoot.review'), 'picture': p.evaluate('(' + KEPT + ')(cur.history.at(-1))'),
                'applied': p.evaluate('!!cur.s.treatment')}
            check('saved and opened again', again, again == {'review': True, 'picture': r['picture'], 'applied': False})
        context.close()
check('page errors', errors, not errors)
print('FAILED: ' + ', '.join(failed) if failed else 'PASS')
sys.exit(bool(failed))
