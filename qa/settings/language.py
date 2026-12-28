"""The interface language: the whole way of a translation and everything that can break it. Local files and a made-up agent only."""
import json, re
from pathlib import Path
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[2]
types = {'.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml'}
words = {'Settings': 'Einstellungen', 'Language': 'Sprache', 'General': 'Allgemein', 'Neutral fill': 'Neutrale Aufhellung',
         '{count} new texts after the update': {'one': '{count} neuer Text', 'other': '{count} neue Texte'}}
codex = {'id': 'codex', 'name': 'ChatGPT', 'models': ['gpt-6.3-astra'], 'imageGeneration': True}
state = {'codex': 'signedOut', 'accounts': {'gpt': 'signedOut', 'claude': 'missing'}, 'providers': [], 'profiles': [], 'version': '1.0.0'}
agent = {'reply': 'good', 'wait': 0}
asked = []
# The folder of languages, {code: text}. None: a page without the desktop app.
disk = {'own': None, 'opened': 0}


def translate(prompt):
    forms = re.search(r'exactly these forms: ([a-z, ]+)\.', prompt)[1].split(', ')
    reply = {}
    for lines in json.loads(prompt.split('\n\n')[-1]).values():
        for number, line in lines.items():
            word = words.get(line if isinstance(line, str) else line['other'])
            reply[number] = word or line if isinstance(line, str) else word or {form: line['other'] for form in forms}
    return json.dumps(reply)


def serve(page, route):
    path = route.request.url.split('28175/')[-1].split('?')[0]
    if path == 'agent' and route.request.method == 'POST':
        body = route.request.post_data_json
        if not body.get('translation'):
            return route.fulfill(json={'text': 'OK'})
        asked.append(body)
        if agent['reply'] == 'offline':
            return route.abort()
        if agent['reply'] == 'limit':
            return route.fulfill(status=429, json={'error': 'Limit', 'until': '3pm'})
        if agent['wait']:
            page.wait_for_timeout(agent['wait'])
        try:
            return route.fulfill(json={'text': 'Sorry' if agent['reply'] == 'garbage' else translate(body['messages'][-1]['content'])})
        except Exception as error:
            if 'closed' not in str(error) and 'handled' not in str(error):
                raise
            return  # Stopped by the person: nobody waits for this part.
    if path == 'login':
        state.update(codex='ready', providers=[codex], accounts={**state['accounts'], 'gpt': 'off'})
        return route.fulfill(json={**state, 'selected': 'codex'})
    if path == 'agent':
        return route.fulfill(json=state)
    if path.startswith('languages') and disk['own'] is not None:
        method, code = route.request.method, path[10:-5]
        if not code and method == 'GET':
            return route.fulfill(json={'own': list(disk['own']), 'shipped': [], 'skipped': []})
        if not code:
            disk['opened'] += 1
        elif method == 'GET':
            return route.fulfill(body=disk['own'][code], content_type='application/json')
        elif method == 'POST':
            disk['own'][code] = route.request.post_data
        else:
            del disk['own'][code]
        return route.fulfill(json={})
    if path.startswith('updates'):
        return route.fulfill(json={'status': 'current'})
    file = root / (path or 'index.html')
    if not file.is_file():
        return route.fulfill(status=404)
    route.fulfill(path=file, content_type=types.get(file.suffix))


def run(page):
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.set_default_timeout(20000)
    page.route('**/*', lambda route: serve(page, route))
    ev, panel = page.evaluate, page.locator('#languagePanel')

    def start():
        page.goto('http://127.0.0.1:28175/')
        page.wait_for_function('window.studioStarted && services.version')

    def field(text):
        ev("dlg.open && dlg.close(); settings('updates')")
        page.select_option('#interfaceLanguage', '+')
        page.fill('#languageForm input', text)

    def go_on(kind=None):
        page.click('[data-language=continue]')
        if kind:
            page.wait_for_function('kind => translationProblem?.kind === kind', arg=kind)
            return panel.inner_text()

    saved = lambda: ev("Object.keys(readTranslation('de')?.strings || {}).length")
    start()

    # Without an agent the button leads to Connections, and the connection leads back to the same word.
    field('German')
    page.click('#languageForm .primary')
    assert page.inner_text('.connectLanguage') == 'Connect an agent to translate Mogup to German'
    page.click('#serviceField .primary')
    page.wait_for_selector('#languageForm')
    assert page.input_value('#languageForm input') == 'German'
    assert ev('translating') is None and not asked, 'the translation started by itself'

    # A word that is no language, and a language with two scripts.
    page.fill('#languageForm input', 'Germn')
    page.click('#languageForm .primary')
    assert 'Germn' in panel.inner_text()
    page.fill('#languageForm input', 'Chinese')
    page.click('#languageForm .primary')
    assert page.locator('.languageChoices button').count() == 2

    # A double click starts one translation and does not stop it. The connection breaks after the first parts.
    agent['wait'] = 300
    page.fill('#languageForm input', 'Deutsch')
    page.dblclick('#languageForm .primary')
    page.wait_for_function('translating?.count > 0')
    assert 'Translating to German' in panel.inner_text()
    agent['reply'] = 'offline'
    page.wait_for_function("translationProblem?.kind === 'connection'")
    assert 'No connection' in panel.inner_text()
    parts = saved()
    assert parts > 0 and ev('language') == 'en'

    # After a restart it stands at the same place and waits for the button.
    start()
    ev("settings('updates')")
    assert ev('translating') is None and f'German stopped at {parts} of' in panel.inner_text()

    # The limit, a useless reply and a full disk keep what is there.
    agent.update(reply='limit', wait=0)
    assert 'reached its limit until 3' in go_on('limit')
    ev('dlg.close()')
    agent['reply'] = 'garbage'
    ev("settings('updates')")
    assert 'did not answer' in go_on('silent')
    agent['reply'] = 'good'
    ev("""() => {
      window.setItem = Storage.prototype.setItem
      Storage.prototype.setItem = function(key, value) {
        if (key.startsWith('mogup-translation')) throw new DOMException('', 'QuotaExceededError')
        return setItem.call(this, key, value)
      }
    }""")
    assert 'disk is full' in go_on('disk')
    ev('() => { Storage.prototype.setItem = setItem }')
    assert saved() == parts

    # The window is closed: the work goes on, and the language does not change under the hands.
    agent['wait'] = 100
    go_on()
    page.wait_for_function('translating')
    ev('dlg.close()')
    assert page.locator('.settingsEntry .entryProgress').count()
    page.wait_for_function('!translating', timeout=60000)
    assert ev('language') == 'en'
    page.click('#toast button')
    assert ev("language === 'de' && tr('settings.settings')") == 'Einstellungen'
    start()
    assert ev('language') == 'de'
    assert 'Neutrale Aufhellung' in ev('mapTiles(cur.s)'), 'the light list keeps an English name'

    # An update of Mogup brings three new lines: only they are sent, the old ones stay.
    ev("""() => {
      const saved = readTranslation('de')
      for (const id of Object.keys(saved.strings).slice(0, 3)) delete saved.strings[id]
      saved.strings['m:settings.settings'][1] = 'Optionen'
      localStorage.setItem(translationPrefix + 'de', translationText(saved))
    }""")
    start()
    ev("settings('updates')")
    assert '3 neue Texte' in panel.inner_text()
    asked.clear()
    go_on()
    page.wait_for_function("!translating && !translationState('de').fresh.length")
    assert len(asked) == 1 and len(json.loads(asked[0]['messages'][-1]['content'].split('\n\n')[-1])) <= 3
    assert ev("readTranslation('de').strings['m:settings.settings'][1]") == 'Optionen'

    # Deleting gives English, Undo gives the language back.
    page.click('[data-language=delete]')
    page.wait_for_function("language === 'en' && !readTranslation('de')")
    page.click('[data-language=undelete]')
    page.wait_for_function("language === 'de' && !!readTranslation('de')")
    assert not page.locator('[data-language=folder]').count(), 'a page without the desktop app has no folder'

    # The desktop app: the translation moves to the folder, one file for a language.
    disk['own'] = {}
    start()
    page.wait_for_function("!localStorage.getItem('mogup-translation:de')")
    ready = disk['own']['de']
    assert ev("language === 'de' && tr('settings.settings')") == 'Optionen'
    ev("settings('updates')")
    page.click('[data-language=folder]')
    page.wait_for_function("!languageNotice")
    assert disk['opened'] == 1

    # A ready file is dropped into the folder: the language is in the list when the person comes back, and works.
    lines = ['{', '  "messages": {', '    "settings.settings": "Ajustes",', '    "settings.interfaceLanguage": "Idioma"', '  }', '}']
    disk['own']['es'] = '\n'.join(lines)
    ev("dispatchEvent(new Event('focus'))")
    page.select_option('#interfaceLanguage', 'es')
    page.wait_for_function("language === 'es' && tr('settings.settings') === 'Ajustes'")
    assert page.locator('[data-language=send]').count() == 1

    # A mistake is named with its line, and the rest works. Corrected, it is on the screen at once.
    disk['own']['es'] = '\n'.join(lines).replace('Ajustes",', 'Ajustes"')
    ev("dispatchEvent(new Event('focus'))")
    page.wait_for_selector('#languagePanel .languageCard:has-text("Line 3: check the quotes and commas")')
    assert ev("tr('settings.settings')") == 'Ajustes' and not page.locator('[data-language=send]').count()
    disk['own']['es'] = '\n'.join(lines).replace('Ajustes', 'Opciones')
    ev("dispatchEvent(new Event('focus'))")
    page.wait_for_function("tr('settings.settings') === 'Opciones'")

    # The form of GitHub opens once, with the file in the clipboard. Nothing is sent from here.
    with page.context.expect_page() as opened:
        page.click('[data-language=send]')
    assert opened.value.url == 'https://github.com/icons8/mogup/new/main?filename=i18n%2Fes.json'
    opened.value.close()
    assert json.loads(ev('navigator.clipboard.readText()'))['messages'] == {'settings.settings': 'Opciones', 'settings.interfaceLanguage': 'Idioma'}
    assert 'i18n/es.json' in panel.inner_text()

    # A mistake made after that is not hidden behind the words about the copy.
    good = disk['own']['es']
    disk['own']['es'] = good.replace('Opciones",', 'Opciones"')
    ev("dispatchEvent(new Event('focus'))")
    page.wait_for_selector('#languagePanel .languageCard:has-text("Line 3: check the quotes and commas")')
    disk['own']['es'] = good
    ev("dispatchEvent(new Event('focus'))")
    page.wait_for_selector('[data-language=send]')

    # Deleting takes away the file, Undo writes it back.
    page.click('[data-language=delete]')
    page.wait_for_function("language === 'en'")
    assert list(disk['own']) == ['de']
    page.click('[data-language=undelete]')
    page.wait_for_function("language === 'es'")
    assert 'Opciones' in disk['own']['es'] and disk['own']['de'] == ready
    assert not errors, errors


if __name__ == '__main__':
    with sync_playwright() as p:
        browser = p.chromium.launch(channel='chrome', headless=True)
        context = browser.new_context(viewport={'width': 1280, 'height': 800}, permissions=['clipboard-read', 'clipboard-write'])
        context.route('https://github.com/**', lambda route: route.fulfill(body='', content_type='text/html'))
        run(context.new_page())
        browser.close()
    print('Interface language: all checks passed')
