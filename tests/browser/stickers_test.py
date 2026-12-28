"""Rear artwork in a fresh offline Chrome profile. No requests or user data."""
from pathlib import Path
from PIL import Image
from playwright.sync_api import sync_playwright
from flow_test import artwork


def test_stickers(page):
    errors = []
    page.on('pageerror', lambda e: errors.append(e))
    page.goto(Path(__file__).resolve().parents[2].joinpath('index.html').as_uri())
    page.wait_for_function('window.studioStarted')
    ev = page.evaluate

    def click(key):
        page.locator(f'[data-do="{key}"]:visible').last.click()

    def drag(handle, dx, dy):
        rect = page.locator(handle).first.bounding_box()
        x, y = rect['x'] + rect['width']/2, rect['y'] + rect['height']/2
        page.mouse.move(x, y)
        page.mouse.down()
        page.mouse.move(x+dx, y+dy, steps=3)
        page.mouse.up()

    ev("beginProject(startScene('laptopAir')); selectLayer('object')")
    with page.expect_file_chooser() as chooser:
        click('bodySticker')
    chooser.value.set_files(artwork('badge.png', '#ff0000'))
    page.wait_for_selector('.printBounds')
    assert ev("current().layers.print1.sticker && cur.s.angle===-180")
    drag('.printBounds .interior', 45, -24)
    assert ev("current().layers.print1.x>60 && current().layers.print1.y<540")
    drag('.printBounds i[data-x="1"][data-y="1"]', 21, 12)
    assert ev("current().layers.print1.sx>1.1 && current().layers.print1.sy===current().layers.print1.sx")
    click('undo')
    assert ev("current().layers.print1.sx===1")
    click('redo')
    saved = ev('current().layers.print1')
    page.wait_for_function('!dirty && !writing && !failure')
    page.reload()
    click('project:1')
    if ev("page==='board'"): click('grid'); click('frame:0')
    assert ev('current().layers.print1') == saved
    click('export')
    page.locator('[data-export="png"]').click()
    with page.expect_download(timeout=45000) as out:
        page.locator('[data-export="start"]').click()
    with Image.open(out.value.path()) as png:
        # Under the silk light the #ff0000 sticker exports at about (163, 3, 18).
        assert sum(r > 130 and g < 60 and b < 60 for r,g,b in png.convert('RGB').getdata()) > 500
    click('close')
    ev('''async ()=>{
      const blue=surface(100,100)
      blue.fillStyle='#284bb5'
      blue.fillRect(0,0,100,100)
      uploads.set('blue',await createImageBitmap(blue.canvas))
    }''')
    for kind in ('laptopAir', 'phone18Pro', 'phone17', 'phonePixel11', 'tabletAir', 'tabletPro13', 'phone', 'laptop', 'tablet'):
        assert ev("""kind=>{
          const id=current().print1
          // phone, laptop and tablet live on only in old saved frames, so build their plain dark item here.
          const legacy=()=>shot(kind,kind,0,6,{items:[{...blankItem(kind),color:'#242426',metal:0,gloss:12,y:kind==='laptop'?.18:kind==='tablet'?.09:0}]})
          beginProject(products[kind] ? startScene(kind) : legacy())
          if (current().kind!==kind) return false
          const o=current(), front=()=>print(o,true).canvas.toDataURL()
          Object.assign(o,{pages:['blue'],page:0})
          const before=front()
          addBodySticker(o,id)
          const r=photo.getBoundingClientRect()
          if (!frameBox || pick(r.x+frameBox.x,r.y+frameBox.y).layer!=='print1' || before!==front()) return false
          const canvas=document.createElement('canvas')
          const bare=copy(cur.s)
          delete bare.items[0].print1
          delete bare.items[0].layers.print1
          const pixels=(s,angle)=>{
            paint({...s,angle},canvas,640,false,true)
            return canvas.getContext('2d').getImageData(0,0,640,canvas.height).data
          }
          // What the sticker itself adds to the frame, against the same frame without it. A phone may have an orange screen,
          // and on a back in the shade #ff0000 is about (138, 4, 11), so red is told by share.
          function reds(angle) {
            const was=pixels(bare,angle), p=pixels(cur.s,angle)
            let n=0
            for(let i=0;i<p.length;i+=4) if(p[i]>70 && p[i+1]<p[i]*.36 && p[i+2]<p[i]*.36 &&
              Math.abs(p[i]-was[i])+Math.abs(p[i+1]-was[i+1])+Math.abs(p[i+2]-was[i+2])>30)n++
            return n
          }
          return reds(152)>120 && reds(0)<20
        }""", kind), kind
    page.wait_for_function('!dirty && !writing && !failure')
    assert not errors, errors


if __name__ == '__main__':
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(channel='chrome')
        test_stickers(browser.new_page(viewport={'width':1440,'height':900}, offline=True))
        browser.close()
        print('PASS · Filament rear sticker, drag, resize, undo, reload, PNG, front isolation')
