"""Filament v1.53.4, existing Mogup WebGL profile; run from the checkout root."""
import sys,subprocess,tempfile,base64,json
from pathlib import Path
if len(sys.argv)!=2:raise SystemExit("python qa/polymer/bake.py /path/to/filament-1.53.4/bin/matc")
data=[]
with tempfile.TemporaryDirectory() as work:
 for rt in [False,True]:
  out=Path(work)/'coat.filamat'
  subprocess.run([sys.argv[1],'-p','mobile','-a','opengl','-V','skinning,vsm,fog,stereo','-DMOGUP_SSS',*(['-DMOGUP_TRACE'] if rt else []),'-PshadingModel=subsurface','-o',str(out),'assets/polymer.mat'],check=True)
  data.append(base64.b64encode(out.read_bytes()).decode())
Path('assets/polymer.js').write_text('const polymerData='+json.dumps(data)+';\n')
