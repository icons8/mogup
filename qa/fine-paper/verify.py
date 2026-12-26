"""python verify.py PROOF_FOLDER: compare real editor/worker payloads (2 views each)."""
import sys,json,base64,hashlib
from pathlib import Path
import numpy as np
from PIL import Image
D=Path(sys.argv[1]);out={}
def paired(a,b):
 assert len(a)==len(b)
 return zip(a,b)
def arr(v,t=np.float32):return np.frombuffer(base64.b64decode(v,validate=True),t)
for kind in ['noteWire','boxTuck','card90']:
 out[kind]={}
 for view in ('whole','close'):
  old,now=[json.loads((D/f'{kind}-{x}-{view}'/'shot.json').read_bytes()) for x in ('A','F')]
  assert 'fineHeight' not in old and hashlib.sha256(base64.b64decode(now['fineHeight'])).hexdigest()=='737915d62e822c133d731c50eae13bdea530ed744bd8c69d10e0d096811d75cb'
  for k in ['camera','fov','background','backgroundLinear','rig','environment','receiverY','angle']:assert old[k]==now[k],k
  errs=[];axes=set();triangles=0;inks=0
  for item,(a,b) in enumerate(paired(old['items'],now['items'])):
   if item:
    assert a==b
    continue
   for sa,sb in paired(a['surfaces'],b['surfaces']):
    if not sa:assert not sb;continue
    for k in (sa.keys()|sb.keys())-{'rough','coat','coatRough','finePaperUnit'}:assert sa.get(k)==sb.get(k),k
    inks+=int(bool(sa.get('label')))
   for A,B in paired(a['meshes'],b['meshes']):
    ia=arr(A['index'],np.uint32).reshape(-1,3);ib=arr(B['index'],np.uint32).reshape(-1,3);assert A['groups']==B['groups']
    for key,dim in [('p',3),('n',3),('uv',2)]:
     np.testing.assert_array_equal(arr(A[key]).reshape(-1,dim)[ia],arr(B[key]).reshape(-1,dim)[ib])
    if 'fineUV' not in B:continue
    U=arr(B['fineUV']).reshape(-1,2);P=arr(B['p']).reshape(-1,3)
    for start,count,slot in B['groups']:
     unit=(b['surfaces'][slot] or {}).get('finePaperUnit')
     if not unit:continue
     idx=ib[start//3:(start+count)//3];p=P[idx];u=U[idx];N=np.cross(p[:,1]-p[:,0],p[:,2]-p[:,0]);good=np.linalg.norm(N,axis=1)>1e-7;axes.update(np.argmax(np.abs(N[good]),axis=1).tolist());triangles+=good.sum()
     for j in [0,1,2]:
      l=np.linalg.norm(p[good,j]-p[good,j-1],axis=1);t=np.linalg.norm(u[good,j]-u[good,j-1],axis=1);mask=l>1e-4;errs.extend((t[mask]*12*unit/l[mask]-1).tolist())
  assert triangles and len(axes)>1 and inks and max(abs(x) for x in errs)<.002
  for s in ('A','F'):
   im=Image.open(D/f'{kind}-{s}-{view}.png').convert('RGB');assert im.size==(720,540)
   assert min(im.getextrema()[0])!=max(im.getextrema()[0]);assert json.loads((D/f'{kind}-{s}-{view}.json').read_bytes())['inkScale']==3
  out[kind][view]={'checkedTriangles':int(triangles),'maxRelativeEdgeError':max(abs(x) for x in errs),'normalAxes':sorted(axes),'identicalPrintPNG':inks}
print(json.dumps(out,indent=2))
