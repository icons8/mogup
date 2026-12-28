"""Exercise the editor chat and actual 3D previews with local model replies."""
import base64
import json
import os
from pathlib import Path
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[2]
reviews, replies, unexpected, requested = [], [], [], []
codex = {'id':'codex','name':'Codex','models':['gpt-6.2-sol'],'imageGeneration':True}
external = {'id':'test-cli','name':'Test CLI','models':['text-model'],'textOnly':True}
profiles = {'codex':'ready','providers':[codex,external]}
plan = dict(execute=True, create=['folderPFI','sheetA4','penEntity'], layout='desk',
            pocket=dict(folder=1, sheet=2, side='right', depth=75),
            edits=[dict(object=2, patch=dict(bendY=55)), dict(object=3, desk=[275,0,-6])],
            patch=dict(ground='#F2F1EE', look='studio', elev=52, shadowSharpness=18))
fix = dict(ok=False, patch=dict(angle=28, elev=38, zoom=.86), edits=[dict(object=2, patch=dict(bendY=75))])

def serve(route):
    req = route.request
    path = req.url.split('49172/')[-1]
    if path == 'agent':
        if req.method == 'GET':
            return route.fulfill(json=profiles)
        print("request",len(replies),flush=True)
        requested.append(req.post_data_json)
        images = req.post_data_json['images']
        if images:
            reviews.append(base64.b64decode(images[0]))
        if replies:
            reply = replies.pop(0)
            if reply == 'concurrent':
                page.evaluate("change(s=>s.angle=17)")
                reply = {'ok':True}
            return route.fulfill(json={'text':json.dumps(reply)})
    if req.method != 'GET' or path.startswith('shoot/'):
        unexpected.append(path)
        return route.abort()
    return route.fulfill(path=root/(path or 'index.html'))

with sync_playwright() as pw:
    browser = pw.chromium.launch(headless=True, **({'executable_path':os.environ['MOGUP_TEST_CHROMIUM']} if os.environ.get('MOGUP_TEST_CHROMIUM') else {'channel':'chrome'}))
    page = browser.new_page(viewport={'width':1280,'height':800})
    page.on('pageerror',lambda exc:print('error',exc,flush=True))
    page.set_default_timeout(120000)
    page.route('**/*', serve)
    page.goto('http://127.0.0.1:49172/')
    page.wait_for_function('window.studioStarted && usingCodex()')
    ev = page.evaluate
    def ask(query, *answers):
        print(query,flush=True)
        replies.extend(answers)
        page.fill('#question',query)
        page.click('#send')
        page.wait_for_function("thread().at(-1)?.role==='assistant' && !thread().at(-1).waiting")
        assert not unexpected and not replies, (unexpected, replies, ev('thread().at(-1)?.text'))
        return ev('thread().at(-1).text')
    answer = ask('Build a folder, a bent A4 sheet and a pen. Check the render of the frame.', plan, fix, {'ok':True})
    assert 'checked again' in answer, answer
    assert len(reviews)==2 and reviews[0]!=reviews[1] and all(pic.startswith(b'\xff\xd8') for pic in reviews)
    assert ev("""cur.s.items.map(o=>o.kind).join(',')==='folderPFI,sheetA4,penEntity' &&
        cur.s.items[1].bendY===75 && cur.s.items[1].bendStart===78/297 &&
        cur.s.angle===28 && cur.s.elev===38 && cur.s.zoom===.86""")
    proof = os.environ.get('MOGUP_TEST_EVIDENCE')
    if proof:
        dest = Path(proof); dest.mkdir(parents=True,exist_ok=True)
        (dest/'01-review-before.jpg').write_bytes(reviews[0])
        (dest/'02-review-after.jpg').write_bytes(reviews[1])
        page.screenshot(path=dest/'03-editor.png')
    original = ev('JSON.stringify(cur.s)')
    ask('A matte pen and text on the sheet', dict(execute=True, edits=[
        dict(object=3,patch=dict(glass=True,frost=True,glassBlur=33,ior=146,finishMap='ribs')),
        dict(object=2,patch=dict(layer=dict(createText='Example',x=50,y=40,font='Inter')))]), {'ok':True})
    assert ev("""cur.undo.length===1 && cur.s.items[2].glassBlur===33 && cur.s.items[2].ior===146 &&
              cur.s.items[2].finishMap==='ribs' && Object.values(cur.s.items[1]).includes('Example')""")
    ask('Undo', dict(execute=True, action='undo'))
    assert original == ev('JSON.stringify(cur.s)')
    ask('Change two objects',dict(execute=True, edits=[
        dict(object=1,patch=dict(color='#eeeeee')),dict(object=3,patch=dict(bendY=40))]))
    assert original == ev('JSON.stringify(cur.s)') and ev('cur.undo.length===0')
    ask('Check the render of the frame',dict(execute=True,review=True),dict(ok=False,patch=dict(angle=55)),dict(ok=False))
    ask('Check the view',dict(execute=True,review=True),dict(ok=False,edits=[dict(object=1,remove=True)]))
    assert original == ev('JSON.stringify(cur.s)') and ev('cur.undo.length===0')
    ask('Check the render of the frame',dict(execute=True,generate='frame'))
    ask('Change the angle and check',dict(execute=True,patch=dict(angle=22),review=True),'concurrent')
    assert ev('cur.s.angle===17 && cur.undo.length===1')
    ev("""async ()=>{const ctx=surface(40,40);ctx.fillRect(0,0,40,40)
        brandKits.push({title:'Test',entries:[{img:await createImageBitmap(ctx.canvas),name:'Test'}]})}""")
    ask('Put the Test logo on all objects and check',dict(execute=True,brand=dict(kit='Test',variant=1),review=True),{'ok':True})
    assert ev("cur.s.items.every(o=>uploads.has(o.logo) && o.logo===project.brandAssets[0])")
    before = ev('JSON.stringify(cur.s)')
    ask('Add a pen',dict(execute=True,insert='penMetal'))
    assert ev("cur.s.items.at(-1).kind==='penMetal' && cur.s.items.length===4")
    # The pen lies beside the others, so the camera may step back to show it whole. Nothing else changes.
    changed = ev("before=>{const was=JSON.parse(before),now={...cur.s,items:cur.s.items.slice(0,-1)};return Object.keys({...was,...now}).filter(k=>JSON.stringify(was[k])!==JSON.stringify(now[k]))}", before)
    assert set(changed) <= {'px','py','zoom'} and ev('cur.s.zoom') <= json.loads(before)['zoom'], changed
    ask('Undo adding', dict(execute=True,action='undo'))
    assert ev('JSON.stringify(cur.s)')==before
    # A connected model with neither vision nor an image generator still owns the
    # same editing contract. Route all outbound requests to local fixture replies.
    ev("chooseModel(connections.findIndex(c=>c.provider==='test-cli'))")
    assert ev("!modelCanGenerate() && !JSON.parse(mogupContext()).canReviewImage")
    # A new case needs the open frame saved first.
    ev("{project.kind='case';projects.push(project);temporary=null}")
    old_count, old_reviews = len(requested), len(reviews)
    mixed = dict(execute=True,casePlan=dict(target='new',name='Mixed case',frames=[
        dict(create=plan['create'],layout='desk',pocket=plan['pocket'],edits=plan['edits'],
             patch=dict(direction=41,power=122,ground='#D3E1EE')),
        dict(create='mugClassic',patch=dict(glass=True,frost=True,glassBlur=42,ior=147))]))
    answer = ask('Build two frames: a folder with a sheet and a pen, and separately a matte mug. Set up the light.',mixed)
    assert 'can’t see the frame' in answer, answer
    assert ev("""project.name==='Mixed case' && project.frames.length===2 &&
        project.frames[0].s.items.map(o=>o.kind).join(',')==='folderPFI,sheetA4,penEntity' &&
        project.frames[0].s.direction===41 && project.frames[0].s.power===122 &&
        project.frames[0].s.items[1].bendY===55 && project.frames[1].s.items.length===1 &&
        project.frames[1].s.items[0].ior===147 && project.frames[1].s.items[0].glassBlur===42""")
    before = ev('JSON.stringify(project.frames.map(f=>f.s))')
    # Asked directly, the editor answers without a model request. A model that plans
    # a generation by itself gets the same reason.
    reason = 'Test CLI edits the scene but cannot generate images'
    answer = ask('Generate a background')
    assert reason in answer and len(requested)==old_count+1, answer
    answer = ask('Make the background nicer',dict(execute=True,generate='background'))
    assert reason in answer and ev('JSON.stringify(project.frames.map(f=>f.s))')==before, answer
    assert len(requested)==old_count+2 and len(reviews)==old_reviews and not unexpected
    ev("window.shot=document.createElement('div');shot.innerHTML=shootPanel()")
    assert ev("[...shot.querySelectorAll('.shootSubmit button')].map(b=>b.disabled)")==[True]
    assert reason in ev("shot.querySelector('.shootSubmit').textContent")
    ev("shot.innerHTML=takeStrip()")
    assert ev("shot.querySelector('.shootOpen.noImages').title").startswith(reason+'. Connect GPT or Gemini')
    assert all(r['provider']=='test-cli' and r['model']=='text-model' and not r['images'] for r in requested[old_count:])
    page.wait_for_function('!dirty && !writing && !failure')
    page.reload()
    page.wait_for_function("window.studioStarted && projects.some(p=>p.name==='Mixed case')")
    assert ev("""JSON.stringify(projects.find(p=>p.name==='Mixed case').frames.map(f=>f.s))""")==before
    browser.close()
    print('PASS · scene chat, render correction, undo, validation, conflict and brand kit')
