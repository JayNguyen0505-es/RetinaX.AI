"""Draw a deterministic synthetic fundus-like test image; no dataset is read."""
from pathlib import Path
import math, os, random
from PIL import Image, ImageDraw
root=Path(os.environ['RX_ARTIFACT_DIR'])
rng=random.Random(0)
image=Image.new('RGB',(640,640),'#101520')
pixels=image.load()
for y in range(640):
    for x in range(640):
        r=math.hypot(x-320,y-320)
        if r<290:
            glow=max(0,1-r/340)
            pixels[x,y]=(int(65+120*glow),int(22+42*glow),int(15+17*glow))
draw=ImageDraw.Draw(image)
for sign in (-1,1):
    for branch in range(7):
        xx,yy=445,315
        points=[(xx,yy)]
        for i in range(10):
            xx-=rng.randint(14,25);yy+=sign*rng.randint(6,18)
            points.append((xx,yy))
        draw.line(points,fill=(78,27,20),width=3 if branch<3 else 2)
draw.ellipse((425,280,470,330),fill=(221,151,82))
for x,y,r,color in [(250,275,7,'#5e191d'),(310,330,5,'#641719'),(390,243,10,'#6e1917'),(429,365,10,'#6e1917'),(330,220,8,'#eac272')]:
    draw.ellipse((x-r,y-r,x+r,y+r),fill=color)
draw.text((18,14),'SYNTHETIC TEST IMAGE',fill='white')
image.save(root/'synthetic.png')
