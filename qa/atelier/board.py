"""Format raw lossless Filament captures without regrading. PNGs stay available at native resolution."""
from pathlib import Path
from PIL import Image,ImageDraw,ImageFont
import argparse
ap=argparse.ArgumentParser();ap.add_argument('raw',type=Path);ap.add_argument('out',type=Path);args=ap.parse_args();D=args.raw;O=args.out;O.mkdir(parents=True,exist_ok=True)
def font(sz,b=False):return ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans'+('-Bold' if b else '')+'.ttf',sz)
def text(d,x,y,s,size=19,b=False,col='#283246'):d.text((x,y),s,font=font(size,b),fill=col)
def paste(b,n,look,x,y,w,h):
 a=Image.open(D/(n+'-'+look+'.png')).convert('RGB');a.thumbnail((w,h),Image.Resampling.LANCZOS);b.paste(a,(x+(w-a.width)//2,y+(h-a.height)//2))
def board(w,h):
 b=Image.new('RGB',(w,h),'#fafbfc');return b,ImageDraw.Draw(b)
b,d=board(944,1215);text(d,30,19,'MOGUP    /    REAL TIME',19,True,'#1c6b68');text(d,28,49,'Product light',39,True)
text(d,30,103,'One mesh, one blue material, one camera. Only the studio changes.',20)
for i,(look,label) in enumerate([('studio','Before · Soft studio'),('atelier','Candidate · Product studio')]):
 x=28+i*453;text(d,x,145,label,21,True);paste(b,'vinyl-probe',look,x,184,434,396)
text(d,28,603,'The same light on the models of the editor',27,True)
for i,(n,label) in enumerate([('blue-glaze','Glaze'),('sat-metal','Satin metal'),('paper','Cardboard'),('ribbed-plastic','Ribbed plastic'),('glass','Clear glass'),('frost','Frosted glass')]):
 x=28+(i%3)*302;y=666+(i//3)*250
 paste(b,n,'atelier',x,y,283,209);text(d,x,y+212,label,18)
text(d,28,1174,'Filament / WebGL2   ·   Editor frames without color correction   ·   Linux / SwiftShader',17,False,'#596373')
b.save(O/'Mogup-Ivy-Atelier.png')
b,d=board(1168,1104);text(d,25,15,'Why not just raise the brightness',31,True)
for i,(look,label) in enumerate([('studio','01   Soft studio'),('white','02   White studio'),('atelier','03   Product studio')]):
 x=25+i*382;text(d,x,78,label,20,True);paste(b,'vinyl-probe',look,x,119,360,313)
for i,(n,label) in enumerate([('matte','Matte'),('semigloss','Semi-gloss'),('blue-glaze','Gloss'),('mint-stage','Mint surroundings'),('rose-stage','Pink surroundings'),('blue-turned','Rotated by 71°')]):
 x=25+(i%3)*382;y=449+(i//3)*313
 text(d,x,y,label,20,True);paste(b,n,'atelier',x,y+40,360,258)
b.save(O/'Mogup-Ivy-Lighting-Checks.png')
