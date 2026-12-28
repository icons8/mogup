"""Isolated import routes, using only local assets and synthetic artwork."""
from pathlib import Path
from playwright.sync_api import sync_playwright
from io import BytesIO
from PIL import Image
from flow_test import artwork


def run(page):
    root = Path(__file__).resolve().parents[2]
    errors = []
    def serve(route):
        url = route.request.url
        if url == 'http://127.0.0.1:49173/agent':
            return route.fulfill(json={'providers': []})
        path = url.removeprefix('http://127.0.0.1:49173/') or 'index.html'
        if path.startswith(('http:', 'https:')) or route.request.method != 'GET':
            errors.append(url)
            return route.abort()
        if not (root / path).is_file():
            return route.fulfill(json={})
        return route.fulfill(path=root / path)
    page.route('**/*', serve)
    page.on('dialog', lambda dialog: (errors.append(dialog.message), dialog.dismiss()))
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.set_default_timeout(12000)
    page.goto('http://127.0.0.1:49173/')
    page.wait_for_function('window.studioStarted')
    ev = page.evaluate
    def transfer(data, name, target='#photo', paste=False, mime=''):
        return ev("""([data,name,target,paste,type])=>{
            const dt=new DataTransfer()
            dt.items.add(new File([new Uint8Array(data)],name,{type}))
            const init={dataTransfer:dt,clipboardData:dt,bubbles:true,cancelable:true}
            return document.querySelector(target).dispatchEvent(
                paste ? new ClipboardEvent('paste',init) : new DragEvent('drop',init))
        }""", [list(data), name, target, paste, mime])

    ev("beginProject(startScene('phone18Pro'))")
    svg = b'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 50" onload="alert(1)"><image href="https://invalid.test/remote.png"/><circle cx="50" cy="25" r="23" fill="red"/></svg>'
    mark = ev("JSON.stringify([current().print1,current().layers.print1])")
    transfer(svg, 'example.svg')
    page.click('[data-import=sticker]')
    assert ev("current().layers.print1.sticker && uploads.size===1 && cur.undo.length===1")
    page.click('[data-do=undo]')
    assert ev("JSON.stringify([current().print1,current().layers.print1])") == mark
    page.click('[data-do=redo]')
    assert ev("!isRearMark(current(),'print1')")
    png = artwork('logo.png', '#27a')['buffer']
    transfer(png, 'logo.png', 'body', True)
    page.click('[data-import=screen]')
    assert ev("cur.s.angle===0 && pageImage(current()).width===190 && current().layers.print1.sticker && uploads.size===2")
    transfer(png, 'logo.png')
    page.click('[data-import=brand]')
    assert ev("project.brandAssets.length===1 && !project.mark && uploads.size===3 && cur.undo.length===2")
    pdf = BytesIO()
    Image.new('RGB', (100, 80), 'blue').save(pdf, 'PDF', save_all=True,
        append_images=[Image.new('RGB', (80, 100), 'red')])
    transfer(pdf.getvalue(), 'document', paste=True)
    page.select_option('#importRouter select', '2')
    page.click('[data-import=screen]')
    page.wait_for_function("pageImage(current()).filename==='document · 2'")
    assert ev("brandKits.length===1 && brandKits[0].entries[0].name==='logo.png' && uploads.size===4")
    page.wait_for_function('!dirty && !writing && !failure')
    page.reload()
    page.click('[data-do="project:1"]')
    if ev("page==='board'"): page.click('[data-do=grid]'); page.click('[data-do="frame:0"]')
    assert ev("project.brandAssets.length===1 && pageImage(current()).height===2048 && current().layers.print1.sticker")
    ev("beginProject(startScene('cup'))")
    transfer(png, 'art.png')
    page.click('[data-import=print]')
    assert ev("current().print1 && cur.undo.length===1")
    for fmt in ('GIF', 'BMP', 'AVIF'):
        image = BytesIO()
        Image.new('RGB', (44, 32), 'red').save(image, fmt)
        transfer(image.getvalue(), 'untitled')
        page.wait_for_selector('#importRouter canvas')
        assert fmt in page.locator('#importRouter small').first.inner_text()
        page.keyboard.press('Escape')
    transfer(b'broken', 'invalid.png', mime='image/png')
    page.wait_for_selector('#importRouter :text("Choose another PDF or image")')
    page.keyboard.press('Escape')
    assert ev("uploads.size===5")
    transfer(png, 'art.png', '#question', True, 'image/png')
    page.wait_for_function('chatOwner.media?.length===1')
    assert ev("!dlg.open && uploads.size===5")
    # The logo of a new case: an SVG by choice and by drop, and it stays shapes in the kit.
    logo = "()=>{const e=brandKits.flatMap(k=>k.entries).find(e=>e.uploadId===brief.logo);return [e?.name,!!e?.svg?.includes('<circle'),e?.img.width]}"
    page.wait_for_function('!dirty && !writing')
    page.click('[data-do=home]')
    page.click('header [data-do=startCase]')
    page.fill('#caseName', 'Vector')
    page.set_input_files('#brandFile', {'name': 'notes.txt', 'mimeType': 'text/plain', 'buffer': b'not a picture'})
    page.wait_for_selector('#toast:has-text("Choose an SVG, PNG, JPG or WebP up to 12 MB")')
    assert ev("!brief.logo")
    ev("document.querySelector('#brandFile').dataset.role='logo'")
    page.set_input_files('#brandFile', {'name': 'chosen.svg', 'mimeType': 'image/svg+xml', 'buffer': svg})
    page.wait_for_function('brief.logo')
    assert ev(logo) == ['chosen.svg', True, 2048]
    ev("brief.logo=null;refreshCase()")
    transfer(svg.replace(b'red', b'blue'), 'dropped.svg', '#caseName')
    page.click('[data-import=brand]')
    page.wait_for_function('brief.logo')
    assert ev("[brief.logo.svg?.includes('blue'),brief.newAssets.at(-1).name,brief.newAssets.at(-1).svg?.includes('blue')]") == [True, 'dropped.svg', True]
    assert not errors, errors


if __name__ == '__main__':
    with sync_playwright() as p:
        b = p.chromium.launch(channel='chrome')
        run(b.new_page(viewport={'width': 1280, 'height': 735}))
        b.close()
        print('PASS artwork routes, sticker, screen, kit, PDF, undo, reload, chat')
