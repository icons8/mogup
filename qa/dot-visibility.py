"""Dot is on screen only in a build with the private channel. The Dot API of the preload stands for that build."""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
shots = os.environ.get('MOGUP_QA_SHOTS')
types = {'.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml'}
gpt = {'id': 'codex', 'name': 'ChatGPT', 'models': ['gpt-6.3-astra', 'gpt-6-luna'], 'imageGeneration': True}
config = {'codex': 'ready', 'accounts': {'gpt': 'connected', 'claude': 'missing'}, 'providers': [gpt], 'profiles': [], 'version': '1.0.0'}
# Everything a person can see, hear from a screen reader or read in a tooltip or an empty field.
named = r"""()=>[...document.body.querySelectorAll('*')].filter(e=>!['SCRIPT','STYLE'].includes(e.tagName)).flatMap(e=>
  [...[...e.childNodes].filter(n=>n.nodeType===3).map(n=>n.data),...['title','aria-label','placeholder','alt','value'].map(a=>e.getAttribute(a)||'')])
  .filter(s=>/\bDot\b/.test(s))"""


def serve(route, state):
    path = route.request.url.split('49175/')[-1].split('?')[0]
    if path == 'agent':
        return route.fulfill(json=state)
    if path.startswith('updates'):
        return route.fulfill(json={'status': 'current'})
    file = root / (path or 'index.html')
    if not file.is_file():
        return route.fulfill(status=404)
    route.fulfill(path=file, content_type=types.get(file.suffix))


def run(browser, private, state=config):
    context = browser.new_context(viewport={'width': 1280, 'height': 800})
    page, errors = context.new_page(), []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.set_default_timeout(60000)
    page.route('**/*', lambda route: serve(route, state))
    page.add_init_script("localStorage.setItem('mogup-model',JSON.stringify({provider:'dot',model:'Dot',effort:'high'}))")
    if private:
        page.add_init_script("window.mogupDot={status:async()=>({ok:true,value:{paired:false}})}")
    page.goto('http://127.0.0.1:49175/')
    page.wait_for_function('window.studioStarted && services.version')
    ev, seen = page.evaluate, []
    name = 'private' if private else 'public' if state['providers'] else 'public-no-agent'

    def look(place):
        if ev(named):
            seen.append(place)

    # The saved choice of Dot: kept in the private build, the usual model in the others. The chat works in both.
    model = page.inner_text('#models').strip()
    assert model == ('Dot' if private else 'Astra 6.3' if state['providers'] else 'No AI'), model
    look('chat')
    page.click('#models')
    if page.is_visible('#currentChatModel'):
        page.click('#currentChatModel')
    options = [text.strip() for text in page.locator('#modelOptions button').all_inner_texts()]
    assert ('Dot' in options) == private and options[0] == 'No AI', options
    look('model list')
    if shots:
        page.screenshot(path=f'{shots}/{name}-models.png')
    page.keyboard.press('Escape')
    ev("()=>{modelMenu(false);conversation(true)}")
    look('open chat')
    for tab in ('general', 'models', 'render', 'updates', 'connections'):
        for service in ('', 'gpt', 'claude', 'gemini', 'other') if tab == 'connections' else ('',):
            ev('([t,s])=>{openService=s;settings(t)}', [tab, service])
            look(f'{tab} {service}')
            assert page.locator('[data-dot]:visible').count() == (1 if private and service == 'gpt' else 0), service
            if shots and service == 'gpt':
                page.wait_for_timeout(300)
                page.screenshot(path=f'{shots}/{name}-gpt.png')
    ev('dlg.close()')
    ev("beginProject(startScene('can'))")
    page.wait_for_function("page==='editor'")
    ev("chooseModel(0)")
    page.fill('#question', 'What can you do?')
    page.press('#question', 'Enter')
    page.wait_for_function('thread().length>1 && !thread().at(-1).waiting')
    look('answer')
    if private:
        assert {'model list', 'connections gpt'} <= set(seen), seen
    else:
        assert not seen, seen
    assert not errors, errors
    context.close()


if __name__ == '__main__':
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(channel='chrome')
        run(browser, False)
        run(browser, False, {**config, 'codex': 'unavailable', 'accounts': {'gpt': 'missing', 'claude': 'missing'}, 'providers': []})
        run(browser, True)
        browser.close()
        print('PASS · Dot only in the private build, a saved choice of Dot does not break the chat')
