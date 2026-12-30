"""Material library: every material goes on every part, its own ones come first."""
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
        page.locator(f'#panel [data-do="{action}"]').click()

    actions = lambda css: page.locator(css).evaluate_all('e=>e.map(b=>b.dataset.do)')

    def check(kind, part=0, setup=''):
        ev("([k,p])=>{beginProject(startScene(k));selected='object';tool='select';panel='material';part=p;redraw()}", [kind, part])
        if setup:
            ev(setup)
            ev('redraw()')
        click('catalogMore')
        cards = ev('finishCards(current(),part)')
        assert actions('#panel .mcGrid .mcCard') == [r['action'] for r in cards], kind
        assert page.locator('#panel .mcCard:disabled').count() == 0 and not page.locator('#panel .mcCard small').count()
        own = [r['own'] for r in cards]
        assert own == sorted(own, reverse=True), (kind, 'its own materials come first')
        shown = {a.split(':')[1] for a in actions('#panel .mcFilters button')}
        assert shown == {r['group'] for r in cards} | {'all', 'mine'}, (kind, shown)
        print(kind, part, 'own', sum(own), 'all', len(own), sorted(shown), flush=True)
        return [r['action'] for r in cards]

    every = check('box')
    if out:
        page.locator('#panel .mcHeading').evaluate("e=>e.scrollIntoView({block:'start'})")
        page.wait_for_timeout(700)
        page.screenshot(path=str(out / 'materials.png'))
    for kind, part in (('bottle', 0), ('bottle', 1), ('ampoule', 1), ('teeClassic', 0), ('phone18Pro', 1)):
        assert set(check(kind, part)) == set(every), (kind, part)
    # A screen gives light and keeps the finishes of a screen.
    assert 'finish:3' not in check('phone18Pro', 0)

    # A material of its own on a cap: undo, redo and a copy keep it.
    check('bottle', 1)
    before = ev('JSON.stringify(cur.s)')
    click('textile:linen')
    assert ev("current().capLook.textileId==='linen' && !current().textileId")
    worn = ev('JSON.stringify(cur.s)')
    ev("run('undo')")
    assert ev('JSON.stringify(cur.s)') == before
    ev("run('redo')")
    assert ev('JSON.stringify(cur.s)') == worn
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
