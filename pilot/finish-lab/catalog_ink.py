"""Measure opaque ink: fixed neutral ink must not inherit a substrate's metal response."""
import sys,json
from pathlib import Path
from PIL import Image,ImageStat
p=Path(sys.argv[1]);ids='soft steel turned brushed leaf ocean zinc chrome'.split()
# Three blocks sit well inside left, top and right strokes of the same O.
pts=[(620,650),(715,575),(780,650)]
# (750,740) crosses the antialiased inside edge: it includes exposed substrate. Record separately.
def sample(k):
 im=Image.open(p/('can-'+k+'.png')).convert('RGB')
 if im.size!=(1168,1251):raise ValueError('Check fixed fixture resolution before measuring.')
 return [[round(x,2) for x in ImageStat.Stat(im.crop((j-2,h-2,j+3,h+3))).mean] for j,h in pts]
a={k:sample(k) for k in ids};dev=max(abs(c-d) for k,v in a.items() for p1,p2 in zip(v,a['soft']) for c,d in zip(p1,p2))
edge={k:[round(x,2) for x in ImageStat.Stat(Image.open(p/('can-'+k+'.png')).convert('RGB').crop((748,738,753,743))).mean] for k in ids};edgeDev=max(abs(x-y) for rgb in edge.values() for x,y in zip(rgb,edge['soft']))
print(json.dumps({'srgbMean5Px':a,'sampleCenters':pts,'maxDeviationAllChannels':round(dev,2),'mixedInsideEdgeMaxDeviation':round(edgeDev,2)},indent=2));sys.exit(0 if dev<=9 else 1)
