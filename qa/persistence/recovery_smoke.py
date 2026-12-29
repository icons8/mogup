"""What a person sees when projects cannot be saved in the browser; throwaway profile, no network."""
import argparse
from pathlib import Path
from tempfile import TemporaryDirectory
from playwright.sync_api import sync_playwright

# window.fault: 'open' refuses the database, 'write' and 'space' abort a save. sessionStorage keeps it over a reload.
fault = """() => {
  window.fault = sessionStorage.fault || '';
  window.opens = 0;
  const open = IDBFactory.prototype.open, put = IDBObjectStore.prototype.put;
  IDBFactory.prototype.open = function(name, ...rest) {
    if (name === 'mockk-studio') window.opens++;
    if (window.fault === 'open') throw new DOMException('blocked', 'SecurityError');
    return open.call(this, name, ...rest);
  };
  IDBObjectStore.prototype.put = function(...args) {
    if (window.fault === 'space') throw new DOMException('full', 'QuotaExceededError');
    const req = put.apply(this, args);
    if (window.fault === 'write') this.transaction.abort();
    return req;
  };
}"""
saved = """async () => {
  const {connection,values} = await readStudioSnapshot(); connection.close();
  const s = values.find(v=>v.projects);
  return s && {revision:s.revision, names:s.projects.map(p=>p.name), marks:s.projects.map(p=>p.mark||null),
    bgs:s.projects.map(p=>p.frames[0].s.bg), images:values.filter(v=>v.id!==undefined).map(v=>[v.id,v.img.width])};
}"""
picture = "async w => createImageBitmap(new ImageData(w, 4))"

def run(root, channel, shots=None):
    with TemporaryDirectory(prefix='mogup-synthetic-') as profile, sync_playwright() as pw:
        opts = dict(headless=True, args=['--enable-unsafe-swiftshader'], accept_downloads=False, viewport=dict(width=1440, height=900))
        if channel: opts['channel'] = channel
        with pw.chromium.launch_persistent_context(profile, **opts) as ctx:
            ctx.route('http**://**/*', lambda r: r.abort())
            ctx.add_init_script('(' + fault + ')()')
            p = ctx.new_page()
            p.on('dialog', lambda d: d.accept())
            dialog, notice = p.locator('#saveRecovery'), p.locator('#saveNotice')
            def boot(mode=''):
                p.goto((root / 'index.html').as_uri(), wait_until='domcontentloaded')
                p.evaluate('m => { sessionStorage.fault = m }', mode)
                p.reload(wait_until='domcontentloaded')
                assert p.evaluate('studioStarted')
            def closed():
                # Closed at once; the picture of the window then fades out.
                assert not dialog.evaluate('d => d.open')
                dialog.wait_for(state='hidden', timeout=15000)
                return True
            def press(action): dialog.locator('[data-save="' + action + '"]').click()
            def shot(name):
                if not shots: return
                shots.mkdir(parents=True, exist_ok=True)
                for theme in ('light', 'dark'):
                    p.evaluate('t => { document.documentElement.dataset.theme = t }', theme)
                    for width in (1440, 420):
                        p.set_viewport_size(dict(width=width, height=900))
                        p.wait_for_timeout(250)
                        p.screenshot(path=shots / f'{name}-{theme}-{width}.png')
                p.set_viewport_size(dict(width=1440, height=900))

            # A healthy browser: no warning, and a project with an image and a background is saved.
            boot()
            assert not dialog.is_visible() and not notice.is_visible()
            p.evaluate("""async make => {
              const picture = eval(make), f = beginProject(samples[0]);
              project.name = 'Old project';
              const id = '\\u0000asset'+uploads.size; uploads.set(id, await picture(11)); project.mark = id;
              f.s.bg = bgNames.push('Old paper')-1; customImages.set(f.s.bg, await picture(12));
              chatSessions.set(document, {draft:'Old text', media:[], chats:{}}); markDirty();
            }""", picture)
            p.wait_for_function('!dirty && !writing && !failure')
            old = p.evaluate(saved)
            assert 'Old project' in old['names']

            # The database does not open: the warning is there before any work and cannot be waved away by Escape.
            boot('open')
            dialog.wait_for(state='visible', timeout=15000)
            assert 'isn’t being saved' in dialog.inner_text()
            assert dialog.locator('[data-save="consent"]').count() == 0, 'a browser must not offer to replace the database'
            p.keyboard.press('Escape'); p.keyboard.press('Escape')
            assert dialog.is_visible()
            shot('browser-warning')
            press('retry')
            p.wait_for_function("!saveBusy")
            assert 'Still not saving.' in dialog.inner_text()
            press('continue')
            assert closed() and notice.is_visible()
            shot('browser-continue')

            # Work made without saving joins the old projects once the database opens.
            p.evaluate("""async make => {
              const picture = eval(make), f = beginProject(samples[1]);
              project.name = 'New project';
              const id = '\\u0000asset'+uploads.size; uploads.set(id, await picture(21)); project.mark = id;
              f.s.bg = bgNames.push('New paper')-1; customImages.set(f.s.bg, await picture(22)); f.s.opaqueBg = f.s.lastPhoto = f.s.bg;
              const home = chatSessions.get(document) || {media:[], chats:{}}; home.draft = 'New text'; chatSessions.set(document, home); markDirty();
            }""", picture)
            assert notice.is_visible() and not dialog.is_visible()
            p.evaluate("fault = ''; sessionStorage.fault = ''")
            notice.locator('[data-save="open"]').click()
            with p.expect_navigation():
                dialog.locator('[data-save="retry"]').dblclick()
            assert p.evaluate('studioStarted')
            assert closed() and not notice.is_visible()
            both = p.evaluate(saved)
            assert both['names'] == old['names'] + ['New project'], both
            widths = dict((str(k), w) for k, w in both['images'])
            for name, mark, bg in (('Old project', 11, 12), ('New project', 21, 22)):
                i = both['names'].index(name)
                assert widths[both['marks'][i]] == mark and widths[str(both['bgs'][i])] == bg, both
            assert p.evaluate("projects.map(p=>p.name)") == both['names']
            assert p.evaluate("(({bg,opaqueBg,lastPhoto}) => bg === opaqueBg && bg === lastPhoto)(projects.at(-1).frames[0].s)")
            assert p.evaluate("chatSessions.get(document).draft") == 'Old text\nNew text'

            # A save fails in the middle of work: the warning comes at once and the work stays in the window.
            for mode, text in (('write', 'couldn’t save your last changes'), ('space', 'not enough disk space')):
                p.evaluate("m => { run('projects'); project = projects.at(-1); selectFrame(project.frames[0]); fault = m; project.name = 'Changed '+m; markDirty() }", mode)
                dialog.wait_for()
                assert text in dialog.inner_text().lower(), dialog.inner_text()
                if mode == 'write': shot('failure-during-work')
                assert p.evaluate(saved)['names'][-1] != 'Changed ' + mode
                press('retry'); p.wait_for_function('!saveBusy')
                assert dialog.is_visible() and p.evaluate('!!failure')
                p.evaluate("fault = ''; opens = 0")
                dialog.locator('[data-save="retry"]').dblclick()
                dialog.wait_for(state='hidden')
                assert p.evaluate('opens') == 2, 'one connection and one check, even after a double click'
                assert p.evaluate(saved)['names'][-1] == 'Changed ' + mode
                assert p.evaluate("page === 'editor' && !failure && !dirty")

            # An unsaved frame becomes a draft when saving returns.
            p.evaluate("""async () => { run('projects'); await flushStudio(); openTemporaryFrame(samples[2]);
              change(s => { s.ground = '#123456' }); clearTimeout(saveTimer); fault = 'write'; failure = tr('flow.notSaved'); showSave() }""")
            dialog.wait_for()
            count = len(p.evaluate(saved)['names'])
            p.evaluate("fault = ''"); press('retry'); dialog.wait_for(state='hidden')
            assert len(p.evaluate(saved)['names']) == count + 1 and p.evaluate("!temporary && project.kind === 'draft'")
            final = p.evaluate(saved)

            # A newer save from another window is never overwritten.
            other = ctx.new_page(); other.goto((root / 'index.html').as_uri()); other.evaluate('studioStarted')
            other.evaluate("projects[0].name = 'Other window'; markDirty(); flushStudio()")
            p.evaluate("projects[0].name = 'Stale'; markDirty()")
            dialog.wait_for(); assert 'saved in another Mogup window' in dialog.inner_text()
            press('retry'); p.wait_for_function('!saveBusy')
            assert dialog.is_visible() and p.evaluate(saved)['names'][0] == 'Other window'
            other.close()

            # After a reload everything saved is there and no warning is shown.
            boot()
            assert closed()
            assert p.evaluate('projects.length') == len(final['names'])
    print('PASS: healthy / refused open / retry / continue / joined work / failed write / no space / double click / draft / other window / reload')

if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('--ui', type=Path, default=Path(__file__).resolve().parents[2])
    ap.add_argument('--channel', default='chrome')
    ap.add_argument('--shots', type=Path)
    a = ap.parse_args()
    run(a.ui.resolve(), a.channel, a.shots)
