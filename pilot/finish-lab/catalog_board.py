"""Build contact sheets from production viewport captures. No retouch, WB or relighting."""
from pathlib import Path
from PIL import Image,ImageDraw,ImageFont
import sys
r=Path(sys.argv[1]);out=Path(sys.argv[2]);out.mkdir(parents=True,exist_ok=True)
fonts='/usr/share/fonts/truetype/dejavu/DejaVuSans'
def ft(n,b=False):return ImageFont.truetype(fonts+('-Bold' if b else '')+'.ttf',n)
names={'soft':'Soft-touch','steel':'Satin steel','turned':'Turned rings','brushed':'Linear brushing','leaf':'Coarse flake','ocean':'Fine flake','zinc':'Spangled zinc','chrome':'Mirror chrome'}
def draw(sheet,title,subtitle,keys,filename,box=None):
 if not all((r/(id+'.png')).is_file() for id,_ in keys):return
 w,h=(306,294) if box is None else (305,200)
 cols=4 if len(keys)>4 else 2;n=(len(keys)+cols-1)//cols
 sheet=Image.new('RGB',(cols*w+42,n*(h+45)+124),'#f4f3ef');d=ImageDraw.Draw(sheet)
 d.text((21,12),title,font=ft(24,True),fill='#172027');d.text((21,50),subtitle,font=ft(15),fill='#354047')
 for j,(id,name) in enumerate(keys):
  x=(j%cols)*w+21;y=(j//cols)*(h+45)+84
  d.text((x,y),name,font=ft(16,True),fill='#243039')
  p=Image.open(r/(id+'.png')).convert('RGB')
  if box:p=p.crop(box)
  p.thumbnail((w-6,h-5));sheet.paste(p,(x+(w-6-p.width)//2,y+29))
 d.text((21,sheet.height-27),'Mogup / Studio · frames from the live editor, no Cycles or retouching',font=ft(14),fill='#515950')
 sheet.save(out/filename)
for subject,title,sub in [('mugCamp','Optics on one shape','The same gray-blue color. Atelier studio light.'),('can','Eight finishes on one can','Regular editor. One color, one light, one scale. Print on a separate layer.')]:
 draw(None,title,sub,[(subject+'-'+id,name) for id,name in names.items()],subject+'.png')
draw(None,'Up close','The same area of the shape, one camera. The texture is not laid over a finished frame.',[('mugCamp-'+id,name) for id,name in names.items()],'detail.png',(220,330,540,540))
draw(None,'Brand shade or sample color','The same brand color on top; “Use sample tint” is on below.',
 [('can-leaf','Coarse flake'),('can-ocean','Fine flake'),('can-leaf-swatch','Sample · lime'),('can-ocean-swatch','Sample · cobalt')],'tints.png')
