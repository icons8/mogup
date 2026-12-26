"""Storage recovery at the normal Mogup Home entry point; throwaway profile, no network."""
import argparse
from pathlib import Path
from tempfile import TemporaryDirectory
from playwright.sync_api import sync_playwright

fault = """mode => {
  const original = IDBObjectStore.prototype.getAll;
  window.__studioReadAttempts = 0;
  IDBObjectStore.prototype.getAll = function(...args) {
    const req = original.apply(this, args);
    if (this.name === 'studio') {
      window.__studioReadAttempts++;
      if (mode === 'always' || (mode === 'once' && window.__studioReadAttempts === 1))
        this.transaction.abort();
    }
    return req;
  };
}"""
record = """() => new Promise((ok,no) => {
 const r=indexedDB.open('mockk-studio',1);
 r.onsuccess=()=>{const c=r.result, q=c.transaction('studio').objectStore('studio').get('projects');
 q.onsuccess=()=>{const s=q.result; c.close(); ok([s.revision,s.draft?.name,s.projects[0].frames[0].history.at(-1).testID]);};
 q.onerror=()=>{c.close();no(q.error)};}; r.onerror=()=>no(r.error);
})"""
def run(root, channel, screenshot=None):
    with TemporaryDirectory(prefix="mogup-synthetic-") as profile, sync_playwright() as pw:
        opts=dict(headless=True, args=['--enable-unsafe-swiftshader'], accept_downloads=False)
        if channel: opts['channel']=channel
        with pw.chromium.launch_persistent_context(profile, **opts) as ctx:
            ctx.route('http**://**/*', lambda r:r.abort())
            def boot(mode):
                p=ctx.new_page()
                p.add_init_script('('+fault+')('+repr(mode)+')')
                p.goto((root/'index.html').as_uri(), wait_until='domcontentloaded')
                assert p.evaluate('studioStarted')
                return p
            p=boot('none')
            p.locator('header [data-do="startCase"]').click()
            p.locator('#caseName').fill('Persist A')
            p.wait_for_function('!writing && !dirty && !failure && revision>0')
            p.evaluate("""() => {
              const f=projects[0].frames[0];
              f.history.push({s:structuredClone(f.s),label:'Take',shoot:{model:'old'},testID:'version-A'});
              markDirty();saveStudio()
            }""")
            p.wait_for_function('!dirty && !writing && !failure')
            first=p.evaluate(record)
            assert first[1:]==['Persist A','version-A']
            p.close()
            p=boot('once')
            assert p.evaluate('window.__studioReadAttempts')==2, 'transient read was not retried'
            assert p.evaluate("!!db && !failure && caseDrafts[0].name==='Persist A' && projects[0].frames[0].history.at(-1).testID==='version-A'")
            p.locator('[data-do="resumeCase"]:visible').first.click()
            p.locator('#caseName').fill('Persist B')
            p.wait_for_function('!dirty && !writing && !failure')
            second=p.evaluate(record)
            assert second[0]>first[0] and second[1:]==['Persist B','version-A']
            p.close()
            p=boot('always')
            assert p.evaluate('window.__studioReadAttempts')==3
            assert p.locator('#saveState').is_visible() and p.locator('#saveState').inner_text().strip()
            assert p.evaluate('!db && !!failure')
            p.evaluate('markDirty(); saveStudio()')
            p.wait_for_timeout(450)
            assert p.evaluate(record)==second, 'failed restore wrote an incomplete snapshot'
            p.close()
            p=boot('none')
            assert p.evaluate("!!db && !failure && caseDrafts[0].name==='Persist B'")
            assert p.evaluate(record)==second
            if screenshot:
                p.locator('[data-do="resumeCase"]:visible').first.click()
                p.locator('#caseName').wait_for()
                assert p.locator('#caseName').input_value()=='Persist B'
                p.screenshot(path=screenshot)
            print('PASS: Home / draft save / transient abort retry / stale optional generation metadata / second edit / permanent failure not overwritten / reopen')
if __name__=='__main__':
    ap=argparse.ArgumentParser(); ap.add_argument('--ui', type=Path, default=Path(__file__).resolve().parents[2]); ap.add_argument('--channel',default='chrome');ap.add_argument('--screenshot');a=ap.parse_args();run(a.ui.resolve(),a.channel,a.screenshot)
