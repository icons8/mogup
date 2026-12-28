"""Isolated Chromium + local IndexedDB, real Filament, no services, no user profile.
Usage: python3 qa/library/presentation_test.py [proof-directory]
"""
from pathlib import Path
import sys
from playwright.sync_api import sync_playwright
out=Path(sys.argv[1]).resolve() if len(sys.argv)>1 else None
if out: out.mkdir(parents=True,exist_ok=True)
def workflow(p):
    errs=[]
    p.on('pageerror',lambda e:errs.append(str(e)))
    p.set_default_timeout(16000)
    p.goto((Path(__file__).resolve().parents[2]/'index.html').as_uri())
    ev=p.evaluate
    def snap(id,locator):
        if out: locator.screenshot(path=str(out/(id+'.png')),animations='disabled')
    def check(name,value):
        assert value,name
        print('PASS',name,flush=True)
    E=lambda q:p.locator(q)
    btn=lambda a:E('[data-do="'+a+'"]:visible').first
    p.wait_for_function('db && render && !dirty && !writing')
    check('curated clean-install ranking',ev("""Array.from(document.querySelectorAll('.homePopular [data-do]')).filter(b=>b.classList.contains('product')).slice(0,4).map(b=>samples[+b.dataset.do.split(':')[1]].items[0].kind).join()==='card90,flyerDL,sheetA4,folderPFI'"""))
    check('fresh Home: three materials then popular; the seeded example is not a case',
        E('.homeCases > section > .spread h2').all_text_contents()==['Materials','Popular mockups'] and
        E('.homeCollection .product').count()==3 and not E('.homeCases .homeLead').count())
    p.wait_for_function("Array.from(document.querySelectorAll('.homeCases img')).every(im=>im.complete&&im.naturalWidth)")
    snap('home-empty', E('body'))
    E('.homePopular [data-do="category:0"]').click()
    check('popular leads to the whole catalogue',E('.shelf h1').inner_text()=='All mockups')
    btn('projects').click()
    ev("""async () => {
      const c=surface(140,100);c.fillStyle='#1c4056';c.beginPath();c.moveTo(20,78);c.lineTo(52,18);c.lineTo(68,47);c.lineTo(86,18);c.lineTo(121,78);c.closePath();c.fill()
      const img=await createImageBitmap(c.canvas);const mark=storeBrandImage(img,'mark.png')
      const kit={title:'Northline',entries:[{uploadId:mark,img,thumb:assetThumb(mark),name:'Mark'}],colors:['#163a4b','#68e6ba','#f7c578']};brandKits.push(kit,{title:'Paper Study',colors:['#b797c8','#e1c5ac'],entries:[]})
      const seed=(kind,name,w,h)=>{const s=copy(samples.find(v=>v.items[0].kind===kind));Object.assign(s,{name,w,h});return frame(s)}
      const art=[seed('bottle','Vessel',1200,1500),seed('cup','Porcelain',1600,1000),seed('book','Notes',1200,1200),seed('box','Hidden',1500,1050)]
      art[3].show=false;const destination={name:'Northline / Objects',frames:art,opened:3,mark,colors:kit.colors}
      const first=seed('cup','Studio cup',1300,1000),second=seed('cup','Cobalt',1000,1300)
      first.id='frame-a';second.id='frame-b';first.history[0].receipt=97;second.s.items[0].brandSlot=false;second.s.items[0].color='#5132fe';second.s.items[0].caption='Manual'; second.s.items[0].logo='Original'
      const a={kind:'draft',name:'Studio cup',opened:5,frames:[first]},b={kind:'draft',name:'Cobalt',opened:4,frames:[second]},empty={kind:'draft',name:'Empty',opened:2,frames:[]}
      projects.splice(0,projects.length,destination,a,b,empty);project=destination;cur=art[0];markDirty();redraw()
    }""")
    p.wait_for_function('!dirty&&!writing&&!failure')
    p.reload();p.wait_for_function('db && render && projects.length===4 && !dirty&&!writing')
    check('saved case leads; materials and drafts stay off Home',E('.homeCases > section > .spread h2').all_text_contents()==['Cases','Popular mockups'] and
          E('.homeLead .coverPhoto').count()==3 and E('.homeLead .kitGlyph img').count()==1 and not E('.homeCases .savedCases,.homeCollection').count())
    ev("projects.push({kind:'case',name:'Field Notes',frames:[frame(copy(samples[0]))],opened:1});redraw()")
    check('latest named case leads other owned cases with their real links',
          E('.homeLead .coverStory strong').inner_text()=='Northline / Objects' and E('.homeOtherCases [data-do="project:4"]').inner_text().startswith('Field Notes'))
    p.wait_for_function("Array.from(document.querySelectorAll('.homeCases img')).every(im=>im.complete&&im.naturalWidth)")
    check('popular captions stay above the Home composer at the default laptop size',
          ev("$('.homePopular').getBoundingClientRect().bottom <= $('#chat').getBoundingClientRect().top"))
    snap('home-with-cases',E('body'))
    p.set_viewport_size({'width':420,'height':750})
    check('narrow Home stays inside the shelf',ev("$('.shelf').scrollWidth<=$('.shelf').clientWidth+1"))
    p.set_viewport_size({'width':1280,'height':825})
    E('.homeLead [data-do=myCases]').click()
    check('all cases opens case shelf',E('.shelf h1').inner_text()=='Cases' and E('.shelf .caseLinks .recentCase').count()==2)
    ev("projects.pop();run('projects')")
    check('popular order does not jump with use',ev("samples[+$('.homePopular .product').dataset.do.split(':')[1]].items[0].kind==='card90'"))
    p.wait_for_function("Array.from(document.querySelectorAll('.homeLead img')).every(im=>im.complete&&im.naturalWidth)")
    snap('01-home',E('.homeLead'))
    btn('myDrafts').click()
    check('drafts remain in their own sidebar destination',E('.shelf .caseLinks .recentCase').count()==3)
    p1=btn('project:1');p2=btn('project:2')
    # Begin in the actual gutter to the right of the second card. The heading is outside the selectable grid.
    t1=p1.bounding_box();t2=p2.bounding_box()
    x=t2['x']+t2['width']+4
    p.mouse.move(x,t2['y']+3);p.mouse.down()
    p.mouse.move(t1['x']+4,t1['y']+t1['height']+60,steps=12);p.mouse.up()
    check('pointer marquee selects multiple cards',E('.groupChosen').count()==2)
    p1.focus();p.keyboard.press('Escape')
    p1.click(modifiers=['ControlOrMeta']);p2.focus();p.keyboard.press('Shift+Space')
    check('keyboard range across cards',E('.groupChosen').count()==2)
    snap('02-group',E('.shelf'))
    p2.click(button='right');E('.groupBar:not(.leaving) [data-group=move]').click();E('#caseMoveConfirm').click()
    check('original IDs, history and safe branding',ev("""() => {
      const a=project.frames.find(f=>f.id==='frame-a'),b=project.frames.find(f=>f.id==='frame-b')
      return a&&b&&a.s.items[0].logo===project.mark&&['main','light','dark','accent'].some(k=>kitRoles(project.colors)[k]===a.s.items[0].color)&&a.history[0].receipt===97&&
       b.s.items[0].color==='#5132fe'&&b.s.items[0].caption==='Manual'&&b.s.items[0].logo==='Original'&&project.frames.length===6&&projects.length===2
    }"""))
    E('#toast button').click()
    check('undo restores source containers, frame order and pre-brand scene',ev("projects.length===4 && projects[1].frames[0].id==='frame-a' && projects[1].frames[0].history.length===1 && project.frames.length===4"))
    btn('project:1').click(button='right');E('[data-group=delete]').click();btn('close').last.click()
    check('delete cancellation preserves draft',ev('projects.length===4'))
    btn('project:1').click(button='right');E('[data-group=delete]').click();E('#caseDeleteConfirm').click();E('#toast button').click()
    check('confirmed deletion can be undone',ev("projects[1].frames[0].id==='frame-a'"))
    btn('project:1').click(button='right');E('[data-group=brand]').click()
    if E('[data-pick]').count(): E('[data-pick]').last.click()
    check('standalone apply kit action',ev('projects[1].mark===projects[0].mark && projects[1].frames[0].s.items[0].logo===projects[0].mark'))
    E('#toast button').click()
    btn('brandKits').click()
    check('kit with logo and colors and initials-only fallback',E('#brandLibrary .kitCover img').count()==1 and E('#brandLibrary .kitCover b').count()==1 and E('#brandLibrary .kitStrip i').count()==5)
    snap('03-kit',E('.shelf'));btn('openKit:0').click()
    check('a kit opens as a board and starts no case',E('.kitBoard .kitLogo img').count()==1 and E('.kitPalette [data-kit-color]').count()==3 and ev('!brief && !dlg.open'))
    ev("page='board'; project=projects[0];cur=project.frames[0];project.folio=true;redraw()")
    check('clean portfolio, order and visibility from actual case',ev("""() => {
      const b=$('.portfolio');return Array.from(b.querySelectorAll('.folioPhoto img')).map(el=>el.alt).join()==='Vessel,Porcelain,Notes'&&!b.innerText.trim()&&
      !b.querySelector('small,span,.ico,.spread')&&b.querySelectorAll('button').length===3
    }"""))
    snap('04-portfolio',E('#overview'))
    ev("project.frames.push(...Array.from({length:11},(_,i)=>{const f=copy(project.frames[i%3]);f.s.name+=' / '+i;return f}));overview()")
    check('many frames wrap without hidden cards or captions',E('.folioPhoto').count()==14 and not E('.portfolio').inner_text().strip())
    ev("project.frames.splice(4);overview()")
    p.set_viewport_size({'width':420,'height':750})
    narrow_layout="""() => {const b=$('.portfolio'),r=b.getBoundingClientRect();return b.scrollWidth<=Math.ceil(r.width)+1&&
    Array.from(b.querySelectorAll('img')).every(i=>Math.abs(i.getBoundingClientRect().width/i.getBoundingClientRect().height-i.width/i.height)<.03)}"""
    p.wait_for_function(narrow_layout)
    check('narrow width and image proportions',ev(narrow_layout))
    snap('05-portfolio-narrow',E('#overview'))
    p.set_viewport_size({'width':1280,'height':825})
    btn('grid').click()
    check('grid retains hide, order, main and version controls',E('.board:not(.portfolio) [data-do="show:0"]').count() and E('.board [data-do="right:0"]').count())
    # Older saved photo versions need not have recorded reference lists.
    ev("const archived=copy(project.frames[0].history[0]);archived.shoot={model:'old'};project.frames[0].history.push(archived);overview()")
    # Versions live in the editor under History, not on the grid.
    btn('frame:0').click();btn('history').click();btn('version:1').click()
    check('historical version opens without optional reference metadata',E('#versionPreview img').is_visible() and not errs)
    btn('close').click();ev('project.frames[0].history.pop()');btn('board').click()
    # Check actual board selection and transfer to a case without a brand:
    ev("projects.push({name:'Plain',frames:[frame(copy(samples[0]))]});markDirty();overview()")
    btn('frame:0').click(modifiers=['ControlOrMeta']);btn('frame:1').click(modifiers=['ControlOrMeta'])
    E('.groupBar:not(.leaving) [data-group=move]').click();E('#caseMoveConfirm').click()
    check('frame-level transfer into unbranded case leaves scenes untouched',ev("page==='board' && project===projects[0] && project.frames.includes(cur) && projects.at(-1).frames.length===3 && projects[0].frames.length===2 && projects.at(-1).frames[1].history.length===1"))
    E('#toast button').click()
    btn('frame:0').focus();p.keyboard.press('ControlOrMeta+a');E('.groupBar:not(.leaving) [data-group=move]').click();E('#caseMoveConfirm').click()
    check('moving all frames keeps explicit empty case and board route',ev("page==='board' && project===projects[0] && project.frames.length===0 && projects.at(-1).frames.length===5"))
    E('#toast button').click();ev("projects.pop();markDirty()")
    btn('home').click();btn('myDrafts').click()
    btn('project:1').click(modifiers=['ControlOrMeta']);btn('project:2').click(modifiers=['ControlOrMeta'])
    E('.groupBar:not(.leaving) [data-group=move]').click();E('#caseMoveConfirm').click();p.wait_for_function('!dirty&&!writing&&!failure');p.reload()
    p.wait_for_function("db&&render&&projects.length===2&&!dirty&&!writing")
    check('bulk move survives real IndexedDB reopen without duplicates',ev("projects[0].frames.filter(f=>f.id==='frame-a').length===1 && projects[0].frames.find(f=>f.id==='frame-a').history[0].receipt===97"))
    ev("const one=projects[0];one.frames=one.frames.slice(0,1);one.last=one.frames[0];redraw()")
    check('1-frame case cover never fabricates extra photos',E('.coverPhoto').count()==1)
    check('zero renderer exceptions',not errs)
with sync_playwright() as pw:
    b=pw.chromium.launch(channel='chrome',args=['--enable-unsafe-swiftshader'])
    p=b.new_page(offline=True,viewport={'width':1280,'height':825},device_scale_factor=1)
    workflow(p)
    b.close()
