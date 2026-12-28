"""The question before the desktop app closes; throwaway profile, no network, a stand-in for the desktop side."""
import argparse
from pathlib import Path
from tempfile import TemporaryDirectory
from playwright.sync_api import expect, sync_playwright

# The main process sends one question and gets the answers. writes: 'fail' refuses every save, 'hang' never ends one.
desktop = """() => {
  window.answers = []; window.writes = '';
  window.mogupExit = {listen: h => { window.askExit = h }, answer: v => { answers.push(v) }};
  const put = IDBObjectStore.prototype.put;
  IDBObjectStore.prototype.put = function(...args) {
    const req = put.apply(this, args);
    // Once for the whole record, after the page has written all of it, as when the disk is full.
    const tx = this.transaction;
    if (window.writes === 'fail' && !tx.refused) { tx.refused = true; queueMicrotask(() => tx.abort()) }
    if (window.writes === 'hang') { const again = () => { if (window.writes === 'hang') this.get(0).onsuccess = again }; again() }
    return req;
  };
}"""

def run(root, channel, shots=None):
    with TemporaryDirectory(prefix='mogup-exit-') as profile, sync_playwright() as pw:
        opts = dict(headless=True, args=['--enable-unsafe-swiftshader'], viewport=dict(width=1420, height=896))
        if channel: opts['channel'] = channel
        with pw.chromium.launch_persistent_context(profile, **opts) as ctx:
            ctx.route('http**://**/*', lambda r: r.abort())
            ctx.add_init_script('(' + desktop + ')()')
            p, errors = ctx.new_page(), []
            p.on('pageerror', lambda e: errors.append(str(e)))
            p.on('dialog', lambda d: d.accept())
            p.set_default_timeout(25000)
            p.set_default_navigation_timeout(30000)
            box = p.locator('#exitQuestion')
            def boot():
                p.goto((root / 'index.html').as_uri(), wait_until='domcontentloaded')
                assert p.evaluate('studioStarted'), errors
                saved()
            def saved(): p.wait_for_function('!!db && !dirty && !writing && !failure')
            def ask(ending=False): p.evaluate('ending => { answers = []; void askExit(ending) }', ending)
            def answer(want):
                p.wait_for_function('want => answers.at(-1) === want', arg=want)
            def press(name): box.get_by_role('button', name=name, exact=True).click()
            def shot(name):
                if not shots: return
                shots.mkdir(parents=True, exist_ok=True)
                p.wait_for_timeout(400)
                p.screenshot(path=shots / (name + '.png'))
            def unsaved(name='Mug study'):
                p.evaluate("""name => { run('home'); const i = samples.findIndex(s=>s.items[0].kind==='cup');
                  run('start:'+i); cur.s.name = name; markDirty() }""", name)
                assert p.evaluate('temporaryChanged()')
                saved()
            projects = "projects.map(p=>(p.kind||'')+':'+p.name)"

            # Everything is saved: no question. An edit of a saved case is written first.
            boot(); before = p.evaluate('projects.length')
            ask(); answer('close'); assert not box.is_visible()
            boot(); p.evaluate("projects[0].name = 'Renamed'; markDirty()"); ask(); answer('close')
            assert p.evaluate('!dirty && !writing')
            boot(); assert p.evaluate('projects[0].name') == 'Renamed'

            # An unsaved frame: Cancel, Escape and the cross return to the same place.
            unsaved()
            place = "JSON.stringify([page, frames().indexOf(cur), cur.s, comparableFrames(temporary.owner)])"
            was = p.evaluate(place)
            ask(); answer('shown'); shot('frame')
            ask(); answer('shown'); assert p.locator('dialog[open]').count() == 1
            for leave in (lambda: press('Cancel'), lambda: p.keyboard.press('Escape'), lambda: box.locator('[data-do=close]').click()):
                ask(); answer('shown'); leave(); answer('stay')
                expect(box).to_be_hidden()  # it fades out first
                assert p.evaluate(place) == was

            # Not written: the window stays, says why, and the frame is not lost.
            p.evaluate("writes = 'fail'"); ask(); answer('shown'); press('Save to drafts')
            p.wait_for_selector('#exitQuestion #frameSaveError:not(:empty)'); shot('error')
            assert p.evaluate('answers.at(-1)') == 'shown' and p.locator('dialog[open]').count() == 1
            assert p.evaluate('temporaryChanged() && projects.length') == before
            press('Cancel'); answer('stay'); p.wait_for_selector('#saveRecovery[open]')
            # The warning about saving is open: the question is above it, and Cancel leaves the warning.
            ask(); answer('shown'); assert p.locator('dialog[open]').count() == 2
            p.keyboard.press('Escape'); answer('stay'); assert p.locator('#saveRecovery').is_visible()
            # The save that is still on its timer would close the warning before the click.
            p.evaluate("clearTimeout(saveTimer); writes = ''"); p.locator('[data-save=retry]').click(); p.wait_for_function('!failure')
            boot()

            # Saved to drafts, to a new case, to an existing case; not saved.
            count = p.evaluate('projects.length')
            unsaved('To drafts'); ask(); answer('shown'); press('Save to drafts'); answer('close')
            boot(); assert p.evaluate(projects)[-1] == 'draft:To drafts' and p.evaluate('projects.length') == count + 1
            unsaved('To case'); ask(); answer('shown'); press('Save to case')
            box.locator('#frameCaseTarget').select_option('new'); box.locator('#frameCaseName').fill('Fresh case')
            box.locator('form button').click(); answer('close')
            boot(); assert 'case:Fresh case' in p.evaluate(projects)
            unsaved('Third'); ask(); answer('shown'); press('Save to case')
            value = p.evaluate("String(temporaryTargets().findIndex(p=>p.name==='Fresh case'))")
            box.locator('#frameCaseTarget').select_option(value); box.locator('form button').click(); answer('close')
            boot(); assert p.evaluate("projects.find(p=>p.name==='Fresh case').frames.length") == 2
            have = p.evaluate(projects)
            unsaved('Not needed'); ask(); answer('shown'); press('Don’t save'); answer('close')
            boot(); assert p.evaluate(projects) == have

            # Brand kit changes.
            kit = """name => { project = projects.find(p=>p.name==='Fresh case'); cur = project.frames[0]; page = 'board'; startCase(true); brief.name = name }"""
            p.evaluate(kit, 'Not applied'); ask(); answer('shown'); press('Cancel'); answer('stay')
            assert p.evaluate("brief.name") == 'Not applied'
            ask(); answer('shown'); press('Don’t save'); answer('close')
            boot(); assert p.evaluate(projects) == have
            p.evaluate(kit, 'Applied'); ask(); answer('shown'); press('Save changes'); answer('close')
            boot(); assert 'case:Applied' in p.evaluate(projects)

            # The kit of a frame that is not saved yet: after the kit Mogup asks about the frame.
            def frame_kit():
                boot()
                p.evaluate("""() => { run('home'); run('start:'+samples.findIndex(s=>s.items[0].kind==='cup')); startCase(true) }""")
                assert not p.evaluate('temporaryChanged()')
                p.evaluate("brief.name = 'New brand'; brief.colors = ['#ff5500','#112233']")
                ask(); answer('shown'); assert box.locator('h2').inner_text() == 'Save brand kit changes?'
            def kit_then_frame():
                frame_kit(); press('Save changes'); p.wait_for_selector('#exitQuestion #frameSaveDraft')
                assert p.evaluate('answers.at(-1)') == 'shown' and p.locator('dialog[open]').count() == 1
            new_brand = "p => p.colors?.join() === '#ff5500,#112233' && p.frames.length === 1"
            count = p.evaluate('projects.length')
            frame_kit(); press('Don’t save'); answer('close')
            kit_then_frame(); press('Don’t save'); answer('close')
            kit_then_frame(); press('Cancel'); answer('stay')
            assert p.evaluate("!brief && temporaryChanged() && project.name === 'New brand'")
            ask(); answer('shown'); assert box.locator('#frameSaveDraft').is_visible()
            boot(); assert p.evaluate('projects.length') == count
            kit_then_frame(); press('Save to drafts'); answer('close')
            boot(); assert p.evaluate('projects.length') == count + 1
            assert p.evaluate("(" + new_brand + ")(projects.at(-1)) && projects.at(-1).kind === 'draft'")
            kit_then_frame(); press('Save to case')
            box.locator('#frameCaseTarget').select_option('new'); box.locator('#frameCaseName').fill('Brand case')
            box.locator('form button').click(); answer('close')
            boot(); assert p.evaluate("(" + new_brand + ")(projects.find(p=>p.name==='Brand case'))")

            # The frame changes while Mogup asks about the kit. A declined kit is not saved with the frame, an accepted one is.
            for kit_answer, with_kit in (('Don’t save', False), ('Save changes', True)):
                count = p.evaluate('projects.length'); frame_kit()
                p.evaluate("cur.s.name = 'Drawn meanwhile'; markDirty()"); press(kit_answer); p.wait_for_selector('#exitQuestion #frameSaveDraft')
                press('Save to drafts'); answer('close')
                boot(); assert p.evaluate('projects.length') == count + 1 and p.evaluate("projects.at(-1).frames[0].s.name") == 'Drawn meanwhile'
                assert p.evaluate("(" + new_brand + ")(projects.at(-1))") == with_kit, kit_answer

            # A frame changes while another question is open or while Mogup saves: it is asked about too.
            change = "cur.s.name = 'Changed meanwhile'; markDirty()"
            p.evaluate("run('home'); run('start:0'); activeExports = 1"); ask(); answer('shown')
            p.evaluate("activeExports = 0; " + change); press('Close Mogup'); p.wait_for_selector('#exitQuestion #frameSaveDraft')
            press('Cancel'); boot()
            p.evaluate("run('home'); run('start:0'); writes = 'fail'; projects[0].last = projects[0].frames[0]; markDirty()")
            ask(); answer('shown'); p.wait_for_selector('[data-exit=retry]'); p.evaluate("writes = ''; " + change)
            press('Try again'); p.wait_for_selector('#exitQuestion #frameSaveDraft'); press('Cancel'); boot()
            p.evaluate("run('home'); run('start:0'); writes = 'hang'; markDirty()"); ask()
            p.evaluate(change + "; writes = ''"); answer('shown'); assert box.locator('#frameSaveDraft').is_visible()
            press('Don’t save'); answer('close'); boot()

            # Work in progress: one window for all of it, and the work goes on after Cancel.
            p.evaluate("""() => { project = projects.find(p=>p.name==='Applied'); selectFrame(project.frames[0]); finalRunning = true }""")
            ask(); answer('shown'); shot('render')
            assert box.locator('p').inner_text() == 'A final render is still running. Closing Mogup will stop it.'
            press('Cancel'); answer('stay')
            # Mogup starts anew right after it: the question is about that, and the next one is ordinary again.
            p.evaluate('answers = []; void askExit(false, true)'); answer('shown')
            assert box.locator('h2').inner_text() == 'Restart Mogup?' and 'Restarting Mogup will stop it.' in box.inner_text()
            assert box.get_by_role('button', name='Restart Mogup', exact=True).is_visible(); press('Cancel'); answer('stay')
            p.evaluate("""() => { activeExports = 1; cur.rendering = true;
              chatSessions.set(cur, {draft:'', media:[], chats:{x:[{role:'assistant',waiting:true,text:''}]}}) }""")
            ask(); answer('shown'); text = box.locator('p').inner_text()
            assert text == ('An image is still being generated. A final render is still running. An export is still running. '
                'The chat is still answering. Closing Mogup will stop them.'), text
            shot('several')
            # All of it has ended in the meantime.
            p.evaluate("finalRunning = false; activeExports = 0; cur.rendering = false; chatSessions.delete(cur)")
            press('Close Mogup'); answer('close')
            boot(); unsaved(); p.evaluate('activeExports = 1'); ask(); answer('shown'); assert 'An export' in box.inner_text(); shot('frame-export')
            press('Cancel'); p.evaluate('activeExports = 0')
            # The chat of a frame that is not saved yet, and of its brand kit.
            boot(); p.evaluate("run('home'); run('start:0')"); assert not p.evaluate('temporaryChanged()')
            # A save that already runs, as before an export: the question waits for it, and there is nothing left to ask.
            unsaved('Saved meanwhile'); p.evaluate("void draftBeforeRender(); answers = []; void askExit(false)"); answer('close')
            assert p.evaluate('answers') == ['close'] and not box.is_visible()
            boot(); assert p.evaluate(projects).count('draft:Saved meanwhile') == 1
            unsaved('Refused meanwhile'); p.evaluate("writes = 'fail'; void draftBeforeRender(); answers = []; void askExit(false)"); answer('shown')
            assert box.locator('#frameSaveDraft').is_enabled(); p.evaluate("writes = ''"); press('Don’t save'); answer('close')
            boot(); p.evaluate("run('home'); run('start:0')")
            # Text for the chat that is not sent yet: the untouched template is asked about, too, and the draft keeps the text.
            p.evaluate("chatOwner = chatSessions.get(cur) || (chatSessions.set(cur, {chats:{}}), chatSessions.get(cur)); changeDraft('make it red')")
            assert not p.evaluate('temporaryChanged()'); saved(); ask(); answer('shown'); press('Save to drafts'); answer('close'); boot()
            assert p.evaluate("projects.flatMap(p=>p.frames).filter(f=>chatSessions.get(f)?.draft === 'make it red').length") == 1
            p.evaluate("run('home'); run('start:0')"); assert not p.evaluate('temporaryToSave()')
            for scope in ('cur', 'project'):
                p.evaluate("scope => chatSessions.set(eval(scope), {chats:{x:[{role:'assistant',waiting:true,text:''}]}})", scope)
                ask(); answer('shown'); assert box.locator('p').inner_text() == 'The chat is still answering. Closing Mogup will stop it.'
                press('Cancel'); answer('stay')
                p.evaluate("scope => chatSessions.set(eval(scope), {chats:{},preparing:true})", scope)
                ask(); answer('shown'); assert 'A file for the chat is still loading.' in box.locator('p').inner_text()
                press('Cancel'); answer('stay'); p.evaluate('scope => chatSessions.delete(eval(scope))', scope)
            ask(); answer('close')

            # Another window is open: it and what is typed in it are there after Cancel.
            boot(); unsaved()
            p.evaluate("temporaryDialog(true)"); p.click('#frameChooseCase')
            p.locator('#frameCaseTarget').select_option('new'); p.fill('#frameCaseName', 'Half a na')
            ask(); answer('shown'); press('Save to case'); assert box.locator('#frameSaveCase').is_visible()
            p.keyboard.press('Escape'); answer('stay')
            assert p.locator('dialog[open]').count() == 1 and p.input_value('#frameCaseName') == 'Half a na'
            p.keyboard.press('Escape')
            # A small window next to its button closes on any click or Escape outside: not on those of the question.
            p.evaluate("modal('Small', '<input id=small value=kept>', {left:300,top:300,bottom:320})")
            ask(); answer('shown'); press('Cancel'); assert p.input_value('#small') == 'kept' and p.locator('#small').is_visible()
            ask(); answer('shown'); p.keyboard.press('Escape'); answer('stay'); assert p.locator('#small').is_visible()
            p.evaluate('dlg.close()')

            # A save that never ends: no answer after ten seconds, so the system question takes over.
            p.evaluate("writes = 'hang'"); ask(); answer('shown'); press('Save to drafts')
            ask(); answer('shown'); p.evaluate('exitSaving -= 11000'); ask(); p.wait_for_timeout(300)
            assert p.evaluate('answers.length') == 0
            p.evaluate("writes = ''"); answer('close')
            # Stay was chosen in it: the desktop side ignores the late answer, and the window goes away.
            p.wait_for_function("!document.querySelector('#exitQuestion').open")
            assert p.locator('dialog[open]').count() == 0

            # Only changes of a saved case, and they cannot be written.
            boot(); p.evaluate("writes = 'fail'; projects[0].name = 'Not written'; markDirty()"); ask(); answer('shown')
            shot('not-written'); assert p.locator('dialog[open]').count() == 1
            press('Try again'); p.wait_for_selector('[data-exit=retry]:enabled'); assert p.evaluate('answers.at(-1)') == 'shown'
            p.evaluate("writes = ''"); press('Try again'); answer('close')
            boot(); assert p.evaluate('projects[0].name') == 'Not written'
            p.evaluate("writes = 'fail'; markDirty()"); ask(); answer('shown'); press('Close without saving'); answer('close')

            # A full disk: the write fails and Chromium closes the database. Try again helps as soon as there is space.
            close_base = "() => { const {onclose} = db; db.close(); onclose() }"
            def full_disk(change):
                p.evaluate("change => { writes = 'fail'; eval(change); markDirty() }", change)
                p.wait_for_function('!!failure && !writing')
                p.evaluate(close_base); assert p.evaluate("saveError") == 'closed'
            boot(); full_disk("projects[0].name = 'After a full disk'"); ask(); answer('shown')
            for _ in range(2):
                press('Try again'); p.wait_for_selector('[data-exit=retry]:enabled'); assert p.evaluate('answers.at(-1)') == 'shown'
                p.evaluate(close_base)
            assert p.evaluate("projects[0].name") == 'After a full disk'
            p.evaluate("writes = ''; mapDB.close()"); press('Try again'); answer('close')
            assert p.evaluate("mapDB.transaction('maps').objectStore('maps').name") == 'maps' # lighting maps can be added again
            boot(); assert p.evaluate('projects[0].name') == 'After a full disk'
            unsaved('Full disk'); full_disk("cur.s.name = 'Full disk'"); ask(); answer('shown'); press('Save to drafts')
            p.wait_for_selector('#frameSaveError:not(:empty)'); assert p.evaluate('temporaryChanged()')
            p.evaluate(close_base); p.evaluate("writes = ''"); press('Save to drafts'); answer('close')
            boot(); assert p.evaluate(projects).count('draft:Full disk') == 1

            # The frame could not be saved and the person gives it up: the change of a saved case is still written first.
            def refused(change="cur.s.name = 'Given up'"):
                unsaved('Given up'); full_disk(change); ask(); answer('shown'); press('Save to drafts')
                p.wait_for_selector('#frameSaveError:not(:empty)'); p.evaluate(close_base)
            have = p.evaluate(projects)
            refused("projects[0].name = 'Kept'"); p.evaluate("writes = ''"); press('Don’t save'); answer('close')
            boot(); assert p.evaluate('projects[0].name') == 'Kept' and len(p.evaluate(projects)) == len(have)
            refused("projects[0].name = 'Still full'"); press('Don’t save'); p.wait_for_selector('[data-exit=retry]:enabled')
            assert p.evaluate('answers.at(-1)') == 'shown' and p.locator('dialog[open]:not(#saveRecovery)').count() == 1
            press('Cancel'); answer('stay'); assert p.evaluate("temporaryChanged() && cur.s.name === 'Given up' && projects[0].name === 'Still full'")
            ask(); answer('shown'); press('Don’t save'); p.wait_for_selector('[data-exit=retry]:enabled')
            press('Close without saving'); answer('close')
            boot(); assert p.evaluate('projects[0].name') == 'Kept'
            refused(); p.evaluate("writes = ''"); press('Don’t save'); answer('close'); assert p.evaluate('answers') == ['shown', 'close']
            boot(); assert len(p.evaluate(projects)) == len(have)
            # With kit changes that are not applied: the kit is asked about first, and a refused save loses neither.
            frame_kit(); p.evaluate("cur.s.name = 'With a kit'; markDirty()"); press('Save changes'); p.wait_for_selector('#exitQuestion #frameSaveDraft')
            p.evaluate("writes = 'fail'"); press('Save to drafts'); p.wait_for_selector('#frameSaveError:not(:empty)')
            press('Cancel'); answer('stay')
            assert p.evaluate("temporaryChanged() && cur.s.name === 'With a kit' && project.colors.join() === '#ff5500,#112233'")
            frame_kit(); p.evaluate("cur.s.name = 'With a kit'; markDirty()"); press('Don’t save'); p.wait_for_selector('#exitQuestion #frameSaveDraft')
            p.evaluate("writes = 'fail'"); press('Save to drafts'); p.wait_for_selector('#frameSaveError:not(:empty)')
            p.evaluate("writes = ''"); press('Don’t save'); answer('close'); assert p.evaluate('answers.length') == 2
            boot(); assert len(p.evaluate(projects)) == len(have)

            # The base did not open at the start: Try again adds this work to the saved projects and starts the page anew.
            # The desktop side is told not to wait first, and the next cross asks as usual.
            # What outlives the new start is kept here and in the address: Chrome can lose the sessionStorage of a local page.
            have, told = p.evaluate(projects), []
            p.expose_function('tellTest', lambda v: told.append(v))
            def no_base():
                p.add_init_script("""if (location.hash === '#noBase') { const open = indexedDB.open;
                  indexedDB.open = (...args) => { if (args[0] !== 'mockk-studio' || location.hash !== '#noBase') return open.apply(indexedDB, args);
                    const req = {}; setTimeout(() => { req.error = new DOMException('full', 'QuotaExceededError'); req.onerror?.() }); return req } }
                  const {answer} = window.mogupExit; window.mogupExit.answer = v => { answer(v); void tellTest(v) }""")
                p.goto((root / 'index.html').as_uri() + '#noBase', wait_until='domcontentloaded'); p.reload(wait_until='domcontentloaded')
                p.evaluate('studioStarted'); p.wait_for_function("failure && !studioLoaded")
            no_base()
            p.evaluate("beginProject(startScene('cup')); project.name = 'Made without a base'; markDirty()"); ask(); answer('shown')
            press('Try again'); answer('shown'); p.wait_for_selector('[data-exit=retry]:enabled')
            p.evaluate("finalRunning = false; project.frames[0].rendering = true"); press('Try again')
            p.wait_for_function("document.querySelector('#exitQuestion [role=alert]')?.textContent === tr('flow.waitForGenerationToFinish')")
            p.evaluate("project.frames[0].rendering = false; location.hash = ''")
            with p.expect_navigation(wait_until='domcontentloaded'): press('Try again')
            assert told[-1] == 'stay', told
            p.evaluate('studioStarted'); saved()
            assert sorted(p.evaluate(projects)) == sorted([*have, 'case:Made without a base'])
            unsaved('Asked again'); ask(); answer('shown'); press('Cancel'); answer('stay')

            # The computer shuts down: no window, the frame goes to drafts.
            boot(); unsaved('Shut down'); p.evaluate('void askExit(true)'); ask(True); answer('saved'); assert not box.is_visible()
            boot(); assert p.evaluate(projects).count('draft:Shut down') == 1
            # Several frames that are not saved stay together in one case.
            unsaved('Pages'); p.evaluate("project.name = 'Pages'; project.frames.push(frame(copy(cur.s))); void askExit(true)"); answer('saved')
            boot(); assert p.evaluate("projects.filter(p=>p.name==='Pages').map(p=>p.kind+p.frames.length)") == ['case2']
            # A change of a saved case right before it: just made, still being typed, still being dragged.
            for name, change in (('Just made', "projects[0].name = 'Just made'; markDirty()"),
                    ('Typed', "document.querySelector('[data-do=rename]').click(); document.activeElement.value = 'Typed'"),
                    ('Dragged', "projects[0].name = 'Dragged'; markDirty(); drag = {frame:cur}")):
                p.evaluate("project = projects[0]; selectFrame(project.frames[0])"); saved()
                p.evaluate("change => { eval(change); answers = []; void askExit(true) }", change); answer('saved')
                assert p.evaluate('!dirty && !writing'), name
                boot(); assert p.evaluate('projects[0].name') == name
            assert not errors, errors
            print('EXIT_SMOKE_PASS')

if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--root', type=Path, default=Path(__file__).resolve().parents[2])
    parser.add_argument('--channel', default='chrome')
    parser.add_argument('--shots', type=Path)
    a = parser.parse_args()
    run(a.root, a.channel, a.shots)
