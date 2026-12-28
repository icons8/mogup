"""The frame answers a gesture at once: a small print while artwork moves, the full one after it and in every export.
Miniatures and effect tiles never take the prints of the frame. Isolated Chromium, no services, no user profile.
"""
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]


def check(name, value):
    assert value, name
    print('PASS', name, flush=True)


with sync_playwright() as pw:
    browser = pw.chromium.launch(channel='chrome')
    page = browser.new_page(viewport={'width': 1440, 'height': 1000}, offline=True)
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.add_init_script("""(() => {
      const P = WebGL2RenderingContext.prototype, source = P.shaderSource
      P.shaderSource = function(s, text) { return source.call(this, s, text.replace('0.07 * materialParams.d', '0.035')) }
      const read = CanvasRenderingContext2D.prototype.getImageData
      window.reads = []
      CanvasRenderingContext2D.prototype.getImageData = function(x, y, w, h) { reads.push(w * h); return read.apply(this, arguments) }
      window.textures = 0
      const make = P.createTexture, drop = P.deleteTexture
      P.createTexture = function() { textures++; return make.call(this) }
      P.deleteTexture = function(t) { if (t) textures--; return drop.call(this, t) }
    })()""")
    page.goto((ROOT / 'index.html').as_uri())
    page.wait_for_function('window.studioStarted')
    ev = page.evaluate
    assert ev('window.studioStarted.then(Boolean)')

    ev("""() => {
      viewQuality = 'balanced'
      beginProject(startScene('can', null, 1280, 960))
      obj = 0; selected = 'logo'; panel = 'overlay'; redraw()
      window.quiet = () => new Promise(done => {
        let last = '', same = 0
        const look = () => {
          const now = [textures, ...[...document.querySelectorAll('[data-small]')].map(i => i.src.length)].join()
          same = now === last && !render.latePrint() ? same + 1 : 0
          last = now
          same > 8 ? done() : setTimeout(look, 100)
        }
        look()
      })
      window.picture = () => { for (let i = 0; i < 3; i++) draw(false, false); return photo.toDataURL() }
      window.exported = () => { const c = document.createElement('canvas'); paint(cur.s, c, 1280, false, true); return c.toDataURL() }
      window.thumbnail = () => { const c = document.createElement('canvas'); paint(cur.s, c, 550); return c.toDataURL() }
      // The frame of a gesture, as a pointer move makes it.
      window.move = by => { cur.s.items[0].layers.logo.x += by; reads = []; draw(true); return Math.max(0, ...reads) }
    }""")
    ev('quiet()')

    size = ev('models[0].gpu.inkScale')
    check('a still frame has a fine print', size > 1)
    ev('exported()')
    full = ev('models[0].gpu.inkScale')
    check('an export has the full print, the frame takes a smaller one', full == size * 2)
    ev('draw()')
    step = ev('[move(3), move(3), move(3)]')
    check('artwork that moves is printed small', 0 < max(step) < 1.5e6)
    moved = ev('exported()')
    check('an export in the middle of the gesture has the full print', ev('models[0].gpu.inkScale') == full)
    ev('move(3)')
    ev('move(-3)')
    small = ev('thumbnail()')
    check('a saved thumbnail has the print of a still frame', ev('models[0].gpu.inkScale') == size)
    ev('draw()')
    check('the frame after the gesture has its print again', ev('models[0].gpu.inkScale') == size)
    check('the export and the thumbnail are those of a frame at rest', moved == ev('exported()') and small == ev('thumbnail()'))
    ev('draw()')
    check('a turn of the camera keeps the print', ev("""() => {
      cur.s.angle += 4; reads = []; draw(true)
      const kept = models[0].gpu.inkScale; draw()
      return kept
    }""") == size)
    check('a closer look takes the full print, but not in the middle of the gesture', ev("""() => {
      const zoom = cur.s.zoom
      cur.s.zoom = zoom * 3; draw(true)
      const during = models[0].gpu.inkScale; draw()
      const after = models[0].gpu.inkScale
      cur.s.zoom = zoom; draw()
      return [during, after, models[0].gpu.inkScale]
    }""") == [size, full, size])
    check('the frame looks the same with either print', ev("""() => {
      const data = () => { for (let i = 0; i < 3; i++) draw(false, false); return photo.getContext('2d').getImageData(0, 0, photo.width, photo.height).data }
      const one = data(), before = render.draw
      render.draw = (...a) => { a[10] = ''; return before.apply(render, a) }
      const two = data(), scale = models[0].gpu.inkScale
      render.draw = before; draw()
      let seen = 0
      for (let i = 0; i < one.length; i++) seen += Math.abs(one[i] - two[i]) > 12
      return [scale, seen / one.length < 1e-4]
    }""") == [full, True])

    ev('redraw(); quiet()')
    before = ev("""async () => { redraw(); await quiet(); window.held = models[0].gpu.image; return [picture(), textures] }""")
    after = ev("""async () => {
      const was = document.querySelector('.effectGrid img').src
      change((s, o) => { s.ground = '#345678'; o.gloss = 3 })
      await quiet()
      const fresh = document.querySelector('.effectGrid img').src !== was
      const kept = models[0].gpu.image === held
      run('undo')
      await quiet()
      return [fresh, kept && models[0].gpu.image === held, picture(), textures]
    }""")
    check('the tiles follow an edit in the pause after it', after[0])
    check('the tiles and the miniatures leave the print of the frame on the card', after[1])
    check('the frame is the same picture after them', after[2] == before[0])
    check('the models of the small pictures are released', after[3] <= before[1])

    # A hand on its way to a button comes before the pictures that are still to be drawn.
    ev("beginProject(startScene('can', null, 1280, 960)); drawnMiniatures.clear(); redraw(); waiting = smallJobs.size")
    for step in range(12):
        page.mouse.move(600 + step * 10, 500)
        page.wait_for_timeout(50)
    check('no small picture is drawn while the pointer moves', ev('waiting > 0 && smallJobs.size === waiting'))
    ev('quiet()')
    check('they are drawn when it rests', ev('!smallJobs.size'))

    # An edited size is applied when the pointer goes down on another button. That redraws the header.
    ev("run('tab:scene')")
    page.fill('#panel [data-side=w]', '1400')
    box = page.locator('header [data-do=export]').bounding_box()
    page.mouse.move(box['x'] + box['width'] / 2, box['y'] + box['height'] / 2)
    page.mouse.down()
    page.wait_for_function('cur.s.w === 1400')
    page.mouse.up()
    check('Export opens with the click that ends the edit of a size', ev("dlg.open && !!$('#export')"))
    ev('dlg.close()')
    page.wait_for_timeout(50)
    check('and the header follows the edit', ev("!$('header [data-do=undo]').disabled"))

    # An object added or hidden leaves the others as they are, and the picture ends the same as one drawn from nothing.
    ev("""() => {
      beginProject(startScene('mirage', null, 1280, 960))
      window.others = () => models.map(m => [m, m.gpu.image])
      window.same = (a, b) => a.length === b.length && a.every((v, i) => v[0] === b[i][0] && v[1] === b[i][1])
      window.anew = async () => { const s = cur.s; cur.s = startScene('bottle'); draw(); cur.s = s; draw(); await quiet(); return picture() }
    }""")
    for kind in ('can', 'box', 'can'):
        ev(f"run('insert:{kind}')")
    ev('quiet()')
    was = ev('[models.length, picture()]')
    ev('held = others()')
    ev("run('insert:cup')")
    check('an added object leaves the prints of the others', ev('same(others().slice(0, held.length), held)'))
    waits, first = ev('[render.latePrint(), exported()]')
    check('an export right after it waits for no print', waits and not ev('render.latePrint()'))
    ev('draw(); quiet()')
    check('and is the same as a later one', first == ev('exported()'))
    ev('draw(); quiet()')
    check('the frame with it ends as one drawn from nothing', ev('(async () => picture() === await anew())()'))
    ev("run('undo'); quiet()")
    check('undo brings the same frame back', ev('picture()') == was[1])
    ev('held = others()')
    ev("run('visibility:0')")
    check('a hidden object leaves the prints of the others', ev('same(others(), held.slice(1))'))
    ev('quiet()')
    check('the frame without it ends as one drawn from nothing', ev('(async () => picture() === await anew())()'))
    ev("run('undo'); quiet()")
    check('undo shows the hidden object in the same frame', ev('models.length') == was[0] and ev('picture()') == was[1])
    assert not errors, errors
    browser.close()
