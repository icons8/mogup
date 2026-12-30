"""An SVG chosen with a button gives the same artwork as the same SVG dropped on the object. Local pictures only."""
from io import BytesIO
from pathlib import Path
from tempfile import TemporaryDirectory
from PIL import Image
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[2]
shape = '<rect width="60" height="50" fill="#0030ff"/><circle cx="75" cy="25" r="20" fill="#ff00e0"/>'
active = '<script>top.svgRan=1;fetch("https://outside.test/script")</script><image href="https://outside.test/picture.png" width="9" height="9"/>'


def svg(attributes, inside=shape):
    return ('<svg xmlns="http://www.w3.org/2000/svg" %s>%s</svg>' % (attributes, inside)).encode()


def raster(kind):
    out = BytesIO()
    Image.new('RGB', (190, 120), '#22aa77').save(out, kind)
    return out.getvalue()


sized, boxed = svg('width="300" height="150" viewBox="0 0 100 50"'), svg('viewBox="0 0 100 50"')
cyrillic = '\u043b\u043e\u0433\u043e\u0442\u0438\u043f.svg'  # "logo" in Russian
pixels = """window.pixels=id=>{const i=uploads.get(id),c=surface(i.width,i.height);c.drawImage(i,0,0)
  const at=(x,y)=>[...c.getImageData(i.width*x,i.height*y,1,1).data];return JSON.stringify([i.width,i.height,at(.3,.5),at(.75,.5),at(.97,.05)])}"""


def start(p, profile, outside, errors):
    context = p.chromium.launch_persistent_context(profile, channel='chrome', viewport={'width': 1280, 'height': 800})
    page = context.pages[0]

    def serve(route):
        url = route.request.url
        path = url.split('49172/')[-1].split('?')[0] or 'index.html'
        if 'outside.test' in url: outside.append(url)
        if route.request.method != 'GET' or not (root/path).is_file(): return route.fulfill(status=404, body='')
        return route.fulfill(path=root/path)
    context.route('**/*', serve)
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.on('dialog', lambda dialog: (errors.append(dialog.message), dialog.dismiss()))
    page.set_default_timeout(30000)
    page.goto('http://127.0.0.1:49172/')
    page.wait_for_function('window.studioStarted')
    page.evaluate('()=>{'+pixels+'}')
    return context, page


def run(p, profile):
    outside, errors = [], []
    context, page = start(p, profile, outside, errors)
    ev = page.evaluate
    toast = lambda text: page.wait_for_function("t=>document.querySelector('#toast').textContent===t", arg=text)
    file = lambda name, data, mime='image/svg+xml': {'name': name, 'mimeType': mime, 'buffer': data}

    # The window of the system greys out what the field does not name.
    for field in ('#upload', '#pages'):
        accept = page.locator(field).get_attribute('accept').split(',')
        assert {'image/svg+xml', '.svg', 'image/png', 'image/jpeg', 'image/webp'} <= set(accept), [field, accept]

    ev("beginProject(startScene('cup'))")

    def add(name, data, mime='image/svg+xml'):
        """Add artwork, Image. Returns the new upload."""
        had = ev('uploads.size')
        ev("openSceneGroups.add('artwork');panel='material';selected='object';adding=false;redraw()")
        page.locator('#panel [data-do=layers]:visible').click()
        with page.expect_file_chooser() as chooser: page.locator('#panel [data-do=upload]:visible').click()
        chooser.value.set_files(file(name, data, mime))
        page.wait_for_function('n=>uploads.size===n+1', arg=had)
        page.wait_for_function('uploads.has(current()[selected])')
        return ev('current()[selected]')

    def drop(name, data):
        had = ev('uploads.size')
        ev("""([name,data])=>{const dt=new DataTransfer();dt.items.add(new File([new Uint8Array(data)],name,{type:'image/svg+xml'}))
          document.querySelector('#photo').dispatchEvent(new DragEvent('drop',{dataTransfer:dt,bubbles:true,cancelable:true}))}""", [name, list(data)])
        page.click('[data-import=print]')
        page.wait_for_function('n=>uploads.size===n+1', arg=had)
        return ev('[...uploads.keys()].at(-1)')

    look = lambda id: ev('id=>pixels(id)', id)
    for name, data in (('sized.svg', sized), ('boxed.svg', boxed), (cyrillic, boxed)):
        chosen = add(name, data)
        assert ev('id=>[uploads.get(id).filename,uploads.get(id).svg]', chosen) == [name, data.decode()], name
        assert look(chosen) == look(drop(name, data)), name
        assert look(chosen).startswith('[2048,1024,[0,48,255,255],[255,0,224,255],[0,0,0,0]'), look(chosen)
    kept = {'chosen': chosen, 'look': look(chosen)}
    add('active.svg', svg('viewBox="0 0 100 50" onload="top.svgRan=1"', shape + active))
    print('ok sizes, viewBox, Cyrillic name, script', flush=True)

    for name, kind, mime in (('photo.png', 'PNG', 'image/png'), ('photo.jpg', 'JPEG', 'image/jpeg'), ('photo.webp', 'WebP', 'image/webp')):
        id = add(name, raster(kind), mime)
        assert ev('id=>[uploads.get(id).width,uploads.get(id).height]', id) == [190, 120], name

    before = ev('JSON.stringify([uploads.size,cur.s])')
    for name, data, mime, text in (
            ('broken.svg', b'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9"><rect', 'image/svg+xml', 'Couldn’t read the image. Try another file.'),
            ('notes.txt', b'not a picture', 'text/plain', 'Choose an SVG, PNG, JPG or WebP up to 12 MB')):
        ev("document.querySelector('#upload').dataset.role='logo:'")
        page.set_input_files('#upload', file(name, data, mime))
        toast(text)
    assert ev('JSON.stringify([uploads.size,cur.s])') == before, 'a refused file changes nothing'
    print('ok PNG, JPG, WebP, broken', flush=True)

    # The same field gives the background and the layer over the picture.
    for role, done in (('overlay', 'uploads.get(cur.s.overlay?.source)?.svg'), ('background', "cur.s.mode==='photo' && customImages.get(cur.s.bg)?.width===2048")):
        ev("role=>{document.querySelector('#upload').dataset.role=role}", role)
        page.set_input_files('#upload', file(role+'.svg', boxed))
        page.wait_for_function(done)

    # A screen takes several files, an SVG among them.
    ev("beginProject(startScene('phone18Pro')); obj=0; selected='object'; redraw()")
    page.set_input_files('#pages', [file('broken.svg', b'<svg')])
    toast('Couldn’t read the artwork.')
    page.set_input_files('#pages', [file('screen.svg', boxed), file('photo.png', raster('PNG'), 'image/png')])
    page.wait_for_function('current().pages?.length===2')
    screens = '[current().pages.map(id=>[uploads.get(id).filename,uploads.get(id).width,uploads.get(id).height])]'
    assert ev(screens) == [[['screen.svg', 2048, 1024], ['photo.png', 190, 120]]]
    print('ok background, overlay, screen', flush=True)

    assert ev('flushStudio()'), 'saved'
    context.close()
    context, page = start(p, profile, outside, errors)
    ev = page.evaluate
    assert ev('id=>pixels(id)', kept['chosen']) == kept['look'], 'the picture after a restart'
    assert ev("id=>[uploads.get(id).filename,projects.some(p=>p.frames.some(f=>f.s.items.some(o=>Object.values(o).includes(id))))]", kept['chosen']) == [cyrillic, True]
    assert ev("projects.some(p=>p.frames.some(f=>f.s.items.some(o=>o.pages?.length===2 && o.pages.every(id=>uploads.has(id)))))"), 'the screen after a restart'
    assert ev('window.svgRan') is None and not outside, ['the SVG was run or loaded something', outside]
    context.close()
    assert not errors, errors


if __name__ == '__main__':
    with TemporaryDirectory() as folder, sync_playwright() as p:
        run(p, folder)
    print('PASS SVG by the button: artwork, background, overlay, screen, restart')
