"""Color strength: a slider for glass only, one undo step, reopening, a copied frame, a brand kit and an old project."""
from pathlib import Path
import sys
from playwright.sync_api import sync_playwright


def run(page, out=None):
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.set_default_timeout(20000)
    page.goto(Path(__file__).resolve().parents[2].joinpath('index.html').as_uri(), timeout=60000)
    page.wait_for_function('window.studioStarted && db && render && !dirty && !writing', timeout=60000)
    ev = page.evaluate
    slider = page.locator('#panel [data-bind=glassTint]:visible')
    stored = lambda: ev('current().glassTint')

    def open_object(kind):
        ev("k=>{beginProject(startScene(k));selected='object';tool='select';panel='item';redraw()}", kind)
        page.locator('[data-do="tab:material"]:visible').last.click()

    def slide(*values):
        slider.evaluate("(el,values)=>{for(const v of values){el.value=v;el.dispatchEvent(new Event('input',{bubbles:true}))}"
                        "el.dispatchEvent(new Event('change',{bubbles:true}))}", list(values))

    for kind in ('box', 'can'):
        open_object(kind)
        assert not slider.count(), kind

    # A bottle saved before the setting existed has no value and shows the default.
    open_object('bordeaux')
    assert stored() is None and slider.input_value() == '20'
    assert slider.get_attribute('aria-label') == 'Color strength'
    steps = ev('cur.undo.length')
    slide(40, 60, 80)
    assert stored() == 80 and ev('cur.undo.length') == steps + 1
    page.locator('[data-do=undo]:visible').last.click()
    assert stored() is None and slider.input_value() == '20'
    page.locator('[data-do=redo]:visible').last.click()
    assert stored() == 80 and slider.input_value() == '80'

    # A brand kit colors the glass and leaves the strength alone.
    before = ev('current().color')
    ev("""()=>{const o=current(),brand={colors:['#8a1f3c'],previous:[],fonts:{},entries:[]};
      applyKitItem(o,brand,{old:new Set,demo:true,palette:brand.colors,roles:kitRoles(brand.colors),index:0,spot:0,initial:startScene('bordeaux').items[0]});redraw()}""")
    assert ev('current().color') != before and stored() == 80, ev('current().color')

    # The copy of a frame and the reopened project keep it.
    ev("page='board';redraw()")
    page.locator('[data-do="copy:0"]').first.click()
    assert ev('project.frames.map(f=>f.s.items[0].glassTint)') == [80, 80]
    ev('saveStudio()')
    page.wait_for_function('!dirty && !writing && !!db')
    page.reload()
    page.wait_for_function('window.studioStarted && db && render', timeout=60000)
    assert ev("projects.flatMap(p=>p.frames).flatMap(f=>f.s.items).filter(o=>o.kind==='bordeaux').map(o=>o.glassTint)").count(80) == 2
    if out:
        open_object('bordeaux')
        ev("()=>{current().color='#8a4b12';redraw()}")
        slide(60)
        page.wait_for_timeout(900)
        page.screenshot(path=str(out / 'panel.png'))
    assert not errors, errors


if __name__ == '__main__':
    folder = Path(sys.argv[1]) if len(sys.argv) > 1 else None
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(channel='chrome')
        run(browser.new_page(viewport={'width': 1440, 'height': 900}), folder)
        browser.close()
        print('PASS · glass tint')
