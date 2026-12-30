"""A generated picture of the same product goes into the frame; another view or product stays a preview.

Every picture is a render of the scene itself with another light, colour and backdrop. No model is called.
MOGUP_FIT_PROOF=<folder> saves screenshots. MOGUP_FIT_PICTURE=<png> with MOGUP_FIT_PROJECT=<json>
also tries a saved answer of the image model on the first frame of a saved project.
"""
import base64, json, os, sys
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from time import time
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[2]
out = Path(os.environ['MOGUP_FIT_PROOF']) if os.getenv('MOGUP_FIT_PROOF') else None
if out: out.mkdir(parents=True, exist_ok=True)


class Static(SimpleHTTPRequestHandler):
    def log_message(self, *args): pass


class LocalHTTP(ThreadingHTTPServer):
    request_queue_size = 128


http = LocalHTTP(('127.0.0.1', 0), partial(Static, directory=str(root)))
Thread(target=http.serve_forever, daemon=True).start()
host = '127.0.0.1:' + str(http.server_port)
answer, errors, wrong, started = {}, [], [], time()


def serve(route):
    u = urlsplit(route.request.url)
    if u.netloc != host: return route.abort()
    name = u.path.lstrip('/') or 'index.html'
    if name == 'agent':
        return route.fulfill(json={'codex': 'ready', 'providers': [
            {'id': 'codex', 'name': 'Codex', 'models': ['gpt-6.2-sol'], 'imageGeneration': True}]})
    if name == 'shoot/plan':
        return route.fulfill(json={'direction': 'Sunset', 'imagePrompt': 'Sunset',
            'edit': {'coversFront': answer['front'], 'change': answer['change']}})
    if name == 'shoot': return route.fulfill(content_type='image/png', body=answer['picture'])
    if route.request.method != 'GET' or not (root / name).is_file(): return route.fulfill(status=404)
    route.continue_()


# The product of the scene in another light over a sea at sunset, slightly tinted, as the model returns it.
PICTURE = """([change, blank, finger, filled]) => {
  const s = copy(cur.s), o = s.items[0], {logo, ...rest} = change
  delete s.treatment
  Object.assign(s, {look:'horizon'}, rest)
  if (change.kind) s.items = startScene(change.kind, o.logo).items
  if (logo) Object.assign(o.layers.logo, logo)
  if (blank) delete s.items[0].logo
  const cut = document.createElement('canvas'), c = surface(1448, 1086)
  paint(s, cut, 1448, true, true)
  const sky = c.createLinearGradient(0, 0, 0, 1086)
  for (const [at, colour] of [[0,'#93a0c4'],[.39,'#f39a62'],[.4,'#4f5e74'],[.75,'#39465a'],[.76,'#4a4644'],[1,'#1d1b1c']]) sky.addColorStop(at, colour)
  c.fillStyle = sky
  c.fillRect(0, 0, 1448, 1086)
  c.drawImage(cut, 0, 0, 1448, 1086)
  if (finger) { c.fillStyle = '#c98d6d'; c.fillRect(560, 690, 170, 60) }
  if (filled) {
    // The left star of the logo is lost under the ink of the logo itself.
    const ink = projectedInk({...copy(cur.s), treatment: undefined}, 1448).getContext('2d').getImageData(0, 0, 1448, 1086).data
    let left = 1448, right = 0, top = 1086, bottom = 0
    for (let y = 0; y < 1086; y++) for (let x = 0; x < 1448; x++) if (ink[4 * (y * 1448 + x) + 3] > 128) {
      left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y)
    }
    const w = right - left, h = bottom - top
    c.fillStyle = '#0a0a0c'
    c.fillRect(left + w * .02, top + h * .32, w * .39, h * .53)
  }
  c.globalCompositeOperation = 'soft-light'
  c.fillStyle = 'rgba(255,170,110,.25)'
  c.fillRect(0, 0, 1448, 1086)
  draw()
  return c.canvas.toDataURL('image/png').split(',')[1]
}"""

# The model drew the print itself: the frame holds its picture as it came, without a second print over it.
AS_CAME = """async picture => {
  const take = uploads.get(cur.history.at(-1).s.treatment.id)
  const came = await createImageBitmap(await (await fetch('data:image/png;base64,' + picture)).blob())
  const [a, b] = [take, came].map(image => {
    const c = surface(image.width, image.height)
    c.drawImage(image, 0, 0)
    return c.getImageData(0, 0, image.width, image.height).data
  })
  let off = a.length === b.length ? 0 : Infinity
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) off++
  return off
}"""

# The print put back over the last generated picture against the print of the scene, pixel by pixel.
PRINT = """() => {
  const take = uploads.get(cur.history.at(-1).s.treatment.id), scene = copy(cur.s)
  delete scene.treatment
  const ink = projectedInk(scene, take.width), c = surface(take.width, take.height)
  draw()
  c.drawImage(take, 0, 0)
  const a = ink.getContext('2d').getImageData(0, 0, ink.width, ink.height).data
  const b = c.getImageData(0, 0, take.width, take.height).data
  // The program draws the print larger and scales it down, so a contour may be smoothed
  // differently: each pixel has to lie within the colours of its nearest neighbours.
  const near = [-1,0,1].flatMap(y => [-1,0,1].map(x => 4 * (y * ink.width + x)))
  let count = 0, off = 0
  for (let i = 0; i < a.length; i += 4) if (near.every(d => a[i+d+3] === 255)) {
    count++
    if ([0,1,2].some(j => {
      const v = near.map(d => a[i+d+j])
      return b[i+j] < Math.min(...v) - 12 || b[i+j] > Math.max(...v) + 12
    })) off++
  }
  return [count, off / count]
}"""

with sync_playwright() as p:
    browser = p.chromium.launch(channel='chrome', args=['--use-angle=metal', '--enable-gpu'] if sys.platform == 'darwin' else [])
    page = browser.new_page(viewport={'width': 1440, 'height': 900})
    page.set_default_timeout(60000)
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.route('**/*', serve)
    page.goto('http://' + host + '/')
    page.wait_for_function('window.studioStarted')
    ev = page.evaluate
    ev('window.studioStarted')
    page.wait_for_function('modelCanGenerate()')
    ev("""scene => {
      selectFrame(project.frames[0])
      cur.s = scene || {...startScene('mirage', '\\u0000mogupBlack'), look:'white'}
      cur.idea = 'Place it on a wet stone by the sea at sunset'
      obj = 0
      redraw()
      window.plain = JSON.stringify(cur.s)
    }""", json.loads(Path(os.environ['MOGUP_FIT_PROJECT']).read_text())['frames'][0]['s'] if os.getenv('MOGUP_FIT_PROJECT') else None)

    # check: what the person is told to look at, '' when there is nothing to tell. Marks on a glossy product only get a hint.
    def generate(name, picture, check='', front=False, change=[], blank=False):
        fits, put_back = check in ('', 'surface'), check == 'missing'
        answer.update(picture=picture, front=front, change=change)
        ev("""async blank => { cur.s = JSON.parse(plain); if (blank) for (const o of cur.s.items) for (const k of layerKeys(o)) delete o[k]
            redraw(); window.sent = JSON.stringify(cur.s); await shootFrame() }""", blank)
        review, applied, same, told = ev("""([check, blank]) => {
          const {treatment, ...scene} = cur.s, notice = shootNotices.get(cur)?.review
          return [cur.history.at(-1).shoot.review, !!activeTreatment(cur.s), JSON.stringify(scene) === sent,
            check === 'surface' ? !notice && document.querySelector('#toast').textContent === takeAdvice(check, !blank) :
            check ? check.split(' ').some(k => notice === takeAdvice(k)) : !notice]
        }""", [check, blank])
        ok = (review, applied, same, told) == (not fits, fits, True, True)
        text = ''
        if fits and applied and not blank:
            off = ev(AS_CAME, base64.b64encode(picture).decode())
            ok = ok and off == 0
            text = f' · {off} values differ from the picture of the model'
        # A blank product in the same view gets the real print back, even when the frame waits for the person.
        if put_back and not blank:
            count, off = ev(PRINT)
            ok = ok and count > 1000 and off < .005
            text = f' · print {count} px, {off:.1%} off'
        print('ok  ' if ok else 'FAIL', name, '· in the frame' if applied else '· preview only', text, round(time() - started), flush=True)
        if not ok: wrong.append(name)
        if out: page.screenshot(path=str(out / (name.replace(' ', '-') + '.png')))

    def picture(change={}, blank=False, finger=False, filled=False):
        return base64.b64decode(ev(PICTURE, [change, blank, finger, filled]))

    angle, elev, logo = ev('[cur.s.angle, cur.s.elev, cur.s.items[0].layers.logo]')
    if os.getenv('MOGUP_FIT_PICTURE'):
        generate('saved picture', Path(os.environ['MOGUP_FIT_PICTURE']).read_bytes())
    generate('same product with its print', picture())
    generate('something asked for in front', picture(), 'front', front=True)
    # A round product keeps its outline when it turns, so either part may be named.
    generate('turned', picture({'angle': angle + 25}), 'view artwork')
    generate('seen from above', picture({'elev': elev + 8}), 'view')
    generate('seen from above as asked', picture({'elev': elev + 8}), 'angle', change=['camera'])
    generate('print moved', picture({'logo': {'x': logo['x'] + 60}}), 'artwork')
    generate('print larger', picture({'logo': {'sx': logo['sx'] * 1.2, 'sy': logo['sy'] * 1.2}}), 'artwork')
    generate('print covered', picture(finger=True), 'artwork')
    generate('star in the logo filled', picture(filled=True), 'artwork')
    generate('print missing', picture(blank=True), 'missing')
    generate('print missing and a mark', picture(blank=True, finger=True), 'missing artwork')
    # What the person asked to change stays as the model drew it.
    generate('print removed as asked', picture(blank=True), 'print', change=['print'])
    generate('new print at the same place as asked', picture(), 'print', change=['print'])
    generate('another product', picture({'kind': 'can'}), 'view')
    generate('another product left blank', picture({'kind': 'can'}, blank=True), 'view')
    # The same product without a logo.
    generate('no logo, as sent', picture(blank=True), blank=True)
    generate('no logo, a mark', picture(blank=True, finger=True), 'surface', blank=True)
    generate('no logo, a mark, a new angle not made', picture(blank=True, finger=True), 'surface', change=['camera'], blank=True)
    generate('no logo, something asked for in front', picture(blank=True, finger=True), 'front', front=True, blank=True)
    generate('no logo, another product', picture({'kind': 'can'}, blank=True), 'view', blank=True)
    # A line with the default settings, dark green on the blue bottle of the library. The picture is the very frame that was sent.
    ev("""() => {
      cur.s = startScene('bottle')
      obj = 0
      redraw()
      addPrint(tr('editing.text'))
      window.plain = JSON.stringify(cur.s)
    }""")
    as_sent = """([text, size]) => {
      const s = JSON.parse(plain), o = s.items[0], key = Object.keys(o.layers).find(k => k.startsWith('print') && o[k] === tr('editing.text'))
      if (text === '') delete o[key]
      else if (text) o[key] = text
      const {canvas} = frameGuide(s, false, true), c = surface(size || canvas.width, Math.round((size || canvas.width) * canvas.height / canvas.width))
      c.imageSmoothingQuality = 'high'
      c.drawImage(canvas, 0, 0, c.canvas.width, c.canvas.height)
      draw()
      return c.canvas.toDataURL('image/png').split(',')[1]
    }"""
    sent = lambda text=None, size=0: base64.b64decode(ev(as_sent, [text, size]))
    generate('pale line, as sent', sent())
    generate('pale line, as sent, larger', sent(size=2048))
    generate('pale line missing', sent(''), 'artwork missing')
    generate('pale line with other letters', sent('Mild'), 'artwork')
    browser.close()
http.shutdown()
assert not errors, errors
assert not wrong, wrong
print('PASS · generated pictures: matching ones are applied as they came, the others are not')
