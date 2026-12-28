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
            page.wait_for_function('brandKits[0]?.entries && !brandJobs.has(brandKits[0])')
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
            # A PDF that opens takes the place only after its import, also when Mogup closes with the window open.
            ev("page='projects'; brandLibrary(brandKits[0])")
            new = book('white', 'black')
            add(page, 'new.pdf', new)
            page.wait_for_selector('#kitFromPdf')
            page.locator('.importPages input').first.check()
            assert ev('markDirty(),flushStudio()')
        with start(p, folder+'/profile', errors) as page:
            ev = page.evaluate
            assert ev('('+KIT+')(brandKits[0])') == kept, 'after Mogup closed with the import window open'
            # The pages of the first document were looked at: they are not offered after the import.
            ev("kitPages.set(brandKits[0],new Map([[2,{name:'old',thumb:''}]])); page='projects'; brandLibrary(brandKits[0])")
            add(page, 'new.pdf', new)
            page.wait_for_selector('#kitFromPdf')
            assert page.locator('.importPages input:checked').count() == 0
            page.locator('.importPages input').last.check()
            page.click('#kitFromPdf')
            page.wait_for_function("!brandJobs.has(brandKits[0]) && brandKits[0].pdf.name==='new.pdf'")
            ev('dlg.close()')
            assert ev('('+KIT+')(brandKits[0])') == ['new.pdf', len(new), [2]] and not ev('kitPages.has(brandKits[0])')
    assert not errors, errors


def new_kit(p):
    """A PDF that does not open makes no kit, from the import window and from the chat."""
    errors = []
    with TemporaryDirectory() as folder:
        with start(p, folder+'/profile', errors) as page:
            for what, (data, message) in BAD.items():
                page.evaluate('importSource()')
                page.set_input_files('#sourceKit [type=file]', {'name': what+'.pdf', 'mimeType': 'application/pdf', 'buffer': data})
                refused(page, message)
                page.evaluate('dlg.close()')
                assert page.evaluate('brandKits.length') == 0
                assert page.evaluate("data=>prepareChatPdf(new File([new Uint8Array(data)],'a.pdf'),()=>true,()=>{}).then(()=>'opened',()=>brandKits.length)", list(data)) == 0
    assert not errors, errors


def two_documents(p):
    """A second PDF opened during the import of the first or right after another window, and a late event about a closed window."""
    errors = []
    with TemporaryDirectory() as folder:
        with start(p, folder+'/profile', errors) as page:
            ev = page.evaluate
            ev("""files=>{window.pdfs=Object.fromEntries(files.map(([name,data])=>[name,new File([new Uint8Array(data)],name,{type:'application/pdf'})]))
              window.freed=[]; const load=loadPdf
              loadPdf=async(file,...more)=>{const doc=await load(file,...more),end=doc.destroy.bind(doc);doc.destroy=()=>{freed.push(file.name);return end()};return doc}
              const read=analyzeBrand; window.gate=Promise.withResolvers()
              analyzeBrand=async(...a)=>{await gate.promise;return read(...a)}}""",
              [[name, list(book(*colors))] for name, colors in {'first.pdf': ('blue', 'red'), 'second.pdf': ('white', 'black'),
                'third.pdf': ('green', 'white'), 'long.pdf': ['blue']*60}.items()])
            # The first import is put aside, the second PDF is only looked at.
            ev("void openPdf(pdfs['first.pdf'])")
            page.locator('.importPages input').first.check(); page.click('#kitFromPdf')
            page.wait_for_function('brandJobs.has(brandKits[0])'); ev('dlg.close()')
            ev("void openPdf(pdfs['second.pdf'],brandKits[0])"); page.locator('.importPages input').last.check()
            assert ev('brandKits[0].pdf.name') == 'first.pdf'
            ev('dlg.close()'); page.wait_for_function("freed.includes('second.pdf')")
            ev('gate.resolve()'); page.wait_for_function('brandKits[0].entries && !brandJobs.has(brandKits[0])')
            assert ev('['+KIT+"][0](brandKits[0]).filter((_,i)=>i!==1)") == ['first.pdf', [1]]
            page.wait_for_function("freed.includes('first.pdf')")
            # One window is closed and the next opens in the same moment: neither document takes the place without an import.
            for first, then in (('second.pdf', 'third.pdf'), ('third.pdf', 'second.pdf')):
                ev("name=>openPdf(pdfs[name],brandKits[0])", first); page.wait_for_selector('#kitFromPdf')
                ev("name=>{dlg.close(); return openPdf(pdfs[name],brandKits[0])}", then); page.wait_for_selector('#kitFromPdf')
                assert ev("document.querySelector('#sourceKit strong').textContent") == then
                ev('dlg.close()'); assert ev('brandKits[0].pdf.name') == 'first.pdf'
            # The event about the window before comes when the next one is open already: all its pages are still drawn.
            ev("openPdf(pdfs['long.pdf'],brandKits[0])"); page.wait_for_selector('.importPages canvas')
            ev("dlg.dispatchEvent(new Event('close'))")
            page.locator('.importPages label').last.scroll_into_view_if_needed()
            page.wait_for_selector('.importPages label:last-child canvas'); assert ev("!freed.includes('long.pdf')")
            ev('dlg.close()'); page.wait_for_function("freed.includes('long.pdf')")
    assert not errors, errors


# One picture on the whole page, as a scanner saves it.
def scan(w, h):
    out = BytesIO()
    Image.new('RGB', (w, h), 'red').save(out, 'PDF', resolution=600)
    return out.getvalue()


# The same page with a line of text over the scan.
def with_text(data):
    data = data.replace(b'/ProcSet', b'/Font << /F1 << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> >> /ProcSet')
    at = data.rindex(b'stream\n', 0, data.rindex(b'endstream')) + 7
    draw = data[at:data.index(b'endstream', at)].strip()
    new = draw + b'\nBT /F1 90 Tf 40 40 Td (Page title) Tj ET'
    head = data.rindex(b'/Length', 0, at)
    return data[:head] + b'/Length %d >>\nstream\n' % len(new) + new + b'\n' + data[data.index(b'endstream', at):]


def left_out(p):
    """A page with text whose scan is too large says that a picture is not shown. Other pages do not."""
    errors = []
    with TemporaryDirectory() as folder:
        with start(p, folder+'/profile', errors) as page:
            large = with_text(scan(10000, 7000))
            # The size of the picture in objects of their own, and another trouble instead of the large picture.
            apart = large.replace(b'/Width 10000', b'/Width 98 0 R').replace(b'/Height 7000', b'/Height 99 0 R').replace(
                b'\nxref', b'\n98 0 obj\n10000\nendobj\n99 0 obj\n7000\nendobj\nxref')
            other = large.replace(b' Do', b'x Do')
            for data, missing in (with_text(scan(7000, 5000)), False), (large, True), (apart, True), (other, False):
                shown = page.evaluate('''async data=>{
                  const file=new File([new Uint8Array(data)],'scan.pdf'), doc=await loadPdf(file)
                  const one={...await pdfPage(doc,1,1230),cropSource:pdfCropSource(file)}
                  await doc.destroy()
                  reviewBrand([],[],'Scan',[one],'')
                  await one.leavesOut
                  await new Promise(requestAnimationFrame)
                  return [one.text.includes('Page title'),one.blank,$('#cropFeedback').textContent]
                }''', list(data))
                assert shown[:2] == [True, False] and shown[2].startswith('A picture on this page') is missing, shown
    assert not errors, errors


def big_scan(p):
    """A scan of 7000 × 5000 is drawn. A page left empty by a larger one says so."""
    errors = []
    with TemporaryDirectory() as folder:
        with start(p, folder+'/profile', errors) as page:
            for size, empty in ((7000, 5000), False), ((10000, 7000), True):
                blank = page.evaluate('''async data=>{
                  const doc=await loadPdf(new File([new Uint8Array(data)],'scan.pdf'))
                  const shown={...await pdfPage(doc,1,1230)}
                  await doc.destroy()
                  reviewBrand([],[],'Scan',[shown],'')
                  return [shown.blank,$('#cropFeedback').textContent]
                }''', list(scan(*size)))
                assert blank[0] is empty and blank[1].startswith('This page looks empty') is empty, blank
    assert not errors, errors


if __name__ == '__main__':
    failed = []
    with sync_playwright() as p:
        for name, check in (('locked', lambda: ready_kit(p, 'locked')), ('damaged', lambda: ready_kit(p, 'damaged')), ('new kit', lambda: new_kit(p)), ('big scan', lambda: big_scan(p)), ('left out', lambda: left_out(p)), ('two documents', lambda: two_documents(p))):
            try:
                check()
                print('ok', name, flush=True)
            except Exception as error:
                failed.append(f'{name}: {error!r}')
                print('FAIL', failed[-1], flush=True)
    assert not failed, '\n'.join(failed)
    print('PASS a PDF that does not open')
