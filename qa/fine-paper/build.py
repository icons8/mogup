"""Generate the original, deterministic Fine 20µm relief. Supply Filament 1.53.4 matc."""
from pathlib import Path
import sys,math,base64,subprocess,tempfile,json,hashlib,numpy as np
r=Path(__file__).resolve().parents[2];N=512;mm=12.
def paper_tile(kind):
 rng=np.random.default_rng(101 if kind=='fine' else 209); rate=N/mm
 fine=kind=='fine';count=11000 if fine else 2600
 h=np.zeros((N,N),np.float32)
 for n in range(count):
  X,Y=rng.uniform(0,N,2);q=rng.uniform(0,2*math.pi)
  length=rng.uniform(.20,.52) if fine else rng.uniform(.45,1.30)
  width=rng.uniform(.021,.044) if fine else rng.uniform(.055,.115) # radius mm
  dx=math.cos(q)*length*rate;dy=math.sin(q)*length*rate;w=width*rate;ll=(dx*dx+dy*dy);amp=rng.uniform(.12,.56) if fine else rng.uniform(.22,.72)
  ix=np.arange(math.floor(min(X,X+dx)-w-1),math.ceil(max(X,X+dx)+w+1));iy=np.arange(math.floor(min(Y,Y+dy)-w-1),math.ceil(max(Y,Y+dy)+w+1));x,y=np.meshgrid(ix+.5,iy+.5)
  t=np.clip(((x-X)*dx+(y-Y)*dy)/ll,0,1);d=((x-X-t*dx)**2+(y-Y-t*dy)**2)/(w*w)
  v=amp*np.maximum(0.,1.-d)**.65*(.72+.28*np.sin(math.pi*t))
  yi,xi=np.ix_(iy%N,ix%N);h[yi,xi]=np.maximum(h[yi,xi],v)
 # low-frequency inter-fibre sheet compaction and stochastic tiny pores only in height
 Y,X=np.mgrid[0:N,0:N];base=.07*np.sin(2*math.pi*(X*11+Y*3)/N)+.05*np.cos(2*math.pi*(X*7-Y*5)/N)+.03*np.sin(2*math.pi*(X*27+Y*11)/N)
 h=np.clip(h*.88+base+.12,0,1)
 # 16-bit height encoding, no 8-bit quantization of subtle relief
 data=np.round(h*65535).astype('<u2')
 return data.tobytes()

raw=paper_tile('fine')
assert hashlib.sha256(raw).hexdigest()=='737915d62e822c133d731c50eae13bdea530ed744bd8c69d10e0d096811d75cb'
enc=lambda b:base64.b64encode(b).decode()
with tempfile.TemporaryDirectory() as temp:
 d=Path(temp);program=[]
 # Compile the same print/normal/varnish shader as the editor. Only the opt-in programs require UV1 and the span.
 src=(r/'assets/print.mat').read_text().replace('requires : [uv0]', 'requires : [uv0,uv1]').replace('parameters : [', 'parameters : [\n    {type: float2, name: fineSpan, precision: high},',1)
 assert 'uv0,uv1' in src and 'name: fineSpan' in src
 for name in ['neighbours.glsl','print-reflections.glsl','fine-paper.glsl']:(d/name).write_bytes((r/'assets'/name).read_bytes())
 (d/'fine.mat').write_text(src)
 for mode in [[],['-DMOGUP_TRACE']]:
  out=d/'out.filamat';subprocess.run([sys.argv[1],'-p','mobile','-a','opengl','-V','skinning,vsm,fog,stereo','-DMOGUP_FINE',*mode,'-o',str(out),str(d/'fine.mat')],check=True)
  program.append(enc(out.read_bytes()))
 # Deterministic local data. Decode only when a verified paper stock is explicitly selected.
 (r/'assets/fine-paper-data.js').write_text('const finePaperData='+json.dumps([enc(raw),*program],separators=(',',':'))+';\n')
