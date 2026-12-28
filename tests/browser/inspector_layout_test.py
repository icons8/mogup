"""Exercise the real inspector via clicks. No account, remote model or seeded project."""
from pathlib import Path
import json, os, re, subprocess, tempfile
from playwright.sync_api import sync_playwright

def run(browser, url):
    pg=browser.new_page(viewport={"width":1280,"height":800})
    pg.set_default_timeout(120000)
    errors=[]; pg.on('pageerror',lambda e: errors.append(str(e)))
    pg.route('**/*',lambda route:route.continue_() if route.request.url.startswith(url) else route.abort())
    pg.add_init_script("localStorage.setItem('mogup-quality','eco')")
    pg.goto(url)
    pg.wait_for_function("window.studioStarted")
    pg.evaluate("beginProject(samples[0])")
    pg.wait_for_selector('#panel nav')
    def click(action):
        pg.locator(f'[data-do="{action}"]:visible').last.click()
    def tab(key):
        loc=pg.locator(f'#panel nav [data-do="tab:{key}"]')
        loc.click()
        assert loc.get_attribute('aria-pressed')=='true'
    def dims():
        return pg.evaluate("""['#panel','#inspectorBody','#panel nav','#viewport'].map(sel=>{const e=document.querySelector(sel),r=e.getBoundingClientRect();return [r.left,r.width,e.clientWidth]})""")
    baseline=os.getenv('MOGUP_INSPECTOR_BASELINE')
    for w in (1050,1280,1600):
        pg.set_viewport_size({"width":w,"height":720})
        vals={}
        for k in ('scene','light','shoot','camera','overlay','item','material') if baseline else ('scene','bg','light','shoot','camera','overlay','item','material'):
            tab(k); vals[k]=dims()
        if not baseline:
            click('popup:light')
            actual=pg.locator('#context .popover.light').bounding_box()
            assert abs(actual['x']-vals['scene'][1][0])<=1 and abs(actual['width']-vals['scene'][1][1])<=1, (w,actual,vals['scene'])
            # The same rows as in the inspector: icon, name and arrow on one line, no browser triangle, from edge to edge.
            rows=pg.locator('#context .popover.light summary').evaluate_all("""es=>es.map(e=>{const r=e.getBoundingClientRect(),b=e.closest('.popover').getBoundingClientRect(),
              m=[...e.children].filter(c=>c.getClientRects().length).map(c=>{const q=c.getBoundingClientRect();return q.top+q.height/2});
              return [getComputedStyle(e).display,Math.max(...m)-Math.min(...m)<2,r.height<=44,Math.abs(r.left-b.left)<=1]})""")
            assert len(rows)==4 and all(r==['flex',True,True,True] for r in rows),(w,rows)
            click('popup:light')
        print(w,json.dumps(vals),flush=True)
        if not baseline:
            assert all(v==vals['scene'] for v in vals.values()),(w,vals)
    if baseline: pg.close();return
    # Navigation is not an undoable scene edit; switching sections must not change the frame.
    snapshot=lambda:pg.evaluate("JSON.stringify(cur.s)")
    initial=snapshot(); tab('scene')
    assert not pg.locator('#inspectorBody [data-bind=ground]').count()
    tab('bg'); assert pg.locator('#inspectorBody [data-bind=ground]').is_visible()
    assert not pg.locator('#inspectorBody [data-do="mode:generate"]').count()
    before=pg.evaluate('cur.undo.length'); tab('light');tab('shoot')
    assert pg.locator('[data-do="shootMode:background"]').is_visible()
    tab('bg');assert snapshot()==initial and pg.evaluate('cur.undo.length')==before
    click('ground:3')
    assert pg.evaluate("cur.s.mode==='studio' && cur.s.ground===groundColors[3]")
    click('undo'); assert snapshot()==initial
    click('mode:photo'); click('paper:2')
    photo=snapshot();tab('scene');tab('bg');assert snapshot()==photo
    assert pg.locator('#inspectorBody [data-do="paper:2"]').is_visible()
    click('transparent');assert pg.evaluate('cur.s.bg===null')
    tab('light');tab('bg');click('transparent');assert pg.evaluate('cur.s.bg===2')
    pg.wait_for_function('!dirty&&!writing&&!failure');pg.reload()
    pg.wait_for_function('window.studioStarted')
    if pg.evaluate("page==='projects'"):pg.evaluate("run('project:'+(projects.length-1))")
    if pg.evaluate("page==='board'"):pg.evaluate("run('frame:0')")
    tab('bg');assert pg.evaluate("cur.s.mode==='photo' && cur.s.bg===2")
    out=os.getenv('MOGUP_INSPECTOR_EVIDENCE')
    if out:
        pg.set_viewport_size({"width":1280,"height":800})
        for k in ('scene','bg','light','shoot'):
            tab(k);pg.screenshot(path=str(Path(out)/f'inspector-{k}.png'))
    pg.set_viewport_size({"width":640,"height":850});tab('bg')
    assert pg.locator('#panel nav [data-do="tab:bg"]').is_visible()
    assert not errors,errors
    pg.close()
if __name__=='__main__':
    root=Path(__file__).resolve().parents[2]
    with tempfile.TemporaryDirectory() as d:
        server=subprocess.Popen(['node','server.mjs'],cwd=root,env={**os.environ,**dict.fromkeys(('HOME','USERPROFILE','APPDATA','LOCALAPPDATA'),d)},stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True)
        try:
            url=re.search(r'http://127.0.0.1:\d+',server.stdout.readline()).group()
            with sync_playwright() as pw:
                options={'executable_path':os.environ['MOGUP_TEST_CHROMIUM']} if os.getenv('MOGUP_TEST_CHROMIUM') else {'channel':'chrome'}
                with pw.chromium.launch(**options, ignore_default_args=['--hide-scrollbars']) as b:run(b,url)
        finally:server.terminate();server.wait(10)
    print('PASS · inspector paths, stable geometry, persisted background, reversible edits')
