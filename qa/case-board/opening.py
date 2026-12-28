"""A case opens on Board, and the view a person picked stays while they go to a frame and back.
python qa/case-board/opening.py"""
from pathlib import Path
from harness import CASE, GERMAN, check, chrome, finish

VIEW = "page!=='board'?page:project.boardView?'board':project.folio?'portfolio':'grid'"
# Everything the case keeps, except the view and the time of the last visit, which every opening writes.
DATA = "()=>JSON.stringify(projects.map(({folio,boardView,opened,...p})=>p),(k,v)=>k==='img'||k==='thumb'?undefined:v)"
SAVED = '!dirty && !writing && !failure'

with chrome(Path(__file__).resolve().parents[2]) as editor:
    p = editor()
    ev = p.evaluate
    def click(action): p.locator(f'[data-do="{action}"]:visible').first.click()
    def open_case(): ev("()=>run('project:0')")

    ev(CASE, dict(n=7, kit=True, pictures=0))
    ev("()=>{run('projects');run('myCases')}")
    p.locator('.shelf [data-do="project:0"]:visible').first.click()
    check('A case of My cases opens on Board', ev(VIEW), 'board')
    check('Board, Grid, Portfolio', ev("()=>[...document.querySelectorAll('#overview .seg')[0].querySelectorAll('button')].map(b=>b.dataset.do)"), ['boardView', 'grid', 'folio'])
    check('Only Board is on', ev("()=>[...document.querySelectorAll('#overview .seg')[0].querySelectorAll('.on')].map(b=>b.dataset.do)"), ['boardView'])
    p.locator('[data-do=boardView]').focus()
    p.keyboard.press('Tab')
    check('Tab goes from Board to Grid', ev('()=>document.activeElement.dataset.do'), 'grid')
    p.keyboard.press('Enter')
    check('Enter opens Grid', ev(VIEW), 'grid')

    for view, frame in (('grid', "()=>run('frame:1')"), ('folio', '()=>selectFrame(frames()[1])'), ('boardView', '()=>selectFrame(frames()[1])')):
        name = {'grid': 'grid', 'folio': 'portfolio', 'boardView': 'board'}[view]
        click(view)
        ev(frame)
        check(f'A frame opens from {name}', ev(VIEW), 'editor')
        click('board')
        check(f'Frames goes back to {name}', ev(VIEW), name)
    click('folio')
    click('home')
    open_case()
    check('The next visit starts on Board', ev(VIEW), 'board')
    ev(CASE, dict(n=2, kit=False, pictures=0))
    ev("()=>{page='projects';overview();run('project:1')}")
    click('grid')
    open_case()
    check('Another case starts on Board', ev(VIEW), 'board')
    ev("()=>{run('project:1');shootAction('openPortfolio')}")
    check('A finished series opens Portfolio', ev(VIEW), 'portfolio')
    ev('()=>selectFrame(frames()[0])')
    click('board')
    check('and stays there after a frame', ev(VIEW), 'portfolio')

    # From the keyboard, a restart and a project of 0.3.0, where the view is false or is not there.
    ev('()=>{projects.splice(0,1);const p=projects[0];delete p.boardView;delete p.folio;markDirty()}')
    p.wait_for_function(SAVED)
    p.reload()
    p.wait_for_function('window.studioStarted && !!db')
    ev('async()=>{await window.studioStarted}')
    before = ev(DATA)
    ev("()=>run('myCases')")
    p.locator('.shelf [data-do="project:0"]:visible').first.focus()
    p.keyboard.press('Enter')
    check('A case of 0.3.0 opens on Board from the keyboard', ev(VIEW), 'board')
    p.wait_for_selector('.boardMode[data-ready=all]', state='attached')
    check('Looking at Board changes nothing in the case', ev(DATA) == before)
    check('and leaves no step to undo', ev('()=>undoBoard(project)') or False, False)
    p.wait_for_function(SAVED)
    p.reload()
    p.wait_for_function('window.studioStarted && !!db')
    ev('async()=>{await window.studioStarted}')
    check('The stored case is the same', ev(DATA) == before)
    ev("()=>{projects[0].boardView=false;projects[0].folio=false}")
    open_case()
    check('A case with the view set to false opens on Board', ev(VIEW), 'board')

    # Frames taken out of the portfolio are not on the board of a case of 0.3.0, so an empty sheet would hide them.
    ev(CASE, dict(n=3, kit=True, pictures=0))
    ev('()=>{for(const f of projects[0].frames)f.show=false;visitedCase=null}')
    hidden = ev(DATA)
    open_case()
    check('A case with all frames out of the portfolio opens on Grid', ev(VIEW), 'grid')
    check('with the three frames in sight', p.locator('#overview .card:visible').count(), 3)
    ev("()=>run('frame:1')")
    click('board')
    check('Frames goes back to Grid', ev(VIEW), 'grid')
    ev('()=>{project.last=projects[0].last=projects[0].frames[0]}')
    check('and the case is the same', ev(DATA) == hidden)
    click('boardView')
    check('Board opens by its button', ev(VIEW), 'board')
    ev('()=>{projects[0].frames[2].show=true}')
    open_case()
    check('One frame in the portfolio is enough for Board', ev(VIEW), 'board')

    ev("()=>{projects.unshift({kind:'case',name:'Empty',frames:[]});run('project:0')}")
    check('An empty case opens on Board', ev(VIEW), 'board')
    check('with a way to add a frame', p.locator('.boardEmpty [data-do=newFrame]').is_visible())
    ev("()=>{const f=frame(copy(samples[0])),o=f.s.items[0];o.print1='Gone';o.layers.print1={...transform(0,0),font:'Nowhere Sans',ink:0};projects.unshift({kind:'case',name:'Font',frames:[f]});run('project:0')}")
    check('A case with one frame and a lost font opens on Board', ev(VIEW), 'board')
    p.wait_for_selector('.boardMode[data-ready=all]', state='attached')
    ev("()=>{run('projects');run('startCase')}")
    ev("()=>{const s=samples.slice(0,3);brief.name='New';brief.picked=new Set([...document.querySelectorAll('[data-do^=\"pickScene:\"]')].slice(0,3).map(b=>b.dataset.do.split(':')[1]));finishCase()}")
    check('A new case opens on Board', ev(VIEW), 'board')

    # The switch is on the page without a scroll, in German too.
    ev(GERMAN)
    ev(CASE, dict(n=7, kit=True, pictures=3))
    ev("()=>run('project:0')")
    for w, h in ((1280, 768), (1210, 760), (1440, 900), (1024, 640), (390, 844), (853, 512)):
        p.set_viewport_size({'width': w, 'height': h})
        check(f'Board, Grid and Portfolio are in sight at {w}x{h}', ev("""()=>['boardView','grid','folio'].every(k=>{
          const e=document.querySelector('#overview [data-do='+k+']'),r=e.getBoundingClientRect()
          return r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight&&e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))})"""))
        check('and the panel with pictures does not scroll sideways', ev("""()=>document.querySelectorAll('.imageRows li').length===3&&
          ['.boardPanel','.imageRows','#overview'].every(s=>{const e=document.querySelector(s);return getComputedStyle(e).overflowX==='visible'||e.scrollWidth<=e.clientWidth})&&document.documentElement.scrollWidth<=innerWidth"""))
finish('Opening')
