"""Material library: what fits the part comes first, the rest is folded into For other parts."""
from pathlib import Path
import sys
from playwright.sync_api import sync_playwright


def run(page, out=None):
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.set_default_timeout(60000)
    page.goto(Path(__file__).with_name('index.html').resolve().as_uri(), timeout=120000)
    page.wait_for_function('window.studioStarted', timeout=120000)
    ev = page.evaluate

    def click(action):
        page.locator(f'#panel [data-do="{action}"]').click()

    actions = lambda css: page.locator(css).evaluate_all('e=>e.map(b=>b.dataset.do)')

    def check(kind, part=0, setup=''):
        ev("([k,p])=>{beginProject(startScene(k));selected='object';tool='select';panel='material';part=p;redraw()}", [kind, part])
        if setup:
            ev(setup)
            ev('redraw()')
        click('catalogMore')
        index = ev('materialIndex(current(),part)')
        fits = [r['action'] for r in index if r['eligible'] or r['active']]
        others = [r['action'] for r in index if not (r['eligible'] or r['active'])]
        main = '#panel .mcGrid:not(.mcOthers) .mcCard'
        assert actions(main) == fits, (kind, actions(main), fits)
        groups = {r['group'] for r in index if r['action'] in fits}
        shown = {a.split(':')[1] for a in actions('#panel .mcFilters button')}
        assert shown == groups | {'all', 'mine'}, (kind, shown, groups)
        print(kind, part, 'fits', len(fits), 'others', len(others), sorted(shown), flush=True)
        if others:
            row = page.locator('#panel [data-do="catalogOthers"]')
            assert row.get_attribute('aria-expanded') == 'false' and row.locator('small').inner_text() == str(len(others))
            assert not page.locator('.mcOthers').count()
        return others

    others = check('box')
    if out:
        page.locator('#panel .mcHeading').evaluate("e=>e.scrollIntoView({block:'start'})")
        page.wait_for_timeout(700)
        page.screenshot(path=str(out / 'materials.png'))
    before = ev('JSON.stringify(cur.s)')
    click('catalogOthers')
    assert actions('.mcOthers .mcCard') == others
    assert page.locator('.mcOthers .mcCard:not(:disabled)').count() == 0
    assert ev("document.activeElement.dataset.do") == 'catalogOthers'
    if out:
        page.wait_for_timeout(500)
        page.screenshot(path=str(out / 'materials-others.png'))
    click('catalogOthers')
    assert not page.locator('.mcOthers').count() and ev('JSON.stringify(cur.s)') == before

    for kind, part in (('bottle', 0), ('bottle', 1), ('teeClassic', 0), ('phone18Pro', 0)):
        check(kind, part)

    # A finish the part does not offer, kept by an older project, stays in the main list.
    check('box', 0, "Object.assign(current(),{metal:96,gloss:76})")
    worn = page.locator('#panel .mcGrid:not(.mcOthers) [data-do="finish:3"]')
    assert worn.get_attribute('aria-pressed') == 'true' and worn.evaluate('e=>getComputedStyle(e).opacity') == '1'
    assert not errors, errors
    print('MATERIALS OK')


if __name__ == '__main__':
    folder = Path(sys.argv[1]) if len(sys.argv) > 1 else None
    if folder:
        folder.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as p:
        browser = p.chromium.launch(channel='chrome')
        run(browser.new_page(viewport={'width': 1440, 'height': 900}), folder)
        browser.close()
