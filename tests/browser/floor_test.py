"""A turned object lies on the floor. Isolated Chromium, no services, no user profile.
Usage: python3 tests/browser/floor_test.py [folder for pictures]
"""
import base64
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright


def check(name, value):
    assert value, name
    print('PASS', name, flush=True)


with sync_playwright() as pw:
    browser = pw.chromium.launch(channel='chrome')
    page = browser.new_page(viewport={'width': 1440, 'height': 1000}, offline=True)
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto(Path(__file__).resolve().parents[2].joinpath('index.html').as_uri())
    page.wait_for_function('window.studioStarted')
    ev = page.evaluate
    ev("""() => {
      window.open1 = (kind, item = {}) => {
        const s = startScene(kind)
        Object.assign(s, {floating:false, mode:'studio', bg:6, angle:-20, elev:14})
        Object.assign(s.items[0], {x:0, y:0, z:0, yaw:0, roll:0, pitch:0}, item)
        beginProject(s)
        selectLayer('object')
        draw()
      }
      window.low = (i = 0) => { draw(); return new T.Box3().setFromObject(models[i], true).min.y }
    }""")

    def picture(name):
        if len(sys.argv) > 1:
            data = ev("thumb(copy(cur.s), true)").split(',')[1]
            (Path(sys.argv[1]) / f'{name}.png').write_bytes(base64.b64decode(data))

    for kind in ('can', 'mugClassic', 'phone18Pro', 'laptopAir', 'card90', 'sheetA4', 'ampoule'):
        ev('kind => open1(kind)', kind)
        for turn in ({'roll': 90}, {'roll': 35, 'pitch': 20}, {'pitch': -90, 'scale': .6}):
            ev('turn => applyScenePatch(turn)', turn)
            check(f'{kind} {turn} lies on the floor', abs(ev('low()')) < 1e-3)
            if turn == {'roll': 90}:
                picture('roll90-' + kind)
        ev("applyScenePatch({roll:0, pitch:0, scale:1})")
        check(f'{kind} stands again', abs(ev('low()')) < .02 and abs(ev('current().y')) < .02)

    ev("open1('can'); applyScenePatch({z:1}); applyScenePatch({roll:90})")
    check('a lifted object turns where it is', ev('current().y') == 1 and ev('low()') > .5)
    ev("applyScenePatch({roll:45, z:.5})")
    check('a height given with the turn is kept', ev('current().y') == .5)

    ev("open1('can'); cur.s.floating = true; applyScenePatch({roll:90})")
    check('without a floor the object turns in place', ev('current().y') == 0 and ev('low()') > .5)
    ev("run('stand')")
    check('On floor puts it down', abs(ev('low()')) < 1e-3)
    ev("open1('can', {roll:90}); run('stand')")
    check('On floor puts down an object of an older project', abs(ev('low()')) < 1e-3)

    ev("""() => {
      const s = copy(sets.find(v => v.name === 'Notebook set'))
      beginProject(s)
      window.before = JSON.stringify(cur.s.items)
      run('stand')
    }""")
    check('a flat layout on a desk is not moved', ev('JSON.stringify(cur.s.items) === before'))

    # The mouse goes the same way as the commands.
    for axis in 'xz':
        ev("open1('can'); run('tool:rotate')")
        ring = page.locator(f'[data-handle=spin][data-axis={axis}]').first
        ring.wait_for()
        x, y = ring.evaluate("""ring => {
          const node = ring.querySelector('path') || ring
          const p = node.getPointAtLength(node.getTotalLength() * .12), m = node.getScreenCTM()
          const q = new DOMPoint(p.x, p.y).matrixTransform(m)
          return [q.x, q.y]
        }""")
        page.mouse.move(x, y)
        page.mouse.down()
        page.mouse.move(x + 60, y + 60, steps=6)
        check(f'dragged around {axis}, the object stays on the floor',
              ev('Math.abs(current().roll) + Math.abs(current().pitch) > 5') and abs(ev('low()')) < 1e-3)
        page.mouse.up()
        ev("run('undo')")
        check('undo stands it up', ev('current().y === 0 && !current().roll && !current().pitch'))

    # A small picture takes the shared models from the canvas, and the canvas then uploads its prints again.
    ev("""() => {
      open1('can')
      redraw()
      const draw = paint
      window.small = 0
      paint = (...a) => { if (a[1] !== photo) small++; return draw(...a) }
    }""")
    def small(code):
        # They are drawn in the pause after an action. Do not wait for it here.
        return ev('code => { small = 0; (0, eval)(code); while (smallJobs.size) nextSmall(); return small }', code)
    check('the first turn of a new object keeps its miniature',
          ev("""() => {
            beginProject(startScene('cup'))
            redraw()
            while (smallJobs.size) nextSmall()
            small = 0
            applyScenePatch({roll:30, pitch:10})
            redraw()
            while (smallJobs.size) nextSmall()
            return small
          }""") == 0)
    small("open1('can'); redraw()")
    check('a turned and moved object keeps its miniature',
          small("change((s, o) => Object.assign(o, {yaw:30, x:.4, scale:.8, height:.8}))") == 0)
    check('a new color renews the miniature', small("change((s, o) => { o.color = '#cc3311' })") == 1)
    check('an effect draws its tiles', small("panel = 'overlay'; change(s => { s.overlay = effectLayer('flare') })") == 5)
    check('the color of the effect leaves the tiles', small("change(s => { s.overlay.tint = '#ff0000' })") == 0)
    check('a new background renews the tiles', small("change(s => { s.ground = '#335577' })") == 5)
    off = ev("""() => [...samples, ...variants, ...sets].filter(s => !s.floating)
      .map(s => [s.name, Math.min(...s.items.map(lowestPoint))]).filter(([, low]) => Math.abs(low) > 6e-4)""")
    check('everything of the library that stands or lies touches the floor', not off or print(off))
    check('the floor is no slit away from the sole',
          ev("(() => { open1('can'); draw(); return worldModelBounds().min.y - receiverFloorY() })()") < 5e-4)
    # A flat sheet covers its contact print. Taken from its own lower edge, the print was a strip at one end.
    share = ev("""() => {
      open1('card90', {pitch:-90}); run('stand'); draw()
      const share = lying => {
        const s = surface(256, 256); floorBounds(s, 0, 0, worldModelBounds(), lying)
        const d = s.getImageData(0, 0, 256, 256).data
        let n = 0; for (let i = 0; i < d.length; i += 4) n += d[i] > 100
        return n
      }
      return [share(false), share(true)]
    }""")
    check('a lying card touches the floor along its whole back', share[1] > share[0] * 3 or print(share))
    # Its vertices are read once per pose: not again while it is moved, and again as soon as it turns.
    reads = ev("""() => {
      const m = models[0], feet = () => JSON.stringify(lyingFeet(m).map(f => f.map(v => [v.x, v.z].map(n => +n.toFixed(4)))))
      const count = f => {
        let n = 0
        const undo = m.children.filter(c => c.geometry).map(c => { const a = c.geometry.attributes.position, get = a.getY
          a.getY = function (i) { n++; return get.call(this, i) }; return () => { delete a.getY } })
        f(); undo.forEach(u => u()); return n
      }
      const first = feet(), again = count(feet)
      m.position.x += 1; m.updateMatrix(); m.updateMatrixWorld(true)
      const moved = count(feet), shift = lyingFeet(m)[0][0].x - JSON.parse(first)[0][0][0]
      m.rotation.y += .5; m.updateMatrix(); m.updateMatrixWorld(true)
      return [again, moved, +shift.toFixed(3), count(feet) > 0]
    }""")
    check('the contact of a lying thing is counted once per pose', reads == [0, 0, 1, True] or print(reads))
    # The tail of a shadow runs out without an outline: the height it is blurred by used to jump along a straight line.
    jump = ev("""() => {
      beginProject(copy(samples.find(s => s.name === 'Classic mug'))); cur.s.w = 2000; cur.s.h = 1500; draw()
      paint(cur.s, document.createElement('canvas'), 2000)
      const w = 2000, h = 1500, d = shadowedGround(cur.s, w, h).getContext('2d').getImageData(0, 0, w, h).data
      const at = (x, y) => { const i = (y * w + x) * 4; return d[i] + d[i + 1] + d[i + 2] }, clean = at(5, 5)
      let worst = 0
      for (let y = 4; y < h - 4; y++) for (let x = 4; x < w - 4; x++) for (const b of [at(x + 2, y), at(x, y + 2)]) {
        const a = at(x, y); if (clean - Math.max(a, b) < 4.5) worst = Math.max(worst, Math.abs(a - b) / 3)
      }
      return worst
    }""")
    check('the tail of a shadow has no outline', jump < 3 or print(jump))
    # The models put aside keep their materials. A cubemap that left the cache used to stop the engine for good.
    ev("""() => {
      const look = power => ({sidePanel:true, panelAzimuth:power, panelPower:100, hdri:'roomtone'})
      for (const [i, kind] of ['ampoule', 'budsCase', 'can', 'mugClassic', 'can', 'ampoule', 'budsCase', 'can'].entries()) {
        open1(kind); applyScenePatch(look(i * 7)); draw()
      }
    }""")
    check('scenes with different softboxes follow one another', True)
    assert not errors, errors
    browser.close()
