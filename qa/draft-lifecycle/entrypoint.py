"""Run stock Home/editor against a throwaway IndexedDB. No installed profile, tunnel or network."""
from pathlib import Path
from tempfile import TemporaryDirectory
from argparse import ArgumentParser
from playwright.sync_api import sync_playwright

def check(root, screenshot, chrome):
    with TemporaryDirectory() as folder, sync_playwright() as pw:
        with pw.chromium.launch_persistent_context(folder, channel=chrome, headless=True,
                args=['--enable-unsafe-swiftshader'],viewport={'width':1250,'height':820}) as ctx:
            ctx.route('http**://**/*',lambda r:r.abort())
            p=ctx.new_page(); errors=[]; p.on('pageerror',lambda e: errors.append(str(e)))
            p.set_default_timeout(14000)
            def boot():
                p.goto((root/'index.html').as_uri(),wait_until='domcontentloaded')
                assert p.evaluate('studioStarted'),errors
            def click(action):
                p.locator('[data-do="'+action+'"]:visible').first.click()
            def saved():
                p.wait_for_function('!!db && !dirty && !writing && !failure')
            def home():
                click('home');p.wait_for_function("page==='projects' && !brief && landing")
            def mug():
                # Click an actual library card from Home, not a test API.
                idx=p.evaluate("samples.findIndex(s=>s.items[0].kind==='cup')")
                click('start:'+str(idx));p.wait_for_function("page==='editor'");return idx
            boot();saved()
            p.evaluate("""async()=>{
              // Legacy entry without kind. Structured-clone asset with the SAME ID referenced in a version.
              const p=projects[0],f=p.frames[0];p.testId='legacy-case';p.name='Studio A';p.opened=1;
              const key='test-studio-art';
              const c=document.createElement('canvas');c.width=c.height=4;const img=await createImageBitmap(c);
              img.filename='mark.png';uploads.set(key,img);
              f.testId='legacy-frame';f.history[0].id='saved-version';f.history[0].s.items[0].logo=key;
              projects.push({name:'Empty',frames:[],opened:2});
              markDirty();return flushStudio()
            }""")
            saved()
            originals=p.evaluate("JSON.stringify(projects[0].frames.map(({undo,redo,...f})=>f))")
            rev=p.evaluate('revision')
            mug()
            assert p.evaluate("projects.length===2 && !projects.includes(project) && !temporaryChanged()")
            assert p.locator('header .boardLink').count()==0
            home();assert p.evaluate('revision')==rev
            mug();click('tintShadows') if p.locator('[data-do=tintShadows]:visible').count() else p.evaluate("run('tintShadows')")
            click('undo');assert p.evaluate('!temporaryChanged()');home()
            mug()
            p.locator('header .frameName').click()
            p.locator('header input[aria-label="Frame name"]').fill('Mug study')
            p.locator('header input[aria-label="Frame name"]').press('Enter')
            click('home');assert p.is_visible('#frameDiscard')
            if screenshot:p.screenshot(path=str(screenshot))
            p.keyboard.press('Escape');assert p.evaluate("page==='editor' && temporaryChanged()")
            click('home');p.click('#frameDiscard')
            assert p.evaluate("page==='projects' && projects.length===2 && !temporary")
            mug();p.evaluate("run('saveVersion');cur.history.at(-1).id='my-draft-version';cur.testId='my-independent-frame'")
            click('home');p.click('#frameSaveDraft');p.wait_for_function("page==='projects' && !temporary")
            saved()
            assert p.evaluate("projects.filter(isFrameDraft).length===1 && projects.at(-1).frames[0].history.length===2")
            p.reload();assert p.evaluate('studioStarted')
            click('myCases')
            assert not p.locator('.shelf [data-do="project:2"]').count()
            click('project:1');assert p.evaluate("page==='board' && !project.frames.length")
            home();click('myDrafts')
            assert p.locator('.shelf [data-do="project:2"]').count()==1
            click('project:2');assert p.evaluate("cur.testId==='my-independent-frame' && cur.history.at(-1).id==='my-draft-version'")
            home();mug()
            p.evaluate("cur.testId='inserted';run('saveVersion');cur.history.at(-1).id='new-version'")
            click('home');p.click('#frameChooseCase');p.select_option('#frameCaseTarget','0');p.click('#frameSaveCase button[type=submit]')
            p.wait_for_function("page==='projects' && !temporary")
            p.reload();assert p.evaluate('studioStarted')
            assert p.evaluate("projects[0].frames.at(-1).testId==='inserted' && projects[0].frames.at(-1).history.at(-1).id==='new-version' && !projects[0].kind && uploads.has('test-studio-art')")
            assert p.evaluate("JSON.stringify(projects[0].frames.slice(0,-1).map(({undo,redo,...f})=>f))")==originals
            # Empty global prompt adapter: generates no durable case, same owner as chat editor.
            assert p.evaluate("mogupDrafts.openForAgent() && page==='editor' && !cur.s.items.length && chatOwner===chatSessions.get(cur) && !projects.includes(project)")
            home()
            assert p.evaluate("!!openTemporaryFrame(startScene('book'),{authored:true}) && temporaryChanged()")
            click('home');p.click('#frameChooseCase');p.select_option('#frameCaseTarget','new')
            p.fill('#frameCaseName','Studio B');p.click('#frameSaveCase button[type=submit]')
            p.wait_for_function("page==='projects' && !temporary");saved();p.reload();assert p.evaluate('studioStarted')
            click('myCases');click('project:3');assert p.evaluate("page==='board'");click('grid');click('frame:0')
            assert p.evaluate("project.name==='Studio B' && project.kind==='case' && cur.s.items[0].kind==='book'")
            assert p.locator('header .breadcrumb').inner_text().splitlines()[0]=='Mogup';assert p.locator('header .boardLink').is_visible()
            home();mug();p.evaluate("run('copy:0')")
            click('home');p.click('#frameSaveDraft');p.wait_for_function("page==='projects' && !temporary")
            saved();p.reload();assert p.evaluate('studioStarted')
            assert p.evaluate("projects.filter(isFrameDraft).length===3 && projects.filter(isFrameDraft).every(p=>p.frames.length===1)")
            mug();p.evaluate("run('saveVersion')")
            saved()
            assert p.evaluate("!window.dispatchEvent(new Event('beforeunload',{cancelable:true}))"),'dirty temporary frame should guard reload'
            # Simulate a competing tab after initial read. No overwriting existing data, no premature navigation.
            p.evaluate("""()=>new Promise(ok=>{const tx=db.transaction('studio','readwrite'),store=tx.objectStore('studio'),q=store.get('projects');q.onsuccess=()=>{store.put({...q.result,revision:revision+2,savedBy:'other'},'projects');store.put(revision+2,'revision')};tx.oncomplete=ok})""")
            click('home');p.click('#frameSaveDraft');p.wait_for_selector('#frameSaveError:not(:empty)')
            assert p.evaluate("page==='editor' && temporaryChanged() && projects.filter(isFrameDraft).length===3")
            assert not errors,errors
            print('PASS: clean exit / modify+undo / Escape and discard / draft save, history and reopen / separate navigation + empty case / append to multi-frame case without modifying legacy records or upload / new case / empty agent frame and chat owner / actual storage conflict with editable source intact')
if __name__=='__main__':
    a=ArgumentParser();a.add_argument('--ui',type=Path,default=Path(__file__).resolve().parents[2]);a.add_argument('--screenshot',type=Path);a.add_argument('--channel',default='chrome');o=a.parse_args();check(o.ui.resolve(),o.screenshot,o.channel)
