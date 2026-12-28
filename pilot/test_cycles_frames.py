import ast, math, tempfile, types, unittest
from pathlib import Path
SOURCE=Path(__file__).with_name('cycles.py').read_text('utf-8')

def worker(root,samples,live,**scene):
    """The render() of cycles.py itself, with Blender replaced by a slow writer."""
    code=ast.Module([n for n in ast.parse(SOURCE).body if getattr(n,'name',None) in ('render','show_floor')],[])
    any_=types.SimpleNamespace
    sc=any_(render=any_(engine='CYCLES',filepath=str(root/'result.png'),use_persistent_data=True,image_settings=any_(compression=15)))
    w=any_(events=[],halfway=lambda:None,passes=0)
    def write(write_still):
        w.passes+=1
        path=Path(sc.render.filepath)
        path.write_bytes(b'half of ')
        w.halfway()
        path.write_bytes(b'whole pass %d'%w.passes)
        return {'FINISHED'}
    scope=dict(c=any_(),s={'samples':samples,'live':live},oidn=True,root=root,sc=sc,passes=0,part_edge=1024,width=800,height=600,floor=None,sys=None,
        bpy=any_(ops=any_(render=any_(render=write))),choice={'policy':'auto','backend':'METAL'},
        device_label=lambda _:'GPU',event=lambda **e:w.events.append(e))
    scope.update(scene)
    exec(compile(code,'cycles.py','exec'),scope)
    w.render=scope['render']
    return w

class Frames(unittest.TestCase):
    def run_passes(self,live,counts):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp); w=worker(root,counts[-1],live)
            def announced():
                # What the editor was told about must be whole at any moment, even while the next pass is being written.
                for n,e in enumerate(w.events,1):
                    self.assertEqual((root/e.get('file','result.png')).read_bytes(),b'whole pass %d'%n)
                self.assertFalse([p.name for p in root.glob('*.png') if p.name!='writing.png' and p.read_bytes()==b'half of '])
            w.halfway=announced
            for count in counts: w.render(count)
            announced()
            self.assertEqual(len(w.events),len(counts))
    def test_final_keeps_the_first_pass_while_the_second_is_written(self): self.run_passes(False,[16,64])
    def test_live_passes_never_replace_each_other(self): self.run_passes(True,[1,4,16,32])
    def test_a_camera_below_the_floor_sees_the_objects(self):
        any_=types.SimpleNamespace
        # Fast Render is one still pass of 8 samples, Render HQ keeps one process while the camera turns.
        for samples,live in ((8,False),(32,True)):
            with self.subTest(live=live), tempfile.TemporaryDirectory() as tmp:
                floor=any_(hide_render=False,location=any_(y=-.002))
                at=any_(y=5.)
                w=worker(Path(tmp),samples,live,floor=floor,camera=any_(matrix_world=any_(translation=at)))
                hidden=[]
                w.halfway=lambda:hidden.append(floor.hide_render)
                # Down through the floor and back up, then the objects and their floor move past a still camera.
                for camera_y,floor_y in ((5,-.002),(-.001,-.002),(-.003,-.002),(-7,-.002),(-.001,-.002),(5,-.002),(-2,-3),(-2,-1)):
                    at.y,floor.location.y=camera_y,floor_y
                    w.render(samples)
                self.assertEqual(hidden,[False,False,True,True,False,False,False,True])
    def test_a_far_camera_still_reaches_the_objects(self):
        any_=types.SimpleNamespace
        class Point(float):
            def __sub__(self,other): return Point(float(self)-other)
            length=property(abs)
        code=ast.Module([n for n in ast.parse(SOURCE).body if getattr(n,'name',None)=='set_camera'],[])
        camera=any_(data=any_(sensor_height=24))
        scope=dict(camera=camera,center=Point(2),width=800,height=600,math=math,
            np=any_(reshape=lambda at,_:any_(T=any_(tolist=lambda:at))),Matrix=lambda at:any_(translation=Point(at)))
        exec(compile(code,'cycles.py','exec'),scope)
        # The live render moves one camera: near, far, farther and back.
        for at,end in ((10,100),(52,100),(102,200),(-400,804),(10,100)):
            scope['set_camera'](dict(camera=at,fov=32,px=0,py=0))
            self.assertEqual(camera.data.clip_end,end)
            self.assertEqual(camera.data.type,'PERSP')
        # An orthographic view in between. The next one in perspective is a perspective again.
        scope['far_eye']=0.
        scope['set_camera'](dict(camera=310,fov=32,px=0,py=0,ortho=4.9,away=310))
        self.assertEqual((camera.data.type,camera.data.ortho_scale),('ORTHO',4.9))
        scope['set_camera'](dict(camera=10,fov=32,px=0,py=0))
        self.assertEqual(camera.data.type,'PERSP')
if __name__=='__main__': unittest.main()
