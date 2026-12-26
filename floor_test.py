"""A turned object lies on the floor. Isolated Chromium, no services, no user profile.
Usage: python3 floor_test.py [folder for pictures]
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
    page.goto(Path(__file__).with_name('index.html').resolve().as_uri())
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
    check('a lifted object keeps its height', abs(ev('low()') - 1) < .02)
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
        return ev('code => { small = 0; (0, eval)(code); return small }', code)
    check('the first turn of a new object keeps its miniature',
          ev("""() => {
            beginProject(startScene('cup'))
            redraw()
            small = 0
            applyScenePatch({roll:30, pitch:10})
            redraw()
            return small
          }""") == 0)
    ev("open1('can'); redraw()")
    check('a turned and moved object keeps its miniature',
          small("change((s, o) => Object.assign(o, {yaw:30, x:.4, scale:.8, height:.8}))") == 0)
    check('a new color renews the miniature', small("change((s, o) => { o.color = '#cc3311' })") == 1)
    check('an effect draws its tiles', small("panel = 'overlay'; change(s => { s.overlay = effectLayer('flare') })") == 5)
    check('the color of the effect leaves the tiles', small("change(s => { s.overlay.tint = '#ff0000' })") == 0)
    check('a new background renews the tiles', small("change(s => { s.ground = '#335577' })") == 5)
    assert not errors, errors
    browser.close()
