from pathlib import Path
from PIL import Image,ImageFont,ImageDraw,ImageStat
import numpy as np,json,sys
r=Path(sys.argv[1]);o=Path(sys.argv[2]);o.mkdir(parents=True,exist_ok=True)
keys=[('zinc','Spangled zinc'),('leaf','Coarse flake'),('brushed','Linear brushing')]
font='/usr/share/fonts/truetype/dejavu/DejaVuSans';normal=lambda n:ImageFont.truetype(font+'.ttf',n);bold=lambda n:ImageFont.truetype(font+'-Bold.ttf',n)
coords=(348,530,648,765)
q=np.array
def image_for(k,n):return Image.open(r/f'{k}-{n}.png').convert('RGB')
for macro in [True,False]:
 w,hh=(340,270) if macro else (342,291);im=Image.new('RGB',(w*3+44,3*(hh+28)+114),'#f3f2ed');d=ImageDraw.Draw(im);d.text((18,8),'Texture scale'+(' · up close' if macro else ' · on the mockup'),fill='#1c242a',font=bold(26));d.text((18,44),'One material per row. Color, camera, print and relief strength stay the same.',fill='#374046',font=normal(16))
 for j,n in enumerate([50,100,200]):d.text((23+j*w,70),f'{n} %'+(' · default' if n==100 else ''),font=bold(20),fill='#263138')
 for i,(k,label) in enumerate(keys):
  y=105+i*(hh+28);d.text((22,y),label,fill='#394147',font=normal(16))
  for j,n in enumerate([50,100,200]):
   p=image_for(k,n)
   if macro:p=p.crop(coords)
   p.thumbnail((w-8,hh-10));im.paste(p,(22+j*w+(w-8-p.width)//2,y+24))
 im.save(o/('Mogup-scale-macro.png' if macro else 'Mogup-scale-product.png'))
res={}
for k,_ in keys:
 im100=image_for(k,100)
 stable=[]
 for n in [50,100,200]:
  im=image_for(k,n);pts=[(620,650),(715,575),(780,650)];scores=[]
  for x,y in pts:
   box=(x-2,y-2,x+3,y+3);u=np.array(ImageStat.Stat(im.crop(box)).mean);v=np.array(ImageStat.Stat(im100.crop(box)).mean);scores.append(round(float(abs(u-v).max()),2))
  a=q(im.crop((336,450,525,845))).astype('float32');b=q(im100.crop((336,450,525,845))).astype('float32')
  stable.append({'scale':n,'deltaOpaqueInkMax':max(scores),'deltaUnprintedTextureMAE':round(float(abs(a-b).mean()),3)})
 res[k]=stable
 if not all(i['deltaOpaqueInkMax']<4 for i in stable) or not all(i['deltaUnprintedTextureMAE']>.30 for i in (stable[0],stable[2])):raise AssertionError((k,stable))
(o/'scale-pixel-metrics.json').write_text(json.dumps(res,indent=2));print(res)
