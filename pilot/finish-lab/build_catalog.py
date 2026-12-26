"""Generate isolated opt-in opaque shader binaries without altering shipped shader programs."""
from pathlib import Path
import json,base64,hashlib,subprocess,tempfile
source=Path('assets/print.mat').read_text()
def insert(s,needle,result):
 if s.count(needle)!=1:raise ValueError('Shader layout changed; review '+needle)
 return s.replace(needle,result)
source=insert(source,'{type: float4, name: angleCoat},','{type: float4, name: angleCoat},\n    {type: float4, name: stockProfile},'+''.join('\n    {type: float4, name: stockFrame%s, precision: high},'%a for a in 'XYZ'))
source=insert(source,'  void material(inout MaterialInputs m)',Path('assets/catalog-surface.glsl').read_text()+Path('assets/holo-surface.glsl').read_text()+'\n  void material(inout MaterialInputs m)')
source=insert(source,'    prepareMaterial(m);','''    vec4 inkPx=texture(materialParams_label,uv);float stockInk=materialParams.printed*inkPx.a;
    vec3 direction;float aniso;vec4 stock=stockDetail(uv,materialParams.stockProfile,direction,aniso)*(1.-stockInk);
    m.normal=normalize(vec3(m.normal.xy+stock.xy,m.normal.z));
    prepareMaterial(m);''')
source=insert(source,'    // Nearby planar screens','''    vec3 stockTint=materialParams.tint;
    if(materialParams.stockProfile.x>8.5){
        highp vec4 hp=vec4(getUserWorldPosition(),1.);
        highp vec3 fx=materialParams.stockFrameX.xyz,fy=materialParams.stockFrameY.xyz,fz=materialParams.stockFrameZ.xyz;
        mat3 turn=transpose(mat3(normalize(fx),normalize(fy),normalize(fz)));mat3 user=mat3(getUserWorldFromWorldMatrix());
        float gleam;
        stockTint=holoColor(stockTint,materialParams.stockProfile,vec3(dot(materialParams.stockFrameX,hp),dot(materialParams.stockFrameY,hp),dot(materialParams.stockFrameZ,hp)),
          turn*(user*getWorldNormalVector()),turn*(user*getWorldViewVector()),turn*materialParams.bank.xyz,gleam);
        stock.z-=.09*gleam*materialParams.stockProfile.z*(1.-stockInk);
    }
    base=mix(stockTint,label,stockInk);
    // Nearby planar screens''')
source=insert(source,'    m.metallic =','    m.anisotropy=aniso*(1.-stockInk);m.anisotropyDirection=direction;\n    m.metallic =')
source=insert(source,'    m.roughness=mix(m.roughness,.40,printedInk);','''    m.roughness=mix(clamp(m.roughness+stock.z,.08,.98),.40,max(printedInk,stockInk));
    m.metallic=mix(m.metallic,0.,stockInk);
    m.baseColor.rgb=mix(m.baseColor.rgb,max(vec3(0.),m.baseColor.rgb*(1.+stock.w)+vec3(max(stock.w,0.)*.21)),1.-stockInk);''')
# Reflection/ground/light-card terms downstream must use the pixel's ink/PBR state.
# A white printed mark on chrome must not borrow the substrate's metal reflection
# attenuation (which previously turned the exact same white into charcoal).
anchor='    m.metallic=mix(m.metallic,0.,stockInk);'
a,b=source.split(anchor)
b=b.replace('materialParams.metal','m.metallic').replace('materialParams.coat','(materialParams.coat*(1.-stockInk))')
source=a+anchor+b
sets=[]
with tempfile.TemporaryDirectory() as d:
 p=Path(d);(p/'catalog.mat').write_text(source)
 for fn in Path('assets').glob('*.glsl'):(p/fn.name).write_bytes(fn.read_bytes())
 for flags in ([],['-DMOGUP_TRACE']):
  subprocess.run(['matc','-p','mobile','-a','opengl','-V','skinning,vsm,fog,stereo',*flags,'-o',p/'material',p/'catalog.mat'],check=True);sets.append(base64.b64encode((p/'material').read_bytes()).decode())
Path('assets/catalog-finish-pack.json').write_text(json.dumps({'version':1,'materialSource':hashlib.sha256(source.encode()).hexdigest(),'programs':sets},separators=(',',':')))
