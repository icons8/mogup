"""A click on a mockup of the board opens its frame. A drag, Escape and the other tiles do not.
python qa/case-board/click.py"""
from pathlib import Path
from harness import CASE, check, chrome, finish

DATA = "()=>JSON.stringify([project.frames.map(f=>[f.s,f.tile,f.show,f.undo.length,f.redo.length,f.history.length]),project.board])"
OPEN = "()=>page==='editor'?frames().indexOf(cur):page"
# The numbers of the frames in the order of the tiles, other tiles by their kind.
TILES = "()=>{const c=boardContent(project);return c.tiles.map(t=>t.type==='mockup'?frames().indexOf(c.frames[t.index]):t.type)}"
SAVED = '!dirty && !writing && !failure'

with chrome(Path(__file__).resolve().parents[2]) as editor:
    # The second page is the first one at 150 %.
    for width, height, scale in ((1280, 768, 1), (853, 512, 1.5)):
        p = editor(width, height, scale)
        ev, at = p.evaluate, f' at {width}x{height}'
        ev(CASE, dict(n=5, kit=True, pictures=0))
        ev("""async()=>{const c=surface(400,300);c.fillRect(0,0,400,300);const id=storeBrandImage(await createImageBitmap(c.canvas),'photo.png')
          project.mark=id;editBoard(project,{frames:[...project.frames.slice(0,4),{...pictureRecord(id,project),key:1}]});boardSteps.delete(project);markDirty();run('project:0')}""")
        def ready(): p.wait_for_selector('.boardMode[data-ready=all]', state='attached')
        def tiles(): return ev(TILES)
        def middle(i):
            r = p.locator('.boardFace').nth(i).bounding_box()
            return r['x'] + r['width'] / 2, r['y'] + r['height'] / 2
        def back():
            ev("()=>run('board')"); ready()
        ready()
        p.wait_for_function(SAVED)
        before, start = ev(DATA), tiles()
        mockups = [i for i, t in enumerate(start) if isinstance(t, int)]
        check('Every kind of tile is there' + at, sorted({t for t in start if isinstance(t, str)}), ['colors', 'image', 'logo'])

        for i in mockups:
            p.mouse.click(*middle(i))
            check(f'A click on tile {i + 1} opens its frame' + at, ev(OPEN), start[i])
            back()
        a, b = mockups[0], mockups[1]
        p.mouse.click(*middle(a), delay=900)
        check('A long press opens it too' + at, ev(OPEN), start[a]); back()
        x, y = middle(a)
        p.mouse.move(x, y); p.mouse.down(); p.mouse.move(x + 2, y + 2); p.mouse.up()
        check('A hand that shook by 2 px opens it' + at, ev(OPEN), start[a]); back()
        for key in ('Enter', 'Space'):
            p.locator('.boardFace').nth(b).focus(); p.keyboard.press(key)
            check(f'{key} opens the frame' + at, ev(OPEN), start[b]); back()
        check('A visit keeps the order and the data' + at, [tiles(), ev(DATA) == before], [start, True])
        check('and leaves nothing to save or undo' + at, ev('()=>[dirty,!!undoBoard(project)]'), [False, False])

        for i, t in enumerate(start):
            if isinstance(t, int): continue
            p.mouse.click(*middle(i)); p.locator('.boardFace').nth(i).focus(); p.keyboard.press('Enter')
            check(f'The {t} opens nothing' + at, ev(OPEN), 'board')
        p.mouse.click(*middle(a), button='right')
        check('The right button opens nothing' + at, ev(OPEN), 'board')
        p.keyboard.press('Escape')

        def drag(to, end):
            x, y = middle(a)
            p.mouse.move(x, y); p.mouse.down(); p.mouse.move(x + 30, y + 10, steps=3); p.mouse.move(*to, steps=5); end()
        def escape(): p.keyboard.press('Escape'); p.mouse.up()
        drag(middle(b), escape)
        check('Escape in a drag changes nothing' + at, [ev(OPEN), tiles()], ['board', start])
        p.mouse.move(*middle(a)); p.mouse.down(); escape()
        check('Escape in a press opens nothing' + at, ev(OPEN), 'board')
        drag((2, height - 2), p.mouse.up)
        check('A tile let go outside the board stays' + at, [ev(OPEN), tiles()], ['board', start])
        drag(middle(a), p.mouse.up)
        check('A tile brought back to its place opens nothing' + at, [ev(OPEN), tiles()], ['board', start])
        drag(middle(b), p.mouse.up)
        swapped = [*start]; swapped[a], swapped[b] = start[b], start[a]
        check('A drag trades two tiles and opens nothing' + at, [ev(OPEN), tiles()], ['board', swapped])
        ready()
        p.mouse.click(*middle(a))
        check('A click after a drag opens the frame that is there now' + at, ev(OPEN), swapped[a])
        ev("()=>{change(s=>{s.items[0].color='#ff0044'})}")
        back()
        check('The order stays after the frame' + at, tiles(), swapped)
        ev('()=>undoBoardView()')
        check('Undo of the board still works' + at, tiles(), start)
        p.locator('.boardFace').nth(a).focus(); p.keyboard.press('ArrowRight')
        moved = tiles(); p.keyboard.press('Escape')
        check('Arrows and Escape work' + at, [moved != start, tiles(), ev(OPEN)], [True, start, 'board'])
        p.close()

    # A board with one mockup and nothing else has no drag, but a slip of the hand is still not a click.
    p = editor()
    p.evaluate(CASE, dict(n=1, kit=False, pictures=0))
    p.evaluate("()=>run('project:0')")
    p.wait_for_selector('.boardMode[data-ready=all]', state='attached')
    i = p.evaluate(TILES).index(0)
    r = p.locator('.boardFace').nth(i).bounding_box(); x, y = r['x'] + r['width'] / 2, r['y'] + r['height'] / 2
    p.mouse.move(x, y); p.mouse.down(); p.mouse.move(x + 60, y, steps=4); p.mouse.up()
    check('One frame: a drag opens nothing', p.evaluate(OPEN), 'board')
    p.mouse.click(x, y)
    check('One frame: a click opens it', p.evaluate(OPEN), 0)
finish('Click')
