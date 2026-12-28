"""A light card stands in the render where the editor shows it. Isolated Chromium, no network."""
from pathlib import Path
from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    browser = pw.chromium.launch(channel='chrome')
    page = browser.new_page(viewport={'width': 1440, 'height': 1000}, offline=True)
    page.goto(Path(__file__).resolve().parents[2].joinpath('index.html').as_uri())
    page.wait_for_function('window.studioStarted')
    for view, patch in (('neutral', {'colorView': 'neutral'}), ('a map with a shadow', {'colorView': 'legacy', 'mapShadow': True})):
        same = page.evaluate("""patch => {
          const s = startScene('can')
          applyLightPreset(s, 'white')
          Object.assign(s, {hdri:'roomtone', iblPower:60, sidePanel:true, panelAzimuth:-30, panelPower:150}, patch)
          beginProject(s)
          paint(cur.s, surface(200, 150).canvas, 200)
          const id = environmentId(cur.s)
          const shown = binary(assembledPanels(studioMaps[id], studioAssemblySettings(cur.s, id)).ktx)
          return finalScene(cur.s, 200, 8).environment === shown
        }""", patch)
        assert same, f'{view}: the render has the light card on the other side'
        print('PASS', view, flush=True)
    print('OK')
    browser.close()
