"""The number of the last save is stored twice. When only the copy kept apart is wrong, saving goes on and corrects it.
Work saved by another copy of Mogup is never written over."""
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[2]

# Changes the database past the window: the number kept apart (null removes it) and the record.
rewrite = """async ({number, record, oldRecord}) => {
  const {connection,values} = await readStudioSnapshot(), saved = values.find(v=>v.projects)
  const tx = connection.transaction('studio','readwrite'), store = tx.objectStore('studio')
  if (number === null) store.delete('revision')
  else if (number !== undefined) store.put(saved.revision+number, 'revision')
  if (oldRecord) { delete saved.savedBy; store.put(saved, 'projects') }
  if (record) {
    saved.projects[0].name = 'Other copy'
    store.put({...saved, ...record, revision:saved.revision+(record.revision || 0)}, 'projects')
  }
  await new Promise(resolve => { tx.oncomplete = resolve })
  connection.close()
}"""
stored = """async () => {
  const {connection,values} = await readStudioSnapshot()
  connection.close()
  const saved = values.find(v=>v.projects)
  return [saved?.projects.map(p=>p.name), saved?.revision === values.find(v=>typeof v === 'number')]
}"""
save = "name => { projects[0].name = name; markDirty(); return flushStudio() }"
wrong = {'lower': {'number': -4}, 'higher': {'number': 3}, 'missing': {'number': None},
         'lower, old record': {'number': -4, 'oldRecord': True}, 'missing, old record': {'number': None, 'oldRecord': True}}
# What the other copy left, and the number kept apart beside it.
other = {'newer': {'record': {'savedBy': 'other', 'revision': 1}, 'number': 1},
         'newer, wrong number': {'record': {'savedBy': 'other', 'revision': 1}, 'number': -4},
         'newer, no number': {'record': {'savedBy': 'other', 'revision': 1}, 'number': None},
         'newer, number of this window': {'record': {'savedBy': 'other', 'revision': 1}, 'number': 0},
         'same number': {'record': {'savedBy': 'other'}, 'number': -4},
         'same number everywhere': {'record': {'savedBy': 'other'}, 'number': 0},
         'older version': {'record': {'savedBy': None, 'revision': 1}, 'number': 1}}


def refused(ev, answer):
    assert not answer and ev('saveError') == 'copy', (answer, ev('saveError'))
    assert ev('restoreSaving()'), 'Fix must not write over the other copy either'
    assert ev(stored)[0][0] == 'Other copy'


def serve(route):
    path = route.request.url.split('49172/')[-1].split('?')[0] or 'index.html'
    found = route.request.method == 'GET' and (root/path).is_file()
    return route.fulfill(path=root/path) if found else route.fulfill(status=404, body='')


def opened(context):
    page = context.new_page()
    page.goto('http://127.0.0.1:49172/')
    page.wait_for_function('window.studioStarted')
    return page


def run(browser, case):
    kind, _, what = case.partition(': ')
    errors = []
    with browser.new_context(viewport={'width': 1440, 'height': 900}) as context:
        context.route('**/*', serve)
        context.on('weberror', lambda e: errors.append(str(e.error)))
        with opened(context) as page:
            ev = page.evaluate
            assert ev("() => { beginProject(startScene('cup')); beginProject(startScene('box')); markDirty(); return flushStudio() }"), 'the first save'
            assert ev(stored)[1]
            if kind == 'open':
                ev(rewrite, wrong[what])
                assert ev(save, 'Saved') and ev(stored)[1] and ev(stored)[0][0] == 'Saved', ev('failure')
            elif kind == 'other':
                ev(rewrite, other[what])
                refused(ev, ev(save, 'Stale'))
            elif kind == 'empty':
                # A window that opened an empty database.
                ev("() => { revision = 0; recordMark = undefined }")
                if what == 'other copy first':
                    ev(rewrite, {'record': {'savedBy': 'other'}, 'number': None})
                    refused(ev, ev(save, 'Stale'))
                else:
                    ev("() => new Promise(done => { const tx = db.transaction('studio','readwrite'); tx.objectStore('studio').clear(); tx.oncomplete = () => done() })")
                    assert ev(save, 'First') and ev(stored)[1] and ev(stored)[0][0] == 'First', ev('failure')
            elif kind == 'number only':
                ev("() => new Promise(done => { const tx = db.transaction('studio','readwrite'); tx.objectStore('studio').delete('projects'); tx.oncomplete = () => done() })")
            else:
                ev(rewrite, wrong.get(what, {'number': -4}))
        if kind in ('open', 'other', 'empty'):
            assert not errors, errors
            return
        with opened(context) as page:
            ev = page.evaluate
            if kind == 'cleared':
                assert ev("() => { projects.length = 0; markDirty(); return flushStudio() }"), ev('failure')
                assert ev(stored) == [[], True]
            elif kind == 'fix':
                # The window had already refused to save. No save of its own may get ahead of the button.
                ev("async () => { clearTimeout(saveTimer); await studioWrite }")
                ev(rewrite, wrong['higher'])
                assert not ev(stored)[1]
                ev("""async () => {
                  dirty = true; failure = tr('flow.anotherCopyIsOpen'); saveError = 'copy'; showSave()
                  while (!saveDialog.open) await new Promise(done => setTimeout(done))
                  saveDialog.querySelector('[data-save=retry]').click()
                }""")
                page.wait_for_function('!saveBusy')
                assert ev("!failure && !dirty && !document.querySelector('#saveRecovery').open") and ev(stored)[1], ev('failure')
            elif kind == 'two windows':
                # Both opened the same record beside a wrong number: the first save wins, the second is refused.
                second = opened(context)
                assert ev(save, 'Other copy'), ev('failure')
                refused(second.evaluate, second.evaluate(save, 'Stale'))
                assert ev(save, 'Next')
            elif kind == 'site data cleared':
                # A new window counts from zero in a new database and comes to the number of the old window.
                for _ in range(3): assert ev(save, 'Old')
                context.new_cdp_session(page).send('Storage.clearDataForOrigin', {'origin': 'http://127.0.0.1:49172', 'storageTypes': 'indexeddb'})
                page.wait_for_function("saveError === 'closed'")
                second = opened(context)
                assert second.evaluate("() => { beginProject(startScene('cup')); markDirty(); return flushStudio() }")
                while second.evaluate('revision') < ev('revision'):
                    assert second.evaluate(save, 'Other copy')
                assert second.evaluate('revision') == ev('revision')
                ev("""async () => {
                  dirty = true; showSave()
                  while (!saveDialog.open) await new Promise(done => setTimeout(done))
                  saveDialog.querySelector('[data-save=retry]').click()
                }""")
                page.wait_for_function('!saveBusy')
                assert ev("saveError === 'copy' && saveDialog.open"), 'Fix must not write over the new window'
                assert second.evaluate(stored)[0][0] == 'Other copy' and second.evaluate(save, 'Next'), second.evaluate(stored)
            elif kind == 'number only':
                # The number is there, the record is not: nothing to write over.
                assert ev("() => { projects.length = 0; beginProject(startScene('cup')); return revision === 0 }")
                assert ev(save, 'First') and ev(stored)[1] and ev(stored)[0] == ['First'], ev('failure')
            elif kind == 'added':
                # Saving was off from the start: the work of this window joins the saved projects.
                before = ev(stored)[0]
                ev("""() => { studioLoaded = false; db.close(); db = null; projects.length = 0; beginProject(startScene('cup'))
                  project.name = 'Joined'; dirty = true; failure = tr('flow.notSaved'); saveError = 'UnknownError' }""")
                with page.expect_navigation():
                    ev('() => { restoreSaving() }')
                page.wait_for_function('window.studioStarted')
                assert ev(stored)[0] == before+['Joined'] and ev(stored)[1], (before, ev(stored))
            else:
                assert ev(save, 'Saved'), ev('failure')
                assert ev(stored)[1] and ev(stored)[0][0] == 'Saved'
                assert ev(save, 'Again') and ev(stored)[1]
    assert not errors, errors


cases = [*('restart: '+what for what in wrong), *('open: '+what for what in ('lower', 'higher', 'missing')), *('other: '+what for what in other),
         'empty', 'empty: other copy first', 'number only', 'cleared', 'fix', 'two windows',
         'site data cleared', 'added']


if __name__ == '__main__':
    failed = []
    with sync_playwright() as p, p.chromium.launch(channel='chrome', args=['--use-angle=metal'] if sys.platform == 'darwin' else []) as browser:
        for case in sys.argv[1:] or cases:
            try:
                run(browser, case)
                print('ok', case, flush=True)
            except Exception as error:
                failed.append(case)
                print('FAIL', case, error, flush=True)
    assert not failed, failed
    print('PASS the number of the last save')
