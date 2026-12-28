"""The floor stays where it is, objects stop at it: by mouse, slider, insert, replace, agent, undo and redo.
Isolated Chromium, no services, no user profile.
Usage: python3 tests/browser/floor_rule_test.py [index.html of another copy]
"""
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright

failed = []


def check(name, value, seen=''):
    print('PASS' if value else 'FAIL', name, '' if value else seen, flush=True)
    if not value:
        failed.append(name)


with sync_playwright() as pw:
    browser = pw.chromium.launch(channel='chrome', args=['--use-angle=metal'])
    page = browser.new_page(viewport={'width': 1440, 'height': 1000}, offline=True)
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    index = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parents[2].joinpath('index.html')
    page.goto(index.resolve().as_uri())
    page.wait_for_function('window.studioStarted')
    ev = page.evaluate
    setup = """() => {
      window.open1 = (items, scene = {}, picked = 0) => {
        const s = startScene('can'), first = s.items[0]
        Object.assign(s, {floating:false, mode:'studio', bg:6, angle:-20, elev:8}, scene)
        s.items = items.map(o => ({...(o.kind ? startScene(o.kind).items[0] : copy(first)), x:0, y:0, z:0, yaw:0, roll:0, pitch:0, ...o}))
        beginProject(s)
        obj = picked
        selectLayer('object')
        draw()
      }
      window.low = (i = obj) => lowestPoint(cur.s.items[i])
      window.ground = () => { draw(); return receiverFloorY(undefined, cur.s) + .0001 }
      window.scene = () => JSON.stringify(cur.s)
      // A point of the object itself: a press on its artwork would move the artwork.
      window.spot = () => {
        const b = itemBox(current()), r = photo.getBoundingClientRect(), p = b.getCenter(new T.Vector3()).project(camera)
        const x = r.x + (p.x + 1) / 2 * r.width, y = r.y + (1 - p.y) / 2 * r.height
        for (let far = 0; far < 200; far += 10) for (const [dx, dy] of [[0, far], [0, -far], [far, 0], [-far, 0]]) {
          const hit = pick(x + dx, y + dy), handle = document.elementFromPoint(x + dx, y + dy)?.closest('[data-handle],[data-do]')
          if (hit?.index === obj && hit.layer === 'object' && (!handle || handle.classList.contains('interior'))) return [x + dx, y + dy]
        }
      }
      window.slide = (key, values) => {
        const el = document.createElement('input')
        Object.assign(el, {type:'range', min:-1000, max:1000, step:'any'})
        el.dataset.bind = key
        const label = document.createElement('label')
        label.innerHTML = '<output></output>'
        $('#panel').append(label, el)
        const seen = []
        for (const v of values) { el.value = v; el.dispatchEvent(new Event('input', {bubbles:true})); seen.push([current().y, low()]) }
        el.dispatchEvent(new Event('change', {bubbles:true}))
        return seen
      }
    }"""
    ev(setup)
    near = lambda a, b, by=1e-3: abs(a - b) < by

    def drag(steps, start=None):
        """The pointer goes through {steps}, and the height of the object and of the floor is read at each."""
        x, y = start or ev('spot()')
        page.mouse.move(x, y)
        page.mouse.down()
        seen = []
        for dx, dy in steps:
            page.mouse.move(x + dx, y + dy)
            seen.append((ev('low()'), ev('ground()')))
        page.mouse.up()
        return seen

    def ring(axis):
        node = page.locator(f'[data-handle=spin][data-axis={axis}]').first
        node.wait_for()
        return node.evaluate("""ring => {
          const node = ring.querySelector('path') || ring
          const p = node.getPointAtLength(node.getTotalLength() * .12), m = node.getScreenCTM()
          const q = new DOMPoint(p.x, p.y).matrixTransform(m)
          return [q.x, q.y]
        }""")

    # The mouse.
    ev('open1([{}])')
    seen = drag([(0, d) for d in range(10, 260, 10)] + [(0, 240), (0, 220)])
    check('pulled down, the object stops at the floor', all(near(v[0], 0) for v in seen[:25]))
    check('and the floor stays', all(near(v[1], 0) for v in seen))
    check('pulled back up, it goes at once', seen[-2][0] > .01 and seen[-1][0] > seen[-2][0])
    ev('open1([{}])')
    lifted = drag([(0, -40), (0, -80)])[-1][0]
    check('lifted, it stays in the air', lifted > .2 and near(ev('low()'), lifted, 1e-6) and near(ev('ground()'), 0))
    before = ev('scene()')
    seen = drag([(0, 100), (0, 300)])
    check('from the air it comes down to the floor', near(seen[-1][0], 0) and near(ev('ground()'), 0))
    after = ev('scene()')
    ev("run('undo')")
    check('one undo takes back the drag and the stop', ev('scene()') == before)
    ev("run('redo')")
    check('redo brings both again', ev('scene()') == after)
    ev('open1([{}], {elev:50})')
    seen = drag([(0, 30), (0, 60), (0, 90)])
    check('seen from above, it slides along the floor', all(near(v[0], 0) and near(v[1], 0) for v in seen) and ev('Math.abs(current().z) > .05'), (seen, ev('[current().x, current().y, current().z, selected]')))
    for scene in ({'projection': 'orthographic'}, {'elev': -15}, {'cameraRoll': 20}, {'bg': 0, 'mode': 'photo'}):
        ev('scene => open1([{}], scene)', scene)
        seen = drag([(0, 60), (0, 140), (0, 220)])
        check(f'the floor holds with {scene}', all(v[0] > -1e-3 and near(v[1], 0) for v in seen))

    ev("open1([{y:.8}]); run('tool:rotate')")
    drag([(20, 20), (60, 60)], ring('z'))
    check('turned in the air, it stays there', ev('current().y') == .8 and abs(ev('current().roll')) > 5 and near(ev('ground()'), 0))
    ev("open1([{y:.02}]); run('tool:rotate')")
    seen = drag([(d, d) for d in range(2, 24, 2)] + [(0, 0)], ring('z'))
    check('turned right above the floor, its edge lies on it', near(min(seen)[0], 0) and all(near(v[1], 0) for v in seen), seen)
    check('turned back in the same drag, it is where it was', near(seen[-1][0], .02, 2e-3), seen)
    ev("open1([{}]); run('tool:rotate')")
    seen = drag([(20, 20), (60, 60)], ring('z'))
    check('turned on the floor, it stays on it', all(near(v[0], 0) and near(v[1], 0) for v in seen))
    # Turned around itself and then tilted, back and forth through the history.
    ev("open1([{y:.02}, {x:2}]); run('tool:rotate')")
    states = [ev('scene()')]
    for axis in 'yz':
        ev("selectLayer('object'); run('tool:rotate')")
        drag([(20, 20), (50, 50)], ring(axis))
        states.append(ev('scene()'))
    check('a turn and a tilt are two steps', len(set(states)) == 3)
    back = [ev("(run('undo'), scene())") for _ in 'yz']
    check('undo returns the object, step by step', back == states[1::-1] and near(ev('ground()'), 0))
    again = [ev("(run('redo'), scene())") for _ in 'yz']
    check('redo brings the same places', again == states[1:] and near(ev('ground()'), 0), (again, states[1:]))

    # The sliders.
    ev('open1([{}])')
    check('in another size it stands', all(near(v[1], 0) for v in ev("slide('scale', [.8, 1.4, .6])")))
    ev('open1([{roll:40, y:1.5}])')
    air = ev("slide('height', [1.1, 1.2])")
    ev("open1([{roll:40}]); settle(cur.s, current(), 0, true)")
    check('a tilted one stays on the floor in another size', all(near(v[1], 0) for v in ev("slide('scale', [.7, 1.3])")))
    check('in another size it stays in the air', all(v[0] == 1.5 for v in air))
    ev("open1([{kind:'sheetA4', pitch:-90}]); settleScene(cur.s)")
    check('a sheet bends above the floor', all(v[1] > -1e-3 for v in ev("slide('bendX', [30, 80, 20])")) and near(ev('ground()'), 0))

    # On floor, insert, replace.
    for y in (.8, -.5):
        ev('y => open1([{y}], {floating:true})', y)
        ev("run('stand')")
        check(f'On floor from {y} leaves no gap', near(ev('low()'), 0, 2e-4) and near(ev('ground()'), 0, 2e-4))
    ev("open1([{}, {x:1.6, y:.9}]); run('insert:mugClassic')")
    check('a new object is put on the floor', near(ev('low()'), 0) and ev('cur.s.items.length') == 3)
    check('and lifts or lowers nobody', ev('cur.s.items[1].y') == .9)
    ev("open1([{y:-.4}, {x:2, y:-.4}]); run('insert:mugClassic')")
    check('in an old scene it stands on the floor of the others', near(ev('low()'), -.4) and near(ev('ground()'), -.4))
    for y in (0, .7):
        ev("y => { open1([{y}, {x:2}]); run('swap:cup') }", y)
        check(f'replaced at {y}, it keeps its height', near(ev('low()'), y, 2e-3) and ev("current().kind") == 'cup')

    # The agent.
    ev('open1([{}]); applyScenePatch({z:-1})')
    check('the agent does not push it under the floor', near(ev('low()'), 0) and near(ev('ground()'), 0))
    ev('open1([{}]); applyScenePatch({z:1}); applyScenePatch({roll:90})')
    check('the agent lifts it and turns it in the air', ev('current().y') == 1)
    ev('applyScenePatch({floating:false, elev:12})')
    check('a state sent back leaves it in the air', ev('current().y') == 1)
    ev('applyScenePatch({z:0})')
    check('asked for the floor, it lies on it', near(ev('low()'), 0))
    ev('open1([{y:.6}]); change(s => editSceneCopy(s, {edits:[{object:1, duplicate:true}]}, 0))')
    check('a copy of a lifted object stands on the floor', ev('cur.s.items.length') == 2 and near(ev('low(1)'), 0) and ev('cur.s.items[0].y') == .6)

    # A pile moves as one.
    ev("""() => {
      open1([{kind:'can'}, {kind:'cup'}])
      cur.s.items[1].y = itemBox(cur.s.items[0]).max.y
      window.over = () => +(cur.s.items[1].y - cur.s.items[0].y).toFixed(5)
      window.was = over()
    }""")
    ev('change((s, o) => { o.roll = 20 })')
    check('a tilted base lifts what is on it by as much', near(ev('low(0)'), 0) and ev('current().y > .01 && over() === was'))
    ev('change((s, o) => { s.items[0].y += .5; s.items[1].y += .5 }); window.was = over()')
    ev("run('stand')")
    check('On floor puts down the pile as one', near(ev('Math.min(low(0), low(1))'), 0) and near(ev('over()'), ev('was'), 1e-4))

    # Projects from before.
    ev("open1([{y:-.4}, {x:2, y:.3}]); window.was = scene(); draw(); redraw()")
    check('an old scene opens as it was', ev('scene() === was') and near(ev('ground()'), -.4))
    ev('change(s => { s.angle += 20; s.ground = "#335577" })')
    check('its camera and colors move nothing', ev('cur.s.items[0].y') == -.4 and near(ev('ground()'), -.4))
    seen = drag([(0, 60), (0, 160)])
    check('its object stops at the floor it has', all(near(v[0], -.4) and near(v[1], -.4) for v in seen))
    seen = drag([(0, -60), (0, -90)])
    check('lifted, it leaves the floor behind', seen[-1][0] > -.3 and near(ev('ground()'), -.4) and ev('cur.s.items[1].y') == .3)
    ev("run('stand')")
    check('On floor puts everybody on one floor', near(ev('low(0)'), 0) and near(ev('low(1)'), 0) and near(ev('ground()'), 0))

    # Saved, opened, saved again and opened once more.
    ev("open1([{y:-.4}, {x:2, y:.3}]); cur.s.name = project.name = 'Below the floor'; window.was = scene(); markDirty()")
    look = "(() => { draw(); return thumb(copy(cur.s), true) })()"
    # Two pictures of one frame differ by grain, up to 9 of 255 here. An object that moved differs by far more.
    apart = """async ([a, b]) => {
      const [p, q] = await Promise.all([a, b].map(async url => {
        const i = new Image(); i.src = url; await i.decode()
        const c = document.createElement('canvas'); c.width = i.width; c.height = i.height
        const g = c.getContext('2d'); g.drawImage(i, 0, 0); return g.getImageData(0, 0, c.width, c.height).data }))
      let most = p.length === q.length ? 0 : 255
      for (let i = 0; i < p.length; i++) most = Math.max(most, Math.abs(p[i] - q[i]))
      return most }"""
    first, picture = ev('was'), ev(look)
    moved = ev("() => { const s = copy(cur.s); s.items[1].y += .01; return thumb(s, true) }")
    check('a hundredth of a step shows in the picture', ev(apart, [picture, moved]) > 24, ev(apart, [picture, moved]))
    for time in ('once', 'twice'):
        page.wait_for_function('!dirty && !writing && !failure')
        page.reload()
        page.wait_for_function('window.studioStarted')
        ev("""() => { project = projects.find(o => o.name === 'Below the floor'); selectFrame(project.frames[0]); obj = 0; draw()
          window.scene = () => JSON.stringify(cur.s); window.ground = () => { draw(); return receiverFloorY(undefined, cur.s) + .0001 } }""")
        grain = ev(apart, [picture, ev(look)])
        check(f'opened {time}, the old project is the same', ev('scene()') == first and grain <= 24 and near(ev('ground()'), -.4), grain)
        ev('markDirty()')
    ev("run('stand')")
    check('and On floor puts it right', near(ev('Math.min(...cur.s.items.map(lowestPoint))'), 0) and near(ev('ground()'), 0))
    ev(setup)

    # Without a floor.
    ev('open1([{}], {floating:true})')
    seen = drag([(0, 60), (0, 120)])
    check('without a floor it goes down freely', seen[-1][0] < -.2)

    assert not errors, errors
    browser.close()
if failed:
    sys.exit(f'{len(failed)} failed')
