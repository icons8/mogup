"""Mogup desktop worker. Blender 4.5 LTS, factory startup, no external scene files."""
import base64, json, math, struct, sys, time, zlib
from pathlib import Path
import bpy
import numpy as np
from mathutils import Matrix, Vector

root=Path(sys.argv[-1])
start=time.perf_counter()
def event(**data):
    print('MOGUP '+json.dumps(dict(data,seconds=round(time.perf_counter()-start,3))), flush=True)

def array(text,dtype='<f4'):
    return np.frombuffer(base64.b64decode(text,validate=True),dtype=dtype)

s=json.loads((root/'shot.json').read_bytes())
bpy.ops.wm.read_factory_settings(use_empty=True)
sc=bpy.context.scene
sc.render.engine='CYCLES'
c=sc.cycles
prefs=bpy.context.preferences.addons['cycles'].preferences
# The process uses factory settings. Never mutate the user's Blender profile.
sys.path.insert(0,str(Path(__file__).resolve().parent))
from cycles_device import choose_device, device_label, gpu_runtime_error, render_error_text
import _cycles
def discover(backend):
    prefs.compute_device_type=backend
    # get_devices_for_type enumerates the current runtime; prefs.devices alone can be stale.
    found=[d for d in prefs.get_devices_for_type(backend) if d.type==backend]
    return [d.name for d in found]

def activate_device(choice):
    backend=choice['backend']
    # Same strict mask used by Blender --cycles-device. Without it Cycles may
    # default to CPU when preferences no longer match the available hardware.
    if not _cycles.set_device_override(backend):
        raise RuntimeError('Cycles did not accept the device '+backend+'.')
    if backend=='CPU':
        c.device='CPU'
        choice['names']=[name for name,kind,*_ in _cycles.available_devices('CPU') if kind=='CPU']
    else:
        c.device='GPU'
        if backend=='METAL' and s.get('viewport'):
            prefs.kernel_optimization_level='OFF'
    event(device=device_label(choice),deviceInfo={**choice,'engine':sc.render.engine,'state':'selected'})

try:
    choice=choose_device(s.get('devicePolicy','auto'),sys.platform,discover)
    activate_device(choice)
except (TypeError,ValueError,RuntimeError) as exc:
    event(error=str(exc))
    sys.exit(0)

def add(data):
    obj=bpy.data.objects.new(data.name,data)
    sc.collection.objects.link(obj)
    return obj

def node(tree,name):
    return tree.nodes.new('ShaderNode'+name)

def link(tree,source,dest):
    tree.links.new(source,dest)

def image(tree,name,data):
    if isinstance(data,str):
        path=root/('art%d.png'%len(bpy.data.images))
        path.write_bytes(base64.b64decode(data,validate=True))
        im=bpy.data.images.load(str(path))
        im.colorspace_settings.name='sRGB'
    else:
        h,w,channels=data.shape
        im=bpy.data.images.new('Linear',w,h,alpha=True,float_buffer=True)
        im.colorspace_settings.name='Non-Color'
        im.alpha_mode='CHANNEL_PACKED'
        im.pixels.foreach_set(data.astype(np.float32).ravel())
    t=node(tree,name)
    t.image=im
    if name=='TexImage': t.extension='EXTEND'
    return t

def color(rgb):
    return [*rgb,1.]

def glass_surface(tree,bs,m):
    inp=bs.inputs
    through=m.get('through',1)
    inp['Transmission Weight'].default_value=through
    inp['Base Color'].default_value=color([1-(1-v)*(1-through) for v in m['tint']])
    inp['IOR'].default_value=max(1.001,min(2.5,m['ior']))
    inp['Specular IOR Level'].default_value=m['reflect']*.5
    # Incoming rays see the polished surface. Scatter on exit, after travelling
    # through the wall. The outer highlight and ink keep their own roughness.
    polish=m['rough']  # shared outer-surface roughness; frost is a separate transmission term
    rough=min(1,polish + m['blur']*.55)
    inp['Roughness'].default_value=polish
    if m.get('frost'):
        # The user map is on the printed face. Keep its highlight on a separate
        # clear coat while the texture varies transmission underneath.
        inp['Coat Weight'].default_value=min(1,m['reflect'])
        inp['Coat Roughness'].default_value=polish
        inp['Coat IOR'].default_value=inp['IOR'].default_value
        inp['Specular IOR Level'].default_value=0
    elif m['blur']:
        scatter=node(tree,'Math')
        scatter.operation='MULTIPLY_ADD'
        scatter.inputs[1].default_value=rough-polish
        scatter.inputs[2].default_value=polish
        link(tree,node(tree,'NewGeometry').outputs['Backfacing'],scatter.inputs[0])
        link(tree,scatter.outputs[0],inp['Roughness'])
    # Straight, attenuated shadow rays keep enclosed objects lit. Ink remains opaque.
    direct=node(tree,'MixShader')
    transparent=node(tree,'BsdfTransparent')
    transparent.inputs[0].default_value=color([through*.91]*3)
    if m.get('wall'):
        # A tint that reads right in the wall turns amber red in a thick foot. Take the light
        # on the way out of the glass, and let a long way count as three walls at most.
        # A crossing keeps the square root of the base color.
        inside=Term(tree,node(tree,'NewGeometry').outputs['Backfacing'])
        span=2.5*m['wall'];most=m['wall']/(1-math.exp(-1/2.5))  # one wall counts as one
        way=(1.-(Term(tree,node(tree,'LightPath').outputs['Ray Length'])*(-1/span)).op('EXPONENT'))*most*inside
        base=inp['Base Color'].default_value
        link(tree,way.vec(*[(way*(-2*a)).op('EXPONENT')*base[i] for i,a in enumerate(m['absorb'])]).socket,inp['Base Color'])
        link(tree,way.vec(*[(inside*(-m['wall']*a)).op('EXPONENT')*(through*.91) for a in m['absorb']]).socket,transparent.inputs[0])
    link(tree,node(tree,'LightPath').outputs['Is Shadow Ray'],direct.inputs[0])
    link(tree,bs.outputs[0],direct.inputs[1])
    link(tree,transparent.outputs[0],direct.inputs[2])
    return direct.outputs[0],rough

fine_image=None
def paper_field(tree):
    global fine_image
    if fine_image is None:
        h=array(s['fineHeight'],'<u2').reshape(512,512)/65535.
        tex=image(tree,'TexImage',np.stack([h,h,h,np.ones_like(h)],axis=2))
        fine_image=tex.image
    else:
        tex=node(tree,'TexImage');tex.image=fine_image
    tex.extension='REPEAT';tex.interpolation='Linear'
    uv=node(tree,'UVMap');uv.uv_map='fine12mm'
    link(tree,uv.outputs[0],tex.inputs[0])
    return tex.outputs['Color']

class Term:
    """Arithmetic on shader sockets, so a surface formula reads like its editor source."""
    def __init__(self,tree,socket): self.tree,self.socket=tree,socket
    @property
    def vector(self): return self.socket.type!='VALUE'
    def put(self,value,dest):
        if isinstance(value,Term): link(self.tree,value.socket,dest)
        elif dest.type=='VALUE': dest.default_value=value
        else: dest.default_value=value if isinstance(value,tuple) else (value,)*3
    def op(self,name,*args):
        vector=self.vector or any(isinstance(a,tuple) or isinstance(a,Term) and a.vector for a in args)
        n=node(self.tree,'VectorMath' if vector else 'Math');n.operation=name
        for value,dest in zip((self,*args),n.inputs): self.put(value,dest)
        return Term(self.tree,n.outputs['Value' if name in ('DOT_PRODUCT','LENGTH') or not vector else 'Vector'])
    def __add__(self,b): return self.op('ADD',b)
    def __sub__(self,b): return self.op('SUBTRACT',b)
    def __mul__(self,b): return self.op('MULTIPLY',b)
    __radd__,__rmul__=__add__,__mul__
    def __rsub__(self,b): return self*-1.+b
    def dot(self,b): return self.op('DOT_PRODUCT',b)
    def fract(self): return self.op('FRACTION' if self.vector else 'FRACT')
    def unit(self): return self.op('NORMALIZE')
    def xyz(self):
        n=node(self.tree,'SeparateXYZ');self.put(self,n.inputs[0])
        return [Term(self.tree,o) for o in n.outputs]
    def vec(self,x,y,z):
        n=node(self.tree,'CombineXYZ')
        for value,dest in zip((x,y,z),n.inputs): self.put(value,dest)
        return Term(self.tree,n.outputs[0])
    def mix(self,b,t): return self+(b-self)*t
    def step(self,a,b):
        n=node(self.tree,'MapRange');n.interpolation_type='SMOOTHSTEP'
        for value,dest in zip((self,a,b),n.inputs): self.put(value,dest)
        return Term(self.tree,n.outputs[0])

def stock_hash(x,y):
    h=(x.vec(x,y,x)*(.1031,.1030,.0973)).fract()
    a,b,c=h.xyz()
    a,b,c=(h+h.dot(h.vec(b,c,a)+33.33)).xyz()
    return ((a+b)*c).fract()

def holo_noise(x,y):
    i,j=x.op('FLOOR'),y.op('FLOOR')
    def ease(f): return f*f*f*(f*(f*6.-15.)+10.)
    f,g=ease(x-i),ease(y-j)
    low=stock_hash(i+7.,j+7.).mix(stock_hash(i+8.,j+7.),f)
    return low.mix(stock_hash(i+7.,j+8.).mix(stock_hash(i+8.,j+8.),f),g)

def holo_hue(t): return ((t+(0.,.36,.68))*6.2831853).op('COSINE')*.5+.5

def surface_vectors(tree):
    g=node(tree,'NewGeometry')
    return Term(tree,g.outputs['Normal']),Term(tree,g.outputs['Incoming'])

holo_keys=[]
def aim_holo(key,axis):
    # The editor lowers the key before it reaches the foil; see `bank` in renderer.js.
    key.inputs[0].default_value,key.inputs[1].default_value,key.inputs[2].default_value=Vector((axis[0],axis[1]*.3,axis[2])).normalized()

def holo_color(tree,m):
    """assets/holo-surface.glsl in nodes: change both together. Returns colour and gleam."""
    kind,size,amount,_=m['holo']
    rows=[tuple(m['holoFrame'][i:i+4]) for i in (0,4,8)]
    n,v=surface_vectors(tree)
    key=node(tree,'CombineXYZ');aim_holo(key,s['rig']['axis']);holo_keys.append(key)
    def turned(t):
        # Meshes keep the coordinates of their first pose, live moves are on the object.
        local=node(tree,'VectorTransform')
        local.vector_type='VECTOR';local.convert_from='WORLD';local.convert_to='OBJECT'
        link(tree,t.socket,local.inputs[0])
        local=Term(tree,local.outputs[0]).unit()
        return t.vec(*(local.dot(tuple(Vector(r[:3]).normalized())) for r in rows))
    n,v,l=turned(n),turned(v),turned(Term(tree,key.outputs[0]))
    at=Term(tree,node(tree,'TexCoord').outputs['Object'])
    px,py,pz=(at.dot(r[:3])+r[3] for r in rows)
    reach=v+l*.55
    rx,ry,rz=(reach-n*n.dot(reach)).xyz()
    qx,qy,qz=(p*(1./size) for p in (px,py,pz))
    cx,cy=qx+qz*.62+(rx+rz*.62)*.55,qy+qz*.38+(ry+rz*.38)*.55
    wx,wy=holo_noise(cx*.95+3.1,cy*.95+7.7)-.5,holo_noise(cx*.95+11.3,cy*.95+2.9)-.5
    bx,by=cx+wx*.62,cy+wy*.62
    ox,oy=cx+wx*.22+1.55,cy+wy*.22-.80
    ray,far,turn=oy.op('ARCTAN2',ox),(ox*ox+oy*oy).op('SQRT'),v.dot(l)
    t=ray*1.05+far*.10+wx*.55+turn*.18
    blob=holo_noise(bx*1.45+5.2,by*1.45+1.3).step(.46,.84)
    blush=holo_noise(bx*1.25+1.7,by*1.25+9.4).step(.44,.86)
    phase=ray*9.5+wy*2.2+turn*2.+1.1
    fade=1.-far.step(.3,4.6)
    def band(shift,edge): return (((phase+shift).op('SINE')*.5+.5).step(edge,1.))*fade
    veil,warm,cool=band(0.,.35),band(1.25,.45),band(-1.25,.45)
    def between(a,b,t): return t*tuple(y-x for x,y in zip(a,b))+a
    hue=holo_hue(t+.62)
    soft=(hue*.50+.48)*.32+tuple(x*.68 for x in (.64,.74,.99))
    soft=soft.mix(between((.36,.84,.95),(.42,.95,.66),holo_noise(bx*1.1+4.4,by*1.1+8.1).step(.3,.7)),blob*.88)
    soft=soft.mix((.76,.70,1.),blush*.80*(1.-blob))
    soft=soft.mix((.60,.80,1.),cool*.55)
    soft=soft.mix((1.,.97,.86),veil*.42)
    soft=soft.mix(between((1.,.74,.84),(1.,.91,.58),veil.step(0.,.7)),warm*.62)
    soft=soft*soft
    vivid=.62*(2.3 if kind<9.5 else 2.6 if kind<10.5 else 1.9 if kind<11.5 else 2.2)  # matched by eye to the editor, which shows the same field paler
    mean=soft.dot((.3333,)*3)
    shift=((soft-mean)*vivid+mean).op('MAXIMUM',.04)*(.88/.52,.88/.53,.88/.56)
    tint=tuple(m['tint'])
    base=(shift*amount+(1.-amount))*tint
    x=min(1.,max(0.,(sum(a*b for a,b in zip(tint,(.2126,.7152,.0722)))-.02)/.43))
    dark=1.-x*x*(3.-2.*x)
    if dark: base=base+(soft-.30)*(veil*.42+blob*.24+blush*.16+.10)*(dark*amount)
    if 9.5<kind<10.5: base=base.mix(base.op('MAXIMUM',(hue*.22+.78)*.94),veil*(.62*amount))
    ax,ay,az=n.op('ABSOLUTE').xyz()
    front=az.op('GREATER_THAN',ax.op('MAXIMUM',ay));side=ax.op('GREATER_THAN',ay)
    fx=(px*(1.-side)+pz*side)*(1.-front)+px*front
    fy=(pz*(1.-side)+py*side)*(1.-front)+py*front
    if kind>11.5:
        r=stock_hash((fx*(118./size)).op('FLOOR')+29.,(fy*(118./size)).op('FLOOR')+29.)
        base=base*(((holo_hue(r+t*2.)-.5)*.34+(r-.5)*.16)*amount+1.)
    specks=hairs=None
    for k,cells in enumerate((23.,41.)):
        gx,gy=fx*cells,fy*cells
        i,j=gx.op('FLOOR'),gy.op('FLOOR')
        r=stock_hash(i+(k*37.+3.),j+(k*37.+3.))
        dx=gx-i-.5-(stock_hash(i+19.,j+19.)-.5)*.6
        dy=gy-j-.5-(stock_hash(i+53.,j+53.)-.5)*.6
        a=stock_hash(i+71.,j+71.)*6.2831853
        ca,sa=a.op('COSINE'),a.op('SINE')
        ex,ey=dx*ca+dy*sa,dy*ca-dx*sa
        speck=(1.-(ex*ex+ey*ey*2.89).op('SQRT').step(.025,.06))*r.op('GREATER_THAN',.72)
        hair=(1.-(ey+ex*ex*.35).op('ABSOLUTE').step(.008,.022))*(1.-ex.op('ABSOLUTE').step(.12,.30))*r.op('LESS_THAN',.025)
        specks=specks+speck if specks else speck
        hairs=hairs+hair if hairs else hair
    base=base*(1.-specks.op('MINIMUM',1.)*.30)
    return base+(1.-base)*(hairs*.10),veil

def flake_field(u,v,count,seed):
    x,y=u*count[0]+.37*seed,v*count[1]+.71*seed
    i,j=(c.op('FLOOR').op('FLOORED_MODULO',n)+seed for c,n in zip((x,y),count))
    r=stock_hash(i+13.43,j+13.43)
    dx=x.fract()-.5-(stock_hash(i+43.9,j+43.9)-.5)*.53
    dy=y.fract()-.5-(stock_hash(i+81.7,j+81.7)-.5)*.53
    a=stock_hash(i+6.7,j+6.7)*6.28318
    ca,sa=a.op('COSINE'),a.op('SINE')
    ex,ey=(dx*ca+dy*sa)*.86,(dy*ca-dx*sa)*(r*.69+1.18)
    radius=stock_hash(i+23.8,j+23.8)*.145+.077
    cover=(1.-(ex*ex+ey*ey).op('SQRT').step(radius-.02,radius+.02))*r.step(.14,.4)
    return cover,r-.5

def film_color(tree,m):
    """The angleCoat interference of assets/print.mat. Returns colour and flake cover."""
    amount,thickness,mica,_=m['film']
    tint=tuple(m['tint'])
    n,v=surface_vectors(tree)
    ndv=n.dot(v).op('MAXIMUM',0.).op('MINIMUM',1.)
    ct=(1.-(1.-ndv*ndv)*(1/2.25)).op('SQRT')
    path=ct*thickness
    if mica>.5:
        uv=node(tree,'UVMap');uv.uv_map='Artwork'
        x,y,_=Term(tree,uv.outputs[0]).xyz()
        (ca,ja),(cb,jb)=flake_field(x,y,(139.,83.),1.),flake_field(x,y,(222.,117.),2.)
        cover=1.-(1.-ca)*(1.-cb*.79)
        path=ct*(ja.mix(jb,cb)*110.+thickness)
    wave=(ct.vec(path,path,path)*tuple(12.56637*1.5/w for w in (610.,535.,455.))+3.14159).op('COSINE')*.5+.5
    response=wave*wave*.52+.018
    if mica>.5:
        cover=cover*amount
        return (ndv*(.16*amount)+(1.-.16*amount)).vec(*[ndv*(.16*amount*c)+c*(1.-.16*amount) for c in tint]).mix(response*1.05,cover),cover
    gain=(1.-ndv)*(.33*amount)+.55*amount
    return response*tuple(.55+.45*math.sqrt(max(0.,c)) for c in tint)*gain+ct.vec(*[(1.-gain)*c for c in tint]),None

def foil(tree,inp,m,tex):
    """A colour that travels with the view. Printed ink stays plain, matte and on top."""
    base,extra=holo_color(tree,m) if m.get('holo') else film_color(tree,m)
    def current(name):
        found=inp[name].links
        return Term(tree,found[0].from_socket) if found else inp[name].default_value
    def put(value,name): base.put(value,inp[name])
    rough,metal,coat=current('Roughness'),current('Metallic'),current('Coat Weight')
    if m.get('holo'): rough=(extra*(-.09*m['holo'][2])+rough).op('MAXIMUM',.08)
    elif extra: rough,metal=extra*(.15-rough)+rough,extra*(.91-metal)+metal
    if tex:
        ink=Term(tree,tex.outputs['Alpha'])
        base=base.mix(Term(tree,tex.outputs['Color']),ink)
        rough=ink*(.40-rough)+rough
        metal=(1.-ink)*metal
        if m.get('holo'): coat=(1.-ink)*coat
    put(base.op('MAXIMUM',0.).op('MINIMUM',1.),'Base Color')
    for value,name in ((rough,'Roughness'),(metal,'Metallic'),(coat,'Coat Weight')): put(value,name)

def material(m,lining=None):
    mat=bpy.data.materials.new('Mogup')
    mat.use_nodes=True
    tree=mat.node_tree
    bs=tree.nodes.get('Principled BSDF')
    inp=bs.inputs
    out=tree.nodes.get('Material Output').inputs
    tint=m.get('tint',[1,1,1])
    inp['Base Color'].default_value=color(tint)
    inp['Metallic'].default_value=m.get('metal',0)
    rough=m['rough']
    if m.get('glass'):
        surface,rough=glass_surface(tree,bs,m)
        # Light lost per unit of path, from glassStain in renderer.js.
        absorb=m['absorb']
        dense=max(absorb)
        if not m.get('wall'):
            volume=node(tree,'VolumeAbsorption')
            volume.inputs['Color'].default_value=color([1-v/dense if dense else 1 for v in absorb])
            volume.inputs['Density'].default_value=dense
            link(tree,volume.outputs[0],out['Volume'])
    else:
        inp['Roughness'].default_value=rough
        inp['Coat Weight'].default_value=m.get('coat',0)
        inp['Coat Roughness'].default_value=m.get('coatRough',rough*.66)
        inp['Coat IOR'].default_value=1.5
        surface=bs.outputs[0]
    if m.get('label'):
        tex=image(tree,'TexImage',m['label'])
        if m.get('glass'):
            ink=node(tree,'BsdfPrincipled')
            ink.inputs['Roughness'].default_value=.41
            link(tree,tex.outputs['Color'],ink.inputs['Base Color'])
            mix=node(tree,'MixShader')
            link(tree,tex.outputs['Alpha'],mix.inputs[0])
            link(tree,surface,mix.inputs[1])
            link(tree,ink.outputs[0],mix.inputs[2])
            surface=mix.outputs[0]
        else:
            link(tree,tex.outputs['Color'],inp['Base Color'])
            if m.get('decal'): link(tree,tex.outputs['Alpha'],inp['Alpha'])
    if m.get('finePaperUnit') and not m.get('glass'):
        h=paper_field(tree)
        b=node(tree,'Bump');b.inputs['Distance'].default_value=.020*m['finePaperUnit'];b.inputs['Strength'].default_value=1.
        link(tree,h,b.inputs['Height']);link(tree,b.outputs[0],inp['Normal']);b_paper=b
        r=node(tree,'Math');r.operation='MULTIPLY_ADD';r.inputs[1].default_value=.055;r.inputs[2].default_value=.88-.5*.055
        link(tree,h,r.inputs[0]);link(tree,r.outputs[0],inp['Roughness'])
    if m.get('detail'):
        pixels=array(m['detail'],'u1').reshape(512,1024,4)[::-1]/255.
        atlas=image(tree,'TexImage',pixels)
        split=node(tree,'SeparateXYZ')
        link(tree,atlas.outputs[0],split.inputs[0])
        if (m.get('glass') and m.get('frost')) or (not m.get('glass') and m['spot']):
            mask=node(tree,'Math')
            mask.operation='MULTIPLY_ADD'
            base=inp['Roughness'].default_value
            mask.inputs[1].default_value=(rough-base) if m.get('frost') else (.095-base)*m['spot']/100
            mask.inputs[2].default_value=base
            link(tree,atlas.outputs['Alpha'],mask.inputs[0])
            if m.get('finePaperUnit') and m.get('spot'):
                # Varnish interpolates from the field, not its scalar mean.
                mask.operation='MULTIPLY';mask.inputs[1].default_value=m['spot']/100
                mix=node(tree,'MixRGB');mix.inputs[2].default_value=(.095,.095,.095,1.)
                link(tree,mask.outputs[0],mix.inputs[0]);link(tree,r.outputs[0],mix.inputs[1]);link(tree,mix.outputs[0],inp['Roughness'])
            else: link(tree,mask.outputs[0],inp['Roughness'])
        normal=None
        if m['normal']:
            rgb=node(tree,'CombineXYZ')
            for i in range(2): link(tree,split.outputs[i],rgb.inputs[i])
            rgb.inputs[2].default_value=1
            n=node(tree,'NormalMap')
            n.inputs['Strength'].default_value=m['normal']/100
            link(tree,rgb.outputs[0],n.inputs['Color'])
            normal=n.outputs[0]
        if m['bump']:
            b=node(tree,'Bump')
            b.inputs['Distance'].default_value=.018
            b.inputs['Strength'].default_value=m['bump']/100
            link(tree,split.outputs[2],b.inputs['Height'])
            if normal: link(tree,normal,b.inputs['Normal'])
            normal=b.outputs[0]
        if normal and m.get('finePaperUnit'):
            # Reapply the physical field over the printed relief, not instead of it.
            link(tree,normal,b_paper.inputs['Normal'])
        elif normal: link(tree,normal,inp['Normal'])
    if (m.get('holo') or m.get('film')) and not m.get('glass'): foil(tree,inp,m,tex if m.get('label') else None)
    if lining:
        inside=node(tree,'Attribute')
        inside.attribute_name='inner_wall'
        inner,_=glass_surface(tree,node(tree,'BsdfPrincipled'),lining)
        mix=node(tree,'MixShader')
        link(tree,inside.outputs['Fac'],mix.inputs[0])
        link(tree,surface,mix.inputs[1])
        link(tree,inner,mix.inputs[2])
        surface=mix.outputs[0]
    link(tree,surface,out['Surface'])
    return mat

lo=np.full(3,np.inf)
hi=-lo
products=[]
for item in s['items']:
    pieces=[]
    vertices=[]
    surfaces=item['surfaces']
    # Cycles pairs volume crossings by both object and shader. The air between
    # walls must not absorb light. Select the unprinted surface per face.
    lining=surfaces[3] if len(surfaces)>3 and (surfaces[3] or {}).get('glass') and surfaces[0].get('glass') else None
    mats=[]
    for i,m in enumerate(surfaces):
        if lining and i==3: mats.append(mats[0])
        elif i==0: mats.append(material(m,lining))
        else: mats.append(material(m) if m else None)
    glass_parts=[]
    for part in item['meshes']:
        p=array(part['p']).reshape(-1,3)
        normals=array(part['n']).reshape(-1,3)
        uv=array(part['uv']).reshape(-1,2)
        ix=array(part['index'],'<u4')
        if len(ix)%3 or len(p)!=len(normals) or len(uv)!=len(p) or ix.max()>=len(p) or not np.isfinite(p).all():
            raise ValueError('Invalid mesh')
        lo=np.minimum(lo,p.min(axis=0))
        hi=np.maximum(hi,p.max(axis=0))
        ids=np.zeros(len(ix)//3,np.int32)
        me=bpy.data.meshes.new('Product')
        for i,(offset,count,slot) in enumerate(part['groups']):
            me.materials.append(mats[slot])
            ids[offset//3:(offset+count)//3]=i
        # Lathe poles have zero-area triangles. Do not let them skew split normals.
        faces=ix.reshape(-1,3)
        a,b,d=p[faces].transpose(1,0,2)
        valid=np.linalg.norm(np.cross(b-a,d-a),axis=1)>1e-12
        faces=faces[valid]
        me.from_pydata(p.tolist(),[],faces.tolist(),shade_flat=False)
        me.update()
        artwork=me.uv_layers.new(name='Artwork');artwork.data.foreach_set('uv',uv[faces].ravel())
        if 'fineUV' in part:
            chart=array(part['fineUV']).reshape(-1,2)
            if chart.shape!=uv.shape or not np.isfinite(chart).all():raise ValueError('Invalid stock chart')
            me.uv_layers.new(name='fine12mm').data.foreach_set('uv',chart[faces].ravel())
            me.uv_layers.active_index=0;me.uv_layers[0].active_render=True
        me.normals_split_custom_set_from_vertices(normals.tolist())
        me.polygons.foreach_set('material_index',ids[valid])
        if lining:
            inner=np.array([slot==3 for _,_,slot in part['groups']],np.float32)
            me.attributes.new('inner_wall','FLOAT','FACE').data.foreach_set('value',inner[ids[valid]])
        obj=add(me)
        if s.get('live'): vertices.append(p)
        if any(item['surfaces'][g[2]].get('glass') for g in part['groups']):
            glass_parts.append(obj)
        else: pieces.append(obj)
    if len(glass_parts)>1:
        with bpy.context.temp_override(active_object=glass_parts[0],selected_editable_objects=glass_parts):
            bpy.ops.object.join()
    if s.get('live'):
        products.append((pieces+glass_parts[:1],np.concatenate(vertices)))

rig=s['rig']
# Balance the built-in strip lights against Studio's neutral softbox.
strip=s.get('envId')=='strip'
lamp_color=rig['color']  # environment color is already present in the actual map
width,height=s['width'],s['height']
camera=sc.camera=add(bpy.data.cameras.new('Mogup'))
camera.data.sensor_fit='VERTICAL'
def set_camera(view):
    camera.matrix_world=Matrix(np.reshape(view['camera'],(4,4)).T.tolist())
    camera.data.lens=camera.data.sensor_height/(2*math.tan(math.radians(view['fov'])/2))
    camera.data.shift_x=-view['px']*width/height
    camera.data.shift_y=view['py']
    # A poster next to a mug takes the camera far away.
    camera.data.clip_end=max(100,(camera.matrix_world.translation-center).length*2)
center=Vector((hi+lo)*.5)
set_camera(s)
radius=max(.2,float(max(hi-lo))*.5)
axis=Vector(rig['axis'])
def lamp(kind,direction,strength,size):
    data=bpy.data.lights.new(kind,kind)
    light=add(data)
    light.location=center+direction*radius*3.4
    light.rotation_euler=(-direction).to_track_quat('-Z','Y').to_euler()
    data.energy=strength
    data.color=lamp_color
    if kind=='SUN': data.angle=size
    else:
        data.shape='RECTANGLE'
        data.size=size*radius
        data.size_y=radius*4.6
    return light
key_ob=lamp('SUN',axis,rig['key']*(1.65 if strip else 2.05),.01+rig['softness']**2*.43)
area=lamp('AREA',axis,rig['gain']*radius**2*14,rig['width']*3.7)

# Fill and kicker use the editor's world positions. Photometric calibration
# matches the existing 56000-lux reference key, not an absolute EV claim.
studio_points=[]
def set_studio_points(rows):
    if not isinstance(rows,list) or len(rows) not in (0,2): raise ValueError('Invalid three-point rig')
    for i,row in enumerate(rows):
        if any(not isinstance(row.get(k),list) or len(row[k])!=3 or not all(isinstance(v,(float,int)) and math.isfinite(v) for v in row[k]) for k in ('position','color')): raise ValueError('Invalid studio vectors')
        if any(not isinstance(row.get(k),(float,int)) or not math.isfinite(row[k]) or row[k]<0 for k in ('lumens','radius')): raise ValueError('Invalid studio intensity')
        if not (0<=min(row['color'])<=max(row['color'])<=1): raise ValueError('Invalid studio color')
        if i==len(studio_points):
            ob=add(bpy.data.lights.new(['Studio fill','Studio edge'][i],'POINT'))
            ob.data.use_shadow=False
            no_blockers=bpy.data.collections.get('Studio indirect · no blockers') or bpy.data.collections.new('Studio indirect · no blockers')
            ob.light_linking.blocker_collection=no_blockers
            studio_points.append(ob)
        ob=studio_points[i];ob.location=row['position'];ob.data.color=row['color']
        ob.data.energy=row['lumens']*2.05/56000;ob.data.shadow_soft_size=row['radius']
if 'studioPoints' in rig: set_studio_points(rig['studioPoints'])

# Reconstruct the linear panorama from level zero of the editor's KTX1 cube.
def panorama(encoded):
    words=array(encoded,'<u4')
    n=int(words[9])
    if words[4]!=0x8c3a or not 1<=n<=512: raise ValueError('KTX format')
    faces=words[17:17+6*n*n].reshape(6,n,n)
    u,v=np.meshgrid(np.arange(512)+.5,np.arange(256)+.5)
    # Editor is Y-up. Its inverse yaw is applied during cube lookup. Keep the
    # historic orientation only for old saved rigs that did not request the neutral profile.
    editor_y_up=s.get('environmentBasis')=='editor-y-up-v1'
    a=(u/512-.5)*(-2*math.pi)+(-1 if editor_y_up else 1)*math.radians(s['angle'])
    b=(v/256-.5)*math.pi
    # Blender's equirectangular environment has Z up. Our scene has Y up.
    x,y,z=np.cos(a)*np.cos(b),np.sin(b),np.sin(a)*np.cos(b)
    if editor_y_up:z=-z
    f=np.argmax([x,-x,y,-y,z,-z],axis=0)
    mag=np.maximum.reduce([abs(x),abs(y),abs(z)])
    def coord(values):
        return np.clip(((np.choose(f,values)/mag+1)*n*.5).astype(int),0,n-1)
    bits=faces[f,coord([-y,-y,z,-z,-y,-y]),coord([-z,z,x,x,x,-x])]
    def unpack(shift,k):
        v=bits>>shift
        e=((v>>k)&31).astype(int)
        return ((e>0)+(v&((1<<k)-1))/(1<<k))*np.exp2(np.maximum(e,1)-15.)
    rgba=np.stack([unpack(0,6),unpack(11,6),unpack(22,5),np.ones_like(x)],axis=2)
    # A coloured sweep fills the lower hemisphere even for floating objects.
    tint=np.array(rig['floor'])
    wrap=np.clip(rig['bounce']*3.8,0.,1.)*np.clip(.68-.48*y,.04,.96)
    rgba[:,:,:3]*=1.-wrap[:,:,None]*(1.-tint)
    rgba[:,:,:3]+=tint*(wrap**2*.54)[:,:,None]
    return rgba

world=sc.world=bpy.data.worlds.new('Studio')
world.use_nodes=True
tree=world.node_tree
bg=tree.nodes.get('Background')
bg.inputs[1].default_value=rig['fill']*(.48 if strip else .68)
if s.get('environment'):
    tex=image(tree,'TexEnvironment',panorama(s['environment']))
    mapping=node(tree,'Mapping')
    mapping.inputs['Rotation'].default_value[0]=math.pi/2
    link(tree,node(tree,'TexCoord').outputs['Generated'],mapping.inputs[0])
    link(tree,mapping.outputs[0],tex.inputs[0])
    link(tree,tex.outputs[0],bg.inputs[0])
# A camera-only plate leaves lighting and glossy rays independent.
if not s['alpha']:
    plate=node(tree,'Background')
    def swatch(v): return v/12.92 if v<=.04045 else ((v+.055)/1.055)**2.4
    base=s.get('backgroundLinear') or [swatch(int(s['background'][i:i+2],16)/255) for i in (1,3,5)]
    plate.inputs[0].default_value=color(base)
    if s.get('plate'):
        tex=image(tree,'TexImage',s['plate'])
        link(tree,node(tree,'TexCoord').outputs['Window'],tex.inputs[0])
        link(tree,tex.outputs[0],plate.inputs[0])
    mix=node(tree,'MixShader')
    rays=node(tree,'LightPath')
    visible=node(tree,'Math')
    visible.operation='MAXIMUM'
    link(tree,rays.outputs['Is Camera Ray'],visible.inputs[0])
    link(tree,rays.outputs['Is Transmission Ray'],visible.inputs[1])
    link(tree,visible.outputs[0],mix.inputs[0])
    link(tree,bg.outputs[0],mix.inputs[1])
    link(tree,plate.outputs[0],mix.inputs[2])
    link(tree,mix.outputs[0],tree.nodes.get('World Output').inputs[0])
floor=None
def receiver_y(value,low):
    if value is None: return min(0.0,float(low))-.002
    if not isinstance(value,(int,float)) or not math.isfinite(value) or value>0:
        raise ValueError('Invalid receiver plane')
    return float(value)
if s['grounded']:
    bpy.ops.mesh.primitive_plane_add(size=180,rotation=(math.pi/2,0,0),location=(0,receiver_y(s.get('receiverY'),lo[1]),0))
    floor=bpy.context.object
    # A floor hidden from the camera catches no shadow, so a photo needs it visible too.
    floor.visible_camera=not s['alpha'] and bool(s.get('flatPlate') or not s.get('plate'))
    bounce=[v*min(1.,rig['bounce']**.5*1.1) for v in rig['floor']]
    floor.data.materials.append(material(dict(tint=bounce,rough=.71)))
    floor.visible_diffuse=rig['bounce']>0
    if s.get('flatPlate'):
        # Composite the real shadow onto the editor swatch. Refraction sees
        # the same backdrop, while glossy and diffuse rays still see the floor.
        floor.is_shadow_catcher=True
        floor.visible_transmission=False
def show_floor():
    # From a camera below it the floor would cover every object, so there is no floor there,
    # as in the 3D view. Its height follows the objects.
    if floor: floor.hide_render=camera.matrix_world.translation.y<=floor.location.y
flags=[]
if rig['beam']:
    # Real parallel flags, outside the product volume.
    x,z,offset,half=rig['stripe']
    across=Vector((x,0,z))
    center+=across*(offset-across.dot(center))
    for sign in (-1,1):
        bpy.ops.mesh.primitive_cube_add(size=1,location=center+axis*radius*3+across*sign*(half+radius*2))
        flag=bpy.context.object
        flags.append((flag,sign))
        flag.rotation_euler=across.to_track_quat('X','Y').to_euler()
        flag.scale=(radius*4,radius*8,.03)
        flag.visible_camera=False
        flag.data.materials.append(material(dict(tint=[.01]*3,rough=.95)))

sc.render.resolution_x=width
sc.render.resolution_y=height
sc.render.resolution_percentage=100
sc.render.image_settings.file_format='PNG'
sc.render.image_settings.color_mode='RGBA'
sc.render.film_transparent=s['alpha'] or s.get('flatPlate',False)
display=s.get('display',{})
sc.display_settings.display_device='sRGB'
sc.view_settings.view_transform=display.get('cyclesView','Khronos PBR Neutral')
sc.view_settings.exposure=display.get('exposureEV',0)
sc.view_settings.gamma=1.0
sc.render.use_persistent_data=True
c.use_adaptive_sampling=False
c.caustics_reflective=False
c.caustics_refractive=False
oidn=bool(_cycles.with_openimagedenoise)
c.denoising_use_gpu=choice['backend']!='CPU' and bool(s.get('viewport'))
if oidn: c.denoiser='OPENIMAGEDENOISE'
c.denoising_input_passes='RGB_ALBEDO_NORMAL'
event(status='Tracing')
c.seed=41
passes=0
# The denoiser holds every pass of the whole image at once, and a large frame pushes an ordinary
# computer into swap. Render it in overlapping parts, so memory does not grow with the frame.
part_edge,part_margin=int(s.get('partEdge',1024)),64
def render_parts(target):
    def spans(size):
        n=math.ceil(size/part_edge)
        cuts=[round(size*i/n) for i in range(n+1)]
        return [(a,b,max(0,a-part_margin),min(size,b+part_margin)) for a,b in zip(cuts,cuts[1:])]
    columns,rows=spans(width),spans(height)
    part=root/'part.png'
    r=sc.render
    r.use_border=r.use_crop_to_border=True
    r.filepath=str(part)
    def chunk(out,kind,data):
        out.write(struct.pack('>I',len(data))+kind+data+struct.pack('>I',zlib.crc32(kind+data)))
    try:
        with open(target,'wb') as out:
            out.write(b'\x89PNG\r\n\x1a\n')
            chunk(out,b'IHDR',struct.pack('>IIBBBBB',width,height,8,6,0,0,0))
            packer=zlib.compressobj(4)
            for j,(top,bottom,y0,y1) in enumerate(rows):
                strip=np.empty((bottom-top,width,4),np.uint8)
                for i,(left,right,x0,x1) in enumerate(columns):
                    event(part=f'Part {j*len(columns)+i+1} of {len(rows)*len(columns)}')
                    # Half a pixel keeps the edge on its pixel. Blender counts rows from the bottom.
                    r.border_min_x,r.border_max_x=(x0+.5)/width,min(1,(x1+.5)/width)
                    r.border_min_y,r.border_max_y=(height-y1+.5)/height,min(1,(height-y0+.5)/height)
                    part.unlink(missing_ok=True)
                    if bpy.ops.render.render(write_still=True)!={'FINISHED'} or not part.is_file():
                        raise RuntimeError('Cycles did not write a new frame.')
                    im=bpy.data.images.load(str(part))
                    im.colorspace_settings.name='Non-Color'
                    im.alpha_mode='CHANNEL_PACKED'
                    if tuple(im.size)!=(x1-x0,y1-y0): raise RuntimeError('Cycles wrote a part of another size.')
                    data=np.empty((y1-y0)*(x1-x0)*4,np.float32)
                    im.pixels.foreach_get(data)
                    bpy.data.images.remove(im)
                    data=data.reshape(y1-y0,x1-x0,4)[::-1][top-y0:bottom-y0,left-x0:right-x0]
                    strip[:,left:right]=np.rint(data*255).astype(np.uint8)
                packed=np.ones((bottom-top,width*4+1),np.uint8)
                strip=strip.reshape(bottom-top,width*4)
                packed[:,1:5]=strip[:,:4]
                packed[:,5:]=strip[:,4:]-strip[:,:-4]
                chunk(out,b'IDAT',packer.compress(packed.tobytes()))
            chunk(out,b'IDAT',packer.flush())
            chunk(out,b'IEND',b'')
    finally:
        r.use_border=r.use_crop_to_border=False
        r.filepath=str(target)
def render(count,revision=None):
    show_floor()
    c.samples=count
    c.max_bounces=min(16,max(0,int(s.get('bounces',10))))
    c.transmission_bounces=10
    c.glossy_bounces=5
    c.diffuse_bounces=4
    # The live view shows raw samples while they grow and denoises only the last pass.
    c.use_denoising=oidn and s.get('denoise',True) and (not s.get('live') or count==s['samples'])
    if s.get('rgbOnly'): c.denoising_input_passes='RGB'
    # The editor may still be reading the previous pass, so each one gets its own file.
    # Blender writes under a working name: a file with the name of a pass is always complete.
    # Nothing is written after the last pass of a still render: it keeps the name scripts look for.
    global passes
    passes+=1
    last=not s.get('live') and count==s['samples']
    target=root/('result.png' if last else f'frame-{passes}.png')
    draft=root/'writing.png'
    sc.render.filepath=str(draft)
    if s.get('live'):
        # A noisy pass lives for a moment on this computer: packing it takes longer than reading it.
        quick=count<s['samples'] and width*height<=4e6
        sc.render.image_settings.compression=0 if quick else 15
    def requested_render():
        # Do not attach a previous frame if Blender canceled or failed to write.
        draft.unlink(missing_ok=True)
        if not s.get('live') and width*height>part_edge**2: render_parts(draft)
        elif bpy.ops.render.render(write_still=True)!={'FINISHED'} or not draft.is_file():
            raise RuntimeError('Cycles did not write a new frame.')
        draft.replace(target)
    try:
        requested_render()
    except RuntimeError as exc:
        if choice['policy']!='auto' or choice['backend']=='CPU' or not gpu_runtime_error(exc):
            print(str(exc),file=sys.stderr,flush=True)
            event(error=render_error_text(exc,device_label(choice)))
            sys.exit(1)
        choice.update(backend='CPU',names=[],fallback='gpu-render-error')
        sc.render.use_persistent_data=False  # discard the failed GPU session
        activate_device(choice)
        c.denoising_use_gpu=False
        requested_render()
    info={**choice,'engine':sc.render.engine,'state':'rendered'}
    event(frame=count,file=target.name,done=count==s['samples'],denoised=c.use_denoising,revision=revision,
          device=device_label(choice),deviceInfo=info,receiverY=float(floor.location.y) if floor else None)

def move_products(worlds,stripe,receiver=None):
    global center, radius
    # The mesh coordinates in shot.json already include their initial pose.
    # Transform from that pose, never from the previous mouse event.
    low=np.full(3,np.inf)
    high=-low
    for (objects,points),initial,current in zip(products,s['worlds'],worlds,strict=True):
        delta=np.reshape(current,(4,4)).T @ np.linalg.inv(np.reshape(initial,(4,4)).T)
        for obj in objects: obj.matrix_world=Matrix(delta.tolist())
        moved=points @ delta[:3,:3].T + delta[:3,3]
        low=np.minimum(low,moved.min(axis=0))
        high=np.maximum(high,moved.max(axis=0))
    if floor: floor.location.y=receiver_y(receiver,low[1])
    center=Vector((high+low)*.5)
    radius=max(.2,float(max(high-low))*.5)
    area.location=center+axis*radius*3.4
    area.data.energy=rig['gain']*radius**2*14
    area.data.size=rig['width']*3.7*radius
    area.data.size_y=radius*4.6
    for flag,sign in flags:
        _,_,offset,half=stripe
        flag.location=center+axis*radius*3+across*(offset-across.dot(center)+sign*(half+radius*2))
        flag.scale=(radius*4,radius*8,.03)

# Keep the same scene, acceleration structures and textures across turns.
# Ask for the latest pose only when Cycles can take it.
if s.get('live'):
    worlds=s['worlds']
    while True:
        event(ready=True)
        line=sys.stdin.readline()
        if not line: break
        view=json.loads(line)
        if 'studioPoints' in rig:
            rows=view.get('studioPoints',rig['studioPoints']);set_studio_points(rows)
            v=view.get('keyAxis',rig['axis'])
            if not isinstance(v,list) or len(v)!=3 or not all(isinstance(x,(int,float)) and math.isfinite(x) for x in v) or not .99<=sum(x*x for x in v)<=1.01: raise ValueError('Invalid studio key')
            for key in holo_keys: aim_holo(key,v)
            axis=Vector(v);key_ob.rotation_euler=(-axis).to_track_quat('-Z','Y').to_euler()
            area.rotation_euler=key_ob.rotation_euler
            area.location=center+axis*radius*3.4
        if worlds!=view['worlds']:
            worlds=view['worlds']
            move_products(worlds,view['stripe'],view.get('receiverY'))
        set_camera(view)
        count=view['samples']
        if count not in (1,4,16,s['samples']): raise ValueError('Invalid sample count')
        percent=view.get('renderScale',100)
        if percent not in (50,100) or (percent!=100 and count!=1): raise ValueError('Invalid viewport scale')
        sc.render.resolution_percentage=percent
        render(count,view['revision'])
else:
    # Refine sampling, never resolution. A half-size pass destroys small print.
    for count in ([s['samples']] if s.get('singlePass') or s['samples']<=8 else [16,s['samples']]):
        render(count)
