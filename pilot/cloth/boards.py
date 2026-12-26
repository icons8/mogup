from PIL import Image,ImageDraw,ImageFont
from pathlib import Path
import sys,json,math
p=Path(sys.argv[1]); bg='#f1eeea';ink='#28332e';mid='#59625c';accent='#76715f'
def board(w,h):
 out=Image.new('RGB',(w,h),bg);return out,ImageDraw.Draw(out)
def font(n,b=False):return ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans'+('-Bold' if b else '')+'.ttf',n)
def title(d,x,y,t,size=20,b=False,fill=ink):d.text((x,y),t,font=font(size,b),fill=fill)
def raw(i):return Image.open(next(p.glob(f'{i:02}-*.png'))).convert('RGB')
def centre(a,w,h,x=0,y=0):
 aw,ah=a.size;X=(aw-w)//2+x;Y=(ah-h)//2+y;return a.crop((X,Y,X+w,Y+h))
def fit(a,w,h):a=a.copy();a.thumbnail((w,h),Image.Resampling.LANCZOS);return a
ids=[(0,'Jersey','Columns of loops'),(3,'Plain-weave linen','Warp and weft'),(6,'Satin','Warp floats'),(9,'Velour','Short directional pile'),(12,'Wool felt','Tangled fibers')]
# Each macro is cropped at one source pixel per output pixel. Fold overview reduced from 1000 px.
o,d=board(1850,945)
title(d,25,18,'Textiles   /   Mogup lab',38,True)
title(d,27,78,'One light base, one studio light. No painted highlights or shadows.',19,False,mid)
for j,(idx,n,sub) in enumerate(ids):
 x=25+j*362
 title(d,x,131,n,24,True);title(d,x,166,sub,15,False,mid)
 o.paste(centre(raw(idx),350,294),(x,206));o.paste(fit(centre(raw(idx+1),900,630),350,245),(x,521))
 # A secondary folded swatch crop is native pixels, and includes the relief plus softer-scale grazing sheen.
 o.paste(centre(raw(idx+1),350,112,-35,68),(x,789))
title(d,26,911,'Top: native macro of the tote, same camera. Below: the control fold and its 1:1 crop. Regular Filament, not Cycles.',15,False,mid)
o.save(p/'Mogup-Textile-neutral.png')
# Evaluate actual bag at a useful size alongside large unscaled surface-detail crops. No synthetic shirt.
o,d=board(1560,1010);title(d,25,16,'Catalog tote   /   velour pile and cotton',31,True)
title(d,25,69,'The real tote model, 380 mm wide. Same color and light; on the right, a separate close camera on the same fabric.',17,False,mid)
for j,(idx,n) in enumerate([(0,'Cotton jersey'),(9,'Velour')]):
 x=23+j*764;title(d,x,120,n,22,True)
 a=raw(idx+2);o.paste(centre(a,414,700,0,0),(x,175));o.paste(centre(raw(idx),315,697 if raw(idx).height>=697 else 620), (x+420,177))
 title(d,x,900,'Tote, ¾ front',17,False,mid);title(d,x+420,900,'Same base, 1:1 macro',16,False,mid)
title(d,25,963,'The shader pile reacts to light and angle; single hairs do not cross the silhouette yet.',16,False,mid)
o.save(p/'Mogup-Textile-tote.png')
# Same visual model and lights; change exactly one scene or material field in each comparison.
o,d=board(1460,809);title(d,26,15,'Rotating the base and the light',31,True)
for j,header in enumerate(['Base 0°','Base +90°, same light','Lamp +105°, same base']):title(d,30+j*475,82,header,19,True)
for row,indices in enumerate(([7,15,16],[10,19,20])):
 for j,idx in enumerate(indices):o.paste(fit(centre(raw(idx),860,550),465,298),(28+j*475,120+row*333))
 title(d,30,416+row*333,['Satin','Velour'][row],16,True)
title(d,28,777,'Native frames of the scene, not recolored previews.',15,False,mid)
o.save(p/'Mogup-Textile-direction.png')
