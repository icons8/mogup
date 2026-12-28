"""Isolated PDF import and settings regression; all model traffic is stubbed."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import json

root = Path(__file__).resolve().parents[2]

def pdf():
    stream = b'BT /F1 20 Tf 40 700 Td (RGB: 17 92 183) Tj ET\n0.1 0.3 0.7 rg 40 450 180 120 re f'
    objects = [b'<< /Type /Catalog /Pages 2 0 R >>', b'<< /Type /Pages /Kids [3 0 R] /Count 1 >>', b'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>', b'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>', b'<< /Length %d >>\nstream\n'%len(stream)+stream+b'\nendstream']
    out=b'%PDF-1.4\n'; offsets=[0]
    for i,obj in enumerate(objects,1):
        offsets.append(len(out)); out+=f'{i} 0 obj\n'.encode()+obj+b'\nendobj\n'
    start=len(out); out+=f'xref\n0 {len(offsets)}\n0000000000 65535 f \n'.encode()
    out+=b''.join(f'{x:010} 00000 n \n'.encode() for x in offsets[1:])
    return out+f'trailer\n<< /Size {len(offsets)} /Root 1 0 R >>\nstartxref\n{start}\n%%EOF'.encode()

def start(page):
    calls=[]; errors=[]; update={'status':'idle'}
    def serve(route):
        path=route.request.url.split('49172/')[-1]
        if path=='agent' and route.request.method=='POST':
            calls.append(route.request.post_data_json)
            return route.fulfill(json={'text':json.dumps({'assets':[{'page':1,'name':'Blue symbol','box':[50,150,400,450]}],'colors':[[17,92,183],[10,20,30]],'fonts':{'heading':'SK Concretica','body':'Roboto'}})})
        if path=='agent': return route.fulfill(json={'codex':'ready','version':'1.0.0','providers':[{'id':'codex','name':'Codex','models':['gpt-6-luna','gpt-6.2-sol']}]})
        if path=='updates/status': return route.fulfill(json=update)
        if path=='updates/install': return route.fulfill(json={'status':'busy'})
        if path=='updates': return route.fulfill(json={'status':'new','latest':'1.1.0'})
        # As the real server answers without a folder of languages.
        if path=='languages': return route.fulfill(json={'own':None,'skipped':[],'shipped':[]})
        if route.request.method!='GET': return route.abort()
        return route.fulfill(path=root/(path or 'index.html'))
    page.route('**/*',serve); page.on('pageerror',lambda e:errors.append(str(e)))
    page.goto('http://127.0.0.1:49172/')
    page.wait_for_function("connections.length===3")
    def click(a):
        loc=page.locator('[data-do="'+a+'"]:visible')
        if a.startswith('openKit:') and not loc.count(): page.locator('[data-do=brandKits]:visible').last.click()
        if a=='set:0' and not loc.count(): page.locator('[data-do="category:1"]:visible').last.click()
        loc.last.click()
    def drop(destination="brand"):
        page.evaluate('''async bytes => {const dt=new DataTransfer();dt.items.add(new File([new Uint8Array(bytes)],'p.pdf',{type:'application/pdf'}));window.dispatchEvent(new DragEvent('drop',{dataTransfer:dt,bubbles:true,cancelable:true}))}''',list(pdf()))
        if page.evaluate("page==='editor'"): page.click(f'[data-import={destination}]')
        page.wait_for_selector('#sceneFromPdf' if destination=='scene' else '#kitFromPdf')
        # A single page is chosen already; with more of them the person picks.
        assert page.locator('.importPages input:checked').count()==1
    return calls,errors,update,click,drop

def run(page):
    calls,errors,update,click,drop=start(page)
    assert page.evaluate("""()=>{
        const slide=(fill,text='')=>{const c=surface(120,80);c.fillStyle=fill;c.fillRect(0,0,120,80);return {text,canvas:c.canvas}}
        const red=slide('#c43b29'),blue=slide('#3d4454'),paper=slide('#eeeeee','Elements and colors of the graphics')
        const palette=presentationPalette([red,blue,paper,red,blue,slide('#ffffff')],[])
        const printed=presentationPalette([slide('#66cdfe','Colors')],['#66ccff'])
        return palette.size===2 && palette.has('#c43b29') && palette.has('#3d4454') && !printed.size
    }""")
    click('settings')
    assert page.locator('[data-role]').count()==5
    assert page.locator('[data-role=scene] option').all_text_contents()==['No AI','Luna 6','Sol 6.2']
    assert page.locator('[data-role=brand] option').all_text_contents()==['Luna 6','Sol 6.2']
    assert page.evaluate("""()=>{
      const other={provider:'other',name:'Other',model:'gpt-6-luna'}
      connections.push(other)
      try { return connectionLabel(connections[1])==='Luna 6 (ChatGPT)' && connectionLabel(other)==='Luna 6 (Other)' }
      finally { connections.pop() }
    }""")
    assert page.locator('#currentChatModel span').text_content()=='Luna 6'
    assert page.locator('#modelOptions button').all_text_contents()==['No AI','Luna 6','Sol 6.2']
    page.select_option('[data-role=brand]','gpt-6.2-sol')
    click('settings:updates'); page.click('#checkVersion')
    page.wait_for_function("document.querySelector('#updateResult').textContent.includes('1.1.0')")
    update.update(status='ready',latest='1.1.0')
    page.wait_for_selector('#installUpdate:visible',timeout=5000)
    page.click('#installUpdate')
    page.wait_for_function("document.querySelector('#updateResult').textContent.includes('save')")
    assert page.evaluate('window.canRestartForUpdate()')
    page.evaluate('dirty=true')
    assert not page.evaluate('window.canRestartForUpdate()')
    page.evaluate('dirty=false')
    page.keyboard.press('Escape')
    # Two unfinished kits survive a restart before any case exists.
    drop(); page.wait_for_function('!dirty && !writing && !failure')
    page.keyboard.press('Escape')
    page.evaluate('''async bytes => {const dt=new DataTransfer();dt.items.add(new File([new Uint8Array(bytes)],'second.pdf',{type:'application/pdf'}));window.dispatchEvent(new DragEvent('drop',{dataTransfer:dt,bubbles:true,cancelable:true}))}''',list(pdf()))
    page.wait_for_selector('#kitFromPdf')
    page.wait_for_function('!dirty && !writing && !failure')
    page.keyboard.press('Escape'); page.reload(); page.wait_for_function('window.studioStarted')
    assert page.evaluate("brandKits.map(k=>k.title).join(',')==='p,second'")
    click('openKit:0'); page.wait_for_selector('#localKit'); page.click('#localKit')
    # In the library the kit opens as a board and starts no case by itself.
    page.fill('[data-kit-font=heading]','Roboto')
    assert page.evaluate("!brief && !dlg.open && kitPage===brandKits[0]")
    page.wait_for_function('!dirty && !writing && !failure')
    page.reload(); page.wait_for_function('window.studioStarted'); click('openKit:0')
    assert page.locator('[data-kit-font=heading]').input_value()=='Roboto'
    click('kitCase'); assert page.evaluate("brief.fonts.heading==='Roboto' && brandKits.length===2")
    click('cancelCase'); page.reload(); page.wait_for_function('window.studioStarted')
    assert page.evaluate('brandKits.length===2')
    click('set:0'); drop('scene'); page.click('#sceneFromPdf')
    page.wait_for_function("frames().some(f=>f.s.items.some(o=>o.pdf))")
    assert not calls
    drop(); page.click('#kitFromPdf')
    page.wait_for_selector('#kitEntries img')
    assert calls[-1]['model']=='gpt-6.2-sol' and calls[-1]['images']
    color=page.locator('#foundColors input[type=color]')
    assert color.count()==2 and color.nth(0).input_value()=='#115cb7' and color.nth(1).input_value()=='#0a141e'
    page.locator('#manualCrop summary').click()
    page.select_option('#cropKind','colors')
    page.locator('#cropArea canvas').scroll_into_view_if_needed()
    canvas=page.locator('#cropArea canvas').bounding_box()
    page.mouse.move(canvas['x']+canvas['width']*.08,canvas['y']+canvas['height']*.42)
    page.mouse.down()
    page.mouse.move(canvas['x']+canvas['width']*.34,canvas['y']+canvas['height']*.56)
    page.mouse.up()
    assert page.locator('#foundColors input[type=color]').count()>2
    color=page.locator('#foundColors input[type=color]').first
    color.fill('#123456'); assert page.locator('#foundColors .hexField').first.input_value()=='#123456'
    assert page.locator('#brandHeading').input_value()=='SK Concretica'
    assert page.locator('#brandBody').input_value()=='Roboto'
    page.click('#toKit')
    assert page.evaluate("brief.colors.includes('#123456') && brief.newAssets.length===1")
    click('finishCase'); page.wait_for_function('!dirty && !writing && !failure')
    assert page.evaluate("project.fonts.heading==='SK Concretica' && project.fonts.body==='Roboto'")
    page.evaluate("addPrint('Test')")
    assert page.evaluate("printFont(current(),selected)==='Roboto' && document.fonts.check('700 16px Roboto','Test')")
    page.wait_for_function('!dirty && !writing && !failure')
    # A new case stays unsaved until the frame is stored through the dialog.
    assert page.evaluate('!!temporary && !projects.includes(project)')
    click('saveInfo'); page.click('#frameChooseCase'); page.select_option('#frameCaseTarget','new')
    page.click('#frameSaveCase [type=submit]')
    page.wait_for_function('!temporary && !dlg.open && !dirty && !writing && !failure')
    index=page.evaluate('projects.indexOf(project)')
    page.reload(); page.wait_for_function('window.studioStarted'); click('project:'+str(index))
    assert page.evaluate("project.brandAssets.length===1 && project.colors.includes('#123456')")
    assert not errors,errors

def closing(page,want):
    """The cross of the desktop app; this page has no desktop side, so its answers are kept here."""
    page.wait_for_function('!dirty && !writing && !failure')
    page.evaluate('window.answers=[]; window.mogupExit={answer:v=>answers.push(v)}; void askBeforeExit(false)')
    page.wait_for_function('want=>answers.at(-1)===want',arg=want)

def asked(page):
    """Closing would lose the import: Mogup asks first, and after Cancel the import goes on."""
    closing(page,'shown')
    assert page.locator('#exitQuestion p').inner_text()=='A PDF for a brand kit is still being read. Closing Mogup will stop it.'
    page.click('#exitQuestion [data-exit=stay]'); page.wait_for_function("answers.at(-1)==='stay'")
    # The button that starts Mogup anew after the graphics card has stopped waits for it too.
    assert page.evaluate('saveBeforeRestart()')=='A PDF for a brand kit is still being read.'

def close_during_import(page):
    calls,errors,update,click,drop=start(page)
    page.wait_for_function('window.studioStarted')
    page.evaluate('''()=>{const original=analyzeBrand; window.waiting=[]; analyzeBrand=async (...args)=>{await new Promise(resolve=>waiting.push(resolve)); return original(...args)}}''')
    # The kit that is being made is not in the list of kits yet. It takes two PDFs, and the second is ready first.
    page.evaluate("createKit(); kitDraft.title='Draft'")
    for n in (1,2):
        page.evaluate("bytes=>void openPdf(new File([new Uint8Array(bytes)],'p.pdf',{type:'application/pdf'}),kitDraft)",list(pdf()))
        page.wait_for_selector('#kitFromPdf'); page.click('#kitFromPdf')
        page.wait_for_function('n=>waiting.length===n',arg=n)
        page.evaluate('dlg.close()')
    assert page.evaluate('!brandKits.includes(kitDraft)')
    asked(page)
    page.evaluate('waiting[1]()'); page.wait_for_function('kitDraft.entries.length===1')
    asked(page)
    page.evaluate('waiting[0]()'); page.wait_for_function('kitDraft.entries.length===2')
    closing(page,'close')
    # Nobody waits for the PDF of a deleted kit.
    page.evaluate("bytes=>void openPdf(new File([new Uint8Array(bytes)],'p.pdf',{type:'application/pdf'}),kitDraft)",list(pdf()))
    page.wait_for_selector('#kitFromPdf'); page.click('#kitFromPdf'); page.wait_for_function('waiting.length===3')
    page.evaluate('dlg.close(); kitDraft=null; markDirty()'); closing(page,'close')
    assert not errors,errors

def background_import(page):
    calls,errors,update,click,drop=start(page)
    page.wait_for_function('window.studioStarted')
    drop(); page.evaluate('''()=>{window.originalBrandAnalysis=analyzeBrand; window.releaseBrand=null; analyzeBrand=async (...args)=>{await new Promise(resolve=>window.releaseBrand=resolve); return originalBrandAnalysis(...args)}}''')
    page.click('#kitFromPdf'); page.wait_for_function('!!window.releaseBrand')
    page.click('#sourceKit [data-do=close]')
    page.evaluate("run('project:0')"); click('grid'); click('frame:0') # The home page does not list the sample case.
    page.wait_for_selector('.kitWorking:visible')
    assert page.evaluate('brandKits.some(k=>brandJobs.has(k))')
    asked(page)
    page.evaluate('window.releaseBrand()')
    page.wait_for_function('brandKits.at(-1).entries && !dirty && !writing && !failure')
    assert page.evaluate("page!=='projects' && !dlg.open && !document.querySelector('.kitWorking')")
    closing(page,'close')
    page.reload(); page.wait_for_function('window.studioStarted'); click('openKit:'+str(page.evaluate('brandKits.length-1')))
    page.wait_for_selector('.kitBoard .kitLogo img')
    # Dropped on the open board, a second PDF joins that kit.
    kits=page.evaluate('brandKits.length'); drop(); page.keyboard.press('Escape')
    assert page.evaluate('brandKits.length')==kits
    click('projects')
    total=len(calls)
    drop(); page.click('#kitFromPdf')
    page.wait_for_selector('.kitBoard .kitLogo img')
    assert page.evaluate('!brief && !dlg.open')
    page.wait_for_function('!dirty && !writing && !failure')
    page.reload(); page.wait_for_function('window.studioStarted'); click('openKit:'+str(page.evaluate('brandKits.length-1')))
    page.wait_for_selector('.kitBoard .kitLogo img')
    assert page.locator('.kitBoard img').count()==1
    click('kitCase')
    page.wait_for_function('!dirty && !writing && !failure')
    page.reload(); page.wait_for_function('window.studioStarted'); click('resumeCase')
    assert page.evaluate('brief.newAssets.length===1 && brief.logo===brief.newAssets[0].img')
    assert len(calls)==total+1
    click('pickScene:mcan');click('finishCase')
    page.wait_for_function('!dirty && !writing && !failure')
    assert page.evaluate("project.mark===project.brandAssets[0] && !!uploads.get(project.mark)")
    page.evaluate("selected='logo'; tool='select'; panel='material'; redraw()")
    before=page.evaluate("({logo:current().logo, transform:JSON.stringify(current().layers.logo)})")
    click('replaceArtwork'); click('replaceKit:'+str(page.evaluate('brandKits.findIndex(k=>k.entries?.length)'))+':0')
    assert page.evaluate("JSON.stringify(current().layers.logo)")==before['transform']
    assert page.evaluate("current().logo")!=before['logo']
    click('undo')
    assert page.evaluate("current().logo")==before['logo']

    assert page.evaluate("""async()=>{
        const c=surface(100,100);c.fillStyle='#ededed';c.fillRect(0,0,100,100)
        c.fillStyle='#cc3322';c.fillRect(40,40,20,20)
        const {img}=await cropBrand({canvas:c.canvas},[100,100,900,900],'Logo','auto')
        c.clearRect(0,0,100,100);c.drawImage(img,0,0)
        return c.getImageData(0,0,1,1).data[3]===0 && c.getImageData(40,40,1,1).data[3]===255
    }""")
    assert page.evaluate("""async()=>{
        const c=surface(100,100);c.fillStyle='#394253';c.fillRect(0,0,100,100)
        c.fillStyle='#c83929';c.fillRect(20,20,20,20)
        c.fillStyle='#fff';c.fillRect(60,60,20,20)
        c.fillStyle='#813e3e';c.fillRect(40,20,1,1)
        const {img}=await cropBrand({canvas:c.canvas},[0,0,1000,1000],'Logo','auto')
        c.clearRect(0,0,100,100);c.drawImage(img,0,0)
        const px=(x,y)=>Array.from(c.getImageData(x,y,1,1).data)
        return px(0,0)[3]===0 && px(25,25)[0]===200 && px(65,65)[0]===255 && px(40,20)[3]>0 && px(40,20)[3]<255
    }""")
    assert page.evaluate("""async bytes=>{
        const file=new File([new Uint8Array(bytes)],'fixture.pdf',{type:'application/pdf'})
        const doc=await loadPdf(file), p=await pdfPage(doc,1,1230)
        await doc.destroy(); p.cropSource=pdfCropSource(file)
        const result=await cropBrand(p,[50,400,400,550],'PDF',false)
        return result.img.width>1200 && result.img.width<=2048 && result.img.height>0
    }""",list(pdf()))
    # A square in the logo must be sampled at the same density along both
    # axes before mipmapping, even on the tall box and a curved print area.
    assert page.evaluate("""()=>['box','book','tag','mugClassic','can','sheetA4','card90'].every(kind=>{
        const [w,h]=textureSize(kind,false)
        const dx=w*printScale(kind)/2048, dy=h/printWindow(kind).height
        return Math.abs(dx/dy-1)<.01 && Math.max(w,h)<=3072 && w*h<=4e6
    })""")
    assert not errors,errors


def direct_logo(page):
    from flow_test import artwork
    page.goto((root/'index.html').resolve().as_uri())
    page.wait_for_function('window.studioStarted')
    def click(action): page.locator('[data-do="'+action+'"]:visible').last.click()
    def upload(name, color):
        with page.expect_file_chooser() as chooser: click('caseFile:logo')
        chooser.value.set_files(artwork(name,color))
        page.wait_for_function('(name)=>brief.image?.filename===name',arg=name)
        page.wait_for_function('!dirty && !writing && !failure')
    click('startCase'); page.fill('#caseName','Demo')
    upload('one.png','#00abcd')
    assert page.evaluate("brandKits.length===1 && brandKits[0].title==='Demo' && brandKits[0].entries[0].uploadId===brief.logo")
    click('pickScene:mcan')
    page.wait_for_function("brief.previews.get('mcan')?.stamp.startsWith(brief.logo+',') && !!brief.previews.get('mcan').src")
    click('pickScene:mcan')
    upload('one.png','#00abcd'); assert page.evaluate('brandKits.length===1')
    # Another logo of the same brand updates its kit instead of adding a twin.
    upload('two.png','#ff0000'); assert page.evaluate('brandKits.length===1 && brandKits[0].entries.length===2 && brandKits[0].entries[0].uploadId===brief.logo')
    page.reload(); page.wait_for_function('window.studioStarted')
    assert page.evaluate('brandKits.length===1 && brandKits[0].entries.length===2')
    click('resumeCase'); click('pickScene:mcan'); click('finishCase')
    page.wait_for_function('!dirty && !writing && !failure')
    click('home'); click('startCase'); click('openKit:0')
    page.wait_for_selector('#kitEntries img'); page.click('#toKit')
    assert page.evaluate('brief.newAssets.length===2')
    click('cancelCase')
    page.evaluate("brandKits=[]; delete projects.find(p=>p.name==='Demo').logoLibraryMigrated; markDirty()")
    page.wait_for_function('!dirty && !writing && !failure'); page.reload(); page.wait_for_function('window.studioStarted')
    page.wait_for_function('window.studioStarted && !dirty && !writing && !failure')
    assert page.evaluate("brandKits.length===1 && brandKits[0].entries[0].uploadId===projects.find(p=>p.name==='Demo').mark")
    page.evaluate('brandKits=[]; markDirty()')
    page.wait_for_function('!dirty && !writing && !failure'); page.reload(); page.wait_for_function('window.studioStarted')
    page.wait_for_function('window.studioStarted')
    assert page.evaluate('brandKits.length===0')

def separate_drafts(page):
    from flow_test import artwork
    page.goto((root/'index.html').resolve().as_uri())
    page.wait_for_function('window.studioStarted')
    def click(action): page.locator('[data-do="'+action+'"]:visible').last.click()
    for name in ['First','Second']:
        click('startCase'); page.fill('#caseName',name); click('cancelCase')
    page.evaluate("reviewBrand([],['#22f5bd'],'New kit',[])")
    page.click('#toKit')
    assert page.evaluate("brief.name==='New kit' && brief.colors[0]==='#22f5bd' && caseDrafts.length===2")
    click('cancelCase')
    page.evaluate("""bytes=>openImportRouter(new File([new Uint8Array(bytes)],'sample.png',{type:'image/png'}))""",
                  list(artwork('sample.png','#22f5bd')['buffer']))
    page.click('[data-import=brand]')
    # The picture lands on a kit board and starts no case.
    page.wait_for_function("kitPage?.entries?.length===1")
    assert page.evaluate("""!brief && brandKits.at(-1).title==='sample' && caseDrafts.length===3 &&
        caseDrafts.slice(1).every(d=>!d.logo && !d.colors.length)""")
    page.wait_for_function('!dirty && !writing && !failure')


if __name__=='__main__':
    with sync_playwright() as p:
        b=p.chromium.launch(channel='chrome')
        separate_drafts(b.new_page(offline=True,viewport={'width':1280,'height':735}))
        run(b.new_page(viewport={'width':1280,'height':735})); background_import(b.new_page(viewport={'width':1280,'height':735})); close_during_import(b.new_page(viewport={'width':1280,'height':735})); direct_logo(b.new_page(offline=True,viewport={'width':1440,'height':900})); b.close()
    print('PASS settings, updates, PDF scene and brand kit, reload')
