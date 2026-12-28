"""The list of mockups on Board: the pictures keep 4:3, do not cover each other, and the list scrolls to the last one.
python qa/case-board/picks.py [folder of another copy of the editor] [folder for pictures]"""
import sys
from pathlib import Path
from harness import CASE, GERMAN, check, chrome, finish

root = sys.argv[1] if len(sys.argv) > 1 else Path(__file__).resolve().parents[2]
shots = Path(sys.argv[2]) if len(sys.argv) > 2 else None
# What is wrong with the list, in words. The checkbox of every picture has to be reachable by scrolling.
WRONG = """()=>{
  const bad=[], picks=[...document.querySelectorAll('.boardPick')], r=e=>e.getBoundingClientRect(), list=document.querySelector('.boardPicks')
  if(!picks.length)bad.push('no pictures')
  picks.forEach((a,i)=>{const p=r(a)
    if(Math.abs(p.width/p.height-4/3)>.03)bad.push(i+' is '+Math.round(p.width)+'x'+Math.round(p.height))
    picks.slice(i+1).forEach((b,j)=>{const q=r(b);if(Math.min(p.right,q.right)-Math.max(p.left,q.left)>1&&Math.min(p.bottom,q.bottom)-Math.max(p.top,q.top)>1)bad.push(i+' covers '+(i+j+1))})})
  picks.forEach((e,i)=>{const box=e.querySelector('input');box.scrollIntoView({block:'nearest'});const q=r(box)
    if(document.elementFromPoint(q.x+q.width/2,q.y+q.height/2)!==box&&!document.querySelector('#chat').contains(document.elementFromPoint(q.x+q.width/2,q.y+q.height/2)))bad.push('checkbox '+i+' is hidden')})
  if(list.scrollWidth>list.clientWidth+1)bad.push('scrolls sideways')
  list.scrollTop=0;document.querySelector('.boardPanel').scrollTop=0;document.querySelector('#overview').scrollTop=0
  return bad.slice(0,4)
}"""
# The window of the owner is 1280x832 with the menu and the title above the page. 125 and 150 % make the same page smaller.
windows = [(1280, 768), (1210, 760), (1440, 900), (1024, 640), (390, 844), (1024, 614), (853, 512), (1152, 720), (960, 600)]
with chrome(root) as editor:
    p = editor()
    for german in (False, True):
        if german: p.evaluate(GERMAN)
        for n in (1, 4, 7, 12, 20, 30):
            for kit in (False, True):
                for pictures in (0, 3):
                    p.evaluate(CASE, dict(n=n, kit=kit, pictures=pictures))
                    p.evaluate("page='board';project.boardView=true;project.folio=false;redraw()")
                    wrong = {}
                    for w, h in windows:
                        p.set_viewport_size({'width': w, 'height': h})
                        got = p.evaluate(WRONG)
                        if got: wrong[f'{w}x{h}'] = got
                    check(f"{'German' if german else 'English'}, {n} frames{', kit' if kit else ''}{', pictures' if pictures else ''}", wrong, {})
                    p.evaluate('projects.shift()')
    p.close()
    if shots:
        shots.mkdir(parents=True, exist_ok=True)
        for w, h, scale in ((1280, 768, 2), (1210, 760, 2), (1440, 900, 1), (390, 844, 2)):
            p = editor(w, h, scale)
            p.evaluate(GERMAN); p.evaluate(CASE, dict(n=7, kit=False, pictures=0))
            p.evaluate("editBoard(project,{frames:project.frames.slice(0,4)});page='board';project.boardView=true;project.folio=false;redraw()")
            p.wait_for_selector('.boardMode[data-ready=all]', state='attached')
            p.add_style_tag(content='#toast{display:none!important}')
            p.screenshot(path=str(shots / f'{w}x{h}.png'), full_page=True)
            p.close()
finish('Pictures')
