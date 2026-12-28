"""A PDF from an earlier session must not stop saving after the browser drops the database: Try again keeps the work and the PDF."""
import sys
from pathlib import Path
from tempfile import TemporaryDirectory
from PIL import Image
from playwright.sync_api import sync_playwright
from file_gone_test import start

# Pillow 12.2 loads a format by the name of the file, and a PDF needs JPEG too.
Image.init()

origin = 'http://127.0.0.1:49172'
# The same document stands in a kit and in a case setup; the others are the unfinished kit, a chat PDF and a chat photo.
first = """async () => {
  const file = (name,type='application/pdf') => new File(['%PDF-'+name.repeat(200000)], name, {type, lastModified:1700000000000})
  brandKits.push({title:'Old kit', pdf:file('kit.pdf'), selected:[1], entries:[]})
  kitDraft = {id:'draft', title:'Draft', pdf:file('draft.pdf'), entries:[], colors:[], fonts:{}, contacts:{}}
  beginProject(startScene('cup'))
  chatSessions.set(document, {chats:{}, media:[{pdf:file('chat.pdf'), name:'chat.pdf', frames:[]}]})
  chatSessions.set(projects[0], {chats:{}, media:[{photo:file('photo.png','image/png'), name:'photo.png', frames:[]}]})
  markDirty()
  return flushStudio()
}"""
files = """async () => {
  const list = [brandKits[0].pdf, kitDraft.pdf, chatSessions.get(document).media[0].pdf, chatSessions.get(projects[0]).media[0].photo]
  return Promise.all(list.map(async f=>[f.name, f.type, f.lastModified, (await f.text().catch(e=>e.name)).length]))
}"""
whole = [[n, t, 1700000000000, 5 + 200000*len(n)] for n, t in
         [('kit.pdf', 'application/pdf'), ('draft.pdf', 'application/pdf'), ('chat.pdf', 'application/pdf'), ('photo.png', 'image/png')]]
edit = "c => { projects[0].frames[0].s.ground = c; markDirty() }"
ground = "projects[0].frames[0].s.ground"


def drop(page, how):
    """The browser closes the database by itself, as after a failed write: every file read from it is dead."""
    # A save that begins at the very moment of the drop may never end: here it must not begin.
    page.evaluate("async () => { clearTimeout(saveTimer); if (writing) await studioWrite; mapDB?.close(); saveError = '' }")
    if how == 'set aside':  # the damaged files are moved away, the new database is empty
        page.context.new_cdp_session(page).send('Storage.clearDataForOrigin', {'origin': origin, 'storageTypes': 'indexeddb'})
    else:
        tab = page.context.new_page()
        tab.goto('chrome://indexeddb-internals')
        tab.get_by_text('Force close').first.click()
        tab.close()
        page.bring_to_front()
    # Asks from here: a page behind another tab draws no frames, and wait_for_function would wait for one.
    for _ in range(100):
        if page.evaluate("saveError") == 'closed':
            return
        page.wait_for_timeout(100)
    raise AssertionError('the database is still open')


def run(p, how):
    errors = []
    with TemporaryDirectory() as folder:
        with start(p, folder+'/profile', errors) as page:
            assert page.evaluate(first), 'the first save'
        with start(p, folder+'/profile', errors) as page:
            ev = page.evaluate
            assert ev(files) == whole, 'an old project opens with its files'
            ev(edit, '#111111')
            assert ev('flushStudio()'), 'and is saved as before'
            # One more document, added now; then it leaves the disk.
            added = Path(folder)/'added.pdf'
            Image.new('RGB', (300, 200), 'blue').save(added)
            size = added.stat().st_size
            ev('importSource()')
            page.set_input_files('#sourceKit [type=file]', added)
            page.wait_for_function('brandKits.length===2')
            ev('dlg.close()')
            assert ev('flushStudio()'), 'the save of the added document'
            added.unlink()
            drop(page, how)
            ev(edit, '#123456')
            if how == 'exit':
                assert ev('exitFlush()'), ('the save before closing', ev('saveError'))
            else:
                problem = ev('restoreSaving()')
                assert not problem, (problem, ev('saveError'))
            assert ev('[failure,dirty]') == ['', False]
            ev(edit, '#654321')
            assert ev('flushStudio()'), 'the next save'
        with start(p, folder+'/profile', errors) as page:
            assert page.evaluate(ground) == '#654321', 'the work after a restart'
            assert page.evaluate(files) == whole, 'the files after a restart'
            assert page.evaluate("brandKits[1].pdf.text().then(t=>[t.slice(0,5),brandKits[1].pdf.size])") == ['%PDF-', size]
    assert not errors, errors


# The kit file can't be read at the start. 'busy': for a moment, 'slow': only its beginning, 'dead': never.
def unreadable(p, state):
    errors = []
    with TemporaryDirectory() as folder:
        with start(p, folder+'/profile', errors) as page:
            assert page.evaluate(first), 'the first save'
        with start(p, folder+'/profile', errors) as page:
            ev = page.evaluate
            page.add_init_script("""if (location.protocol==='http:') {
              const read = Blob.prototype.arrayBuffer, part = Blob.prototype.slice, later = window.setTimeout
              window.state = '%s'
              window.setTimeout = (run,ms,...rest) => later(run, state==='slow' && ms>5000 ? 300 : ms, ...rest)
              Blob.prototype.arrayBuffer = function() {
                return state==='slow' && this.name==='kit.pdf' ? new Promise(()=>{}) : read.call(this)
              }
              Blob.prototype.slice = function(...range) {
                if (!['busy','dead'].includes(state) || this.name!=='kit.pdf') return part.apply(this, range)
                return {arrayBuffer:()=>Promise.reject(new DOMException('','NotReadableError'))}
              }
            }""" % state)
            page.reload()
            page.wait_for_function('window.studioStarted')
            assert ev('[studioLoaded,unreadFiles.size]') == [True, 1], 'the projects open without it'
            drop(page, 'closed')
            ev(edit, '#123456')
            if state == 'busy':
                ev("() => { setTimeout(()=>{ state = '' }, 500) }")
            assert not ev('restoreSaving()'), ev('saveError')
            ev("state = state==='slow' ? '' : state")
            if state == 'dead':
                assert ev('[brandKits[0].pdf.name,brandKits[0].pdf.size,!!brandKits[0].notice]') == ['kit.pdf', 0, True]
                assert ev(files)[1:] == whole[1:]
            else:
                assert ev(files) == whole and not ev('brandKits[0].notice')
        with start(p, folder+'/profile', errors) as page:
            assert page.evaluate(ground) == '#123456'
            assert page.evaluate(files)[state == 'dead':] == whole[state == 'dead':]
    assert not errors, errors


# Another document is open in the import window while the unread one of the kit is read again after the reconnection.
def window(p):
    errors = []
    with TemporaryDirectory() as folder:
        with start(p, folder+'/profile', errors) as page:
            assert page.evaluate(first), 'the first save'
        with start(p, folder+'/profile', errors) as page:
            ev = page.evaluate
            other = Path(folder)/'other.pdf'
            Image.new('RGB', (300, 200), 'blue').save(other, save_all=True, append_images=[Image.new('RGB', (200, 300), 'red')])
            ev('unreadFiles.add(brandKits[0].pdf)')
            ev("""async bytes => { window.old = brandKits[0].pdf
              void openPdf(new File([Uint8Array.from(bytes)],'other.pdf',{type:'application/pdf'}),brandKits[0]) }""", list(other.read_bytes()))
            page.wait_for_selector('#kitFromPdf')
            # The kit has materials, so its document stays in it until an import from the other one is done.
            assert ev('brandKits[0].pdf===old')
            drop(page, 'closed')
            ev(edit, '#123456')
            assert not ev('restoreSaving()'), ev('saveError')
            ev('dlg.close()')
            page.wait_for_timeout(300) # the browser tells about a closed window with a delay
            assert ev("brandKits[0].pdf!==old && brandKits[0].pdf.name==='kit.pdf'"), 'the closed window brings the dead link back'
            drop(page, 'closed')
            ev(edit, '#654321')
            assert not ev('restoreSaving()'), ev('saveError')
            assert ev('brandKits[0].pdf!==old'), 'no dead link in the record'
        with start(p, folder+'/profile', errors) as page:
            assert page.evaluate(ground) == '#654321'
    assert not errors, errors


# The file of the kit is really gone from the profile: the editor opens, and the rest is saved.
def lost(p):
    errors = []
    with TemporaryDirectory() as folder:
        with start(p, folder+'/profile', errors) as page:
            assert page.evaluate(first), 'the first save'
        gone = [f for f in Path(folder).glob('profile/**/*.indexeddb.blob/**/*') if f.is_file() and f.read_bytes()[:12] == b'%PDF-kit.pdf']
        assert gone, 'the file in the profile'
        for file in gone:
            file.unlink()
        with start(p, folder+'/profile', errors) as page:
            ev = page.evaluate
            assert ev('[studioLoaded,unreadFiles.size]') == [True, 0], 'the projects open without it'
            ev(edit, '#123456')
            assert ev('flushStudio()'), 'the save without the file'
            drop(page, 'closed')
            assert not ev('restoreSaving()'), ev('saveError')
            assert ev('[brandKits[0].pdf.name,brandKits[0].pdf.size,!!brandKits[0].notice]') == ['kit.pdf', 0, True]
        with start(p, folder+'/profile', errors) as page:
            assert page.evaluate(ground) == '#123456'
            assert page.evaluate(files)[1:] == whole[1:]
    assert not errors, errors


if __name__ == '__main__':
    cases = {'closed': lambda p: run(p, 'closed'), 'exit': lambda p: run(p, 'exit'), 'set aside': lambda p: run(p, 'set aside'),
             **{state: lambda p, state=state: unreadable(p, state) for state in ('busy', 'slow', 'dead')}, 'lost': lost, 'window': window}
    failed = []
    with sync_playwright() as p:
        for name in sys.argv[1:] or cases:
            try:
                cases[name](p)
                print('ok', name, flush=True)
            except Exception as error:
                failed.append(f'{name}: {error!r}')
                print('FAIL', failed[-1], flush=True)
    assert not failed, '\n'.join(failed)
    print('PASS saving with files from an earlier session')
