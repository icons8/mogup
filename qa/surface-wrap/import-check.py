"""Run with Blender in factory background on an existing Mogup shot.json. Import only, no render or device setup."""
import ast,os,sys,json,base64
from pathlib import Path
import bpy, numpy as np
repo=Path(os.environ['MOGUP_ROOT'])
root=Path(sys.argv[-1])
src=(repo/'pilot/cycles.py').read_text()
pre,body=src.split('def add(data):',1)
_,pre=pre.split('import bpy',1)
# Keep the original geometry and material importer unmodified; omit the worker's
# device selection, world/lighting, camera, render and stdin loop intentionally.
pre=pre.split("c=sc.cycles",1)[0]
body=("def add(data):"+body).split("rig=s['rig']",1)[0]
ns={'bpy':bpy,'math':__import__('math'),'np':np,'sys':sys,'json':json,'base64':base64,'time':__import__('time'),'Path':Path}
exec(compile(pre+'\n'+body,'<Mogup Cycles worker: importer>','exec'),ns)
s=ns['s'];entry=s['items'][0];source=entry['meshes'][-1]
p=np.frombuffer(base64.b64decode(source['p']),'<f4').reshape(-1,3);ix=np.frombuffer(base64.b64decode(source['index']),'<u4').reshape(-1,3);uv=np.frombuffer(base64.b64decode(source['uv']),'<f4').reshape(-1,2);a,b,c=p[ix].transpose(1,0,2);ix=ix[np.linalg.norm(np.cross(b-a,c-a),axis=1)>1e-12]
match=[]
for ob in bpy.context.scene.objects:
 if ob.type!='MESH' or len(ob.data.polygons)!=len(ix):continue
 me=ob.data
 if not me.uv_layers.active or not me.materials:continue
 active=me.materials[0]
 if not active or not active.use_nodes:continue
 nodes=active.node_tree.nodes;bs=nodes.get('Principled BSDF')
 if not bs or not bs.inputs['Alpha'].is_linked:continue
 loops=np.empty(len(ix)*6,dtype='f4');me.uv_layers.active.data.foreach_get('uv',loops)
 delta=float(np.max(np.abs(loops.reshape(-1,2)-uv[ix].reshape(-1,2))))
 tex=bs.inputs['Alpha'].links[0].from_node
 if delta<1e-6 and tex.type=='TEX_IMAGE' and tex.image and bs.inputs['Base Color'].links[0].from_node==tex:
  match.append({'triangles':len(ix),'uvMaxAbs':delta,'image':list(tex.image.size),'alphaAndColorSameImage':True})
assert len(match)==1,match
receipt={'Blender':bpy.app.version_string,'context':'original Mogup importer, render not invoked','match':match}
(root/'import-check.json').write_text(json.dumps(receipt,indent=2));print('MOGUP_EXPORT_IMPORT',receipt)
