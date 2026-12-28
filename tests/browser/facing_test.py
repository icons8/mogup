"""New artwork goes to the face that is turned to the camera: sheets, cards, boxes, bags, books, mugs."""
import json
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright

# Blue with a pink spot at the top left: a mirrored or a turned picture puts the spot elsewhere.
HELP = '''async()=>{
  const c=document.createElement('canvas');c.width=450;c.height=300;const x=c.getContext('2d')
  x.fillStyle='#0030ff';x.fillRect(0,0,450,300);x.fillStyle='#ff00e0';x.fillRect(20,20,130,110)
  window.facing=storeBrandImage(await createImageBitmap(c),'facing.png')
  window.look=()=>{
    const c=document.createElement('canvas');paint(cur.s,c,900)
    const d=c.getContext('2d').getImageData(0,0,c.width,c.height).data,sum={blue:[0,0,0],spot:[0,0,0]}
    for(let i=0;i<d.length;i+=4){
      const [r,g,b]=[d[i],d[i+1],d[i+2]],k=b>r+70&&b>g+45?'blue':r>g+70&&b>g+45&&r>b-40?'spot':null
      if(!k)continue
      const p=i/4;sum[k][0]++;sum[k][1]+=p%c.width;sum[k][2]+=Math.floor(p/c.width)
    }
    return Object.fromEntries(Object.entries(sum).map(([k,[n,x,y]])=>[k,{n,x:x/n,y:y/n}]))
  }
  window.place=key=>{
    const m=models[obj],o=current(),t=o.layers[key]
    const at=(x,y)=>layerWorld(m,t,t.x+x,t.y+y),O=at(0,0),q=rotate(1,0,t.angle*rad),w=rotate(0,1,t.angle*rad)
    const right=at(q.x,q.y).sub(O),down=at(w.x,w.y).sub(O),n=down.clone().cross(right).normalize()
    const up=new T.Vector3(0,1,0).applyQuaternion(camera.quaternion),side=new T.Vector3(1,0,0).applyQuaternion(camera.quaternion)
    const [W,H]=dimensions(o,key)
    // Which way the row of the artwork runs on the screen. A half-open folder shows its cover at an angle: that makes the row shorter, not tilted.
    const across=right.dot(side),rise=right.dot(up)
    return {toEye:n.dot(camera.position.clone().sub(O).normalize()),right:across/Math.hypot(across,rise),up:-down.normalize().dot(up),
      size:layerGrain(m,o,t).map((v,i)=>v*(i?H*t.sy:W*t.sx)),main:!t.anchor,layer:JSON.stringify(t)}
  }
}'''


def start(page):
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto(Path(__file__).resolve().parents[2].joinpath('index.html').as_uri())
    page.wait_for_function('window.studioStarted')
    page.evaluate(HELP)
    ev = page.evaluate

    def scene(kind, view=None, pose=None, keep=False):
        ev('''([kind,view,pose,keep])=>{beginProject(startScene(kind));const o=cur.s.items[0]
          Object.assign(o,pose);if(!keep){clearSampleText(o);Object.assign(o,{logo:'',caption:'',art:false,color:'#d9d9d9'})}
          Object.assign(cur.s,view);redraw();obj=0;selectLayer('object')}''', [kind, view or {}, pose or {}, keep])
        page.wait_for_function('models.length===cur.s.items.length&&models.every(m=>m?.item)')
        ev('()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))')

    def add(what='image'):
        ev("v=>addPrint(v==='image'?facing:v)", what)
        ev('()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))')
        return ev('({key:selected,...place(selected)})')

    return ev, scene, add, errors


# kind, camera or object turned, whether the artwork has to leave the main print.
VIEWS = [
    ('sheetA4', 0, 12, False), ('sheetA4', 170, 12, True), ('card90', 10, 12, False), ('card90', 170, 12, True),
    ('cardEuro', 180, 5, True), ('flyerDL', 185, 5, True),
    ('box', 20, 15, False), ('box', 90, 15, True), ('box', 180, 15, True), ('box', 270, 15, True), ('box', 10, 80, True),
    ('boxTuck', 90, 15, True), ('boxTuck', 180, 15, True), ('boxTuck', 270, 15, True), ('boxTuck', 0, 80, True),
    ('toteCanvas', 180, 8, True), ('book', 180, 8, True), ('bookletA5', 180, 8, True), ('teeClassic', 180, 8, True),
    ('folderClosed', 180, 8, True), ('packPouch', 180, 8, True), ('packPillow', 180, 8, True), ('cityLight', 180, 5, True),
    ('badgeEvent', 180, 5, True), ('keyRound', 180, 5, True), ('noteWire', 180, 8, True),
    ('cup', 180, 8, True), ('can', 180, 8, True), ('bottle', 180, 8, True), ('mugClassic', 180, 8, True), ('cup', 60, 8, None),
]


def run(page, only=None, shots=None):
    ev, scene, add, errors = start(page)
    failed = []
    for kind, turn, elev, moved in VIEWS:
        if only and kind not in only: continue
        for way in ('camera', 'object'):
            for what in ('image', 'Okapine'):
                if way == 'object' and what == 'Okapine': continue
                name = f'{kind} {turn}/{elev} {way} {"text" if what == "Okapine" else "image"}'
                scene(kind, {'angle': turn if way == 'camera' else 0, 'elev': elev}, {} if way == 'camera' else {'yaw': -turn})
                usual = ev('''v=>{if(v==='image')v=facing;const o=current(),m=models[0],t=printLayer(o,v),p={...o,print0:v,layers:{...o.layers,print0:t}},[w,h]=dimensions(p,'print0')
                  return {size:layerGrain(m,o,t).map((g,i)=>g*(i?h*t.sy:w*t.sx)),layer:JSON.stringify({...t})}}''', what)
                undo = ev('cur.undo.length')
                got, bad = add(what), []
                same = got['main'] and [ev('t=>JSON.parse(t)[%r]' % k, got['layer']) == ev('t=>JSON.parse(t)[%r]' % k, usual['layer']) for k in ('x', 'y')] == [True, True]
                if moved is not None and same == moved: bad.append('stayed' if moved else 'moved')
                if not same:
                    if got['toEye'] < .3: bad.append('turned away')
                    if got['right'] < .5 or got['up'] < (.1 if kind == 'box' or elev > 60 else .5): bad.append('not upright')
                    if any(a > b*1.02 for a, b in zip(got['size'], usual['size'])): bad.append('bigger')
                if what != 'Okapine':
                    see = ev('look()')
                    if see['blue']['n'] < 500 or see['spot']['n'] < 60: bad.append('not seen %s' % see)
                    elif not (see['spot']['x'] < see['blue']['x'] and see['spot']['y'] < see['blue']['y']): bad.append('mirrored %s' % see)
                if ev('cur.undo.length') != undo+1: bad.append('undo')
                if shots and way == 'camera' and what != 'Okapine': page.locator('#photo').screenshot(path=f'{shots}/{kind}-{turn}-{elev}.png')
                share = got['size'][0]/usual['size'][0]
                print('FAIL' if bad else 'ok  ', name, f'{share:.2f}', *bad, *([got] if bad else []), flush=True)
                if bad: failed.append(name)
    assert not errors, errors
    assert not failed, failed
    print('PASS', 'views')


def rules(page):
    ev, scene, add, errors = start(page)
    data = 'JSON.stringify([cur.s.items,selected])'
    back = {'angle': 180, 'elev': 8}

    def check(ok, name, info=''):
        print('ok  ' if ok else 'FAIL', name, '' if ok else info, flush=True)
        if not ok: failed.append(name)
    failed = []

    # Beside selected artwork: the face in view decides, not the face of the neighbour.
    scene('sheetA4', back, keep=True)
    samples = ev('JSON.stringify([current().logo,extraKeys(current()).map(k=>current()[k])])')
    first = add()
    check(not first['main'] and first['toEye'] > .9, 'back of a sheet with samples', first)
    check(ev("JSON.stringify([current().logo,extraKeys(current()).filter(k=>k!==selected).map(k=>current()[k])])") == samples, 'samples on the front stay')
    ev("addPrint('Second',null,null,current().layers[selected].anchor,current().layers[selected])")
    second = ev('({...place(selected),far:Math.abs(current().layers[selected].y-current().layers[%r].y)})' % first['key'])
    check(not second['main'] and second['far'] > 100, 'the second one on the back is beside the first', second)
    ev('Object.assign(cur.s,{angle:0});redraw()')
    page.wait_for_timeout(200)
    ev("addPrint('Third',null,null,current().layers[selected].anchor,current().layers[selected])")
    third = ev('place(selected)')
    check(third['main'] and third['toEye'] > .9, 'back to the front from artwork on the back', third)

    # From the selected sample mark the artwork is as large on the back as on the front. A mark on the back gives its place.
    plus = "([key])=>{const o=current(),l=o.layers[key];selectLayer(key);addPrint(facing,null,null,l.anchor,l);return {...place(selected),marks:layerKeys(o).filter(k=>isMogupMark(o[k])).length}}"
    for kind in ('toteCanvas', 'sheetA4', 'mugClassic', 'box'):
        sizes = []
        for view in ({'angle': 0, 'elev': 8}, back):
            scene(kind, view, keep=True)
            sizes.append(ev(plus, [ev('layerKeys(current()).find(k=>isMogupMark(current()[k]))')]))
        check(sizes[1]['toEye'] > .7 and all(abs(a/b-1) < .05 for a, b in zip(sizes[1]['size'], sizes[0]['size'])), 'size from the sample mark: '+kind, sizes)
    scene('sheetA4', back, keep=True)
    ev('addPrint(current().logo)')
    got = ev('({key:selected,...place(selected),marks:layerKeys(current()).filter(k=>isMogupMark(current()[k])).length})')
    new = ev(plus, [got['key']])
    at = [ev('t=>{t=JSON.parse(t);return [t.x,t.y]}', p['layer']) for p in (got, new)]
    check(at[0] == at[1] and not ev('k=>k in current().layers', got['key']) and new['toEye'] > .9, 'a sample mark on the back gives its place', [got, new])

    # One undo, one redo, a restart.
    scene('box', {'angle': 90, 'elev': 15})
    before = ev('JSON.stringify(cur.s.items)')
    got = add()
    after = ev('JSON.stringify(cur.s.items)')
    ev("run('undo')")
    check(ev('JSON.stringify(cur.s.items)') == before, 'one undo')
    ev("run('redo')")
    check(ev('JSON.stringify(cur.s.items)') == after, 'one redo')
    ev('markDirty()')
    page.wait_for_function('!dirty && !writing || failure')
    check(not ev('failure'), 'saved')
    page.reload()
    page.wait_for_function('window.studioStarted')
    found = ev("layer=>projects.flatMap(p=>p.frames).some(f=>f.s.items.some(o=>Object.values(o.layers).some(t=>JSON.stringify(t)===layer)))", got['layer'])
    check(found, 'the face is there after a restart')
    ev(HELP)

    # Screens stay as they were.
    for kind in ('phone', 'laptopAir'):
        scene(kind, back)
        got = add()
        check(got['main'], kind+' keeps its place', got)

    # A click on the face and then the plus: the artwork is where the click was, upright and whole.
    for kind in ('sheetA4', 'box'):
        scene(kind, back)
        area = page.locator('#photo').bounding_box()
        x, y = ev('()=>{const C=localBox(models[0]).getCenter(new T.Vector3()),p=projectOnCanvas(models[0].localToWorld(C));return [p.x,p.y]}')
        page.mouse.click(area['x']+x, area['y']+y+25)
        with page.expect_file_chooser() as chooser: ev("selectionAction('upload')")
        chooser.value.set_files({'name': 'mark.svg', 'mimeType': 'image/svg+xml', 'buffer':
            b'<svg xmlns="http://www.w3.org/2000/svg" width="450" height="300"><path fill="#0030ff" d="M0 0h450v300H0z"/><path fill="#ff00e0" d="M20 20h130v110H20z"/></svg>'})
        page.wait_for_timeout(1200)
        if page.locator('[data-surface=print]:visible').count(): page.locator('[data-surface=print]:visible').click()
        page.wait_for_function("selected!=='object' && !!current().layers[selected]")
        got, see = ev('place(selected)'), ev('look()')
        check(got['toEye'] > .9 and got['up'] > .9 and see['spot']['n'] > 60 and see['spot']['x'] < see['blue']['x'] and see['spot']['y'] < see['blue']['y'], 'click and plus: '+kind, [got, see])

    # A dropped file keeps its point. A click serves until the object turns.
    scene('box', {'angle': 90, 'elev': 15})
    ev('addPrint(facing,null,{x:40,y:500})')
    check(ev('!current().layers[selected].anchor && current().layers[selected].x===40'), 'a named point wins')

    # A bent sheet, a stack and a twisted stack.
    for name, pose, moved in (('bent', {'bendX': 60}, True), ('bent hard', {'bendY': 120}, True), ('stack', {'sheets': 40, 'paper': 300}, True), ('twisted stack', {'sheets': 40, 'paper': 300, 'twist': 20}, False)):
        scene('sheetA4', back, pose)
        got = add()
        see = ev('look()')
        shown = see['blue']['n'] > 500 and see['spot']['n'] > 60 and see['spot']['x'] < see['blue']['x'] and see['spot']['y'] < see['blue']['y']
        check(got['main'] != moved and shown == moved, name, [got, see])

    # Upside down and lying objects: the artwork is upright for the camera.
    for name, kind, pose, view in (('sheet turned over', 'sheetA4', {'pitch': 180}, {'angle': 0, 'elev': 5}), ('card on its back', 'card90', {'pitch': 90}, {'angle': 0, 'elev': 60}), ('box on its side', 'boxTuck', {'roll': 90}, {'angle': 180, 'elev': 10})):
        scene(kind, view, pose)
        got = add()
        see = ev('look()')
        check(got['toEye'] > .3 and got['up'] > .5 and see['spot']['n'] > 60 and see['spot']['x'] < see['blue']['x'], name, [got, see])

    # Commands of the assistant: without a place to the face in view, with a place as before.
    ask = '''patch=>{const s=copy(cur.s),o=s.items[0];if(patch.logo)project.brandAssets=[facing];agentPatch(s,o,patch)
      const k=extraKeys(o).at(-1);cur.s=s;redraw();return {key:k||null,anchor:!!o.layers[k]?.anchor,logo:o.logo===facing,caption:o.caption}}'''
    for name, patch, want in (
            ('text layer', {'layer': {'createText': 'Hello'}}, {'key': 'print1', 'anchor': True}),
            ('text layer at a place', {'layer': {'createText': 'Hello', 'x': 50, 'y': 40}}, {'key': 'print1', 'anchor': False}),
            ('logo', {'logo': 1}, {'key': 'print1', 'anchor': True, 'logo': False}),
            ('logo at a place', {'logo': 1, 'logoX': 50}, {'key': None, 'logo': True}),
            ('text', {'text': 'Hello'}, {'key': 'print1', 'anchor': True, 'caption': ''})):
        scene('card90', back)
        got = ev(ask, patch)
        check(all(got[k] == v for k, v in want.items()), 'assistant: '+name, got)
        if got['anchor']: check(ev("({key:'print1',...place('print1')})")['toEye'] > .9, 'assistant: '+name+' is in view')
        scene('card90', {'angle': 0, 'elev': 8})
        got = ev(ask, patch)
        check(not got['anchor'], 'assistant: '+name+' from the front', got)
    assert not errors, errors
    assert not failed, failed
    print('PASS rules')


def commands(page, shots=None):
    """A generated picture, a repeated command, a size and a turn without a place, a click beside a hidden object."""
    ev, scene, add, errors = start(page)
    back, front, failed = {'angle': 180, 'elev': 8}, {'angle': 0, 'elev': 8}, []

    def check(ok, name, info=''):
        print('ok  ' if ok else 'FAIL', name, '' if ok else info, flush=True)
        if not ok: failed.append(name)

    # Another picture of other proportions, and a stand-in for the image provider.
    ev('''async()=>{
      const c=document.createElement('canvas');c.width=200;c.height=300;const x=c.getContext('2d')
      x.fillStyle='#00a040';x.fillRect(0,0,200,300)
      window.other=storeBrandImage(await createImageBitmap(c),'other.png')
      const g=document.createElement('canvas');g.width=1536;g.height=1024;g.getContext('2d').drawImage(uploads.get(facing),0,0,1536,1024)
      const blob=await new Promise(r=>g.toBlob(r,'image/png'))
      window.asked=[];window.fetch=async path=>{asked.push(path);return new Response(blob,{headers:{'content-type':'image/png'}})}
      window.confirm=()=>true
      window.generate=async()=>{
        const id=mogupGeneration.authorize('Generate a print of a kite',frameVisit,'dot'),binding={document:'d',revision:1,visit:frameVisit,hosted:true}
        const undo=cur.undo.length
        for(let i=0;i<200;i++){const r=mogupGeneration.step(id,binding);if(!r.pending)return {...r,undo:cur.undo.length-undo,asked:asked.splice(0)};await new Promise(r=>setTimeout(r,50))}
        return {error:'late'}
      }
      window.tell=patch=>{const s=copy(cur.s);project.brandAssets=[facing,other];agentPatch(s,s.items[0],patch);cur.s=s;redraw()
        const o=s.items[0],keys=extraKeys(o)
        return {keys,values:keys.map(k=>o[k]===facing?'facing':o[k]===other?'other':o[k]),logo:o.logo===facing?'facing':o.logo===other?'other':o.logo,caption:o.caption,places:keys.map(k=>place(k))}}
    }''')

    # 1. The generated picture.
    for kind in ('sheetA4', 'boxTuck', 'cup'):
        scene(kind, back)
        did, got, see = ev('generate()'), ev("({key:'print1',...place('print1')})"), ev('look()')
        check(did.get('applied') and did['undo'] == 1 and did['asked'] == ['/shoot/scoped'] and got['toEye'] > .7 and got['up'] > .9
              and see['spot']['n'] > 60 and see['spot']['x'] < see['blue']['x'] and see['spot']['y'] < see['blue']['y'], 'generated: '+kind, [did, got, see])
        if shots and kind == 'sheetA4': page.locator('#photo').screenshot(path=f'{shots}/generated.png')
        scene(kind, front)
        ev('generate()')
        usual = ev('''()=>{const o=current(),l=o.layers.art||o.layers.logo,p=copy(o);p.layers.print1={...transform(l.x,l.y),ink:o.ink,sy:layerStretch(o.kind,{})};markFlow(p,'print1')
          return JSON.stringify(p.layers.print1)}''')
        check(ev("JSON.stringify(current().layers.print1)") == usual, 'generated from the front: '+kind)

    # 2. The same command again replaces its own artwork on that face and nothing else.
    for kind in ('card90', 'box', 'cup'):
        scene(kind, back)
        mine = add('Okapine')
        first, again = ev('tell({logo:1})'), ev('tell({logo:2})')
        check(first['values'] == ['Okapine', 'facing'] and again['values'] == ['Okapine', 'other'] and not again['logo'] and again['places'][1]['toEye'] > .7
              and json.loads(again['places'][0]['layer']) == json.loads(mine['layer']), 'logo and another logo: '+kind, [first, again])
    scene('card90', back)
    ev("tell({text:'Hello'})")
    got = ev("tell({text:'Bye'})")
    check(got['values'] == ['Bye'] and got['caption'] == '', 'text and another text', got)
    got = ev('tell({logo:1})')
    check(got['values'] == ['Bye', 'facing'], 'a logo leaves the text', got)
    ev("change(()=>{current().layers.print2.x+=30})")
    moved = ev('current().layers.print2.x')
    got = ev('tell({logo:2})')
    check(got['values'] == ['Bye', 'other'] and ev('current().layers.print2.x') == moved, 'a moved logo keeps its place', got)
    got = [ev('tell({logo:1})'), ev('tell({logo:2})')][1]
    check(got['values'] == ['Bye', 'other'] and ev('current().layers.print2.x') == moved, 'and after more commands', got)
    ev("change(()=>{current().print2=facing})")
    got = ev('tell({logo:2})')
    check(got['values'] == ['Bye', 'facing', 'other'], 'a picture replaced by a person stays', got)
    scene('card90', back)
    ev('tell({logo:1,logoScale:.5,logoAngle:30})')
    ev("change(()=>{const l=current().layers.print1;l.sx*=2;l.sy*=2;l.angle=10})")
    size = "(l=>[l.sx,l.sy,l.angle])(current().layers.print1)"
    kept = ev(size)
    got = [ev('tell({logo:2})'), ev('tell({logo:1})')][1]
    check(got['values'] == ['facing'] and ev(size) == kept, 'the size and the turn set by a person stay', [got, kept, ev(size)])
    got = ev('tell({logo:2,logoAngle:90})')
    check(ev(size) == [*kept[:2], 90], 'a turn named now is taken', [got, ev(size)])
    scene('box', back)
    ev('tell({logo:1})')
    ev('Object.assign(cur.s,{angle:90});redraw()')
    got = ev('tell({logo:2})')
    check(got['values'] == ['facing', 'other'], 'the logo on another face stays', got)

    # 3. A size and a turn are not a place.
    scene('card90', back)
    plain = ev('tell({logo:1})')['places'][0]
    pose = 'JSON.stringify(current().layers.logo)'
    for patch, share, turn in (({'logoScale': .5}, .5, 0), ({'logoAngle': 30}, None, 30), ({'logoScale': .5, 'logoAngle': 90}, .5, 90)):
        scene('card90', back)
        unit, was = ev('current().layers.logo.sx'), ev(pose)
        got = ev('patch=>tell({logo:1,...patch})', patch)
        place, see = got['places'][0] if got['places'] else {}, ev('look()')
        ok = got['values'] == ['facing'] and not got['logo'] and place['toEye'] > .9 and ev(pose) == was and see['spot']['n'] > 60
        ok = ok and abs(json.loads(place['layer'])['angle']-turn) < .01 and (not share or abs(place['size'][0]/plain['size'][0]-share/unit) < .02)
        check(ok, f'logo with {patch}', [got, see, plain, unit])
        if ok:
            again = ev('tell({logo:2})')
            check(again['values'] == ['other'] and json.loads(again['places'][0]['layer'])['angle'] == json.loads(place['layer'])['angle'], 'the next logo keeps them', again)
        scene('card90', front)
        got = ev('patch=>tell({logo:1,...patch})', patch)
        want = ev('''patch=>{const o=copy(current()),l=o.layers.logo;return [patch.logoScale??l.sx,patch.logoAngle??l.angle,l.sx,l.angle]}''', patch)
        check(got['logo'] == 'facing' and not got['keys'] and want[0] == want[2] and want[1] == want[3], f'from the front with {patch}', [got, want])

    # 4. The first of three objects is hidden: a click on the second is judged by the second.
    scene('box', {'angle': 90, 'elev': 15})
    ev('''()=>{const [o]=cur.s.items;cur.s.items=[-5,0,5].map((z,i)=>({...copy(o),z,yaw:i*20,hidden:!i}));redraw();obj=1;selectLayer('object')}''')
    page.wait_for_function('models.filter(Boolean).length===2')
    ev('()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))')
    area = page.locator('#photo').bounding_box()
    x, y = ev('()=>{const m=models.find(m=>m.item===cur.s.items[1]),p=projectOnCanvas(m.localToWorld(localBox(m).getCenter(new T.Vector3())));return [p.x,p.y]}')
    # Below the arrows in the middle of the object.
    page.mouse.click(area['x']+x+30, area['y']+y+130)
    got = ev('''()=>{const m=models.find(m=>m.item===cur.s.items[1]);return {obj,own:selectedFace?.item===m.item,
      far:selectedFace?.eye?.distanceTo(m.worldToLocal(camera.position.clone())),fresh:!!selectedFace&&faceInView(selectedFace)}}''')
    check(got['obj'] == 1 and got['own'] and got['far'] is not None and got['far'] < .001 and got['fresh'], 'a click beside a hidden object', got)
    assert not errors, errors
    assert not failed, failed
    print('PASS commands')


if __name__ == '__main__':
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel='chrome')
        try:
            page = browser.new_page(viewport={'width': 1440, 'height': 900})
            page.context.set_offline(True)
            # tests/browser/facing_test.py [rules | commands | kind,kind | all] [folder for pictures]
            what = sys.argv[1] if len(sys.argv) > 1 else 'all'
            if what not in ('rules', 'commands'): run(page, None if what == 'all' else what.split(','), sys.argv[2] if len(sys.argv) > 2 else None)
            if what in ('all', 'rules'): rules(page)
            if what in ('all', 'commands'): commands(page, sys.argv[2] if len(sys.argv) > 2 else None)
        finally:
            browser.close()
