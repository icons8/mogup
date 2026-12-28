"""Clear glass on a yellow scene: a picture without its background keeps nothing of the yellow, the scene keeps its color."""
import base64
import io
from pathlib import Path
try:
    import numpy as np
except ImportError:
    raise SystemExit('glass_cutout_test needs numpy: python -m pip install numpy')
from PIL import Image
from playwright.sync_api import sync_playwright


def yellow(page, cutout):
    data = page.evaluate("""cutout=>{const c=document.createElement('canvas');paint(cur.s,c,800,cutout,true);return c.toDataURL()}""", cutout)
    image = Image.open(io.BytesIO(base64.b64decode(data.split(',')[1]))).convert('RGBA')
    on_white = np.asarray(Image.alpha_composite(Image.new('RGBA', image.size, 'white'), image)).astype(int)
    return int((on_white[..., 0] - on_white[..., 2] > 40).sum())


def run(page):
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto(Path(__file__).resolve().parents[2].joinpath('index.html').as_uri(), timeout=60000)
    page.wait_for_function('window.studioStarted && db && render && !dirty && !writing', timeout=60000)
    ev = page.evaluate
    # Empty: the tea of the library mug has a color of its own.
    ev("()=>{const s=startScene('mugGlass');s.ground='#f2c230';s.items[0].liquid=false;beginProject(s);obj=0;selected='';redraw()}")
    page.wait_for_function('models.length===1 && models[0]')
    page.wait_for_timeout(700)
    assert yellow(page, False) > 10000, 'the scene itself is yellow'
    found = {'export': yellow(page, True)}
    # Fast Render and Render HQ take the color of the room and of the backdrop from the same place.
    room = """cutout=>{const f=finalScene(cur.s,320,1,cutout),lens=f.items[0].surfaces.find(m=>m?.lens)?.lens
      return [f.backgroundLinear,lens.room,f.rig.floor].map(c=>Math.round((c[0]-c[2])*100))}"""
    found['render'] = max(ev(room, True))
    assert min(ev(room, False)) > 40, 'with its background the glass still shows the yellow'
    ev('cur.s.bg=null;redraw()')
    page.wait_for_timeout(400)
    found['scene'] = yellow(page, False)
    assert not any(found.values()), found
    ev('cur.s.bg=6;redraw()')
    page.wait_for_timeout(400)
    assert ev('cur.s.ground') == '#f2c230' and yellow(page, False) > 10000, 'the background comes back in its color'
    assert not errors, errors


if __name__ == '__main__':
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(channel='chrome', headless=True, args=['--use-angle=metal'])
        run(browser.new_page(viewport={'width': 1440, 'height': 900}))
        browser.close()
        print('PASS · glass without a background')
