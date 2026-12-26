"""Use Filament 1.53.4 matc on PATH. Rebuild only ordinary 3D, never BVH/SSS RT."""
import base64,json,pathlib,re,subprocess,tempfile
def compile(name,*flags):
 with tempfile.TemporaryDirectory() as d:
  o=pathlib.Path(d)/'shader'
  subprocess.run(['matc','-p','mobile','-a','opengl','-V','skinning,vsm,fog,stereo',*flags,'-o',str(o),'assets/'+name+'.mat'],check=True)
  return base64.b64encode(o.read_bytes()).decode()
f=pathlib.Path('assets/filament-data.js');s=f.read_text();start=s.index('[');a,end=json.JSONDecoder().raw_decode(s[start:]);a[1]=compile('print');a[3]=compile('print','-DMOGUP_SSS','-PshadingModel=subsurface')
f.write_text(s[:start]+json.dumps(a,separators=(',',':'))+s[start+end:])
for file,name in [('floor','floor'),('glass','glass')]:
 f=pathlib.Path('assets/'+file+'.js');t=f.read_text();x,n=re.subn(r'(const '+name+r'Data\s*=\s*["\x27])[^"\x27]+',lambda g:g[1]+compile(name),t,count=1);assert n==1;f.write_text(x)
