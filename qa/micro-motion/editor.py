"""Small interface motion: menus, groups, switches, panels and axes in the actual editor.
Everything is read inside the same task as the action, so a busy machine does not change the result."""
import re
from functools import partial
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from pathlib import Path
from threading import Thread
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[2]

# One set of durations and curves. Only the generation button keeps its own long ones.
own = re.compile(r'shootOpen|takeHalo|takeRim|sparks|takeOrbit|takeSpark')
for sheet in sorted((root / 'src').glob('*.css')):
    if sheet.name == 'motion.css': continue
    for line in sheet.read_text().splitlines():
        if own.search(line): continue
        for value in re.findall(r'(?:transition|animation)[\w-]*\s*:([^;}]*)', line):
            assert not re.search(r'(?<![\w-])\d*\.?\d+m?s\b|cubic-bezier', value), (sheet.name, line.strip())
print('One set of durations: passed', flush=True)

class Static(SimpleHTTPRequestHandler):
    def log_message(self, *args): pass
class LocalHTTP(ThreadingHTTPServer):
    request_queue_size = 128  # the editor requests its scripts in a parallel startup burst
http = LocalHTTP(('127.0.0.1', 0), partial(Static, directory=str(root)))
Thread(target=http.serve_forever, daemon=True).start()
host = '127.0.0.1:' + str(http.server_port)
errors = []
def serve(route):
    u = urlsplit(route.request.url)
    if u.netloc != host: return route.abort()
    target = root / (u.path.lstrip('/') or 'index.html')
    if route.request.method != 'GET' or not target.is_file(): return route.fulfill(status=404)
    return route.continue_()

HELPERS = '''()=>{
  window.running = name => document.getAnimations().filter(a => (a.animationName || a.transitionProperty) === name && a.playState !== 'finished')
  window.press = selector => [...document.querySelectorAll(selector)].find(e => e.getClientRects().length && !e.closest('.leaving')).click()
  window.settled = () => !document.querySelector('.entering,.leaving,.gliding,.pill,.unfolding')
  window.live = selector => document.querySelector(selector + ':not(.leaving)')
}'''

with sync_playwright() as pw:
    b = pw.chromium.launch(channel='chrome', args=['--disable-background-networking', '--disable-sync', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
    def editor(motion):
        p = b.new_page(viewport={'width': 1280, 'height': 800}, reduced_motion=motion)
        p.set_default_timeout(60000)
        p.route('**/*', serve)
        p.on('dialog', lambda d: d.accept())
        p.on('pageerror', lambda e: (errors.append(str(e)), print('renderer error:', e, flush=True)))
        p.goto('http://' + host, wait_until='domcontentloaded', timeout=90000)
        p.wait_for_function('window.studioStarted && !!db')
        p.evaluate("async()=>{await window.studioStarted;createFromPrompt('Mug',['cup'])}")
        p.wait_for_function("page==='editor' && cur?.s?.items?.length && render && drawnSize")
        p.evaluate(HELPERS)
        p.evaluate("()=>{selected='object';run('tab:item');redraw()}")
        p.wait_for_function('settled() && live(".quickActions")')
        return p
    p = editor('no-preference'); ev = p.evaluate
    rest = lambda: p.wait_for_function('settled()')

    # A menu appears once; a redraw continues its entrance and later starts nothing.
    state = ev('''()=>{
      press('[data-do="popup:camera"]')
      const first = running('motion-enter').find(a => a.effect.target.matches('.popover.camera'))
      first.pause(); first.currentTime = 70
      context()
      const second = running('motion-enter').find(a => a.effect.target.matches('.popover.camera'))
      return {other: first.effect.target !== second.effect.target, time: second.currentTime, count: document.querySelectorAll('.popover').length}
    }''')
    assert state == {'other': True, 'time': 70, 'count': 1}, state
    ev("document.getAnimations().forEach(a=>a.finish())"); rest()
    assert ev("()=>{context();context();return running('motion-enter').length+document.querySelectorAll('.entering,.leaving').length}") == 0
    print('Redraw with an open menu: passed', flush=True)

    # Escape closes at once; what is left on the screen is a picture without actions.
    p.keyboard.press('Escape')
    assert ev('pop') in ('', None) and ev("!live('.popover')")
    rest()
    ghost = ev('''()=>{
      press('[data-do="popup:camera"]'); press('[data-do="popup:camera"]')
      const el = document.querySelector('.popover.leaving')
      return {pop: pop || '', inert: el.inert, hidden: el.getAttribute('aria-hidden'), actions: el.querySelectorAll('[data-do]').length, events: getComputedStyle(el).pointerEvents}
    }''')
    assert ghost == {'pop': '', 'inert': True, 'hidden': 'true', 'actions': 0, 'events': 'none'}, ghost
    rest(); assert ev("document.querySelectorAll('.popover').length") == 0

    # Seven fast clicks: the last one wins and nothing is left behind.
    ev("()=>{for(let i=0;i<7;i++)press('[data-do=\"popup:light\"]')}")
    assert ev("pop") == 'light' and ev("document.querySelectorAll('.popover.light:not(.leaving)').length") == 1
    rest(); assert ev("document.querySelectorAll('.popover').length") == 1
    ev("press('[data-do=\"popup:back\"]')")
    assert ev("pop") == 'back' and ev("!live('.popover.light')")
    # A click beside the menu closes it.
    box = p.locator('#viewport').bounding_box()
    p.mouse.click(box['x'] + box['width'] - 30, box['y'] + box['height'] - 30)
    p.wait_for_function("!live('.popover')")
    rest()
    print('Fast clicks, Escape and a click beside: passed', flush=True)

    # The plus menu from the keyboard. A redraw does not close it or play it again.
    ev("()=>{selected='object';run('tab:item');redraw()}")
    p.wait_for_function("live('.selectionAdd')")
    p.locator('.selectionAdd').focus(); p.keyboard.press('Enter')
    p.wait_for_function("document.querySelector('#selectionMenu').matches(':popover-open')")
    p.wait_for_function("getComputedStyle(document.querySelector('#selectionMenu')).opacity==='1'")
    menu = p.evaluate_handle("document.querySelector('#selectionMenu')")
    assert ev("m=>{showGizmos();showGizmos();const now=document.querySelector('#selectionMenu');return now===m && now.matches(':popover-open') && !now.getAnimations().length}", menu)
    p.keyboard.press('Escape')
    assert ev("!document.querySelector('#selectionMenu').matches(':popover-open')")
    assert ev("document.activeElement.classList.contains('selectionAdd')")
    print('Plus menu from the keyboard: passed', flush=True)

    # Windows.
    p.locator('[data-do=settings]').first.focus(); p.keyboard.press('Enter')
    p.wait_for_function("document.querySelector('#action').open")
    p.keyboard.press('Escape')
    assert ev("!document.querySelector('#action').open")
    assert ev("()=>{run('settings');document.querySelector('#action').close();run('settings');return document.querySelector('#action').open}")
    p.wait_for_function("getComputedStyle(document.querySelector('#action')).opacity==='1'")
    p.keyboard.press('Escape')
    p.wait_for_function("getComputedStyle(document.querySelector('#action')).display==='none'")
    print('Windows: passed', flush=True)

    # The chosen option slides, the choice itself is immediate.
    ev("()=>{run('popup:camera')}"); rest()
    chosen = ev('''()=>{
      press('[data-do="projection:orthographic"]')
      return {on: live('.popover').querySelector('[data-do="projection:orthographic"]').classList.contains('on'), pills: document.querySelectorAll('#context .pill').length, time: running('motion-pill').length > 0}
    }''')
    assert chosen == {'on': True, 'pills': 1, 'time': True}, chosen
    rest()
    ev("()=>{for(const x of ['perspective','orthographic','perspective'])press('[data-do=\"projection:'+x+'\"]')}")
    assert ev("live('.popover').querySelector('[data-do=\"projection:perspective\"]').classList.contains('on') && document.querySelectorAll('#context .pill').length===1")
    rest(); assert ev("()=>{context();return !document.querySelector('.pill')}")
    ev("run('popup:camera')"); rest()
    print('Switches: passed', flush=True)

    # Groups: the state is immediate, the height follows, and a reversal turns back from the middle.
    ev("run('tab:light')"); rest()
    group = ev('''()=>{
      const d = document.querySelector('#inspectorBody details:not([open])'), height = () => parseFloat(getComputedStyle(d, '::details-content').height)
      const closed = height(); d.querySelector('summary').click()
      const start = height(); return {closed, open: d.open, start, time: getComputedStyle(d, '::details-content').transitionDuration}
    }''')
    assert group['closed'] == 0 and group['open'] and group['start'] < 5 and '0.24s' in group['time'], group
    p.wait_for_function("parseFloat(getComputedStyle(document.querySelector('#inspectorBody details[open]'),'::details-content').height)>100")
    assert ev("()=>{const d=document.querySelector('#inspectorBody details[open]'),s=d.querySelector('summary');s.click();s.click();s.click();return !d.open}")
    p.wait_for_function("[...document.querySelectorAll('#inspectorBody details:not([open])')].every(d=>parseFloat(getComputedStyle(d,'::details-content').height)===0)")
    ev("run('tab:item')"); rest()
    print('Groups: passed', flush=True)

    # Side panels: the layout changes at once, a fast second click brings the panel back.
    side = ev('''()=>{
      const width = () => document.querySelector('#work').getBoundingClientRect().width, before = width()
      press('[data-do=full]')
      const wide = width(), leaving = document.querySelector('#series').matches('.leaving')
      press('[data-do=full]')
      return {wider: wide > before + 200, leaving, back: Math.abs(width() - before) < 1, entering: document.querySelector('#series').matches('.entering:not(.leaving)')}
    }''')
    assert side == {'wider': True, 'leaving': True, 'back': True, 'entering': True}, side
    rest()
    assert ev("()=>['#series','#panel'].every(s=>{const e=document.querySelector(s);return !e.inert&&!e.getAttribute('style')&&e.offsetWidth>150})")
    print('Side panels: passed', flush=True)

    # Axes: the one under the pointer stays bright, the others step back; dragging follows the hand.
    opacity = "s=>[...document.querySelectorAll('.transformAxes '+s)].map(e=>+getComputedStyle(e).opacity)"
    p.wait_for_function("document.querySelector('.transformAxes')")
    knob = p.locator('.transformAxes .axisSlide[data-axis=x] .axisTipHit').bounding_box()
    x, y = knob['x'] + knob['width'] / 2, knob['y'] + knob['height'] / 2
    p.mouse.move(x, y)
    p.wait_for_function("[...document.querySelectorAll('.transformAxes .axisSlide:not([data-axis=x])')].every(e=>+getComputedStyle(e).opacity<.36)")
    assert ev(opacity, '.axisSlide[data-axis=x]') == [1]
    before = ev('JSON.stringify([current().x,current().y,current().z])')
    # Grabbed, not moved yet: the light does not go out.
    p.mouse.down()
    dimmed = ev('''async()=>{
      const other = document.querySelector('.transformAxes .axisSlide:not([data-axis=x])'), seen = []
      for (const start = performance.now(); performance.now() - start < 300;) { await new Promise(requestAnimationFrame); seen.push(+getComputedStyle(other).opacity) }
      return Math.max(...seen)
    }''')
    assert dimmed < .36, dimmed
    p.mouse.move(x + 25, y, steps=2)
    p.wait_for_function('was=>JSON.stringify([current().x,current().y,current().z])!==was', arg=before)
    lit = ev("()=>{const s=document.querySelector('.transformAxes .axisSlide.active');return [s?.dataset.axis,document.querySelectorAll('.transformAxes .active').length]}")
    assert lit == ['x', 1], lit
    # While it moves, a redraw places everything immediately: no element travels behind the pointer.
    assert ev("!document.querySelector('#overlay .gliding,#gizmos .gliding,#photo.gliding')")
    p.mouse.up(); p.mouse.move(5, 795)
    p.wait_for_function("[...document.querySelectorAll('.transformAxes .axisSlide')].every(e=>+getComputedStyle(e).opacity===1)")
    ball = p.locator('.cameraBall .axisKnob.axis-X .axisTipHit').bounding_box()
    p.mouse.move(ball['x'] + ball['width'] / 2, ball['y'] + ball['height'] / 2)
    p.wait_for_function("[...document.querySelectorAll('.cameraBall .axis-Z')].every(e=>+getComputedStyle(e).opacity<.36)")
    p.mouse.move(5, 795)
    p.wait_for_function("[...document.querySelectorAll('.cameraBall g')].every(e=>+getComputedStyle(e).opacity===1)")
    print('Axes: passed', flush=True)

    # The text field of the bar that leaves is only a picture: the same look, and nobody finds it by its name.
    ev("()=>{run('tab:item');run('write')}")
    p.wait_for_selector('.quickActions:not(.leaving) #canvasText'); ev("document.activeElement.blur()"); rest()
    bar = ev('''()=>{
      const look = field => { const css = getComputedStyle(field), box = field.getBoundingClientRect(); return [css.font, css.padding, css.borderRadius, css.backgroundColor, Math.round(box.width), Math.round(box.height)].join() }
      const was = look(document.querySelector('#canvasText'))
      showGizmos(true)
      const gone = document.querySelector('.quickActions.leaving input'), found = !!document.querySelector('#canvasText')
      const now = look(gone)
      showGizmos()
      return {found, was, now, live: [...document.querySelectorAll('#canvasText')].map(e => !e.closest('.leaving'))}
    }''')
    assert not bar['found'] and bar['was'] == bar['now'] and bar['live'] == [True], bar
    print('A text field that leaves: passed', flush=True)
    p.close()

    # Reduced motion: the same actions, and not a single finite animation.
    p = editor('reduce'); ev = p.evaluate
    still = ev('''()=>{
      const found = []
      const look = name => { const n = document.getAnimations().filter(a => isFinite(a.effect.getComputedTiming().endTime)).length + document.querySelectorAll('.entering,.leaving,.gliding,.pill,.unfolding').length; if (n) found.push(name) }
      for (const [name, act] of [
        ['open', () => run('popup:camera')], ['switch', () => press('[data-do="projection:orthographic"]')], ['close', () => run('popup:camera')],
        ['tab', () => run('tab:light')], ['group', () => press('#inspectorBody summary')], ['full', () => run('full')], ['back', () => run('full')],
        ['window', () => run('settings')], ['shut', () => document.querySelector('#action').close()], ['item', () => run('tab:item')],
      ]) { act(); look(name) }
      const d = document.createElement('details'); document.body.append(d)
      found.push(getComputedStyle(d, '::details-content').transitionDuration); d.remove()
      return found
    }''')
    assert len(still) == 1 and set(still[0].split(', ')) == {'0s'}, still
    print('Reduced motion: passed', flush=True)
    b.close()
http.shutdown()
assert not errors, errors
print('Micro motion: all passed')
