"""A second PDF that does not open leaves a brand kit its own document and chosen pages, also after a restart."""
from io import BytesIO
from tempfile import TemporaryDirectory
from PIL import Image
from playwright.sync_api import sync_playwright
from brand_test import pdf
from file_gone_test import start

KIT = 'kit=>[kit.pdf.name,kit.pdf.size,kit.selected]'
STATUS = "document.querySelector('#sourceKit small').textContent"


def book(*colors):
    out = BytesIO()
    first, *rest = [Image.new('RGB', (300, 200), color) for color in colors]
    first.save(out, 'PDF', save_all=True, append_images=rest)
    return out.getvalue()


# The keys match no password, so the reader asks for one.
def locked():
    key = b'<' + b'5a'*32 + b'>'
    trailer = b'/Encrypt << /Filter /Standard /V 1 /R 2 /P -4 /O ' + key + b' /U ' + key + b' >> /ID [<00> <00>] /Root 1 0 R'
    return pdf().replace(b'/Root 1 0 R', trailer)


BAD = {'locked': (locked(), 'Remove the PDF protection first.'), 'damaged': (b'%PDF-1.4\nnothing to read', None)}


def add(page, name, data):
    page.set_input_files('#overview .kitFiles >> nth=0', {'name': name, 'mimeType': 'application/pdf', 'buffer': data})


def refused(page, message):
    page.wait_for_function("text=>{const now="+STATUS+";return text ? now===text : /invalid|structure/i.test(now)}", arg=message)
    assert page.locator('#kitFromPdf').count() == 0


def ready_kit(p, what):
    data, message = BAD[what]
    own = book('blue', 'red', 'green')
    kept = ['own.pdf', len(own), [1, 3]]
    errors = []
    with TemporaryDirectory() as folder:
        with start(p, folder+'/profile', errors) as page:
            ev = page.evaluate
            ev('importSource()')
            page.set_input_files('#sourceKit [type=file]', {'name': 'own.pdf', 'mimeType': 'application/pdf', 'buffer': own})
            for n in (0, 2):
                page.locator('.importPages input').nth(n).check()
            page.click('#kitFromPdf')
            page.wait_for_function('brandKits[0]?.entries && !brandJobs.size')
            ev("dlg.close(); page='projects'; brandLibrary(brandKits[0])")
            assert ev('('+KIT+')(brandKits[0])') == kept
            add(page, what+'.pdf', data)
            refused(page, message)
            ev('dlg.close()')
            assert ev('flushStudio()')
            assert ev('('+KIT+')(brandKits[0])') == kept, 'after the window closed'
        with start(p, folder+'/profile', errors) as page:
            ev = page.evaluate
            assert ev('brandKits.length') == 1 and ev('('+KIT+')(brandKits[0])') == kept, 'after a restart'
            ev('void openPdf(brandKits[0].pdf,brandKits[0])')
            page.wait_for_function("document.querySelectorAll('.importPages canvas').length===3")
            assert page.locator('.importPages input').evaluate_all('a=>a.map(b=>b.checked)') == [True, False, True]
            ev('dlg.close()')
            # A PDF that opens still takes the place, with no pages chosen yet.
            ev("page='projects'; brandLibrary(brandKits[0])")
            new = book('white', 'black')
            add(page, 'new.pdf', new)
            page.wait_for_selector('#kitFromPdf')
            assert ev('('+KIT+')(brandKits[0])') == ['new.pdf', len(new), []]
            assert page.locator('.importPages input:checked').count() == 0
            page.locator('.importPages input').last.check()
            page.click('#kitFromPdf')
            page.wait_for_function('!brandJobs.size && brandKits[0].selected.length===1')
            ev('dlg.close()')
            assert ev('('+KIT+')(brandKits[0])') == ['new.pdf', len(new), [2]]
    assert not errors, errors


def new_kit(p):
    """A kit started from a PDF that does not open is kept with that PDF, as before."""
    errors = []
    with TemporaryDirectory() as folder:
        with start(p, folder+'/profile', errors) as page:
            for i, (what, (data, message)) in enumerate(BAD.items()):
                page.evaluate('importSource()')
                page.set_input_files('#sourceKit [type=file]', {'name': what+'.pdf', 'mimeType': 'application/pdf', 'buffer': data})
                refused(page, message)
                page.evaluate('dlg.close()')
                assert page.evaluate('brandKits.length') == i+1
                assert page.evaluate('i=>['+'brandKits[i].title,...('+KIT+')(brandKits[i])]', i) == [what, what+'.pdf', len(data), None]
    assert not errors, errors


if __name__ == '__main__':
    failed = []
    with sync_playwright() as p:
        for name, check in (('locked', lambda: ready_kit(p, 'locked')), ('damaged', lambda: ready_kit(p, 'damaged')), ('new kit', lambda: new_kit(p))):
            try:
                check()
                print('ok', name, flush=True)
            except Exception as error:
                failed.append(f'{name}: {error!r}')
                print('FAIL', failed[-1], flush=True)
    assert not failed, '\n'.join(failed)
    print('PASS a PDF that does not open')
