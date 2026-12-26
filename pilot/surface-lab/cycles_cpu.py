"""Run actual project Cycles material builder on captured finalScene, through the production CPU device policy."""
from pathlib import Path
import subprocess,sys,json,tempfile,shutil
src,frame,out=map(Path,sys.argv[1:])
with tempfile.TemporaryDirectory(prefix='mogup-paper-cpu-') as t:
 q=Path(t); data=json.loads(frame.read_text());data.update(width=512,height=512,samples=32,singlePass=True,denoise=False,devicePolicy="cpu")
 (q/'shot.json').write_text(json.dumps(data))
 subprocess.run(['/usr/bin/blender','-b','-t','4','--factory-startup','--disable-autoexec','--python-exit-code','1','--python',str(src.resolve()),'--',str(q)],check=True)
 shutil.copyfile(q/'result.png',out)
