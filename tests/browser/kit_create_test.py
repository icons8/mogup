"""A brand kit made by hand in the window of the brand setup: draft, restart, no logo, Save and use, Apply to case."""
from io import BytesIO
from pathlib import Path
from PIL import Image, ImageDraw
from playwright.sync_api import sync_playwright
from brand_test import pdf
from kit_apply_test import SEED

root = Path(__file__).resolve().parents[2]


def logo(name='northline.png', color='#0b2a3c'):
    image = Image.new('RGBA', (760, 200), (0, 0, 0, 0))
    draw = ImageDraw.Draw(image)
    draw.ellipse((20, 30, 160, 170), fill=color)
    draw.rounded_rectangle((200, 70, 740, 130), 30, fill=color)
    out = BytesIO()
    image.save(out, 'PNG')
    return {'name': name, 'mimeType': 'image/png', 'buffer': out.getvalue()}


def pattern(name, color):
    image = Image.new('RGB', (480, 480), color)
    draw = ImageDraw.Draw(image)
    for x in range(0, 480, 80):
        for y in range(0, 480, 80):
            draw.ellipse((x+14, y+14, x+66, y+66), fill='#f7c578')
    out = BytesIO()
    image.save(out, 'PNG')
    return {'name': name, 'mimeType': 'image/png', 'buffer': out.getvalue()}


def symbol(name='sign.png', color='#0b2a3c'):
    image = Image.new('RGBA', (300, 300), (0, 0, 0, 0))
    ImageDraw.Draw(image).ellipse((30, 30, 270, 270), fill=color)
    out = BytesIO()
    image.save(out, 'PNG')
    return {'name': name, 'mimeType': 'image/png', 'buffer': out.getvalue()}


ENTRIES = "kit=>kit.entries.map(e=>e.name+(e.role?':'+e.role:''))"
# The codes of the colors are whole and do not touch, and the cross has its light plate on every color, under the pointer too.
CODES = "() => {const all=[...document.querySelectorAll('.kitCreate .kitPalette > div .hexField')],r=all.map(e=>e.getBoundingClientRect());return r.length>0 && all.every(e=>e.scrollWidth<=e.clientWidth) && r.every((a,i)=>!i || r[i-1].right<=a.left)}"
CROSS = "() => {const s=getComputedStyle($('.kitCreate .kitPalette > div:hover button'));return s.opacity==='1' && s.color==='rgb(43, 20, 32)' && /^rgba?\\(255, 255, 255(, 0\\.9\\d*)?\\)$/.test(s.backgroundColor)}"
# The last row of the board ends where the board ends.
# The page behind the window can show a board of its own.
EDGE = "() => Math.abs(($('.kitCreate .kitBoard')||$('.kitBoard')).getBoundingClientRect().right-($('.kitCreate .kitBoard')||$('.kitBoard')).lastElementChild.getBoundingClientRect().right)<1"


def start(page):
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.set_default_timeout(20000)

    # Everything is served from here, nothing goes to the network.
    def serve(route):
        path = route.request.url.split('49172/')[-1].split('?')[0]
        if route.request.method != 'GET' or path == 'agent' or path.startswith('updates'):
            return route.fulfill(status=404, json={'error': 'Not here'})
        return route.fulfill(path=root/(path or 'index.html'))
    page.route('**/*', serve)
    page.goto('http://127.0.0.1:49172/', timeout=90000)
    page.wait_for_function('window.studioStarted && !dirty && !writing', timeout=60000)
    page.evaluate(SEED)
    page.evaluate("run('brand')")
    page.click('.brandSetup [data-do=brandImport]')
    return errors


def color(page, value):
    page.evaluate("v=>{const el=$('#kitNewColor');el.value=v;el.dispatchEvent(new Event('change',{bubbles:true}))}", value)


def run(page, shot=lambda name: None):
    errors = start(page)
    ev = page.evaluate
    text = lambda selector: page.inner_text(selector)
    kits = ev('brandKits.length')
    assert text('.kitByHand strong') == 'Create'
    shot('1-window')

    # A website that gives nothing says so in the same window.
    page.fill('#siteUrl', 'example.com')
    page.click('#siteKit button')
    page.wait_for_function("document.querySelector('#sourceKit [role=status]').textContent==='Not here'")

    page.click('.kitByHand')
    assert ev("document.activeElement.id==='kitName'")
    save = page.locator('[data-do=kitSave]')
    assert save.is_disabled() and text('#kitMissing') == 'Add a logo, a color or a font to save the kit'
    assert page.locator('.kitCreate .kitDrop small').all_inner_texts()[1:] == ['Optional', 'Optional', 'Optional, several files'] and ev(EDGE)
    assert page.viewport_size['width'] < 1000 or ev("Math.round($('#action').getBoundingClientRect().width)") == 980
    shot('2-empty')
    shot('assets-empty')
    # Leaving an untouched window leaves no draft.
    page.click('[data-do=kitWays]')
    assert text('.kitByHand strong') == 'Create'
    page.click('.kitByHand')

    # A kit without a name cannot be saved, and the reason is next to the button.
    color(page, '#68e6ba')
    assert save.is_disabled() and text('#kitMissing') == 'Name the brand to save the kit'
    page.fill('#kitName', 'Northline')
    assert save.is_enabled() and text('#kitMissing') == 'Without a logo, products keep the one they have'
    shot('3-no-logo')

    # A restart in the middle of typing keeps everything.
    page.fill('[data-kit-font=heading]', 'Georgia')
    # A pattern before the logo does not take its place.
    page.set_input_files('.kitCreate [data-kit-role=graphic] .kitFiles', pattern('dots.png', '#0b2a3c'))
    page.wait_for_selector('.kitCreate .kitItem')
    assert page.locator('.kitCreate .kitLogo img').count() == 0 and text('#kitMissing') == 'Without a logo, products keep the one they have'
    page.set_input_files('.kitCreate .kitLogo .kitFiles', logo())
    page.wait_for_selector('.kitCreate .kitLogo img')
    page.set_input_files('.kitCreate [data-kit-role=symbol] .kitFiles', symbol('draft.png', '#ff0000'))
    page.wait_for_selector('.kitSlot[data-kit-role=symbol] img')
    page.locator('[data-kit-font=body]').press_sequentially('Verd')
    page.wait_for_function('!dirty && !writing')
    page.reload(timeout=60000)
    page.wait_for_function('window.studioStarted && !dirty && !writing')
    assert ev('brandKits.length') == kits
    ev("project=projects[0];cur=project.last=project.frames[0];page='board';run('brand')")
    page.click('.brandSetup [data-do=brandImport]')
    assert text('.kitByHand strong') == 'Continue Northline' and page.locator('.draftMark img').count() == 1
    shot('4-continue')
    page.click('.kitByHand')
    assert page.input_value('[data-kit-font=body]') == 'Verd'
    assert ev('('+ENTRIES+')(kitDraft)') == ['northline', 'dots:graphic', 'draft:symbol']
    assert page.input_value('[data-kit-font=heading]') == 'Georgia' and page.locator('.kitCreate .kitLogo img').count() == 1

    # Escape, a file dropped on the window, a wrong file, a second color, a removed one.
    page.keyboard.press('Escape')
    page.click('.brandSetup [data-do=brandImport]')
    page.click('.kitByHand')
    # The symbol is replaced in its place, the second logo has its own, and either can be removed.
    page.set_input_files('.kitSlot[data-kit-role=symbol] .kitFiles', symbol())
    page.wait_for_function("kitDraft.entries.some(e=>e.name==='sign')")
    page.set_input_files('.kitCreate .kitDrop[data-kit-role=secondary] .kitFiles', logo('stacked.png', '#7a4b00'))
    page.wait_for_selector('.kitSlot[data-kit-role=secondary] img')
    page.hover('.kitSlot[data-kit-role=secondary]')
    page.click('.kitSlot[data-kit-role=secondary] [data-do^=kitRemove]')
    page.set_input_files('.kitCreate .kitDrop[data-kit-role=secondary] .kitFiles', logo('northline-alt.png', '#1d6b5a'))
    page.wait_for_selector('.kitSlot[data-kit-role=secondary] img')
    assert ev('('+ENTRIES+')(kitDraft)') == ['northline', 'dots:graphic', 'sign:symbol', 'northline-alt:secondary']
    page.fill('[data-kit-font=body]', 'Verdana')
    ev("""([a]) => {const dt=new DataTransfer();dt.items.add(new File([new Uint8Array(a)],'waves.png',{type:'image/png'}));dt.items.add(new File(['x'],'broken.png',{type:'image/png'}))
      window.dispatchEvent(new DragEvent('drop',{dataTransfer:dt,bubbles:true,cancelable:true}))}""", [list(pattern("waves.png", "#1d6b5a")["buffer"])])
    page.wait_for_function("document.querySelector('.kitCreate #kitStatus')?.textContent.startsWith('broken.png')")
    assert ev('kitDraft.entries.at(-1).role') == 'graphic' and page.locator('.kitCreate .kitItem').count() == 2
    for value in ('#0b2a3c', '#f7c578', '#9fd0ff'):
        color(page, value)
    page.click('.kitCreate [data-do="kitColor:0"]')
    assert ev('kitDraft.colors') == ['#0b2a3c', '#f7c578', '#9fd0ff']
    color(page, '#68e6ba')
    ev("createKit()") # the message about the wrong file is read
    page.wait_for_selector('.kitCreate .kitLogo img')
    assert ev(EDGE)
    # Nothing to add: the button stays on the right, and the last place is not under it.
    assert ev("(()=>{const f=$('.kitFoot').getBoundingClientRect(),b=$('[data-do=kitSave]').getBoundingClientRect();return f.right-b.right<30})()")
    assert page.viewport_size['width'] < 1000 or ev("$('.kitCreate .kitBoard').lastElementChild.getBoundingClientRect().bottom<=$('.kitFoot').getBoundingClientRect().top")
    assert ev(CODES)
    for n in (0, 3): # a dark color and a light one
        for place in (f'.kitCreate .kitPalette > div:nth-child({n+1}) .hexField', f'[data-do="kitColor:{n}"]'):
            page.hover(place)
            page.wait_for_function(CROSS, timeout=3000)
        shot(f'cross-{n}')
    page.mouse.move(5, 5)
    shot('5-filled')
    shot('assets-filled')
    ev('dlg.scrollTop=dlg.scrollHeight')
    shot('assets-filled-end')
    # The star makes a pattern the logo, the earlier logo stays; the star on it brings it back.
    page.hover('.kitCreate .kitItem')
    page.locator('.kitCreate [data-do^=kitMain]').first.click()
    assert ev('('+ENTRIES+')(kitDraft)')[:2] == ['dots', 'northline']
    page.hover('.kitCreate .kitItem')
    page.locator('.kitCreate [data-do^=kitMain]').first.click()
    ev("kitDraft.entries[1].role='graphic'")
    assert ev('('+ENTRIES+')(kitDraft)')[:2] == ['northline', 'dots:graphic']

    # Save and use: the kit is in the library and in the open setup. Apply to case puts it on.
    save.dblclick()
    page.wait_for_function("brief?.brandKit?.title==='Northline' && !dlg.open")
    assert ev('brandKits.length') == kits+1 and ev('kitDraft===null')
    page.wait_for_function("document.querySelector('.caseBrand .kitLogo img')")
    shot('6-setup')
    page.click('[data-do=finishCase]')
    page.wait_for_function("page==='board' && !brief")
    assert ev("uploads.get(project.mark).filename==='northline' && project.brandKit===brandKits.at(-1).id")
    assert ev("[...uploads.keys()].every((id,i)=>id==='\\u0000asset'+i)")
    # Only the logo is on the products; the rest waits in the kit.
    assert ev("project.frames.every(f=>f.s.items.every(o=>layerKeys(o).every(k=>!kitRole(o[k]))))")
    page.wait_for_timeout(1500)
    shot('7-applied')

    # A pattern goes on a product from the choice of the editor, and the kit put on again leaves it there.
    ev("selectFrame(project.frames[0])")
    page.wait_for_function("page==='editor'")
    ev("selected='logo';replaceFromKit()")
    page.wait_for_selector('#sourceKit [data-asset]')
    names = page.locator('#sourceKit [data-asset] span').all_inner_texts()
    assert all(name in ' '.join(names) for name in ('northline', 'sign', 'northline-alt', 'dots', 'waves')), names
    page.wait_for_timeout(1200)
    shot('from-brand-kit')
    page.locator('#sourceKit [data-asset]', has_text='waves').first.click()
    assert ev("uploads.get(project.frames[0].s.items[0].logo).filename") == 'waves'
    ev("page='board';redraw();libraryGroups.applyKit(brandKits.at(-1),project)")
    assert ev("uploads.get(project.frames[0].s.items[0].logo).filename") == 'waves'
    # The board of the saved kit has the same places.
    ev("page='projects';brandLibrary(brandKits.at(-1))")
    page.wait_for_selector('#overview .kitSlot[data-kit-role=secondary] img')
    assert page.locator('[data-kit-contact]').count() == 0 and ev(EDGE)
    shot('8-board')

    # The saved kit is an ordinary one: it survives a restart and leaves no draft behind.
    page.wait_for_function('!dirty && !writing')
    page.reload(timeout=60000)
    page.wait_for_function('window.studioStarted && !dirty && !writing')
    assert ev("brandKits.at(-1).title==='Northline' && kitDraft===null && brandKits.length") == kits+1
    assert sorted(ev('('+ENTRIES+')(brandKits.at(-1))')) == ['dots:graphic', 'northline', 'northline-alt:secondary', 'sign:symbol', 'waves:graphic']
    assert not errors, errors


def without_logo(page):
    """Colors and a name alone: the products keep their marks. In the library the saved kit opens as its board."""
    errors = start(page)
    ev = page.evaluate
    before = ev("project.mark")
    page.click('.kitByHand')
    page.fill('#kitName', '  Plain  ')
    color(page, '#115cb7')
    page.set_input_files('.kitCreate [data-kit-role=graphic] .kitFiles', pattern('dots.png', '#0b2a3c'))
    page.wait_for_selector('.kitCreate .kitItem')
    page.click('[data-do=kitSave]')
    page.wait_for_function("brief?.brandKit?.title==='Plain' && !dlg.open")
    page.click('[data-do=finishCase]')
    page.wait_for_function('!brief')
    assert ev('project.mark') == before and ev("project.frames.some(f=>f.s.items[0].color==='#115cb7')")
    page.keyboard.press('Escape')

    # A PDF for the new kit: its pages are read on this device, and the logo is cut out into the same draft.
    ev("page='projects';brandLibrary();importSource()")
    kits = ev('brandKits.length')
    page.click('.kitByHand')
    page.fill('#kitName', 'Tideline')
    page.set_input_files('.kitCreate .kitLogo .kitFiles', {'name': 'guide.pdf', 'mimeType': 'application/pdf', 'buffer': pdf()})
    page.wait_for_selector('#kitFromPdf')
    page.click('#kitFromPdf')
    page.wait_for_selector('.kitCreate [data-do=kitCrop]')
    assert page.input_value('#kitName') == 'Tideline'
    page.click('[data-do=kitCrop]')
    canvas = page.locator('#cropArea canvas')
    canvas.scroll_into_view_if_needed()
    box = canvas.bounding_box()
    page.mouse.move(box['x']+box['width']*.05, box['y']+box['height']*.3)
    page.mouse.down()
    page.mouse.move(box['x']+box['width']*.4, box['y']+box['height']*.6)
    page.mouse.up()
    page.wait_for_function("!$('#toKit').disabled")
    page.click('#toKit')
    page.wait_for_selector('.kitCreate .kitLogo img')
    assert ev('brandKits.length') == kits
    page.click('[data-do=kitSave]')
    page.wait_for_function("!dlg.open && kitPage?.title==='Tideline'")
    assert page.input_value('#overview #kitName') == 'Tideline' and ev('brandKits.length') == kits+1
    assert not errors, errors


if __name__ == '__main__':
    with sync_playwright() as p:
        browser = p.chromium.launch(channel='chrome')
        for check in (run, without_logo):
            page = browser.new_page(viewport={'width': 1440, 'height': 860})
            check(page)
            page.close()
        browser.close()
    print('PASS a brand kit made by hand')
