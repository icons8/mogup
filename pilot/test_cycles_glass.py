import ast, json, math, types, unittest
from pathlib import Path
SOURCE=Path(__file__).with_name('cycles.py').read_text('utf-8')
FOV=26

def wall(gloss,blur=0,haze=0):
    """How rough editor_lens() of cycles.py makes the glass and how much milk it adds."""
    lens=next(n for n in ast.parse(SOURCE).body if getattr(n,'name',None)=='editor_lens')
    want=('share','soft','hazy',"out.inputs['Roughness'].default_value")
    lines=sorted((n for n in ast.walk(lens) if isinstance(n,ast.Assign) and ast.unparse(n.targets[0]) in want),key=lambda n:n.lineno)
    scope=dict(math=math,strong=2.5,s={'fov':FOV},lens={'haze':haze},m={'rough':.055+(100-gloss)*.005,'blur':blur},
        out=types.SimpleNamespace(inputs={'Roughness':types.SimpleNamespace()}))
    code=ast.Module([n for n in ast.parse(SOURCE).body if getattr(n,'name',None)=='smooth']+lines,[])
    exec(compile(code,'cycles.py','exec'),scope)
    return scope['out'].inputs['Roughness'].default_value,scope['hazy']

def left(width,milk):
    """Contrast of stripes 1/13 of the frame wide behind glass that spreads a point over `width` of the frame."""
    return math.exp(-(math.pi*width*13)**2/2)*(1-milk)

class Num:
    """The Term of cycles.py on plain numbers, enough for as_editor()."""
    ops=dict(MAXIMUM=max,MINIMUM=min,POWER=pow,SQRT=lambda a:a**.5,GREATER_THAN=lambda a,b:float(a>b),
        LESS_THAN=lambda a,b:float(a<b),EXPONENT=math.exp)
    def __init__(self,*v): self.v=v
    def op(self,name,*args):
        if name=='CROSS_PRODUCT':
            (a,b,c),(x,y,z)=self.v,args[0].v
            return Num(b*z-c*y,c*x-a*z,a*y-b*x)
        if name=='LENGTH': return Num(math.hypot(*self.v))
        args=[a.v if isinstance(a,Num) else a if isinstance(a,tuple) else (a,) for a in args]
        size=max(len(self.v),*map(len,args),1)
        return Num(*[self.ops[name](*(a[i%len(a)] for a in (self.v,*args))) for i in range(size)])
    ops.update(ADD=lambda a,b:a+b,MULTIPLY=lambda a,b:a*b,ABSOLUTE=abs,ARCSINE=math.asin,SINE=math.sin,COSINE=math.cos,
        SIGN=lambda a:float((a>0)-(a<0)))
    def __add__(self,b): return self.op('ADD',b)
    def __mul__(self,b): return self.op('MULTIPLY',b)
    __radd__,__rmul__=__add__,__mul__
    def __sub__(self,b): return self+b*-1.
    def __rsub__(self,b): return self*-1.+b
    socket=None
    def unit(self): return self*(1/math.hypot(*self.v))
    def xyz(self): return [Num(a) for a in self.v]
    def dot(self,b): return Num(sum(x*y for x,y in zip(self.v,getattr(b,'v',b))))
    def vec(self,*v): return Num(*[a.v[0] if isinstance(a,Num) else a for a in v])
    def mix(self,b,t): return self+((b if isinstance(b,Num) else Num(*b))-self)*t
    def step(self,a,b):
        t=((self-a)*(1/(b-a))).op('MAXIMUM',0.).op('MINIMUM',1.)
        return t*t*(3.-t*2.)

GRADE={'exposure':-.995,'contrast':.952,'saturation':1.045,'toe':1.998,'mid':.039,'highlights':1.97}
def editor_view(c):
    """The curve of the editor, see neutralGrade in renderer.js."""
    c=[(x*2**GRADE['exposure']/.18)**GRADE['contrast']*.18 for x in c]
    grey=.2126*c[0]+.7152*c[1]+.0722*c[2];mid=GRADE['mid']
    c=[max(0,grey+(x-grey)*GRADE['saturation']) for x in c]
    return [(x/mid)**GRADE['toe']*mid if x<=mid else (x-mid)*GRADE['highlights']+mid for x in c]
def render_view(c):
    """Khronos PBR Neutral, the view of a render with glass."""
    low=min(c);c=[x-(low-6.25*low*low if low<.08 else .04) for x in c];peak=max(c)
    if peak<.76: return c
    top=1-.24**2/(peak-.52);g=1-1/(.15*(peak-top)+1)
    return [x*top/peak*(1-g)+top*g for x in c]

ROOM=(.9,.9,.9)
def front(x,y,level=1.,stain=(.1,.6,1.8),lining=0.):
    """open_front() of cycles.py at one point of a mug of radius 1, seen from a little above."""
    back=Num(0.,.2,1.).unit();at=Num(x,y,math.sqrt(max(0,1-x*x)));n=Num(at.v[0],0.,at.v[2])
    def node(tree,kind):
        # A turn gives back what it is given: the mug stands upright at the origin.
        turn=types.SimpleNamespace(default_value=None)
        # A solid handle bends the ray by itself, the body does not ask. The lamp stands in front.
        out=dict(NewGeometry={'Position':at},Attribute={'Fac':Num(lining)},VectorMath={'Vector':back*-1.},CombineXYZ=[Num(0.,.6,.8)])
        return types.SimpleNamespace(inputs=dict.fromkeys((0,1,'Vector','Scale'),turn),outputs=out.get(kind,[turn]))
    scope=dict(math=math,json=json,node=node,link=lambda *a:None,aim_holo=lambda *a:None,holo_keys=[],Term=lambda tree,v:v if isinstance(v,Num) else Num(*v.default_value),
        surface_vectors=lambda tree:(n,back),soft_map=lambda *a:Num(*ROOM),studio_card=lambda *a:None,
        grouped=lambda tree,key,build,*terms:build(tree,*terms),s={'mapLight':1.,'backgroundLinear':ROOM,'rig':{'axis':0}})
    names=('smooth','open_front')
    exec(compile(ast.Module([d for d in ast.parse(SOURCE).body if getattr(d,'name',None) in names],[]),'cycles.py','exec'),scope)
    lens=dict(rim=(2.4,.06),reach=2.4,block=.1,axis=(0,1,0),origin=(0,0,0),room=ROOM,haze=0,level=level,stain=stain)
    return scope['open_front'](None,dict(lens=lens,ior=1.5,rough=.055,reflect=1.,absorb=(0,0,0)),Num(y))

class Glass(unittest.TestCase):
    def test_the_second_item_finds_every_function(self):
        # The items are built in a loop at the top level: a variable of a function's name breaks the glass that comes after.
        body=ast.parse(SOURCE).body
        functions={n.name for n in body if isinstance(n,ast.FunctionDef)}
        stored={x.id for n in body if not isinstance(n,(ast.FunctionDef,ast.ClassDef)) for x in ast.walk(n) if isinstance(x,ast.Name) and isinstance(x.ctx,ast.Store)}
        self.assertEqual(functions&stored,set())
    def test_tea_colors_the_light_of_the_glass_in_front_of_it(self):
        clear,tea=(front(0.,.6,stain=c)[1].v for c in ((0,0,0),(.1,.6,1.8)))
        self.assertLess(tea[2]/clear[2],tea[1]/clear[1]);self.assertLess(tea[1]/clear[1],tea[0]/clear[0])
        self.assertLess(tea[2]/clear[2],.75)
        # The dry wall high over the tea and the far wall over the rim stay clear.
        for spot in (dict(x=.3,y=1.6),dict(x=.3,y=.6,lining=1.)):
            a,b=(front(stain=c,**spot)[1].v for c in ((0,0,0),(.1,.6,1.8)))
            for p,q in zip(a,b): self.assertAlmostEqual(p,q)
    def test_the_wall_over_the_surface_shows_the_backdrop(self):
        # A light line over the water: the front lets the backdrop through there and nothing of the liquid.
        self.assertAlmostEqual(front(0.,1.004)[0].v[0],0.)
        self.assertGreater(front(0.,.9)[0].v[0],.3)
        self.assertGreater(front(0.,1.2)[0].v[0],.3)
    def test_a_reflection_on_open_glass_has_the_strength_of_the_editor(self):
        plain=dict(exposure=0,contrast=1,saturation=1,toe=1,mid=.039,highlights=1)
        def as_editor(grade,*args):
            scope=dict(s={'display':{'grade':grade}})
            exec(compile(ast.Module([n for n in ast.parse(SOURCE).body if getattr(n,'name',None)=='as_editor'],[]),'cycles.py','exec'),scope)
            return scope['as_editor'](*args)
        # The yellow set of the glass mug and the blue one of the water glass.
        for ground in ((.896,.597,.0152),(.107,.474,.776)):
            for keep,light in ((1,0),(.8,.05),(.6,.15),(.3,.02)):
                with self.subTest(ground=ground,keep=keep,light=light):
                    kept,own=as_editor(GRADE,ground,Num(keep,keep,keep),Num(light,light,light))
                    # The set beside the glass shows its own color in both.
                    behind=as_editor(plain,ground,Num(0.,0.,0.),Num(*ground))[1].v
                    for a,b in zip(render_view(behind),ground): self.assertAlmostEqual(a,b,delta=.01)
                    render=render_view([k*b+o for k,b,o in zip(kept.v,behind,own.v)])
                    editor=editor_view([keep*b+light for b in ground])
                    for a,b in zip(render,editor): self.assertAlmostEqual(a,min(b,.93),delta=.03)
    def test_clear_glass_with_a_low_gloss_keeps_the_background_of_the_editor(self):
        for gloss in (30,54,80):
            with self.subTest(gloss=gloss):
                rough=.055+(100-gloss)*.005
                # baseLod and scatter of assets/glass.mat.
                editor=left(2**max(0,rough*6-.3)/1024,rough*.55*.84)
                r,milk=wall(gloss)
                render=left(r*r*1.5/math.tan(math.radians(FOV/2)),milk)
                self.assertAlmostEqual(render/editor,1,delta=.15)
    def test_glossy_glass_is_as_clear_as_it_was(self):
        for gloss in (91,95,100): self.assertEqual(wall(gloss)[1],0)
    def test_matte_glass_still_scatters(self):
        # Frosted vial.
        rough=.055+29*.005; t=(rough-.1)/.4
        soft=math.sqrt((.64**2/16+(2**(rough*6-.3)-1)/1024)*math.tan(math.radians(FOV/2))/1.5)
        self.assertAlmostEqual(wall(71,.64,.5)[0],soft+t*t*(3-2*t)*rough*.6)
    def test_tea_colors_the_milk_of_a_matte_bottle(self):
        tree=ast.parse(SOURCE);scope={}
        tint=[n for n in tree.body if getattr(n,'name',None)=='liquid_tint']
        self.assertTrue(tint,'the milk in front of the strainer ignores the liquid')
        exec(compile(ast.Module(tint,[]),'cycles.py','exec'),scope)
        pool={'level':1.,'block':.2,'stain':[.1,.6,1.8]}
        def seen(x,y): return scope['liquid_tint'](pool,Num(x,y,1.),Num(x,0.,1.),Num(y),(0,1,0),Num(0.,0.,1.),.8).v
        # Through the middle the way is the whole width, above the level and in the glass floor there is nothing to color.
        for a,b in zip(seen(0.,.5),pool['stain']): self.assertAlmostEqual(a,math.exp(-b*1.6))
        self.assertEqual(seen(0.,1.5),(1,1,1))
        self.assertEqual(seen(0.,.1),(1,1,1))
        self.assertGreater(seen(.7,.5)[2],seen(0.,.5)[2])
        self.assertRegex(SOURCE,r"lit\*liquid_tint\(lens,.*milk\.inputs\['Color'\]")
if __name__=='__main__': unittest.main()
