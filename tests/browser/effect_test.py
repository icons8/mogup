"""Effect in the plus menu on the canvas: tiles, depth, undo, the shared state with the panel and closing."""
from pathlib import Path
import sys
from playwright.sync_api import sync_playwright


def run(page, out=None):
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.set_default_timeout(60000)
    page.goto(Path(__file__).resolve().parents[2].joinpath('index.html').as_uri(), timeout=120000)
    page.wait_for_function('window.studioStarted', timeout=120000)
    ev = page.evaluate
    menu = page.locator('#selectionMenu')
    item = lambda val: menu.locator(f'[data-do="logoFinish:{val}"]')
    press = lambda: ev('current().layers.logo.press')

    def pick(kind, key):
        ev("([k,s])=>{beginProject(startScene(k));selected=s;tool='select';panel='item';redraw()}", [kind, key])
        page.wait_for_selector('.selectionAdd')

    def shot(name):
        if out:
            page.wait_for_timeout(700)
            page.screenshot(path=str(out / f'{name}.png'))

    pick('box', 'object')
    page.click('.selectionAdd')
    assert menu.is_visible() and not item('effect').count()
    page.keyboard.press('Escape')

    pick('box', 'logo')
    page.click('.selectionAdd')
    for action in ('selection:upload', 'selection:generate', 'selection:brand', 'write', 'selection:comment'):
        assert menu.locator(f'[data-do="{action}"]').is_visible()
    assert item('effect').is_visible()
    shot('effect-menu')
    item('effect').click()
    assert menu.is_visible() and menu.locator('.logoFinishes button').all_inner_texts() == ['Ink', 'Emboss', 'Deboss', 'Outline']
    assert not menu.locator('[data-press]').count()
    item('up').click()
    assert menu.is_visible() and press()['depth'] == .25
    assert ev("document.activeElement.dataset.do") == 'logoFinish:up'
    shot('effect-tiles')

    # One drag of the slider is live, keeps the menu and makes one undo step.
    undo = ev('cur.undo.length')
    box = menu.locator('[data-press=depth]').bounding_box()
    y = box['y'] + box['height'] / 2
    page.mouse.move(box['x'] + box['width'] * .33, y)
    page.mouse.down()
    seen = []
    for part in (.5, .65, .8):
        page.mouse.move(box['x'] + box['width'] * part, y)
        page.wait_for_timeout(260)
        assert menu.is_visible()
        seen.append(press()['depth'])
    page.mouse.up()
    assert seen == sorted(set(seen)) and seen[0] > .25, seen
    assert menu.is_visible() and ev('cur.undo.length') == undo + 1
    page.wait_for_timeout(400)
    assert menu.is_visible() and ev("document.activeElement.dataset.press") == 'depth'
    page.keyboard.press('ArrowLeft')
    for _ in range(8):
        page.wait_for_timeout(60)
        assert menu.is_visible() and ev("document.activeElement.dataset.press") == 'depth'
    assert press()['depth'] < seen[-1]
    # Undo clears the selection everywhere in the editor, so the menu goes with it.
    ev("run('undo');run('undo')")
    assert press()['depth'] == .25 and not menu.count()
    ev("selected='logo';redraw()")
    assert not menu.is_visible()
    page.click('.selectionAdd')
    item('effect').click()

    # Back returns to the items, Escape and a press outside close the menu.
    item('items').click()
    assert menu.is_visible() and item('effect').is_visible() and menu.locator('[data-do=write]').is_visible()
    page.keyboard.press('Enter')
    assert item('up').get_attribute('aria-pressed') == 'true'
    page.keyboard.press('Escape')
    page.wait_for_function("!$('#selectionMenu:popover-open')")
    # The focus comes back with the toggle event, a moment after the menu closes.
    page.wait_for_function("selected==='logo' && document.activeElement.classList.contains('selectionAdd')", timeout=3000)
    page.click('.selectionAdd')
    # The menu that Escape closed is still fading out, count the tiles of the open one only.
    opened = page.locator('#selectionMenu:popover-open')
    assert opened.locator('[data-do="logoFinish:effect"]').is_visible() and not opened.locator('.logoFinishes').count()
    item('effect').click()
    corner = page.locator('#viewport').bounding_box()
    page.mouse.click(corner['x'] + 8, corner['y'] + corner['height'] / 2)
    page.wait_for_function("!$('#selectionMenu:popover-open')")

    # The canvas and the Material panel show one state.
    ev("selected='logo';panel='material';redraw()")
    page.click('.selectionAdd')
    item('effect').click()
    item('down').click()
    assert page.locator('#panel .logoFinishes [aria-pressed=true]').inner_text() == 'Deboss'
    slider = menu.locator('[data-press=depth]')
    slider.focus()
    page.keyboard.press('ArrowRight')
    assert page.locator('#panel [data-press=depth]').input_value() == slider.input_value() == '34'
    shot('effect-sync')
    ev("run('logoFinish:rim')")
    assert item('rim').get_attribute('aria-pressed') == 'true'

    for width in (1440, 1024, 800):
        page.set_viewport_size({'width': width, 'height': 800})
        page.wait_for_timeout(500)
        ev("selected='logo';panel='material';redraw()")
        if not menu.is_visible():
            page.click('.selectionAdd')
            item('effect').click()
        a, b = menu.bounding_box(), page.locator('#viewport').bounding_box()
        assert a['x'] >= b['x'] - 1 and a['x'] + a['width'] <= b['x'] + b['width'] + 1, (width, a, b)
        assert a['y'] >= 0 and a['y'] + a['height'] <= 800, (width, a)
        shot(f'effect-{width}')

    # No relief on this surface, so no item.
    ev("beginProject(startScene('phone18Pro'));selected=layerKeys(current())[0];tool='select';panel='item';redraw()")
    assert not item('effect').count()
    assert not errors, errors
    print('EFFECT OK')


if __name__ == '__main__':
    folder = Path(sys.argv[1]) if len(sys.argv) > 1 else None
    if folder:
        folder.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as p:
        browser = p.chromium.launch(channel='chrome')
        run(browser.new_page(viewport={'width': 1440, 'height': 900}), folder)
        browser.close()
