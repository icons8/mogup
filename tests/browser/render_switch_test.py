"""The three render buttons are icons with a name on hover and focus, the card under them leaves the plus free, and the strainer shows inside the bottle in plain 3D."""
from pathlib import Path
import io,sys
from PIL import Image
from playwright.sync_api import sync_playwright

NAMES = ['3D', 'Fast Render', 'Render HQ']


def ready(page):
    page.set_default_timeout(60000)
    page.goto(Path(__file__).resolve().parents[2].joinpath('index.html').as_uri(), timeout=120000)
    page.wait_for_function('window.studioStarted && db && render && !dirty && !writing', timeout=120000)


def switch(page, out=None, name=''):
    ready(page)
    # Ray tracing itself needs the app. The buttons do not.
    page.evaluate("beginProject(startScene('box'));document.querySelectorAll('.noRT').forEach(e=>e.classList.remove('noRT'));paintRTControls()")
    buttons = page.locator('#rtModes > button')
    assert buttons.evaluate_all('a=>a.map(b=>b.getAttribute("aria-label"))') == NAMES
    assert buttons.evaluate_all('a=>a.map(b=>b.textContent.trim()+(b.title||""))') == ['', '', '']
    assert buttons.locator('[data-icon]').evaluate_all('a=>a.map(i=>i.dataset.icon)') == ['WireSphere', 'DotSphere', 'ShinySphere']
    tip = "i=>{const s=getComputedStyle(document.querySelectorAll('#rtModes > button')[i],'::after');return s.content==='none'?'':s.content.slice(1,-1)}"
    dock, view = page.locator('#rtModes').bounding_box(), page.locator('#viewport').bounding_box()
    assert dock['x'] >= view['x'] and dock['x'] + dock['width'] <= view['x'] + view['width'], (dock, view)
    # The ball and the buttons under it share both edges, clear of the bar above the canvas.
    ball, bar = page.locator('#axis').bounding_box(), page.locator('#context .dock').first.bounding_box()
    assert abs(ball['x']-dock['x']) < .6 and abs(ball['width']-dock['width']) < .6, (ball, dock)
    assert bar['x'] + bar['width'] + 6 <= ball['x'] and dock['y'] >= ball['y'] + ball['height'], (bar, ball, dock)
    for i, label in enumerate(NAMES):
        page.mouse.move(700, 880)
        assert page.evaluate(tip, i) == ''
        buttons.nth(i).hover()
        assert page.evaluate(tip, i) == label
        if out: page.wait_for_timeout(300); page.screenshot(path=f'{out}/switch-{name}-{i+1}.png')
    page.mouse.move(700, 880)
    buttons.nth(0).focus(); page.keyboard.press('Tab')
    assert page.evaluate(tip, 1) == NAMES[1], 'no name on keyboard focus'
    if out: page.screenshot(path=f'{out}/switch-{name}-focus.png')


def names_beside_the_card(page, out=None, name=''):
    """While the card of a render is shown, the name of a mode covers no control and nothing covers it."""
    ready(page)
    page.evaluate("beginProject(startScene('box'));document.querySelectorAll('.noRT').forEach(e=>e.classList.remove('noRT'));paintRTControls();showRenderStatus({title:'Cycles',done:8,total:8,lines:['METAL']})")
    page.wait_for_timeout(300)
    for i, label in enumerate(NAMES):
        page.locator('#rtModes > button').nth(i).hover()
        tip, taken, view = page.evaluate("""i=>{const e=document.querySelectorAll('#rtModes > button')[i],s=getComputedStyle(e,'::after'),box=e.offsetParent.getBoundingClientRect(),c=getComputedStyle(e.offsetParent),
            n=k=>parseFloat(s[k]),w=n('width')+(s.boxSizing==='border-box'?0:n('paddingLeft')+n('paddingRight')),h=n('height')+(s.boxSizing==='border-box'?0:n('paddingTop')+n('paddingBottom')),
            right=box.right-parseFloat(c.borderRightWidth)-n('right'),top=box.top+parseFloat(c.borderTopWidth)+n('top')+(s.translate==='none'?0:-h/2),r=q=>{const b=document.querySelector(q).getBoundingClientRect();return [b.left,b.top,b.right,b.bottom]}
            return [[right-w,top,right,top+h],['#axis','#rtModes','#rtSetup','#context .dock'].map(r),r('#viewport')]}""", i)
        if out: page.screenshot(path=f'{out}/card-{name}-{i+1}.png')
        assert tip[0] >= view[0] and tip[2] <= view[2], (label, tip, view)
        for box in taken:
            assert tip[2] <= box[0] or box[2] <= tip[0] or tip[3] <= box[1] or box[3] <= tip[1], (label, tip, box)


def card(page):
    """The card of a running render never covers the plus at the outline, and the plus stays on the canvas."""
    ready(page)
    page.evaluate("beginProject(startScene('box'));document.querySelectorAll('.noRT').forEach(e=>e.classList.remove('noRT'));run('object:0')")
    page.wait_for_timeout(400)
    rects = "()=>['.selectionAdd','#rtSetup','#viewport'].map(q=>{const r=document.querySelector(q).getBoundingClientRect();return [r.left,r.top,r.right,r.bottom]})"
    for failed in (False, True):
        page.evaluate("failed=>showRenderStatus({title:'Rendering',done:0,total:32,lines:['Preparing the GPU'],failed,working:!failed})", failed)
        page.wait_for_timeout(300)
        plus, status, view = page.evaluate(rects)
        assert status[2] > status[0], 'no card'
        assert plus[2] <= status[0] or status[2] <= plus[0] or plus[3] <= status[1] or status[3] <= plus[1], (plus, status)
        assert plus[0] >= view[0] and plus[1] >= view[1] and plus[2] <= view[2] and plus[3] <= view[3], (plus, view)


def strainer(page, out=None):
    ready(page)
    # Empty and on a green ground: tea or a pink ground of the library would pass for the red strainer.
    page.evaluate("beginProject(startScene('flaskStrainer'));cur.s.ground='#116751';current().liquid=false;current().ring='#ff0000';for(const k of layerKeys(current()))current()[k]='';selected='';redraw()")
    page.wait_for_timeout(2000)
    shot = Image.open(io.BytesIO(page.locator('#photo').screenshot())).convert('RGB')
    w, h = shot.size
    # The body only: the button on the lid has the same color.
    body = shot.crop((int(w*.35), int(h*.40), int(w*.65), int(h*.70)))
    red = sum(r > g + 25 and r > b + 25 for r, g, b in body.getdata()) / (body.width*body.height)
    print('strainer', round(red, 3), flush=True)
    assert .02 < red < .5, 'the strainer is not visible in 3D'
    if out:
        page.evaluate("beginProject(startScene('flaskStrainer'));redraw()"); page.wait_for_timeout(2000); page.screenshot(path=f'{out}/strainer-3d.png')


if __name__ == '__main__':
    out = sys.argv[1] if len(sys.argv) > 1 else None
    with sync_playwright() as p:
        b = p.chromium.launch(channel='chrome')
        for width, theme in [(1440, 'light'), (800, 'dark')] + ([(1440, 'dark'), (800, 'light')] if out else []):
            page = b.new_page(viewport={'width': width, 'height': 900}, color_scheme=theme); switch(page, out, f'{width}-{theme}'); page.close()
        for width, theme in ((1440, 'light'), (1440, 'dark'), (390, 'light'), (390, 'dark')):
            page = b.new_page(viewport={'width': width, 'height': 900}, color_scheme=theme); names_beside_the_card(page, out, f'{width}-{theme}'); page.close()
        for width in (1440, 1280, 1024, 800):
            page = b.new_page(viewport={'width': width, 'height': 900}); card(page); page.close()
        page = b.new_page(viewport={'width': 1440, 'height': 900}); strainer(page, out)
        b.close()
    print('PASS')
