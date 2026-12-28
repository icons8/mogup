"""Motion of the pages and windows: Board, Settings, Language, the agent, the question before closing, the export of a board.
python qa/micro-motion/pages.py [folder of another copy of the editor]
Everything is read inside the same task as the action, so a busy machine does not change the result."""
import sys
from functools import partial
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from pathlib import Path
from threading import Thread
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright

root = Path(sys.argv[1] if len(sys.argv) > 1 else Path(__file__).resolve().parents[2]).resolve()

class Static(SimpleHTTPRequestHandler):
    def log_message(self, *args): pass
class LocalHTTP(ThreadingHTTPServer):
    request_queue_size = 128
http = LocalHTTP(('127.0.0.1', 0), partial(Static, directory=str(root)))
Thread(target=http.serve_forever, daemon=True).start()
host = '127.0.0.1:' + str(http.server_port)
errors, failed = [], []
def serve(route):
    u = urlsplit(route.request.url)
    target = root / (u.path.lstrip('/') or 'index.html')
    if u.netloc != host: return route.abort()
    if route.request.method != 'GET' or not target.is_file(): return route.fulfill(status=404)
    return route.continue_()
def check(name, got, want=True):
    print(('ok   ' if got == want else 'FAIL ') + name, '' if got == want else got, flush=True)
    if got != want: failed.append(name)

HELPERS = '''()=>{
  window.mogupExit = {answer() {}}  // the desktop program that asks the question before closing
  window.running = name => document.getAnimations().filter(a => a.animationName === name && a.playState !== 'finished').map(a => a.effect.target)
  window.moves = (name, selector) => running(name).filter(e => e.matches(selector)).length
  window.settled = () => !document.querySelector('.entering,.leaving,.gliding,.pill,.unfolding')
  window.press = selector => document.querySelector(selector).click()
  window.tile = i => document.querySelectorAll('.boardTile')[i]
  window.look = () => ['.entering','.leaving','.gliding','.pill','.unfolding'].map(s => document.querySelectorAll(s).length).reduce((a, b) => a + b)
}'''
BOARD = '''()=>{
  projects.unshift({name:'Tea', colors:['#2b1420','#22f5bd','#f96a2c','#f5cb38'], frames:samples.slice(0,7).map(s=>frame(copy(s)))})
  project=projects[0]; page='board'; project.folio=false; project.boardView=true; cur=project.frames[0]; redraw()
}'''

with sync_playwright() as pw:
    b = pw.chromium.launch(channel='chrome', args=['--disable-background-networking', '--disable-sync', '--use-angle=metal'])
    def editor(motion):
        p = b.new_page(viewport={'width': 1280, 'height': 640}, reduced_motion=motion)
        p.set_default_timeout(20000)
        p.route('**/*', serve)
        p.on('pageerror', lambda e: errors.append(str(e)))
        p.goto('http://' + host, wait_until='domcontentloaded')
        p.wait_for_function('window.studioStarted && !!db')
        p.evaluate('async()=>{await window.studioStarted}')
        p.evaluate(HELPERS); p.evaluate(BOARD)
        p.wait_for_selector('.boardMode[data-ready=all]', state='attached')
        return p
    p = editor('no-preference'); ev = p.evaluate
    rest = lambda: p.wait_for_function('settled()')
    rest()

    # The views of a case fade into each other; the same view drawn again stays still.
    check('Grid appears', ev("()=>{press('[data-do=grid]');return moves('motion-enter','.board')}"), 1); rest()
    check('Portfolio appears', ev("()=>{press('[data-do=folio]');return moves('motion-enter','.board')}"), 1); rest()
    check('Board appears', ev("()=>{press('[data-do=boardView]');return moves('motion-enter','.boardMode')}"), 1); rest()
    check('The same board stays still', ev("()=>{overview();return look()}"), 0)

    # An option of the board: the marker slides, the choice is there at once.
    got = ev("()=>{press('[data-board=\"ground:dark\"]');return [moves('motion-pill','.boardPanel .pill'),document.querySelector('.boardSheet').matches('.dark'),moves('motion-glide','.boardTile')]}")
    check('Marker of the background', got, [1, True, 0]); rest()
    got = ev("()=>{press('[data-board=\"strip:rows\"]');const e=document.querySelector('[data-board=\"strip:rows\"]');return [e.ariaPressed,document.getAnimations().some(a=>a.transitionProperty==='outline-color'&&a.effect.target===e)]}")
    check('Outline of the colours', got, ['true', True])
    p.wait_for_function("!document.getAnimations().some(a=>a.transitionProperty==='outline-color')")

    # A tile goes from the hand to its place, its neighbour goes the other way. In the hand it does not lag.
    a, c = [ev("i=>{const r=tile(i).getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]}", i) for i in (0, 2)]
    p.mouse.move(*a); p.mouse.down(); p.mouse.move(c[0] - 15, c[1] + 10, steps=4)
    lag = ev("([x,y])=>{const e=tile(0),r=e.getBoundingClientRect();return [Math.round(Math.hypot(r.x+r.width/2-x,r.y+r.height/2-y)),e.getAnimations().length]}", [c[0] - 15, c[1] + 10])
    check('A tile follows the hand', lag, [0, 0])
    ev("()=>{window.seen=null;addEventListener('pointerup',()=>{const g=running('motion-glide').filter(e=>e.matches('.boardTile'));window.seen=[g.length,g.includes(tile(2)),Math.round(Math.hypot(parseFloat(tile(2).style.getPropertyValue('--glide-x')),parseFloat(tile(2).style.getPropertyValue('--glide-y'))))]},{once:true})}")
    p.mouse.up()
    seen = ev('seen')
    check('Two tiles trade places', seen[:2], [2, True]); check('The dropped one comes from the hand', abs(seen[2] - 18) <= 2); rest()
    p.mouse.move(*a); p.mouse.down(); p.mouse.move(a[0] + 60, a[1] + 40, steps=3)
    order = ev('JSON.stringify(boardContent(project).order)')
    p.keyboard.press('Escape')
    check('Escape returns the tile', ev("()=>[tile(0).matches('.gliding'),!tile(0).style.translate]"), [True, True])
    check('Escape keeps the order', ev('JSON.stringify(boardContent(project).order)') == order)
    p.mouse.up(); rest()

    # Grabbed again on its way: it follows the hand at once.
    p.locator('.boardFace').first.focus(); p.keyboard.press('ArrowRight')
    check('An arrow moves two tiles', ev("moves('motion-glide','.boardTile')"), 2)
    check('The focus stays with the tile', ev("()=>document.activeElement.closest('.boardTile')?.matches('.gliding')")); rest()

    # The tick keeps its place in a scrolled list, and nothing flies by the height of the scroll.
    got = ev('''()=>{
      const list = document.querySelector('.boardPicks'); list.scrollTop = 40
      const top = list.scrollTop, box = document.querySelectorAll('[data-pick]')[6]; box.click()
      return [document.querySelector('.boardPicks').scrollTop === top, document.querySelectorAll('[data-pick]').length, moves('motion-pill', '.pill')]
    }''')
    check('A tick in a scrolled list', got, [True, 7, 0])
    p.wait_for_function("document.querySelectorAll('.boardPick .leaving').length===0"); rest()
    check('One tick box in each picture', ev("[...document.querySelectorAll('.boardPick')].every(e=>e.querySelectorAll('input').length===1)"))
    ev("press('[data-pick=\"6\"]')"); rest()

    # The export of a board: the marker slides and the window follows its height.
    ev('exportBoard()'); p.wait_for_function("document.querySelector('#export .seg .on')"); rest()
    got = ev("()=>{const h=dlg.offsetHeight;press('#export [data-type=pdf]');return [moves('motion-pill','#export .pill'),moves('motion-unfold','fieldset'),Math.abs(dlg.offsetHeight-h)<3]}")
    check('Export of a board', got, [1, 1, True]); rest()
    ev("()=>{for(const t of ['png','pdf','jpg'])press('#export [data-type='+t+']')}")
    check('Fast choice of a format', ev("()=>[document.querySelectorAll('#export .pill').length,document.querySelector('#export [data-type].on').dataset.type]"), [1, 'jpg']); rest()
    p.keyboard.press('Escape'); check('Escape closes the export', ev('dlg.open'), False)

    # The tabs of the settings, a language and the agent.
    ev("settings('models')"); rest()
    got = ev("()=>{const h=dlg.offsetHeight;press('[data-do=\"settings:updates\"]');return [moves('motion-enter','#preferences'),Math.abs(dlg.offsetHeight-h)<3,moves('motion-pill','.pill')]}")
    check('A tab of the settings', got, [1, True, 1]); rest()
    ev("()=>{for(const t of ['updates','models','render','updates'])press('[data-do=\"settings:'+t+'\"]')}")
    check('Fast change of tabs', ev("()=>[document.querySelector('.preferenceTabs .on').dataset.do,document.querySelectorAll('#preferences').length]"), ['settings:updates', 1]); rest()
    got = ev("()=>{const e=document.querySelector('#languagePanel'),h=e.offsetHeight;languageForm={text:'Deutsch'};repaintLanguage();return [moves('motion-enter','#languageForm'),moves('motion-unfold','#languagePanel'),Math.abs(e.offsetHeight-h)<3]}")
    check('The card of a language', got, [1, 1, True]); rest()
    check('The same card stays still', ev("()=>{repaintLanguage();return look()}"), 0)
    ev("()=>{languageForm=null;settings('connections')}"); rest()
    got = ev("()=>{press('[data-service=claude]');return [moves('motion-enter','#serviceField > div'),moves('motion-unfold','#serviceField')]}")
    check('The agent opens', got, [1, 1]); rest()
    check('Another agent', ev("()=>{press('[data-service=gemini]');return moves('motion-enter','#serviceField > div')}"), 1); rest()
    got = ev("()=>{const h=dlg.offsetHeight;press('[data-do=\"settings:models\"]');return [moves('motion-enter','#preferences'),moves('motion-unfold','#preferences'),Math.abs(dlg.offsetHeight-h)<3]}")
    check('A shorter tab of the settings', got, [1, 1, True]); rest()
    p.keyboard.press('Escape'); check('Escape closes the settings', ev('dlg.open'), False)

    # The question before closing.
    ev("showExit('busy')"); rest()
    got = ev("()=>{const h=exitDialog.offsetHeight;showExit('failed');return [moves('motion-enter','.stack'),moves('motion-unfold','#exitQuestion'),Math.abs(exitDialog.offsetHeight-h)<3,exitDialog.open]}")
    check('Another question', got, [1, 1, True, True]); rest(); ev('exitDialog.close()')
    p.close()

    # A window that has arrived is painted in its place: painting it once more changes no pixel.
    p = editor('no-preference'); ev = p.evaluate; p.set_viewport_size({'width': 390, 'height': 844})
    ev("()=>{project.boardView=false;selectFrame(project.frames[0]);selected='object';run('tab:item')}"); p.wait_for_timeout(1500)
    ev('exportShot()'); p.wait_for_timeout(1500)
    clip = ev("()=>{const r=dlg.getBoundingClientRect();return {x:r.x,y:r.bottom-160,width:r.width,height:165}}")
    seen = p.screenshot(clip=clip, caret='hide')
    ev("()=>new Promise(done=>{dlg.style.visibility='hidden';requestAnimationFrame(()=>requestAnimationFrame(()=>{dlg.style.visibility='';done()}))})")
    p.wait_for_timeout(300)
    check('A window at rest is sharp', p.screenshot(clip=clip, caret='hide') == seen)
    p.close()

    # Reduced motion: the same steps at once.
    p = editor('reduce'); ev = p.evaluate
    got = ev('''()=>{
      const found = []
      for (const [name, act] of [
        ['grid', () => press('[data-do=grid]')], ['board', () => press('[data-do=boardView]')], ['ground', () => press('[data-board="ground:dark"]')],
        ['strip', () => press('[data-board="strip:rows"]')], ['tick', () => press('[data-pick="1"]')], ['swap', () => changeBoard(boardSwap(boardContent(project), 0, 1), 1)],
        ['export', () => exportBoard()], ['pdf', () => press('#export [data-type=pdf]')], ['settings', () => settings('models')], ['tab', () => settings('render')],
        ['general', () => settings('updates')], ['language', () => { languageForm = {text: 'Deutsch'}; repaintLanguage() }], ['agents', () => settings('connections')],
        ['agent', () => press('[data-service=claude]')], ['shut', () => dlg.close()], ['question', () => showExit('busy')], ['another', () => showExit('failed')],
      ]) { act(); if (look() + document.getAnimations().filter(a => isFinite(a.effect.getComputedTiming().endTime)).length) found.push(name) }
      exitDialog.close()
      return found
    }''')
    check('Reduced motion', got, [])
    b.close()
http.shutdown()
check('No errors', errors, [])
print('Pages: FAILED ' + str(failed) if failed else 'Pages: all passed'); sys.exit(bool(failed))
