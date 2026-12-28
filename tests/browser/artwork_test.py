"""Exercise the artwork tool with an isolated browser and a fake image response."""
from pathlib import Path
from playwright.sync_api import sync_playwright
from flow_test import artwork

root = Path(__file__).resolve().parents[2]
errors = []
requests = []
with sync_playwright() as p:
    browser = p.chromium.launch(channel='chrome')
    page = browser.new_page(viewport={'width':1280,'height':735})
    def serve(route):
        url=route.request.url
        if url == 'http://127.0.0.1:49173/agent':
            return route.fulfill(json={'providers':[{'id':'codex','name':'Codex','models':['gpt-6-luna'],'levels':{'gpt-6-luna':['low']}}]})
        if url == 'http://127.0.0.1:49173/artwork':
            requests.append(route.request.post_data_json)
            return route.fulfill(body=artwork('art.png','#279')['buffer'],content_type='image/png')
        path=url.removeprefix('http://127.0.0.1:49173/') or 'index.html'
        if route.request.method != 'GET' or not (root/path).is_file():
            errors.append(url)
            return route.abort()
        return route.fulfill(path=root/path)
    page.route('**/*',serve)
    page.on('pageerror',lambda e: errors.append(str(e)))
    page.goto('http://127.0.0.1:49173/')
    page.wait_for_function('window.studioStarted')
    page.evaluate("beginProject(startScene('cup')); printAction('layers')")
    page.locator('.artworkOpen').first.click()
    assert page.locator('#artwork canvas').is_visible()
    before=page.evaluate('artworkDraft.canvas.toDataURL()')
    page.click('#artVariant')
    assert before != page.evaluate('artworkDraft.canvas.toDataURL()')
    page.click('#artUse')
    page.click('[data-import=print]')
    assert page.evaluate('!!current().print1')
    page.evaluate("adding=true; panel='material'; inspector()")
    page.locator('.artworkOpen').first.click()
    page.select_option('#artPreset','abstract')
    page.fill('#artIdea','Flowers')
    before=page.evaluate('artworkDraft.canvas.toDataURL()')
    page.click('#artAI')
    # A failure leaves its reason in the status; success clears it and shows the new picture.
    page.wait_for_function("!artworkDraft.busy && artworkDraft.status===''")
    assert before != page.evaluate('artworkDraft.canvas.toDataURL()')
    assert requests[0]['idea']=='Flowers' and requests[0]['preset']=='abstract'
    page.click('#artUse')
    page.click('[data-import=print]')
    assert page.evaluate('!!current().print1')
    # A device exposes the tool and routes the result to its screen.
    page.evaluate("beginProject(startScene('phone18Pro')); printAction('layers')")
    page.locator('.artworkOpen').first.click()
    assert page.input_value('#artIdea') == 'Flowers'
    page.click('#artUse')
    page.click('[data-import=screen]')
    assert page.evaluate('!!pageImage(current())')
    # Reopening the dialog while a request is in flight refreshes the new view.
    page.evaluate('''() => { window.artFetch=window.fetch; window.fetch=(url,...args)=>url==='/artwork' ? new Promise(resolve=>window.finishArt=()=>artFetch(url,...args).then(resolve)) : artFetch(url,...args) }''')
    page.evaluate("adding=true; panel='material'; inspector()")
    page.locator('.artworkOpen').first.click()
    page.click('#artAI')
    page.wait_for_function('artworkDraft.busy')
    page.evaluate("dlg.close(); beginProject(startScene('cup')); adding=true; panel='material'; inspector()")
    page.locator('.artworkOpen').first.click()
    assert page.locator('#artAI').is_disabled()
    page.evaluate('() => { finishArt() }')
    page.wait_for_function("!artworkDraft.busy && document.querySelector('#artStatus').textContent===''")
    assert page.locator('#artAI').is_enabled()
    page.evaluate("connections=[local]; document.documentElement.dataset.theme='light'; openArtwork()")
    assert page.locator('#artVariant').is_enabled()
    assert 'Connect ChatGPT' in page.locator('#artHint').inner_text()
    assert page.locator('#artwork canvas').is_visible()
    page.set_viewport_size({'width':1280,'height':627})
    rect=page.locator('#artUse').bounding_box()
    assert rect['y'] >= 0 and rect['y']+rect['height'] <= 627, rect
    assert not errors, errors
    browser.close()
