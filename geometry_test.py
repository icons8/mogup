"""Binding clearances and movable laptop lids in the offline Filament editor."""
from pathlib import Path
from playwright.sync_api import sync_playwright
from flow_test import artwork, unfold
from PIL import Image


def run(page):
    errors = []
    page.on('pageerror', lambda e: errors.append(e))
    page.goto(Path(__file__).with_name('index.html').resolve().as_uri())
    page.wait_for_function('window.studioStarted')
    ev = page.evaluate

    def click(key):
        unfold(page, key)
        page.locator(f'[data-do="{key}"]:visible').last.click()

    def reopen(index):
        page.reload()
        page.wait_for_function('window.studioStarted')
        if page.locator('[data-do=allCases]:visible').count():
            page.locator('[data-do=allCases]:visible').first.click()
        page.locator(f'[data-do="project:{index}"]:visible').first.click()
        # A case opens on its frames; the frame opens the editor.
        page.locator('#overview [data-do^="frame:"]:visible').first.click()

    assert ev("""()=>{
      beginProject(startScene('laptopAir'))
      for (const k of ['laptopAir15','laptopPro14','laptopPro16','laptopThinkPad']) run('insert:'+k)
      cur.s.cameraRoll = 17
      draw()
      const prompt = shootSubject(cur.s)
      const five = models.length === 5 && prompt.includes('roll°') &&
        prompt.includes(',17]') &&
        ['laptopAir15','laptopPro14','laptopPro16','laptopThinkPad'].every(k=>prompt.includes(products[k].ref)) &&
        prompt.split('yaw/pitch/roll°').length === 6
      beginProject(shot('Laptop','laptop',0,6))
      draw()
      return five && shootSubject(cur.s).includes(products.laptopAir.ref+' (shape reference only, no logo)')
    }""")

    for kind, count, layers in [('book', 16, 12), ('noteWire', 19, 3)]:
        assert ev("""kind => {
          const m = buildObject(kind)
          m.updateMatrixWorld(true)
          const wires = m.children.filter(c => c.geometry.type === 'TorusGeometry')
          const sheets = m.children.filter(c => !wires.includes(c))
          for (const wire of wires) {
            const {x,y} = wire.position, {radius:r,tube} = wire.geometry.parameters
            for (const side of [-1,1]) {
              const hits = (u,v,list) => new T.Raycaster(new T.Vector3(u,v,6*side),new T.Vector3(0,0,-side)).intersectObjects(list)
              if (new Set(hits(0,y,sheets).map(h => h.object)).size !== sheets.length) return false
              if (hits(x+r,y,sheets).length || !hits(x+r,y,[wire]).length) return false
              if (hits(x+r,y+2*tube,m.children).length || hits(x+r,y-2*tube,m.children).length) return false
            }
            // Torus parameters omit the oval stretch. Trace both rims of the actual mesh.
            const {attributes:{position},parameters:{radialSegments,tubularSegments}} = wire.geometry
            const vertex = i => new T.Vector3().fromBufferAttribute(position,i).applyMatrix4(wire.matrixWorld)
            const size = new T.Box3().setFromObject(wire).getSize(new T.Vector3())
            if (size.z <= size.x) return false
            for (const row of [0, radialSegments/2]) {
              const start = row * (tubularSegments+1)
              for (let i=start; i<start+tubularSegments; i++) {
                const a = vertex(i), b = vertex(i+1)
                const ray = new T.Raycaster(a, b.clone().sub(a).normalize(), 0, a.distanceTo(b))
                if (ray.intersectObjects(sheets).length) return false
              }
            }
          }
          return [wires.length, sheets.length]
        }""", kind) == [count, layers], kind

    assert ev("""()=>[...mogupMarks.values()].every(c=>{
      const pixel = (x,y) => c.getContext('2d').getImageData(x,y,1,1).data[3]
      const scale = c.width===1040 ? 20 : 7.5, y=23*scale+(scale===20 ? 0 : 8)
      return pixel(15*scale,y)===0 && pixel(37*scale,y)===0 && pixel(26*scale,y)===255
    })""")
    assert ev("""()=>[swissBlack, swissAccent, swissWhite].every(id=>{
      const ctx = printImage(id).getContext('2d')
      // At least a third of the 390px symbol must stay clear before the wordmark.
      const occupied = (x,w) => ctx.getImageData(x,0,w,400).data.some(a=>a!==0)
      return ctx.canvas.width===1656 && ctx.canvas.height===400 && !occupied(390,130) && occupied(520,ctx.canvas.width-520)
    })""")
    # Library artwork is measured with its own font, not with a fallback used while loading.
    assert ev("""()=>['Geist', headlineFont].every(f=>document.fonts.check(`600 16px '${f}'`)) && samples.every(s=>{
      const o=s.items[0], fresh=copy(o), p=products[o.kind]
      if (!extraKeys(o).length) return true
      stylePrintSample(fresh, p?.profile || formats[o.kind] ? 2048/printScale(o.kind) : 2048/2.7)
      // The mark on the back of a phone is a picture, not a line of sample text.
      return extraKeys(o).filter(k=>!isRearMark(o,k)).every(k=>o.layers[k].font===(o.layers[k].weight===600 ? headlineFont : 'Geist') && o.layers[k].x===fresh.layers[k].x && o.layers[k].sx===fresh.layers[k].sx)
    })""")
    # Saved cases keep the Arial wordmark, the weight and the line spacing they were made with.
    assert ev("""()=>{
      const o=startScene('sheetA4').items[0]
      o.logo=savedSwiss[0]
      setMaterialColor(o,'color','#000000')
      const old={kind:'sheetA4',print1:'One\\nTwo',layers:{print1:{font:'Inter',sampleText:'One\\nTwo'}}}
      return o.logo===savedSwiss[2] && Math.abs(blockText(old,'print1')[1]-128*1.95)<.01 && /^(bold|700)/.test(measure.font)
    }""")
    styled = ev(r"""()=>samples.filter(s=>{
      const o=s.items[0]
      const slogan=extraKeys(o).find(k=>isSampleText(o,k) && o[k].replace(/\s+/g,' ')==='To mog all mockups')
      if (!slogan) return false
      if (/^(card|badge)/.test(o.kind)) {
        const height=k=>dimensions(o,k)[1]*o.layers[k].sy
        return !o[slogan].includes('\n') && height(slogan)<height('print2')/2
      }
      return o[slogan].split('\n').length===2 && !o[slogan].split('\n').includes('all')
    }).map(s=>s.items[0].kind)""")
    assert set(styled) == {
        'posterA2', 'sheetA3', 'sheetA4', 'sheetA5', 'sheetA6', 'bookletA5', 'flyerDL',
        'book', 'noteWire', 'folderClosed', 'folderPFI', 'card90', 'cardEuro', 'cardUS',
        'cardPortrait', 'cardSquare', 'badgeClip', 'badgeEvent',
    }, styled
    assert ev("""()=>samples.every(s=>{
      const o=copy(s.items[0])
      const number=extraKeys(o).find(k=>o.layers[k].accent)
      if (!number) return true
      const width=2048/printScale(o.kind)
      const bottom=o.kind==='folderPFI' ? 768 : 1152
      const boxes=[]
      for (const k of layerKeys(o)) {
        const {x,y,sx,sy}=o.layers[k], [w,h]=dimensions(o,k)
        // Letters are measured by their ink: a line keeps empty room for tails under its digits.
        const ink={left:0,right:0,top:0,bottom:0}
        if (o.layers[k].sampleText) blockText(o,k,null,ink)
        const l=x-(w/2-ink.left)*sx, r=x+(w/2-ink.right)*sx, t=y-(h/2-ink.top)*sy, b=y+(h/2-ink.bottom)*sy
        if (!(l<r && t<b)) return false
        if (l < -width/2 || r > width/2 || t<0 || b>bottom) return false
        if (boxes.some(a=>l<a.r && r>a.l && t<a.b && b>a.t)) return false
        boxes.push({l,r,t,b})
      }
      for (const [bg,ink] of [[tones.orange,tones.cream],['#ffffff',tones.orange]]) {
        setMaterialColor(o,'color',bg)
        if (o.layers[number].color!==ink || !isSampleText(o,number)) return false
      }
      return true
    })""")
    assert ev("""()=>{
      const can = buildObject('can')
      can.updateMatrixWorld(true)
      const depth = r => new T.Raycaster(new T.Vector3(r,-1,0),new T.Vector3(0,1,0))
        .intersectObjects(can.children)[0].point.y
      return depth(.001) > depth(.35) && depth(.35) > depth(.6) && depth(.6) > .14 &&
        depth(.716) < .001 && depth(.9) > .1 && can.children[2].userData.decalDepth >= depth(.001)-.05
    }""")
    assert ev("""()=>{
      const o = startScene('sheetA4').items[0]
      o.layers.print1.x += 20
      o.layers.print2.color = '#aa1100'
      o.print3 = 'User text'
      clearSampleText(o)
      return o.print1 && o.print2 && o.print3 === 'User text' && !o.print4
    }""")
    # Library previews and newly opened models must agree. A case logo takes precedence.
    assert ev("""()=>samples.every(s=>{
      const o=s.items[0], fresh=startScene(o.kind).items[0]
      if (vialFinishes[o.kind] || products[o.kind]?.shape==='block') {
        // The clear vial opens in a faint warm glass of its own.
        return o.color===(o.kind==='ampoule' ? '#fff3ce' : products[o.kind].color) && isMogupMark(o.logo) && fresh.logo===o.logo &&
          fresh.glass===o.glass && !!printImage(o.logo) && caseScene('m'+o.kind,{mark:'Custom'},0).items[0].logo==='Custom'
      }
      // Bare steel keeps the colour of its own metal.
      const steel=products[o.kind]?.material==='metal' && o.color===products[o.kind].color
      return (o.glass ? o.color==='#ffffff' : steel || Object.values(tones).includes(o.color)) &&
        fresh.color===o.color && fresh.logo===o.logo && !!printImage(o.logo) && startScene(o.kind).ground===s.ground
    })""")
    assert ev("""()=>{
      const colors=new Set(samples.map(s=>s.items[0].color))
      if (!colors.has(tones.orange) || colors.size<9) return false
      if (!sets.every((s,i)=>s.ground===covers[i].ground &&
          (s.items.length===1 || new Set(s.items.map(o=>o.color)).size>1))) return false
      for (const s of [...samples,...variants,...sets]) for (const o of s.items) {
        if (!isMogupMark(o.logo)) return false
        if (o.glass) continue
        const {r,g,b}=new T.Color(o.color)
        const lum=.2126*r+.7152*g+.0722*b
        const white=[mogupWhite,swissWhite].includes(o.logo)
        const luminance=c=>{const {r,g,b}=new T.Color(c); return .2126*r+.7152*g+.0722*b}
        const ratio=ink=>{const a=luminance(ink)+.05,b=lum+.05; return Math.max(a,b)/Math.min(a,b)}
        // The lone symbol is large, so orange and cream may pair up. Everything else reads as text.
        const accent=[mogupAccent,swissAccent].includes(o.logo)
        const pair=accent || o.logo===mogupWhite && [tones.orange,tones.brick].includes(o.color)
        if (ratio(accent?mogupOrange:white?mogupBeige:mogupBrown)<(pair?2.3:4.5)) return false
        for (const k of extraKeys(o)) {
          const layer=o.layers[k]
          if (isRearMark(o,k)) continue
          if (!isSampleText(o,k) || (!layer.accent && layer.color!==(white?mogupBeige:mogupBrown))) return false
        }
      }
      const paper=startScene('sheetA5').items[0]
      if (paper.logo!==swissBlack) return false
      setMaterialColor(paper,'color',tones.orange)
      setMaterialColor(paper,'color','#ffffff')
      if (paper.logo!==swissBlack) return false
      caseItem(paper,{mark:'Custom'},0)
      return paper.logo==='Custom' && paper.layers.logo.x===0 && paper.layers.logo.y===576 && !extraKeys(paper).length
    }""")
    assert ev("""()=>['sheetA4','toteCanvas','phone18Pro','keyHeart','mugGlass'].every(kind=>{
      const o=startScene(kind).items[0]
      caseItem(o,{mark:'Custom',colors:['#657895']},0)
      return o.logo==='Custom' && (isDevice(o) || o.color==='#657895')
    })""")
    # Two mockups side by side never share a backdrop, in any list of the program.
    same = ev("""()=>{
      const root=document.createElement('div'), kept=[landing,category,folder,loadShelf], same=[]
      const lists={start:samples,mockup:variants,set:covers,featured:featured.map(f=>f.s)}
      const read=()=>{
        projectShelf(root)
        for (const list of root.querySelectorAll('.recent,.products,.folderCards')) {
          const grounds=[...list.children].map(b=>(b.dataset.do||'').split(':')).filter(([k])=>k==='folder' || lists[k])
            .map(([k,i])=>(k==='folder' ? folderSample(i) : lists[k][i]).ground)
          // Neighbours across, then the picture below at every number of columns the list gets as the window narrows.
          const columns=list.closest('.homePopular') ? [3,6] : list.matches('.singles') ? [2,3,4,5,6,7]
            : list.matches('.collection') ? [2,3,4,5] : list.matches('.folderCards') ? [2,3,4,5,6] : []
          for (const n of [1,...columns])
            grounds.forEach((g,i)=>{ if (g===grounds[i-n]) same.push([landing,category,folder,n,i,g]) })
        }
        return [...root.querySelectorAll('[data-do^="folder:"]')].map(b=>b.dataset.do.slice(7))
      }
      loadShelf=()=>{}
      landing=true; folder=''; read(); landing=false
      for (category=0; category<categories.length; category++) {
        folder=''
        for (const id of read()) { folder=id; read() }
      }
      ;[landing,category,folder,loadShelf]=kept
      // The Objects panel shows two in a row.
      const popular=Object.keys(popularObjects).map(kind=>samples.find(s=>s.items[0].kind===kind).ground)
      popular.forEach((g,i)=>{ if (g===popular[i-1] || g===popular[i-2]) same.push(['Popular',i,g]) })
      return same
    }""")
    assert not same, f'same backdrops: {same}'
    # A person's logo on an open folder keeps off the fold, the pockets and everything that lies on the folder.
    assert ev("""()=>{
      const place=(mark,w,h)=>{uploads.set(mark,surface(w,h).canvas);return mark}
      const marks=[place('wideMark',800,130),place('squareMark',300,300),place('tallMark',130,800)]
      try {
        // Print units, from the centre of the folder: 1152 is its height.
        const box=o=>{const {x,y,sx,sy}=o.layers.logo,[w,h]=dimensions(o,'logo');return [x-w*sx/2,y-h*sy/2,x+w*sx/2,y+h*sy/2]}
        const set='c'+sets.findIndex(s=>s.items[0].kind==='folderPFI'), {size,spine,pocket}=products.folderPFI, unit=1152/size[1]
        for (const mark of marks) for (const id of ['mfolderPFI',set]) {
          const [o,...others]=caseScene(id,{mark,colors:['#3f48cc']},0).items, [l,t,r,b]=box(o)
          const inner=spine/2*unit, outer=(size[0]+spine/2)*unit
          if (o.logo!==mark || l<-outer || r>-inner || t<0 || b>(size[1]-pocket)*unit) return false
          const scene=productScale(products.folderPFI)*o.scale/unit
          for (const other of others) {
            const [w,h]=productSize(products[other.kind]).map(v=>v*productScale(products[other.kind])*other.scale/2)
            const x=other.x-o.x, z=other.z-o.z
            if (l*scene<x+w && r*scene>x-w && (t-576)*scene<z+h && (b-576)*scene>z-h) return false
          }
        }
        // The agent can put the sheet in either pocket. The logo takes the half that stays free.
        return ['left','right'].every(side=>{
          const plan={create:['folderPFI','sheetA4'],layout:'desk',pocket:{folder:1,sheet:2,side}}
          const x=newAgentScene(plan,{mark:marks[0],colors:[]}).items[0].layers.logo.x
          return side==='left' ? x>0 : x<0
        }) && sets.find(s=>s.items[0].kind==='folderPFI').items[0].layers.logo.x<-600
      } finally { for (const mark of marks) uploads.delete(mark) }
    }""")
    ev("beginProject(startScene('sheetA4'));run('object:0');run('choose:logo')")
    assert page.locator('.printEdit [data-do=replaceArtwork]').first.is_visible()
    assert page.locator('#lettering').count()==0
    page.locator('.printEdit [data-do="remove:logo"]').first.click()
    assert ev('!current().logo')
    page.locator('[data-do="undo"]:visible').first.click()
    assert ev('isMogupMark(current().logo)')
    # The uploads of a sheet stand in Object, and choosing an object leaves an open Material where it is.
    ev("run('object:0');run('tab:item')")
    unfold(page, 'pages')
    with page.expect_file_chooser() as f:
        page.locator('#panel [data-do=pages]').first.click()
    f.value.set_files(artwork('paper.png', '#ff0000'))
    page.wait_for_function('pageImage(current())?.filename==="paper.png"')
    assert ev('!current().logo')
    ev("run('bend:1')")
    # Flipping must move both edges behind the centre, keeping the original print.
    depth = """()=>{
      const surface=models[0].children[0].geometry.userData.surface
      return [.25,.75].map(y=>surface(.5,y).z-surface(.5,.5).z)
    }"""
    assert min(ev(depth)) > .05
    page.locator('.quickActions [data-do="bend:back"]').click()
    assert max(ev(depth)) < -.05
    click('wave:y')
    page.locator('[data-bind="waveY"]').press('End')
    before = ev(depth)
    click('wave:reverse')
    after = ev(depth)
    assert before[0] < before[1] and after[0] > after[1]
    assert abs(before[0]-after[1]) < 1e-5
    page.wait_for_function('!dirty && !writing && !failure')
    index = ev('projects.indexOf(project)')
    reopen(index)
    assert ev("!current().logo && current().bendY===-110 && pageImage(current()).filename==='paper.png'")
    assert ev("current().bendReverse && current().waveY===-100")
    ev("run('object:0')")
    click('wave:off')
    assert max(ev(depth)) < -.05 and not ev("current().waveY")
    page.locator('[data-do=undo]:visible').first.click()
    assert ev("current().waveY===-100")
    click('bend:flat')
    assert ev("Object.keys(flatSheet).every(k=>!current()[k])")

    # Two instances of the same sheet must not share a deformed GPU buffer.
    ev("""()=>{
      beginProject(startScene('sheetA4','form'))
      run('insert:sheetA4')
      run('object:0')
      draw()
    }""")
    click('bend:2')
    assert ev("""()=>{
      const [first,second]=models
      const a=first.children[0].geometry,b=second.children[0].geometry
      const z = g=>g.boundingBox.max.z-g.boundingBox.min.z
      b.computeBoundingBox()
      return z(a)>.3 && z(b)<.01 && first.gpu.paper.vb!==second.gpu.paper.vb &&
        first.item.bendX && first.item.bendY && !second.item.bendX &&
        a.attributes.position.array.every(Number.isFinite) &&
        a.attributes.normal.array.every(Number.isFinite)
    }""")
    page.locator('[data-do=undo]:visible').first.click()
    assert ev('!current().bendX && !current().bendY')
    ev("""()=>{
      beginProject(startScene('sheetA5','form'))
      run('object:0')
      applyScenePatch(checkedPatch({bendX:75,bendY:-95,bendReverse:true,waveX:40,waveY:-60,cameraX:.12,cameraY:-.05,cameraZ:.15}))
      run('saveCam')
      run('fit')
      run('saved:0')
      draw()
    }""")
    assert ev("""()=>{
      const m=models[0],r=photo.getBoundingClientRect()
      const test=(x,y)=>{
        const pt=surfacePoint(m,x,y)
        const hit=pick(pt.x+r.left,pt.y+r.top)
        return hit?.slot===0 && Math.hypot(hit.uv.x-x,hit.uv.y-y)<2
      }
      return cur.s.cameraX===.12 && cur.s.cameraY===-.05 && cur.s.cameraZ===.15 &&
        test(-180,320) && test(0,545) && test(140,720)
    }""")
    page.wait_for_function('!dirty && !writing && !failure')
    index = ev('projects.indexOf(project)')
    reopen(index)
    assert ev('[current().bendX,current().bendY,cur.s.cameraX,cur.s.cameraY,cur.s.cameraZ]')==[75,-95,.12,-.05,.15]
    ev("run('object:0')")
    click('bend:flat')
    assert ev('!current().bendX && !current().bendY')

    # Glass should never intercept hits or change the coordinates of the underlying screen.
    # Only existing projects can still contain the first-generation phone and laptop.
    ev("""window.screenFixture = kind => products[kind] ? startScene(kind) : shot(kind,kind,0,6,{
      items:[{...item(kind,0,false),y:kind==='laptop'?.18:0,pages:['a'],page:0,scroll:0}]
    })""")
    screens = ev("['phone', 'laptop', ...Object.keys(products).filter(k => ['phone','laptop'].includes(products[k].device))]")
    for kind in screens:
        assert ev("""kind=>{
          beginProject(screenFixture(kind))
          const o = current()
          o.logo = ''
          const laptop = (products[kind]?.device || kind)==='laptop'
          for (const angle of [0,38]) {
            Object.assign(cur.s,{angle, elev:laptop?16:7, zoom:.82})
            draw()
            const m=models[0], rect=photo.getBoundingClientRect()
            const glass=m.children.find(c => c.material.slot === 8)
            if (!glass || glass.layers.isEnabled(0) || (laptop && !glass.userData.lid)) return false
            for (const k of [-1,0,1]) {
              const x=k*470/printScale(kind), y=576+k*205
              const p=surfacePoint(m,x,y)
              const hit=pick(rect.left+p.x,rect.top+p.y)
              if (hit?.slot!==0 || hit.layer!=='object' || Math.hypot(hit.uv.x-x,hit.uv.y-y)>3) return false
            }
          }
          return true
        }""",kind),kind

    kinds = ev("['laptop', ...Object.keys(products).filter(k => products[k].device==='laptop')]")
    for kind in kinds:
        assert ev("""kind => {
          beginProject(screenFixture(kind))
          const o = current()
          Object.assign(cur.s, {angle: -15, elev: 24, zoom: .78})
          draw()
          const m = models[0], fixed = () => m.children.filter(p => !p.userData.lid)
            .map(p => p.matrixWorld.toArray()).flat().join()
          const base = fixed(), open = objectFrame(m)
          const height = () => Math.max(...m.shadowShape.points.map(v=>v.y))
          const tall = height()
          for (const a of [0,135,65,90]) {
            o.lidAngle = a
            draw()
            const point = surfacePoint(m,0,576), r = photo.getBoundingClientRect()
            const hit = pick(r.left+point.x,r.top+point.y)
            if (fixed() !== base) return false
            if (!a) {
              if (hit?.slot !== 5 || objectFrame(m).h >= open.h || height() >= tall / 4) return false
            } else if (hit?.slot !== 0 || Math.abs(hit.uv.y-576)>5) return false
          }
          return true
        }""", kind), kind

    ev("beginProject(startScene('laptopAir')); selectLayer('object')")
    control = page.locator('[data-bind=lidAngle]')
    assert control.input_value() == '90'
    with page.expect_file_chooser() as f:
        click('pages')
    f.value.set_files(artwork('screen.png', '#0000ff'))
    page.wait_for_function("pageImage(current())?.filename === 'screen.png'")
    control.press('Home')
    assert ev('current().lidAngle') == 0
    click('undo')
    assert control.input_value() == '90'
    click('redo')
    assert control.input_value() == '0'
    with page.expect_file_chooser() as f:
        click('bodySticker')
    f.value.set_files(artwork('badge.png', '#ff0000'))
    page.wait_for_selector('.printBounds')
    assert ev("""()=>{
      const r = photo.getBoundingClientRect()
      return pick(r.left+frameBox.x,r.top+frameBox.y)?.layer === 'print1'
    }""")
    page.wait_for_function('!dirty && !writing && !failure')
    index = ev('projects.indexOf(project)')
    reopen(index)
    assert ev('current().lidAngle') == 0
    click('export')
    page.locator('[data-export="png"]').click()
    with page.expect_download(timeout=45000) as out:
        page.locator('[data-export="start"]').click()
    with Image.open(out.value.path()) as png:
        pixels = png.convert('RGB').getdata()
        assert sum(r - max(g,b) > 90 for r,g,b in pixels) > 500
        assert sum(b - max(r,g) > 90 for r,g,b in pixels) < 50
    assert not errors, errors


if __name__ == '__main__':
    with sync_playwright() as p:
        browser = p.chromium.launch(channel='chrome')
        run(browser.new_page(viewport={'width': 1440, 'height': 900}, offline=True))
        browser.close()
        print('PASS · binding clearance, lid pose, picking, shadow, slider, undo, closed sticker, reload and PNG')
