"""Drive the shipping index.html in a private, offline browser profile; no installed app state."""
import argparse, base64, os, subprocess, tempfile
from pathlib import Path
from playwright.sync_api import sync_playwright

def run(pg,url,out):
    pg.set_default_timeout(90000)
    errors=[];pg.on('pageerror',lambda e:(errors.append(str(e)),print('pageerror:',e,flush=True)))
    pg.route('https://**/*',lambda r:r.abort())
    pg.add_init_script("localStorage.setItem('mogup-quality','eco');if(!localStorage.getItem('mockk-theme'))localStorage.setItem('mockk-theme','light')")
    pg.goto(url,timeout=180000);print('UI: opened',pg.title(),pg.evaluate('typeof window.studioStarted'),flush=True)
    assert pg.evaluate('window.studioStarted'),pg.locator('dialog').inner_text()
    ev=pg.evaluate
    def click(a):
        print('UI:',a,flush=True);pg.locator('[data-do="'+a+'"]:visible').last.click()
    grp=lambda k:pg.locator('#panel details[data-group="'+k+'"]')
    def shot(n):
        if out: pg.screenshot(path=str(out/(n+'.png')),animations='disabled')
    # Real stock catalogue entry; scene edits are on disposable case data only.
    ev("()=>{beginProject(startScene('can',null,640,520));setRT('')}")
    click('tab:material')
    assert pg.locator('.mcQuick .mcCard').count()==4 and pg.locator('.mcFilters').count()==0
    assert pg.locator('.mcQuick .mcCard').evaluate_all('(e)=>e.map(b=>b.dataset.do)')==['finish:'+str(i) for i in range(4)]
    assert grp('surfaceSettings').get_attribute('open') is None
    def dims():return ev("['#viewport','#panel'].map(s=>document.querySelector(s).getBoundingClientRect().width)")
    w=dims();initial=ev('JSON.stringify(cur.s)');shot('01-materials-light')
    click('catalogMore');assert dims()==w
    assert pg.locator('.mcCard').evaluate_all('(e)=>e.map(b=>b.dataset.do)')==ev('finishCards(current(),part).map(r=>r.action)')
    click('catalogGroup:metal');click('catalogFinish:steel');pg.wait_for_function("current().catalogFinishId==='steel'")
    click('catalogMore');assert pg.locator('.mcQuick .mcCard').count()==4
    click('undo');assert ev('JSON.stringify(cur.s)')==initial
    click('tab:light');assert grp('light').get_attribute('open') is None and grp('hdri').get_attribute('open') is None
    def toggle(group):
        summary=grp(group).locator('> summary');summary.focus();pg.keyboard.press('Enter')
    assert not pg.locator('#panel [data-do^="look:"]:visible').count()
    oldlook=ev('cur.s.look');scene=ev('cur.s')
    toggle('light');assert pg.locator('#panel [data-do^="look:"]:visible').count()>4
    # A library scene has light of its own. A preset picked by hand replaces that light and nothing else.
    own={'hdri','iblPower','iblAngle','direction','power','softness','shadowFade','kelvin','bounce','lightCard','bankWidth','slit','keyHeight','keyColor','nightLighting','worldColor','worldContrast','sidePanel','edgePanel','mapShadow'}
    click('look:'+oldlook);assert ev('cur.s')=={k:v for k,v in scene.items() if k not in own};before=ev('JSON.stringify(cur.s)')
    click('look:sculptedge');toggle('light');ev('inspector()')
    assert grp('light').get_attribute('open') is None and 'Rim-lit studio' in grp('light').locator('> summary').inner_text()
    shot('04-compact-light')
    toggle('light');click('look:'+oldlook);toggle('light');assert ev('JSON.stringify(cur.s)')==before
    click('tab:shoot')
    assert pg.is_visible('#idea') and pg.is_visible('[data-do="takeCount:1"]')
    assert grp('shootStyles').get_attribute('open') is None and grp('shootPhotos').get_attribute('open') is None
    assert not pg.locator('#panel .stylePacks button:visible').count() and not pg.is_visible('#panel [data-do="refAdd"]')
    toggle('shootStyles');click('photoStyle:1');name=ev('builtInName(selectedStyle().title)');toggle('shootStyles')
    assert name in grp('shootStyles').locator('> summary').inner_text()
    toggle('shootPhotos')
    with pg.expect_file_chooser() as chooser: click('refAdd')
    chooser.value.set_files({'name':'reference.png','mimeType':'image/png','buffer':base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j2i8AAAAASUVORK5CYII=')})
    pg.wait_for_function('project.refs?.length===1')
    refid=ev('activeRefs()[0].id');click('refPick:0');assert ev('activeRefs().length')==0
    click('refPick:0');assert ev('activeRefs()[0].id')==refid;toggle('shootPhotos')
    click('tab:camera');click('tab:shoot')
    assert grp('shootStyles').get_attribute('open') is None and name in grp('shootStyles').locator('> summary').inner_text()
    assert grp('shootPhotos').get_attribute('open') is None and '1 / 2' in grp('shootPhotos').locator('> summary').inner_text()
    shot('05-compact-generate')
    click('tab:light')
    assert pg.locator('[data-do="lightScheme:new"]').count()==1 and pg.locator('.userLights').count()==0
    click('lightScheme:new');pg.locator('#lightRigName').fill('My studio');click('lightScheme:save')
    sid=pg.locator('#myLightRig').input_value();assert sid and pg.locator('#myLightRig option:checked').inner_text()=='My studio'
    grp('lamps').locator('> summary').click();assert pg.locator('#panel input[data-bind=power]').is_visible()
    grp('lamps').locator('> summary').click();click('theme');shot('02-light-dark')
    assert dims()==w and pg.locator('#myLightRig').input_value()==sid
    click('tab:camera');assert grp('cameraViews').get_attribute('open')=='' and grp('cameraPosition').get_attribute('open') is None
    grp('cameraPosition').locator('> summary').click();assert pg.locator('#panel .positionChart input:visible').count()==2 and dims()==w
    click('tab:material');assert grp('artwork').get_attribute('open') is None
    grp('artwork').locator('> summary').focus();pg.keyboard.press('Enter');assert grp('artwork').get_attribute('open')==''
    ev("project.kit=['SIDEBAR QA']");click('kitPicker');pg.get_by_role('button',name='SIDEBAR QA',exact=True).click()
    assert ev("current()[selected]==='SIDEBAR QA' && current().layers[selected].font==='Inter'")
    click('undo');ev("selectLayer('logo')");assert grp('artwork').get_attribute('open')==''
    grp('artwork').locator('> summary').click();ev('inspector()');assert grp('artwork').get_attribute('open') is None
    assert ev("""(()=>{const n=startScene('posterA2').items[0];return extraKeys(n).every(k=>n.layers[k].font===(n.layers[k].weight===600?headlineFont:'Geist')) && extraKeys(n).length>0 && extraKeys(n).every(k=>isSampleText(n,k)) && printFont({layers:{logo:{}}},'logo')==='Arial' && printFont({layers:{logo:{font:'Georgia'}}},'logo')==='Georgia'})()""")
    before=ev("JSON.parse(localStorage.getItem('mogup-light-schemes-v1')).rows[0].id")
    pg.reload();pg.wait_for_function('window.studioStarted!==undefined',polling=300);assert pg.evaluate('window.studioStarted')
    ev("()=>{beginProject(startScene('can',null,640,520));setRT('')}");click('tab:light');assert pg.locator('#myLightRig').input_value()==before
    assert ev("products.cardUS.size.slice(0,2).join(',')==='88.9,50.8' && kindName('cardUS')==='B-card 88.9 × 50.8'")
    pg.set_viewport_size({'width':820,'height':820});click('tab:material');w=dims();click('catalogMore');assert dims()==w
    assert ev("document.querySelector('#inspectorBody').scrollWidth<=document.querySelector('#inspectorBody').clientWidth+1")
    click('catalogMore');shot('03-materials-narrow-dark')
    pg.set_viewport_size({'width':640,'height':800});click('tab:material');assert pg.locator('[data-do=catalogMore]').is_visible()
    assert ev("document.querySelector('#inspectorBody').scrollWidth<=document.querySelector('#inspectorBody').clientWidth+1")
    assert not errors,errors
    print('PASS: compact and full registry, apply/undo, light scheme ID, keyboard, kit insertion, unchanged legacy fonts, correct dimensions, light/dark/narrow layouts',flush=True)

if __name__=='__main__':
    a=argparse.ArgumentParser();a.add_argument('--out',type=Path);o=a.parse_args().out
    if o:o.mkdir(parents=True,exist_ok=True)
    root=Path(__file__).resolve().parents[2]
    command="import {studioServer} from './server.mjs'; const s=studioServer({},()=>{throw Error('Off-network fixture')},null,null,[]);s.listen(0,'127.0.0.1',()=>console.log(s.address().port))"
    h=subprocess.Popen([os.environ.get('MOGUP_NODE','node'),'--input-type=module','-e',command],cwd=root,stdout=subprocess.PIPE,text=True)
    try:
        url=f'http://127.0.0.1:{int(h.stdout.readline())}/'
        with tempfile.TemporaryDirectory() as profile, sync_playwright() as pw, pw.chromium.launch_persistent_context(profile,executable_path=os.getenv('MOGUP_TEST_CHROMIUM'),args=['--use-angle=swiftshader','--enable-unsafe-swiftshader'],headless=True,viewport={'width':1280,'height':820}) as ctx:
            run(ctx.pages[0],url,o)
    finally:
        h.terminate();h.wait(timeout=10)
