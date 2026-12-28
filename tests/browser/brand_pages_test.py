"""A PDF brand kit made without a connected model offers its pages in the editor."""
from pathlib import Path
from playwright.sync_api import sync_playwright
from brand_test import pdf

root = Path(__file__).resolve().parents[2]


def run(page, shot=None):
    errors = []

    def serve(route):
        path = route.request.url.split('49172/')[-1].split('?')[0]
        if route.request.method != 'GET' or path == 'agent' or path.startswith('updates'):
            return route.fulfill(status=404, body='')
        return route.fulfill(path=root/(path or 'index.html'))
    page.route('**/*', serve)
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.set_default_timeout(30000)
    page.goto('http://127.0.0.1:49172/')
    page.wait_for_function('window.studioStarted')
    ev = page.evaluate

    def click(key):
        page.locator(f'[data-do="{key}"]:visible').first.click()

    def open_box():
        ev("beginProject(startScene('boxDrawer')); selectLayer('object')")
        page.wait_for_function('models.length===1')

    def from_kit():
        page.click('.selectionAdd')
        click('selection:brand')

    # The owner's path: drop a PDF, keep all pages, add what was found.
    ev("""bytes => {const dt=new DataTransfer();dt.items.add(new File([new Uint8Array(bytes)],'p.pdf',{type:'application/pdf'}));
      window.dispatchEvent(new DragEvent('drop',{dataTransfer:dt,bubbles:true,cancelable:true}))}""", list(pdf()))
    page.click('#kitFromPdf')
    # From the library the kit opens as a board and starts no case by itself.
    page.wait_for_function('!dlg.open && !!kitPage && kitPage===brandKits[0]')
    assert ev('brandKits.length===1 && !brief && !brandKits[0].entries.length && brandKits[0].pdf.size>0')

    open_box()
    from_kit()
    page.wait_for_selector('#sourceKit [data-asset]')
    assert page.locator('#sourceKit [data-asset]').count() == 1
    assert page.get_attribute('#sourceKit [data-asset]', 'title') == 'p · Page 1'
    assert page.inner_text('#sourceKit .kitChoice').split() == ['p', 'Page', '1'] and not page.locator('.kitEmpty').count()
    if shot:
        page.screenshot(path=shot)
    page.locator('#sourceKit [data-asset]').click()
    page.click('[data-surface=print]')
    page.wait_for_function("!dlg.open && selected==='print1'")
    # The print is the page itself, sharp enough for the object, with its blue rectangle.
    assert ev("""() => {
      const img=uploads.get(current().print1), c=surface(img.width,img.height)
      c.drawImage(img,0,0)
      const p=c.getImageData(Math.round(img.width*.15),Math.round(img.height*.35),1,1).data
      return Math.max(img.width,img.height)>=1800 && Math.abs(p[2]-179)<4 && Math.abs(p[0]-26)<4
    }""")
    assert ev('!brandKits[0].entries.length')

    # The same page is offered once and is not stored twice.
    ev("selectLayer('object')")
    from_kit()
    page.wait_for_selector('#sourceKit [data-asset]')
    page.wait_for_function("!$('#sourceKit [role=status]')")
    assert page.locator('#sourceKit [data-asset]').count() == 1
    page.keyboard.press('Escape')

    # Replace offers the same pages and keeps the position of the layer.
    open_box()
    ev("selectLayer('logo')")
    before = ev('current().layers.logo')
    click('replaceArtwork')
    page.wait_for_selector('#sourceKit [data-asset]')
    page.locator('#sourceKit [data-asset]').click()
    page.wait_for_function('!dlg.open && uploads.has(current().logo)')
    assert ev('current().layers.logo') == before

    # It all works after a restart.
    page.wait_for_function('!dirty && !writing && !failure')
    page.reload()
    page.wait_for_function('window.studioStarted')
    page.wait_for_function('brandKits.length===1')
    open_box()
    from_kit()
    page.wait_for_selector('#sourceKit [data-asset]')
    # A damaged document must not hide the way to add materials.
    page.keyboard.press('Escape')
    ev("brandKits[0].pdf=new File(['bad'],'p.pdf')")
    from_kit()
    page.wait_for_function("$('#sourceKit').textContent.includes('Couldn’t read the PDF')")
    assert page.is_visible('#sourceKit [data-do=brandImport]')
    assert not errors, errors


if __name__ == '__main__':
    with sync_playwright() as p:
        browser = p.chromium.launch(channel='chrome')
        run(browser.new_page(viewport={'width': 1440, 'height': 900}))
        browser.close()
    print('PASS pages of a PDF brand kit in the editor')
