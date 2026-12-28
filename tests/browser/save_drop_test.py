"""A save that begins as the browser drops the database may get no answer, and may be in the database all the same.
Try again must neither wait for it nor take it for another copy of Mogup."""
import sys
from tempfile import TemporaryDirectory
from playwright.sync_api import sync_playwright
from file_gone_test import start

# Saves a new ground, but the page never hears how it ended; then the connection is gone.
lose = """async ([ground,kept]) => {
  projects[0].frames[0].s.ground = ground
  markDirty()
  clearTimeout(saveTimer)
  const connection = db, begin = connection.transaction
  let tx
  connection.transaction = (...args) => tx = begin.apply(connection, args)
  // 'late': the save has seen what is in the database and fails at its first record.
  const put = IDBObjectStore.prototype.put
  if (kept === 'late') IDBObjectStore.prototype.put = function() { this.transaction.abort(); throw new DOMException('', 'AbortError') }
  saveStudio()
  tx.oncomplete = tx.onabort = null
  const ended = new Promise(resolve => { for (const name of ['complete','abort']) tx.addEventListener(name, resolve) })
  if (!kept) tx.abort()
  await ended
  IDBObjectStore.prototype.put = put
  connection.close()
  connection.onclose()
}"""
retry = "Promise.race([restoreSaving().then(problem=>problem || 'saved'), new Promise(r=>setTimeout(r,10000,'no answer'))])"
stored = """async () => {
  const {connection,values} = await readStudioSnapshot()
  connection.close()
  const saved = values.find(v=>v.projects)
  return [saved.projects[0].frames[0].s.ground, values.find(v=>typeof v === 'number') === saved.revision]
}"""
# As addToSaved does it: the record of this window with one more change and the next number.
added = """async () => {
  const {connection,values} = await readStudioSnapshot()
  const saved = values.find(v=>v.projects), tx = connection.transaction('studio','readwrite')
  saved.projects[0].frames[0].s.ground = '#777777'
  tx.objectStore('studio').put({...saved, revision:saved.revision+1}, 'projects')
  tx.objectStore('studio').put(saved.revision+1, 'revision')
  await new Promise(resolve => { tx.oncomplete = resolve })
  connection.close()
}"""
other = """async () => {
  const {connection,values} = await readStudioSnapshot()
  const tx = connection.transaction('studio','readwrite')
  tx.objectStore('studio').put({...values.find(v=>v.projects), savedBy:'another window'}, 'projects')
  await new Promise(resolve => { tx.oncomplete = resolve })
  connection.close()
}"""


def run(p, case):
    errors = []
    with TemporaryDirectory() as folder:
        with start(p, folder+'/profile', errors) as page:
            ev = page.evaluate
            assert ev("() => { beginProject(startScene('cup')); markDirty(); return flushStudio() }"), 'the first save'
            ev(lose, ['#111111', case != 'not kept'])
            if case == 'twice':
                ev('reconnectStudio()')
                ev(lose, ['#222222', True])
            if case == 'another copy':
                ev(other)
            if case == 'added to ours':
                ev('reconnectStudio()')
                ev(lose, ['#222222', 'late'])
                ev(added)
            ev("projects[0].frames[0].s.ground = '#123456'")
            answer = ev(retry)
            if case in ('another copy', 'added to ours'):
                assert answer not in ('saved', 'no answer') and ev('saveError') == 'copy', (answer, ev('saveError'))
                assert ev(stored) == ['#777777' if case == 'added to ours' else '#111111', True], 'the work of the other copy stays'
                return
            assert answer == 'saved', (answer, ev('saveError'))
            ev("() => { projects[0].frames[0].s.ground = '#654321'; markDirty() }")
            assert ev('flushStudio()'), 'the next save'
            assert ev(stored) == ['#654321', True]
        with start(p, folder+'/profile', errors) as page:
            assert page.evaluate('projects[0].frames[0].s.ground') == '#654321', 'the work after a restart'
    assert not errors, errors


if __name__ == '__main__':
    failed = []
    with sync_playwright() as p:
        for case in sys.argv[1:] or ('kept', 'not kept', 'twice', 'another copy', 'added to ours'):
            try:
                run(p, case)
                print('ok', case, flush=True)
            except Exception as error:
                failed.append(f'{case}: {error!r}')
                print('FAIL', failed[-1], flush=True)
    assert not failed, '\n'.join(failed)
    print('PASS saves without an answer')
