"""One main light source in every library scene, and the light of saved projects as it was. A fresh Chromium profile, no network."""
from pathlib import Path
from playwright.sync_api import sync_playwright

# [saved light fields, shadow strength, key, card, HDRI] as version 0.3.0 computed them, for one opaque object.
SAVED = [
    [{}, .79, 1, 0, 1],
    [{'look': 'white'}, .68, 1.1964, 1, 1.3102],
    [{'look': 'white', 'power': 0}, 0, 0, 0, 1.3102],
    [{'look': 'white', 'power': 0, 'hdri': 'strip', 'iblPower': 180}, 0, 0, 0, 2.3584],
    [{'look': 'white', 'iblPower': 0}, 1, 1.1964, 1, 0],
    [{'look': 'gallery', 'power': 140}, .7662, 1.425, 1.4, 1.2211],
    [{'look': 'rakecloth'}, 1, 1.2232, 0, .4818],
    [{'look': 'sun', 'iblPower': 40}, .64, 1.6875, 0, .2297],
]


def run(page):
    errors = []
    page.on('pageerror', lambda e: errors.append(e))
    page.goto(Path(__file__).resolve().parents[2].joinpath('index.html').as_uri())
    page.wait_for_function('window.studioStarted', timeout=60000)
    ev = page.evaluate

    both = ev("""()=>Object.entries({samples,variants,sets,covers,featured:featured.map(f=>f.s)}).flatMap(([group,list])=>list.filter(s=>{
      // The lamp and the softbox beside it light the object. The map only fills: an even one or the dark one of bare metal,
      // without a shadow of its own. What keeps its earlier light has a lamp and a weak map, or the map alone.
      // Glass is lit by the long lines of the map: a lamp strong enough to be seen in it whitens the edge, so this one only throws the shadow.
      if(libraryRig(s)==='glass') return !(s.power>0&&s.power<=5) || s.hdri!=='strips' || s.panelPower>0 || !!s.mapShadow
      if(libraryRig(s)) return !(sceneKeyPower(s)>0) || !s.sidePanel || !['roomtone','rim'].includes(s.hdri) || s.iblPower>125 || !!s.mapShadow
      if(s.sidePanel||s.edgePanel) return true
      return sceneKeyPower(s)>0 ? !['roomtone','line'].includes(s.hdri) || s.iblPower>100 || !!s.mapShadow : !(s.iblPower>0) || !s.mapShadow
    }).map(s=>group+': '+s.name))""")
    assert not both, both

    # A set-up is counted from the camera: turned around, the object keeps its light. A box turned to the left mirrors it.
    assert ev("""()=>{
      const seed=samples.find(s=>s.name==='Kraft mailer box'), at=angle=>{const s=copy(seed); s.angle=angle; rigLibraryScene(s,'box'); return [s.direction,s.panelAzimuth].map(a=>((a-angle)%360+540)%360-180)}
      const [a,b,c]=[20,80,-20].map(at)
      return a.every((v,i)=>Math.abs(v-b[i])<.001) && Math.abs(a[1]+c[1])<.001
    }""")

    # The whole library stands on one ground, and an open scene shows that very color from edge to edge.
    other = ev("""()=>[...samples,...variants,...sets,...covers,...featured.map(f=>f.s)].filter(s=>s.bg!==null&&s.ground!==libraryGround).map(s=>s.name+' '+s.ground)""")
    assert not other, other
    assert ev("""()=>{
      beginProject(startScene('box'))
      const c=document.createElement('canvas'); paint(cur.s,c,800)
      const at=(x,y)=>'#'+[...c.getContext('2d').getImageData(x,y,1,1).data].slice(0,3).map(n=>n.toString(16).padStart(2,'0')).join('')
      return [[2,2],[797,2],[2,597],[797,597],[400,2]].every(([x,y])=>at(x,y)===libraryGround)
    }""")

    # The metal of a laptop and of the monitor carries a soft slope, not a white spot. A second color of the body tells its pixels from the screen.
    spots = ev("""()=>samples.filter(s=>products[s.items[0].kind]?.device==='laptop'||s.items[0].kind==='monitor27').map(seed=>{
      const shot=cap=>{
        const s=copy(seed); if(cap) s.items[0].cap=cap
        const c=document.createElement('canvas'); paint(s,c,800)
        return c.getContext('2d').getImageData(0,0,c.width,c.height).data
      }
      const a=shot(), b=shot('#ff0000')
      let body=0, white=0
      for(let i=0;i<a.length;i+=4) if(Math.abs(a[i]-b[i])+Math.abs(a[i+1]-b[i+1])+Math.abs(a[i+2]-b[i+2])>30) {
        body++; if(.2126*a[i]+.7152*a[i+1]+.0722*a[i+2]>240) white++
      }
      return [seed.name,body,white/body]
    })""")
    assert spots and all(body > 5000 and white < .01 for _, body, white in spots), spots

    # A glossy print on a soft body must not stop the frame: the glaze belongs to the print material only.
    assert ev("""()=>{ const s=copy(samples.find(s=>s.items[0].kind==='creamJar')), c=document.createElement('canvas'); paint(s,c,300); return c.width>0 }""")

    # A new design starts from the scene of the library, and an ordinary light choice clears everything the library set.
    assert ev("""()=>samples.every(s=>{
      const made=startScene(s.items[0].kind)
      const same=['look','hdri','power','iblPower','iblAngle','direction','lightCard','softness','mapShadow'].every(k=>made[k]===s[k])
      applyLightPreset(made,'white')
      return same && lightPreset(made)===lighting.white && ['hdri','power','iblPower','iblAngle','direction','lightCard','softness','mapShadow'].every(k=>!(k in made))
    })""")

    # A project saved before this version opens with its own light: nothing is added and every number is the old one.
    result = ev("""async rows=>{
      const s=startScene('mugClassic'), out=[]
      for(const [light] of rows) {
        applyLightPreset(s,'white'); delete s.look; delete s.colorView; s.oldShadow=true // a saved project has no color view and keeps its shadow
        const old=Object.assign(s,light)
        beginProject(JSON.parse(JSON.stringify(old)))
        const rig=studioSettings(cur.s)
        out.push([JSON.stringify(cur.s)===JSON.stringify(old),floorOpacity(cur.s),rig.key,rig.gain,rig.fill])
      }
      return out
    }""", SAVED)
    for [light, *old], [same, *now] in zip(SAVED, result):
        assert same, light
        assert all(abs(a - b) < .001 for a, b in zip(old, now)), (light, old, now)

    # A glass vessel of the library is filled, in its card and in a new design. A saved empty one opens empty.
    # A model without a card is not in the library yet.
    dry = ev("""()=>[...variants,...sets,...covers,...shelfSamples().flatMap(s=>[s,startScene(s.items[0].kind)])].filter(s=>s.items.some(o=>
      !!o.liquid!==takesLiquid(o) || o.liquid && !(o.liquidLevel>0 && o.liquidLevel<100) || o.liquidDispersion)).map(s=>s.name)""")
    assert not dry, dry
    assert ev("""()=>samples.filter(s=>takesLiquid(s.items[0])).every(s=>{
      const old=copy(s); for(const k in old.items[0]) if(k.startsWith('liquid')) delete old.items[0][k]
      beginProject(copy(old))
      return JSON.stringify(cur.s.items)===JSON.stringify(old.items) && !holdsWater(cur.s.items[0])
    })""")

    # The check box empties a new one, and undo fills it again.
    ev("()=>{beginProject(startScene('ampoule')); panel='material'; part=0; inspector()}")
    wet = lambda: ev('holdsWater(cur.s.items[0])')
    assert wet()
    page.evaluate("document.querySelector('[data-do=\"liquid\"]').click()")
    assert not wet()
    ev("run('undo')")
    assert wet()

    # The shadow of an HDRI-only library scene is there, and goes when that light goes.
    assert ev("""()=>{
      const s=startScene('mugClassic'); applyLightPreset(s,'white')
      Object.assign(s,{power:0,mapShadow:true}); beginProject(s)
      const on=floorOpacity(cur.s); cur.s.iblPower=0
      return on>.3 && floorOpacity(cur.s)===0
    }""")
    assert not errors, errors


if __name__ == '__main__':
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(channel='chrome')
        run(browser.new_page(viewport={'width': 1440, 'height': 900}))
        browser.close()
