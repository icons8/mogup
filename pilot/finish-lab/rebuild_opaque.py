"""Rebuild ONLY stock opaque and traced opaque Filament bins, preserve every other slot.
The shared generated JS must be regenerated from exact target source after integration."""
import base64,json,pathlib,subprocess,tempfile
f=pathlib.Path('assets/filament-data.js')
data=json.JSONDecoder().raw_decode(f.read_text().split('=',1)[1])[0]
for slot,flags in ((1,[]),(4,['-DMOGUP_TRACE'])):
    with tempfile.TemporaryDirectory() as d:
        out=pathlib.Path(d)/'material'
        subprocess.run(['matc','-p','mobile','-a','opengl','-V','skinning,vsm,fog,stereo',*flags,'-o',str(out),'assets/print.mat'],check=True)
        data[slot]=base64.b64encode(out.read_bytes()).decode()
f.write_text('const filamentData='+json.dumps(data,separators=(',',':'))+'\nglobalThis.MOGUP_OPAQUE_COAT_V1=true;globalThis.MOGUP_ANGLE_COAT_V1=true;\n')
