"""Things the chat agent builds from a request, each with the slider that opens it.

  python3 qa/sketches-chat.py OUT            the answers of the model are stubbed, no account is used
  python3 qa/sketches-chat.py OUT --live     the ChatGPT account of this computer answers, two messages per request
  python3 qa/sketches-chat.py OUT mailer jar only these requests

For each request OUT gets NAME-chat.png (the window with the answer), NAME.png (the thing and its panel), NAME-2.png (the
same after a second message moved it) and NAME.json (the request, the draft, and what was checked). The exit code is 1 when a check failed."""
import json, os, subprocess, sys, tempfile
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
SERVE = "import {studioServer} from './server.mjs';const s=studioServer({});s.listen(0,'127.0.0.1',()=>console.log(s.address().port));process.stdin.resume().on('end',()=>process.exit(0))"


def thing(name, shape, size=None, **more):
    return {'name': name, 'source': '', 'ref': name, 'measured': 'Dimensions from the request', 'estimated': 'Paper thickness and corners',
            'shape': shape, **({'size': size} if size else {}), **more}


def block(at, size, **more):
    return {'form': 'box', 'at': at, 'size': size, **more}


# name: the request, the draft a model should answer with, the second message, the change it asks for.
CASES = {
    'mailer': ('Make a mailer box 200 × 150 × 60 mm, half open', thing('Mailer box', 'box', [200, 150, 60], style='mailer', seam=3, color='#d8a55f', start='partly'), 'Open it fully', {'fold': 180}),
    'lid': ('Make a gift box with a lid 180 × 180 × 90 mm', thing('Gift box', 'box', [180, 180, 90], style='lid', seam=3, color='#c8553d'), 'Open the box', {'fold': 180}),
    'drawer': ('Make a slide-out box 140 × 90 × 40 mm, slightly open', thing('Drawer box', 'box', [140, 90, 40], style='drawer', seam=2, color='#2f5d50', start=35), 'Slide it all the way out', {'fold': 100}),
    'sleeve': ('Make a box with a sleeve 160 × 70 × 45 mm', thing('Sleeve box', 'box', [160, 70, 45], style='sleeve', seam=2, color='#e5b8c0'), 'Open it halfway', {'fold': 50}),
    'tuck': ('Make a carton 60 × 40 × 160 mm with an open flap', thing('Carton', 'box', [60, 160, 40], style='tuck', seam=2, color='#f2d16b', start='open'), 'Close it', {'fold': 0}),
    'folder': ('Make a folder 240 × 320 mm without pockets, closed', thing('Paper folder', 'folder', [240, 320, .8], spine=5, color='#35507a', start='closed'), 'Open it a little', {'fold': 70}),
    'pockets': ('Make a folder 220 × 310 mm with pockets', thing('Pocket folder', 'folder', [220, 310, .8], spine=5, pocket=90, open=True, color='#ff7a3d'), 'Open it flat', {'fold': 180}),
    'envelope': ('I need an envelope 162 × 114 mm with the letter half out', thing('C6 envelope', 'card', [162, 114, .9], style='envelope', color='#7fa7d9', start={'pull': 50}), 'Close the envelope', {'fold': 0}),
    'booklet': ('A square brochure 210 × 210 mm, partly open', thing('Square brochure', 'book', [210, 210, 2], binding='staple', color='#e36b4f', start='partly'), 'Close it', {'fold': 0}),
    'book': ('Make a hardcover book 130 × 200 × 24 mm, open it a little', thing('Hardcover book', 'book', [130, 200, 24], binding='hard', color='#27445c', start=40), 'Open the cover', {'fold': 180}),
    'notebook': ('Make a spiral notebook 148 × 148 × 14 mm', thing('Square notebook', 'book', [148, 148, 14], binding='wire', color='#8bb174', radius=3), 'Open it', {'fold': 180}),
    'round': ('Make a round sticker 90 mm', thing('Round sticker', 'card', [90, 90, .2], style='sticker', radius=45, color='#ffcf40'), 'Lay the edge flat', {'fold': 0}),
    'sticker': ('Make a sticker 120 × 80 mm with a lifted corner', thing('Rectangular sticker', 'card', [120, 80, .2], style='sticker', radius=8, color='#ff8fab', start=60), 'Lay the corner flat', {'fold': 0}),
    'badge': ('Make a badge 100 × 140 mm on a strap', thing('Tall badge', 'badge', [100, 140, 1.6], color='#ffffff', start={'strap': True}), 'Take the strap off', {'strap': False}),
    'jar': ('Make a glass jar 80 mm wide and 90 mm high with a lid, half open', thing('Jar', 'bottle', profile=[[36, 0], [40, 5], [40, 76], [38, 90]], print=[14, 66], wall=3, base=5, material='glass', cap={'radius': 39.5, 'height': 16, 'color': '#d9a441'}, start='partly'), 'Put the lid back on', {'fold': 0}),
    'bottle': ('Make a bottle 64 mm wide and 150 mm high with a cap', thing('Bottle', 'bottle', profile=[[29, 0], [32, 4], [32, 105], [15, 130], [15, 150]], print=[16, 98], wall=2.5, base=5, material='glass', cap={'radius': 17, 'height': 20, 'color': '#1f2a37'}), 'Take the cap off', {'fold': 100}),
    # Two things that no kind above covers, put together from pieces.
    'chest': ('Make a chest 300 × 200 × 180 mm with a hinged lid, half open', thing('Chest', 'assembly', [300, 200, 180], color='#8a5a3c', detailColor='#e0b04a', opens='Lid', start='partly', pieces=[
        block([0, 0, 0], [300, 150, 176], open='top', wall=8), block([0, 150, 0], [300, 50, 176], open='bottom', wall=8), block([135, 135, 176], [30, 30, 4], tone='detail')],
        moves=[{'pieces': [1, 2], 'turn': {'axis': 'x', 'at': [0, 150, 0], 'degrees': 110}}]), 'Close the lid', {'fold': 0}),
    'nightstand': ('Make a nightstand 400 × 500 × 350 mm with a drawer above two doors', thing('Nightstand', 'assembly', [400, 500, 350], color='#d9c3a5', pieces=[
        block([0, 0, 0], [400, 500, 328], open='front', wall=16), block([16, 240, 16], [368, 16, 306]), block([20, 300, 30], [360, 170, 298], open='top', wall=10),
        block([4, 262, 328], [392, 234, 8]), {'form': 'round', 'at': [200, 476, 335], 'axis': 'z', 'profile': [[10, 0], [10, 15]], 'tone': 'trim'},
        block([4, 4, 328], [194, 252, 8]), block([202, 4, 328], [194, 252, 8])],
        moves=[{'name': 'Drawer', 'pieces': [2, 3, 4], 'slide': {'axis': 'z', 'by': 220}}, {'name': 'Doors', 'pieces': [5], 'turn': {'axis': 'y', 'at': [4, 0, 328], 'degrees': 95}},
               {'name': 'Doors', 'pieces': [6], 'turn': {'axis': 'y', 'at': [396, 0, 328], 'degrees': 95}}]), 'Open the drawer and the doors', {'fold': 100}),
}
# A thing whose parts have sliders of their own is closed again and gets a third message about one part.
ONE_PART = {'nightstand': ('Open only the drawer', {'openParts': {'Drawer': 100}}, [100, 0])}
STATE = """()=>{const o=current(),p=products[o.kind];return {kind:o.kind,shape:p?.shape,style:p?.style,binding:p?.binding,start:p?.start,
  size:p?.trim||p?.size||(p?.profile?[Math.max(...p.profile.map(q=>q[0]))*2]:[]),opens:openingOf(o)?.max??null,fold:folded(o),at:foldAngle(o),pull:o.pull||0,parts:partPlaces(o),strap:hasStrap(o),frames:frames().length,
  reply:thread().at(-1)?.text}}"""


def asked(draft, got):
    """The thing is of the kind and the size in the request, whoever wrote the draft."""
    size = draft.get('size', [])[:2] or [2 * max(r for r, _ in draft['profile'])]
    return all(got.get(k) == draft[k] for k in ('shape', 'style', 'binding') if k in draft) and \
        len(got['size']) >= len(size) and all(abs(a - b) <= .03 * b for a, b in zip(got['size'], size))


def stands(got, want):
    """At an end of the slider when the words name an end, otherwise anywhere between the ends."""
    want = want if isinstance(want, dict) else {'fold': want}
    top = got['opens']
    for key, value in want.items():
        if key == 'strap':
            if got['strap'] != value: return False
        elif key == 'pull':
            if not 0 < got['pull'] <= 100: return False
        elif value in ('closed', 0):
            if got['at'] != 0 or got['pull']: return False
        elif value in ('open', top):
            if got['at'] != top: return False
        elif not 0 < got['at'] < top: return False
    return True


def shoot(page, path):
    """The thing and its panel, without the chat and the frame around a selected object."""
    page.evaluate("()=>{conversation(false);selected='object';panel='item';redraw()}")
    page.add_style_tag(content='#overlay,#gizmos,#axis,#toast{visibility:hidden!important}')
    page.wait_for_timeout(900)
    page.screenshot(path=path, clip={'x': 222, 'y': 53, 'width': 1130, 'height': 760})


def main():
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    out, live = Path(args[0]), '--live' in sys.argv
    names = args[1:] or list(CASES)
    out.mkdir(parents=True, exist_ok=True)
    failed = []
    with tempfile.TemporaryDirectory() as home, tempfile.TemporaryDirectory() as profile, sync_playwright() as pw:
        # The live run needs the sign-in of this computer, the other one gets an empty home.
        env = dict(os.environ) if live else {**os.environ, 'HOME': home}
        server = subprocess.Popen(['node', '--input-type=module', '-e', SERVE], cwd=ROOT, env=env, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True)
        try:
            url = f'http://127.0.0.1:{int(server.stdout.readline())}/'
            context = pw.chromium.launch_persistent_context(profile, channel='chrome', headless=True, args=['--use-angle=metal'], viewport={'width': 1440, 'height': 900})
            page, errors, answer = context.pages[0], [], {}
            page.on('pageerror', lambda e: errors.append(str(e)))
            page.set_default_timeout(300000 if live else 60000)

            def agent(route):
                if route.request.method == 'GET':
                    return route.fulfill(json={'providers': [{'id': 'codex', 'name': 'ChatGPT', 'models': ['gpt-6.1-sol']}], 'codex': 'ready', 'selected': 'codex'})
                answer['sent'] = route.request.post_data_json
                route.fulfill(json={'text': json.dumps(answer['reply'])})
            if not live:
                page.route('**/agent', agent)
            for name in names:
                request, draft, second, change = CASES[name]
                page.goto(url)
                page.wait_for_function('window.studioStarted && db && render && !dirty && !writing')
                if live:
                    page.wait_for_function("connections.some(c=>c.provider==='codex')")
                    page.evaluate("()=>{modelIndex=connections.findIndex(c=>c.provider==='codex')}")
                checks, errors[:] = {}, []

                def ask(text, reply):
                    answer['reply'] = reply
                    before = page.evaluate('thread().length')
                    page.fill('#question', text)
                    page.press('#question', 'Enter')
                    page.wait_for_function('n=>thread().length>n && !thread().at(-1).waiting', arg=before)
                    page.wait_for_timeout(1500)

                ask(request, {'reply': 'It opens with the slider.', 'draft': draft})
                on_page = page.evaluate('page')
                checks['a new thing in the editor'] = on_page == 'editor' and page.evaluate("current().kind.startsWith('draft')")
                if checks['a new thing in the editor']:
                    first = page.evaluate(STATE)
                    checks['the kind and size asked for'] = asked(draft, first)
                    checks['it starts where it was asked to'] = stands(first, draft.get('start', {}))
                    page.screenshot(path=out / f'{name}-chat.png')
                    shoot(page, out / f'{name}.png')
                    control = '[data-do="strap"]' if name == 'badge' else '[data-bind^="part"]' if name in ONE_PART else '[data-bind="fold"]'
                    checks['its control is in the panel'] = page.locator('#panel ' + control).count() == (len(first['parts'] or [0, 0]) if name in ONE_PART else 1)
                    ask(second, {'execute': True, 'reply': 'Done.', 'patch': change})
                    then = page.evaluate(STATE)
                    checks['the second message moves it'] = stands(then, change) and (live or all(then['at' if k == 'fold' else k] == v for k, v in change.items()))
                    shoot(page, out / f'{name}-2.png')
                    if name in ONE_PART:
                        third, change, want = ONE_PART[name]
                        page.evaluate("()=>run('undo')")
                        ask(third, {'execute': True, 'reply': 'Done.', 'patch': change})
                        then = page.evaluate(STATE)
                        checks['one part moves and the others stay'] = then['parts'] == want if not live else bool(then['parts']) and 0 in then['parts'] and max(then['parts']) > 0
                        shoot(page, out / f'{name}-3.png')
                        if then['parts']:
                            own = []
                            for i in range(len(then['parts'])):
                                page.locator('#panel [data-bind^="part"]').nth(i).fill('40')
                                own.append(page.evaluate(STATE)['parts'] == [*then['parts'][:i], 40, *then['parts'][i + 1:]])
                                page.evaluate("()=>run('undo')")
                            checks['each slider moves its own part'] = len(own) > 1 and all(own)
                            page.locator(f'#panel [data-do="fold:{then["opens"]}"]').click()
                            checks['Open moves all of them'] = page.evaluate(STATE)['at'] == then['opens'] and page.evaluate('apartOf(current())') is None
                            page.evaluate("()=>run('undo')")
                            checks['undo brings the parts back'] = page.evaluate(STATE)['parts'] == then['parts']
                    place = "()=>JSON.stringify(cur.s.items.map(o=>[o.kind,foldAngle(o),partPlaces(o),pulled(o),hasStrap(o)]))"
                    moved = page.evaluate(place)
                    page.evaluate("()=>run('undo')")
                    back = page.evaluate(STATE)
                    checks['one undo takes it back'] = all(back[k] == first[k] for k in ('at', 'parts', 'pull', 'strap'))
                    page.evaluate("()=>run('redo')")
                    checks['redo moves it again'] = page.evaluate(place) == moved
                    page.evaluate("()=>run('copy')")
                    checks['a copy keeps the place'] = page.evaluate(place) == moved and page.evaluate('frames().length') == then['frames'] + 1
                    page.evaluate("()=>keepTemporaryFrame('case',null,'Kept')")
                    page.wait_for_function('!dirty && !writing && !failure')
                    page.reload()
                    page.wait_for_function('window.studioStarted && db && render && !dirty && !writing')
                    kept = "()=>projects.flatMap(p=>p.frames).map(f=>JSON.stringify(f.s.items.map(o=>[o.kind,foldAngle(o),partPlaces(o),pulled(o),hasStrap(o)])))"
                    checks['it opens again as it was left'] = page.evaluate(kept).count(moved) == 2
                else:
                    first = then = page.evaluate('thread().at(-1)?.text')
                    page.screenshot(path=out / f'{name}.png')
                checks['no errors in the window'] = not errors
                bad = [k for k, v in checks.items() if not v]
                failed += [name] * bool(bad)
                built = page.evaluate("()=>page==='editor'?products[current().kind]??null:null")
                (out / f'{name}.json').write_text(json.dumps({'request': request, 'built': built, 'first': first, 'second': second, 'then': then, 'checks': checks, 'errors': errors}, ensure_ascii=False, indent=1))
                print(name, 'FAILED: ' + ', '.join(bad) if bad else 'ok', *errors[:2], flush=True)
            context.close()
        finally:
            server.stdin.close()
            server.wait(timeout=15)
    sys.exit(bool(failed))


if __name__ == '__main__':
    main()
