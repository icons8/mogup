"""A file added to a brand kit or the chat may leave the disk: the work is still saved and opens again."""
from contextlib import contextmanager
from pathlib import Path
from tempfile import TemporaryDirectory
from PIL import Image
from playwright.sync_api import sync_playwright
from brand_test import pdf

root = Path(__file__).resolve().parents[2]


@contextmanager
def start(p, profile, errors):
    context = p.chromium.launch_persistent_context(profile, channel='chrome', viewport={'width': 1440, 'height': 900})
    try:
        page = context.pages[0]

        def serve(route):
            path = route.request.url.split('49172/')[-1].split('?')[0] or 'index.html'
            if route.request.method != 'GET' or not (root/path).is_file():
                return route.fulfill(status=404, body='')
            return route.fulfill(path=root/path)
        page.route('**/*', serve)
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.set_default_timeout(60000)
        page.goto('http://127.0.0.1:49172/')
        page.wait_for_function('window.studioStarted')
        yield page
    finally:
        context.close()


# The browser must get a path: a file made of bytes stays in memory and never shows the loss.
def run(p, what, gone):
    errors = []
    with TemporaryDirectory() as folder:
        file = Path(folder)/('photo.png' if what == 'chat photo' else 'Brand book.pdf')
        first = Image.new('RGB', (300, 200), 'blue')
        first.save(file, **({} if file.suffix == '.png' else {'save_all': True, 'append_images': [Image.new('RGB', (200, 300), 'red')]}))
        size = file.stat().st_size
        with start(p, folder+'/profile', errors) as page:
            ev = page.evaluate
            if what == 'kit':
                ev('importSource()')
                page.set_input_files('#sourceKit [type=file]', file)
                page.locator('.importPages input').first.check()
                page.click('#kitFromPdf')
                page.wait_for_function('brandKits[0]?.entries && !brandJobs.size')
                ev('dlg.close()')
            else:
                page.set_input_files('#media', file)
                page.wait_for_function('chatOwner.media?.length===1 && !chatOwner.preparing')
            assert ev('flushStudio()'), 'the first save'
            if gone == 'deleted':
                file.unlink()
            elif gone == 'renamed':
                file.rename(file.with_name('other'+file.suffix))
            else:
                file.write_bytes(b'something else')
            ev("beginProject(startScene('cup')); change(s=>{s.ground='#123456'})")
            assert ev('flushStudio()'), 'the save after the file was '+gone

        with start(p, folder+'/profile', errors) as page:
            ev = page.evaluate
            assert ev("projects.some(p=>p.frames.some(f=>f.s.ground==='#123456'))"), 'the frame'
            if what == 'kit':
                assert ev('[brandKits.length,brandKits[0].pdf.name,brandKits[0].pdf.size,brandKits[0].selected]') == [1, file.name, size, [1]]
                ev('void openPdf(brandKits[0].pdf,brandKits[0])')
                page.wait_for_function("document.querySelectorAll('.importPages canvas').length===2")
                assert page.locator('.importPages input').evaluate_all('a=>a.map(b=>b.checked)') == [True, False]
                page.locator('.importPages input').last.check()
                page.click('#kitFromPdf')
                page.wait_for_function('!brandJobs.size && brandKits[0].selected.length===2')
            else:
                key = 'photo' if what == 'chat photo' else 'pdf'
                assert ev("""async key=>{const [m]=chatSessions.get(document).media, bytes=await m[key].arrayBuffer()
                  return [m.name,m[key].name,bytes.byteLength]}""", key) == [file.name, file.name, size]
    assert not errors, errors


# The document is read before the kit is made, so the window can fail or close in between.
def reading(p):
    errors = []
    with TemporaryDirectory() as folder:
        with start(p, folder+'/profile', errors) as page:
            ev = page.evaluate
            ev("""() => {window.pdfFile=(name,read)=>Object.assign(new File(['%PDF-'],name,{type:'application/pdf'}),{arrayBuffer:read})
              void openPdf(pdfFile('bad.pdf',()=>Promise.reject(new DOMException('','NotReadableError'))))}""")
            page.wait_for_selector('#sourceKit :text("Couldn’t read the PDF.")')
            assert ev('brandKits.length') == 0
            ev("dlg.close(); chatOwner.media=[]; attachMedia([pdfFile('bad.pdf',()=>Promise.reject(Error()))])")
            assert ev('!chatOwner.media.length && !chatOwner.preparing')
            # Closed while reading: a new kit is kept, a kit with materials keeps its own document.
            close = """async ([kit,data])=>{let done; const opened=openPdf(pdfFile('new.pdf',()=>new Promise(r=>{done=r})),kit===null?null:brandKits[kit])
              dlg.close(); done(new Uint8Array(data).buffer); await opened}"""
            ev(close, [None, list(pdf())])
            assert ev('[brandKits.length,brandKits[0].title,brandKits[0].pdf.name]') == [1, 'new', 'new.pdf']
            ev("Object.assign(brandKits[0],{entries:[],selected:[1],pdf:new File(['x'],'own.pdf')})")
            ev(close, [0, list(pdf())])
            assert ev('[brandKits.length,brandKits[0].pdf.name,brandKits[0].selected]') == [1, 'own.pdf', [1]]
    assert not errors, errors


if __name__ == '__main__':
    failed = []
    with sync_playwright() as p:
        for what in ('kit', 'chat PDF', 'chat photo'):
            for gone in ('deleted', 'renamed', 'overwritten'):
                try:
                    run(p, what, gone)
                    print('ok', what, gone, flush=True)
                except Exception as error:
                    failed.append(f'{what} {gone}: {error!r}')
                    print('FAIL', failed[-1], flush=True)
        try:
            reading(p)
        except Exception as error:
            failed.append(f'reading: {error!r}')
    assert not failed, '\n'.join(failed)
    print('PASS files that left the disk')
