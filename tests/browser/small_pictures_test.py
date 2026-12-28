"""Miniatures and effect tiles are kept between edits. They still renew when a file arrives late,
and they are right after a reload and after lost graphics. Isolated Chromium, no services, no user profile.
Pictures that differ after a reload are described and saved: tests/browser/small_pictures_test.py [folder]
"""
import base64
import io
import json
import sys
import tempfile
from pathlib import Path
from PIL import Image, ImageChops
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]


def check(name, value):
    assert value, name
    print('PASS', name, flush=True)


def picture(url):
    return Image.open(io.BytesIO(base64.b64decode(url.split(',', 1)[1]))).convert('RGBA')


def named(pictures):
    canvas, miniature, tiles = pictures
    return {'canvas': canvas, 'miniature': miniature, **{f'tile {i}': t for i, t in enumerate(tiles, 1)}}


# The tiles are JPEG, so one step of colour in a few pixels under them moves whole blocks of 8 x 8.
# Direct3D 11 (RTX 5070) gives such a step in the picture on the object after a reload: at most 7 of 255
# in 2.9 % of a tile, the same at once and later. The tile of another effect differs in more than half of it, by up to 98 and more.
TILE_MOST, TILE_SHARE = 8, .05


def same(when, now, before):
    """The canvas and the miniature are exactly the same, the tiles as close as JPEG keeps them.
    What differs is printed with its size, and both pictures are saved."""
    global out
    now, before = named(now), named(before)
    if now == before:
        print('SAME', when, flush=True)
        return True
    close = now.keys() == before.keys()
    if not close: print('DIFF', when, len(now) - 2, 'tiles, was', len(before) - 2)
    for name in [k for k in before if k in now and now[k] != before[k]]:
        a, b = picture(before[name]), picture(now[name])
        out = out or Path(tempfile.mkdtemp(prefix='mogup-small-pictures-'))
        out.mkdir(parents=True, exist_ok=True)
        file = out / f'{when} {name}'.replace(' ', '-').replace(',', '')
        a.save(f'{file}-was.png')
        b.save(f'{file}-now.png')
        if a.size != b.size:
            close = False
            print('DIFF', when, name, 'size', b.size, 'was', a.size, f'{file}-now.png', flush=True)
            continue
        channels = ImageChops.difference(a, b).split()
        most = channels[0]
        for c in channels[1:]: most = ImageChops.lighter(most, c)
        counts = most.histogram()
        blank = ', one flat colour' if all(lo == hi for lo, hi in b.getextrema()) else ''
        changed, step = sum(counts[1:]), most.getextrema()[1]
        jpeg = name.startswith('tile') and step <= TILE_MOST and changed <= TILE_SHARE * a.width * a.height
        close = close and jpeg
        print('JPEG' if jpeg else 'DIFF', when, name, f'{changed} of {a.width * a.height} pixels, at most {step} of 255, '
              f'{sum(counts[3:])} above 2{blank}', f'{file}-now.png', flush=True)
    return close


out = Path(sys.argv[1]) if len(sys.argv) > 1 else None


with sync_playwright() as pw:
    browser = pw.chromium.launch(channel='chrome')
    page = browser.new_page(viewport={'width': 1440, 'height': 1000}, offline=True)
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    ev = page.evaluate
    # The final pass adds noise that changes with every frame. Hold it still to compare the pictures exactly.
    page.add_init_script("""(() => {
      const P = WebGL2RenderingContext.prototype, source = P.shaderSource
      P.shaderSource = function(s, text) {
        const held = text.replace('0.07 * materialParams.d', '0.035')
        if (held !== text) window.noiseHeld = true
        return source.call(this, s, held)
      }
    })()""")

    def ready():
        page.wait_for_function('window.studioStarted')
        assert ev('window.studioStarted.then(Boolean)')
        ev("""() => {
          viewQuality = 'balanced'
          const draw = paint
          window.small = 0
          paint = (...a) => { if (a[1] !== photo) small++; return draw(...a) }
          // The held noise still changes once after a scene is opened.
          window.view = () => { for (let i = 0; i < 3; i++) window.draw(false, false); return photo.toDataURL() }
          // They are drawn in the pause after an action. Do not wait for it here.
          const pause = () => { while (smallJobs.size) nextSmall() }
          window.tiles = () => (pause(), [...document.querySelectorAll('.effectGrid img')].map(i => i.src))
          window.mini = () => (pause(), document.querySelector('#series .sceneItem img').src)
          window.show = (s, tab) => { beginProject(s); obj = 0; panel = tab; redraw() }
          // The same scene from nothing: a new object has no kept picture, and a changed print is drawn again.
          window.fresh = () => {
            const s = copy(cur.s), tab = panel, other = copy(s)
            for (const o of other.items) { o.color = '#010203'; o.logo = 'x'; o.caption = '' }
            show(other, tab)
            show(s, tab)
            return [view(), mini(), tiles()]
          }
        }""")

    page.goto((ROOT / 'index.html').as_uri())
    ready()

    # The Cyrillic part of Inter loads only when a print first uses it.
    first = ev("""() => {
      const s = startScene('box')
      Object.assign(s.items[0], {logo:'\\u041f\\u0440\\u0438\\u0432\\u0435\\u0442', caption:''})
      s.items[0].layers.logo.font = 'Inter'
      show(s, 'overlay')
      window.loads = fontLoads
      return [view(), mini(), tiles()]
    }""")
    page.wait_for_function('fontLoads > loads')
    late = ev('[view(), mini(), tiles()]')
    check('a font that arrives late renews the frame, the miniature and the tiles',
          late[0] != first[0] and late[1] != first[1] and all(a != b for a, b in zip(late[2], first[2])))
    check('they are the pictures of a scene opened with the font', late == ev('fresh()'))

    # The pack of coatings is a separate file.
    first = ev("""() => {
      const s = startScene('can')
      setCatalog(s.items[0], 'turned')
      show(s, 'overlay')
      return [view(), mini(), tiles()]
    }""")
    pack = json.loads((ROOT / 'assets/catalog-finish-pack.json').read_text())['programs']
    late = ev("""programs => {
      if (catalogPack) throw Error('the pack is already here')
      catalogPack = programs.map(v => Uint8Array.from(atob(v), c => c.charCodeAt(0)))
      redraw()
      return [view(), mini(), tiles()]
    }""", pack)
    check('a coating that arrives late renews the frame, the miniature and the tiles',
          late[0] != first[0] and late[1] != first[1] and all(a != b for a, b in zip(late[2], first[2])))
    check('they are the pictures of a scene opened with the coating', late == ev('fresh()'))

    # A project can name an environment that is downloaded later.
    first = ev("""() => {
      const s = startScene('can')
      s.hdri = 'late'
      s.items[0].metal = 100
      show(s, 'overlay')
      return [view(), tiles()]
    }""")
    late = ev("""() => {
      studioMaps.late = studioMaps.strip
      redraw()
      return [view(), tiles()]
    }""")
    check('an environment that arrives late renews the frame and the tiles',
          late[0] != first[0] and all(a != b for a, b in zip(late[1], first[1])))

    # A picture on the object and a photo behind it, stored and read back with the Effect panel open.
    ev("""async () => {
      const print = surface(600, 400), back = surface(900, 700)
      print.fillStyle = '#d02040'; print.fillRect(0, 0, 600, 400)
      back.fillStyle = '#103c9f'; back.fillRect(0, 0, 450, 700)
      back.fillStyle = '#e0b030'; back.fillRect(450, 0, 450, 700)
      const id = '\\u0000asset' + uploads.size, bg = bgNames.length, picture = await createImageBitmap(print.canvas)
      picture.filename = 'print.png'
      uploads.set(id, picture)
      bgNames.push('Photo')
      customImages.set(bg, await createImageBitmap(back.canvas))
      const s = startScene('box')
      Object.assign(s, {bg, mode:'photo'})
      s.items[0].logo = id
      show(s, 'overlay')
    }""")
    page.wait_for_function('!dirty && !writing && !failure')
    index = ev('projects.indexOf(project)')
    opened = "i => { run('project:' + i); if (page !== 'editor') { cur = project.frames[0]; page = 'editor' } obj = 0; panel = 'overlay'; redraw(); return [view(), mini(), tiles()] }"
    before = ev(opened, index)

    # At once and 2 seconds later: a picture that comes late is wrong only the first time.
    def reopened(when):
        now = ev(opened, index)
        page.wait_for_timeout(2000)
        return [same(when + ', at once', now, before), same(when + ', 2 s later', ev('[view(), mini(), tiles()]'), before)]

    print('GRAPHICS', ev("""() => {
      const gl = render.canvas.getContext('webgl2'), info = gl.getExtension('WEBGL_debug_renderer_info')
      return gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER)
    }"""), '· noise held' if ev('!!window.noiseHeld') else '· NOISE NOT HELD', flush=True)
    page.reload()
    ready()
    after_reload = reopened('reload')

    # The studio keeps the last frame when the graphics are lost, and a reload brings everything back.
    ev("render.canvas.getContext('webgl2').getExtension('WEBGL_lose_context').loseContext()")
    page.wait_for_function('render.unavailable()')
    ev("change((s, o) => { o.yaw = 20 }); run('undo')")
    check('lost graphics are reported', ev("!!document.querySelector('#rtSetup').textContent"))
    page.wait_for_function('!dirty && !writing && !failure')
    page.reload()
    ready()
    after_loss = reopened('lost graphics')
    # Checked together, so that one run describes both.
    check('a reopened project shows its pictures at once', all(after_reload))
    check('lost graphics leave no empty pictures after a reload', all(after_loss))
    check('and an edit shows at once', ev("""() => {
      const was = [view(), mini(), tiles()]
      change((s, o) => { o.color = '#22aa66' })
      const now = [view(), mini(), tiles()]
      run('undo')
      return was[0] !== now[0] && was[1] !== now[1] && now[2].every((t, i) => t !== was[2][i]) &&
        JSON.stringify([view(), mini(), tiles()]) === JSON.stringify(was)
    }"""))
    assert not errors, errors
    browser.close()
