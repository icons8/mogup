"""Relief in the live 3D view: with the key light above, a raised mark is bright on top and dark below."""
import base64
from io import BytesIO
from pathlib import Path

from PIL import Image, ImageChops, ImageStat
from playwright.sync_api import sync_playwright


def decode(data):
    return Image.open(BytesIO(base64.b64decode(data.split(',', 1)[1]))).convert('L')


def edges(up, down):
    """Brightness of the upper edge minus the lower edge of the mark, for the raised and the pressed picture."""
    box = ImageChops.difference(up, down).point(lambda v: 255 if v > 6 else 0).getbbox()
    assert box, 'no relief in the picture'
    left, top, right, bottom = box
    side, band = (right - left) // 4, max(2, (bottom - top) // 12)
    mean = lambda image, y: ImageStat.Stat(image.crop((left + side, y, right - side, y + band))).mean[0]
    return [mean(image, top) - mean(image, bottom - band) for image in (up, down)]


with sync_playwright() as pw:
    browser = pw.chromium.launch(channel='chrome')
    page = browser.new_page(viewport={'width': 1440, 'height': 920}, offline=True)
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto(Path(__file__).resolve().parents[2].joinpath('index.html').as_uri())
    page.wait_for_function('window.studioStarted')
    page.evaluate("""() => {
      const square = document.createElement('canvas'), round = document.createElement('canvas')
      square.width = square.height = 256
      square.getContext('2d').fillRect(16, 16, 224, 224)
      round.width = 1024
      round.height = 512
      const c = round.getContext('2d'), hill = c.createRadialGradient(512, 256, 60, 512, 256, 150)
      hill.addColorStop(0, '#fff')
      hill.addColorStop(1, '#000')
      c.fillStyle = hill
      c.fillRect(0, 0, 1024, 512)
      const pit = document.createElement('canvas')
      pit.width = 1024
      pit.height = 512
      const p = pit.getContext('2d')
      p.filter = 'invert(1)'
      p.drawImage(round, 0, 0)
      uploads.set('square', square)
      uploads.set('hill', round)
      uploads.set('pit', pit)
      window.picture = (kind, item, press, traced) => {
        const s = startScene(kind, 'square', 1200, 900), o = s.items[0]
        s.items = [o]
        Object.assign(s, {mode: 'studio', look: 'product', direction: 0, keyHeight: 60, angle: 0, elev: 0})
        Object.assign(o, {yaw: 0, pitch: 0, roll: 0}, item)
        if (item.textileId) selectTextile(o, item.textileId)
        if (press) o.layers.logo.press = {v: 1, depth: press, shoulder: .35, fill: 0, profile: 'solid'}
        const canvas = document.createElement('canvas')
        paint(s, canvas, 1200)
        if (!traced) return canvas.toDataURL()
        render.draw(s, 1200, 900, null, false, null, false, false, true)
        const c = canvas.getContext('2d')
        c.fillStyle = '#999'
        c.fillRect(0, 0, canvas.width, canvas.height)
        c.drawImage(render.canvas, 0, 0, canvas.width, canvas.height)
        return canvas.toDataURL()
      }
    }""")
    picture = lambda *args: decode(page.evaluate('args => picture(...args)', args))
    wrong = []
    for name, kind, item, traced in (
            ('card', 'card90', {}, False), ('card under ray tracing', 'card90', {}, True),
            # A light cloth, whatever color the library gives the bag: the same relief is weaker on a dark one.
            ('fabric', 'toteCotton', {'textileId': 'jersey', 'color': '#ffadd0'}, False)):
        up, down = edges(picture(kind, item, .25, traced), picture(kind, item, -.25, traced))
        print(name, round(up, 1), round(down, 1), flush=True)
        if up - down < 4:  # the folds of cloth are in both pictures and cancel out
            wrong.append(name)
    height = lambda key: picture('card90', {'heightMap': key, 'bump': 60}, 0, False)
    up, down = edges(height('hill'), height('pit'))
    print('height map', round(up, 1), round(down, 1), flush=True)
    if up - down < 4:
        wrong.append('height map')
    # The first cell of Raised cells has its centre in the corner: right of it and below it a raised normal leans right and down.
    raised, inset = page.evaluate("""() => [55, -55].map(bubbleDepth => {
      const o = {...startScene('card90', undefined, 1200, 900).items[0], bubbleRelief: true, bubbleSize: 18, bubbleDepth}
      return [...bubbleReliefAtlas(o, null).data.slice((8 * 1024 + 8) * 4)].slice(0, 2).map(v => v - 127.5)
    })""")
    print('raised cells', raised, inset, flush=True)
    if not (raised[0] > 1 and raised[1] < -1 and inset[0] < -1 and inset[1] > 1):
        wrong.append('raised cells')
    assert not wrong, 'relief the wrong way round: ' + ', '.join(wrong)
    assert not errors, errors
    browser.close()
