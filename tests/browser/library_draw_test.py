"""Every model draws at the first go on a renderer that has drawn nothing yet, as its card in Add object does.
Each model gets a page of its own. `2/8` takes every eighth model from the second one, `laptopAir,can` the named ones,
`screens` puts the devices one after another in new frames of one window."""
import asyncio
import base64
from pathlib import Path
import sys
from playwright.async_api import async_playwright

PAGES = 4
SCREENS = ['phone', 'phone17', 'phonePixel11', 'laptop', 'laptopAir', 'laptopAir15', 'laptopPro14', 'laptopPro16', 'laptopSurface', 'tablet', 'tabletAir', 'tabletPro13', 'watch46', 'web']
# These are not in the library any more, only in old projects.
RETIRED = ['phone', 'laptop', 'tablet', 'web']
# How much of the picture the thing covers and how many different tones it has.
SEEN = """c=>{const d=c.getContext('2d').getImageData(0,0,c.width,c.height).data,tones=new Set();let n=0
  for(let i=0;i<d.length;i+=4)if(d[i+3]>40){n++;tones.add((d[i]>>4)*256+(d[i+1]>>4)*16+(d[i+2]>>4))}
  return [n*4/d.length,tones.size]}"""
SCENE = "(k=>{const s=freshScene(k);if(s.items[0].kind!==k)s.items=[blankItem(k)];return s})"
CARD = "(async s=>{const i=new Image();i.src=thumb(s);await i.decode();const c=document.createElement('canvas');c.width=i.naturalWidth;c.height=i.naturalHeight;c.getContext('2d').drawImage(i,0,0);return (%s)(c)})" % SEEN
# The start of the program draws its own frame. Here it does not, so the renderer stays new.
UNTOUCHED = """Object.defineProperty(window,'studioStarted',{configurable:true,set(started){
  const real=window.paint; window.paint=()=>{}
  Object.defineProperty(window,'studioStarted',{value:started.then(ok=>{window.untouched=!models.length;return ok})})
  window.paintAgain=()=>{window.paint=real}
}})"""
FIRST = """async kind=>{const untouched=window.untouched&&!models.length;window.paintAgain()
  const s=%s(kind);s.bg=null
  const card=await %s(s),c=document.createElement('canvas');paint(s,c,320,true)
  const f=finalScene(s,320,1,true),full=f.items.every(i=>i.meshes.length&&i.surfaces.some(Boolean))
  return {untouched,card,again:(%s)(c),full}}""" % (SCENE, CARD, SEEN)
HOME = Path(__file__).resolve().parents[2].joinpath('index.html').as_uri()


async def opened(context, first=False):
    page = await context.new_page()
    page.errors = []
    page.on('pageerror', lambda e: page.errors.append(str(e)))
    page.set_default_timeout(90000)
    if first:
        await page.add_init_script(UNTOUCHED)
    await page.goto(HOME)
    await page.wait_for_function('window.studioStarted')
    assert await page.evaluate('studioStarted')
    return page


async def alone(browser, kinds):
    bad, left = {}, list(kinds)

    async def worker():
        context = await browser.new_context(viewport={'width': 1440, 'height': 900})
        while left:
            kind = left.pop(0)
            try:
                page = await opened(context, first=True)
                found = await page.evaluate(FIRST, kind)
                (cover, tones), again = found['card'], found['again']
                if not found['untouched'] or cover < .005 or tones < 2 or again[1] < 2 or not found['full'] or page.errors:
                    bad[kind] = [found, page.errors]
                print(kind, 'FAILED' if kind in bad else 'ok', round(cover, 3), tones, flush=True)
                await page.close()
            except Exception as e:
                bad[kind] = str(e)[:200]
                print(kind, 'FAILED', bad[kind], flush=True)
        await context.close()
    await asyncio.gather(*[worker() for _ in range(PAGES)])
    return bad


async def screens(browser, out):
    page = await opened(await browser.new_context(viewport={'width': 1440, 'height': 900}))
    await page.wait_for_function('db && render && !dirty && !writing')
    bad = {}
    for kind in SCREENS:
        before = len(page.errors)
        await page.evaluate("k=>{beginProject(%s(k));obj=0;selected='';redraw()}" % SCENE, kind)
        try:
            await page.wait_for_function('k=>models.length===1&&models[0]?.item.kind===k', arg=kind, timeout=15000)
        except Exception as e:
            bad[kind] = str(e)[:90]
            continue
        cover, tones = await page.evaluate("()=>{const c=document.createElement('canvas');paint(cur.s,c,320,true);return (%s)(c)}" % SEEN)
        card = await page.evaluate("()=>%s(cur.s)" % CARD)
        if cover < .01 or tones < 4 or card[1] < 4 or len(page.errors) > before:
            bad[kind] = [cover, tones, card, page.errors[before:]]
        if out:
            data = await page.evaluate("()=>{const c=document.createElement('canvas');paint(cur.s,c,800);return c.toDataURL()}")
            (out / f'{kind}.png').write_bytes(base64.b64decode(data.split(',')[1]))
        print(kind, round(cover, 3), tones, card[1], flush=True)
    assert not page.errors, page.errors
    return bad


async def main(what, out):
    async with async_playwright() as playwright:
        browser = await playwright.chromium.launch(channel='chrome', headless=True, args=['--use-angle=metal'])
        if what == 'screens':
            count, bad = len(SCREENS), await screens(browser, out)
        else:
            page = await opened(await browser.new_context())
            library = await page.evaluate('samples.map(s=>s.items[0].kind)')
            await page.close()
            assert len(library) > 100, len(library)
            kinds = library + [k for k in RETIRED if k not in library]
            if '/' in what:
                part, parts = map(int, what.split('/'))
                kinds = kinds[part - 1::parts]
            else:
                kinds = what.split(',')
            count, bad = len(kinds), await alone(browser, kinds)
        await browser.close()
    assert not bad, bad
    print('PASS', count, 'models draw', what)


if __name__ == '__main__':
    asyncio.run(main(sys.argv[1] if len(sys.argv) > 1 else '1/1', Path(sys.argv[2]) if len(sys.argv) > 2 else None))
