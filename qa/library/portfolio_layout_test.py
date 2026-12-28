"""Isolated Chromium test: ordered, uncropped, responsive portfolio composition.
Usage: python3 qa/library/portfolio_layout_test.py [proof-directory]
"""
from pathlib import Path
import sys
from playwright.sync_api import sync_playwright

out = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else None
if out:
    out.mkdir(parents=True, exist_ok=True)

with sync_playwright() as pw:
    browser = pw.chromium.launch(channel='chrome', args=['--enable-unsafe-swiftshader'])
    p = browser.new_page(offline=True, viewport={'width': 1440, 'height': 900}, device_scale_factor=1)
    errors = []
    p.on('pageerror', lambda e: errors.append(str(e)))
    p.goto((Path(__file__).resolve().parents[2] / 'index.html').as_uri())
    p.wait_for_function('db && render && !dirty && !writing')
    p.evaluate('''() => {
      const seed=(kind,name,w,h)=>frame(Object.assign(copy(samples.find(s=>s.items[0].kind===kind)),{name,w,h}));
      const art=[seed('bottle','Tall bottle',1200,1800),seed('cup','Wide cup',1800,1000),
        seed('book','Square book',1200,1200),seed('box','Hidden frame',1000,600)];
      art[3].show=false;
      art[2].history.push({s:Object.assign(copy(art[2].s),{name:'Pinned square'}),label:'Chosen'});
      art[2].selected=1;
      const design={name:'Portfolio Study',frames:art,opened:10,folio:true};
      projects.splice(0,projects.length,design); project=design; cur=art[0]; page='board'; redraw();
      window.folioFixtures=art.slice();
    }''')

    def snap(name):
        if out:
            p.screenshot(path=str(out / (name + '.png')), animations='disabled')

    def layout():
        p.wait_for_function('Array.from(document.querySelectorAll(".folioPhoto img")).every(i=>i.complete&&i.naturalWidth>0)')
        p.wait_for_timeout(600)  # a busy machine delivers the resize a few frames late
        return p.evaluate('''() => {
            const board=document.querySelector('.portfolio'), b=board.getBoundingClientRect();
            const cards=Array.from(board.querySelectorAll('.folioPhoto img')).map(i=>{
              const {left:x,top:y,width:w,height:h}=i.getBoundingClientRect();
              return {name:i.alt,x:x-b.left,y:y-b.top,w,h,ratio:i.width/i.height,
                focus:i.closest('button').dataset.do};
            });
            return {width:b.width,height:b.height,cards,scroll:board.scrollWidth,
              captions:board.innerText.trim(), chrome:!!board.querySelector('small,span,.ico,.spread')};
          }''')

    def validate(l, names, center=True):
        cards = l['cards']
        assert [c['name'] for c in cards] == names, l
        assert not l['captions'] and not l['chrome'], l
        assert l['scroll'] <= l['width'] + 1, l
        assert all(c['w'] > 10 and c['h'] > 10 and abs(c['w']/c['h']-c['ratio']) < .02 for c in cards), l
        for i, a in enumerate(cards):
            assert a['x'] >= -.5 and a['x']+a['w'] <= l['width']+.5 and a['y'] >= -.5 and a['y']+a['h'] <= l['height']+.5, l
            for b in cards[i+1:]:
                overlap=min(a['x']+a['w'],b['x']+b['w'])-max(a['x'],b['x'])
                height=min(a['y']+a['h'],b['y']+b['h'])-max(a['y'],b['y'])
                assert overlap <= .5 or height <= .5, l
        if center and cards:
            x0=min(c['x'] for c in cards); x1=max(c['x']+c['w'] for c in cards)
            y0=min(c['y'] for c in cards); y1=max(c['y']+c['h'] for c in cards)
            assert abs((x0+x1)/2-l['width']/2)<2, l
            assert abs((y0+y1)/2-l['height']/2)<2, l

    mixed=['Tall bottle','Wide cup','Pinned square']
    # The floating chat keeps its room at the bottom. In what is left of a low window the photos are
    # larger side by side, and they take its whole width. A higher window has room for a mosaic.
    l=layout(); snap('01-mixed-desktop'); validate(l,mixed)
    assert max(c['x']+c['w'] for c in l['cards'])-min(c['x'] for c in l['cards'])>=l['width']-2, l
    p.set_viewport_size({'width':1440,'height':1080}); l=layout(); snap('01-mixed-high'); validate(l,mixed)
    assert len(set(round(c['y']) for c in l['cards'])) > 1, 'Mixed proportions should form a mosaic, not a uniform row'
    assert max(c['y']+c['h'] for c in l['cards'])-min(c['y'] for c in l['cards'])>=430, l
    print('PASS: three mixed frames form a centered mosaic at desktop size', flush=True)
    p.set_viewport_size({'width':420,'height':750}); l=layout(); snap('02-mixed-narrow'); validate(l,mixed)
    print('PASS: narrow layout keeps order, aspect ratios and all images visible',flush=True)
    p.set_viewport_size({'width':1440,'height':900})
    p.evaluate('project.frames=folioFixtures.slice(0,1);overview()'); l=layout(); snap('03-single-desktop'); validate(l,mixed[:1])
    assert l['cards'][0]['h']>440, 'Single image should fill a centered presentation, not remain a thumbnail'
    print('PASS: a single portrait uses a centered large presentation',flush=True)
    p.evaluate('project.frames=folioFixtures.slice(0,2);overview()'); l=layout(); validate(l,mixed[:2])
    p.locator('.folioPhoto [data-do="frame:1"]').focus()
    p.set_viewport_size({'width':700,'height':750}); validate(layout(),mixed[:2])
    assert p.evaluate('document.activeElement.dataset.do') == 'frame:1'
    p.set_viewport_size({'width':1440,'height':900})
    print('PASS: two frames stay centered and keyboard focus survives resize',flush=True)
    p.evaluate('project.frames=[folioFixtures[3]];overview()')
    assert p.locator('.folioPhoto').count()==0 and p.locator('.portfolio').count()==1
    print('PASS: empty portfolio keeps its existing hint',flush=True)
    p.evaluate('''project.frames=Array.from({length:13},(_,i)=>{const f=copy(folioFixtures[i%3]);portfolioShot(f).name='Frame '+i;return f});overview()''')
    l=layout(); snap('04-many-desktop'); validate(l,['Frame '+str(i) for i in range(13)],False)
    assert l['height']>900, 'Large case must scroll'
    assert p.evaluate("document.querySelector('#overview').scrollHeight > document.querySelector('#overview').clientHeight")
    p.evaluate("document.querySelector('#overview').scrollTop=document.querySelector('#overview').scrollHeight")
    snap('05-many-desktop-bottom')
    print('PASS: many images keep their order and fit a scrollable portfolio',flush=True)
    p.evaluate('project.frames=folioFixtures.slice(0,4);overview()')
    p.locator('[data-do=grid]').click()
    assert p.locator('.board:not(.portfolio) [data-do="show:0"]').count()==1
    assert p.locator('.board:not(.portfolio) [data-do="right:0"]').count()==1
    p.locator('[data-do=folio]').click(); validate(layout(),mixed)
    p.locator('.folioPhoto [data-do="frame:0"]').focus()
    p.keyboard.press('Enter'); assert p.locator('#action[open]').count()==1
    p.keyboard.press('Escape')
    print('PASS: edit controls and frame history remain available',flush=True)
    # A photo held at either side of the screen, and still gliding back, leaves the page as wide as the screen.
    wide='()=>{const o=document.querySelector("#overview");return [document.documentElement.scrollWidth>innerWidth,/auto|scroll/.test(getComputedStyle(o).overflowX)&&o.scrollWidth>o.clientWidth]}'
    for width,height in ((390,844),(1440,900)):
        p.set_viewport_size({'width':width,'height':height}); before=layout()
        for x in (width-2,2):
            box=p.locator('.folioPhoto').first.bounding_box()
            p.mouse.move(box['x']+box['width']/2,box['y']+min(box['height']/2,200)); p.mouse.down()
            p.mouse.move(x,box['y']+min(box['height']/2,200),steps=6)
            assert p.locator('.folioPhoto.lifted').count()==1
            held=p.evaluate(wide)
            p.keyboard.press('Escape'); landing=p.evaluate(wide); p.mouse.up()
            assert held==landing==[False,False], (width,x,held,landing)
        assert layout()['cards']==before['cards']
    print('PASS: a photo held at the side does not widen the page',flush=True)
    assert not errors, errors
    browser.close()
