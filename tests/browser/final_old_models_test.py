"""Models that left the library stay in saved projects. Final takes them in every light.
A fresh Chromium profile, no network, no render: only the scene that goes to Final is made."""
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright

home = Path(__file__).resolve().parents[2].joinpath('index.html').as_uri()

with sync_playwright() as p, p.chromium.launch(channel='chrome', args=['--use-angle=metal'] if sys.platform == 'darwin' else []) as browser:
    page = browser.new_page(viewport={'width': 1440, 'height': 900})
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto(home)
    page.wait_for_function('window.studioStarted')
    old = page.evaluate("""() => {
      const old = Object.keys({...retiredModels, ...kinds}).filter(kind => !products[kind])
      for (const kind of old) {
        const f = beginProject(startScene('cup'))
        project.name = kind
        f.s.items = [blankItem(kind)]
      }
      markDirty()
      return flushStudio().then(saved => saved && old)
    }""")
    assert {'phone', 'laptop'} <= set(old or []), old
    page.reload()
    page.wait_for_function('window.studioStarted')
    failed = page.evaluate("""old => {
      const failed = []
      for (const kind of old) {
        run('projects')
        project = projects.find(p => p.name === kind)
        selectFrame(project.frames[0])
        for (const colorView of ['neutral', 'standard', undefined]) for (const glare of [undefined, false, true]) {
          const s = structuredClone(cur.s)
          s.colorView = colorView
          s.items[0].glare = glare
          try {
            const {items: [item]} = finalScene(s, 320, 1)
            if (!item.meshes.length) failed.push([kind, colorView, glare, 'no meshes'])
            if (['phone', 'laptop'].includes(kind) && !JSON.stringify(item).includes('"screen":true')) failed.push([kind, colorView, glare, 'no screen'])
          } catch (error) { failed.push([kind, colorView, glare, String(error)]) }
        }
      }
      return failed
    }""", old)
    assert not failed, failed
    assert not errors, errors
    print('PASS', len(old), 'models that left the library')
