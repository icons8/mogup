"""Fonts of the text on mockups: the window with the list, Google Fonts through the editor's own server, fonts of
the computer, styles, export, reload, no network and a missing font. Isolated Chromium and a stand-in for Google.
Run: uv run --with playwright --with pillow python tests/browser/fonts_test.py
"""
import base64
import io
import json
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

from PIL import Image, ImageChops
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
SHOTS = os.environ.get('MOGUP_FONT_SHOTS')
# A font that comes with the system and is not in any list of the editor.
INSTALLED = {'win32': 'Arial Black', 'darwin': 'Helvetica Neue'}.get(sys.platform, 'DejaVu Sans')
# The stand-in sends the variable Inter and Geist of the repository instead of the files of Google.
SERVER = r"""
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { studioServer } from './server.mjs'
const files = { a: readFileSync('assets/geist-wght-normal.woff2') }
let mode = 'ok', asked = []
const css = (name, weight, italic, cyrillic) => ['U+0000-00FF', ...(cyrillic ? ['U+0400-045F'] : [])].map((range, i) =>
  `@font-face { font-family: 'X'; font-style: ${italic ? 'italic' : 'normal'}; font-weight: ${weight}; src: url(https://fonts.gstatic.com/s/${name}/v1/${italic}-${weight}-${i}.woff2) format('woff2'); unicode-range: ${range}; }`).join('\n')
async function google(url, options) {
  asked.push({ url, headers: Object.keys(options.headers), credentials: options.credentials, referrerPolicy: options.referrerPolicy })
  if (mode === 'down') throw TypeError('offline')
  if (mode === 'slow') await new Promise(done => setTimeout(done, 1500))
  if (url.includes('/css2')) {
    const [, italic, weight] = /ital,wght@(\d),(\d+)/.exec(url)
    return new Response(css(/family=([^:]+)/.exec(url)[1].replace(/\W/g, '').toLowerCase(), weight, +italic, !url.includes('Special')))
  }
  if (mode === 'cut') return new Response(files.a.subarray(0, 0))
  return new Response(files.a)
}
const server = studioServer({}, fetch, null, { fontFolder: process.argv[2], fontRequest: google })
server.listen(0, '127.0.0.1', () => {
  const control = createServer((req, res) => {
    if (req.url !== '/asked') mode = req.url.slice(1)
    res.end(JSON.stringify(asked))
    asked = []
  }).listen(0, '127.0.0.1', () => console.log(server.address().port + ' ' + control.address().port))
})
"""


failed = []


def check(name, value):
    print('PASS' if value else 'FAIL', name, flush=True)
    if not value:
        failed.append(name)


def difference(a, b):
    a, b = (Image.open(io.BytesIO(x)).convert('RGB') for x in (a, b))
    return ImageChops.difference(a, b).getbbox()


cache = tempfile.mkdtemp(prefix='mogup-font-test-')
server = subprocess.Popen(['node', '--input-type=module', '-e', SERVER, '-', cache], cwd=ROOT, stdout=subprocess.PIPE, text=True)
try:
    port, control = server.stdout.readline().split()
    url = f'http://127.0.0.1:{port}/'
    with sync_playwright() as pw:
        profile = tempfile.mkdtemp(prefix='mogup-font-profile-')
        context = pw.chromium.launch_persistent_context(profile, channel='chrome', viewport={'width': 1440, 'height': 1000}, args=['--use-mock-keychain'])
        api = pw.request.new_context()

        def mode(name):
            return json.loads(api.get(f'http://127.0.0.1:{control}/{name}').text())

        page = context.pages[0]
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        ev = page.evaluate
        # The final pass adds noise that changes with every frame. Hold it still to compare the pictures exactly.
        page.add_init_script("""(() => {
          const P = WebGL2RenderingContext.prototype, source = P.shaderSource
          P.shaderSource = function(s, text) { return source.call(this, s, text.replace('0.07 * materialParams.d', '0.035')) }
        })()""")

        def ready():
            page.goto(url)
            page.wait_for_function('window.studioStarted')
            assert ev('window.studioStarted.then(Boolean)')
            ev("viewQuality = 'balanced'")

        def settled():
            ev('() => fontsReady([cur.s]).then(() => new Promise(done => setTimeout(done, 150)))')

        def text(value, layer='logo'):
            ev("""([value, layer]) => {
              const s = startScene('box')
              Object.assign(s.items[0], {logo:'', caption:'', art:false, [layer]:value})
              beginProject(s); obj = 0; run('edit:' + layer)
            }""", [value, layer])

        # What the canvas holds for the text, without the noise of the 3D view.
        def ink():
            data = ev("""() => { const c = document.createElement('canvas'); c.width = 1024; c.height = 400
              const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0,0,1024,400); x.fillStyle = '#000'
              x.font = layerFont(current(), selected, layerWeight(current(), selected), 90)
              x.fillText(current()[selected], 20, 200); return c.toDataURL() }""")
            return base64.b64decode(data.split(',')[1])

        def choose(name, tab='all'):
            if not page.locator('#fontPicker').count() or not page.locator('dialog[open]').count():
                page.click('#font')
            page.click(f'[data-font-tab={tab}]')
            page.fill('#fontPicker input', name)
            page.locator('.fontList button').first.click()

        ready()
        text('Mogup')
        plain = ink()
        check('Default text has no new fields', ev("() => !('fontStyle' in current().layers.logo) && !('fontSource' in current().layers.logo)"))
        fonts = ev("""() => Object.fromEntries(printFonts.map(name => {
          const o = {logo:'x', layers:{logo:{font:name}}}, read = f => { measure.font = '1px Arial'; measure.font = f; return measure.font }
          return [name, [layerFont(o, 'logo', 900, 241), '900 241px ' + name].map(read)] }))""")
        check('Built-in fonts are drawn as before', all(a == b for a, b in fonts.values()))
        # The start of the editor, then an older project with fonts of the computer, opened again after a reload.
        check('The start asks Google for nothing', not mode('asked'))
        ev("() => { const l = current().layers; l.logo.font = 'Georgia'; if (l.caption) l.caption.font = 'Arial'; markDirty(); return saveStudio?.() }")
        page.wait_for_function('db && !dirty && !writing && !failure')
        ready()
        ev("() => { project = projects.find(p => p.frames.some(f => f.s.items[0].layers.logo?.font === 'Georgia')); selectFrame(project.frames[0]); obj = 0; run('edit:logo') }")
        settled()
        page.wait_for_timeout(500)
        check('A project with Arial and Georgia asks Google for nothing', not mode('asked') and page.locator('#fontNote').is_hidden())
        text('Mogup')

        page.click('#font')
        rows = page.locator('.fontList button')
        check('The window opens with the first part of the list', 40 < rows.count() < 150)
        check('The current font is marked', page.locator('.fontList button.on span').text_content() ==ev("printFont(current(), 'logo')"))
        page.locator('.fontList').evaluate('e => e.scrollTop = e.scrollHeight')
        page.wait_for_function("document.querySelectorAll('.fontList button').length > 100")
        page.fill('#fontPicker input', 'zzzz')
        check('Nothing found says so', page.locator('#fontPicker [role=status]').inner_text() == 'No matches')
        page.fill('#fontPicker input', 'special gothic exp')
        # innerText of a row is empty until its first frame (content-visibility), textContent is not.
        check('Search finds a font', rows.first.locator('span').text_content() == 'Special Gothic Expanded One')
        page.wait_for_timeout(700)
        mode('asked')
        undo = ev('cur.undo.length')
        rows.first.dblclick()
        settled()
        check('A double click is one step', ev('cur.undo.length') == undo + 1)
        check('The layer keeps the name', ev('current().layers.logo.font') == 'Special Gothic Expanded One')
        check('The text is drawn with the font', difference(plain, ink()))
        check('A font with one weight is not thickened', ev("layerFont(current(), 'logo', 900, 10)").startswith('400 '))
        check('One style: nothing to choose', page.locator('#fontStyle').is_disabled())
        page.fill('#lettering', '\u041f\u0440\u0438\u0432\u0435\u0442')
        settled()
        check('Missing letters are named', 'has no letters' in page.locator('#fontNote').inner_text())
        page.keyboard.press('Escape')
        ev("run('undo')")

        # The narrow font of the library headlines ships with Mogup: one weight, and a Russian line is set in Geist.
        text('Mogup')
        mode('asked')
        choose('Special Gothic Condensed One')
        page.keyboard.press('Escape')
        settled()
        check('The narrow font is not asked from Google', ev("fontKind(current().layers.logo)") == 'own' and not any('Condensed' in a['url'] for a in mode('asked')) and difference(plain, ink()))
        check('The narrow font has one style', page.locator('#fontStyle').is_disabled() and page.locator('#fontStyle option').all_inner_texts() == ['Regular'])
        check('Headlines keep their weight and lines', ev("""() => { const o = startScene('sheetA4').items[0], k = extraKeys(o).find(k => o.layers[k].font === headlineFont)
          const [, h] = blockText(o, k), font = measure.font
          return font.startsWith('128px') || font.startsWith('400 ') ? Math.abs(h - 128 * (1 + .88 * (o[k].split('\\n').length - 1))) < .01 : font }""") is True)
        # On another face the text goes through decalCanvas. The main print asks for 900 and the font has one weight.
        faces = ev("""() => { const P = CanvasRenderingContext2D.prototype, fill = P.fillText, used = []
          P.fillText = function(...a) { used.push(this.font); return fill.apply(this, a) }
          const o = current(), layer = o.layers.logo, font = layer.font
          try { for (const name of [font, 'Arial', 'Geist', 'Georgia']) { layer.font = name; decalCanvas(o, 'logo') } } finally { P.fillText = fill; layer.font = font }
          const x = surface(600, 200), pixels = weight => { x.clearRect(0, 0, 600, 200); x.font = weight + ' 90px "' + headlineFont + '"'; x.fillText('Mogup', 10, 120); return x.canvas.toDataURL() }
          // A canvas writes the weight 700 as bold and leaves 400 out.
          return [used.map(f => f.startsWith('bold ') ? '700' : /^(\\d+) /.exec(f)?.[1] || '400'),pixels(400) === pixels(900)] }""")
        check('The narrow font is not bold on another face, the older ones stay bold: ' + str(faces), faces == [['400', '700', '700', '700'], True])
        page.fill('#lettering', '\u041f\u0440\u0438\u0432\u0435\u0442')
        settled()
        check('A Russian line of the narrow font is set in Geist', 'Geist' in ev("layerFont(current(), 'logo', 700, 10)") and page.locator('#fontNote').is_hidden())
        narrow = ev('current().layers.logo.font')
        steps = ev('cur.undo.length')
        choose('Geist')
        page.keyboard.press('Escape')
        settled()
        check('Geist chosen for a Russian line is kept', ev('current().layers.logo.font') == 'Geist' and ev('cur.undo.length') == steps + 1)
        page.fill('#lettering', 'Mogup')
        settled()
        check('A Latin text stays in Geist', 'Geist' in ev("layerFont(current(), 'logo', 700, 10)"))
        while ev('cur.undo.length') > steps:
            ev("run('undo')")
        settled()
        check('Undo brings the narrow font back', narrow == ev('headlineFont') == ev('current().layers.logo.font'))

        text('Lora test')
        choose('Lora')
        settled()
        asked = mode('asked')
        check('Requests carry only the font', asked and all(a['headers'] == ['User-Agent'] and a['credentials'] == 'omit' and a['referrerPolicy'] == 'no-referrer' for a in asked))
        check('The heavy logo takes the closest real weight', ev("layerFont(current(), 'logo', 900, 10)").startswith('700 '))
        if SHOTS:
            page.screenshot(path=SHOTS + '/picker.png')
        page.keyboard.press('Escape')
        bold = ink()
        page.select_option('#fontStyle', '400i')
        settled()
        check('A style can be chosen', ev('current().layers.logo.fontStyle') == '400i' and difference(bold, ink()))
        for name in ('Source Sans 3', 'Press Start 2P'):
            choose(name)
            settled()
            check(name + ': a digit in the name works', name in ev("(() => { measure.font = '1px Arial'; measure.font = layerFont(current(), 'logo', 700, 20); return measure.font })()"))
        choose('Lora')
        settled()
        page.keyboard.press('Escape')
        ev('() => { markDirty(); return saveStudio?.() }')
        page.wait_for_function('db && !dirty && !writing && !failure')
        kept, layer = ink(), ev('current().layers.logo')

        # The same project after the window was closed, without the network.
        mode('down')
        ready()
        ev("() => { project = projects.find(p => p.frames.some(f => f.s.items[0].layers.logo?.font === 'Lora')); selectFrame(project.frames.find(f => f.s.items[0].layers.logo.font === 'Lora')); obj = 0; run('edit:logo') }")
        settled()
        check('The project keeps the font and the style', ev('current().layers.logo') == layer)
        check('After a reload without the network the used font is the same', not difference(kept, ink()))
        choose('Pacifico')
        settled()
        check('A font that cannot load says so', 'could not download' in page.locator('#fontNote').inner_text())
        check('The window explains what still works', 'not available' in page.locator('#fontPicker [role=status]').inner_text())
        mode('cut')
        choose('Pacifico')
        settled()
        check('A cut download is a failure, not a font', ev('current().layers.logo.font') == 'Pacifico' and 'could not download' in page.locator('#fontNote').inner_text())
        mode('ok')
        steps = ev('cur.undo.length')
        choose('Pacifico')
        settled()
        check('The same font again retries without a new step', page.locator('#fontNote').is_hidden() and ev('cur.undo.length') == steps)
        page.keyboard.press('Escape')

        # Export, the small picture and a picture for Cycles wait for a slow font.
        ev("""() => { window.used = []; const draw = paint
          paint = (...a) => { if (a[4]) used.push(layerFonts([a[0]]).every(f => f.kind !== 'google' || googleReady(f))); return draw(...a) } }""")
        text('Slow font')
        mode('slow')
        ev("() => { current().layers.logo.font = 'Oswald'; run('export') }")
        page.wait_for_selector('#export')
        with page.expect_download() as download:
            page.click('[data-export=start]')
        late = download.value.path().read_bytes()
        check('Export waits for the font', ev('used.length && used.every(Boolean)'))
        thumb = ev("document.querySelector('.export-list input:checked + img').src")
        page.keyboard.press('Escape')
        ev("() => { dlg.close(); run('export') }")
        with page.expect_download() as download:
            page.click('[data-export=start]')
        check('The export is the same when the font was ready', not difference(late, download.value.path().read_bytes()))
        check('The small picture is renewed', thumb == ev("document.querySelector('.export-list input:checked + img').src"))
        ev('dlg.close()')
        mode('ok')

        # Fonts of the computer: a refused permission is an empty list without an error.
        text('System')
        ev("() => { window.queryLocalFonts = async () => [] }")
        page.click('#font')
        page.click('[data-font-tab=system]')
        page.wait_for_function("document.querySelector('#fontPicker [role=status]').textContent.includes('exact name')")
        check('An empty list is explained', True)
        ev("() => { window.queryLocalFonts = async () => { throw new DOMException('denied', 'NotAllowedError') } }")
        page.click('[data-font-tab=all]')
        page.click('[data-font-tab=system]')
        page.wait_for_function("document.querySelector('#fontPicker [role=status]').textContent.includes('exact name')")
        page.click('[data-font-tab=all]')
        check('After a refusal the window still works', rows.count() == 60)
        page.click('[data-font-tab=system]')
        page.fill('#fontPicker input', INSTALLED)
        found = rows.count()
        check('An installed font is found by its name', found == 1)
        # The list below has this one: the search stays when the list arrives.
        page.fill('#fontPicker input', 'Helvetica Neue')
        ev("""() => { window.queryLocalFonts = async () => [...Array(1300)].map((_, i) => ({family:'Family ' + (i >> 2), style:['Regular','Bold','Italic','Bold Italic'][i % 4]}))
          .concat([{family:'Helvetica Neue', style:'Light'}, {family:'Helvetica Neue', style:'Medium Italic'}, {family:'Helvetica Neue', style:'Condensed Bold'}]) }""")
        page.click('[data-font-tab=all]')
        page.click('[data-font-tab=system]')
        page.wait_for_function("document.querySelectorAll('.fontList button').length === 1 && computerFonts")
        page.fill('#fontPicker input', '')
        check('A long list is drawn in parts', rows.count() == 60)
        page.fill('#fontPicker input', 'Helvetica Neue')
        rows.first.click()
        page.keyboard.press('Escape')
        layer = ev('current().layers.logo')
        check('A font of the computer keeps its source and a real style', layer['font'] == 'Helvetica Neue' and layer['fontSource'] == 'system' and layer['fontStyle'] == '300')
        check('Its styles come from the list', page.locator('#fontStyle option').all_inner_texts() == ['Light', 'Medium Italic'])
        ev("() => { current().layers.logo.font = 'OCR-B 10 \"BT\"'; redraw(); showFontNote() }")
        check('A missing font is named and kept', 'not on this computer' in page.locator('#fontNote').inner_text() and ev('current().layers.logo.font') == 'OCR-B 10 "BT"')
        check('Any name makes a valid canvas font', ev("(() => { measure.font = '1px Arial'; measure.font = layerFont(current(), 'logo', 700, 20); return measure.font })()").startswith('300 20px'))
        odd = """My "Odd" <img src=x onerror=window.broken=1> 'Font' \\ 2"""
        ev("""odd => { window.queryLocalFonts = async () => [{family:odd, style:'Regular'}, {family:'Two  Words', style:'Regular'}]
          computerFonts = computerJob = null; current().layers.logo.font = odd; redraw(); inspector() }""", odd)
        check('Quotes and tags in a name stay text', page.locator('#font span').inner_text() == odd)
        ev("() => { current().layers.logo.font = 'Two  Words'; redraw(); inspector() }")
        page.click('#font')
        page.click('[data-font-tab=system]')
        page.wait_for_function("document.querySelectorAll('.fontList button').length === 2")
        page.fill('#fontPicker input', 'odd')
        rows.first.click()
        page.keyboard.press('Escape')
        layer = ev('current().layers.logo')
        # A canvas writes the weight 400 without a number.
        drawn = ev("(() => { measure.font = '1px Arial'; measure.font = layerFont(current(), 'logo', 700, 20); return measure.font })()")
        check('A name with quotes and spaces can be chosen: ' + drawn, layer['font'] == odd and layer['fontStyle'] == '400' and not ev('window.broken') and drawn.startswith('20px '))
        check('No page errors: ' + '; '.join(errors), not errors)
        context.close()
        shutil.rmtree(profile, ignore_errors=True)
finally:
    server.kill()
    shutil.rmtree(cache, ignore_errors=True)
assert not failed, failed
print('ALL PASS')
