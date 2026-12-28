"""The color picker and the HEX field: typing and pasting a code, one step of undo, the keyboard, windows and edges."""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright

SHOTS = os.environ.get('SHOTS')  # a folder for the pictures of every place


def start(page):
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.set_default_timeout(9000)
    page.goto(Path(__file__).resolve().parents[2].joinpath('index.html').as_uri(), timeout=60000)
    page.wait_for_function('window.studioStarted', timeout=60000)
    return errors


def editor(page):
    """A cup on a plain surface, with the background panel open."""
    page.evaluate("""()=>{
      beginProject(startScene('cup'))
      run('tab:bg')
      useGroundColor(cur.s,'#d6d6eb')
      cur.undo=[];cur.redo=[]
      redraw()
      window.steps=()=>cur.undo.length
      window.shown=()=>!!document.querySelector('.colorPicker:popover-open')
    }""")


def code_test(page):
    errors = start(page)
    editor(page)
    ev = page.evaluate
    swatch = page.locator('#panel [data-bind=ground]')
    field = page.locator('#panel .color:has([data-bind=ground]) .hexField')
    ground = lambda: ev('cur.s.ground')
    assert field.input_value() == '#D6D6EB'

    # A click puts the caret into the field and opens no picker; the whole code is selected.
    field.click()
    assert not ev('shown()') and ev("document.activeElement.className==='hexField'")
    assert ev('document.activeElement.selectionEnd-document.activeElement.selectionStart') == 7

    # With and without #, three and six digits. Every code is one step of undo.
    for n, (typed, value) in enumerate((('#112233', '#112233'), ('445566', '#445566'), ('#a1c', '#aa11cc'), ('0F8', '#00ff88'), (' #ABCDEF ', '#abcdef')), 1):
        field.click()
        page.keyboard.press('ControlOrMeta+a')
        page.keyboard.type(typed)
        assert ground() != value, 'nothing is applied before Enter'
        page.keyboard.press('Enter')
        assert ground() == value and field.input_value() == value.upper(), typed
        assert swatch.input_value() == value and ev('steps()') == n
        assert ev("document.activeElement.className==='hexField'"), 'the caret stays in the field'

    # A wrong code brings the earlier one back and records nothing.
    for wrong in ('#12', 'zzzzzz', '#1234567', ''):
        field.fill(wrong)
        page.keyboard.press('Enter')
        assert ground() == '#abcdef' and field.input_value() == '#ABCDEF' and ev('steps()') == 5, wrong

    # Esc cancels, leaving the field applies.
    field.fill('#010203')
    page.keyboard.press('Escape')
    assert ground() == '#abcdef' and field.input_value() == '#ABCDEF' and ev('steps()') == 5
    field.click()
    page.keyboard.insert_text('#010203')  # what a paste does
    page.keyboard.press('Tab')
    page.wait_for_function("cur.s.ground==='#010203'")
    assert ev('steps()') == 6
    # The press that leaves the field also does its own work.
    field.fill('#040506')
    page.locator('#panel .swatches button').first.click()
    page.wait_for_function("cur.s.ground!=='#010203' && cur.s.ground!=='#040506'")
    assert ev("cur.undo.some(u=>u.s.ground==='#040506')")

    # Inside the field the keys edit text; the object and the undo of the scene are left alone.
    now, count = ground(), ev('steps()')
    field.click()
    page.keyboard.type('#77')
    page.keyboard.press('ControlOrMeta+z')
    page.keyboard.press('Backspace')
    page.keyboard.press('Delete')
    assert ground() == now and ev('steps()') == count and ev('cur.s.items.length') == 1
    page.keyboard.press('Escape')
    # With nothing typed the same keys take the scene back.
    field.click()
    page.keyboard.press('ControlOrMeta+z')
    assert ev('steps()') == count - 1 and ground() == '#040506'
    page.keyboard.press('ControlOrMeta+Shift+z')
    assert ground() == now
    assert not errors, errors
    page.close()


def paste_test(page):
    """Real clicks and a paste in one field, in the panel and in the picker: a click selects the whole code until typing starts."""
    errors = start(page)
    editor(page)
    ev = page.evaluate
    ground = lambda: ev('cur.s.ground')
    chosen = lambda: ev("()=>{const e=document.activeElement;return e.value.slice(e.selectionStart,e.selectionEnd)}")

    def click(field, count=1):
        field.click(click_count=count)
        page.wait_for_timeout(50)

    def paste(field, code, count=1):
        field.click(click_count=count)  # with no pause: the paste may come right after the click
        page.keyboard.insert_text(code)  # what a paste does
        assert field.input_value() == code, (code, field.input_value())

    def drag(field, start, end):
        b = field.bounding_box()
        page.mouse.move(b['x'] + b['width'] * start, b['y'] + b['height'] / 2)
        page.mouse.down()
        page.mouse.move(b['x'] + b['width'] * end, b['y'] + b['height'] / 2, steps=4)
        page.mouse.up()
        page.wait_for_timeout(50)

    panel = page.locator('#panel .color:has([data-bind=ground]) .hexField')
    # After Enter the field keeps the focus: the second and the third code replace the one before.
    for code in ('#c2410c', '#0a7f3c', '#123456'):
        paste(panel, code)
        page.keyboard.press('Enter')
        assert ground() == code and panel.input_value() == code.upper()
    # After Esc, with a code typed and with none; then a second click and a double click.
    paste(panel, '#ff0000')
    page.keyboard.press('Escape')
    assert ground() == '#123456'
    click(panel)
    page.keyboard.press('Escape')
    paste(panel, '#c2410c')
    page.keyboard.press('Enter')
    click(panel)
    click(panel)
    assert chosen() == '#C2410C'
    paste(panel, '#0a7f3c', 2)
    page.keyboard.press('Enter')
    assert ground() == '#0a7f3c'
    # The right button, for Paste in its menu: in a field that was left and in the one with the focus.
    for code in ('#123456', '#0a7f3c'):
        if code == '#123456':
            page.keyboard.press('Escape')
        panel.click(button='right')
        page.keyboard.insert_text(code)
        page.keyboard.press('Enter')
        assert ground() == code, (code, ground())
    # Shift and a click extend the selection from the caret, not to the whole code.
    page.keyboard.press('Home')
    b = panel.bounding_box()
    page.keyboard.down('Shift')
    page.mouse.click(b['x'] + b['width'] / 2, b['y'] + b['height'] / 2)
    page.keyboard.up('Shift')
    assert 0 < len(chosen()) < 7, chosen()
    # A drag selects a part, and it stays selected; so does a drag over a part of an unfocused field.
    for blur in (False, True):
        if blur:
            page.keyboard.press('Escape')
        drag(panel, .45, .8)
        assert 0 < len(chosen()) < 7, chosen()
    # A code already being typed: a click only places the caret.
    paste(panel, '#c24')
    b = panel.bounding_box()
    page.mouse.click(b['x'] + b['width'] - 4, b['y'] + b['height'] / 2)
    page.wait_for_timeout(50)
    assert chosen() == '' and ev('document.activeElement.selectionStart') == 4
    page.keyboard.type('10c')
    page.keyboard.press('Enter')
    assert ground() == '#c2410c'

    # The field inside the picker, reached by a click and clicked again.
    page.locator('#panel [data-bind=ground]').click()
    inside = page.locator('.colorPicker .hexField')
    paste(inside, '#ff0000')
    page.keyboard.press('Escape')
    paste(inside, '#0a7f3c')
    page.keyboard.press('Escape')
    click(inside)
    click(inside)
    assert chosen() == '#C2410C'
    paste(inside, '#445566')
    page.keyboard.press('Enter')
    assert ground() == '#445566' and not ev('shown()')
    assert not errors, errors
    page.close()


def picker_test(page):
    errors = start(page)
    editor(page)
    ev = page.evaluate
    swatch = page.locator('#panel [data-bind=ground]')
    field = page.locator('#panel .color:has([data-bind=ground]) .hexField')
    ground = lambda: ev('cur.s.ground')
    box = lambda: page.locator('.colorSquare').bounding_box()

    # Neither R G B nor its switch: a square, a hue, a pipette and one code.
    swatch.click()
    assert ev('shown()')
    assert page.locator('.colorPicker input').count() == 2 and page.locator('.colorPicker .hexField').input_value() == '#D6D6EB'
    inside = """()=>{const r=document.querySelector('.colorPicker').getBoundingClientRect();
      return r.left>=0 && r.top>=0 && r.right<=innerWidth && r.bottom<=innerHeight}"""
    assert ev(inside)

    # One drag is live, survives a redraw of the panel halfway, and is one step of undo.
    b = box()
    page.mouse.move(b['x'] + 20, b['y'] + 20)
    page.mouse.down()
    page.mouse.move(b['x'] + 80, b['y'] + 40)
    first = ground()
    assert first != '#d6d6eb' and field.input_value() == first.upper()
    ev('inspector()')
    page.mouse.move(b['x'] + 150, b['y'] + 60)
    assert ev('shown()') and ground() not in (first, '#d6d6eb') and field.input_value() == ground().upper()
    page.mouse.up()
    assert ev('steps()') == 1 and ev('shown()')
    chosen = ground()
    page.keyboard.press('ControlOrMeta+z')
    assert ground() == '#d6d6eb' and ev('steps()') == 0
    page.keyboard.press('ControlOrMeta+Shift+z')
    assert ground() == chosen and ev('steps()') == 1
    assert ev('shown()') and page.locator('.colorPicker .hexField').input_value() == chosen.upper()

    # A drag of the hue right after the picker opened, with the focus still in the square, is one step too.
    count = ev('steps()')
    h = page.locator('.colorHue').bounding_box()
    page.mouse.move(h['x'] + 30, h['y'] + 6)
    page.mouse.down()
    pressed = ground()
    page.mouse.move(h['x'] + 70, h['y'] + 6)
    page.mouse.move(h['x'] + 110, h['y'] + 6)
    page.mouse.up()
    assert ground() not in (pressed, chosen) and ev('steps()') == count + 1, ev('steps()') - count
    page.keyboard.press('ControlOrMeta+z')
    assert ground() == chosen and ev('steps()') == count

    # The hue, by the keyboard: Tab goes round inside the picker.
    page.locator('.colorSquare').focus()
    seen = []
    for _ in range(4):
        page.keyboard.press('Tab')
        seen.append(ev("document.activeElement.className"))
    assert 'colorHue' in seen and 'hexField' in seen and 'colorSquare' in seen, seen
    page.locator('.colorHue').focus()
    before = ground()
    page.keyboard.press('ArrowRight')
    page.keyboard.press('ArrowRight')
    page.locator('.colorSquare').focus()
    page.keyboard.press('ArrowLeft')
    assert ground() != before
    assert 'brightness' in page.locator('.colorSquare').get_attribute('aria-valuetext')

    # The code in the picker; Enter closes, the swatch gets the focus back.
    page.locator('.colorPicker .hexField').fill('0a0')
    page.keyboard.press('Enter')
    assert ground() == '#00aa00' and not ev('shown()') and ev("document.activeElement.dataset.bind==='ground'")
    # Esc returns the color the picker was opened with.
    swatch.click()
    b = box()
    page.mouse.click(b['x'] + 100, b['y'] + 100)
    assert ground() != '#00aa00'
    page.keyboard.press('Escape')
    assert ground() == '#00aa00' and not ev('shown()')
    # The second click on the swatch and a click elsewhere close it.
    swatch.click()
    swatch.click()
    assert not ev('shown()')
    swatch.click()
    page.locator('#panel').click(position={'x': 4, 'y': 4})
    assert not ev('shown()')

    # The pipette takes one color, and a refusal changes nothing.
    ev("()=>{window.EyeDropper=class{async open(){return {sRGBHex:'#336699'}}}}")
    count = ev('steps()')
    swatch.click()
    page.locator('.colorPicker button').click()
    page.wait_for_function("cur.s.ground==='#336699'")
    assert ev('steps()') == count + 1
    ev("()=>{window.EyeDropper=class{async open(){throw Error('closed')}}}")
    page.locator('.colorPicker button').click()
    page.wait_for_timeout(100)
    assert ground() == '#336699' and ev('shown()')
    page.keyboard.press('Escape')

    # A low window: the picker stays inside it.
    page.set_viewport_size({'width': 1024, 'height': 420})
    swatch.scroll_into_view_if_needed()
    swatch.click()
    assert ev(inside)
    page.keyboard.press('Escape')
    # Another object takes the panel over: the picker does not stay behind.
    page.set_viewport_size({'width': 1280, 'height': 760})
    swatch.click()
    ev("run('projects')")
    page.wait_for_function('!shown()')
    assert not errors, errors
    page.close()


def window_test(page):
    """The palette of a new kit lies in a modal window: the picker works over it, and Esc closes only the picker."""
    errors = start(page)
    ev = page.evaluate
    ev("()=>{window.shown=()=>!!document.querySelector('.colorPicker:popover-open');createKit()}")
    page.wait_for_selector('.kitCreate')
    # A new color is added once, when the picker closes.
    page.locator('.kitAddColor').click()
    assert ev('shown()')
    b = page.locator('.colorSquare').bounding_box()
    page.mouse.click(b['x'] + 60, b['y'] + 60)
    page.mouse.click(b['x'] + 160, b['y'] + 30)
    assert not ev('(kitDraft.colors||[]).length')
    page.keyboard.press('Enter')
    assert ev('kitDraft.colors.length') == 1 and not ev('shown()') and ev('dlg.open')
    # Esc adds nothing and leaves the window open.
    page.locator('.kitAddColor').click()
    page.mouse.click(b['x'] + 30, b['y'] + 90)
    page.keyboard.press('Escape')
    assert ev('kitDraft.colors.length') == 1 and not ev('shown()') and ev('dlg.open')
    # The code on the color itself.
    field = page.locator('.kitCreate .kitPalette > div .hexField')
    field.fill('c40')
    page.keyboard.press('Escape')
    assert ev('dlg.open') and ev('kitDraft.colors[0]') != '#cc4400'
    for code in ('#0a7f3c', 'c40'):
        field.click()
        page.keyboard.insert_text(code)
        page.keyboard.press('Enter')
    assert ev('kitDraft.colors[0]') == '#cc4400' and field.input_value() == '#CC4400' and ev('dlg.open')
    # Save pressed with the picker still open saves the kit together with the new color.
    page.fill('#kitName', 'Pressed')
    page.locator('.kitAddColor').click()
    b = page.locator('.colorSquare').bounding_box()
    page.mouse.click(b['x'] + 160, b['y'] + 30)
    save = page.locator('[data-do=kitSave]').bounding_box()
    page.mouse.click(save['x'] + save['width'] / 2, save['y'] + save['height'] / 2)
    page.wait_for_function("!dlg.open && brandKits.at(-1)?.title==='Pressed'")
    assert ev('brandKits.at(-1).colors.length') == 2 and not ev('shown()')
    assert not errors, errors
    page.close()


def places_test(page):
    """Every other color of the program has the same field and the same picker."""
    errors = start(page)
    # A new color of an effect is drawn for many seconds on a busy computer, and the page answers no key until then.
    page.set_default_timeout(45000)
    editor(page)
    ev = page.evaluate

    def check(name, swatch, read, steps=True):
        el = page.locator(swatch + ':visible').first
        el.scroll_into_view_if_needed()
        field = page.locator(f'{swatch} + .hexField:visible').first
        count = ev('cur.undo.length')
        # A click and a paste, one code after another in the same field.
        for typed, value in (('0c8', '#00cc88'), ('#0A7F3C', '#0a7f3c'), ('#C2410C', '#c2410c')):
            field.click()
            page.keyboard.insert_text(typed)
            assert field.input_value() == typed, (name, field.input_value())
            field.press('Enter')
            assert ev(read) == value and field.input_value() == value.upper(), (name, typed, ev(read))
        field.fill('nope')
        field.press('Enter')
        assert ev(read) == '#c2410c' and field.input_value() == '#C2410C', name
        # The whole code is seen, not a part of it.
        assert field.evaluate('e=>e.scrollWidth<=e.clientWidth+1'), name
        el.evaluate('e=>e.click()')
        assert ev('shown()'), name
        assert ev("(()=>{const r=document.querySelector('.colorPicker').getBoundingClientRect();return r.left>=0&&r.top>=0&&r.right<=innerWidth&&r.bottom<=innerHeight})()"), name
        b = page.locator('.colorSquare').bounding_box()
        page.mouse.move(b['x'] + 30, b['y'] + 30)
        page.mouse.down()
        page.mouse.move(b['x'] + 90, b['y'] + 50, steps=3)
        page.mouse.up()
        assert ev(read) != '#c2410c', name
        if steps:
            assert ev('cur.undo.length') == count + 4, name
            page.keyboard.press('ControlOrMeta+z')
            assert ev(read) == '#c2410c', name
        if SHOTS:
            page.screenshot(path=f'{SHOTS}/place-{name}.png')
        page.keyboard.press('Escape')
        assert not ev('shown()'), name

    ev("run('tab:material')")
    check('part', '#panel input[type=color][data-bind]:not([data-target])', "document.querySelector('#panel input[type=color][data-bind]:not([data-target])').value")
    # Undo clears the selection, so the layer is remembered by its name.
    ev("()=>{run('write');window.textLayer=selected}")
    check('text', '#textInk', 'current().layers[textLayer].color')
    ev("run('tab:overlay');run('effect:'+Object.keys(effects)[0])")
    if page.locator('#panel [data-bind=tint]').count():
        check('effect', '#panel [data-bind=tint]', 'cur.s.overlay.tint')
    # The background panel over the frame: the picker does not close it.
    ev("selectLayer('object');run('popup:back')")
    check('popup', '#context [data-bind=ground]', 'cur.s.ground')
    assert ev("pop==='back'")
    # The palette of a case.
    ev("startCase();brief.colors=['#112233','#445566','#778899','#aabbcc'];caseView($('#overview'))")
    page.wait_for_selector('[data-color-index]', state='attached')
    check('case', '[data-color-index="1"]', 'brief.colors[1]', steps=False)
    assert ev('brief.colors.length') == 4
    # The case takes a code typed just before its button is pressed, and a color just chosen for it.
    page.locator('label:has(#manualColor)').click()
    b = page.locator('.colorSquare').bounding_box()
    page.mouse.click(b['x'] + 160, b['y'] + 30)
    page.locator('#caseName').click()
    page.wait_for_function('brief.colors.length===5')
    page.locator('[data-color-index="0"] + .hexField').fill('f00')
    ev("()=>{const old=finishCase;window.finishCase=()=>{window.taken=[...brief.colors];return old()}}")
    page.locator('.products [data-do]:visible').first.click()
    page.wait_for_function("brief.colors[0]==='#ff0000'")
    # A code being typed outlives the redraw that the earlier code brings when the button is let go.
    field = page.locator('[data-color-index="0"] + .hexField')
    field.fill('00f')
    b = page.locator('#caseName').bounding_box()
    page.mouse.move(b['x'] + b['width'] / 2, b['y'] + b['height'] / 2)
    page.mouse.down()
    field.fill('0f0')
    ev("()=>{window.oldField=document.activeElement}")
    page.mouse.up()
    page.wait_for_function('!oldField.isConnected')
    assert field.input_value() == '0f0' and field.evaluate('e=>e===document.activeElement'), field.input_value()
    page.locator('[data-do=finishCase]:visible').first.click()
    page.wait_for_function('window.taken')
    assert ev('taken[0]') == '#00ff00', ev('taken')
    assert not errors, errors
    page.close()


if __name__ == '__main__':
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(channel='chrome')
        for test in (code_test, paste_test, picker_test, window_test, places_test):
            test(browser.new_page(viewport={'width': 1280, 'height': 760}, offline=True))
        browser.close()
        print('PASS · HEX field, picker, one undo, keyboard, pipette, windows')
