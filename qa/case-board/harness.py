"""The editor of any copy in a clean Chrome, without a network, for the checks of Board in this folder."""
import sys
from contextlib import contextmanager
from functools import partial
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from pathlib import Path
from threading import Thread
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright

failed, errors = [], []
def check(name, got, want=True):
    print(('ok   ' if got == want else 'FAIL ') + name, '' if got == want else got, flush=True)
    if got != want: failed.append(name)
def finish(title):
    check('No errors', errors, [])
    print(title + (': FAILED ' + str(failed) if failed else ': all passed'))
    sys.exit(bool(failed))

# The lines around the board in German: they are longer than the English ones and take a second line.
GERMAN = """()=>{
  dictionaries.de = {name:'Deutsch', names:{}, messages:{'app.grid':'Raster','export.portfolio':'Portfolio','board.board':'Tafel','brandImport.brandKit':'Marken-Kit',
    'app.newFrame':'Neues Bild','export.format':'Format','board.square':'Quadrat','shoot.background':'Hintergrund','board.light':'Hell','board.dark':'Dunkel','board.colors':'Farben',
    'board.kitNote':'Logo und Farben kommen aus dem Marken-Kit','flow.mockups':'Mockups','board.countOf':'{count} von {total}','board.dragToSwap':'Ziehen Sie eine Kachel auf eine andere, um sie zu tauschen',
    'board.upTo':'Auf die Tafel passen bis zu {count} Mockups und Bilder','board.fill':'Ausfüllen','board.fit':'Einpassen','settings.images':'Abbildungen','editing.upload':'Hochladen',
    'editing.fromBrandKit':'Aus Marken-Kit','export.export':'Exportieren','app.frames':'Einzelbilder','board.noFrames':'Noch keine Bilder','settings.settings':'Einstellungen','agent.whichFrameShouldBeAdded':'Welches Bild soll in den Case?','flow.frameCount':{one:'{count} Bild',other:'{count} Bilder'}}}
  setLanguage('de')
}"""
# A case with n frames, a kit and own pictures by choice. project and page are set the way the program sets them.
CASE = """async ({n, kit, pictures})=>{
  const p={kind:'case',name:'Mori Tea',opened:Date.now(),frames:Array.from({length:n},(_,i)=>frame(copy(samples[i%9])))}
  if(kit){p.colors=['#2b1420','#22f5bd','#f96a2c','#f5cb38']}
  projects.unshift(p);project=p;cur=p.last=p.frames[0]
  if(pictures){const c=surface(400,300);c.fillStyle='#3366cc';c.fillRect(0,0,400,300)
    const id=storeBrandImage(await createImageBitmap(c.canvas),'photo.png')
    editBoard(p,{frames:[...boardFrames(p).slice(0,8),...Array.from({length:pictures},(_,i)=>({...pictureRecord(id,p),key:i+1}))]})}
}"""

@contextmanager
def chrome(root):
    root = Path(root).resolve()
    class Static(SimpleHTTPRequestHandler):
        def log_message(self, *args): pass
    class LocalHTTP(ThreadingHTTPServer):
        request_queue_size = 128
    http = LocalHTTP(('127.0.0.1', 0), partial(Static, directory=str(root)))
    Thread(target=http.serve_forever, daemon=True).start()
    host = '127.0.0.1:' + str(http.server_port)
    def serve(route):
        u = urlsplit(route.request.url)
        target = root / (u.path.lstrip('/') or 'index.html')
        if u.netloc != host: return route.abort()
        if route.request.method != 'GET' or not target.is_file(): return route.fulfill(status=404)
        return route.continue_()
    with sync_playwright() as pw:
        b = pw.chromium.launch(channel='chrome', args=['--disable-background-networking', '--disable-sync', '--use-angle=metal'])
        def editor(width=1280, height=768, scale=1, motion='reduce'):
            p = b.new_page(viewport={'width': width, 'height': height}, device_scale_factor=scale, reduced_motion=motion)
            p.set_default_timeout(20000)
            p.route('**/*', serve)
            p.on('pageerror', lambda e: errors.append(str(e)))
            p.goto('http://' + host, wait_until='domcontentloaded')
            p.wait_for_function('window.studioStarted && !!db')
            p.evaluate('async()=>{await window.studioStarted}')
            return p
        yield editor
        b.close()
    http.shutdown()
