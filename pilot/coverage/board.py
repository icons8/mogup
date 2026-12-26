"""Arrange actual UI swatches; this script does not synthesize material pixels."""
import json,sys
from PIL import Image,ImageDraw,ImageFont
from pathlib import Path
root=Path(__file__).resolve().parents[2];reg=json.loads((root/'pilot/coverage/registry.json').read_text())
cols=7;w,h=155,162;out=Image.new('RGB',(cols*w+40,5*h+124),'#edf2f0');dr=ImageDraw.Draw(out)
font=lambda k:ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',k)
dr.text((18,14),'Mogup  /  Finish catalog',fill='#153e36',font=font(27))
dr.text((20,54),'28 in the library + 5 additional. The samples below are rendered in Mogup.',fill='#425951',font=font(15))
for i,r in enumerate(reg):
 x,y=20+(i%cols)*w,93+(i//cols)*h;key=r['action']
 dr.rounded_rectangle((x,y,x+w-8,y+h-8),radius=7,fill='#ffffff')
 if key:
  a,_,v=key.partition(':')
  id={'polymer':'polymer.'+v,'catalogFinish':'stock.'+v,'shellFinish':v,'opticFinish':'optic.'+v,'textile':'cloth.'+v,'paperFinish':'paper.'+v}.get(a) or ['matte','satin','gloss','metal'][int(v)]
  im=Image.open(root/('assets/swatch-'+id+'-v2.webp')).convert('RGB').resize((108,108),Image.Resampling.LANCZOS);out.paste(im,(x+18,y+6))
 else:
  dr.text((x+15,y+44),'Optics:',fill='#657b70',font=font(16));dr.text((x+15,y+67),'in review',fill='#657b70',font=font(14))
 words=r['label'].split();lines=['']
 for word in words:
  if dr.textlength((lines[-1]+' '+word).strip(),font=font(12))>w-14 and lines[-1]:lines.append(word)
  else:lines[-1]=(lines[-1]+' '+word).strip()
 for j,l in enumerate(lines): dr.text((x+6,y+116+j*15),l,fill='#17332c',font=font(12))
dr.text((20,out.height-28),'Brand color and artwork are not part of the recipes. Embossed glass uses our adjustable relief.',fill='#486256',font=font(13))
out.save(sys.argv[1],quality=94)
