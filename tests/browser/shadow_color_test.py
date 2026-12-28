"""The shadow carries the color of its object at the whole 40 %. Isolated Chromium, no network."""
from pathlib import Path
from playwright.sync_api import sync_playwright


def check(name, value, seen=None):
    assert value, (name, seen)
    print('PASS', name, flush=True)


with sync_playwright() as pw:
    browser = pw.chromium.launch(channel='chrome')
    page = browser.new_page(viewport={'width': 1440, 'height': 1000}, offline=True)
    page.goto(Path(__file__).resolve().parents[2].joinpath('index.html').as_uri())
    page.wait_for_function('window.studioStarted')
    # What the darkest point of the shadow takes from each channel of a white floor.
    page.evaluate("""() => {
      window.taken = (kind, patch = {}) => {
        const s = startScene(kind)
        applyLightPreset(s, 'white')
        Object.assign(s, {ground:'#ffffff', floating:false})
        Object.assign(s.items[0], patch)
        beginProject(s)
        const c = surface(800, 600)
        const shot = floating => { paint({...cur.s, floating}, c.canvas, 800); return c.getImageData(0, 0, 800, 600).data }
        const bare = shot(true), lit = shot(false)
        let best = [0, 0, 0], sum = 0
        for (let i = 0; i < lit.length; i += 4) {
          const v = [0, 1, 2].map(j => bare[i + j] - lit[i + j]), total = v[0] + v[1] + v[2]
          if (bare[i] > 250 && bare[i + 2] > 250 && total > sum) { sum = total; best = v }
        }
        return best
      }
    }""")
    blue = page.evaluate("taken('mugClassic', {color:'#2a62e0'})")
    check('a blue mug leaves more blue than red in its shadow', blue[0] - blue[2] > 25, blue)
    case = page.evaluate("taken('budsCase', {color:'#73c3e7'})")
    check('a molded polymer does it too', case[0] - case[2] > 15, case)
    navy = page.evaluate("taken('mugClassic', {color:'#283772'})")
    check('a dark blue is as clear in the shadow as a bright one', navy[0] - navy[2] > 25, navy)
    green = page.evaluate("taken('mugClassic', {color:'#006b4e'})")
    check('a green shadow reads as a shadow, it does not glow like mint', 25 < green[0] - green[1] < .5 * sum(green) / 3, green)
    red, blue = [page.evaluate("color => taken('shopFront', {color})", c) for c in ('#ff2a13', '#2a62e0')]
    check('the sign of a shop does not color the ground', sum(red) > 30 and max(abs(a - b) for a, b in zip(red, blue)) < 5, (red, blue))
    yellow = page.evaluate("taken('card90', {color:'#f5cb38'})")
    check('the pale shadow of a thin yellow card is yellow', yellow[2] - yellow[0] > .8 * sum(yellow) / 3, yellow)
    white = page.evaluate("taken('mugClassic', {color:'#ffffff'})")
    check('the shadow of a white mug is a little warm', 0 < white[2] - white[0] < 30, white)
    warm, cool = (page.evaluate("c => taken('phone18Pro', {color:c, cap:'#808080'})", c) for c in ('#ff6a1a', '#2a62e0'))
    check('the color of a screen reaches the shadow of a phone', (warm[2] - warm[0]) - (cool[2] - cool[0]) > 20, (warm, cool))
    dark, gray = (page.evaluate("c => taken('phone18Pro', {color:c, cap:'#808080'})", c) for c in ('#283772', '#808080'))
    check('a dark screen gives no light, the shadow is the shadow of the body', max(abs(a - b) for a, b in zip(dark, gray)) < 5, (dark, gray))
    low = page.evaluate("taken('boxGift', {color:'#283772'})")
    check('a low dark box does not shine blue around itself', 0 < (low[0] - low[2]) / sum(low) < .6 * (navy[0] - navy[2]) / sum(navy), (low, navy))
    disc, plain = (page.evaluate("c => taken('signRound', {color:c})", c) for c in ('#283772', '#ffffff'))
    check('a round wall sign and its bracket throw one shadow of one color', max(abs(a - b) for a, b in zip(disc, plain)) < 5, (disc, plain))
    check('40 % come whole', 85 < sum(white) / 3 < 112, white)
    # The contact print between the covers of an opened folder, and under one cover.
    open_, under = page.evaluate("""() => ['folderPFI', 'folderClosed'].map(kind => {
      taken(kind, {fold:100, yaw:0})
      const c = surface(512, 512), {x, z, radius} = floorBounds(c, 0, 0), m = models[0]
      const red = p => c.getImageData(...[(p.x - x) / radius, (p.z - z) / radius].map(v => Math.round((v + 1) * 256)), 1, 1).data[0]
      const {feet} = m.shadowShape, box = new T.Box3().setFromPoints(m.shadowShape.base.map(p => p.clone().applyMatrix4(m.matrixWorld)))
      const cover = new T.Box3().setFromPoints((feet?.[0] || m.shadowShape.base).map(p => p.clone().applyMatrix4(m.matrixWorld)))
      return [red(box.getCenter(new T.Vector3())), red(cover.getCenter(new T.Vector3()))]
    })""")
    check('the floor between the covers of a pocket folder has no contact shadow', open_[0] == 0 and open_[1] > 0, open_)
    check('nor has the floor inside a plain folder', under[0] == 0 and under[1] > 0, under)
    print('OK')
    browser.close()
