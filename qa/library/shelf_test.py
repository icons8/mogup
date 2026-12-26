"""One card that fails to draw does not stop the others. Isolated Chromium, no services, no user profile.
Usage: python3 qa/library/shelf_test.py
"""
from pathlib import Path
from playwright.sync_api import sync_playwright
def check(name, value):
    assert value, name
    print('PASS', name, flush=True)
with sync_playwright() as pw:
    browser = pw.chromium.launch(channel='chrome')
    page = browser.new_page(viewport={'width': 1440, 'height': 1000}, offline=True)
    page.set_default_timeout(60000)
    page.goto((Path(__file__).resolve().parents[2] / 'index.html').as_uri())
    page.wait_for_function('window.studioStarted')
    # The first card fails once, the second one always. Home is the page of this test.
    waiting = page.evaluate("""() => {
      const draw = thumb, [once, always] = featured.map(f => f.s)
      window.tries = { once: 0, always: 0 }
      thumb = (scene, large) => {
        if (scene === once && !tries.once++) throw Error('first try')
        if (scene === always && ++tries.always) throw Error('every try')
        return draw(scene, large)
      }
      for (const { s } of featured) thumbnails.delete(s)
      page = 'projects'; landing = true; redraw()
      const image = document.querySelector('.homeCollection img')
      return [image.hasAttribute('src'), getComputedStyle(image).animationName]
    }""")
    check('a waiting card shows that it loads', waiting == [False, 'previewShimmer'])
    page.wait_for_function("tries.always === 2 && !document.querySelector('.homeCases img[data-preview]:not([src])')")
    drawn = page.locator('.homeCases .product img').evaluate_all('all => all.map(i => i.hasAttribute("src"))')
    check('only the broken card is left without a picture', len(drawn) == 15 and drawn == [True, False] + [True] * 13)
    check('the card that failed once was drawn again', page.evaluate('tries.once') == 2)
    check('the broken card no longer looks like loading',
          page.locator('.homeCollection img').nth(1).evaluate('i => getComputedStyle(i).animationName') == 'none')
    browser.close()
