"""Run from the root with the Filament 1.53.4 SDK's matc on PATH."""
import base64, json, pathlib, subprocess, tempfile
def compile_mat(name,*args):
    with tempfile.TemporaryDirectory() as directory:
        path=pathlib.Path(directory,'shader')
        subprocess.run(['matc','-p','mobile','-a','opengl','-V','skinning,vsm,fog,stereo',*args,'-o',path,'assets/'+name+'.mat'],check=True)
        return base64.b64encode(path.read_bytes()).decode()
f=pathlib.Path('assets/filament-data.js')
data=json.JSONDecoder().raw_decode(f.read_text().split('=',1)[1])[0]
data[1]=compile_mat('print')
data[3]=compile_mat('print','-DMOGUP_SSS','-PshadingModel=subsurface')
# Compile the traversal only for the opt-in viewport. Keep normal Studio and exports light.
data[4:]=[compile_mat('print','-DMOGUP_TRACE'),
          compile_mat('print','-DMOGUP_TRACE','-DMOGUP_SSS','-PshadingModel=subsurface'),
          compile_mat('glass','-DMOGUP_TRACE')]
f.write_text('const filamentData='+json.dumps(data,separators=(',',':'))+'\nglobalThis.MOGUP_OPAQUE_COAT_V1=true;globalThis.MOGUP_ANGLE_COAT_V1=true;\n')

glass=pathlib.Path('assets/glass.js')
display=glass.read_text().split('const displayData = ')[1]
# Liquid slows the shader down, so an empty vessel has its own.
glass.write_text('const glassData = "'+compile_mat('glass')+'"\nconst wetGlassData = "'+compile_mat('glass','-DMOGUP_LIQUID')+'"\nconst displayData = '+display)
