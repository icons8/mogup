"""Artwork dragged with a real mouse: over an edge, to another part, to another object, and after wrapping."""
from math import hypot
from os import environ
from pathlib import Path
from playwright.sync_api import sync_playwright

STATE = '''()=>{const o=current(),t=o.layers[selected],m=models[obj],r=photo.getBoundingClientRect(),
  q=projectOnCanvas(layerWorld(m,t,t.x,t.y)),g=layerGrain(m,o,t),f=flowHome(m,o,selected)
  return {obj,selected,at:[q.x+r.left,q.y+r.top],size:[g[0]*t.sx,g[1]*t.sy],side:f&&f.side.id,
    pieces:flowPieces(m,o,selected)?.list.length||0,frame:!!frameBox,scale:o.scale}}'''


def start(page):
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto(Path(__file__).resolve().parents[2].joinpath('index.html').as_uri())
    page.wait_for_function('window.studioStarted')
    ev = page.evaluate

    def settle():
        ev('()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))')

    def scene(kind, layer, view, extra=''):
        ev('''([kind,layer,view])=>{const s=startScene(kind);beginProject(s);const o=cur.s.items[0]
          Object.assign(o,{logo:'Okapine',caption:'',color:'#ee6a26'})
          // The sample text of the library may lie over the logo, and the mouse takes what is on top.
          for(const k of Object.keys(o.layers))if(k.startsWith('print')){delete o[k];delete o.layers[k]}
          Object.assign(o.layers.logo,{angle:0,color:'#141414'},layer);Object.assign(cur.s,view)}''', [kind, layer, view])
        if extra: ev(extra)
        ev("redraw();obj=0;selectLayer('logo')")
        page.wait_for_function('models.length===cur.s.items.length&&models.every(m=>m)&&!!frameBox')
        settle()

    return ev, settle, scene, errors


def run(page):
    ev, settle, scene, errors = start(page)

    def near(a, b, part=.01):
        return all(abs(x-y) <= part*abs(y) for x, y in zip(a, b))

    # Over the edge: the frame changes the plane once, the artwork stays under the pointer.
    scene('boxTuck', {'x': 0, 'y': 520, 'sx': .8, 'sy': .8}, {'angle': -38, 'elev': 24})
    points = ev('''()=>{const m=models[0],r=photo.getBoundingClientRect(),n=flowNet(m)
      const at=(s,u,v)=>{const q=projectOnCanvas(m.localToWorld(s.ex.clone().multiplyScalar(s.L+(s.R-s.L)*u)
        .addScaledVector(s.ey,s.U+(s.D-s.U)*v).addScaledVector(s.n,s.off)));return [q.x+r.left,q.y+r.top]}
      return {edge:at(n.sides.find(s=>s.atlas),0,.45),side:at(n.sides.find(s=>s.n.x<-.9),.5,.45)}}''')
    first, saved, undo = ev(STATE), ev('JSON.stringify(cur.s.items)'), ev('cur.undo.length')
    assert first['pieces'] == 0

    def pull(a, b, steps=24):
        seen = []
        for i in range(1, steps+1):
            p = [a[j]+(b[j]-a[j])*i/steps for j in (0, 1)]
            page.mouse.move(*p)
            settle()
            now = ev(STATE)
            assert now['frame']
            assert hypot(now['at'][0]-p[0], now['at'][1]-p[1]) < 20, (p, now)
            assert near(now['size'], first['size']), now
            seen.append(now)
        return seen

    page.mouse.move(*first['at'])
    page.mouse.down()
    there = pull(first['at'], points['edge'])+pull(points['edge'], points['side'])
    back = pull(points['side'], first['at'], 40)
    for way in (there, back):
        sides = [s['side'] for s in way]
        assert sum(a != b for a, b in zip(sides, sides[1:])) == 1, sides
        assert max(s['pieces'] for s in way) >= 1
    there = pull(first['at'], points['edge'])
    page.mouse.up()
    settle()
    assert ev(STATE)['pieces'] >= 1, 'released on the edge, the artwork stays on both sides'
    assert ev('cur.undo.length') == undo+1
    page.keyboard.press('ControlOrMeta+z')
    settle()
    assert ev('JSON.stringify(cur.s.items)') == saved
    print('PASS over an edge and back, released on the edge, one undo')

    # From the screen to the deck and to a box beside the laptop.
    scene('laptopAir', {'color': '#d03010'}, {'angle': -18, 'elev': 30, 'zoom': .8}, '''{
      const a=startScene('boxTuck').items[0];Object.assign(a,{logo:'',caption:'',art:false,x:3.2});a.scale*=.6;a.height*=.6
      cur.s.items[0].x=-1.5;cur.s.items.push(a)}''')
    first, saved, undo = ev(STATE), ev('JSON.stringify(cur.s.items)'), ev('cur.undo.length')
    find = '''([i,id])=>{const r=photo.getBoundingClientRect(),all=[]
      for(let y=r.top+4;y<r.bottom;y+=9)for(let x=r.left+4;x<r.right;x+=9){const h=pick(x,y)
        if(h?.index===i&&carryPart(models[i],cur.s.items[i],h)?.id===id)all.push([x,y])}
      const c=[0,1].map(j=>all.reduce((s,p)=>s+p[j],0)/all.length)
      return all.sort((p,q)=>Math.hypot(p[0]-c[0],p[1]-c[1])-Math.hypot(q[0]-c[0],q[1]-c[1]))[0]}'''
    page.mouse.move(*first['at'])
    page.mouse.down()
    for index, part in ((0, 'deck'), (1, 'body')):
        page.mouse.move(*ev(find, [index, part]), steps=8)
        settle()
        now = ev(STATE)
        assert now['obj'] == index and near(now['size'], first['size']), (part, now, first)
        assert ev('cur.s.items.map(o=>layerKeys(o).filter(k=>k!=="art"&&o[k]).length).reduce((a,b)=>a+b)') == 1
    page.mouse.up()
    settle()
    assert ev('cur.undo.length') == undo+1
    page.keyboard.press('ControlOrMeta+z')
    settle()
    assert ev('JSON.stringify(cur.s.items)') == saved
    print('PASS screen to deck to another object, same size, one undo')

    # Wrapped artwork keeps its frame, and the handles scale the artwork.
    for axis in ('y', 'x'):
        scene('boxTuck', {'x': 0, 'y': 520}, {'angle': -38, 'elev': 24})
        at = ev(STATE)['at']
        ev("axis=>chooseWrap(current(),'logo',axis)", axis)
        page.mouse.click(*at)
        settle()
        before = ev(STATE)
        assert before['frame'], axis
        box = page.locator('.printBounds [data-handle=resize][data-x="1"][data-y="1"]').bounding_box()
        x, y = box['x']+box['width']/2, box['y']+box['height']/2
        page.mouse.move(x, y)
        page.mouse.down()
        page.mouse.move(x+24, y+8, steps=4)
        page.mouse.up()
        settle()
        after = ev(STATE)
        assert after['size'][0] > before['size'][0]*1.02 and after['scale'] == before['scale'], (before, after)
    print('PASS wrapped artwork is framed and scaled by its handles')

    # Dragged to a side, the logo comes back in front with Reset and with another model.
    scene('boxTuck', {'x': 0, 'y': 520, 'sx': .8, 'sy': .8}, {'angle': -38, 'elev': 24})
    page.mouse.move(*ev(STATE)['at'])
    page.mouse.down()
    page.mouse.move(*points['side'], steps=20)
    page.mouse.up()
    settle()
    assert ev('!!current().layers.logo.anchor')
    for action in ("run('resetLayer:logo')", "change(()=>replaceSceneItem(current(),'packMilk'))"):
        ev(action)
        settle()
        t = ev('current().layers.logo')
        assert not t.get('anchor') and t['x'] == 0, (action, t)
        page.keyboard.press('ControlOrMeta+z')
        settle()
        ev("obj=0;selectLayer('logo')")
    print('PASS Reset and Replace bring the logo to the front')

    # A finish keeps the logo on its own side and says so. With plain ink it goes over the edge again.
    scene('boxTuck', {'x': -330, 'y': 520, 'sx': .8, 'sy': .8, 'flow': 1}, {'angle': -38, 'elev': 24})
    ev("panel='material';redraw()")
    whole, plain = ev(STATE)['pieces'], ev("print(current(),false).canvas.toDataURL()")
    assert whole
    said = lambda: ev("$('#toast').textContent") == ev("tr('printFinish.staysOnOneSide')")

    def finish(name):
        ev("$('#toast').textContent=''")
        page.locator(f'#panel [data-do="logoFinish:{name}"]').click()
        settle()

    def ink(value):
        ev("""v=>{$('#toast').textContent='';const i=document.querySelector('#panel [data-press=fill]');i.value=v
          for(const n of ['input','change'])i.dispatchEvent(new Event(n,{bubbles:true}))}""", value)
        settle()

    def back_to_ink():
        assert ev(STATE)['pieces'] == whole and not said()
        assert ev("print(current(),false).canvas.toDataURL()") == plain

    for name in ('up', 'down', 'rim'):
        undo = ev('cur.undo.length')
        finish(name)
        assert ev(STATE)['pieces'] == 0 and said(), name
        finish('off')
        back_to_ink()
        assert ev('cur.undo.length') == undo+2
        for keys, pieces in (('ControlOrMeta+z', 0), ('ControlOrMeta+Shift+z', whole)):
            page.keyboard.press(keys)
            settle()
            ev("obj=0;selectLayer('logo')")
            settle()
            assert ev(STATE)['pieces'] == pieces, (name, keys)
        assert ev("print(current(),false).canvas.toDataURL()") == plain
    ink(50)
    assert ev(STATE)['pieces'] == 0 and said()
    ink(100)
    back_to_ink()
    ev("beginProject(JSON.parse(JSON.stringify(cur.s)));obj=0;selectLayer('logo')")
    page.wait_for_function('models[0]?.item===cur.s.items[0]&&!!frameBox')
    settle()
    assert ev('!!current().layers.logo.press')
    back_to_ink()
    at = ev(STATE)
    page.mouse.move(*at['at'])
    page.mouse.down()
    page.mouse.move(*points['side'], steps=20)
    settle()
    assert ev(STATE)['side'] != at['side'] and near(ev(STATE)['size'], at['size'])
    page.mouse.up()
    settle()
    print('PASS a finish stays on one side, plain ink goes over the edge again')
    assert not errors, errors


# Object, part, camera height, pixels past the edge, whether the part takes the artwork.
# From a low camera the rim hides the lid of a can: the artwork stays on the wall.
LIDS = (('can', 'end3', 24, 40, True), ('can', 'end3', 12, 40, False), ('bottle', 'end6', 24, 10, True),
        ('bottle', 'end6', 12, 10, True), ('laptopAir', 'deck', 30, 400, True))


def lids(page, cases=LIDS):
    """Past the far edge of a lid and of a keyboard a third of the artwork or more stays in view, from a low camera too."""
    ev, settle, scene, errors = start(page)
    drawn = '''()=>{const m=models[0],r=photo.getBoundingClientRect(),o=current(),t=o.layers[selected],[w,h]=dimensions(o,selected)
      const on=q=>[q.x+r.left,q.y+r.top],at=(x,y)=>layerWorld(m,t,t.x+x,t.y+y),mesh=m.children[t.anchor?.child],spots=[],area=printWindow(o.kind)
      const n=mesh&&m.localToWorld(new T.Vector3(...t.anchor.normal)).sub(m.localToWorld(new T.Vector3(0,0,0))).normalize()
      for(let i=-2;i<=2;i++)for(let j=-2;j<=2;j++){
        const v=rotate(i*w*t.sx/5,j*h*t.sy/5,t.angle*rad),y=t.y+v.y
        const s=mesh?new T.Raycaster(at(v.x,v.y).addScaledVector(n,.3),n.clone().negate(),0,.6).intersectObject(mesh,false)[0]?.point
          :y>area.top&&y<area.top+area.height&&at(v.x,v.y)
        const p=s&&on(projectOnCanvas(s.clone())),k=p&&pick(...p)
        if(k?.index===0&&(mesh?k.child===t.anchor.child:k.slot===0)&&m.localToWorld(new T.Vector3(...k.localPoint)).distanceTo(s)<.03)spots.push({p,far:i*i+j*j})
      }
      return {lid:!!mesh,decal:!mesh||!!m.gpu.decals.get(selected),shown:spots.length/25,frame:!!frameBox,undo:cur.undo.length,
        grab:spots.sort((a,b)=>a.far-b.far)[0]?.p,at:on(projectOnCanvas(at(0,0)))}}'''
    # The middle of what the camera sees of a part, and the top of the object.
    find = '''id=>{const r=photo.getBoundingClientRect(),b=new T.Box3().setFromObject(models[0]),all=[],x=[],y=[]
      for(let i=0;i<8;i++){const q=projectOnCanvas(new T.Vector3(i&1?b.min.x:b.max.x,i&2?b.min.y:b.max.y,i&4?b.min.z:b.max.z));x.push(q.x+r.left);y.push(q.y+r.top)}
      const [x0,x1,y0,y1]=[Math.min(...x),Math.max(...x),Math.min(...y),Math.max(...y)],c=j=>all.reduce((s,p)=>s+p[j],0)/all.length
      for(let v=y0;v<y1;v+=(y1-y0)/100)for(let u=x0;u<x1;u+=(x1-x0)/12){const h=pick(u,v);if(h&&carryPart(models[0],cur.s.items[0],h)?.id===id)all.push([u,v])}
      return {top:y0,lid:all.length?all.sort((p,q)=>Math.hypot(p[0]-c(0),p[1]-c(1))-Math.hypot(q[0]-c(0),q[1]-c(1)))[0]:[(x0+x1)/2,y0+8]}}'''

    def case(kind, part, elev, miss, takes):
        scene(kind, {'sx': .5, 'sy': .5}, {'angle': 0, 'elev': elev, 'zoom': .7})
        ev("()=>{delete cur.s.items[0].art;redraw();selectLayer('logo')}")
        settle()
        first, saved = ev(drawn), ev('JSON.stringify(cur.s.items)')
        found = ev(find, part)
        lid = found['lid']

        def look():
            settle()
            now = ev(drawn)
            assert now['lid'] == takes and now['decal'] and now['shown'] >= .33, now
            return now

        page.mouse.move(*first['at'])
        page.mouse.down()
        page.mouse.move(*lid, steps=12)
        there = look()
        if takes:
            assert hypot(there['at'][0]-lid[0], there['at'][1]-lid[1]) < 20, (there, lid)
        out = [lid[0], lid[1]+miss if part == 'deck' else found['top']-miss]
        page.mouse.move(*out, steps=12)
        past = look()
        page.mouse.move(*lid, steps=6)
        back = look()
        assert hypot(back['at'][0]-there['at'][0], back['at'][1]-there['at'][1]) < 2, (back, there)
        page.mouse.move(*out, steps=12)
        page.mouse.up()
        after = look()
        assert after['frame'] and after['undo'] == first['undo']+1, after
        # Taken again, it still does not leave.
        page.mouse.move(*after['grab'])
        page.mouse.down()
        page.mouse.move(after['grab'][0], out[1], steps=6)
        page.mouse.up()
        again = look()
        assert again['frame'] and again['undo'] == first['undo']+2, again
        for _ in range(2):
            page.keyboard.press('ControlOrMeta+z')
            settle()
        assert ev('JSON.stringify(cur.s.items)') == saved
        return [there['shown'], past['shown'], after['shown'], again['shown']]

    failed = []
    for kind, part, elev, miss, takes in cases:
        try:
            print('PASS past the edge:', kind, elev, 'on the lid' if takes else 'on the wall', 'in view', case(kind, part, elev, miss, takes), flush=True)
        except Exception as e:
            failed.append(f'{kind} {elev}')
            print('FAIL past the edge:', kind, elev, repr(e)[:600], flush=True)
            page.mouse.up()
    assert not failed and not errors, (failed, errors)


def built_in(page):
    """Box and Notebook are drawn by the studio itself, they are not in the catalogue."""
    ev, settle, scene, errors = start(page)
    for kind, name, normal, view in ((k, *way) for k in ('box', 'book') for way in (
            ('left', [-1, 0, 0], {'angle': -38, 'elev': 24}), ('right', [1, 0, 0], {'angle': 38, 'elev': 24}),
            ('top', [0, 1, 0], {'angle': -25, 'elev': 32}))):
        scene(kind, {'x': 60, 'y': 520, 'sx': .8, 'sy': .8}, {**view, 'zoom': .8})
        points = ev('''normal=>{const m=models[0],r=photo.getBoundingClientRect(),n=flowNet(m),t=current().layers.logo
          const at=(s,x,y)=>{const q=projectOnCanvas(m.localToWorld(s.ex.clone().multiplyScalar(x).addScaledVector(s.ey,y)
            .addScaledVector(s.n,s.off)));return [q.x+r.left,q.y+r.top]}
          const home=flowHome(m,current(),'logo').side,edge=home.edges.find(e=>e.side.n.dot(new T.Vector3(...normal))>.9)
          const s=edge.side,p=mapPoint(mapBack(flowHome(m,current(),'logo').map),t.x,t.y)
          const past=edge.line-p.x*edge.out.x-p.y*edge.out.y
          return {home:home.id,side:s.id,middle:at(home,(home.L+home.R)/2+.01,p.y),edge:at(home,p.x+edge.out.x*past,p.y+edge.out.y*past),
            to:at(s,normal[0]?(s.L+s.R)/2+.01:p.x,normal[0]?p.y:(s.U+s.D)/2)}}''', normal)
        first, saved, undo = ev(STATE), ev('JSON.stringify(cur.s.items)'), ev('cur.undo.length')
        assert first['side'] == points['home'] and first['pieces'] == 0, (kind, first)
        off = '''()=>{const h=flowHome(models[0],current(),'logo'),t=current().layers.logo
          return [mapPoint(mapBack(h.map),t.x,t.y).x-(h.side.L+h.side.R)/2,t.x]}'''

        def pull(a, b, steps=16):
            seen = []
            for i in range(1, steps+1):
                p = [a[j]+(b[j]-a[j])*i/steps for j in (0, 1)]
                page.mouse.move(*p)
                settle()
                now = ev(STATE)
                assert now['frame'], (kind, name, now)
                assert hypot(now['at'][0]-p[0], now['at'][1]-p[1]) < 20, (kind, name, p, now)
                assert all(abs(x-y) <= .01*y for x, y in zip(now['size'], first['size'])), (kind, name, now)
                seen.append(now)
            return seen

        page.mouse.move(*first['at'])
        page.mouse.down()
        pull(first['at'], points['middle'], 4)
        assert ev(off)[1] == 0, (kind, 'the middle of the front', ev(off))
        page.keyboard.down('Alt')
        page.mouse.move(points['middle'][0]+1, points['middle'][1])
        assert abs(ev(off)[1]) > .5, (kind, 'Alt', ev(off))
        page.keyboard.up('Alt')
        there = pull(points['middle'], points['edge'])+pull(points['edge'], points['to'])
        sides = [s['side'] for s in there]
        assert sum(a != b for a, b in zip(sides, sides[1:])) == 1 and sides[-1] == points['side'], (kind, name, sides)
        assert max(s['pieces'] for s in there) > 1, (kind, name)
        # The side of a box has a middle to stand in, the edge of a notebook is too thin for one.
        if kind == 'box' and normal[0]:
            assert abs(ev(off)[0]) < 1e-6, (kind, name, ev(off))
        page.mouse.up()
        settle()
        last = ev(STATE)
        assert last['frame'] and last['side'] == points['side'], (kind, name, last)
        assert ev("!document.body.innerText.includes('Show artwork')"), (kind, name, 'out of view')
        assert ev('cur.undo.length') == undo+1, (kind, name)
        page.keyboard.press('ControlOrMeta+z')
        settle()
        assert ev('JSON.stringify(cur.s.items)') == saved, (kind, name)
        print('PASS built-in', kind, 'over the', name, flush=True)
    assert not errors, errors


def cartons(page):
    """A carton and its lid are one surface: the logo goes over the side and over the top, and opening the lid leaves it in place."""
    ev, settle, scene, errors = start(page)
    shots = environ.get('QA_SHOTS')
    spots = '''normal=>{const m=models[0],r=photo.getBoundingClientRect(),home=flowHome(m,current(),'logo').side
      const s=home.edges.find(e=>e.side.n.dot(new T.Vector3(...normal))>.9).side
      const q=projectOnCanvas(m.localToWorld(s.ex.clone().multiplyScalar((s.L+s.R)/2).addScaledVector(s.ey,(s.U+s.D)/2).addScaledVector(s.n,s.off)))
      const to=[q.x+r.left,q.y+r.top],hit=pick(...to)
      return {side:s.id,to,seen:!!hit&&flowSide(flowNet(m),hit.child,hit.faceId)===s}}'''
    # Some cartons stand and some lie, so the camera goes to where both sides are seen.
    face = '''normal=>{const m=models[0]
      const [a,b]=[flowHome(m,current(),'logo').side.n.clone(),new T.Vector3(...normal)].map(n=>n.transformDirection(m.matrixWorld))
      const c=a.clone().cross(b);if(c.y<-.1||Math.abs(c.y)<=.1&&c.x<0)c.negate()
      const d=a.add(b).addScaledVector(c,.55).normalize()
      Object.assign(cur.s,{angle:Math.atan2(d.x,d.z)/rad,elev:Math.asin(d.y)/rad});redraw()}'''
    # The artwork over the lower edge and on its way round: which sides show it, and how tall it is there.
    round_ = '''()=>{const m=models[0],p=flowPieces(m,current(),'logo')
      return p.list.map(({side,maps})=>[side.n.toArray().map(Math.round).join(),Math.hypot(...maps[0].map.slice(2,4))]).sort()}'''
    for kind in ('boxGift', 'boxMailer', 'boxTuck', 'boxDrawer', 'boxSleeve'):
        for normal in ([1, 0, 0], [0, 1, 0]):
            scene(kind, {'x': 40, 'y': 480, 'sx': .5, 'sy': .5}, {'zoom': .8})
            ev(face, normal)
            settle()
            first, saved, undo = ev(STATE), ev('JSON.stringify(cur.s.items)'), ev('cur.undo.length')
            goal = ev(spots, normal)
            assert goal['seen'], ('the camera does not see the side', kind, normal)
            page.mouse.move(*first['at'])
            page.mouse.down()
            seen = []
            for i in range(1, 17):
                page.mouse.move(*[first['at'][j]+(goal['to'][j]-first['at'][j])*i/16 for j in (0, 1)])
                settle()
                now = ev(STATE)
                assert now['frame'] and all(abs(a-b) <= .01*b for a, b in zip(now['size'], first['size'])), (kind, normal, now)
                seen.append(now)
                if shots and now['pieces'] > 1 and all(s['pieces'] < 2 for s in seen[:-1]):
                    page.screenshot(path=f'{shots}/{kind}-{"side" if normal[0] else "top"}.png')
            page.mouse.up()
            settle()
            sides = [s['side'] for s in seen]
            assert sides[-1] == goal['side'] and sum(a != b for a, b in zip(sides, sides[1:])) == 1, (kind, normal, sides)
            assert max(s['pieces'] for s in seen) > 1 and ev('cur.undo.length') == undo+1, (kind, normal)
            page.keyboard.press('ControlOrMeta+z')
            settle()
            assert ev('JSON.stringify(cur.s.items)') == saved, (kind, normal)
        scene(kind, {'x': 0, 'y': 1120, 'sx': .6, 'sy': 1.2, 'flow': 1}, {'angle': 30, 'elev': 20, 'zoom': .8})
        before, layer, undo = ev(round_), ev("JSON.stringify(current().layers.logo)"), ev('cur.undo.length')
        assert len(before) > 1, (kind, before)
        ev('change(()=>setFold(cur.s,current(),openingOf(current()).half))')
        page.wait_for_function('!!foldOf(models[0])')
        settle()
        after = ev(round_)
        assert [side for side, _ in after] == [side for side, _ in before], (kind, before, after)
        assert all(abs(a-b) <= .01 for (_, a), (_, b) in zip(after, before)), (kind, before, after)
        assert ev("JSON.stringify(current().layers.logo)") == layer, kind
        if shots: page.screenshot(path=f'{shots}/{kind}-open.png')
        assert ev('cur.undo.length') == undo+1
        print('PASS a carton with its lid is one surface:', kind, flush=True)
    assert not errors, errors


if __name__ == '__main__':
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel='chrome')
        for scenario in (run, lids, built_in, cartons):
            page = browser.new_page(viewport={'width': 1440, 'height': 900}, offline=True)
            scenario(page)
            page.close()
        browser.close()
