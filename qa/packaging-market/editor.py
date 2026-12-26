"""Exercise the real packaging inspector on a temporary browser profile, without providers."""
import json, os, sys, threading
from pathlib import Path
from functools import partial
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[2]
out = Path(sys.argv[1]); out.mkdir(parents=True, exist_ok=True)
modern = ['neutral', 'eu', 'us', 'intl']
class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args): pass
class Server(ThreadingHTTPServer):
    request_queue_size = 128
server = Server(('127.0.0.1', 0), partial(Quiet, directory=str(root)))
threading.Thread(target=server.serve_forever, daemon=True).start()
origin = f'http://127.0.0.1:{server.server_port}/'
report = {}
try:
    with sync_playwright() as pw:
        options = {'executable_path': os.environ['BROWSER']} if os.getenv('BROWSER') else {'channel': 'chrome'}
        browser = pw.chromium.launch(**options, headless=True, args=['--disable-background-networking','--enable-unsafe-swiftshader'])
        page = browser.new_page(viewport={'width':1360,'height':860})
        page.route('**/*', lambda r: r.continue_() if r.request.url.startswith((origin,'data:','blob:')) else r.abort())
        errors = []; page.on('pageerror',lambda e: errors.append(str(e)))
        ev = page.evaluate
        def start():
            page.goto(origin,wait_until='domcontentloaded'); assert ev('window.studioStarted'); page.wait_for_function('!!db',timeout=120000)
        def show_artwork():
            group=page.locator('.sceneGroup[data-group="artwork"]')
            if group.get_attribute('open') is None: group.locator('summary').click()
        def click(action):
            if action=='backLabelToggle': show_artwork()
            page.locator(f'[data-do="{action}"]:visible').first.click()
        def inspect():
            ev("()=>{panel='material';selected='object';redraw()}");show_artwork()
        def back():
            return ev('()=>structuredClone(current().backLabel)')
        def chosen():
            return page.locator('#backLabelMarket').input_value()
        def listed():
            return page.locator('#backLabelMarket option').evaluate_all('(opts)=>opts.map(o=>({value:o.value,name:o.textContent}))')
        def values():
            return [x['value'] for x in listed()]
        def saved():
            ev('()=>{markDirty();saveStudio()}')
            page.wait_for_function('!dirty&&!writing&&!failure',timeout=30000)
        def reopen():
            page.reload(wait_until='domcontentloaded');assert ev('window.studioStarted');page.wait_for_function('!!db',timeout=120000)
            ev('()=>{project=projects.at(-1);selectFrame(project.frames[0]);draw()}');inspect()
        def fixture(name, old=None):
            ev("""([name,old])=>{let s=startScene('boxGift',null,650,565);s.name=name;
            const o=s.items[0];delete o.backLabel;delete o.backLabelDraft;o.backLabelOpen=false;
            if(old)o.backLabel=old;beginProject(s);panel='material';selected='object';tool='select';redraw()}""",[name,old])
        start()
        print('Studio ready',flush=True)
        fixture('New package')
        click('backLabelToggle')
        fresh=back()
        assert fresh['market']=='eu' and fresh['font']=='Geist'
        assert values()==modern and chosen()=='eu'
        report['new'] = listed(); print('Fresh menu',report['new'],flush=True)
        page.screenshot(path=str(out/'new-package.png'))
        page.select_option('#backLabelMarket','intl')
        assert page.locator('#customCountry').is_visible() and back()['market']=='intl'
        page.fill('#backLabelCountry','Japan')
        assert back()['country']=='Japan'
        saved();reopen()
        assert chosen()=='intl' and values()==modern and page.locator('#backLabelCountry').input_value()=='Japan'
        report['custom_country_reopens']=True
        for market in ('ru','mixed','implicit'):
            old={**fresh,'product': 'Saved sample','text':'Original retained artwork','amount':'125 g'}
            old.pop('font',None)
            if market=='implicit':
                old.pop('market');old['language']='ru'
            else:old['market']=market
            fixture('Historical package '+market,old)
            saved();reopen();click('backLabelToggle')
            legacy='ru' if market=='implicit' else market
            assert back()==old and chosen()==legacy and values()==modern+[legacy]
            report[market] = listed(); print('Legacy menu',market,report[market],flush=True)
            page.screenshot(path=str(out/f'legacy-{market}.png'))
            saved();reopen()
            assert back()==old and chosen()==legacy and values()==modern+[legacy]
            assert ev("()=>backLabelFamily(current().backLabel)==='Arial, sans-serif'")
            assert ev("()=>labelMarket(current().backLabel)") == legacy
            page.select_option('#backLabelMarket','us')
            assert chosen()=='us' and values()==modern and back()['market']=='us'
            assert back()['text']==old['text'] and back()['amount']==old['amount']
            click('undo');inspect()
            assert back()==old and chosen()==legacy and values()==modern+[legacy]
            click('redo');inspect()
            assert back()['market']=='us' and values()==modern and chosen()=='us'
            saved();reopen()
            assert back()['market']=='us' and values()==modern and chosen()=='us'
        assert not errors,errors
        report['legacy_preserved_until_explicit_change']=True
        report['legacy_change_undo_redo_reload']=True
        report['no_page_errors']=True
        (out/'receipt.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
        print('PASS: real new and historical market menus, custom country, explicit migration, undo/redo and reopen')
        browser.close()
finally:
    server.shutdown()
