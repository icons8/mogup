"""Clicking a package selects what is visible, even after its back label was edited."""
from pathlib import Path
from playwright.sync_api import sync_playwright


def run(page, shot=None):
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.set_default_timeout(30000)
    page.goto(Path(__file__).resolve().parents[2].joinpath('index.html').as_uri())
    page.wait_for_function('window.studioStarted')
    ev = page.evaluate
    ev("""() => {
      const s=startScene('badgeEvent'), box=startScene('boxDrawer').items[0]
      Object.assign(s.items[0],{x:-2}); Object.assign(box,{x:1.2}); s.items.push(box)
      Object.assign(s,{angle:-25,elev:12,zoom:.7,px:0,py:0})
      beginProject(s)
    }""")
    page.wait_for_function('models.length===2')

    def click(key):
        page.locator(f'[data-do="{key}"]:visible').first.click()

    def spots():
        # One point on the front artwork, one on the bare box, one on the badge and one on the background.
        return ev("""() => {
          const r=photo.getBoundingClientRect(), found={}
          for(let y=r.top+4;y<r.bottom;y+=6) for(let x=r.left+4;x<r.right;x+=6) {
            if(document.elementFromPoint(x,y)!==photo) continue
            const hit=pick(x,y), key=!hit?'empty':hit.index===0?'badge':hit.layer==='logo'?'logo':hit.slot===0?'box':null
            if(key) (found[key] ||= []).push([x,y])
          }
          return Object.fromEntries(Object.entries(found).map(([k,v])=>[k,v[v.length>>1]]))
        }""")

    def open_artwork():
        if not page.locator('[data-do=backLabelToggle]:visible').count():
            page.locator('#panel summary', has_text='Artwork').click()

    def edit_label():
        click('object:1')
        click('tab:material')
        open_artwork()
        if not ev('current().backLabelOpen'):
            click('backLabelToggle')
        assert ev('backEditing() && !!current().backLabel') and page.locator('.backRegion').count()

    front = spots()
    assert set(front) == {'empty', 'badge', 'logo', 'box'}, front

    def expect_front(layer, name):
        state = ev('[obj,selected,backEditing()]')
        assert state == [1, layer, False] and not page.locator('.backRegion').count(), (name, state)
        assert ev('!!current().backLabel'), name

    # Leave the label, then click the front of the same box.
    for target, layer in (('logo', 'logo'), ('box', 'object')):
        for leave in ('empty', 'badge', 'tab'):
            edit_label()
            # The badge has to be chosen in the list: the reverse view hides its front.
            if leave == 'empty':
                page.mouse.click(*spots()['empty'])
            else:
                click('object:0' if leave == 'badge' else 'tab:light')
            assert not page.locator('.backRegion').count()
            page.mouse.click(*front[target])
            expect_front(layer, (leave, target))
            if shot:
                page.screenshot(path=shot)
                shot = None
    edit_label()
    click('object:0')
    click('object:1')
    expect_front('object', 'object list')
    # The layer list of the panel names front artwork too.
    edit_label()
    open_artwork()
    page.locator('#panel [data-do="choose:logo"]').first.click()
    expect_front('logo', 'layer list')
    # Work on the label itself and its reopening stay as they were.
    edit_label()
    area = page.locator('.backRegion [data-zone=move]').bounding_box()
    page.mouse.click(area['x']+area['width']/2, area['y']+area['height']/2)
    assert ev('backEditing()')
    ink_on_glass(ev)
    assert not errors, errors


def ink_on_glass(ev):
    """Tinted glass lets a pale backdrop through: white ink stays only where it can be read."""
    ev("""()=>{
      window.inkOf=({kind='bordeaux',color,tint,ground,photo,design=2,liquid,level=90})=>{
        const s=startScene(kind), o=s.items[0]
        o.color=color
        Object.assign(o,{liquid:!!liquid,liquidColor:liquid||'#ffffff',liquidLevel:level})
        if(tint!=null) o.glassTint=tint
        // The bottle keeps a pale ground of its own here: the one of the library may change.
        if(ground || kind==='bordeaux') s.ground=ground || '#eddec9'
        if(photo) {
          const c=surface(64,48); c.fillStyle=photo; c.fillRect(0,0,64,48)
          customImages.set('testPhoto',c.canvas); Object.assign(s,{mode:'photo',bg:'testPhoto'})
        }
        o.backLabel={...backLabelDraft(o),rect:{...defaultBackRect}}
        delete o.backLabelDraft
        if(!design) delete o.backLabel.design
        try { paint(s,surface(200,150).canvas,200) } finally { customImages.delete('testPhoto') }
        // The upper half has only words. The barcode below keeps its own white field.
        const c=labelCanvas(o,o.backLabel), {data}=c.getContext('2d').getImageData(0,0,c.width,c.height>>1)
        const seen=new Set()
        for(let i=0;i<data.length;i+=4) if(data[i+3]===255) seen.add(data[i]>128?'white':'dark')
        return [[...seen].join(),models[0].gpu.stamp]
      }
    }""")
    ink = lambda **scene: ev('scene=>inkOf(scene)', scene)[0]
    green, orange, navy = '#2e9b83', '#d97706', '#20274b'
    for color in (green, orange, navy):
        assert ink(color=color) == 'dark', color
        assert ink(color=color, ground='#1d1d24') == 'white', color
    assert ink(color=green, kind='steinie') == 'dark'
    assert ink(color=navy, tint=100) == 'white'
    # A deep tumbler is paler in the editor than in Final, where dark ink would vanish.
    assert ink(color='#111111', tint=100, kind='cupGlass') == 'white'
    assert ink(color=green, photo='#e9e4dc') == 'dark' and ink(color=green, photo='#14161a') == 'white'
    # Clear glass, opaque products and labels saved before the new layout stay as they were.
    assert ink(color='#ffffff') == 'dark' and ink(color='#ffffff', ground='#1d1d24') == 'dark'
    assert ink(color=navy, kind='can') == 'white' and ink(color='#ffffff', kind='can') == 'dark'
    assert ink(color=navy, design=0) == 'white' and ink(color=green, design=0) == 'white'
    # Dark wine behind the label asks for white ink. Wine below the label, water and lemonade do not.
    wine = '#5a0d1e'
    for kind in ('bordeaux', 'ampoule'):
        assert ink(color='#ffffff', kind=kind, liquid=wine) == 'white', kind
        assert ink(color='#ffffff', kind=kind, liquid=wine, level=12) == 'dark', kind
        for pale in ('#ffffff', '#ffe9a8'):
            assert ink(color='#ffffff', kind=kind, liquid=pale) == 'dark', (kind, pale)
        # A dark room shows through water, as it does through tinted glass.
        assert ink(color='#ffffff', kind=kind, liquid='#ffffff', ground='#1d1d24') == 'white', kind
    # The strength of the color alone prints the label again.
    assert ev("[20,100].map(tint=>inkOf({color:'#20274b',tint})[1])[0]!==inkOf({color:'#20274b',tint:100})[1]")


if __name__ == '__main__':
    with sync_playwright() as p:
        browser = p.chromium.launch(channel='chrome')
        run(browser.new_page(viewport={'width': 1440, 'height': 900}, offline=True))
        browser.close()
    print('PASS front selection after back label editing')
