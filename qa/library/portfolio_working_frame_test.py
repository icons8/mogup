"""The portfolio, Home and the portfolio export follow the working frame until a person picks a version.
Usage: python3 qa/library/portfolio_working_frame_test.py [proof-directory]
"""
from io import BytesIO
from pathlib import Path
import sys
from PIL import Image
from playwright.sync_api import sync_playwright

out = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else None
if out:
    out.mkdir(parents=True, exist_ok=True)

# A colour that no sample uses, so finding it means finding the uploaded picture.
stream = BytesIO()
Image.new('RGB', (400, 400), '#e6007e').save(stream, format='PNG')
picture = dict(name='my-logo.png', mimeType='image/png', buffer=stream.getvalue())


def pink(image):
    small = image.convert('RGB').resize((200, 150))
    # The sample logo is orange: there green is above blue.
    return sum(r > 120 and r - g > 80 and b > 40 and r > b > g for r, g, b in small.getdata())


with sync_playwright() as pw:
    browser = pw.chromium.launch(channel='chrome')
    p = browser.new_page(offline=True, viewport={'width': 1440, 'height': 900}, accept_downloads=True)
    p.set_default_timeout(15000)
    errors = []
    p.on('pageerror', lambda e: errors.append(str(e)))
    p.goto((Path(__file__).resolve().parents[2] / 'index.html').as_uri())
    p.wait_for_function('window.studioStarted && db && !dirty && !writing')

    def click(action):
        p.locator(f'[data-do="{action}"]:visible').last.click()

    def saved():
        p.wait_for_function('!dirty && !writing && !failure')

    def shown(selector):
        """Look at the picture itself, not at the state behind it."""
        img = p.locator(selector).first
        img.wait_for()
        p.wait_for_function('s=>{const i=document.querySelector(s);return i.complete&&i.naturalWidth>0}', arg=selector)
        return pink(Image.open(BytesIO(img.screenshot())))

    def snap(name):
        if out:
            p.screenshot(path=str(out / (name + '.png')))

    def exported():
        click('export')
        with p.expect_download() as event:
            p.locator('[data-export="start"]').click()
        found = pink(Image.open(event.value.path()))
        p.locator('#exportDone').click()
        return found

    home = '#overview .homeLead .coverPhoto img'
    folio = '.folioPhoto img'
    data = "JSON.stringify([cur.selected, cur.coverPinned, cur.history.map(v=>[v.label, JSON.stringify(v.s)])])"

    # A new case with one box, and the person's own picture instead of the sample logo.
    click('startCase')
    click('pickScene:mbox')
    click('finishCase')
    p.wait_for_function("page === 'editor'")
    # The artwork layers are in the Material tab.
    click('tab:material')
    if not p.locator('[data-do="edit:logo"]:visible').count():
        p.locator('#panel summary', has_text='Artwork').click()
    click('edit:logo')
    before = p.evaluate(data)
    p.locator('#panel [data-do="replaceArtwork"]').click()
    with p.expect_file_chooser() as event:
        p.locator('#action').get_by_text('Choose file').click()
    event.value.set_files(picture)
    p.wait_for_function("uploads.get(current().logo)?.filename === 'my-logo.png'")
    saved()

    click('board')
    click('folio')
    assert shown(folio) > 150, 'the portfolio still shows the sample logo'
    snap('portfolio')
    assert exported() > 150, 'the portfolio export still has the sample logo'
    click('home')
    assert shown(home) > 150, 'Home still shows the sample logo'
    snap('home')
    assert p.evaluate(data) == before, 'looking at the portfolio must not rewrite versions'
    print('PASS: the uploaded picture is on Home, in the portfolio and in its export', flush=True)

    # The same after a restart, from the stored case.
    saved()
    p.reload()
    p.wait_for_function('window.studioStarted')
    assert shown(home) > 150
    assert p.evaluate("projects.at(-1).frames[0].selected === 0 && !projects.at(-1).frames[0].coverPinned")
    print('PASS: a stored case opens with the same picture and unchanged data', flush=True)

    # A version picked by hand stays, even the first one, whatever happens to the working frame.
    p.locator('#overview .caseSpread').click()
    p.wait_for_function("page !== 'projects'")
    if p.evaluate("page === 'editor'"):
        click('board')
    click('folio')
    click('frame:0')
    assert 'In portfolio' in p.locator('.versionCompare > .stack').first.inner_text()
    click('version:0')
    click('pickVersion:0')
    p.keyboard.press('Escape')
    saved()
    assert p.evaluate('project.frames[0].coverPinned && project.frames[0].selected === 0')
    assert shown(folio) < 20, 'the version picked by hand must stay'
    assert exported() < 20, 'the export must use the version picked by hand'
    click('home')
    assert shown(home) < 20
    print('PASS: a version picked by hand stays on Home, in the portfolio and in the export', flush=True)

    # A finished generation is the default before any choice; that stays as it was.
    assert p.evaluate("""() => {
      const f = frame(copy(samples[1]))
      f.history.push({s: Object.assign(copy(f.s), {name: 'Take'}), label: 'Frame 1'})
      f.selected = 1
      f.s.name = 'Edited later'
      return portfolioShot(f).name === 'Take' && portfolioVersion(f) === 1
    }""")
    print('PASS: a finished generation stays in the portfolio', flush=True)
    assert not errors, errors
    browser.close()
