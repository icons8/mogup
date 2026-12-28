"""Logo finish: the button on the object, the tiles, undo, reopening and objects without a finish."""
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

    def click(action):
        page.locator(f'[data-do="{action}"]:visible').last.click()

    def slide(key, value):
        page.locator(f'#panel [data-press={key}]').evaluate(
            "(el,v)=>{for(const x of [v-1,v]){el.value=x;el.dispatchEvent(new Event('input',{bubbles:true}))}el.dispatchEvent(new Event('change',{bubbles:true}))}", value)

    def shot(name):
        if out:
            page.wait_for_timeout(600)
            page.screenshot(path=str(out / f'{name}.png'))

    def open_object(kind):
        ev("k=>{beginProject(startScene(k));selected='object';tool='select';panel='item';redraw()}", kind)

    press = lambda key='logo': ev('k=>current().layers[k].press', key)
    open_object('box')
    click('logoFinish:open')
    assert ev("panel") == 'material'
    assert page.locator('#inspectorBody .block').nth(1).locator('.logoFinishes button').count() == 4
    assert page.locator('.logoFinishes [aria-pressed=true]').inner_text() == 'Ink'
    assert not page.locator('#panel [data-press=depth]').count()
    shot('box-ink')
    for mode, name in (('up', 'emboss'), ('down', 'deboss'), ('rim', 'outline')):
        click('logoFinish:' + mode)
        assert press()['fill'] == 0 and (press()['depth'] > 0) == (mode == 'up')
        shot('box-' + name)
    undo = ev('cur.undo.length')
    slide('depth', 60)
    assert abs(press()['depth'] + .45) < 1e-9 and ev('cur.undo.length') == undo + 1
    click('undo')
    assert press()['depth'] == -.25 and press()['profile'] == 'rim'
    click('redo')
    slide('fill', 40)
    click('logoFinish:up')
    assert press()['fill'] == .4 and abs(press()['depth'] - .45) < 1e-9
    # One place only: Object has no finish controls, and selecting an artwork opens Material with one set.
    click('tab:item')
    assert not page.locator('#panel [data-press]').count()
    ev("selectLayer('logo')")
    assert ev('panel') == 'material' and page.locator('#panel [data-press=depth]').count() == 1
    click('logoFinish:open')
    assert ev('selected') == 'logo'

    # Several logos: only the selected one changes.
    ev("()=>{addPrint('SECOND')}")
    second = ev('selected')
    click('logoFinish:open')
    click('logoFinish:down')
    assert press(second)['depth'] < 0 and abs(press()['depth'] - .45) < 1e-9
    page.select_option('#finishLayer', 'logo')
    click('logoFinish:rim')
    assert press()['profile'] == 'rim' and press(second)['profile'] == 'solid'

    # The saved case opens with the same finish.
    saved = press()
    ev('saveStudio()')
    page.wait_for_function('!dirty && !writing && !!db')
    page.reload()
    page.wait_for_function('window.studioStarted', timeout=120000)
    assert saved in ev("projects.flatMap(p=>p.frames).flatMap(f=>f.s.items).map(o=>o.layers.logo?.press)")

    # Without a logo a tile leads to adding one.
    open_object('box')
    ev("()=>{for(const k of layerKeys(current()))current()[k]=k==='art'?false:'';redraw()}")
    click('logoFinish:open')
    shot('no-logo')
    click('logoFinish:up')
    assert ev('panel') == 'material' and page.locator('#panel [data-do=upload]:visible').count()

    kinds = ev("Object.keys(kinds).filter(k=>{try{return !canLogoFinish(startScene(k).items[0])}catch{return false}})")
    print('no finish:', kinds)
    for kind in ('phone18Pro', 'laptop'):
        open_object(kind)
        click('tab:material')
        assert not page.locator('[data-do="logoFinish:open"], .logoFinishes').count()
    assert not errors, errors


if __name__ == '__main__':
    folder = Path(sys.argv[1]) if len(sys.argv) > 1 else None
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(channel='chrome')
        run(browser.new_page(viewport={'width': 1440, 'height': 900}), folder)
        browser.close()
        print('PASS · logo finish')
