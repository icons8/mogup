"""The chat builds a new model only from a real source. A mocked agent, no API keys or server."""
from pathlib import Path
import base64
import json
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[2]
link = 'https://example.com/glass-124'
glass = {'name': 'Cone 124', 'profile': [[32, 0], [35, 4], [47, 124]], 'base': 7, 'wall': 2.5, 'print': [15, 105],
         'material': 'glass', 'shape': 'cup', 'ref': 'Cone glass 124', 'measured': 'Height 124 mm, top 94 mm',
         'estimated': 'Wall thickness'}
answers, requests = [], []
pdf = (b'%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Count 2/Kids[3 0 R 4 0 R]>>endobj\n'
       b'3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 300]>>endobj\n4 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 300]>>endobj\n'
       b'trailer<</Root 1 0 R>>\n%%EOF')
provider = 'codex'


def serve(route):
    path = route.request.url.split('49172/')[-1]
    if path == 'agent' and route.request.method == 'GET':
        names = {'codex': ('Codex', 'gpt-6.2-sol'), 'openai': ('OpenAI', 'gpt-6.2')}
        name, model = names[provider]
        return route.fulfill(json={'codex': 'ready' if provider == 'codex' else 'signedOut', 'selected': provider, 'providers': [{'id': provider, 'name': name, 'models': [model]}]})
    if path == 'agent':
        requests.append(route.request.post_data_json)
        return route.fulfill(json={'text': json.dumps(answers.pop(0))})
    return route.fulfill(path=root / (path or 'index.html'))


def start(browser, name='codex'):
    global provider
    provider = name
    page = browser.new_page(viewport={'width': 1280, 'height': 720})
    page.set_default_timeout(30000)
    page.route('**/*', serve)
    page.goto('http://127.0.0.1:49172/')
    page.wait_for_function('window.studioStarted && connections[modelIndex]?.provider===' + json.dumps(name))
    return page


def ask(page, text, answer):
    answers.append(answer)
    page.fill('#question', text)
    page.click('#send')
    page.wait_for_function('!thread().some(m=>m.waiting)')


def attach(page, file):
    page.set_input_files('#media', file)
    page.wait_for_function('chatOwner.media?.length===1 && !chatOwner.preparing')


def last(page):
    return page.evaluate('thread().at(-1).text')


with sync_playwright() as p:
    browser = p.chromium.launch(channel='chrome')

    # No source: nothing is built, the reply asks for one of three things and names the closest ready model.
    page = start(browser)
    ask(page, 'Make a glass 124 mm high', {'reply': 'A typical glass', 'draft': glass})
    assert page.evaluate("page!=='editor' && !designs.length && thread().at(-1).needsSource")
    assert 'a product link, a drawing or dieline, or a straight front photo' in last(page)
    assert 'Closest model in the library' in last(page) and page.evaluate('!!kinds[thread().at(-1).create]')
    assert requests[-1]['modelDesign'] is True

    # The next message answers that request. With the dimensions in it the model is built without another button.
    ask(page, 'The top is 94 mm wide', {'reply': 'Thank you', 'draft': {**glass, 'source': 'javascript:void(0)'}})
    page.wait_for_function("page==='editor' && current().kind===designs[0]?.id")
    assert requests[-1]['modelDesign'] is True
    assert page.evaluate("designs.length===1 && designs[0].source===''")
    assert 'Source: the dimensions you gave.' in last(page) and '94 × 124 mm' in last(page)

    # The saved model opens after a reload, even though it has no source.
    page.wait_for_function('!dirty && !writing && !failure')
    page.reload()
    page.wait_for_function('window.studioStarted && designs.length===1')
    assert page.evaluate("products[designs[0].id].profile.at(-1)[1]===124 && samples.some(s=>s.items[0].kind===designs[0].id)")
    page.close()

    # A page that the agent opened: the object, the link and the dimensions stay in the chat of the new frame.
    page = start(browser)
    ask(page, 'Make a glass like ' + link, {'reply': 'Found it', 'draft': {**glass, 'source': link}})
    page.wait_for_function("page==='editor' && current().kind===designs[0]?.id")
    assert page.evaluate('designs[0].source') == link
    for part in ['Cone glass 124', link, '94 × 124 mm', 'Height 124 mm, top 94 mm', 'Wall thickness']:
        assert part in last(page), part
    assert page.locator('#conversation').is_visible()
    assert page.evaluate("[...document.querySelectorAll('.chatMessage a')].some(a=>a.href===" + json.dumps(link) + ')')
    page.close()

    # The agent asks for the data itself: the next message still goes with the model guide.
    page = start(browser)
    ask(page, 'Model a cone glass', {'reply': 'Send a link, a drawing or a front photo.', 'needsSource': True})
    assert page.evaluate("page!=='editor' && !designs.length && thread().at(-1).needsSource")
    page.close()

    # A provider without web search: a link proves nothing, dimensions from the person are enough.
    page = start(browser, 'openai')
    ask(page, 'Model a cone glass', {'reply': 'Here it is', 'draft': {**glass, 'source': link}})
    assert page.evaluate("page!=='editor' && !designs.length && thread().at(-1).needsSource")
    assert 'You have no web search here' in json.dumps(requests[-1])
    ask(page, '94 x 124 mm', {'reply': 'Thank you', 'draft': {**glass, 'source': link}})
    page.wait_for_function("page==='editor' && designs.length===1")
    assert page.evaluate("designs[0].source===''")
    page.close()

    # A PDF drawing reaches the agent as pages. The dimensions come in it, not in the text.
    page = start(browser)
    sheet = page.evaluate("(()=>{const c=document.createElement('canvas');c.width=300;c.height=600;c.getContext('2d').fillRect(90,60,120,480);return c.toDataURL('image/png').split(',')[1]})()")
    attach(page, {'name': 'drawing.pdf', 'mimeType': 'application/pdf', 'buffer': pdf})
    ask(page, 'Build a glass from this drawing', {'reply': 'Read it', 'draft': {**glass, 'source': '', 'given': 'file'}})
    page.wait_for_function("page==='editor' && designs.length===1")
    assert len(requests[-1]['images']) == 2
    assert 'pages 1 to 2 of 2 of the attached PDF' in json.dumps(requests[-1])
    assert 'Source: the file you attached.' in last(page)
    page.close()

    # A front photo first and its dimension in the next message: the agent sees the photo again.
    page = start(browser)
    attach(page, {'name': 'front.png', 'mimeType': 'image/png', 'buffer': base64.b64decode(sheet)})
    ask(page, 'Model this glass', {'reply': 'How high is it?', 'needsSource': True})
    ask(page, 'It is 124 mm high', {'reply': 'Thank you', 'draft': {**glass, 'source': '', 'given': 'file'}})
    page.wait_for_function("page==='editor' && designs.length===1")
    assert len(requests[-1]['images']) == 1 and requests[-1]['images'] == requests[-2]['images']
    page.close()

    # The plan that acts at once goes through the same check.
    page = start(browser)
    plan = {'execute': True, 'draft': glass, 'reply': 'Building'}
    ask(page, 'Make a glass 124 mm high', plan)
    assert page.evaluate("page!=='editor' && !designs.length && thread().at(-1).needsSource")
    ask(page, 'The top is 94 mm wide', plan)
    page.wait_for_function("page==='editor' && designs.length===1")
    assert 'Source: the dimensions you gave.' in last(page)
    browser.close()
print('PASS model source')
