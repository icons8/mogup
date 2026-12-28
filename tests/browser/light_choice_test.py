"""One light at a time: a new frame opens with Product studio, an HDRI replaces the preset and the preset replaces the HDRI.
Saved projects keep their mix. A fresh Chromium profile, no network."""
from pathlib import Path
from playwright.sync_api import sync_playwright

LIGHT = "['hdri','power','iblPower','iblAngle','direction','softness','mapShadow','lightCard'].filter(k=>k in cur.s)"


def run(page):
    errors, failed = [], []
    page.on('pageerror', lambda e: errors.append(e))
    ev = page.evaluate

    def start():
        page.goto(Path(__file__).resolve().parents[2].joinpath('index.html').as_uri())
        page.wait_for_function('window.studioStarted', timeout=60000)

    def same(what, got, want):
        if got != want:
            failed.append(f'{what}: {got}, not {want}')

    def panel():
        """The presets shown as on, and the map shown as chosen."""
        ev("()=>{run('tab:light'); document.querySelectorAll('#panel details').forEach(d=>d.open=true)}")
        return ev("""()=>[[...document.querySelectorAll('.looks .on')].map(b=>b.dataset.do.slice(5)),
          document.querySelector('.mapCurrent span').lastChild.textContent, !!document.querySelector('[data-do="hdri:off"]')]""")

    def press(action):
        page.locator(f'[data-do="{action}"]:visible').first.click()

    state = lambda: ev('JSON.stringify(cur.s)')
    studio = [['atelier'], 'From Product studio', False]

    # Every way to a new frame: an empty one for the agent, the search, a request in words, New frame.
    start()
    assert ev('page==="projects" && mogupDrafts.openForAgent()')
    same('empty frame', [ev('cur.s.look'), ev(LIGHT)], ['atelier', []])
    same('empty frame, panel', panel(), studio)
    start()  # No project can begin over an unsaved frame.
    assert ev("()=>!!beginProject(startScene('box'))")
    for way in ["createFromPrompt('a mug')", "createFromPrompt('a mug and a box')", "run('make:card90')"]:
        ev('()=>{' + way + '}')
        same(way, [ev('cur.s.look'), ev(LIGHT)], ['atelier', []])
        same(way + ', panel', panel(), studio)
        same(way + ', backdrop', ev('cur.s.ground===libraryGround'), True)

    # A mockup of the library keeps the light of its card.
    same('library', ev("""()=>samples.filter((s,i)=>i%9===0).filter(s=>{beginProject(startScene(s.items[0].kind))
      return ['look','hdri','power','iblPower','iblAngle','direction','mapShadow'].some(k=>cur.s[k]!==s[k])}).map(s=>s.name)"""), [])

    # A map puts the lamp out, one undo returns the frame as it was, one click returns the preset.
    ev("()=>{beginProject(startScene('box')); run('look:atelier')}")
    before = state()
    panel()
    ev("run('hdri:local')")
    page.locator('[data-do="hdri:apply:stripe"]').first.click()
    same('map', [ev('cur.s.hdri'), ev('sceneKeyPower(cur.s)')], ['stripe', 0])
    same('map, panel', panel(), [[], ev("mapName(studioMaps.stripe)"), False])
    ev("run('undo')")
    same('undo of the map', state(), before)
    ev("run('redo')")
    ev("run('hdri:keyReset')")
    same('lamp reset beside a map', ev('sceneKeyPower(cur.s)'), 0)
    panel()
    # The panel on its way out keeps a copy of the button, without its command.
    if page.locator('.mapCurrentRow + button[data-do]').count():
        page.locator('.mapCurrentRow + button[data-do]').click()
    same('back to the preset', [ev('cur.s.look'), ev(LIGHT)], ['atelier', []])
    same('back to the preset, panel', panel(), studio)
    ev("()=>{run('hdri:apply:stripe'); run('look:photonoir')}")
    same('preset after a map', [ev('cur.s.look'), ev(LIGHT), panel()[0]], ['photonoir', [], ['photonoir']])

    # One light is marked: the map alone looks chosen exactly like a preset does, in the inspector and in the popover.
    marked = """root=>{const look=e=>{const c=getComputedStyle(e); return [c.color,c.backgroundColor,c.borderTopColor].join()}
      const preset=document.querySelector(root+' .looks .on'), row=document.querySelector(root+' .mapCurrent')
      return {preset:preset && look(preset), row:look(row), on:row.classList.contains('on')}}"""
    page.emulate_media(reduced_motion='reduce')
    for theme in ('light', 'dark'):
        ev("t=>{if(document.documentElement.dataset.theme!==t)toggleTheme()}", theme)
        for root in ('#panel', '#context .popover.light'):
            shown = []
            for light in ({}, {'hdri': 'stripe', 'power': 0}, {'hdri': 'stripe', 'power': 170}, {'hdri': 'stripe', 'power': 0, 'iblPower': 0}):
                ev("light=>{if(pop)run('popup:'+pop); beginProject(Object.assign(startScene('box'),light))}", light)
                panel()
                if root != '#panel':
                    ev("run('popup:light')")
                page.wait_for_timeout(100)
                shown.append(ev(marked, root))
            same(f'marked row {theme} {root}', [x['on'] for x in shown], [False, True, False, False])
            same(f'marked preset {theme} {root}', [bool(x['preset']) for x in shown], [True, False, True, False])
            same(f'mark of the map {theme} {root}', shown[1]['row'], shown[0]['preset'])
    ev("()=>{if(pop)run('popup:'+pop)}")
    page.emulate_media(reduced_motion='no-preference')

    # Opening is not a choice: a saved mix stays, and the panel names both lights.
    for old, on in [({'look': 'white'}, 'white'), ({}, 'studio'),
                    ({'look': 'white', 'hdri': 'strip'}, 'white'), ({'hdri': 'strip', 'iblPower': 180}, 'studio')]:
        ev("""old=>{const s=startScene('box'); applyLightPreset(s,'white'); delete s.look; delete s.colorView
          Object.assign(s,old); beginProject(s)}""", old)
        before = state()
        shown = panel()
        ev('()=>{redraw(); inspector()}')
        same(f'saved {old}', state(), before)
        same(f'saved {old}, panel', shown[0], [on] if on in ev('Object.keys(looks)') else [])
        same(f'saved {old}, map', shown[2], 'hdri' in old)
        # The first choice of a person ends the mix.
        ev("run('hdri:apply:stripe')")
        same(f'map over {old}', ev('sceneKeyPower(cur.s)'), 0)
        ev("run('undo')")
        same(f'undo over {old}', state(), before)
        ev("run('hdri:default')")
        same(f'reset of {old}', [ev('cur.s.look'), ev(LIGHT)], ['atelier', []])
        same(f'reset of {old}, panel', panel(), studio)

    # The even gray map beside a lit lamp is not a second light to choose: no name, no handle. Nothing is saved.
    seen = """()=>{run('tab:light'); return [document.querySelector('[data-group="hdri"] summary').innerText.replace(/\\s+/g,' ').trim(),
      !!document.querySelector('.mapLight:not(.leaving)')]}"""
    name = lambda map: ev(f'mapName(studioMaps.{map})')
    for light, title in [({'hdri': 'roomtone', 'power': 170, 'iblPower': 60}, None), ({'hdri': 'roomtone'}, None),
                         ({'hdri': 'stripe', 'power': 170}, 'stripe'), ({'hdri': 'roomtone', 'power': 0}, 'roomtone'),
                         ({'hdri': 'roomtone', 'power': 170, 'iblPower': 0}, 'off')]:
        ev("light=>beginProject(Object.assign(startScene('box'),light))", light)
        before = state()
        want = ['HDRI' + ('' if not title else ' ' + (ev("tr('hdri.off')") if title == 'off' else name(title))), title is not None]
        same(f'even fill {light}', ev(seen), want)
        same(f'even fill {light}, saved', state(), before)
    ev("()=>{beginProject(Object.assign(startScene('box'),{hdri:'roomtone',power:170})); run('tab:light'); run('hdri:apply:stripe')}")
    same('another map brings both back', ev(seen), ['HDRI ' + name('stripe'), True])

    # The agent plays by the same rules.
    act = """input=>{MogupSceneActions.edit(cur.s,[{name:'scene_set_light',args:input}],0)}"""
    ev("()=>beginProject(startScene('box'))")
    ev(act, {'reset': ['all']})
    same('agent reset', [ev('cur.s.look'), ev(LIGHT)], ['atelier', []])
    ev(act, {'hdri': 'stripe'})
    same('agent map', ev('sceneKeyPower(cur.s)'), 0)
    ev(act, {'hdri': 'stripe', 'power': 60})
    same('agent map and lamp', ev('sceneKeyPower(cur.s)'), .6)
    ev(act, {'look': 'atelier'})
    same('agent look', [ev('cur.s.look'), ev(LIGHT)], ['atelier', []])

    # Exposure goes back to the tone the frame was made with.
    ev("()=>{beginProject(startScene('box')); run('look:atelier'); run('hdri:exposureReset')}")
    same('tone of a new frame', ev('cur.s.colorView'), 'neutral')
    ev("()=>{delete cur.s.colorView; run('hdri:apply:stripe'); run('hdri:exposureReset')}")
    same('tone of a saved frame', ev('cur.s.colorView ?? null'), None)

    assert not failed, '\n'.join(failed)
    assert not errors, errors


if __name__ == '__main__':
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(channel='chrome')
        run(browser.new_page(viewport={'width': 1440, 'height': 900}))
        browser.close()
