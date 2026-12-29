"""A whole brand kit on a case: kit A, kit B, undo and a restart, plus the brand setup of a case that has a kit."""
import json
from io import BytesIO
from PIL import Image, ImageDraw
from pathlib import Path
from playwright.sync_api import sync_playwright
from brand_test import pdf

root = Path(__file__).resolve().parents[2]
STATE = 'JSON.stringify([project.frames.map(f=>f.s),project.mark,project.colors,project.fonts,project.kit])'

SEED = """async () => {
  const logo=(w,h,color)=>{const c=surface(w,h);c.fillStyle=color;c.fillRect(20,20,w-40,h-40);return createImageBitmap(c.canvas)}
  const kit=(title,pics,colors,fonts={},contacts)=>{
    const entries=pics.map(([img,name])=>{const uploadId=storeBrandImage(img,name);return {img,name,uploadId,thumb:assetThumb(uploadId)}})
    const k={id:crypto.randomUUID(),title,entries,colors,fonts,contacts};brandKits.push(k);return k}
  const old=kit('Old Harbor',[[await logo(760,200,'#7a1f1f'),'harbor'],[await logo(400,400,'#7a1f1f'),'harbor-symbol']],['#d9b38c'])
  kit('Northline',[[await logo(700,180,'#0b2a3c'),'northline']],['#68e6ba','#f7c578','#9fd0ff'],{heading:'Georgia',body:'Verdana'},
    {site:'northline.studio',email:'hello@northline.studio',phone:'+1 415 555 0134'})
  kit('Paper Study',[[await logo(500,500,'#5b2cff'),'paper']],['#e1c5ac'],{heading:'Courier New',body:'Arial'},{email:'hi@paperstudy.example'})
  const mine=storeBrandImage(await logo(600,200,'#cc0044'),'my-own')
  const seed=(kind,name)=>{const s=copy(samples.find(v=>v.items[0].kind===kind));s.name=name;return frame(s)}
  const print=(f,id)=>{for(const s of [f.s,f.history[0].s]){const o=s.items[0];clearSampleText(o);o.logo='';o.brandSlot=false;o.counter=1
    o.print1=id;o.layers.print1={...transform(0,560),ink:o.ink,angle:0,sx:1.6,sy:1.6}}return f}
  const list=[seed('bottle','Bottle'),seed('card90','Card'),seed('posterA2','Poster'),print(seed('can','Can'),old.entries[0].uploadId),
    print(seed('box','Box'),old.entries[1].uploadId),print(seed('cup','My cup'),mine)]
  const o=list[2].s.items[0];o.print9='Written by hand';o.layers.print9={...transform(0,700),font:'Inter',ink:0}
  projects.push(project={kind:'case',name:'Launch',opened:Date.now(),frames:list,mark:old.entries[0].uploadId,colors:[],logoLibraryMigrated:true})
  cur=project.last=list[0];markDirty();page='board';redraw()
}"""

# What a frame shows: file of the logo and prints, texts, fonts, colour.
FRAMES = """() => Object.fromEntries(frames().map((f,i)=>{const o=f.s.items[0],file=v=>uploads.get(v)?.filename
  return [['Bottle','Card','Poster','Can','Box','My cup'][i],{color:o.color,logo:file(o.logo)||(isMogupMark(o.logo)?'Mogup':o.logo),prints:extraKeys(o).map(k=>file(o[k])).filter(Boolean),
    texts:extraKeys(o).filter(k=>!uploads.has(o[k])).map(k=>o[k]),fonts:extraKeys(o).filter(k=>o.layers[k].sampleText).map(k=>o.layers[k].font)}]}))"""


# Text of the samples with its ink and place, to see that a kit leaves nothing behind.
INK = "() => frames().map(f=>[f.s.items[0].color,...extraKeys(f.s.items[0]).map(k=>[f.s.items[0][k],f.s.items[0].layers[k].color,f.s.items[0].layers[k].samplePose])])"


# A tone of the mint that leads the test kit.
MINT = "c => Math.abs(oklch.read(c).h-oklch.read('#68e6ba').h)<.25"
GROUND = "() => Object.fromEntries(frames().map((f,i)=>[['Bottle','Card','Poster','Can','Box','My cup'][i] || i,f.s.ground]))"


# Where everything on the grid of a case stands.
LAYOUT = "() => [...document.querySelectorAll('.boardTools,.board .card,.board .card > *')].map(e=>{const r=e.getBoundingClientRect();return [r.x,r.y,r.width,r.height]})"


def picture():
    image = Image.new('RGBA', (320, 300), (0, 0, 0, 0))
    ImageDraw.Draw(image).ellipse((30, 30, 290, 270), fill='#008844')
    out = BytesIO()
    image.save(out, 'PNG')
    return {'name': 'fresh.png', 'mimeType': 'image/png', 'buffer': out.getvalue()}


def run(page):
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.set_default_timeout(10000)
    page.goto((root/'index.html').as_uri())
    ready = lambda: page.wait_for_function('db && render && !dirty && !writing')
    ready()
    ev = page.evaluate

    def pick(name):
        page.click('[data-do=applyKit]')
        page.locator('[data-pick]', has_text=name).click()

    def own_is_kept(now):
        assert now['My cup'] == before['My cup']
        assert 'Written by hand' in now['Poster']['texts']
        assert ev("frames()[2].s.items[0].layers.print9.font") == 'Inter'

    # Without a kit the button leads to the place where one is added.
    ev("beginProject(copy(samples[0]));project.kind='case';page='board';redraw()")
    page.click('[data-do=applyKit]')
    page.wait_for_selector('.kitStart')

    ev(SEED)
    before = ev(FRAMES)
    ev("const f=frames()[3];f.s.ground='#123456';markDirty()")
    grounds_before = ev(GROUND)
    start = ev(STATE)
    layout = ev(LAYOUT)

    # The choice shows a logo, a palette and a name.
    page.click('[data-do=applyKit]')
    card = page.locator('[data-pick]', has_text='Northline')
    assert page.locator('[data-pick]').count() == 3
    assert card.locator('.kitCover img').count() == 1 and card.locator('.kitStrip i').count() == 3
    card.click()

    page.keyboard.press('ControlOrMeta+z')
    assert ev(STATE) == start
    pick('Northline')

    a = ev(FRAMES)
    own_is_kept(a)
    # The case keeps its look: only the pictures change. The undo is in the message.
    assert ev("document.querySelector('#toast').firstChild.data") == 'Brand kit applied. 1 frame kept: it has your own artwork'
    assert not page.locator('.groupBar:not(.leaving)').is_visible() and not page.locator('[data-do^=frameVersions]').count()
    assert page.locator('.boardHelp').inner_text().startswith('The star puts a frame first')
    assert ev(LAYOUT) == layout
    page.click('#toast button')
    assert ev(STATE) == start and not page.inner_text('#toast')
    pick('Northline')
    assert ev(FRAMES) == a
    # Backgrounds of the samples come from the kit too and differ from the product; a picked one stays.
    grounds = ev(GROUND)
    assert grounds['My cup'] == grounds_before['My cup'] and grounds['Can'] == '#123456'
    for name in ('Bottle', 'Card', 'Poster', 'Box'):
        assert ev(MINT, grounds[name]) and grounds[name] != a[name]['color'], grounds
    # One frame is marked as the current one.
    page.mouse.move(5, 5)
    assert ev("[...document.querySelectorAll('.board .card > button')].filter(b=>getComputedStyle(b).outlineStyle!=='none').length") == 1
    for name in ('Bottle', 'Card', 'Poster'):
        assert a[name]['logo'] == 'northline', a[name]
        assert a[name]['color'] == {'Bottle': '#68e6ba'}.get(name, '#ffffff'), a[name]
    assert a['Can']['prints'] == ['northline'] and a['Box']['prints'] == ['northline']
    assert any('hello@northline.studio' in text for text in a['Card']['texts'])
    assert 'Northline' in a['Poster']['texts']
    # Contacts take only the room there is: on a small badge they do not cover the name.
    # A lanyard is a badge without words, so there is nothing to replace on it.
    badges = "samples.filter(s=>products[s.items[0].kind]?.shape==='badge' && extraKeys(s.items[0]).length)"
    assert {'badgeClip', 'badgeEvent'} <= set(ev(badges + '.map(s=>s.items[0].kind)'))
    assert ev("() => " + badges + """.every(s=>{
      const f=frame(copy(s));applyBrand([f],kitBrand(brandKits[1]),()=>project,{set:(o,k,v)=>{o[k]=v}})
      const o=f.s.items[0],box=k=>{const l=o.layers[k],[w,h]=dimensions(o,k);return [l.x-w*l.sx/2,l.y-h*l.sy/2,l.x+w*l.sx/2,l.y+h*l.sy/2]}
      const all=extraKeys(o),mail=all.find(k=>o[k].includes('@')),m=mail && box(mail)
      return m && all.every(k=>{const b=box(k);return k===mail || b[0]>=m[2] || b[2]<=m[0] || b[1]>=m[3] || b[3]<=m[1]})})""")
    assert set(a['Card']['fonts']) == {'Georgia', 'Verdana'}
    after_a = ev(STATE)

    # The second kit replaces the first one completely.
    pick('Paper Study')
    b = ev(FRAMES)
    own_is_kept(b)
    now = ev(GROUND)
    assert now['Can'] == '#123456' and not any(ev(MINT, now[n]) for n in ('Bottle', 'Card', 'Poster', 'Box')), now
    assert b['Can']['prints'] == ['paper'] and b['Box']['prints'] == ['paper']
    for left in ('northline', 'Northline', 'Georgia', 'Verdana', 'harbor'):
        assert left not in str(b), left
    assert set(b['Card']['fonts']) == {'Courier New', 'Arial'}
    assert all('#' in b[name]['color'] and b[name]['color'] not in ('#68e6ba', '#f7c578', '#9fd0ff') for name in b if name != 'My cup'), b
    direct = {name: b[name] for name in b}

    # One undo takes back the last kit. Looking at a frame is not an edit and keeps the undo.
    page.click('[data-do="frame:1"]')
    page.wait_for_function("page==='editor'")
    ev("page='board';redraw()")
    page.keyboard.press('ControlOrMeta+z')
    assert ev(STATE) == after_a
    pick('Paper Study')
    assert ev(FRAMES) == direct

    # A restart keeps the case, and the next kit still knows what the last one brought.
    saved = ev(STATE)
    page.wait_for_function('!dirty && !writing || failure')
    assert not ev('failure'), ev('String(failure)')
    page.reload()
    ready()
    ev("project=projects.find(p=>p.name==='Launch');cur=project.frames[0];page='board';redraw()")
    assert ev(STATE) == saved
    pick('Northline')
    assert ev(FRAMES) == a

    # Kits that have only a part of a brand: nothing of the one before stays in the case or in the ink.
    ev("""() => {brandKits.push({id:'dark',title:'Dark',entries:[],colors:['#111111']},{id:'file',title:'Brandbook_v3_final',entries:[{...brandKits[2].entries[0],name:'Brandbook_v3_final.png'}],colors:[]})
      projects.push(project={kind:'case',name:'Plain',frames:['card90','folderOpen','tote'].map(kind=>frame(copy(samples.find(v=>v.items[0].kind===kind)||samples[0])))});cur=project.frames[0];page='board';redraw()}""")
    plain, grounds = ev(INK), ev(GROUND)
    pick('Dark')
    page.wait_for_selector('#kitLogoFile')
    assert not page.locator('#kitLogoPages').count()
    page.keyboard.press('Escape')
    dark = ev(INK)
    assert dark[0][0] == '#ffffff' and dark != plain
    pick('Brandbook')
    file = ev(INK)
    assert [row[1] for row in file[0][1:]] == [row[1] for row in plain[0][1:]], file[0]
    assert file[0][0] == plain[0][0] and 'Brandbook' not in str(file)
    assert not ev('(project.colors||[]).length')
    assert ev(GROUND) == grounds
    ev("brandKits.splice(3);project=projects.find(p=>p.name==='Launch');cur=project.frames[0];redraw()")

    # From the board of a kit; one case needs no choice.
    ev("projects.splice(0,projects.length,project);brandLibrary(brandKits.find(k=>k.title==='Paper Study'))")
    page.click('[data-do=kitApply]')
    page.click('[data-do=grid]')
    page.wait_for_selector('[data-do=applyKit]')
    assert ev(FRAMES) == direct

    # A new logo in the brand setup: prints change too, the kit of this brand is updated and not doubled.
    ev("brandKits[0].title='A very long name of a brand kit that never ends, Brandbook_v3_final_FINAL.pdf';brandKits[2].title='Launch'")
    page.click('[data-do=brand]')
    page.wait_for_selector('.brandSetup')
    assert ev("(()=>{const s=$('.brandSetup');return s.scrollWidth<=s.clientWidth})()"), 'the brand panel scrolls sideways'
    with page.expect_file_chooser() as chooser:
        page.locator('[data-do="caseFile:logo"]').click()
    chooser.value.set_files(picture())
    page.wait_for_function("uploads.get(brief.logo)?.filename==='fresh.png'")
    page.click('[data-do=finishCase]')
    fresh = ev(FRAMES)
    assert ev('brandKits.length') == 3, ev('brandKits.map(k=>k.title)')
    assert ev("uploads.get(brandKits[2].entries[0].uploadId).filename") == 'fresh.png'
    assert all(fresh[name]['logo'] == 'fresh.png' for name in ('Bottle', 'Card', 'Poster')), fresh
    assert fresh['Can']['prints'] == ['fresh.png'] and fresh['Box']['prints'] == ['fresh.png'], fresh
    own_is_kept(fresh)

    # A single kit is applied at once.
    ev("brandKits.splice(1);page='board';redraw()")
    page.click('[data-do=applyKit]')
    assert not ev('dlg.open') and ev(FRAMES)['Can']['prints'] == ['harbor']
    assert not errors, errors


# What every product of the open frame shows.
GOODS = """() => cur.s.items.map(o=>({kind:o.kind,color:o.color,ground:cur.s.ground,
  art:layerKeys(o).map(k=>uploads.get(o[k])?.filename).filter(Boolean),fonts:extraKeys(o).filter(k=>o.layers[k].sampleText).map(k=>o.layers[k].font)}))"""


def setup(page, shot=lambda name: None):
    """The brand setup of an unsaved frame: a ready kit, Add selected, Apply to case."""
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.set_default_timeout(20000)

    # PDF pages need a real address: the files are served from here, nothing goes to the network.
    def serve(route):
        path = route.request.url.split('49172/')[-1].split('?')[0]
        if route.request.method != 'GET' or path == 'agent' or path.startswith('updates'):
            return route.fulfill(status=404, body='')
        return route.fulfill(path=root/(path or 'index.html'))
    page.route('**/*', serve)
    page.goto('http://127.0.0.1:49172/', timeout=90000)
    page.wait_for_function('window.studioStarted && !dirty && !writing', timeout=60000)
    ev = page.evaluate
    ev("""async bytes => {
      const c=surface(700,180);c.fillStyle='#0b2a3c';c.fillRect(20,20,660,140)
      const img=await createImageBitmap(c.canvas), entry={img,name:'northline',thumb:c.canvas.toDataURL()}
      const pdf=new File([new Uint8Array(bytes)],'tideline.pdf',{type:'application/pdf'})
      brandKits.push({title:'Northline',entries:[entry],colors:['#68e6ba','#f7c578','#9fd0ff'],fonts:{heading:'Georgia',body:'Verdana'},pdf,selected:[1]},
        {title:'Tideline',entries:[],colors:['#115cb7','#e8dfc9','#0a141e'],fonts:{heading:'Georgia'},pdf,selected:[1]})
      markDirty();openTemporaryFrame(sets.find(s=>s.name==='Notebook and bottle') || sets[0])}""", list(pdf()))
    page.wait_for_function('temporary && models.length===cur.s.items.length')
    state = "JSON.stringify([project.frames.map(f=>f.s),project.mark,project.colors,project.fonts,project.brandKit,project.name])"
    start, before = ev(state), ev(GOODS)
    assert len(before) > 1
    shot('start')

    def apply(name):
        ev("run('brand')")
        page.locator('.brandSetup [data-do^="openKit:"]', has_text=name).click()
        page.wait_for_selector('#toKit')
        page.wait_for_function("!$('#toKit').disabled")
        shot(name + '-kit')
        page.click('#toKit')
        page.wait_for_function('brief?.brandKit && !dlg.open')
        shot(name + '-setup')
        page.click('[data-do=finishCase]')
        page.wait_for_function("page==='editor' && !brief")

    apply('Northline')
    first = ev(GOODS)
    # The previews of the setup leave no gap in the numbers, or the next upload would replace the logo.
    assert ev("[...uploads.keys()].every((id,i)=>id==='\\u0000asset'+i)")
    assert page.inner_text('#toast').startswith('Brand kit applied')
    assert all(o['art'] and set(o['art']) == {'northline'} for o in first), first
    assert all(o['color'] in ('#68e6ba', '#ffffff') or o['color'] == ev("kitRoles(project.colors).dark") for o in first), first
    assert ev("!!temporary && !projects.includes(project) && project.fonts.heading==='Georgia' && project.colors.length===3")
    shot('Northline-applied')
    # One undo in the editor takes back the whole kit and stays on the frame.
    page.click('header [data-do=undo]')
    assert ev(state) == start and ev("page==='editor' && !!temporary")
    apply('Northline')
    assert ev(GOODS) == first

    # The kit on the case offers its images and the pages of its PDF.
    ev("selectLayer('object');pickBrandArtwork('Test',()=>{})")
    page.wait_for_selector('#sourceKit [data-asset=page]')
    page.wait_for_function("!document.querySelector('#sourceKit .kitChoice + [role=status]')")
    assert not page.locator('.kitEmpty').count() and page.locator('#sourceKit section').first.locator('[data-asset]').count()
    assert 'northline' in page.inner_text('#sourceKit .kitChoice') and page.locator('[data-asset=page]').count() == 2
    shot('add-from-kit')
    page.keyboard.press('Escape')
    page.click('header [data-do=undo]')
    assert ev(state) == start

    # A kit without a logo says so, applies the rest, and takes the logo from its PDF. All of it is one undo.
    apply('Tideline')
    page.wait_for_selector('#kitLogoPages')
    assert 'no logo' in page.inner_text('dialog h2')
    colored = ev(GOODS)
    assert any(o['color'] in ('#115cb7', '#ffffff', '#0a141e') for o in colored) and not any(o['art'] for o in colored), colored
    shot('no-logo')
    page.click('#kitLogoPages')
    page.wait_for_selector('#cropArea canvas')
    assert page.locator('#toKit').is_disabled()
    canvas = page.locator('#cropArea canvas')
    canvas.scroll_into_view_if_needed()
    box = canvas.bounding_box()
    page.mouse.move(box['x']+box['width']*.05, box['y']+box['height']*.3)
    page.mouse.down()
    page.mouse.move(box['x']+box['width']*.4, box['y']+box['height']*.6)
    page.mouse.up()
    page.wait_for_function("!$('#toKit').disabled")
    shot('crop-logo')
    page.click('#toKit')
    page.wait_for_function('!dlg.open && uploads.has(project.mark)')
    done = ev(GOODS)
    assert all(o['art'] for o in done), done
    # The logo has to be read, so a product may take another color of the kit.
    assert all(o['color'] in ('#115cb7', '#ffffff', '#0a141e') for o in done), done
    assert ev('brandKits[1].entries.length===1 && brandKits[1].entries[0].uploadId===project.mark')
    shot('logo-applied')
    page.keyboard.press('ControlOrMeta+z')
    assert ev(state) == start

    # The setup without a kit never closes silently either.
    ev("run('brand')")
    page.click('[data-do=finishCase]')
    # The message goes away by itself in a few seconds, so it is looked for together with the page.
    page.wait_for_function("page==='editor' && !brief && $('#toast').innerText")
    assert not errors, errors


def next_picture(page):
    """A kit goes on through the brand setup, then the person uploads another picture: the logo stays the logo."""
    page.set_default_timeout(60000)
    page.goto((root/'index.html').as_uri(), timeout=90000)
    page.wait_for_function('db && render && !dirty && !writing')
    ev = page.evaluate
    ev("""async () => {
      const c=surface(300,100);c.fillStyle='#0b2a3c';c.fillRect(0,0,300,100)
      brandKits.push({title:'Northline',entries:[{img:await createImageBitmap(c.canvas),name:'northline',thumb:c.canvas.toDataURL()}],colors:['#68e6ba','#f7c578'],fonts:{}})
      openTemporaryFrame(sets.find(s=>s.name==='Notebook and bottle'))
      run('brand')
      const kit=brandKits[0];mergeBrand(kit.title,{heading:'',body:''},kit.colors,[...kit.entries],kit)}""")
    # The previews of the setup have to be drawn: they are what used to break the numbering.
    # They stand below the first screen of the board and draw when they come into view.
    page.wait_for_function("""() => {
      document.querySelector('.shelf img[data-preview]:not([src])')?.scrollIntoView({block:'center'})
      return brief.previews.size===frames().length}""")
    ev('finishCase()')
    logo = """() => {const c=surface(1,1);c.drawImage(uploads.get(project.mark),0,0,1,1)
      return {pixel:[...c.getImageData(0,0,1,1).data],size:uploads.get(project.mark).width,worn:cur.s.items.every(o=>layerKeys(o).some(k=>o[k]===project.mark))}}"""
    before = ev(logo)
    assert before == {'pixel': [11, 42, 60, 255], 'size': 300, 'worn': True}, before
    ids = ev("""async () => {
      const c=surface(80,80);c.fillStyle='#ff0000';c.fillRect(0,0,80,80)
      return [storeBrandImage(await createImageBitmap(c.canvas),'next'),'\\u0000asset'+uploads.size,[...uploads.keys()]]}""")
    assert ids[0] != ev('project.mark') and ids[1] not in ids[2], ids
    assert ev(logo) == before


def silent(page, shot=lambda name: None):
    """A kit that can change nothing never closes silently: from the case, from its board and from the brand setup."""
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.set_default_timeout(60000)
    page.goto((root/'index.html').as_uri(), timeout=90000)
    page.wait_for_function('db && render && !dirty && !writing')
    ev = page.evaluate
    ev("""async () => {
      const c=surface(300,100);c.fillStyle='#0b2a3c';c.fillRect(0,0,300,100)
      const mine=storeBrandImage(await createImageBitmap(c.canvas),'mine')
      const pdf=new File(['%PDF'],'p.pdf',{type:'application/pdf'})
      brandKits.push({title:'Bare 1',entries:[],colors:[]},{title:'Unread_1',pdf,colors:[]},
        {title:'Colors',entries:[],colors:['#115cb7'],sampled:['#e8dfc9'],fonts:{}})
      const plain=()=>{const s=copy(samples.find(v=>v.items[0].kind==='bottle'));s.items[0].counter=1;s.items[0].print1=mine
        s.items[0].layers.print1={...transform(0,560),ink:0,angle:0,sx:1,sy:1};clearSampleText(s.items[0]);s.items[0].logo='';s.items[0].brandSlot=false;return frame(s)}
      const open=()=>{const s=copy(samples.find(v=>v.items[0].kind==='bottle'));clearSampleText(s.items[0]);return frame(s)}
      for(const [name,make] of [['Own art',plain],['Open',open]]) projects.push({kind:'case',name,opened:Date.now(),frames:[make()],mark:null,colors:[],logoLibraryMigrated:true})
      markDirty()}""")
    state = "JSON.stringify(projects.map(p=>[p.name,p.frames.map(f=>[f.s,f.history.length]),p.mark,p.colors,p.brandKit]))"
    start = ev(state)

    def show(name):
        ev("name=>{if(dlg.open)dlg.close();project=projects.find(p=>p.name===name);cur=project.last=project.frames[0];page='board';run('grid')}", name)

    def from_case(kit):
        page.click('[data-do=applyKit]')
        page.locator('[data-pick]', has_text=kit).click()

    def from_board(kit, case):
        ev("name=>{if(dlg.open)dlg.close();page='projects';temporary=null;brandLibrary(brandKits.find(k=>k.title===name))}", kit)
        page.click('[data-do=kitApply]')
        page.locator('[data-pick]', has_text=case).click()

    def from_setup(kit):
        ev("run('brand')")
        ev("name=>{const k=brandKits.find(k=>k.title===name);reviewBrand(k.entries,k.colors,k.title,[],'',k.fonts,new Set(k.sampled||[]),k)}", kit)
        page.click('#toKit')
        page.wait_for_function('brief?.brandKit && !dlg.open')
        page.click('[data-do=finishCase]')

    def told(*words):
        page.wait_for_selector('dialog[open] h2')
        text = page.inner_text('dialog')
        assert all(word in text for word in words), text
        assert ev(state) == start

    # Nothing in the kit at all.
    show('Open')
    from_case('Bare 1')
    told('no logo', 'have not changed', 'Upload')
    shot('empty-kit')
    from_board('Bare 1', 'Open')
    told('no logo', 'have not changed')
    show('Open')
    from_setup('Bare 1')
    told('no logo', 'have not changed')
    # The setup stays open under the message.
    assert ev('!!brief')
    page.keyboard.press('Escape')
    page.click('[data-do=cancelCase]')
    # The pages of its PDF were never chosen.
    show('Open')
    from_case('Unread_1')
    told('Choose pages')

    # Every frame has the person's own artwork.
    show('Own art')
    from_case('Colors')
    told('Your own artwork')
    shot('own-artwork')
    from_board('Colors', 'Own art')
    told('Your own artwork')
    show('Own art')
    from_setup('Colors')
    told('Your own artwork')
    assert ev('!!brief')
    page.click('#kitKeep')
    page.wait_for_function("!brief && !dlg.open")
    assert ev("project.colors.join()") == '#115cb7,#e8dfc9'
    page.keyboard.press('ControlOrMeta+z')
    assert ev(state) == start

    # Colors without a logo go on from every place, and the kit asks for the logo.
    for put in (lambda: (show('Open'), from_case('Colors')), lambda: from_board('Colors', 'Open'), lambda: (show('Open'), from_setup('Colors'))):
        put()
        page.wait_for_selector('#kitLogoFile')
        assert 'already on the frames' in page.inner_text('dialog')
        assert ev("project.frames[0].s.items[0].color") in ('#115cb7', '#ffffff', ev("kitRoles(project.colors).dark"))
        page.keyboard.press('Escape')
        page.keyboard.press('ControlOrMeta+z')
        assert ev(state) == start
    # A logo from a file finishes the job.
    show('Open')
    from_case('Bare 1')
    page.set_input_files('#kitLogoInput', picture())
    page.wait_for_function("!dlg.open && uploads.has(project.mark) && project.frames[0].s.items[0].logo===project.mark")
    assert not errors, errors


def from_pdf(page, shot=lambda name: None):
    """The whole way: drop a PDF, the agent reads its pages, the kit is ready, Apply brand kit, the products wear it."""
    errors, calls = [], []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.set_default_timeout(60000)
    answers = [
        {'assets': [{'page': 1, 'name': 'Symbol', 'box': [50, 150, 400, 450]}], 'colors': [[17, 92, 183], [232, 223, 201]], 'fonts': {'heading': 'Georgia', 'body': 'Verdana'}},
        {'assets': [], 'colors': [[17, 92, 183]], 'fonts': {}},
        None]

    def serve(route):
        path = route.request.url.split('49172/')[-1].split('?')[0]
        if path == 'agent' and route.request.method == 'POST':
            calls.append(route.request.post_data_json)
            answer = answers[len(calls)-1]
            return route.fulfill(json={'text': json.dumps(answer)}) if answer else route.fulfill(status=500, json={'error': 'No answer'})
        if path == 'agent':
            return route.fulfill(json={'codex': 'ready', 'version': '1.0.0', 'providers': [{'id': 'codex', 'name': 'Codex', 'models': ['gpt-6-luna']}]})
        if route.request.method != 'GET' or path.startswith('updates'):
            return route.fulfill(status=404, body='')
        return route.fulfill(path=root/(path or 'index.html'))
    page.route('**/*', serve)
    page.goto('http://127.0.0.1:49172/', timeout=90000)
    page.wait_for_function("window.studioStarted && connections.some(c=>c.provider==='codex') && !dirty && !writing")
    ev = page.evaluate
    ev("""() => {const set=sets.find(s=>s.name==='Notebook and bottle')
      projects.push({kind:'case',name:'Launch',opened:Date.now(),frames:[frame(copy(set))],mark:null,colors:[],logoLibraryMigrated:true});markDirty()}""")
    look = "() => projects[0].frames[0].s.items.map(o=>({color:o.color,art:layerKeys(o).map(k=>uploads.has(o[k])).some(Boolean)}))"

    def read(name):
        ev("page='projects';brandLibrary()")
        ev("""async ([bytes,name]) => {const dt=new DataTransfer();dt.items.add(new File([new Uint8Array(bytes)],name,{type:'application/pdf'}))
          window.dispatchEvent(new DragEvent('drop',{dataTransfer:dt,bubbles:true,cancelable:true}))}""", [list(pdf()), name])
        page.wait_for_selector('#kitFromPdf')
        shot(name + '-pages')
        page.click('#kitFromPdf')
        page.wait_for_selector('.kitBoard')
        page.wait_for_function('!dlg.open')
        shot(name + '-kit')

    def apply(name):
        ev("project=projects[0];cur=project.last=project.frames[0];page='board';redraw()")
        page.click('[data-do=applyKit]')
        if page.locator('[data-pick]').count():
            page.locator('[data-pick]', has_text=name).click()

    before = ev(look)
    read('Tideline.pdf')
    assert calls[0]['images'] and not page.inner_text('#kitStatus')
    apply('Tideline')
    page.wait_for_function('uploads.has(project.mark)')
    assert page.inner_text('#toast').startswith('Brand kit applied')
    assert all(o['art'] for o in ev(look)) and any(o['color'] in ('#115cb7', '#ffffff') for o in ev(look))
    shot('Tideline-applied')
    page.keyboard.press('ControlOrMeta+z')
    assert ev(look) == before

    # The agent found no logo: the kit says so at once, the rest goes on, and the logo is asked for.
    read('Second.pdf')
    assert 'No logo was found' in page.inner_text('#kitStatus')
    apply('Second')
    page.wait_for_selector('#kitLogoPages')
    assert any(o['color'] == '#115cb7' for o in ev(look)) and not any(o['art'] for o in ev(look))
    page.keyboard.press('Escape')
    page.keyboard.press('ControlOrMeta+z')
    assert ev(look) == before

    # The agent did not answer: what the pages themselves say still makes a kit, and the failure is on it.
    read('Third.pdf')
    assert 'recognized' in page.inner_text('#kitStatus')
    apply('Third')
    page.wait_for_selector('#kitLogoPages')
    assert len(calls) == 3 and not errors, errors


def names(page, shot=lambda name: None):
    """A kit names the frames after the brand and the product. A name a person has given stays; undo brings the old ones back."""
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.goto((root/'index.html').as_uri())
    page.wait_for_function('db && render && !dirty && !writing')
    ev = page.evaluate
    ev("""async () => {
      const kit=async(title,color)=>{const c=surface(700,180);c.fillStyle=color;c.fillRect(20,20,660,140)
        const img=await createImageBitmap(c.canvas);brandKits.push({title,entries:[{img,name:title+' logo',uploadId:storeBrandImage(img,title),thumb:c.canvas.toDataURL()}],colors:[color],fonts:{}})}
      await kit('Mogup','#0b2a3c');await kit('Harbor','#7a1f1f')
      const list=['card90','card90','mugClassic','can','bottle'].map(kind=>frame(copy(samples.find(v=>v.items[0].kind===kind))))
      projects.push(project={kind:'case',name:tr('app.newCase'),opened:Date.now(),frames:list,mark:null,colors:[],logoLibraryMigrated:true})
      cur=project.last=list[0];markDirty();page='board';redraw()}""")
    look = "() => [project.name,...frames().map(f=>f.s.name)]"

    def rename(index, name):
        page.click(f'[data-do="renameFrame:{index}"]')
        page.keyboard.press('ControlOrMeta+a')
        page.keyboard.type(name)
        page.keyboard.press('Enter')

    def pick(name):
        page.click('[data-do=applyKit]')
        page.locator('[data-pick]', has_text=name).click()

    # Even a name that Mogup could have given is the person's own once it is typed.
    rename(3, 'Summer can')
    rename(4, 'Can')
    before = ev(look)
    assert before[4:] == ['Summer can', 'Can'], before
    shot('before')
    pick('Mogup')
    assert ev(look) == ['Mogup', 'Mogup Business card', 'Mogup Business card 2', 'Mogup Classic mug', 'Summer can', 'Can'], ev(look)
    assert ev("frames().every(f=>f.history.every(v=>v.s.name===f.s.name))")
    shot('after')
    page.keyboard.press('ControlOrMeta+z')
    assert ev(look) == before
    # The next kit renames what the first one has named, and a new frame gets its name at once.
    pick('Mogup')
    pick('Harbor')
    assert ev(look) == ['Harbor', 'Harbor Business card', 'Harbor Business card 2', 'Harbor Classic mug', 'Summer can', 'Can'], ev(look)
    ev("run('make:card90')")
    assert ev('cur.s.name') == 'Harbor Business card 3'
    # A kit called after its file has no brand to name, and the old brand does not stay.
    ev("brandKits.push({title:'Brandbook_v3_final',entries:[{...brandKits[0].entries[0],name:'Brandbook_v3_final.png'}],colors:['#123456'],fonts:{}});page='board';redraw()")
    pick('Brandbook')
    assert ev(look)[:4] == ['New case', 'Business card', 'Business card 2', 'Classic mug'], ev(look)
    assert not errors, errors


if __name__ == '__main__':
    with sync_playwright() as p:
        browser = p.chromium.launch(channel='chrome')
        for check in (next_picture, silent, from_pdf, names, setup, run):
            page = browser.new_page(viewport={'width': 1280, 'height': 900})
            check(page)
            page.close()
        browser.close()
    print('PASS a whole brand kit on a case')
