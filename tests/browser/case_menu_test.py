from pathlib import Path
from playwright.sync_api import sync_playwright

with sync_playwright() as p:
    browser = p.chromium.launch(channel='chrome')
    page = browser.new_page(offline=True, viewport={'width': 1280, 'height': 720})
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto(Path(__file__).resolve().parents[2].joinpath('index.html').as_uri())
    page.wait_for_function('db && !dirty && !writing')
    page.evaluate('''() => {
      projects[0].name='Source'; projects[0].opened=1;
      projects[0].frames[0].history[0].caseTest='preserved';
      const target=copy(projects[0]); target.name='Target'; target.opened=2;
      projects.push(target); markDirty(); overview();
    }''')
    page.locator('[data-do="myCases"]:visible').last.click()
    page.locator('[data-do="project:0"]').click(button='right')
    page.keyboard.press('Escape')
    assert not page.locator('.groupBar:not(.leaving)').is_visible()
    page.wait_for_function("!document.querySelector('.groupBar.leaving')", timeout=3000)  # the old bar fades out beside the new one
    page.evaluate("projects[0].frames[0].rendering='working'")
    page.locator('[data-do="project:0"]').click(button='right')
    page.locator('.groupBar:not(.leaving) [data-group=delete]').click()
    assert page.locator('#caseDeleteConfirm').count() == 0
    assert page.evaluate('projects.length === 2')
    page.evaluate('delete projects[0].frames[0].rendering')
    page.locator('[data-do="project:0"]').click(button='right')
    page.locator('.groupBar:not(.leaving) [data-group=move]').click()
    page.locator('#caseMoveConfirm').click()
    # The message of a group action takes it back; no bar is left above the cards.
    assert not page.locator('.groupBar:not(.leaving)').is_visible()
    page.wait_for_function("!document.querySelector('.groupBar.leaving')", timeout=3000)
    page.locator('#toast button').click()
    assert page.evaluate("projects.map(p=>p.name+p.frames.length).sort().join()==='Source7,Target7'")
    assert page.locator('#toast').inner_text() == ''
    page.locator('[data-do="project:0"]').click(button='right')
    page.locator('.groupBar:not(.leaving) [data-group=move]').click()
    page.locator('#caseMoveConfirm').click()
    page.wait_for_function('!dirty && !writing && !failure')
    assert page.evaluate("projects.length===1 && projects[0].name==='Target' && projects[0].frames.length===14 && projects[0].frames[7].history[0].caseTest==='preserved'")
    page.reload()
    page.wait_for_function('db && projects[0].name === "Target"')
    page.locator('[data-do="myCases"]:visible').last.click()
    assert page.evaluate("projects[0].frames.length===14 && projects[0].frames[7].history[0].caseTest==='preserved'")
    # Backspace, the main delete key of a Mac, asks about the chosen frames like Delete does; not in a field and not with Shift.
    page.locator('[data-do="project:0"]').click()
    page.locator('[data-do=grid]').click()
    page.locator('[data-do="frame:1"]').click(modifiers=['ControlOrMeta'])
    page.locator('[data-do="frame:2"]').click(modifiers=['ControlOrMeta'])
    page.evaluate('''() => {
      const field=document.createElement('input'); field.id='field'; field.value='ab';
      document.querySelector('.boardTools').append(field); field.focus();
    }''')
    page.keyboard.press('Backspace')
    assert page.locator('#field').input_value() == 'a'
    page.evaluate("document.querySelector('#field').remove()")
    page.keyboard.press('Shift+Backspace')
    assert page.locator('.groupChosen').count() == 2 and page.locator('#caseDeleteConfirm').count() == 0
    for key in ('Delete', 'Backspace'):
        page.keyboard.press(key)
        page.locator('#caseDeleteConfirm').wait_for(timeout=3000)
        page.keyboard.press('Escape')
        page.locator('#caseDeleteConfirm').wait_for(state='hidden')
        # With nothing in focus before, the closed window keeps it until the next picture and swallows a key.
        page.wait_for_function('!dlg.contains(document.activeElement)')
        assert page.locator('.groupChosen').count() == 2 and page.evaluate('projects[0].frames.length===14')
    page.locator('[data-do=home]:visible').first.click()
    page.locator('[data-do="myCases"]:visible').last.click()
    page.locator('[data-do="project:0"]').click(button='right')
    page.locator('.groupBar:not(.leaving) [data-group=delete]').click()
    page.locator('#caseDeleteConfirm').click()
    page.keyboard.press('ControlOrMeta+z')
    assert page.evaluate("projects[0].name==='Target' && projects[0].frames.length===14")
    page.locator('[data-do="project:0"]').click(button='right')
    page.locator('.groupBar:not(.leaving) [data-group=delete]').click()
    page.locator('#caseDeleteConfirm').click()
    page.wait_for_function('!dirty && !writing && !failure')
    page.reload()
    page.wait_for_function('db && projects[0].name === "Mori Tea"')
    assert not errors, errors
    browser.close()
print('PASS: move, history persistence, delete last and reload')
