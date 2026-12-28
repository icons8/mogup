"""Lose the graphics card during an export in a throwaway browser: exact places with
WEBGL_lose_context, then a real crash of that browser's own graphics process.
Add --before <older copy> to see its result in the same places and compare export times."""
import json, signal, time
from argparse import ArgumentParser
from pathlib import Path
from tempfile import TemporaryDirectory
from playwright.sync_api import sync_playwright

HOOK = """([place, crash]) => {
  const original = paint, blobOf = HTMLCanvasElement.prototype.toBlob, gl = render.canvas.getContext('webgl2')
  let once = false
  window.lossLog = null
  function lose(at) {
    if (at !== place || once) return
    once = true
    if (!crash) return gl.getExtension('WEBGL_lose_context').loseContext()
    // The page stands still in this very place, as in a long export, until its graphics process is dead.
    confirm('crash')
    lossLog = {event: render.unavailable()}
    lossLog.contextLost = gl.isContextLost()
    lossLog.framebuffer = gl.checkFramebufferStatus(gl.FRAMEBUFFER)
  }
  window.paint = function (...a) { lose('beforePaint'); original(...a); lose('beforeBlob') }
  HTMLCanvasElement.prototype.toBlob = function (done, ...a) { blobOf.call(this, blob => { lose('afterBlob'); done(blob) }, ...a) }
}"""
COLORS = """async bytes => {
  const image = await createImageBitmap(new Blob([Uint8Array.from(atob(bytes), c => c.charCodeAt(0))]))
  const c = surface(200, 200); c.drawImage(image, 0, 0, 200, 200)
  return new Set(new Uint32Array(c.getImageData(0, 0, 200, 200).data.buffer)).size
}"""

BROWSER = None

class Card:
    """The graphics process of the test's own browser."""
    def __init__(self, ctx, p): self.cdp = ctx.browser.new_browser_cdp_session() if ctx.browser else ctx.new_cdp_session(p); self.p = p
    def processes(self): return {x['id'] for x in self.cdp.send('SystemInfo.getProcessInfo')['processInfo'] if x['type'] == 'GPU'}
    def crash(self):
        """Kill it and come back only when that process is gone."""
        old = self.processes(); assert old, 'no graphics process to crash'
        try: self.cdp.send('Browser.crashGpuProcess', {})
        except Exception as error: print('   crash command:', str(error)[:120], flush=True)
        for _ in range(400):
            if not old & self.processes(): return
            self.p.wait_for_timeout(25)
        raise AssertionError('the graphics process did not die')

class Editor:
    def __init__(self, pw, root, folder):
        self.ctx = pw.chromium.launch_persistent_context(folder, headless=True,
            **({'executable_path': BROWSER} if BROWSER else {'channel': 'chrome'}),
            viewport={'width': 1250, 'height': 820}, accept_downloads=True)
        self.ctx.route('http**://**/*', lambda r: r.abort())
        self.root = root
    def open(self, mug=True):
        self.files = []
        p = self.p = self.ctx.new_page()
        p.set_default_timeout(20000)
        p.on('download', lambda d: self.files.append(d))
        p.goto((self.root / 'index.html').as_uri(), wait_until='domcontentloaded')
        assert p.evaluate('studioStarted')
        if mug:
            index = p.evaluate("samples.findIndex(s=>s.items[0].kind==='cup')")
            p.locator('[data-do="start:%d"]:visible' % index).first.click()
            p.wait_for_function("page==='editor'")
        return p
    def export(self, format='png', long='', hook=None):
        p = self.p
        p.evaluate('exportShot()')
        p.click('[data-export=%s]' % format)
        p.fill('#exportLong', long)
        if hook: p.evaluate(HOOK, hook)
        # Not a click of the driver: it would wait for the busy page and miss the moment.
        p.evaluate("() => { document.querySelector('#export progress').hidden = false; setTimeout(() => document.querySelector('[data-export=start]').click(), 200) }")
    def save(self):
        """Save as a person does, or say what stopped it."""
        p = self.p
        p.locator('[data-do=saveInfo]:visible').first.click(); p.click('#frameSaveDraft')
        try: p.wait_for_function("!temporary && !!db && !dirty && !writing && !failure", timeout=12000)
        except Exception: raise AssertionError('not saved: ' + p.evaluate(
            "JSON.stringify({temporary: !!temporary, db: !!db, dirty, writing, failure, saveError: typeof saveError === 'undefined' ? null : saveError, dialog: dlg.open && dlg.innerText.slice(0, 200)})"))
    def result(self):
        p = self.p
        p.wait_for_function("document.querySelector('#export progress').hidden")
        p.wait_for_timeout(400)
        return {'files': len(self.files), 'text': p.locator('#export [role=status]').inner_text()}
    def colors(self):
        import base64
        return self.p.evaluate(COLORS, base64.b64encode(Path(self.files[-1].path()).read_bytes()).decode())

def step(text): print('  ', text, flush=True)
def refused(r): return r['files'] == 0 and 'graphics card stopped' in r['text'] and 'File ready' not in r['text']

def exact(pw, root, cases):
    with TemporaryDirectory() as folder:
        e = Editor(pw, root, folder); out = {}
        for place, format in cases:
            e.open(); e.export(format, hook=[place, 0])
            out[place + ' ' + format] = r = e.result()
            r['refused'] = refused(r)
            e.p.close()
        e.ctx.close()
        return out

def requests(pw, root):
    """A blank scene must not go to a renderer, a model or an agent either."""
    with TemporaryDirectory() as folder:
        e = Editor(pw, root, folder); out = {}
        for name, call in {'render': 'finalScene(cur.s,600,4)', 'guide': 'frameGuide(cur.s,false)',
                'ink': 'projectedInk(cur.s,600)', 'review': 'reviewImage(cur.s)'}.items():
            p = e.open()
            healthy = p.evaluate("() => { const r = !!%s; draw(); return r }" % call)
            p.evaluate(HOOK, ['beforeBlob', 0])
            out[name] = [healthy, p.evaluate("() => { try { %s; return 'returned a picture' } catch (e) { return e.message } }" % call)]
            p.close()
        e.ctx.close()
        return out

def crash(pw, root, place, reopen=False, shots=None):
    with TemporaryDirectory() as folder:
        e = Editor(pw, root, folder); p = e.open()
        out = {'card': p.evaluate("() => { const g = render.canvas.getContext('webgl2'); return g.getParameter(g.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL) }")}
        card = Card(e.ctx, p)
        # The app shows the render card, where the message stands. A plain browser hides it.
        p.evaluate("document.body.classList.remove('noRT')")
        p.evaluate("cur.testId='survivor';run('saveVersion')")
        if place:
            # The page asks and waits: it goes on only after the process is dead, however slow the machine is.
            # It may ask before the driver hears that Export is pressed, so the answer cannot wait for that.
            died = []
            def stop(asked):
                try: assert asked.message == 'crash', asked.message; card.crash(); died.append(place)
                finally: asked.accept()
            p.once('dialog', stop)
            e.export(long='4096', hook=[place, True]); out.update(e.result())
            assert died == [place], 'the card did not stop at ' + place
        else:
            # The file is already on the disk when the card stops.
            e.export(long='4096'); first = e.result()
            assert first['files'] == 1 and 'File ready' in first['text'], first
            saved = Path(e.files[0].path()).read_bytes()
            card.crash(); p.wait_for_function('render.unavailable()')
            out.update(e.result()); out['file untouched'] = Path(e.files[0].path()).read_bytes() == saved
        out['refused'] = refused(out); out['log'] = p.evaluate('window.lossLog')
        out['stopped afterwards'] = p.evaluate('render.unavailable()')
        if e.files: out['colors'] = e.colors()
        print('crash', place, json.dumps(out), flush=True)
        if reopen:
            if shots: shots.mkdir(parents=True, exist_ok=True); p.screenshot(path=str(shots / 'export-error.png'))
            p.keyboard.press('Escape'); p.wait_for_function('!dlg.open')
            p.wait_for_timeout(500)
            if shots: p.screenshot(path=str(shots / 'canvas-after.png'))
            out['canvas'] = p.locator('#rtSetup').inner_text()
            assert p.locator('#rtSetup').is_visible() and p.locator('#rtSetup [data-do=saveAndRestart]').is_visible(), 'the message is not on the screen'
            # What the message says: close, open again, export smaller. The frame went to Drafts before the export.
            step('saved already')
            p.wait_for_function("!dirty && !writing && !failure && !temporaryChanged() && projects.some(x=>x.frames.some(f=>f.testId==='survivor'))")
            step('close and open'); e.ctx.close()
            e = Editor(pw, root, folder); p = e.open(mug=False)
            step('find the frame')
            index = p.evaluate("projects.findIndex(x=>x.frames.some(f=>f.testId==='survivor'))")
            assert index >= 0, 'the saved frame is lost'
            p.evaluate("i=>run('project:'+i)", index)
            p.wait_for_function("page==='editor' && cur.testId==='survivor'")
            step('export again'); e.export(long='2048'); again = e.result()
            again['colors'] = e.colors(); out['again'] = again
            assert again['files'] == 1 and again['colors'] > 50, again
        e.ctx.close()
        return out

PICTURES = """async () => {
  // Every way the editor makes an image, drawn once as the scene does, and not saved yet.
  const c = surface(1600, 1600), d = c.createImageData(1600, 1600)
  for (let i = 0; i < d.data.length; i += 4) { d.data[i] = i % 251; d.data[i + 1] = i % 239; d.data[i + 2] = i % 97; d.data[i + 3] = 255 }
  c.putImageData(d, 0, 0)
  // surface() keeps its canvas in memory. A picture taken from a canvas on the graphics card would be lost with it.
  const file = await new Promise(r => c.canvas.toBlob(r))
  const made = {file: await createImageBitmap(file), pixels: await createImageBitmap(d), canvas: await createImageBitmap(c.canvas),
    resized: await createImageBitmap(file, {resizeWidth: 1024, resizeHeight: 512, resizeQuality: 'high'})}
  const screen = document.createElement('canvas').getContext('2d')
  for (const [name, img] of Object.entries(made)) { screen.drawImage(img, 0, 0, 50, 50); img.filename = name; uploads.set('lost-' + name, img) }
  cur.s.items[0].logo = 'lost-file'; draw()
}"""
STORED = """async () => {
  const out = {}
  for (const name of ['file', 'pixels', 'canvas', 'resized']) {
    const img = uploads.get('lost-' + name)
    if (!img) { out[name] = 'missing'; continue }
    const c = surface(200, 200); c.drawImage(img, 0, 0, 200, 200)
    out[name] = new Set(new Uint32Array(c.getImageData(0, 0, 200, 200).data.buffer)).size
  }
  return out
}"""

def kept(pw, root):
    """Work not saved before a crash: added pictures after Save and reopening, and Use artwork."""
    with TemporaryDirectory() as folder:
        e = Editor(pw, root, folder); p = e.open(); out = {}
        card = Card(e.ctx, p)
        p.evaluate(PICTURES)
        out['pictures before'] = p.evaluate(STORED)
        p.evaluate("""() => { window.artwork = null; cur.testId = 'pictures'
          openArtwork({label: 'Mug', place: make => { artwork = uploads.get(make()) }}) }""")
        shades = """img => { const c = surface(200, 200); c.drawImage(img(), 0, 0, 200, 200)
          return new Set(new Uint32Array(c.getImageData(0, 0, 200, 200).data.buffer)).size }"""
        out['artwork before'] = p.evaluate("() => (%s)(() => artworkDraft.canvas)" % shades)
        out['unsaved pictures'] = p.evaluate('uploads.size - savedImages')
        # The browser gives a canvas back only a moment after the loss. Click in between, when it is still blank.
        p.evaluate("""() => { window.atClick = 0; artworkDraft.canvas.addEventListener('contextlost', () => {
          atClick = (%s)(() => artworkDraft.canvas); document.querySelector('#artUse').click() }) }""" % shades)
        step('use artwork'); card.crash()
        p.wait_for_function('atClick'); out['canvas at the click'] = p.evaluate('atClick')
        p.wait_for_function("artwork || document.querySelector('#artStatus').textContent")
        out['artwork after'] = p.evaluate("() => artwork ? (%s)(() => artwork) : document.querySelector('#artStatus').textContent" % shades)
        p.keyboard.press('Escape'); p.wait_for_function('!dlg.open')
        step(json.dumps(out)); e.save()
        step('close and open'); e.ctx.close()
        e = Editor(pw, root, folder); p = e.open(mug=False)
        out['pictures after'] = p.evaluate(STORED)
        out['frame'] = p.evaluate("projects.flatMap(x=>x.frames).find(f=>f.testId==='pictures')?.s.items[0].logo ?? 'missing'")
        e.ctx.close()
        return out

def times(pw, roots):
    out = {name: [] for name in roots}; same = {}
    with TemporaryDirectory() as folder:
        for turn in range(2):
            for name, root in roots.items():
                e = Editor(pw, root, folder + '/' + name); p = e.open()
                for n in range(3):
                    e.files.clear(); p.evaluate('exportShot()'); p.fill('#exportLong', '4096')
                    ms = p.evaluate("""() => new Promise(done => { const t = performance.now(), bar = document.querySelector('#export progress')
                      new MutationObserver(() => bar.hidden && done(Math.round(performance.now() - t))).observe(bar, {attributes: true})
                      document.querySelector('[data-export=start]').click() })""")
                    if n: out[name].append(ms)
                    p.wait_for_timeout(300)
                import hashlib
                same[name] = hashlib.sha256(Path(e.files[-1].path()).read_bytes()).hexdigest()[:16]
                p.keyboard.press('Escape'); e.ctx.close()
    return {'ms': out, 'file': same}

if __name__ == '__main__':
    a = ArgumentParser()
    a.add_argument('--ui', type=Path, default=Path(__file__).resolve().parents[2])
    a.add_argument('--before', type=Path)
    a.add_argument('--shots', type=Path)
    a.add_argument('--browser', help='path of a Chromium binary, installed Chrome by default')
    a.add_argument('--only', default='', help='run the parts whose name has this text')
    o = a.parse_args()
    BROWSER = o.browser
    signal.alarm(280)
    places = ['beforePaint', 'beforeBlob', 'afterBlob']
    ui = o.ui.resolve(); before = o.before and o.before.resolve(); bad = []
    def part(name, run, problems=lambda r: []):
        if o.only not in name: return
        start = time.time()
        try: r = run(); bad.extend(problems(r))
        except Exception as error: r = str(error)[:900]; bad.append(name)
        print('%.0f s' % (time.time() - start), name, json.dumps(r, ensure_ascii=False), flush=True)
    stopped = lambda r: [] if r['refused'] else ['crash']
    with sync_playwright() as pw:
        part('now, real crash after paint', lambda: crash(pw, ui, 'beforeBlob', True, o.shots), stopped)
        part('now, work not saved before a crash', lambda: kept(pw, ui), lambda r:
            [k for k, v in r['pictures after'].items() if v != r['pictures before'][k]] +
            ([] if isinstance(r['artwork after'], str) or r['artwork after'] > r['artwork before'] / 2 else ['blank artwork']))
        part('now, exact places', lambda: exact(pw, ui, [(x, 'png') for x in places] + [('beforeBlob', 'jpg'), ('afterBlob', 'alpha')]),
            lambda r: [k for k, v in r.items() if not v['refused']])
        part('now, real crash before paint', lambda: crash(pw, ui, 'beforePaint'), stopped)
        # A card that stops after the save: the file stays whole, the editor says so and draws again once reopened.
        part('now, real crash after the save', lambda: crash(pw, ui, None, True, o.shots and o.shots / 'after-save'), lambda r:
            [] if r['files'] == 1 and 'File ready' in r['text'] and r['file untouched'] and r['colors'] > 1000 and
            r['stopped afterwards'] and 'graphics card stopped' in r['canvas'] and r['again']['files'] == 1 else ['crash after the save'])
        part('now, pictures for renderer and models', lambda: requests(pw, ui),
            lambda r: [k for k, v in r.items() if not v[0] or 'graphics card stopped' not in v[1]])
        if before:
            part('before, exact places', lambda: exact(pw, before, [(x, 'png') for x in places]))
            part('before, real crash', lambda: crash(pw, before, 'beforeBlob'))
            part('export at 4096', lambda: times(pw, {'before': before, 'now': ui}))
    print('FAILED: ' + ', '.join(bad) if bad else 'PASS')
    raise SystemExit(bool(bad))
