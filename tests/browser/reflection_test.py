"""Offline reflection regression. Run: python3 tests/browser/reflection_test.py (Playwright, Chrome, Pillow)."""
from pathlib import Path
import base64
from io import BytesIO

from PIL import Image, ImageChops, ImageStat
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]


def decode(data):
    return Image.open(BytesIO(base64.b64decode(data.split(',', 1)[1]))).convert('RGBA')


def region(image):
    # Visible right-hand face of the central can, excluding the adjacent can.
    w, h = image.size
    return image.crop((round(w * .618), round(h * .36), round(w * .63), round(h * .66))).convert('RGB')


def distance(a, b):
    diff = ImageChops.difference(region(a), region(b))
    return sum(ImageStat.Stat(diff).mean) / 3


with sync_playwright() as playwright:
    browser = playwright.chromium.launch(channel='chrome')
    page = browser.new_page(viewport={'width': 1440, 'height': 920}, device_scale_factor=2, offline=True)
    page.goto((ROOT / 'index.html').as_uri())
    page.wait_for_function('window.studioStarted')
    page.evaluate('beginProject(sets[0])')
    assert page.evaluate("environmentId(cur.s) === 'roomtone' && !cur.s.reflections")
    items = page.evaluate('cur.s.items')
    page.click('[data-do="popup:light"]')
    assert page.locator('.popover [data-do="optics:soft"].on').count() == 1
    for mode, flag in [('detail', True), ('off', False), ('soft', None)]:
        page.click(f'.popover [data-do="optics:{mode}"]')
        assert page.evaluate('cur.s.optics') is flag
        assert page.locator(f'.popover [data-do="optics:{mode}"].on').count() == 1
    frames = []
    for preset, env in [('contour', 'strip'), ('window', 'daylight'), ('studio', 'bank')]:
        page.click(f'.popover [data-do="look:{preset}"]')
        assert page.evaluate('environmentId(cur.s)') == env
        assert page.evaluate('cur.s.items') == items
        assert page.evaluate("$('.popover').scrollWidth <= $('.popover').clientWidth + 1")
        frames.append(decode(page.evaluate('photo.toDataURL()')).convert('RGB'))
    for left, right in zip(frames, frames[1:] + frames[:1]):
        assert sum(ImageStat.Stat(ImageChops.difference(left, right)).mean) / 3 > 5
    # Moving the camera or rotating the IBL must reuse the same world-space shadow.
    # A light or caster move must refresh it, even after a transparent export.
    assert page.evaluate('''() => {
      const f = copy(cur.s), c = surface(800,600)
      applyLightPreset(f, 'window')
      Object.assign(f, {ground:'#d5bc9e',angle:42,elev:29,zoom:.8,tintShadows:false})
      const proto = Filament.Renderer.prototype, capture = proto.renderStandaloneView
      let passes = 0
      proto.renderStandaloneView = function(view) { passes++; return capture.call(this, view) }
      try {
        // The middle of the shadow, wherever the light throws it: the floor there loses about 70 of 255 to the object.
        const pixels = () => c.getImageData(0,0,800,600).data
        paint({...f,floating:true},c.canvas,800)
        const bare = pixels()
        paint(f,c.canvas,800)
        const lit = pixels()
        paint(f,c.canvas,800,true,true)
        const own = pixels()
        let at = 0
        const off = i => Math.abs(bare[i] - lit[i] - 70)
        for (let i = 0; i < lit.length; i += 4) if (!own[i+3] && off(i) < off(at)) at = i
        paint(f,c.canvas,800)
        const sample = () => c.getImageData(at/4%800,Math.floor(at/3200),1,1).data
        const [shadow, , blue] = sample()
        // A neutral black overlay loses the warm floor's channel separation.
        if (shadow - blue < .8 * (bare[at] - bare[at+2]) * shadow / bare[at]) return false
        paint({...f,floating:true},c.canvas,800)
        if (sample()[0] - shadow < 40) return false
        paint(f,c.canvas,800,true,true)
        if (sample()[3] || passes !== 1) return false
        f.angle += 30
        f.iblAngle = 40
        paint(f,c.canvas,800,false,false,true)
        if (passes !== 1) return false
        f.direction = 25
        paint(f,c.canvas,800)
        if (passes !== 2) return false
        f.items[0].x += .2
        paint(f,c.canvas,800)
        if (passes !== 3) return false
        // A glass cup must transmit light without washing out the box's shadow.
        const pair = copy(cur.s)
        applyLightPreset(pair, 'window')
        Object.assign(pair, {ground:'#d5bc9e',angle:42,elev:29,zoom:.8,tintShadows:false})
        pair.items[1].glass = true
        paint(pair,c.canvas,800)
        const cup = () => c.getImageData(640,474,1,1).data[0]
        const glass = cup()
        if (Math.abs(sample()[0] - shadow) > 6 || glass - shadow < 20) return false
        pair.items[0].hidden = true
        paint(pair,c.canvas,800)
        return Math.abs(cup() - glass) < 6
      } finally {
        proto.renderStandaloneView = capture
        draw()
      }
    }''')
    page.click('.popover [data-do="popup:light"]')
    page.mouse.move(500, 340)
    page.keyboard.down('Alt')
    page.mouse.down()
    page.mouse.move(511, 340)
    first = page.evaluate('cur.s.angle')
    page.mouse.move(512, 340)
    assert 0 < abs(page.evaluate('cur.s.angle') - first) < 1
    page.mouse.up()
    page.keyboard.up('Alt')
    # The sRGB label and the same colour passed as a linear tint must shade alike.
    assert page.evaluate('''() => {
      const o = {...item('cup', 0, false), color:'#808080'}
      beginProject(shot('Gray', 'cup', 0, 6, {items:[o]}))
      const body = models[0].gpu.mats[0]
      const sample = printed => {
        body.setFloatParameter('printed', printed)
        draw()
        return photo.getContext('2d').getImageData(photo.width/2, photo.height/2, 8, 8).data
      }
      const label = sample(1), tint = sample(0)
      body.setFloatParameter('printed', 1)
      return Math.abs(new T.Color(o.color).r - .21586) < .0001 &&
        label.every((v,i) => Math.abs(v - tint[i]) < 4)
    }''')
    page.evaluate('''() => {
      const s = copy(sets.find(s => s.name === 'Three flavors'))
      Object.assign(s, {angle: 0, elev: -16, zoom: .88, ground: '#fbfbfb', floating: true, look: 'studio', hdri: 'rim', reflections: true, optics:false})
      s.items.forEach((o, i) => Object.assign(o, {color: ['#ffffff', '#22f5bd', '#ee408e'][i],
        gloss: 64, metal: 32, roll: [0, -17, 14][i], logo: mogupBlack, art: false, caption: ''}))
      beginProject(s)
      viewQuality = 'balanced'
      window.reflectionExport = document.createElement('canvas')
    }''')

    def capture(color, mode):
        return decode(page.evaluate('''([color, mode]) => {
          cur.s.items[2].color = color
          if (mode === 'export') {
            paint(cur.s, window.reflectionExport, 1800, true, true, false, true)
            return window.reflectionExport.toDataURL()
          }
          draw(mode === 'motion')
          return photo.toDataURL()
        }''', [color, mode]))

    results = {}
    for mode in ('viewport', 'export', 'motion'):
        a = capture('#ee408e', mode)
        b = capture('#125cfa', mode)
        again = capture('#ee408e', mode)
        page.evaluate('cur.s.angle = 32')
        capture('#125cfa', mode)
        page.evaluate('cur.s.angle = 0')
        restored = capture('#ee408e', mode)
        results[mode] = (distance(a, b), distance(a, again), distance(a, restored))
        if mode == 'export':
            assert a.size == (1800, 1350), a.size
            assert a.getpixel((0, 0))[3] == 0 and a.getpixel((1799, 1349))[3] == 0, 'export background is not transparent'
    # Exercise every auxiliary material in the reflection pass, including
    # BodySticker on a laptop and a flexible sheet. A missing variant aborts WASM.
    page.evaluate('''() => {
      for (const kind of ['laptopThinkPad', 'sheetA4', 'nalgene', 'keyHeart']) {
        const scene = startScene(kind)
        scene.items.push({...item('can'), x: 1.8})
        paint(scene, reflectionExport, 720, true, true)
      }
    }''')
    page.evaluate('cur.s.items[0].glass = true')
    glass = capture('#ee408e', 'export')
    assert 10 < glass.getpixel((900, 355))[3] < 245, 'glass lost translucency'
    # Soft reflections follow the neighbour during motion, even without metallic paint.
    page.evaluate('''() => {
      const s = cur.s
      delete s.optics
      Object.assign(s, {reflections:false, elev:9, zoom:.85, hdri:'bank'})
      s.items.forEach((o,i) => Object.assign(o, {glass:false, metal:0, gloss:42, roll:0, z:.2, x:[0,-1.84,1.84][i]}))
      Object.assign(s.items[0], {color:'#81858b'})
    }''')
    def satin_difference(mode):
        difference = ImageChops.difference(capture('#ff5522', mode), capture('#1166ff', mode)).convert('RGB')
        w, h = difference.size
        patch = difference.crop((round(.588*w), round(.32*h), round(.615*w), round(.68*h)))
        return sum(ImageStat.Stat(patch).mean) / 3

    for mode in ('viewport', 'motion', 'export'):
        assert satin_difference(mode) > 4, mode
    page.evaluate('cur.s.items[0].gloss = 6')
    assert satin_difference('viewport') < 1
    page.evaluate('Object.assign(cur.s.items[0], {gloss:42}); cur.s.optics = false')
    assert satin_difference('viewport') < 1
    # A neighbour stays in the metal during camera motion. Rebuild the probes
    # after a paint change, never on orbit or while dragging an object.
    assert page.evaluate('''() => {
      const f = cur.s
      Object.assign(f, {reflections:false, optics:true, elev:14, zoom:.8, hdri:'bank'})
      f.items.forEach(o => Object.assign(o, {glass:false, metal:95, gloss:86, roll:0}))
      const proto = Filament.Renderer.prototype, capture = proto.renderStandaloneView
      let passes = 0
      proto.renderStandaloneView = function(view) { passes++; return capture.call(this, view) }
      try {
        draw()
        if (passes !== 18) return false
        f.angle += 20
        draw(true)
        f.angle -= 20
        draw()
        if (passes !== 18 || !models[0].gpu.probe) return false
        f.items[2].color = '#fa0410'
        draw(true)
        if (passes !== 18 || models[0].gpu.probe) return false
        draw()
        return passes === 36
      } finally { proto.renderStandaloneView = capture }
    }''')
    warm = capture('#fa0410', 'motion')
    capture('#125cfa', 'viewport')
    cool = capture('#125cfa', 'motion')
    assert distance(warm, cool) > 3, distance(warm, cool)
    # Compare refraction to the exact same glass with the extra pass off.
    def through_glass(strength, blur=0, photo=False):
        return decode(page.evaluate('''([strength, blur, photo]) => {
          const f = copy(sets[0])
          Object.assign(f, {angle:38, elev:14, zoom:.84})
          Object.assign(f.items[1], {glass:true, color:'#effffe', gloss:95, metal:0, refraction:strength, glassBlur:blur})
          if (photo) {
            const c = surface(800,600)
            c.fillStyle = '#fff'
            c.fillRect(0,0,800,600)
            c.fillStyle = '#101010'
            for (let x = 0; x < 800; x += 32) c.fillRect(x,0,16,600)
            f.items[0].hidden = true
            Object.assign(f, {mode:'photo', bg:'test-stripes'})
            customImages.set(f.bg, c.canvas)
          }
          paint(f, reflectionExport, 800, false, photo)
          return reflectionExport.toDataURL()
        }''', [strength, blur, photo])).convert('RGB')

    diff = ImageChops.difference(through_glass(0), through_glass(80))
    assert sum(ImageStat.Stat(diff.crop((445,345,521,475))).mean) > 15
    diff = ImageChops.difference(through_glass(0), through_glass(0, 100))
    assert sum(ImageStat.Stat(diff.crop((445,345,521,475))).mean) > 15
    # Blur works independently of refraction, without softening ink or the rest of the photo.
    sharp, soft = (through_glass(0, blur, True) for blur in [0, 100])
    window = (415,355,480,450)
    assert ImageStat.Stat(soft.crop(window)).stddev[0] < ImageStat.Stat(sharp.crop(window)).stddev[0] / 2
    diff = ImageChops.difference(sharp, soft)
    for rect in [(50,50,230,220), (381,399,397,457)]:
        assert max(ImageStat.Stat(diff.crop(rect)).mean) < 4
    page.close()
    browser.close()

errors = []
for mode, (change, history, previous_view) in results.items():
    print(f'{mode}: color change={change:.4f}, return to original={history:.4f}, after another view={previous_view:.4f}')
    if mode != 'motion' and change <= max(.5, history * 2):
        errors.append(f'{mode}: no detectable mutual reflection beyond rendering noise')
    if history > max(1.0, change * .4):
        errors.append(f'{mode}: previous color persists after restoring the original')
    if previous_view > max(1.0, history * 2):
        errors.append(f'{mode}: previous camera view leaks into current view')
    if mode == 'motion' and change > max(1.0, history * 2):
        errors.append('motion: color change affects central can (expected IBL only)')
assert not errors, '\n'.join(errors)
