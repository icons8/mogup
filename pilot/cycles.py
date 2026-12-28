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

def liquid_surface(tree,bs,m,transparent):
    """Liquid has no body of its own: the inner wall under its level borders on it instead of
    the air, and a flat sheet closes it from above. See liquid.js."""
    pool,inp=m['liquid'],bs.inputs
    geo=node(tree,'NewGeometry')
    back=Term(tree,geo.outputs['Backfacing'])
    ior=inp['IOR'].default_value
    if pool.get('surface'): inside=back
    else:
        room=node(tree,'Attribute')
        room.attribute_name='wet_wall'
        wet=Term(tree,geo.outputs['Position']).xyz()[1].op('LESS_THAN',pool['level'])*Term(tree,room.outputs['Fac'])
        inside=wet*(1.-back)
        ior=wet*(max(1.001,ior/1.33)-ior)+ior
        link(tree,ior.socket,inp['IOR'])
        # The light blur of the editor: the wall scatters a little where the liquid touches it.
        found=inp['Roughness'].links
        rough=Term(tree,found[0].from_socket) if found else inp['Roughness'].default_value
        link(tree,(wet*.24).op('MAXIMUM',rough).socket,inp['Roughness'])
    # Light lost on the way through the liquid. A crossing keeps the square root of the base color.
    way=Term(tree,node(tree,'LightPath').outputs['Ray Length'])*inside
    found=inp['Base Color'].links
    base=Term(tree,found[0].from_socket).xyz() if found else list(inp['Base Color'].default_value)[:3]
    kept=[(way*(-2*a)).op('EXPONENT')*b for a,b in zip(pool['stain'],base)]
    tint=way.vec(*kept)
    if not pool.get('surface'):
        found=transparent.inputs[0].links
        clear=Term(tree,found[0].from_socket).xyz() if found else list(transparent.inputs[0].default_value)[:3]
        link(tree,way.vec(*[(inside*(-a*pool['wide']*.785)).op('EXPONENT')*c for a,c in zip(pool['stain'],clear)]).socket,transparent.inputs[0])
    spread=0 if pool.get('surface') else pool['dispersion']/100*.018
    if not spread:
        link(tree,tint.socket,inp['Base Color'])
        return bs.outputs[0]
    # Red bends less and blue more than green, which stays with the main surface.
    # Dry glass keeps its three colors together: the split parts have no reflection of their own.
    dry=1.-wet
    link(tree,way.vec(dry*kept[0],kept[1],dry*kept[2]).socket,inp['Base Color'])
    # Green gives a part of its light to the reflection, so do the other two.
    mirror=node(tree,'Fresnel');link(tree,ior.op('MAXIMUM',1.001).socket,mirror.inputs['IOR'])
    passed=wet*(1.-Term(tree,mirror.outputs[0]))
    total=bs.outputs[0]
    for i,sign in ((0,-1),(2,1)):
        part=node(tree,'BsdfRefraction')
        # The same scatter as green, or the liquid turns pink and the stripes behind it green.
        part.distribution='GGX'
        link(tree,inp['Roughness'].links[0].from_socket,part.inputs['Roughness'])
        link(tree,(wet*(sign*spread)+ior).op('MAXIMUM',1.001).socket,part.inputs['IOR'])
        link(tree,way.vec(*[passed*kept[i].op('SQRT') if j==i else 0. for j in range(3)]).socket,part.inputs['Color'])
        add_=node(tree,'AddShader')
        link(tree,total,add_.inputs[0]);link(tree,part.outputs[0],add_.inputs[1])
        total=add_.outputs[0]
    return total

def smooth(x,a,b):
    t=min(1,max(0,(x-a)/(b-a)));return t*t*(3-2*t)

def liquid_tint(pool,at,here,height,axis,back,radius):
    """The color a ray through the point `at` of a round wall takes on its way across the liquid, as `trans` in glass.mat."""
    side=at.vec(*axis).op('CROSS_PRODUCT',back).unit()
    off=here.dot(side)*(1/1.33)  # the liquid bends the ray to the middle
    flat=back.dot(axis);level=(1.-flat*flat).op('MAXIMUM',.05).op('SQRT')
    way=((off*off*-1.+radius*radius).op('MAXIMUM',0.)).op('SQRT')*2.*level.op('POWER',-1.)*at.xyz()[1].op('LESS_THAN',pool['level'])
    way=way*height.op('GREATER_THAN',pool['block'])  # the thick floor under the liquid stays clear
    return at.vec(*[(way*-a).op('EXPONENT') for a in pool['stain']])

def opened(lens): return lens.get('rim') and 'mapLight' in s and not s.get('alpha')

def editor_lens(tree,bs,inside,m,lens):
    """A vessel the way the editor draws it, see vesselLens in liquid.js. The editor shows the background
    a little behind the vessel, not at infinity, so letters keep their size behind the glass. A ray that
    leaves the wall turns to where the camera sees that place: `reach` is how far behind."""
    geo=node(tree,'NewGeometry');path=node(tree,'LightPath')
    n,back,at=Term(tree,geo.outputs['Normal']),Term(tree,geo.outputs['Incoming']),Term(tree,geo.outputs['Position'])
    ior=max(1.001,min(2.5,m['ior']))
    def local(point):
        # Meshes keep the coordinates of their first pose, live moves are on the object.
        turn=node(tree,'VectorTransform')
        turn.vector_type='POINT';turn.convert_from='WORLD';turn.convert_to='OBJECT'
        link(tree,point.socket,turn.inputs['Vector'])
        return Term(tree,turn.outputs[0])-tuple(lens['origin'])
    axis=tuple(lens['axis']);room_light=lens['room']
    def light(amount):
        glow=node(tree,'Emission');glow.inputs['Color'].default_value=color(room_light)
        link(tree,amount.socket,glow.inputs['Strength'])
        return glow.outputs[0]
    def shaders(kind,a,b,factor=None):
        out=node(tree,kind);k=0
        if factor is not None: link(tree,factor.socket,out.inputs[0]);k=1
        link(tree,a,out.inputs[k]);link(tree,b,out.inputs[k+1])
        return out.outputs[0]
    here=local(at);height=here.dot(axis)
    # Under a thin bottom the wall goes on straight down, as it does in shellRay.
    out_=here-at.vec(*[height*a for a in axis])
    # What stands out of the body is a handle. The editor draws it solid, in the light of the room.
    handle=out_.op('LENGTH').op('GREATER_THAN',lens['reach']/2.4*1.01)
    turned=n if lens.get('floor') else (out_*-1.).unit().mix(n,handle).unit()
    bend=node(tree,'VectorMath');bend.operation='REFRACT'
    link(tree,(back*-1.).socket,bend.inputs[0]);link(tree,turned.socket,bend.inputs[1]);bend.inputs['Scale'].default_value=ior
    ray=Term(tree,bend.outputs['Vector'])
    eye=node(tree,'VectorTransform')
    eye.vector_type='POINT';eye.convert_from='CAMERA';eye.convert_to='WORLD';eye.inputs['Vector'].default_value=(0,0,0)
    eye=Term(tree,eye.outputs[0])
    seen=at+ray*lens['reach']-eye
    aim=seen.unit()
    pull=min(1.6,m['thickness'])
    if abs(pull-1)>.001:
        # The refraction slider: the editor mixes the picture through the glass with the plain view, on
        # the screen. A round wall keeps the lean of a ray and how far it passes the axis, so the way it
        # came from the camera is known where it leaves.
        turn=node(tree,'VectorTransform')
        turn.vector_type='VECTOR';turn.convert_from='CAMERA';turn.convert_to='WORLD';turn.inputs['Vector'].default_value=(0,0,1)
        ahead=Term(tree,turn.outputs[0])
        def flat(v): return v*v.dot(ahead).op('MAXIMUM',.01).op('POWER',-1.)
        lean,camera=ray.dot(axis),local(eye)
        camera=camera-at.vec(*[camera.dot(axis)*a for a in axis])
        miss=here.op('CROSS_PRODUCT',ray).dot(axis)*camera.op('LENGTH').op('POWER',-1.)
        inward=(1.-lean*lean-miss*miss).op('MAXIMUM',0.).op('SQRT')
        came=at.vec(*[lean*a for a in axis])-camera.unit()*inward-camera.unit().op('CROSS_PRODUCT',axis)*miss
        aim=flat(came).mix(flat(seen),pull).unit()
    # At the silhouette that direction may point back into the glass. The real one stays there.
    aim=ray.mix(aim,(aim.dot(n)*-1.).step(.02,.2)).unit()
    none=height*0.
    lip=none
    direct=Term(tree,path.outputs['Glossy Depth']).op('LESS_THAN',.5)
    # The solid block and the rounded rim are clear: straight from the front of the glass to its
    # back, with some light of the room over the picture.
    front=at+back*Term(tree,path.outputs['Ray Length'])
    start=local(front).dot(axis)
    first=Term(tree,path.outputs['Transmission Depth']).op('LESS_THAN',1.5)*direct
    clear=first*(1.-start.step(lens['block']*1.1,lens['block']*1.4))
    if lens.get('rim'):
        top,wall=lens['rim']
        lip=first*start.step(top-1.1*wall,top-.7*wall)
        clear=clear.op('MAXIMUM',lip);plain=clear*.3
    else:
        # The thick bottom of a closed bottle is one even tone, see `heel` in glass.mat.
        plain=first*(1.-start.step(lens['heel']*.9,lens['heel']*1.42))*.85
    # So is the floor inside: straight behind the place where the ray met it.
    clear=clear.op('MAXIMUM',direct*(1.-start.step(lens['block']*1.03,lens['block']*(1.4 if m.get('liquid') else 1.05))))
    aim=aim.mix((front-eye).unit(),clear).unit()
    # A refraction with the normal that sends the ray there, as rough as the blur of the editor:
    # a share of the frame height, see `glassBlur` in renderer.js. Matte glass scatters on top, clear
    # glass with a low gloss does not: the editor keeps the background readable through it.
    strong=2.5
    out=node(tree,'BsdfRefraction')
    out.inputs['IOR'].default_value=strong
    link(tree,(back*strong+aim).unit().socket,out.inputs['Normal'])
    share=m['blur']**2/16+max(0,2**(m['rough']*6-.3)-1)/1024
    soft=math.sqrt(share*math.tan(math.radians(s['fov']/2))/(strong-1))
    out.inputs['Roughness'].default_value=min(1,soft+min(1,m['blur']*2)*smooth(m['rough'],.1,.5)*m['rough']*.6)
    found=bs.inputs['Base Color'].links
    tint=Term(tree,found[0].from_socket).xyz() if found else list(bs.inputs['Base Color'].default_value)[:3]
    link(tree,at.vec(*[none+c**.5 if isinstance(c,float) else c.op('SQRT') for c in tint]).socket,out.inputs['Color'])
    mirror=node(tree,'BsdfGlossy')
    mirror.inputs['Roughness'].default_value=m['rough']
    mirror.inputs['Color'].default_value=color([1,1,1])
    fresnel=node(tree,'Fresnel');fresnel.inputs['IOR'].default_value=ior
    shine=Term(tree,fresnel.outputs[0])
    if lens.get('wet'):
        # A steep shoulder over the liquid would mirror the dark inside. The editor takes the wall as upright.
        upright=node(tree,'Fresnel');upright.inputs['IOR'].default_value=ior
        link(tree,(out_*-1.).unit().socket,upright.inputs['Normal'])
        shine=shine.op('MINIMUM',Term(tree,upright.outputs[0]))
    # In a new scene the front of an open glass brings the reflections, the milk and the handle, see editor_open.
    # The walls behind it only bend the ray, and mirror light that cannot leave. All of this is measured against
    # the backdrop, and a transparent file has none: it keeps the glass it has always had.
    fresh=opened(lens)
    if fresh:
        shine=shine.op('GREATER_THAN',.98)
        # The front knows how much of the light under the liquid is mirrored.
        if m.get('liquid'): shine=shine*at.xyz()[1].op('GREATER_THAN',m['liquid']['level'])
    left=shaders('MixShader',out.outputs[0],mirror.outputs[0],shine*(1.-clear))
    glow=node(tree,'Emission');glow.inputs['Strength'].default_value=1
    link(tree,at.vec(*[(.85-handle*.25)*r*(1. if lens.get('rim') else none+c**.5 if isinstance(c,float) else c.op('SQRT')) for r,c in zip(room_light,tint)]).socket,glow.inputs['Color'])
    # Satin glass is milky by itself, whatever stands behind it: `milk` in glass.mat, seen from the middle.
    # So is clear glass that lost its gloss.
    hazy=min(1,lens.get('haze',0)+m['rough']*.55)*.84*(1 if lens.get('haze') else smooth(m['rough'],.1,.2))
    if hazy:
        milk=node(tree,'Emission')
        link(tree,at.vec(*[(r*.84+.16)*.78*(none+c**.5 if isinstance(c,float) else c.op('SQRT')) for r,c in zip(room_light,tint)]).socket,milk.inputs['Color'])
        if not lens.get('strainer') and not fresh: left=shaders('MixShader',left,milk.outputs[0],none+hazy)
    if not fresh: left=shaders('MixShader',left,glow.outputs[0],plain.op('MAXIMUM',handle*.75))
    room=node(tree,'Attribute');room.attribute_name='wet_wall'
    outer=1.-Term(tree,room.outputs['Fac']);facing=1.-Term(tree,geo.outputs['Backfacing'])
    surface=shaders('MixShader',inside,left,(1.-facing)*outer.op('MAXIMUM',lip)*m.get('through',1))
    # The front keeps its soft highlight, and the picture behind it stays sharp.
    enter=node(tree,'BsdfRefraction');enter.inputs['IOR'].default_value=ior
    # A strainer inside is behind the matte wall, so there the front does the blur and the milk.
    enter.inputs['Roughness'].default_value=max(min(m['rough'],.03),m['blur']*.5 if lens.get('strainer') else 0)
    link(tree,out.inputs['Color'].links[0].from_socket,enter.inputs['Color'])
    entered=enter.outputs[0]
    if lens.get('strainer') and hazy:
        # The editor sees its milk through the liquid too, or tea turns into a pale wash of the room.
        if lens.get('stain'):
            lit=Term(tree,milk.inputs['Color'].links[0].from_socket)
            link(tree,(lit*liquid_tint(lens,at,here,height,axis,back,lens['reach']/2.4)).socket,milk.inputs['Color'])
        entered=shaders('MixShader',entered,milk.outputs[0],none+hazy)
    # Ribs and grain are a map on the wall, linked later in material().
    m['relief']=[a.inputs['Normal'] for a in (enter,mirror,fresnel)]
    dry=enter
    if fresh:
        dry=node(tree,'BsdfRefraction');dry.inputs['IOR'].default_value=ior
        dry.inputs['Roughness'].default_value=min(m['rough'],.03)
        link(tree,out.inputs['Color'].links[0].from_socket,dry.inputs['Color'])
        # The liquid keeps its own surface.
        above=(1.-outer)*m.get('through',1)
        if m.get('liquid'): above=above*at.xyz()[1].op('GREATER_THAN',m['liquid']['level'])
        surface=shaders('MixShader',surface,shaders('MixShader',dry.outputs[0],mirror.outputs[0],shine),above)
        nearest=facing*outer.op('MAXIMUM',Term(tree,path.outputs['Is Camera Ray']))
        surface=shaders('MixShader',surface,editor_open(tree,m,enter,height),nearest*m.get('through',1))
        # The ends of a handle stand inside the wall. The editor never shows them.
        stub=outer*(n*(facing*2.-1.)).dot(out_.unit()).op('LESS_THAN',.3)*out_.op('LENGTH').op('LESS_THAN',lens['reach']/2.4*.995)
        stub=stub*height.op('GREATER_THAN',top*.12)*height.op('LESS_THAN',top-1.5*wall)
        surface=shaders('MixShader',surface,node(tree,'BsdfTransparent').outputs[0],stub)
    else:
        surface=shaders('MixShader',surface,shaders('MixShader',entered,mirror.outputs[0],Term(tree,fresnel.outputs[0])),facing*outer*m.get('through',1))
        # The foot catches the lamps twice as strongly as the wall.
        foot=node(tree,'BsdfGlossy');foot.inputs['Roughness'].default_value=m['rough']
        lit=(1.-height.step(lens['heel']*.8,lens['heel']*1.42))*facing*outer*(.5*m['reflect'])
        link(tree,at.vec(lit,lit,lit).socket,foot.inputs['Color'])
        surface=shaders('AddShader',surface,foot.outputs[0])
    if lens.get('floor'):
        # Rings of light on the floor inside, the same as `foot` in glass.mat.
        level,radius=lens['floor']
        away=(here-at.vec(*[height*a for a in axis])).op('LENGTH')*(1/radius)
        floor=facing*(1.-outer)*height.op('LESS_THAN',level*1.02+radius*.004)*Term(tree,path.outputs['Diffuse Depth']).op('LESS_THAN',.5)
        def ring(r,w): return 1.-(away-r).op('ABSOLUTE').step(0,w)
        dark=away.step(.72,1.)*(.38 if lens.get('rim') else .81)*(.4 if m.get('liquid') else 1)
        # The editor has no picture mirrored in a dry floor.
        if not m.get('liquid'): surface=shaders('MixShader',surface,dry.outputs[0],floor*.8)
        surface=shaders('MixShader',surface,light(none),floor*dark)
        # An empty open glass has them on its front, see editor_open.
        if fresh and not m.get('liquid'): return surface
        # Under a liquid too, but not where the camera looks in over the rim.
        if fresh: floor=floor*Term(tree,path.outputs['Transmission Depth']).op('LESS_THAN',1.5)
        beam=ring(.84,.04)*.5+ring(.95,.018)*.85+ring(.73,.042)*(.25 if m.get('liquid') else .6)
        if fresh:
            aside=here.dot(at.vec(*axis).op('CROSS_PRODUCT',back).unit()).op('ABSOLUTE')*(2.4/lens['reach'])
            beam=beam+(1.-away.step(.72,1.))*aside.op('POWER',1.8)*.8
        surface=shaders('AddShader',surface,light(floor*beam))
    return surface

def cube_map(encoded,lod=0,angle=None):
    """A studio map as a panorama, and the height each of its pixels looks at. `lod` picks a softer level.
    `angle` turns it the way the editor does, whatever the saved rig asked for."""
    words=array(encoded,'<u4')
    n=int(words[9])
    if words[4]!=0x8c3a or not 1<=n<=512: raise ValueError('KTX format')
    u,v=np.meshgrid(np.arange(512)+.5,np.arange(256)+.5)
    # Editor is Y-up. Its inverse yaw is applied during cube lookup. Keep the
    # historic orientation only for old saved rigs that did not request the neutral profile.
    editor_y_up=angle is not None or s.get('environmentBasis')=='editor-y-up-v1'
    a=(u/512-.5)*(-2*math.pi)+(-1 if editor_y_up else 1)*math.radians(s['angle'] if angle is None else angle)
    b=(v/256-.5)*math.pi
    # Blender's equirectangular environment has Z up. Our scene has Y up.
    x,y,z=np.cos(a)*np.cos(b),np.sin(b),np.sin(a)*np.cos(b)
    if editor_y_up:z=-z
    f=np.argmax([x,-x,y,-y,z,-z],axis=0)
    mag=np.maximum.reduce([abs(x),abs(y),abs(z)])
    p,q=(np.choose(f,k)/mag*.5+.5 for k in ([-y,-y,z,-z,-y,-y],[-z,z,x,x,x,-x]))
    def level(l):
        side=n>>l;start=17+sum(6*(n>>k)**2+1 for k in range(l))
        faces=words[start:start+6*side*side].reshape(6,side,side)
        def decode(bits):
            def unpack(shift,k):
                v=bits>>shift
                e=((v>>k)&31).astype(int)
                return ((e>0)+(v&((1<<k)-1))/(1<<k))*np.exp2(np.maximum(e,1)-15.)
            return np.stack([unpack(0,6),unpack(11,6),unpack(22,5),np.ones(bits.shape)],axis=-1)
        def at(found,i,j): return found[f,np.clip(i,0,side-1),np.clip(j,0,side-1)]
        if not lod: return decode(at(faces,(p*side).astype(int),(q*side).astype(int)))
        soft=decode(faces)
        def light(i,j): return at(soft,i,j)
        i,j=p*side-.5,q*side-.5
        i0,j0=np.floor(i).astype(int),np.floor(j).astype(int);di,dj=(i-i0)[...,None],(j-j0)[...,None]
        return (light(i0,j0)*(1-dj)+light(i0,j0+1)*dj)*(1-di)+(light(i0+1,j0)*(1-dj)+light(i0+1,j0+1)*dj)*di
    lod=min(lod,int(words[14])-1);low=int(lod);share=lod-low
    return level(low) if not share else level(low)*(1-share)+level(low+1)*share,y

def soft_map(tree,way,rough):
    """The studio map the way the editor's glass looks it up, softer with roughness."""
    def look(tree,way):
        whole=image(tree,'TexEnvironment',cube_map(s['environment'],rough*5)[0])
        turn=node(tree,'Mapping');turn.inputs['Rotation'].default_value[0]=math.pi/2
        link(tree,way.socket,turn.inputs[0]);link(tree,turn.outputs[0],whole.inputs[0])
        return [Term(tree,whole.outputs[0])]
    return grouped(tree,'map%s'%rough,look,way)[0]

def editor_case(tree,m):
    """A case of flat glass the way the editor draws it, see glass.mat without a shell: every face turned
    to the camera is a thin film with a reflection, the scene goes on straight behind it. Physical walls
    mirror the lit map between themselves, and the inside drowns in that light."""
    n,back=surface_vectors(tree)
    case,ior,through=m['pane'],max(1.001,min(2.5,m['ior'])),m.get('through',1)
    f0=((ior-1)/(ior+1))**2
    edge=(1.-n.dot(back).op('ABSOLUTE').op('MINIMUM',1.)).op('POWER',2.25)
    kept=[(edge*(-.52*v)+(-.24*v)).op('EXPONENT') for v in case['film']]
    lost=1.-kept[0].op('MINIMUM',kept[1]).op('MINIMUM',kept[2])
    seen=1.-(edge*1.1+lost*.65+(1.075-through)).op('MINIMUM',1.)
    # A deep tint keeps its hue where the scene shows through, pale glass stays clear. The hue is light of the
    # room and not a colored filter: the picture under the render only knows how much of it shows, not in what color.
    hue=lost.step(0.,.3)*(case['deep']*through)
    haze=case['haze']*.4*through
    def layer(kind,parts):
        out=node(tree,kind);link(tree,edge.vec(*parts).socket,out.inputs['Color']);return out
    clear=layer('BsdfTransparent',[seen*(1-haze)]*3)
    # The editor mirrors the map twice: in the glass itself, and by the grazing sheen of its own light.
    lamp=.789*s['rig']['fill']*(.48 if s.get('envId')=='strip' else .68)
    sheen=(1.-n.dot(back).op('ABSOLUTE').op('MINIMUM',1.)).op('POWER',5.)*.8+f0
    own_glare=(edge*(1-f0)+2.1*f0)*m['reflect'];glare=own_glare*s['mapLight']+sheen*lamp
    body=(1.-seen)*(1.-hue)*((1-.86*through)*(1-haze)*lamp)
    # Matte glass is milky by itself, more so on the side of the lamp.
    key=node(tree,'CombineXYZ');aim_holo(key,s['rig']['axis']);holo_keys.append(key)
    lit=n.dot(Term(tree,key.outputs[0])).step(-.5,.94)*.64+.39
    # All of it is looked up, not traced: a random choice between the layers left grain on the walls behind.
    own=layer('Emission',[lit*k*((r*.74+.26)*haze)+(k-seen).op('MAXIMUM',0.)*hue*(r*(1-haze)) for r,k in zip(case['room'],kept)])
    mirrored=n*(n.dot(back)*2.)-back;card=studio_card(tree,mirrored,m['rough'])
    glow=soft_map(tree,mirrored,m['rough'])*glare+soft_map(tree,n,.6)*body*tuple(m['tint'])
    if card: glow=glow+card*own_glare
    # Nothing here is a lamp: the floor and the neighbours do not see it.
    unlit=1.-Term(tree,node(tree,'LightPath').outputs['Is Diffuse Ray'])
    link(tree,((glow+Term(tree,own.inputs['Color'].links[0].from_socket))*unlit).socket,own.inputs['Color'])
    front=node(tree,'AddShader');link(tree,clear.outputs[0],front.inputs[0]);link(tree,own.outputs[0],front.inputs[1])
    # The far side of a face is not drawn at all.
    face=node(tree,'MixShader')
    link(tree,node(tree,'NewGeometry').outputs['Backfacing'],face.inputs[0])
    far=node(tree,'BsdfTransparent')
    if m['blur'] and (len(s['items'])>1 or s.get('plate')):
        # Frosting scatters what stands behind the wall and the photo: the ray goes on a little aside, another way each time.
        far=node(tree,'BsdfRayPortal')
        chance=node(tree,'TexWhiteNoise');chance.noise_dimensions='4D'
        link(tree,(Term(tree,node(tree,'NewGeometry').outputs['Position'])*9173.).socket,chance.inputs['Vector'])
        u,v,_=Term(tree,chance.outputs['Color']).xyz()
        reach=(u.op('MAXIMUM',1e-4).op('LOGARITHM',math.e)*-1.).op('SQRT')*(m['blur']*.12)
        side=n.op('CROSS_PRODUCT',back).unit();up=back.op('CROSS_PRODUCT',side)
        aim=back*-1.+side*(reach*(v*6.2832).op('COSINE'))+up*(reach*(v*6.2832).op('SINE'))
        aim=aim.unit()
        if s.get('plate'):
            # A portal stays transparent and leaves the photo sharp. A bent ray sees it softly: the normal is
            # the one that sends it exactly there. The far side divides, so the ratio is 1/1.5.
            far=node(tree,'BsdfRefraction');far.inputs['Roughness'].default_value=0;far.inputs['IOR'].default_value=1.5
            far.inputs['Color'].default_value=(1,1,1,1)
            link(tree,(aim*(1/1.5)+back).unit().socket,far.inputs['Normal'])
        else: link(tree,aim.socket,far.inputs['Direction'])
    link(tree,front.outputs[0],face.inputs[1]);link(tree,far.outputs[0],face.inputs[2])
    return face.outputs[0]

def studio_card(tree,way,rough):
    """The softbox in a reflection, see studioCard in neighbours.glsl. Nothing when the light has none."""
    rig=s['rig']
    if not rig['gain']: return None
    key=node(tree,'CombineXYZ');aim_holo(key,rig['axis']);holo_keys.append(key)
    aim=Term(tree,key.outputs[0]);across=(aim*0.+(0.,1.,0.)).op('CROSS_PRODUCT',aim).unit();up=aim.op('CROSS_PRODUCT',across)
    facing=way.dot(aim);far=facing.op('MAXIMUM',.05).op('POWER',-1.)
    b=.018+rough*rough*1.65;wide=rig['width']*.58
    inside=[1.-(way.dot(v).op('ABSOLUTE')*far).step(size-b,size+b) for v,size in ((across,wide),(up,.87))]
    amount=inside[0]*inside[1]*facing.step(.05,.2)*(wide/(wide+b)/(1+b)*rig['gain']*1.36)
    return amount.vec(*[amount*c for c in rig['color']])

def as_editor(scene,keep,light,stain=None,rest=None):
    """What the glass lets through and adds, so that the view of the render shows what the curve of the editor
    makes of it. The editor holds a weak reflection back on a rich color, Khronos lays a white veil there."""
    grade=s.get('display',{}).get('grade')
    if not grade: return keep if rest is None else keep*rest,light
    # The liquid has already colored what comes from behind.
    if stain is not None: scene=stain*scene
    def back(c):
        # Back through the view of the render, see Khronos PBR Neutral. Pure white would need endless light.
        c=c.op('MINIMUM',.93);x,y,z=c.xyz();peak=x.op('MAXIMUM',y).op('MAXIMUM',z)
        far=peak.mix((1.-peak).op('POWER',-1.)*.0576+.52,peak.op('GREATER_THAN',.76))
        fade=(far-peak)*.15+1.;share=far*peak.op('MAXIMUM',1e-6).op('POWER',-1.)
        c=((c-peak*(1.-fade.op('POWER',-1.)))*(fade*share)).op('MAXIMUM',0.)
        x,y,z=c.xyz();low=x.op('MINIMUM',y).op('MINIMUM',z)
        return c+((low*(1/6.25)).op('SQRT')-low).mix(low*0.+.04,low.op('GREATER_THAN',.04))
    def shown(c):
        c=(c.op('MAXIMUM',1e-6)*(2**grade['exposure']/.18)).op('POWER',grade['contrast'])*.18
        grey=c.dot((.2126,.7152,.0722));mid=grade['mid']
        c=(grey+(c-grey)*grade['saturation']).op('MAXIMUM',0.)
        return back((c.op('MINIMUM',mid)*(1/mid)).op('POWER',grade['toe'])*mid+(c.op('MAXIMUM',mid)-mid)*grade['highlights'])
    plain=shown(keep*scene);around=back(keep*0.+scene)
    seen=(plain*around.op('MAXIMUM',1e-4).op('POWER',-1.)).op('MINIMUM',1.5)
    return seen if rest is None else seen*rest,(shown(keep*scene+light)-plain).op('MAXIMUM',0.)

def editor_open(tree,m,enter,height):
    """The front of an open glass the way the editor draws it, over the ray that `enter` bends."""
    m.setdefault('relief',[])
    looks={k:m[k] for k in ('lens','ior','rough','reflect','absorb')}
    keep,light,*stain=grouped(tree,'front'+json.dumps(looks),lambda tree,height:open_front(tree,looks,height),height)
    behind=tuple(not s.get('plate') and s.get('backgroundLinear') or m['lens']['room'])
    keep,own=grouped(tree,'view'+json.dumps(behind),lambda tree,*seen:as_editor(behind,*seen),keep,light,*stain)
    found=enter.inputs['Color'].links[0].from_socket
    link(tree,(Term(tree,found)*keep).socket,enter.inputs['Color'])
    glow=node(tree,'Emission');glow.inputs['Strength'].default_value=1
    # Nothing here is a lamp: the floor and the neighbours do not see it.
    unlit=1.-Term(tree,node(tree,'LightPath').outputs['Is Diffuse Ray'])
    link(tree,(own*unlit).socket,glow.inputs['Color'])
    front=node(tree,'AddShader');link(tree,enter.outputs[0],front.inputs[0]);link(tree,glow.outputs[0],front.inputs[1])
    return front.outputs[0]

def open_front(tree,m,height):
    """See the hollow branch of glass.mat: how much of the scene behind comes through (`keep`), and what the
    glass adds to it: its own light and the reflections."""
    lens=m['lens'];ior=max(1.001,min(2.5,m['ior']));rough=m['rough'];reflect=m['reflect'];room=lens['room']
    top,wall=lens['rim'];r=lens['reach']/2.4;inner=r-wall;block=lens['block']
    # The liquid touches the inner wall, the front only knows how high it stands.
    level=lens.get('level');wet=level is not None
    f0=((ior-1)/(ior+1))**2;weight=smooth(ior,1,1.32);clarity=1-smooth(rough,.045,.44);haze=lens['haze']
    n,back=surface_vectors(tree)
    def world(value,kind):
        turn=node(tree,'VectorTransform');turn.vector_type=kind;turn.convert_from='OBJECT';turn.convert_to='WORLD'
        turn.inputs['Vector'].default_value=tuple(value);return Term(tree,turn.outputs[0])
    axis=world(lens['axis'],'VECTOR')
    at=Term(tree,node(tree,'NewGeometry').outputs['Position'])
    rel=at-world(lens['origin'],'POINT')
    side=axis.op('CROSS_PRODUCT',back).unit();ahead=axis.op('CROSS_PRODUCT',side)
    lateral=rel.dot(side)*(1/r);wide=lateral.op('ABSOLUTE');off=wide.op('MINIMUM',.9999)
    sign=lateral.op('SIGN');rise=back.dot(axis)*-1.;run=(1.-rise*rise).op('MAXIMUM',1e-6).op('SQRT')
    nv=n.dot(back).op('ABSOLUTE').op('MINIMUM',1.);edge=(1.-nv).op('POWER',2.25)
    # Where a ray leaves the far wall, from the angles at the four faces, and how that wall mirrors it.
    def asin(x): return x.op('MINIMUM',1.).op('ARCSINE')
    chord=(inner*inner-off*off*(r*r)).op('MAXIMUM',0.).op('SQRT')*2.
    steep=(rise*-1.).op('MAXIMUM',0.)*(run.op('POWER',-1.))
    under=height*0.
    if wet:
        # The way of the ray through the liquid, as shellRay goes. `under` enters it through the wall, `dive`
        # through the surface, and in `gap` the wall over the surface is still in front of it. The surface stays
        # level when the vessel leans.
        over=at.xyz()[1]-level;under=over.op('LESS_THAN',0.)
        drop=back.xyz()[1].op('MAXIMUM',0.)*run.op('POWER',-1.)
        across=over*(drop.op('MAXIMUM',1e-4).op('POWER',-1.))
        gap=((off*off*-1.+1.).op('SQRT')*r-chord*.5-across).step(0.,wall*.3)*(1.-under)
        dive=(1.-under)*(1.-gap)*across.op('LESS_THAN',chord)
        # The handle and the far wall seen over the rim have no liquid behind them.
        lining=node(tree,'Attribute');lining.attribute_name='wet_wall'
        body=(1.-Term(tree,lining.outputs['Fac']))*(rel-axis*rel.dot(axis)).op('LENGTH').op('LESS_THAN',r*1.01)
        under=under*body;dive=dive*body;gap=gap*body*drop.op('GREATER_THAN',.001)
        # Water keeps 1.33 of what runs along each face: along the wall for `under`, along the surface for `dive`.
        sunk=(rise*rise*-1.+1.33**2).op('SQRT');fall=(run*run*-1.+1.33**2).op('SQRT')
        slope=(steep*run*sunk.op('POWER',-1.)).op('MAXIMUM',1e-4).mix(fall*run.op('POWER',-1.),dive)
        miss=off*r*(run*sunk.op('POWER',-1.)).mix(run*0.+1.,dive)
        chord=(miss*miss*-1.+inner*inner).op('MAXIMUM',0.).op('SQRT')*2.
        before=across.op('MINIMUM',chord)*dive
        floor=before+(height-steep*across*dive-block-steep*(wall/1.3)*under).op('MAXIMUM',0.)*slope.op('POWER',-1.)
        soak=under.op('MAXIMUM',dive);longer=(sunk*(1/1.33)).mix(run*(1/1.33),dive).op('POWER',-1.)*soak
        length=(floor.op('MINIMUM',chord)-before)*longer
        if not lens.get('floor'):
            # A thin bottom is lost in the liquid, see shellRay: the color goes on as deep as in the middle.
            # Not on the round heel: there shellRay starts inside the inner wall and never meets the liquid.
            bare=height.op('LESS_THAN',block*1.5)*(rel-axis*rel.dot(axis)).op('LENGTH').op('LESS_THAN',inner)
            rest=(chord-floor).op('MAXIMUM',0.)*longer*(1.-bare);length=length+rest;floor=chord*2.
        soaked=length.step(0.,inner*.5)
    lean=(asin(off)-asin(off*(1/ior))-asin(off*(r/inner)*(1.-under*(1-1/1.33)))+asin(off*(r/inner/ior)))*2.
    def ray(turn): return ahead*(turn.op('COSINE')*run)-side*(turn.op('SINE')*run*sign)+axis*rise
    leave=ray(lean);mirrored=ray(lean+math.pi-asin(off)*2.)
    outside=wide.op('GREATER_THAN',1.01)
    bend=node(tree,'VectorMath');bend.operation='REFRACT'
    link(tree,(back*-1.).socket,bend.inputs[0]);link(tree,n.socket,bend.inputs[1]);bend.inputs['Scale'].default_value=1/ior
    solid=Term(tree,bend.outputs['Vector']);radial=(rel-axis*rel.dot(axis)).unit()
    leave=leave.mix(solid,outside);mirrored=mirrored.mix(solid-radial*(solid.dot(radial)*2.),outside)
    key=node(tree,'CombineXYZ');aim_holo(key,s['rig']['axis']);holo_keys.append(key);bank=Term(tree,key.outputs[0])
    lx,ly,_=leave.xyz();wx=mirrored.xyz()[0]
    lip=1.-((top-height)*(1/wall)).step(.5,1.8)
    base=min(block,wall*2.7)
    into=height-block-steep*(wall/1.3)
    if wet: foot=soak*into.op('GREATER_THAN',0.)*(floor-chord).op('LESS_THAN',0.)
    else: foot=into.op('GREATER_THAN',0.)*(into-chord*steep).op('LESS_THAN',0.)
    slab=(1.-height.step(block*1.1,block*1.4))*(1.-foot)
    heel=1.-height.step(base*.8,base*1.42)
    distance=wide*r;wall_edge=distance.step(inner-r*.045,r)
    inside_edge=1.-(distance-inner).op('ABSOLUTE').step(0.,r*(.012+.13*rough))
    trapped=distance.op('GREATER_THAN',inner)*(1.-lip)*(1.-outside)
    mirror=trapped*.5
    if wet:
        inside_edge=inside_edge*(1.-soaked*.75)
        # How much of the far wall under the liquid is a mirror, see `seen` in shellRay.
        flat=(off*off*-1.+1.)*run*run
        shut=(1.-flat.mix(flat-.7689,dive).step(0.,.4))*1.6*soak*(1.-foot)*(1.-slab)*(1.-lip)*(1.-outside)
        mirror=mirror*(1.-soak)+shut.step(0.,2.)*(1.-dive*.7)
        trapped=trapped*(1.-soak)+shut
        # The mirror sends the light down along the wall.
        leave=leave.mix(ahead*(flat-.7689).op('MAXIMUM',0.).op('SQRT')-side*(sign*off*run)-axis*fall,dive)
        _,ly,_=leave.xyz()
    room=tuple(room)
    # The backdrop beside the picture: the floor of the set is lit, the flag over it is dark.
    keep=back*0.+(1.,1.,1.)
    if not s.get('plate'):
        low=(ly*-1.).step(.04,.85);high=ly.step(.05,.85);behind=s.get('backgroundLinear') or room
        gain=1.+low*.43-high*.84
        keep=(low*tuple(.7*(min(4.,c/max(b,.01))-1) for c,b in zip(room,behind))+1.)*gain
    add=back*0.
    if wet:
        # Through the bare wall over the surface the editor shows the backdrop and no liquid.
        add=(back*0.+tuple(not s.get('plate') and s.get('backgroundLinear') or room))*keep*gap;keep=keep*(1.-gap)
    def cover(colour,amount):
        nonlocal keep,add
        keep=keep*(1.-amount);add=add.mix(colour,amount)
    def dim(amount):
        nonlocal keep,add
        keep=keep*amount;add=add*amount
    around=soft_map(tree,leave,rough);card=studio_card(tree,leave,rough)
    if card: around=around+card
    cover((lx.step(-.45,.75)*(1.735*.44)+.065*.44)*room+around*.44,mirror)
    glass=((wx.step(-.55,.63)*1.357+.013)*.48+(ly.step(-.98,-.1)-.4).op('MAXIMUM',0.)*.32+mirrored.dot(bank).step(.32,.9).op('POWER',3.)*.54)*room+(.00156,.00312,.00468)
    cover(glass,(trapped*.4+wall_edge*.92+heel*.85).op('MINIMUM',1.)*(weight*(.57+.4*clarity)))
    band=wide.step(.73,.98)
    cover((lateral.step(-.87,.45)*.46+.055)*room,band*(.57*weight))
    dim(1.-inside_edge*(.89*clarity*weight))
    vertical=(height*(1/top)).op('MINIMUM',1.).op('MAXIMUM',0.);gather=(1.-vertical).op('POWER',4.)*.63
    hue=max(.03,*room);dim(gather*tuple(c/hue*.54-1 for c in room)+1.)
    annulus=height*0.
    if wet:
        aside=floor-chord*.5;away=(aside*aside+miss*miss).op('SQRT')*(1/inner)
        def ring(at,w): return 1.-(away-at).op('ABSOLUTE').step(0,w)
        distant=away.step(.72,1.)
        dim(1.-foot*(distant*.38+.13)*weight)
        add=add+foot*((1.-distant)*(wide.op('POWER',1.8)*.8+.01)+ring(.84,.04)*.5+ring(.95,.018)*.85)*room
        annulus=foot*ring(.73,.042)*(1.-soaked*.6)
    else:
        # Rings of light on the floor inside, where the ray through the front meets it.
        over=into*steep.op('MAXIMUM',1e-4).op('POWER',-1.)-chord*.5
        away=(over*over+off*off*(r*r)).op('SQRT')*(1/inner)
        def ring(at,w): return 1.-(away-at).op('ABSOLUTE').step(0,w)
        add=add+foot*(1.-lip)*((1.-away.step(.72,1.))*(wide.op('POWER',1.8)*.8+.01)+ring(.84,.04)*.5+ring(.95,.018)*.85)*room
        annulus=foot*ring(.73,.042)
    def veil(share,level,amount):
        # The clear block and the rounded rim: the plain picture with some light of the room over it.
        nonlocal keep,add
        keep=keep.mix(level*(1-share),amount);add=add.mix(level*tuple(c*share for c in room),amount)
    veil(.3,(lateral*.14+.84)*(1.-band*(1.-lateral.step(-.2,.9))*.5),slab)
    veil(.35,.82-wide.step(.5,.97)*.5,lip)
    if wet:
        # The surface mirrors the room, and climbs the wall: a bright lip over a dark hollow.
        veil(4/9,dive*0.+.9,dive*.35)
        def band(at,sharp): return ((climb-at)*(climb-at)*-sharp).op('EXPONENT')
        climb=over-steep*(wall/1.3);climb=climb*(1/(r*.022));full=soak*(1.-wall_edge)*weight
        dim(1.-band(-1.1,.8)*full*.42);add=add+band(.3,2.2)*full*.34*room
        climb=(before-chord)*slope*(1/(r*.022));full=full*dive*(1.-foot)
        dim(1.-band(-1.1,.8)*full*.26);add=add+band(.3,2.2)*full*.22*room
    scatter=min(1,haze+rough*.55)*.84
    lit=n.dot(bank).step(-.5,.94)*.92+.34
    cover(lit*tuple(c*.84+.16 for c in room),scatter)
    # Glass on the way, both walls.
    way=((1.-off*off*(1/ior**2)).op('SQRT')*r-(inner*inner-off*off*(r*r/ior**2)).op('MAXIMUM',0.).op('SQRT'))*2.
    add=add*way.vec(*[(way*(-1.4*a)).op('EXPONENT') for a in m['absorb']])
    dim(.91-edge*.88)
    if wet:
        # The editor sees all of this through the liquid, or tea turns into a pale wash of the room.
        def through(way): return add.vec(*[(way*-a).op('EXPONENT') for a in lens['stain']])
        tea=[through(length)]+([] if lens.get('floor') else [through(rest)]);add=add*tea[0]
    leg=1.-(mirrored.dot(bank)-.85).op('ABSOLUTE').step(.005,.15)
    def glare(tree,lip,leg,plain,lateral,rings,vertical,mirrored,slab):
        """The reflections and the sharp glints."""
        n,back=surface_vectors(tree)
        fresnel=(1.-n.dot(back).op('ABSOLUTE').op('MINIMUM',1.)).op('POWER',4.)*(1-f0)+f0
        mirror=n*(n.dot(back)*2.)-back;mx,my,_=mirror.xyz()
        radiance=soft_map(tree,mirror,rough)*s['mapLight'];card=studio_card(tree,mirror,rough)
        if card: radiance=radiance+card
        shine=(radiance*.92+(mx.step(-.64,.78)*.74+.06+(my*-1.).op('MAXIMUM',0.)*.85)*room)*fresnel
        if card: shine=shine+(card*2.7+studio_card(tree,mirrored,rough+.035)*((1.-slab)*1.7))*fresnel
        shine=shine+leg*room+radiance*plain
        rim_light=radiance+tuple(c*.12 for c in room)
        if card: rim_light=rim_light+card*1.6
        shine=shine.mix(rim_light*fresnel,lip)*reflect
        sharp=(1-smooth(rough,.065,.34))*(1-smooth(haze,0,.85))*smooth(ior,.999,1.4)*reflect
        if sharp:
            glint=((lateral*.49+1.)*((lateral*lateral+1.).op('SQRT')*math.hypot(.49,1)).op('POWER',-1.)).op('MAXIMUM',0.).op('POWER',48.)
            shine=shine+((glint*2.4+.48)*rings*tuple(c*.82+.15 for c in room)+(1.-vertical).op('POWER',7.)*.54*glint*room)*((1.-lip)*sharp)
        return [shine]
    def line(at,size): return 1.-(wide-at).op('ABSOLUTE').step(0.,size)
    within=line(.902,.008+.021*rough)*.31
    if wet: within=within*(1.-soaked*.8)
    plain=wall_edge*.33+heel*.5+axis.dot(n).op('ABSOLUTE')*.14
    return keep,add+grouped(tree,'glare'+json.dumps(m),glare,lip,(inside_edge*.85+wall_edge*.2)*leg,plain,lateral,
        annulus*.62+within+line(.963,.013+.017*rough)*.87,vertical,mirrored,slab)[0],*(tea if wet else [])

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
    if m['blur'] and not m.get('frost') and not m.get('lens'):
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
    if m.get('lens') and not m.get('frost'):
        # The inner wall does not blur the background either, see editor_lens.
        room=node(tree,'Attribute');room.attribute_name='wet_wall'
        link(tree,(Term(tree,room.outputs['Fac'])*(min(polish,.03)-polish)+polish).socket,inp['Roughness'])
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
    surface=liquid_surface(tree,bs,m,transparent) if m.get('liquid') else bs.outputs[0]
    if m.get('lens') and not m.get('frost'): surface=editor_lens(tree,bs,surface,m,m['lens'])
    if m.get('pane'): surface=editor_case(tree,m)
    link(tree,node(tree,'LightPath').outputs['Is Shadow Ray'],direct.inputs[0])
    link(tree,surface,direct.inputs[1])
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

weave_images={}
# How much of the editor sheen and relief Cycles needs for the same look.
NAP,RELIEF=.1,2.2
def weave(tree,inp,m,tint):
    """The yarns of assets/textile.mat: their relief, their roughness and the soft light of the nap."""
    w=m['weave'];key=w['key']
    if key not in weave_images:
        yarn=array(s['weaves'][key],'u1');n=math.isqrt(len(yarn)//4)
        yarn=yarn.reshape(n,n,4)/255.
        lean=yarn[:,:,:2]*2-1
        up=np.sqrt(np.clip(1-(lean**2).sum(axis=2),.0,1)).clip(.38)
        slope=np.dstack((lean/up[:,:,None]*w['bump']*RELIEF,np.ones((n,n))))
        slope/=np.linalg.norm(slope,axis=2,keepdims=True)
        weave_images[key]=[image(tree,'TexImage',np.dstack((a,np.ones((n,n))))).image for a in (slope*.5+.5,np.dstack((yarn[:,:,2],yarn[:,:,3],yarn[:,:,3])))]
    uv=node(tree,'UVMap');uv.uv_map='fine12mm'
    maps=[]
    for im in weave_images[key]:
        tex=node(tree,'TexImage');tex.image=im;tex.extension='REPEAT'
        link(tree,uv.outputs[0],tex.inputs[0]);maps.append(tex.outputs['Color'])
    n=node(tree,'NormalMap');n.uv_map='fine12mm'
    link(tree,maps[0],n.inputs['Color']);link(tree,n.outputs[0],inp['Normal'])
    rough,nap,_=Term(tree,maps[1]).xyz()
    link(tree,(w['rough']+(rough-.5)*.28+(nap-.5)*.23).op('MINIMUM',1.).socket,inp['Roughness'])
    link(tree,((1.+(nap-.5)*.46)*w['sheen']*NAP).op('MINIMUM',1.).socket,inp['Sheen Weight'])
    inp['Sheen Roughness'].default_value=w['rough']
    inp['Sheen Tint'].default_value=(*[max(0.,v)**.75 for v in tint],1)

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

parts={}
def grouped(tree,key,build,*inputs):
    """A long formula in a node group of its own, built once for the same key. Blender goes over the whole tree
    after every change to it: a thousand nodes in one tree take ten seconds, in groups less than one."""
    group=parts.get(key)
    if not group:
        group=parts[key]=bpy.data.node_groups.new('part','ShaderNodeTree')
        def socket(term,way): group.interface.new_socket('v',in_out=way,socket_type='NodeSocketVector' if term.vector else 'NodeSocketFloat')
        for i in inputs: socket(i,'INPUT')
        given=group.nodes.new('NodeGroupInput').outputs
        found=build(group,*(Term(group,given[i]) for i in range(len(inputs))))
        for o in found: socket(o,'OUTPUT')
        result=group.nodes.new('NodeGroupOutput').inputs
        for i,o in enumerate(found): link(group,o.socket,result[i])
    n=node(tree,'Group');n.node_tree=group
    for i,value in enumerate(inputs): link(tree,value.socket,n.inputs[i])
    return [Term(tree,o) for o in n.outputs]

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
        link(tree,t.socket,local.inputs['Vector'])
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
    # Ink on a finished metal thing: the metal keeps the colour it took from the backdrop.
    if not m.get('holo') and m['film'][3]>1: base=base*0.+tuple(inp['Base Color'].default_value)[:3]
    if m.get('holo'): rough=(extra*(-.09*m['holo'][2])+rough).op('MAXIMUM',.08)
    elif extra: rough,metal=extra*(.15-rough)+rough,extra*(.91-metal)+metal
    if tex:
        ink=Term(tree,tex.outputs['Alpha'])
        # Ink on metal paper takes the lamp like the ink of a varnished card.
        plain=1 if m.get('holo') or m['film'][0] else overlit({'varnish':1,'rough':1})
        # The foil of a flat paper thing takes a part of the light from its ink too, as in print.mat.
        if m.get('mirror') and m['film'][3]<2: plain*=1-.22*m['metal']
        base=base.mix(Term(tree,tex.outputs['Color'])*plain,ink)
        rough=ink*(.40-rough)+rough
        metal=(1.-ink)*metal
        if m.get('holo'): coat=(1.-ink)*coat
    put(base.op('MAXIMUM',0.).op('MINIMUM',1.),'Base Color')
    for value,name in ((rough,'Roughness'),(metal,'Metallic'),(coat,'Coat Weight')): put(value,name)

def foil_set(tree,room,m,eye,n,place):
    """The light that a metal face takes from the floor and from the lamp, on top of its softbox: the end of material() in print.mat.
    Pairs of a colour and how strong it is."""
    rough,metal=m['rough'],m['metal']
    def cross(a,b): return (a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0])
    lamp=tuple(room['lamp']);u=cross((0,1,0),lamp);size=math.hypot(*u) or 1.;u=tuple(k/size for k in u);v=cross(lamp,u)
    ray=(eye*-1.).op('REFLECT',n).unit()
    x,y,_=ray.xyz();facing,across,up=ray.dot(lamp),ray.dot(u),ray.dot(v)
    spread=rough*.84;tinted=metal*min(1.,room['bounce']*5)
    lower=1.-y.step(-.78-spread,.35+spread)
    side=x.step(-.68-spread,.74+spread)
    wrap=(lower*.44+side*.21+.28)*min(1.,room['bounce']*3.8)
    band=(1.-(across-.88).op('ABSOLUTE').step(.10,.24+spread*.88))*facing.step(-.65,0.)
    far=place.xyz()[1].op('MAXIMUM',0.)*room['reach']
    near=(far*.21+1.).op('POWER',-1.)
    rim=(1.-eye.dot(n).op('ABSOLUTE').op('MINIMUM',1.)).step(.68,.98)
    floor=(near*.3+rim*.28)*tinted+wrap*(lower*.59+side*.06+.035)*(1.-band*.9)
    soft=.018+rough*rough*1.65;wide=room['width']*.58
    front=facing.op('MAXIMUM',.05)
    card=(1.-across.op('ABSOLUTE').op('DIVIDE',front).step(wide-soft,wide+soft))*(1.-up.op('ABSOLUTE').op('DIVIDE',front).step(.87-soft,.87+soft))*facing.step(.05,.2)
    card=card*(wide/(wide+soft)/(1.+soft)*(1.+1.9*tinted))
    skin=.075+.09*m.get('coat',0)
    if not m.get('mirror'): return floor
    hue=[skin+(c-skin)*metal for c in m['mirror']['color']]
    return[([a*b for a,b in zip(hue,light)],strength) for light,strength in ((room['floor'],floor),(room['card'],card)) if max(light)>0]

def foil_mirror(tree,surface,inp,m,tex,white=None):
    """The softbox that a flat metal face mirrors, foilRig of packaging-finishes.js: the same place, the same fade as the probe of print.mat."""
    rig,metal,rough=m['mirror'],m['metal'],m['rough']
    geo=node(tree,'NewGeometry')
    eye=Term(tree,geo.outputs['Incoming'])
    n=Term(tree,inp['Normal'].links[0].from_socket if inp['Normal'].links else geo.outputs['Normal'])
    ray=((eye*-1.).op('REFLECT',n)+(Term(tree,geo.outputs['Position'])-tuple(rig['center']))*.42).unit()
    x,y,z=ray.xyz()
    turn,rise=x.op('ARCTAN2',z)*(180/math.pi),y.op('ARCSINE')*(180/math.pi)
    light=turn*0.+rig['amb']
    for a,e,w,h,power,soft in rig['boxes']:
        soft+=rough*40
        side=((turn-a+540.)*(1/360)).fract()*360.-180.
        inside=(1.-side.op('ABSOLUTE').step(w-soft,w+soft))*(1.-(rise-e).op('ABSOLUTE').step(h-soft,h+soft))
        light=light.mix(power,inside)
    lamp=((light-.62)*(1/1.98)).op('MAXIMUM',0.).op('MINIMUM',1.)
    light=(light*(light*(1/1.3)).op('POWER',rig['deep'])+lamp*lamp*rig['shine']).op('DIVIDE',light*rig['hold']+1.)
    edge=(1.-eye.dot(n).op('ABSOLUTE').op('MINIMUM',1.)).op('POWER',4.)*.5
    wide=min(1.,max(0.,(rough-.27)/.49))
    share=(edge+(.075+.845*metal)).op('MINIMUM',.96)*(metal*(1-wide*wide*(3-2*wide)))
    if tex: share=share*(1.-Term(tree,tex.outputs['Alpha']))
    # Only the camera sees it: the softbox is not a lamp for the rest of the set.
    share=share*Term(tree,node(tree,'LightPath').outputs['Is Camera Ray'])
    glow,mix=node(tree,'Emission'),node(tree,'MixShader')
    glow.inputs[0].default_value=color(rig['color'])
    if white:
        # The softboxes of a glossy badge: the foil gives way to their white as the print does, so the two never add up.
        link(tree,((1.-white)*tuple(rig['color'])*(light*(1/metal))+white).socket,glow.inputs[0])
        glow.inputs[1].default_value=1
    else: link(tree,(light*(1/metal)).socket,glow.inputs[1])
    link(tree,share.socket,mix.inputs[0]);link(tree,surface,mix.inputs[1]);link(tree,glow.outputs[0],mix.inputs[2])
    shown=foil_set(tree,rig['set'],m,eye,n,Term(tree,geo.outputs['Position'])) if rig.get('set') else []
    # Ink is not metal. On a finished metal thing it still shows the softbox faintly, as in print.mat, and that makes it paler.
    if tex:
        ink=Term(tree,tex.outputs['Alpha'])
        shown=[(hue,strength*(1.-ink)) for hue,strength in shown]
        if (m.get('film') or [0]*4)[3]>1: shown.append(([1,1,1],light*ink*((.075+.06*m.get('coat',0))*.83)))
    for hue,strength in shown:
        extra,both=node(tree,'Emission'),node(tree,'AddShader')
        extra.inputs[0].default_value=color(hue)
        # Under the white of a softbox this light gives way too.
        if white: link(tree,((1.-white)*tuple(hue)).socket,extra.inputs[0])
        # Only the camera sees the light, the same as the softbox above.
        link(tree,(strength*Term(tree,node(tree,'LightPath').outputs['Is Camera Ray'])).socket,extra.inputs[1])
        link(tree,mix.outputs[0],both.inputs[0]);link(tree,extra.outputs[0],both.inputs[1]);mix=both
    # The metal took the place of the varnish over it. Its sheen goes back on top at a low angle, where such a face turned black.
    # Head on the paint keeps its colour, as in the editor.
    sheen,skin,both=node(tree,'BsdfGlossy'),node(tree,'Fresnel'),node(tree,'MixShader')
    sheen.inputs['Color'].default_value=color([1,1,1]);sheen.inputs['Roughness'].default_value=max(.08,rough)
    skin.inputs['IOR'].default_value=1.5
    for part in (sheen,skin):
        if inp['Normal'].links: link(tree,inp['Normal'].links[0].from_socket,part.inputs['Normal'])
    link(tree,(share*((Term(tree,skin.outputs[0])-.05)*1.05).op('MAXIMUM',0.)).socket,both.inputs[0]);link(tree,mix.outputs[0],both.inputs[1]);link(tree,sheen.outputs[0],both.inputs[2])
    return both.outputs[0]

def round_metal(tree,surface,inp,m,tex):
    """The floor in a can, a flask or a metal mug. No ray sees the floor here, so between the lamps such a body went black."""
    geo=node(tree,'NewGeometry')
    eye,place=(Term(tree,geo.outputs[k]) for k in ('Incoming','Position'))
    n=Term(tree,inp['Normal'].links[0].from_socket if inp['Normal'].links else geo.outputs['Normal'])
    light=foil_set(tree,m['set'],m,eye,n,place)
    skin,metal=.075+.09*m.get('coat',0),m['metal']
    ink=Term(tree,tex.outputs['Alpha']) if tex and m.get('film') else None
    # Without a finish of its own the print is metal too and shows the floor in its own colour.
    base=Term(tree,tex.outputs['Color']) if tex and not ink else tuple(m['tint'])
    hue=(base*metal+skin*(1-metal))*tuple(m['set']['floor']) if isinstance(base,Term) else [(c*metal+skin*(1-metal))*f for c,f in zip(base,m['set']['floor'])]
    if ink: light=light*(1.-ink)
    glow,both=node(tree,'Emission'),node(tree,'AddShader')
    if isinstance(hue,Term): link(tree,hue.socket,glow.inputs[0])
    else: glow.inputs[0].default_value=color(hue)
    # Only the camera sees it, the same as the light in a flat foil.
    link(tree,(light*Term(tree,node(tree,'LightPath').outputs['Is Camera Ray'])).socket,glow.inputs[1])
    link(tree,surface,both.inputs[0]);link(tree,glow.outputs[0],both.inputs[1])
    return both.outputs[0]

gloss_keys=[]
glare_keys=[]
def screen_gloss(tree,m):
    """Softboxes in the glass of a screen, the formula of assets/display.mat. Adds light, never a shadow."""
    key,density,w,b=m['panel']
    geo=node(tree,'NewGeometry')
    eye,n=(Term(tree,geo.outputs[k]) for k in ('Incoming','Normal'))
    x,y,z=(eye*-1.).op('REFLECT',n).xyz()
    toward=node(tree,'Value');toward.outputs[0].default_value=key
    gloss_keys.append(toward.outputs[0])
    turn=(x.op('ARCTAN2',z)-Term(tree,toward.outputs[0])+y.op('ARCSINE')*1.1)*density
    u=(turn+.5).fract()-.5
    wide=u.step(-w-b,-w+b)*(1.-u.step(w-b,w+b))*(.72-u*(.28/w))
    slim=1.-(u+(w+.07)).op('ABSOLUTE').step(.022-b*.5,.022+b*.5)
    fresnel=(1.-eye.dot(n)).op('MAXIMUM',0.).op('POWER',3.)*.42+.1
    # Only the camera sees it: the panels are not a lamp for the rest of the set.
    shine=(wide+slim*.8)*fresnel*Term(tree,node(tree,'LightPath').outputs['Is Camera Ray'])
    clear,light,both=node(tree,'BsdfTransparent'),node(tree,'Emission'),node(tree,'AddShader')
    through=1.-shine*.5
    through.put(through.vec(through,through,through),clear.inputs[0])
    light.inputs[0].default_value=color(m['light'])
    shine.put(shine,light.inputs[1])
    link(tree,clear.outputs[0],both.inputs[0])
    link(tree,light.outputs[0],both.inputs[1])
    return both.outputs[0]

def glare_place(m,v):
    """Where the first softbox stands and where the rows overhead cross, softboxGlare in studio-finish.js."""
    x,y,z=v;turn=math.atan2(x,z)
    if m.get('sign'): return turn,0.
    return turn-.5774*math.asin(max(-1.,min(1.,y/math.hypot(x,y,z))))+m['aside'],(x*.866+z*.5)/max(.2,abs(y))+m['aside']

def glare(tree,m,ink):
    """How much white the softboxes lay over the color `ink`, the formula of assets/glare.glsl."""
    n,eye=surface_vectors(tree);sign=m.get('sign')
    places=[]
    for v in glare_place(m,m['from']):
        value=node(tree,'Value').outputs[0];value.default_value=v;places.append(value)
    # Softboxes that stand at the key light go around with it.
    if m['from']==s['rig']['axis']: glare_keys.append((m,places))
    def edge(d,wide,soft): return 1.-d.op('ABSOLUTE').step(wide-soft,wide+soft)
    def build(tree,ray,normal,eye,ink,turn,over):
        x,y,z=ray.xyz();ny=normal.xyz()[1].op('ABSOLUTE')
        if sign:
            u=((x.op('ARCTAN2',z)-turn+y.op('ARCSINE')*1.1)*2.8647890+.5).fract()-.5
            shine=edge(u,.1,.006)*(.72-u*2.8)+edge(u+.17,.022,.003)*.8
            shine=shine*((1.-ray.dot(normal).op('ABSOLUTE').op('MINIMUM',1.)).op('POWER',3.)*2.5+.6)
        else:
            step=m['step'];wide,soft=step*.086,step*.046
            near=((x.op('ARCTAN2',z)-turn-y.op('ARCSINE')*.5774)*(1/step)+.5).op('FLOOR');shine=0.
            for i in (-1.,0.,1.):
                a=(near+i)*step+turn;c,k=a.op('COSINE'),a.op('SINE');away=x*k+z*c
                shine=(edge(((x*c-z*k)*.866-y*.5).op('DIVIDE',away.op('MAXIMUM',.05)),wide,soft)*away.op('GREATER_THAN',.05)).op('MAXIMUM',shine)
            rows=((x*.866+z*.5).op('DIVIDE',y.op('ABSOLUTE').op('MAXIMUM',.05))-over)*(1/step)
            shine=shine.mix(edge(((rows+.5).fract()-.5)*step,wide,soft),ny.step(.6,.8))
        shine=shine.op('MINIMUM',1.)
        share=[]
        for c in ink.xyz():
            c=c.op('MAXIMUM',0.).op('MINIMUM',1.)
            d=(c*c*6.25).mix(c-.04,c.op('GREATER_THAN',.08))
            seen=(d*12.92).mix(d.op('MAXIMUM',.0001).op('POWER',1/2.4)*1.055-.055,d.op('GREATER_THAN',.0031308))
            seen=seen+(1.-seen)*.26*shine
            d=(seen*(1/12.92)).mix(((seen+.055)*(1/1.055)).op('POWER',2.4),seen.op('GREATER_THAN',.04045))
            back=(d.op('MAXIMUM',0.).op('SQRT')*.4).mix(d+.04,d.op('GREATER_THAN',.04))
            share.append((back-c).op('DIVIDE',1.04-c).op('MAXIMUM',0.).op('MINIMUM',1.))
        return shine.vec(*share),
    white,=grouped(tree,('glare',sign or m['step']),build,(eye*-1.).op('REFLECT',n),n,eye,ink,*(Term(tree,p) for p in places))
    # Only the camera sees it: the softboxes are not a lamp for the rest of the set.
    return white*Term(tree,node(tree,'LightPath').outputs['Is Camera Ray'])

def border_glare(tree,m):
    """The softboxes on the black border of a pane. The picture inside has its own."""
    chart=node(tree,'UVMap');chart.uv_map='Artwork'
    u,v,_=Term(tree,chart.outputs[0]).xyz();a,b,c,d=m['picture']
    white=glare(tree,m['glare'],u.vec(0.,0.,0.)).xyz()[0]*(1.-u.op('GREATER_THAN',a)*u.op('LESS_THAN',c)*v.op('GREATER_THAN',1-d)*v.op('LESS_THAN',1-b))
    clear,light,both=node(tree,'BsdfTransparent'),node(tree,'Emission'),node(tree,'AddShader')
    through=1.-white
    through.put(through.vec(through,through,through),clear.inputs[0])
    light.inputs[0].default_value=(1,1,1,1)
    white.put(white,light.inputs[1])
    link(tree,clear.outputs[0],both.inputs[0])
    link(tree,light.outputs[0],both.inputs[1])
    return both.outputs[0]

def streak(tree,aspect,edge,place=.2,slide=1.):
    """How strong the one straight diagonal band is here, the formula of assets/display.mat and assets/print.mat."""
    n,eye=surface_vectors(tree)
    chart=node(tree,'UVMap');chart.uv_map='Artwork'
    u,v,_=Term(tree,chart.outputs[0]).xyz()
    along=node(tree,'Tangent');along.direction_type='UV_MAP';along.uv_map='Artwork'
    across=Term(tree,along.outputs[0]);inner,outer=edge
    d=((u-.5)*(aspect*.866)-(v-.5)*.5)*(1/(.433*aspect+.25))-place-(across.dot(eye)*.5).op('MAXIMUM',-.3).op('MINIMUM',.3)*slide
    band=d.step(-outer,-inner)*(1.-d.step(inner,outer))*(.8-d)
    shine=band*((1.-n.dot(eye).op('ABSOLUTE').op('MINIMUM',1.)).op('POWER',3.)*.25+.115)
    # Only the camera sees it: the reflection is not a lamp for the rest of the set.
    return shine*Term(tree,node(tree,'LightPath').outputs['Is Camera Ray'])

def screen_streak(tree,m):
    """The band in the glass of a screen or a badge."""
    place,half,slide=m['place']
    shine=streak(tree,m['streak'],(half,half+.05),place,slide)
    clear,light,both=node(tree,'BsdfTransparent'),node(tree,'Emission'),node(tree,'AddShader')
    through=1.-shine
    through.put(through.vec(through,through,through),clear.inputs[0])
    light.inputs[0].default_value=(1,1,1,1)
    shine.put(shine,light.inputs[1])
    link(tree,clear.outputs[0],both.inputs[0])
    link(tree,light.outputs[0],both.inputs[1])
    return both.outputs[0]

has_glass=any((m or {}).get('glass') for item in s['items'] for m in item['surfaces'])
# Parallel rays see one point of a photo behind glass. From this far away they are parallel to a pixel and see all of it.
far_eye=3000. if has_glass and s.get('plate') else 0.
if far_eye and s.get('ortho'): s['fov']=math.degrees(2*math.atan(s['ortho']/2/far_eye))
# The room pictures wait here for the light of an open wall: the colour to set, the item, the way the picture looks.
rooms=[]
# In the neutral view the sun here is about 1.4 times brighter than the lamp of the editor. Paper, glazes and glass have factors
# of their own. A screen, the metal of a laptop, cloth and satin give the extra back by the share of the lamp. By the map alone nothing changes.
def overlit(m,laptop=False,covered=False,plain=True):
    if not s.get('floorBelow'): return 1
    lamp,sky=s['rig']['key'],s['rig']['fill']*(.48 if s.get('envId')=='strip' else .68)*1.1
    # How much brighter each of the two is here than in the editor. A screen and a deck get less of the map: the floor hides half of it.
    if m.get('screen'): sun,dome=1.36,.5
    elif laptop and m.get('metal',0)>=.1: sun,dome=1.36,.1
    # A varnished card faces the lamp: without this its yellow burned out to lemon.
    elif m.get('varnish'): sun,dome=1.45,1.
    # The neck strap of a badge and its hook hang in the full light of the lamp.
    elif m.get('strap'): sun,dome=(2.1,1.) if m.get('metal',0)>=.1 else (1.33,1.)
    # So does a card in a clear holder.
    elif covered: sun,dome=1.36,1.
    # Under a lamp stronger than the map a metal cap goes white, and a thin varnish pales the color under it. The more the lamp leads, the more is taken back.
    # A device and a badge are matched part by part above, so they are not plain.
    # Satin, metal .14, is a sheen on paint and not a cap: taken back as a cap a satin mug went dark, with nothing taken back its cream went white.
    elif plain and m.get('metal')==.14: sun,dome=1.43,1.
    # The faces of a flat metal thing share one light. Taken back as a cap a book went dark, while a folder and a box did not.
    # A round body has the light of the floor on top, and gives up for it what the editor takes off.
    elif m.get('mirror'): return 1
    elif m.get('set'): return 1-.22*m['metal']
    elif plain and lamp>sky and m.get('metal',0)>=.1 and not m.get('film'): sun,dome=1+2.08*(1-sky/lamp),1.
    elif plain and lamp>sky and 0<m.get('coat',0)<=.3 and m.get('metal',0)<.1 and not m.get('polymer'): sun,dome=1+.81*(1-sky/lamp),1.
    elif m.get('metal',0)>=.1 or any(m.get(k) for k in ('coat','polymer','tube','holo','film','decal','glass','gloss')): return 1
    elif m.get('cloth'): sun,dome=1.45,1.
    # A satin poster in a scene of signs has no lamp and a map of its own strength.
    elif m['rough']<.5 and not s.get('signs'): sun,dome=1.43,1.
    # Matte paper has its own .8 for an even light. Under a strong lamp that is not enough, and cream paper turned white.
    elif s.get('evenPaper') and lamp+sky: return min(1.,(lamp+sky)/(1.45*lamp+sky)/.8)
    else: return 1
    return min(1.,(lamp+sky)/(sun*lamp+dome*sky)) if lamp+sky else 1
GLOW_DEEP,GLOW_LIGHT,GLOW_THROUGH,GLOW_SIDES,GLOW_INK=(.45,.95),(.26,1.26,1.08),.065,.8,.8
lamp_keys=[]
def material(m,lining=None,laptop=False,covered=False,plain=True):
    mat=bpy.data.materials.new('Mogup')
    mat.use_nodes=True
    tree=mat.node_tree
    if m.get('gloss'):
        glass=border_glare if 'glare' in m['gloss'] else screen_streak if 'streak' in m['gloss'] else screen_gloss
        link(tree,glass(tree,m['gloss']),tree.nodes.get('Material Output').inputs['Surface'])
        # Only the camera sees it, so no ray looks for light there.
        if glass is not screen_gloss: mat.cycles.emission_sampling='NONE'
        return mat
    bs=tree.nodes.get('Principled BSDF')
    inp=bs.inputs
    out=tree.nodes.get('Material Output').inputs
    tint=m.get('tint',[1,1,1])
    inp['Base Color'].default_value=color(tint)
    inp['Metallic'].default_value=m.get('metal',0)
    rough=m['rough']
    if m.get('own'):
        # The bottom of a pouch: no light of the scene gets under it.
        inp['Emission Color'].default_value=color(tint)
        inp['Emission Strength'].default_value=m['own']
        mat.cycles.emission_sampling='NONE'
    even=overlit(m,laptop,covered and m.get('label') and rough>=.5,plain)
    if m.get('glass'):
        surface,rough=glass_surface(tree,bs,m)
        # Only the camera sees what editor_open and editor_case draw. As a lamp the glass would double the time.
        if m.get('pane') or opened(m.get('lens') or {}): mat.cycles.emission_sampling='NONE'
        # Light lost per unit of path, from glassStain in renderer.js.
        absorb=m['absorb']
        dense=max(absorb)
        if not m.get('wall') and not m.get('pane'):
            volume=node(tree,'VolumeAbsorption')
            volume.inputs['Color'].default_value=color([1-v/dense if dense else 1 for v in absorb])
            volume.inputs['Density'].default_value=dense
            link(tree,volume.outputs[0],out['Volume'])
    else:
        inp['Roughness'].default_value=rough
        inp['Coat Weight'].default_value=m.get('coat',0)
        inp['Coat Roughness'].default_value=m.get('coatRough',rough*.66)
        inp['Coat IOR'].default_value=1.5
        # The lamp mirrored in the print under the varnish laid a gray veil over a dark card. The editor shows none.
        if m.get('varnish') and s.get('evenPaper'): inp['Specular IOR Level'].default_value=.15
        stain=(1.,)*3
        if s.get('floorBelow'):
            if m.get('strap') and m.get('metal',0)<.1:
                # Cloth has no lacquer: under this lamp its thin coat laid a gray veil over the color.
                inp['Coat Weight'].default_value=0
                inp['Specular IOR Level'].default_value=.05
            elif rough>=.35 and m.get('metal',0)<.1 and 0<m.get('coat',0)<=.3 and not (plain and s['rig']['key']):
                # A satin bottle: the editor blurs the long lights on it into one soft fall-off, here they stay two lines.
                # Under a lamp and a softbox the same bottle shows a clear highlight in both, so it keeps its own skin.
                inp['Coat Weight'].default_value=m['coat']*.6
                inp['Coat Roughness'].default_value=.62
                inp['Roughness'].default_value=.62
                inp['Specular IOR Level'].default_value=.5
            # Metal takes the colour of the backdrop, as print.mat does with surround. No ray sees that floor here.
            # The editor weakens it with height; .62 is its mean over a cap or a handle. A coloured shell takes all of it.
            metal,rich=m.get('metal',0),1-min(tint)/max(max(tint),1e-6)
            near=metal*min(1.,s['rig']['bounce']*5)*(.2 if has_glass else .62+.38*rich**4)
            # The deck of a laptop lies close to the floor and in the editor takes much more of its colour.
            if laptop: near=min(1.,near*1.7)
            if near>.12: stain=tuple(1-near*(1-v) for v in s['rig']['floor'])
            # Khronos stays on in a scene with glass. The editor grade takes this much off the weak channels of a rich colour.
            dip=(.08*rich**3 if metal<.1 else .12*rich**4) if has_glass else 0
            # The same view turned a steel blue cap teal and pale: it gives up a third of its colour and a fifth of its light.
            if has_glass and metal>=.1 and rich<.6: tint=[(v+(sum(tint)/3-v)*.33)*.8 for v in tint]
            # Under a lamp a glaze scatters more light here than in the editor, as paper does.
            glaze=.88 if m.get('coat',0)>.3 and m.get('metal',0)<.1 and s['rig']['key'] and not has_glass else 1
            tint=[max(0.,v-dip)*(1-dip*.7) for v in tint]
            inp['Base Color'].default_value=color([a*b*glaze*even for a,b in zip(tint,stain)])
        # Matte sides scatter more light here than in the editor, and the view turns that into pale print.
        matte=s.get('floorBelow') and rough>=.5 and m.get('metal',0)<.1 and not m.get('coat')
        # A dark one keeps its sheen: in the editor it lifts navy plastic, without it navy went black.
        dark=(1-max(tint))**4
        if matte: inp['Specular IOR Level'].default_value=.05+.45*dark
        matte=matte and not m.get('cloth')
        if matte:
            inp['Base Color'].default_value=color([v*(.8+.7*dark)*even for v in tint])
        body=m.get('polymer')
        if body:
            inp['Roughness'].default_value=body['rough']
            inp['Coat Weight'].default_value=0
            inp['Subsurface Weight'].default_value=body['scatter']
            inp['Subsurface Radius'].default_value=(1,1,1)
            inp['Subsurface Scale'].default_value=body['path']
            if body.get('glow'):
                # assets/polymer.mat: light edges and a deeper middle. Change both together.
                # The light goes a short way only: with a long one the inner sides of the parts show as dark lines.
                inp['Subsurface Weight'].default_value=body['scatter']*.5
                inp['Subsurface Scale'].default_value=body['path']*.1
                inp['Specular IOR Level'].default_value=0
                inp['Coat Weight'].default_value=.6
                inp['Coat Roughness'].default_value=.08
                n,back=surface_vectors(tree)
                rim=node(tree,'Attribute');rim.attribute_name='rim'
                round_=(1.-n.dot(back).op('ABSOLUTE')).op('POWER',1.9-1.7*(body['glow']-1))
                lit=((1.-(1.-Term(tree,rim.outputs['Fac'])*.95)*(1.-round_*(body['glow']-.55)))*(body['scatter']/.74)).op('MINIMUM',1.)
                tone=[max(0.,v) for v in tint];peak=max(*tone,.004);rich=1.
                if body['glow']>1:
                    rich=min(1.,max(0.,(1-min(tone)/peak-.15)/.35));rich*=rich*(3-2*rich)
                    tone=[v+(sum(tone)/3-v)*.35*(1-rich) for v in tone];peak=max(*tone,.004)
                deep=[min(1.,v*max(v/peak,.12)**((GLOW_DEEP[0]+.4*(body['glow']-1))*rich)*GLOW_DEEP[1])*(1.3-.3*body['glow']) for v in tone]
                light=[v*max(v/peak,.03)**-GLOW_LIGHT[0]*min(GLOW_LIGHT[1],GLOW_LIGHT[2]/peak) for v in tone]
                # A map without a lamp is a studio of strips: it lights the edges and their skin more than the editor does.
                if not s['rig']['key']:
                    wide=body['glow']>1;inp['Coat Weight'].default_value=.03 if wide else .3
                    # Its middle also has to keep the warm color: grey light from all sides turned a coral bottle brown.
                    top=max(deep)
                    deep=[v*1.4*(v/top)**.2 if wide else v*.75 for v in deep]
                    light=[v*(.785 if wide else .68) for v in light]
                glow=node(tree,'MixRGB')
                link(tree,lit.socket,glow.inputs[0])
                glow.inputs[1].default_value,glow.inputs[2].default_value=(*deep,1),(*light,1)
                shade=Term(tree,glow.outputs[0]);dim=1.
                if s.get('floorBelow') and s['rig']['key']:
                    # The lamp here is 1.45 times that of the editor: a bar of soap that lies under it came out pale.
                    key=node(tree,'CombineXYZ');lamp_keys.append(key)
                    for k in range(3): key.inputs[k].default_value=s['rig']['axis'][k]
                    lamp=n.dot(Term(tree,key.outputs[0])).op('MAXIMUM',0.)*(s['rig']['key']/max(.01,s['rig']['fill']*.75)*max(0,s['rig']['axis'][1])**2)
                    dim=(1.+lamp)*(1.+lamp*1.45).op('POWER',-1.)
                    # The room lifts a navy body more in the editor. Only the very dark ones need it.
                    shade=shade*dim*(1.+2*dark*dark)
                link(tree,shade.socket,inp['Base Color'])
                # In the editor the light of the room and the lamp also comes through the body, on the side away from them too.
                through=body['scatter']*body.get('thin',.8)*GLOW_THROUGH*(s['rig']['key']+s['rig']['fill']*.68)
                inp['Emission Color'].default_value=color([v**.72*(v/peak)**(.8*max(0,body['glow']-1)) for v in tone])
                if body['glow']>1: through=round_*((body['glow']-1)*GLOW_SIDES*s['rig']['fill'])*(1 if s['rig']['key'] else .8)+through
                Term(tree,None).put(through,inp['Emission Strength'])
                mat.cycles.emission_sampling='NONE'
        surface=bs.outputs[0]
        if m.get('tube'):
            # Thin glass seen edge on is darker; there is nothing to bend behind it.
            n,back=surface_vectors(tree)
            edge=1.-n.dot(back).op('ABSOLUTE')
            shade=1.-edge*edge*edge*.45
            clear=node(tree,'BsdfTransparent')
            link(tree,shade.vec(shade,shade,shade).socket,clear.inputs['Color'])
            surface=clear.outputs[0]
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
            ink=Term(tree,tex.outputs['Color'])
            if even<1: ink=ink*even
            # A satin poster under a softbox: a full sheen here lays a white veil over rich print.
            if s.get('floorBelow') and .35<=rough<.5 and not (m.get('coat') or m.get('metal') or m.get('screen')): inp['Specular IOR Level'].default_value=.3
            # A screen is pale here too, a little less than paper, and so is a glaze under a lamp.
            weak=.8 if matte else .88 if s.get('floorBelow') and (m.get('screen') or glaze<1) else 1
            # In the editor a screen does not colour the deck under it. Here the metal mirrored it, and a silver deck went pink.
            if s.get('floorBelow') and m.get('screen') and not m.get('glow'): weak=(1.-Term(tree,node(tree,'LightPath').outputs['Is Glossy Ray'])*.9)*weak
            if (body or {}).get('glow'):
                mix=node(tree,'MixRGB')
                link(tree,tex.outputs['Alpha'],mix.inputs[0]);link(tree,tex.outputs['Color'],mix.inputs[2])
                mix.inputs[1].default_value=color(tone)
                # As in the editor, a half clear mark takes the depth of the body under it: a pale logo on red candy does not go white.
                bare=1.-Term(tree,tex.outputs['Alpha'])
                shade=shade*tuple(1/max(v,.004) for v in tone)
                # The lamp burned a cream mark to pure white. A half clear or a dark one already matches the editor.
                pale=Term(tree,tex.outputs['Alpha']).op('POWER',8.)*Term(tree,tex.outputs['Color']).dot((1/3,1/3,1/3))
                printed=1.+(dim*GLOW_INK-1.)*pale if isinstance(dim,Term) else 1.
                link(tree,(Term(tree,mix.outputs[0])*((shade-printed)*bare+printed)).socket,inp['Base Color'])
                link(tree,(bare*through).socket,inp['Emission Strength'])
            elif m.get('glow'):
                # The picture of a screen gives its own light. A shiny deck under it mirrors only a little of that.
                inp['Base Color'].default_value=(0,0,0,1)
                inp['Specular IOR Level'].default_value=inp['Coat Weight'].default_value=0
                ray=node(tree,'LightPath')
                link(tree,tex.outputs['Color'],inp['Emission Color'])
                link(tree,((1.-(Term(tree,ray.outputs['Is Glossy Ray'])+Term(tree,ray.outputs['Is Diffuse Ray'])).op('MINIMUM',1.)*.9)*1.2).socket,inp['Emission Strength'])
                mat.cycles.emission_sampling='NONE'
            elif not m.get('room'): link(tree,(ink*weak if weak!=1 else ink*stain if min(stain)<1 else ink).socket,inp['Base Color'])
            if m.get('decal') and not m.get('room'): link(tree,tex.outputs['Alpha'],inp['Alpha'])
            if m.get('room'):
                # The editor lights the room as an open wall. Here the shop hides most of that light,
                # so the picture takes no light and brings the light of the wall itself.
                m['wallLight']=node(tree,'RGB').outputs[0]
                inp['Base Color'].default_value=(0,0,0,1)
                link(tree,(ink*Term(tree,m['wallLight'])).socket,inp['Emission Color'])
                inp['Emission Strength'].default_value=1
                mat.cycles.emission_sampling='NONE'
                link(tree,tex.outputs['Alpha'],inp['Alpha'])
    if m.get('weave'): weave(tree,inp,m,tint)
    if m.get('finePaperUnit') and not m.get('glass'):
        h=paper_field(tree)
        b=node(tree,'Bump');b.inputs['Distance'].default_value=.020*m['finePaperUnit'];b.inputs['Strength'].default_value=1.
        link(tree,h,b.inputs['Height']);link(tree,b.outputs[0],inp['Normal']);b_paper=b
        r=node(tree,'Math');r.operation='MULTIPLY_ADD';r.inputs[1].default_value=.055;r.inputs[2].default_value=.88-.5*.055
        link(tree,h,r.inputs[0]);link(tree,r.outputs[0],inp['Roughness'])
    if m.get('detail'):
        wide,high=m.get('detailSize',(1024,512))
        pixels=array(m['detail'],'u1').reshape(high,wide,4)[::-1]/255.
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
        elif normal:
            for dest in (inp['Normal'],*m.get('relief',())): link(tree,normal,dest)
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
    white=None
    if m.get('glare') and not m.get('glass'):
        # As in the editor: the print gives way to the white. Off the softboxes it keeps its own color.
        # A black part under the same glass has no print.
        if not m.get('label'): tint=node(tree,'RGB');tint.outputs[0].default_value=color(m['tint'])
        ink=Term(tree,tex.outputs['Color'] if m.get('label') else tint.outputs[0])
        # Between the ink of a foil its own color shows.
        if m.get('mirror'): ink=ink*Term(tree,tex.outputs['Alpha'])+(1.-Term(tree,tex.outputs['Alpha']))*tuple(m['mirror']['color'])
        white=glare(tree,m['glare'],ink*(1.2 if m.get('glow') else 1.))
        if m.get('glow'):
            own=Term(tree,inp['Emission Color'].links[0].from_socket)
            link(tree,own.mix(own.op('MAXIMUM',1.04/1.2),white).socket,inp['Emission Color'])
        else:
            found=inp['Base Color'].links
            base=Term(tree,found[0].from_socket) if found else tuple(inp['Base Color'].default_value)[:3]
            link(tree,((1.-white)*base).socket,inp['Base Color'])
            link(tree,white.socket,inp['Emission Color']);inp['Emission Strength'].default_value=1
        mat.cycles.emission_sampling='NONE'
    if m.get('mirror') and not m.get('glass'):
        surface=foil_mirror(tree,surface,inp,m,tex if m.get('label') else None,white)
        mat.cycles.emission_sampling='NONE'
    elif m.get('set') and s.get('floorBelow'):
        surface=round_metal(tree,surface,inp,m,tex if m.get('label') else None)
        mat.cycles.emission_sampling='NONE'
    link(tree,surface,out['Surface'])
    return mat

lo=np.full(3,np.inf)
hi=-lo
products=[]
for number,item in enumerate(s['items']):
    pieces=[]
    vertices=[]
    surfaces=item['surfaces']
    # Cycles pairs volume crossings by both object and shader. The air between
    # walls must not absorb light. Select the unprinted surface per face.
    lining=surfaces[3] if len(surfaces)>3 and (surfaces[3] or {}).get('glass') and surfaces[0].get('glass') else None
    mats=[]
    covered=any((m or {}).get('gloss') or (m or {}).get('covered') for m in surfaces)
    plain=not any((m or {}).get(k) for m in surfaces for k in ('gloss','covered','screen','strap'))
    for i,m in enumerate(surfaces):
        if lining and i==3: mats.append(mats[0])
        elif i==0: mats.append(material(m,lining,item.get('laptop'),covered,plain))
        else: mats.append(material(m,None,item.get('laptop'),covered,plain) if m else None)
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
            if (surfaces[slot] or {}).get('room'): rooms.append((surfaces[slot]['wallLight'],number,normals[ix[offset:offset+count]].mean(axis=0)))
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
        if 'rim' in part: me.attributes.new('rim','FLOAT','POINT').data.foreach_set('value',array(part['rim']))
        me.normals_split_custom_set_from_vertices(normals.tolist())
        me.polygons.foreach_set('material_index',ids[valid])
        if lining:
            inner=np.array([slot==3 for _,_,slot in part['groups']],np.float32)
            me.attributes.new('inner_wall','FLOAT','FACE').data.foreach_set('value',inner[ids[valid]])
        if 'wet' in part:
            wet=array(part['wet'])
            if len(wet)!=len(ids): raise ValueError('Invalid liquid')
            me.attributes.new('wet_wall','FLOAT','FACE').data.foreach_set('value',wet[valid])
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
    # The height of the frame in the scene, only for an orthographic view.
    flat=view.get('ortho')
    camera.data.type='ORTHO' if flat and not far_eye else 'PERSP'
    if flat and far_eye:
        camera.data.lens=camera.data.sensor_height*far_eye/flat
        camera.matrix_world.translation+=camera.matrix_world.col[2].to_3d()*(far_eye-view['away'])
    elif flat: camera.data.ortho_scale=flat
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
# The hook of a neck strap is thin: under the wide lamp its shadow on the card melted away, the editor draws it.
hooked=s.get('floorBelow') and all(any((m or {}).get('strap') for m in item['surfaces']) for item in s['items'])
key_ob=lamp('SUN',axis,rig['key']*(1.65 if strip else 2.05),.03 if hooked else .01+rig['softness']**2*.43)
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
def floor_light():
    # The editor lets the backdrop tint a matte side only faintly. At full saturation orange turned white paper pink.
    # Glass shows the backdrop through the plate, so a cap beside it stays white too.
    tint=np.array(rig['floor'],float)
    if not s.get('floorBelow'): return tint
    return tint.mean()*.65+tint*.35
def panorama(encoded,sweep=True):
    rgba,y=cube_map(encoded)
    if not sweep: return rgba
    # A coloured sweep fills the lower hemisphere even for floating objects.
    tint=floor_light()
    # In the neutral view it stays below the horizon: from above it turned white paper on blue cold.
    wrap=np.clip(rig['bounce']*3.8,0.,1.)*(np.clip(-3*y,0.,.96) if s.get('floorBelow') else np.clip(.68-.48*y,.04,.96))
    rgba[:,:,:3]*=1.-wrap[:,:,None]*(1.-tint)
    rgba[:,:,:3]+=tint*(wrap**2*.54)[:,:,None]
    return rgba

world=sc.world=bpy.data.worlds.new('Studio')
world.use_nodes=True
tree=world.node_tree
bg=tree.nodes.get('Background')
bg.inputs[1].default_value=rig['fill']*(.48 if strip else .68)
if s.get('environment'):
    light=panorama(s['environment'])
    # An open wall in the editor sees the bare map. Measured on the shop front, it sends back .8 of what this map gives here.
    open_light=panorama(s['environment'],False)[:,:,:3]*bg.inputs[1].default_value*.8
    # The floor hides the lower half of the map from an upright sign or mug. The editor lights them with the whole map.
    if s.get('signs'): light[:,:,:3]*=1.35
    tex=image(tree,'TexEnvironment',light)
    mapping=node(tree,'Mapping')
    mapping.inputs['Rotation'].default_value[0]=math.pi/2
    link(tree,node(tree,'TexCoord').outputs['Generated'],mapping.inputs[0])
    link(tree,mapping.outputs[0],tex.inputs[0])
    link(tree,tex.outputs[0],bg.inputs[0])
    if s.get('floorBelow'):
        # Reflections see the whole softbox, also below the horizon, as in the editor: from a raised
        # camera an upright can or glass mirrors that part. The colour of the floor reaches matte sides only.
        whole=image(tree,'TexEnvironment',panorama(s['environment'],False))
        link(tree,mapping.outputs[0],whole.inputs[0])
        pick=node(tree,'MixRGB')
        link(tree,node(tree,'LightPath').outputs['Is Glossy Ray'],pick.inputs[0])
        link(tree,tex.outputs[0],pick.inputs[1])
        link(tree,whole.outputs[0],pick.inputs[2])
        link(tree,pick.outputs[0],bg.inputs[0])
turns=[np.eye(4)]*len(s['items'])
def light_rooms():
    """What a white wall that nothing hides gets from the map."""
    for light,number,normal in rooms:
        n=turns[number][:3,:3]@normal
        n=n/np.linalg.norm(n)
        seen=np.zeros(3)
        if s.get('environment'):
            h,w,_=open_light.shape
            a,b=np.meshgrid((.5-(np.arange(w)+.5)/w)*2*math.pi,((np.arange(h)+.5)/h-.5)*math.pi)
            facing=np.maximum(0,n[0]*np.cos(a)*np.cos(b)+n[1]*np.sin(b)-n[2]*np.sin(a)*np.cos(b))*np.cos(b)
            seen=(open_light*facing[:,:,None]).sum(axis=(0,1))/facing.sum()
        # ponytail: the shop front shades the room behind it from every lamp, a low lamp from the front would reach in.
        light.default_value=color(seen)
light_rooms()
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
    if s.get('floorBelow') and s.get('environment'):
        # Light that bounced inside the glass keeps the colour of the backdrop and adds the softbox where
        # it is brighter. The gray between the softboxes would turn clear glass into smoke.
        field=plate.inputs[0].links[0].from_socket if plate.inputs[0].links else None
        back=Term(tree,field) if field else tuple(base)
        inner=(Term(tree,rays.outputs['Is Transmission Ray'])*Term(tree,rays.outputs['Glossy Depth'])).op('MINIMUM',1.)
        bright=(Term(tree,whole.outputs[0]).op('MULTIPLY',(bg.inputs[1].default_value*.35,)*3)).op('MAXIMUM',back)
        lit=node(tree,'MixRGB')
        link(tree,inner.socket,lit.inputs[0])
        if field: link(tree,field,lit.inputs[1])
        else: lit.inputs[1].default_value=color(base)
        link(tree,bright.socket,lit.inputs[2])
        link(tree,lit.outputs[0],plate.inputs[0])
    link(tree,visible.outputs[0],mix.inputs[0])
    link(tree,bg.outputs[0],mix.inputs[1])
    link(tree,plate.outputs[0],mix.inputs[2])
    link(tree,mix.outputs[0],tree.nodes.get('World Output').inputs[0])
floor=None
def receiver_y(value,low):
    if value is None: return min(0.0,float(low))-.0001
    if not isinstance(value,(int,float)) or not math.isfinite(value) or value>0:
        raise ValueError('Invalid receiver plane')
    return float(value)
if s['grounded']:
    bpy.ops.mesh.primitive_plane_add(size=180,rotation=(math.pi/2,0,0),location=(0,receiver_y(s.get('receiverY'),lo[1]),0))
    floor=bpy.context.object
    # A floor hidden from the camera catches no shadow, so a photo needs it visible too.
    # The editor brings its own shadow with editorShadow: the floor only lights the objects then.
    floor.visible_camera=not s['alpha'] and not s.get('editorShadow') and bool(s.get('flatPlate') or not s.get('plate'))
    # A floor the camera sees keeps its own colour.
    bounce=[v*min(1.,rig['bounce']**.5*1.1) for v in (rig['floor'] if floor.visible_camera and not s.get('flatPlate') else floor_light())]
    floor.data.materials.append(material(dict(tint=bounce,rough=.71)))
    floor.visible_diffuse=rig['bounce']>0
    if s.get('floorBelow') and s.get('environment'): floor.visible_glossy=False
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
def editor_tone(grade):
    # The editor bends every channel on its own: a strong light on orange turns golden. Khronos pulls it to white, so it turned pink.
    # The same numbers as in gradeOf of renderer.js, as one curve over linear light.
    def tone(v):
        v=.18*(v*2**(grade['exposure']+display.get('exposureEV',0))/.18)**grade['contrast']
        mid=grade['mid']
        return min(1.,mid*(v/mid)**grade['toe'] if v<=mid else (v-mid)*grade['highlights']+mid)
    view=sc.view_settings
    view.view_transform,view.exposure,view.use_curve_mapping='Standard',0,True
    curves=view.curve_mapping
    top=1.
    while tone(top)<1.: top*=1.05
    # The view cuts light above 1 before the curve sees it, and every highlight stopped at 244. The white level scales it down first.
    curves.white_level=(top,)*3
    points=curves.curves[3].points
    for i in range(1,48): points.new((i/48)**2,tone(top*(i/48)**2))
    for p in points: p.handle_type='VECTOR'
    curves.update()
if display.get('grade') and not has_glass: editor_tone(display['grade'])
sc.render.use_persistent_data=True
c.use_adaptive_sampling=False
# Clear films must not end a path by chance: that is grain on the walls behind.
if any(m and m.get('pane') for i in s['items'] for m in i['surfaces']): c.min_transparent_bounces=8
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
    # The editor passes light on once, from the floor. More passes inside a white mug burned it out to a flat disc.
    c.diffuse_bounces=1 if s.get('floorBelow') and not has_glass else 4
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
    turns.clear()
    # The mesh coordinates in shot.json already include their initial pose.
    # Transform from that pose, never from the previous mouse event.
    low=np.full(3,np.inf)
    high=-low
    for (objects,points),initial,current in zip(products,s['worlds'],worlds,strict=True):
        delta=np.reshape(current,(4,4)).T @ np.linalg.inv(np.reshape(initial,(4,4)).T)
        turns.append(delta)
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
    light_rooms()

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
            for key in lamp_keys:
                for k in range(3): key.inputs[k].default_value=v[k]
            for m,places in glare_keys:
                for place,value in zip(places,glare_place(m,v)): place.default_value=value
            for key in gloss_keys: key.default_value=math.atan2(v[0],v[2])
            axis=Vector(v);key_ob.rotation_euler=(-axis).to_track_quat('-Z','Y').to_euler()
            area.rotation_euler=key_ob.rotation_euler
            area.location=center+axis*radius*3.4
            light_rooms()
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
