from PIL import Image,ImageDraw,ImageFont
from pathlib import Path
import sys
p=Path(sys.argv[1]); W,H=1536,798
out=Image.new('RGB',(W,H),'#f2eee8');d=ImageDraw.Draw(out)
def font(size,bold=False):return ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans'+('-Bold' if bold else '')+'.ttf',size)
def label(x,y,t,size=16,colour='#314141',bold=False):d.text((x,y),t,font=font(size,bold),fill=colour)
def im(i):return Image.open(next(p.glob(f'{i:02}-*.png'))).convert('RGB')
label(30,20,'Textiles  /  five materials',33,bold=True)
label(30,70,'One color, one studio. Top row: fabric on the catalog tote at 100% pixels. Middle: light on the control fold.',17)
names=['Jersey','Plain-weave linen','Satin','Velour','Wool felt']; sub=['loops','warp / weft','long floats','directional pile','tangled fibers']
for i,n in enumerate(names):
 x=30+i*298;a=im(i*3);aw,ah=a.size
 out.paste(a.crop((aw//2-143,ah//2-108,aw//2+143,ah//2+108)),(x,144))
 label(x,109,str(i+1).zfill(2)+'   '+n,19,bold=True)
 b=im(i*3+1);b.thumbnail((286,203),Image.Resampling.LANCZOS);out.paste(b,(x,370))
 f=im(i*3+2);f=f.crop((178,32,548,477));f.thumbnail((172,165),Image.Resampling.LANCZOS);out.paste(f,(x+(286-f.width)//2,602))
 label(x,572,sub[i],15)
label(30,768,'Mogup  •  regular Filament  •  our own procedural weave  •  shader pile, no geometric hairs on the silhouette',16)
out.save(p/'Textile-five.png')
