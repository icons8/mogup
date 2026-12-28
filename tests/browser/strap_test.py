"""The neck strap of a badge in a fresh offline Chrome profile. No requests or user data."""
from pathlib import Path
from playwright.sync_api import sync_playwright
from flow_test import artwork, unfold


def strap_test(page):
    errors = []
    page.on('pageerror', lambda e: errors.append(e))
    page.set_default_timeout(9000)
    page.goto(Path(__file__).resolve().parents[2].joinpath('index.html').as_uri())
    page.wait_for_function('window.studioStarted')
    ev = page.evaluate
    switch = page.locator('input[data-do="strap"]:visible')

    def click(key):
        unfold(page, key)
        page.locator(f'[data-do="{key}"]:visible').last.click()

    def upload(key, name, fill):
        with page.expect_file_chooser() as chooser:
            click(key)
        chooser.value.set_files(artwork(name, fill))

    def reopen(index):
        page.wait_for_function('!dirty && !writing && !failure')
        page.reload()
        page.wait_for_function('window.studioStarted')
        page.locator(f'[data-do="project:{index}"]:visible').first.click()
        if ev("page==='board'"):
            click('grid')
            click('frame:0')

    # Height of the object on the screen and the colors a person sees in the frame.
    ev("""()=>{
      window.tall = () => { const b=new T.Box3().setFromObject(models[obj]); return b.max.y-b.min.y }
      window.count = test => {
        const canvas=document.createElement('canvas')
        paint(cur.s,canvas,640,false,true)
        const p=canvas.getContext('2d').getImageData(0,0,640,canvas.height).data
        let n=0
        for(let i=0;i<p.length;i+=4) if(test(p[i],p[i+1],p[i+2]))n++
        return n
      }
      window.isRed = (r,g,b) => r>110 && g<70 && b<70
    }""")
    for kind in ('badgeClip', 'badgeEvent'):
        ev("kind=>{beginProject(startScene(kind)); selectLayer('object')}", kind)
        before = ev('JSON.stringify(cur.s)')
        low = ev('tall()')
        assert switch.count() == 1 and not switch.is_checked(), kind
        assert ev("!('strap' in current()) && !('strapColor' in current()) && !partsOf(current()).includes('Strap')"), kind
        frame = page.locator('.bounds').first.bounding_box()['height']
        steps = ev('cur.undo.length')
        switch.click()
        assert switch.is_checked() and ev('current().strap===true && selected') == 'object'
        assert ev('cur.undo.length') == steps + 1 and ev('tall()') > low + .5, kind
        # The camera steps back, and the frame of the object takes in the strap.
        share = ev("productSize(products[current().kind])[1]*productScale(products[current().kind])*cur.s.zoom")
        assert page.locator('.bounds').first.bounding_box()['height'] > share and frame > 0, kind
        click('undo')
        assert ev('JSON.stringify(cur.s)') == before, kind
        click('redo')
        assert ev('hasStrap(current())') and ev('tall()') > low + .5, kind
        # Off again: the same badge and the same view as before.
        ev("selectLayer('object')")
        switch.click()
        assert abs(ev('tall()') - low) < 1e-6 and ev('cur.s.zoom') == ev('s=>JSON.parse(s).zoom', before), kind
        assert ev("s=>{const a=JSON.parse(s).items[0], b=copy(current()); delete b.strapColor; delete b.counter;"
                  " for(const k of Object.keys(b.layers)) if(b.layers[k].sticker){delete b.layers[k]; delete b[k]}"
                  " delete a.counter; const norm=o=>JSON.stringify(Object.entries(o).filter(([k])=>k!=='layers').sort())+JSON.stringify(Object.entries(o.layers).sort());"
                  " return norm(a)===norm(b)}", before), kind

    # Artwork on the strap and on the badge are two layers. Each keeps to its own place.
    ev("beginProject(startScene('badgeEvent')); selectLayer('object')")
    switch.click()
    badge = ev('print(current(),true).canvas.toDataURL()')
    assert ev('count(isRed)') < 5
    upload('bodySticker', 'strap.png', '#ff0000')
    page.wait_for_function("current().layers[selected]?.sticker && printImage(current()[selected])")
    key = ev('selected')
    assert ev('part') == 3 and ev('print(current(),true).canvas.toDataURL()') == badge
    assert ev('count(isRed)') > 40
    logo = ev('current().logo')
    ev("k=>{current().layers[k].y=400; draw()}", key)
    assert ev('current().logo') == logo and ev('print(current(),true).canvas.toDataURL()') == badge
    # The strap has its own color among the parts.
    ev("panel='material'; part=3; redraw()")
    ev("change(()=>setMaterialColor(current(),'strapColor','#284bb5'))")
    assert ev("current().strapColor==='#284bb5' && count((r,g,b)=>b>r+50 && b>g+30)>200")
    # Off: the artwork leaves the frame and the list of layers but waits in the project.
    # A click on the badge keeps the Material tab open. The switch is there and in the Object tab.
    ev("selectLayer('object')")
    assert ev('panel') == 'material' and switch.count() == 1 and switch.is_checked()
    click('tab:item')
    assert switch.count() == 1 and switch.is_checked()
    click('tab:material')
    # One state and one undo step, whichever tab it is switched in.
    steps = ev('cur.undo.length')
    switch.click()
    assert ev('cur.undo.length') == steps + 1 and not ev('hasStrap(current())')
    click('tab:item')
    assert switch.count() == 1 and not switch.is_checked()
    click('undo')
    assert switch.count() == 1 and switch.is_checked()
    click('tab:material')
    assert switch.count() == 1 and switch.is_checked()
    switch.click()
    assert ev('k=>!layerKeys(current()).includes(k) && !!current()[k] && count(isRed)<5', key)
    index = ev('projects.indexOf(project)')
    reopen(index)
    ev("""()=>{ window.isRed=(r,g,b)=>r>110&&g<70&&b<70
      window.count=test=>{const c=document.createElement('canvas');paint(cur.s,c,640,false,true)
        const p=c.getContext('2d').getImageData(0,0,640,c.height).data;let n=0
        for(let i=0;i<p.length;i+=4)if(test(p[i],p[i+1],p[i+2]))n++;return n}
      selectLayer('object') }""")
    assert not switch.is_checked()
    switch.click()
    page.wait_for_function('count(isRed)>40')
    assert ev("current().strapColor==='#284bb5'")
    reopen(index)
    assert ev('hasStrap(current())') and ev('k=>!!uploads.get(current()[k])', key)

    # The assistant switches it, colors it and refuses objects that cannot wear one.
    assert ev("""()=>{
      const s=cur.s, o=current()
      patchSceneData(s,checkedPatch({strap:false}),o)
      if (hasStrap(o)) return 'off'
      patchSceneData(s,checkedPatch({strap:true,strapColor:'#dc413a'}),o)
      if (!hasStrap(o) || o.strapColor!=='#dc413a') return 'on'
      patchSceneData(s,checkedPatch({strap:false}),o)
      const fails = (patch,target) => { try { patchSceneData(s,checkedPatch(patch),target); return false } catch { return true } }
      if (!fails({strapColor:'#dc413a'},o)) return 'color of a strap that is off'
      return fails({strap:true},startScene('cup').items[0]) || 'mug'
    }""") is True
    # Objects that cannot wear a strap have no switch in either tab.
    for kind in ('cup', 'card90', 'phone17'):
        ev("kind=>{beginProject(startScene(kind)); selectLayer('object')}", kind)
        for tab in ('tab:item', 'tab:material'):
            click(tab)
            assert page.locator('#panel input[data-do="strap"]').count() == 0, (kind, tab)
    ev("beginProject(startScene('badgeEvent')); selectLayer('object')")
    # Another object in place of the badge does not keep the strap.
    ev("setStrap(cur.s,current(),true); redraw()")
    assert ev("()=>{const o=current(); replaceSceneItem(o,'cup'); return !('strap' in o) && !('strapColor' in o) && !Object.values(o.layers).some(l=>l.sticker)}")
    assert not errors, errors


if __name__ == '__main__':
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(channel='chrome')
        strap_test(browser.new_page(viewport={'width': 1440, 'height': 900}, offline=True))
        browser.close()
        print('PASS · neck strap: switch, undo, artwork, color, reload, assistant')
