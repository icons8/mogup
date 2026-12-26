"""The settings window without an agent and with one. Local files and made-up providers only."""
import json, os
from pathlib import Path
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[2]
types = {'.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml'}
cli = [{'id': 'claude', 'name': 'Claude Code', 'models': ['opus']}]
state = {'codex': 'unavailable', 'accounts': {'gpt': 'missing', 'claude': 'missing'}, 'providers': [], 'profiles': [], 'version': '1.0.0'}
ready = {'gpt': {'id': 'codex', 'name': 'ChatGPT', 'models': ['gpt-6.3-astra'], 'imageGeneration': True},
         'claude': {'id': 'claude', 'name': 'Claude Code', 'models': ['opus'], 'session': True, 'textOnly': True}}
answer, sent, canceled = {'install': None, 'login': None}, [], []


def serve(route):
    path = route.request.url.split('28174/')[-1].split('?')[0]
    if path == 'agent':
        if route.request.method == 'POST':
            return route.fulfill(status=401, json={'error': 'Claude Code is not signed in.'})
        return route.fulfill(json=state)
    if path.startswith('updates'):
        return route.fulfill(json={'status': 'current'})
    if path in ('install/cancel', 'login/cancel'):
        canceled.append((path, route.request.post_data_json['service']))
        return route.fulfill(json=state)
    if path in answer:
        service = route.request.post_data_json['service']
        if answer[path] is None:
            return  # The installation goes on, or the person is still signing in.
        if answer[path] != 'ok':
            return route.fulfill(status=502, json={'error': answer[path]})
        state['accounts'][service] = 'signedOut' if path == 'install' else 'off'
        if path == 'login':
            state['providers'] = [ready[service]]
        return route.fulfill(json={**state, **({'selected': ready[service]['id']} if path == 'login' else {})})
    if path == 'connections':
        data = route.request.post_data_json
        sent.append(data)
        if data.get('token') == 'wrong':
            return route.fulfill(status=400, json={'error': 'The key does not fit.'})
        name = data.get('profile') or ('Google API' if 'google' in data.get('url', '') else 'api.example.com')
        state['providers'] = [] if data.get('remove') else [{'id': name, 'name': name, 'models': ['opus'], 'session': True, 'textOnly': True}]
        return route.fulfill(json={**state, **({'selected': name} if state['providers'] else {})})
    file = root / (path or 'index.html')
    if not file.is_file():
        return route.fulfill(status=404)
    route.fulfill(path=file, content_type=types.get(file.suffix))


def run(page):
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.set_default_timeout(60000)
    page.route('**/*', serve)
    page.add_init_script("window.mogupDot={status:async()=>({ok:true,value:{paired:false}})}")  # The private build.
    page.goto('http://127.0.0.1:28174/')
    page.wait_for_function("window.studioStarted && services.version")
    ev, shown = page.evaluate, page.locator('#action')

    # Without an agent there is one way out, not a column of gray lists.
    ev('settings()')
    assert page.locator('#preferences select').count() == 1 and not page.locator('#preferences select:disabled').count()
    page.click('.connectFirst button')
    field, tile = page.locator('#serviceField'), lambda name: page.locator(f'[data-service={name}]')
    assert page.locator('[data-service]').all_inner_texts() == ['GPT', 'Claude', 'Gemini', 'Other']

    # GPT is offered first. One service is open at a time; its button closes it again. Dot is a part of ChatGPT.
    assert tile('gpt').get_attribute('aria-expanded') == 'true'
    assert field.locator('[data-dot]').is_visible()
    tile('gemini').click()
    assert page.locator('[data-service][aria-expanded=true]').count() == 1 and not field.locator('[data-dot]').is_visible()
    tile('gemini').click()
    assert not field.is_visible()

    # GPT and Claude Code take the same way: Install, Sign in, Ready. One next step and one main button at a time.
    said = "text=>document.querySelector('#serviceField [role=alert]').textContent===text"
    step = lambda: field.locator('[aria-current=step]').inner_text().split()[-1]
    for name, program, sign_in, waiting in (('gpt', 'Codex', 'Sign in', 'Finish in the browser'), ('claude', 'Claude Code', 'Open Claude Code', 'Waiting for you')):
        state.update(providers=[], accounts={'gpt': 'missing', 'claude': 'missing'})
        ev("([c,s])=>{loadModels(c);openService=s;settings('connections')}", [state, name])
        # The server cannot install it: the button is a link to the guide.
        assert field.locator('a.primary').inner_text() == 'Install' and not field.locator('[data-install]').count()
        state['installers'] = ['gpt', 'claude']
        ev("c=>{loadModels(c);repaintConnections()}", state)
        assert step() == 'Install' and program in field.inner_text() and field.locator('.primary').count() == 1
        for path, button, wait in (('install', '[data-install]', 'Installing'), ('login', '[data-sign-in]', waiting)):
            answer[path] = None
            page.click(button)
            assert wait in field.inner_text() and not field.locator('.primary').count(), field.inner_text()
            page.click('[data-cancel-wait]')
            page.wait_for_selector(button)
            page.wait_for_function('()=>!pending')
            assert canceled[-1] == (path + '/cancel', name)
            answer[path] = 'It did not work out.'
            page.click(button)
            page.wait_for_function(said, arg=answer[path])
            answer[path] = 'ok'
            page.click(button)
            if path == 'install':
                page.wait_for_selector('[data-sign-in]')
                assert step() == 'in' and page.locator('[data-sign-in]').inner_text() == sign_in
        # Ready: the window is closed and the cursor is in the chat.
        page.wait_for_function("!dlg.open && document.activeElement?.id==='question'")
        assert ev("connections[modelIndex].provider") == ready[name]['id']
        assert page.locator('#modelName').inner_text() == {'gpt': 'Astra 6.3', 'claude': 'Opus'}[name]
        state.pop('installers')

    # A check that takes long is shown as one, not as an error, and the result comes by itself, also with the window closed.
    for name in ('gpt', 'claude'):
        known = {**state, 'providers': [], 'accounts': {'gpt': 'missing', 'claude': 'missing'}}
        state.update(providers=[], accounts={**known['accounts'], name: 'checking'}, checking=True)
        ev("([c,s])=>{loadModels(c);openService=s;settings('connections')}", [state, name])
        assert 'Checking' in field.inner_text() and field.locator('[data-busy]').count() == 1 and not field.locator('button:not([data-dot])').count()
        shots = os.environ.get('MOGUP_SHOTS')
        if shots:
            page.locator('#action').screenshot(path=f'{shots}/checking-{name}.png')
        state.pop('checking')
        state['accounts'][name] = 'signedOut'
        field.locator('[data-sign-in]').wait_for()
    state.update(accounts={'gpt': 'checking', 'claude': 'missing'}, checking=True)
    # The person chose GPT the last time and has just opened the editor.
    before = ev("localStorage.getItem('mogup-model')")
    ev("c=>{localStorage.setItem('mogup-model',JSON.stringify({provider:'codex',model:'gpt-6.3-astra',effort}));modelIndex=0;loadModels(c);dlg.close();setDraft('a red mug')}", state)
    state.pop('checking')
    state.update(providers=[ready['gpt']], accounts={'claude': 'missing'})
    page.wait_for_function("connections[modelIndex].provider==='codex'")
    assert ev("$('#question').value") == 'a red mug' and not ev('dlg.open')
    state.update(providers=[ready['claude']], accounts={'gpt': 'missing'})
    ev("([c,saved])=>{localStorage.setItem('mogup-model',saved);setDraft('');loadModels(c)}", [state, before])

    # A sign-in that takes long can be opened again.
    ev("()=>{openService='claude';services.providers=[];services.accounts.claude='signedOut';pending={id:'claude',kind:'signIn',late:true,stop:new AbortController()};settings('connections')}")
    assert 'Still waiting' in field.inner_text() and field.locator('[data-sign-in]').inner_text() == 'Open again'
    ev("c=>{pending=null;loadModels(c);settings('connections')}", state)

    # Connected: what it can do, and how to let it go.
    state['profiles'] = cli
    assert 'no images' in field.inner_text() and 'GPT or Gemini' in field.inner_text() and tile('claude').locator('i').is_visible()
    assert not field.locator('input').count()
    ev("settings('models')")
    assert 'Connect ChatGPT' in shown.inner_text()
    ev("settings('connections')")
    page.click('[data-disconnect=claude]')
    page.wait_for_selector('[data-cli=claude]')
    assert not tile('claude').locator('i').count()
    page.click('[data-cli=claude]')
    page.wait_for_selector('[data-disconnect=claude]')

    # The sign-in ended during a request: the button under the message leads back, and the request is not lost.
    ev("()=>{dlg.close();setDraft('a red mug on a table')}")
    page.wait_for_function("$('#question').value!==''")
    ev('()=>{askAgent()}')
    again = page.locator('#messages button', has_text='Sign in to Claude Code again')
    again.wait_for()
    assert ev("$('#question').value") == 'a red mug on a table'
    state.update(providers=[], accounts={'gpt': 'missing', 'claude': 'signedOut'})
    again.click()
    field.locator('[data-sign-in]').wait_for()
    # Claude Code stays chosen. A new message opens the same step and stays in the field.
    ev("()=>{dlg.close();openService='gpt';askAgent()}")
    field.locator('[data-sign-in]').wait_for()
    assert ev("connections[modelIndex].provider") == 'claude' and ev("$('#question').value") == 'a red mug on a table'
    page.click('[data-sign-in]')
    page.wait_for_function('()=>!dlg.open')
    assert not again.count() and ev("connections[modelIndex].name") == 'Claude Code' and not ev('connections[modelIndex].signIn')
    ev("()=>{setDraft('');settings('connections')}")

    # Gemini is one key and a link to get it. The window says where a key is kept, as the server does.
    tile('gemini').click()
    assert field.locator('input').count() == 1 and field.locator('a').inner_text() == 'Get a key'
    assert not field.locator('[data-sign-in]').count() and 'in memory' in field.inner_text()
    ev("c=>{loadModels(c);repaintConnections()}", {**state, 'keyStorage': 'system'})
    assert 'password storage' in field.inner_text()
    # A refused key stays typed, with the reason next to it.
    page.fill('#apiForm [name=token]', 'wrong')
    page.click('#apiForm [type=submit]')
    page.wait_for_function(said, arg='The key does not fit.')
    assert page.input_value('#apiForm [name=token]') == 'wrong'
    assert page.locator('#apiForm [type=submit]').inner_text() == 'Connect'
    page.fill('#apiForm [name=token]', 'right')
    page.keyboard.press('Enter')
    page.wait_for_selector('#serviceField [data-disconnect]')
    assert sent[-1]['token'] == 'right' and 'googleapis' in sent[-1]['url'] and tile('gemini').locator('i').is_visible()
    assert not field.locator('input').count() and not tile('other').locator('i').count()

    # Other keys: two known services and any other address, which goes out as typed.
    tile('other').click()
    assert page.locator('[data-key]').all_inner_texts() == ['OpenAI', 'Anthropic', 'Another']
    page.click('[data-key=another]')
    page.fill('#apiForm [name=url]', 'https://api.example.com/v1')
    page.fill('#apiForm [name=models]', 'one')
    page.click('#apiForm [type=submit]')
    page.wait_for_selector('[data-disconnect="api.example.com"]')
    assert sent[-1] == {'url': 'https://api.example.com/v1', 'models': 'one', 'token': ''}

    # With ChatGPT every choice is there and is remembered.
    state.update(codex='ready', providers=[{'id': 'codex', 'name': 'ChatGPT', 'models': ['gpt-6.3-astra', 'gpt-6-luna']}])
    ev('c=>loadModels(c)', state)
    ev("settings('models')")
    assert page.locator('#preferences select').evaluate_all('l=>l.map(s=>s.dataset.role)') == ['scene', 'design', 'writer', 'sender', 'brand']
    page.select_option('[data-role=sender]', 'gpt-6.3-astra')
    assert ev("roleModel('sender')") == 'gpt-6.3-astra'
    ev("settings('updates')")
    page.wait_for_function("document.querySelector('#updateResult').textContent.includes('latest')")
    page.click('#checkModels')
    page.wait_for_function("document.querySelector('#modelsResult').textContent.startsWith('You have all')")

    # Preview quality is picked with a click or with the arrows.
    ev("settings('render')")
    page.click('.qualityTiles label:nth-child(2)')
    assert ev('viewQuality') == 'eco'
    page.keyboard.press('ArrowRight')
    assert ev('viewQuality') == 'balanced'
    page.click('.qualityTiles label:first-child')

    # Nothing sticks out of a narrow window, in either theme.
    page.set_viewport_size({'width': 420, 'height': 800})
    for theme in ('light', 'dark'):
        ev('t=>{document.documentElement.dataset.theme=t}', theme)
        for tab in ('models', 'connections', 'render', 'updates'):
            for service in (('', 'gpt', 'claude', 'gemini', 'other') if tab == 'connections' else ('',)):
                ev('([t,s])=>{openService=s;settings(t)}', [tab, service])
                assert ev("[...document.querySelectorAll('#action, #serviceField')].every(e=>e.scrollWidth<=e.clientWidth)"), (theme, tab, service)
    assert not errors, errors


if __name__ == '__main__':
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(channel='chrome')
        run(browser.new_page(viewport={'width': 1280, 'height': 800}))
        browser.close()
        print('PASS · settings without an agent, with a subscription, a key and ChatGPT, narrow window')
