"""Run from ui-kits with Python Playwright and Chrome. No project data or network."""
from pathlib import Path
from playwright.sync_api import sync_playwright

with sync_playwright() as driver:
    browser = driver.chromium.launch(channel='chrome')
    page = browser.new_page(viewport={'width': 1280, 'height': 627}, offline=True)
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.goto(Path('index.html').resolve().as_uri())
    page.wait_for_function('models.length === 3')
    for number, kit in enumerate(['assistant', 'vercel', 'agents'], 1):
        page.keyboard.press(str(number))
        for theme in ('light', 'dark'):
            page.wait_for_selector(f'[data-kit="{kit}"][data-theme="{theme}"]')
            assert page.locator('main canvas').bounding_box()['width'] >= 950
            page.keyboard.press('t')
        field = page.locator('textarea:visible')
        field.fill('Add a can')
        field.press('Enter')
        page.wait_for_function('models.length === 4')
        page.get_by_role('button', name='Undo', exact=True).click()
        page.wait_for_function('models.length === 3')
    page.get_by_role('button', name='Yuzu', exact=True).click()
    page.keyboard.press('1')
    page.keyboard.press('t')
    assert page.locator('.selection').is_visible()
    assert not errors, errors
    browser.close()
