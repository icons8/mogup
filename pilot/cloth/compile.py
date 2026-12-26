import base64,os,subprocess,tempfile,pathlib,json
root=pathlib.Path(__file__).resolve().parents[2]
out=[]
with tempfile.TemporaryDirectory() as tmp:
 for flags in ([],['-DMOGUP_SATIN','-PshadingModel=lit']):
  f=pathlib.Path(tmp)/'textile.filamat'
  subprocess.run([os.environ['MATC'],'-p','mobile','-a','opengl','-V','skinning,vsm,fog,stereo',*flags,'-o',str(f),str(root/'assets/textile.mat')],check=True)
  out.append(base64.b64encode(f.read_bytes()).decode())
(root/'assets/textile-data.js').write_text('const textileFilamat='+json.dumps(out,separators=(',',':'))+';\n')
