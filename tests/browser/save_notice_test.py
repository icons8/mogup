"""The notice that work is not being saved can be dismissed. The same cause does not bring it back, a new one does,
and closing Mogup still asks. With a folder as the argument saves screenshots there."""
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[2]
# window.fault is the name of the error every save ends with.
broken = """() => {
  window.fault = ''
  window.answers = []
  window.mogupExit = {listen: ask => { window.askExit = ask }, answer: value => { answers.push(value) }}
  const put = IDBObjectStore.prototype.put
  IDBObjectStore.prototype.put = function(...args) {
    if (window.fault && this.name === 'studio') throw new DOMException('test', window.fault)
    return put.apply(this, args)
  }
}"""
save = "() => { projects[0].name += '.'; markDirty(); return flushStudio() }"
long = {'recovery.notSaved': 'Ihre Arbeit wird momentan leider nicht gespeichert', 'recovery.fix': 'Speichern wiederherstellen',
        'recovery.dismiss': 'Meldung ausblenden'}
focused = "document.activeElement.dataset.save || document.activeElement.dataset.do"


def serve(route):
    path = route.request.url.split('49172/')[-1].split('?')[0] or 'index.html'
    found = route.request.method == 'GET' and (root/path).is_file()
    return route.fulfill(path=root/path) if found else route.fulfill(status=404, body='')


def run(page, shots):
    ev, notice, dialog = page.evaluate, page.locator('#saveNotice'), page.locator('#saveRecovery')
    dismiss = notice.locator('[data-save=dismiss]')

    def fail(name):
        ev('name => { fault = name }', name)
        assert not ev(save)

    def go_on():
        dialog.locator('[data-save=continue]').click()
        dialog.wait_for(state='hidden')
        assert notice.is_visible()

    def inside():
        box = notice.bounding_box()
        assert box['x'] >= 0 and box['x']+box['width'] <= page.viewport_size['width'], box
        for button in notice.locator('button').all():
            b = button.bounding_box()
            assert box['x'] <= b['x'] and b['x']+b['width'] <= box['x']+box['width'] and box['y'] <= b['y'] and b['y']+b['height'] <= box['y']+box['height'], (box, b)
            assert button.evaluate('b => b.scrollWidth <= b.clientWidth'), 'the text of a button is cut'

    def says(text):
        # The tooltip and the name for a screen reader, now and after the top bar is drawn again.
        for _ in range(2):
            button = page.locator('header [data-do=saveInfo]')
            assert [button.get_attribute('title'), button.get_attribute('aria-label')] == [text, text], button.evaluate('b => b.outerHTML')
            ev('() => { redraw() }')

    ev("() => { beginProject(startScene('cup')); markDirty(); return flushStudio() }")
    says('Autosaved on this device')
    fail('UnknownError')
    says('Your work isn’t being saved')
    go_on()
    assert notice.get_attribute('role') == 'alert' and notice.locator('button').all_inner_texts() == ['Fix', 'Dismiss']

    # Dismissed: the same failure is silent, the top bar still says it, and closing Mogup asks.
    dismiss.click()
    assert not notice.is_visible()
    for _ in range(3):
        fail('UnknownError')
        assert not notice.is_visible() and not dialog.is_visible()
    assert ev('!!failure && dirty')
    says('Your work isn’t being saved')
    if shots: page.locator('header').screenshot(path=shots/'not-saved-top-bar.png')
    ev('() => { askExit() }')
    page.locator('#exitQuestion [data-exit=force]').wait_for()
    assert 'close' not in ev('answers')
    page.locator('#exitQuestion [data-exit=stay]').click()
    page.locator('#exitQuestion').wait_for(state='hidden')
    assert not notice.is_visible()
    assert ev("() => { const e = new Event('beforeunload', {cancelable:true}); window.dispatchEvent(e); return e.defaultPrevented }")

    # The way back to the fix.
    page.locator('header [data-do=saveInfo]').click()
    dialog.locator('[data-save=retry]').wait_for()
    go_on()
    dismiss.click()

    # Another cause is news.
    fail('QuotaExceededError')
    assert notice.is_visible() and not dialog.is_visible()
    dismiss.click()
    fail('QuotaExceededError')
    assert not notice.is_visible()

    # Saved, then broken again: the person hears of it, also for the same cause.
    ev("() => { fault = '' }")
    assert ev(save) and not notice.is_visible() and not dialog.is_visible()
    says('Autosaved on this device')
    fail('QuotaExceededError')
    go_on()

    # Keyboard: Tab goes over both buttons, and the focus returns to where it was.
    for key in ('Enter', 'Escape'):
        page.locator('header [data-do=saveInfo]').focus()
        notice.locator('[data-save=open]').focus()
        page.keyboard.press('Tab')
        assert ev(focused) == 'dismiss', ev(focused)
        page.keyboard.press(key)
        assert not notice.is_visible() and ev(focused) == 'saveInfo', ev(focused)
        ev('() => { showNotice() }')

    # Long words, a language written from right to left and a narrow window.
    for width in (1440, 1280, 420):
        page.set_viewport_size({'width': width, 'height': 900})
        inside()
        if shots and width > 420: page.screenshot(path=shots/f'dismiss-after-en-{width}.png')
    ev('words => { Object.assign(dictionaries.en.messages, words); showNotice() }', long)
    for direction in ('ltr', 'rtl'):
        ev('d => { document.documentElement.dir = d }', direction)
        for width in (1440, 420):
            page.set_viewport_size({'width': width, 'height': 900})
            inside()
            if shots: page.screenshot(path=shots/f'dismiss-long-{direction}-{width}.png')

    # The top bar leads to the fix from a new case and from a frame that is not saved yet, and the fix keeps the frame.
    ev("() => { document.documentElement.dir = 'ltr' }")
    page.set_viewport_size({'width': 1440, 'height': 900})
    saved = page.locator('header [data-do=saveInfo]')
    dismiss.click()
    ev("() => { run('projects'); startCase() }")
    saved.click()
    dialog.locator('[data-save=retry]').wait_for()
    go_on()
    dismiss.click()
    ev("() => { run('cancelCase'); run('projects') }")
    assert ev("() => { openTemporaryFrame(startScene('cup')); cur.s.bg = '#123456'; return !!temporaryToSave() }")
    saved.click()
    dialog.locator('[data-save=retry]').wait_for()
    assert not ev('dlg.open')
    ev("() => { fault = '' }")
    dialog.locator('[data-save=retry]').click()
    page.wait_for_function('!failure && !dirty && !temporary && projects.some(isFrameDraft)')


if __name__ == '__main__':
    shots = Path(sys.argv[1]) if len(sys.argv) > 1 else None
    errors = []
    with sync_playwright() as p, p.chromium.launch(channel='chrome', args=['--use-angle=metal'] if sys.platform == 'darwin' else []) as browser:
        page = browser.new_page(viewport={'width': 1440, 'height': 900})
        page.route('**/*', serve)
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.add_init_script('(' + broken + ')()')
        page.goto('http://127.0.0.1:49172/')
        page.wait_for_function('window.studioStarted')
        run(page, shots)
    assert not errors, errors
    print('PASS the notice about saving can be dismissed')
