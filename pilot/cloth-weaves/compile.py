from pathlib import Path
import base64,os,subprocess,tempfile,json
root=Path(__file__).resolve().parents[2]
with tempfile.TemporaryDirectory() as d:
 p=Path(d)/'weave.filamat'
 subprocess.run([os.environ['MATC'],'-p','mobile','-a','opengl','-V','skinning,vsm,fog,stereo','-o',str(p),str(root/'assets/textile-mesh.mat')],check=True)
 (root/'assets/textile-mesh-data.js').write_text('const textileMeshProgram='+json.dumps(base64.b64encode(p.read_bytes()).decode())+';\n')
