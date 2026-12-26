"""Inspect the production Cycles material constructed from the UI fixture's actual export."""
import sys,ast,json,base64
from pathlib import Path
import bpy,numpy as np
from mathutils import Matrix,Vector
repo=Path(__file__).resolve().parents[2];dest=Path(sys.argv[-1]);root=dest;src=ast.parse((repo/'pilot/cycles.py').read_text());src.body=[q for q in src.body if isinstance(q,ast.FunctionDef)];exec(compile(src,'<production Cycles material code>','exec'))
rows=[]
for kind in ('cup','can'):
 s=json.loads((dest/(kind+'-export.json')).read_text());m=material(s);n=m.node_tree.nodes.get('Principled BSDF');assert not s['glass']
 actual=[n.inputs[k].default_value for k in ('Roughness','Coat Weight','Coat Roughness','Metallic')]; expected=[.35,.32,.42,0]
 assert all(abs(a-e)<1e-5 for a,e in zip(actual,expected)),actual
 rows.append({'kind':kind,'roughCoatCoatRoughMetal':actual})
print(rows);(dest/'blender-material.json').write_text(json.dumps(rows,indent=2))
