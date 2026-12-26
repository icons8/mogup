from PIL import Image,ImageDraw,ImageFont
from pathlib import Path
import sys
p=Path(sys.argv[1]);out=Path(sys.argv[2]);cols=['opaque','polymer','dense'];rows=[('back','Backlight on the right'),('reverse','Backlight on the left'),('side','Side light'),('off','No light')]
f=lambda n:ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',n);W=1120; H=72+4*235+25;im=Image.new('RGB',(W,H),'#eef2f5');d=ImageDraw.Draw(im)
d.text((28,20),'MOGUP  ·  BLUE POLYMER',font=f(22),fill='#172332');x0=191;tile=230
for i,t in enumerate(['No scattering','Translucent','Dense']): d.text((x0+i*307,53),t,font=f(17),fill='#1c2a3d')
for y,(r,label) in enumerate(rows):
 yy=76+y*235;d.text((22,yy+104),label,font=f(15),fill='#394954')
 for x,k in enumerate(cols):
  path=p/(k+'-'+r+'.png');a=Image.open(path).convert('RGB');a=a.crop((int(a.width*.03),int(a.height*.03),int(a.width*.97),int(a.height*.97)));a.thumbnail((tile,tile));im.paste(a,(x0+x*307,yy))
im.save(out,quality=94)
