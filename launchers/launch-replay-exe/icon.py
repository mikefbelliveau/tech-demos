# Draws the Launch Replay rocket (same shape as the page favicon) on a night-sky disc.
from PIL import Image, ImageDraw
S = 1024
img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
d = ImageDraw.Draw(img)
# background disc, deep night blue with a subtle rim
d.ellipse((16, 16, S-16, S-16), fill=(10, 16, 36, 255), outline=(40, 70, 130, 255), width=20)
# stars
import random
random.seed(7)
for _ in range(40):
    x, y = random.randint(80, S-80), random.randint(60, S-80)
    if (x-S/2)**2 + (y-S/2)**2 < (S/2-90)**2:
        r = random.choice([4, 5, 7])
        d.ellipse((x-r, y-r, x+r, y+r), fill=(200, 220, 255, 200))
# rocket body: favicon path scaled from 32x32 viewBox, centered
k = 26
ox, oy = S/2 - 16*k, S/2 - 17*k
def P(x, y): return (ox + x*k, oy + y*k)
# approximate the cubic bezier nose: M16 2 c5 5 6 11 5 18 h-10 C10 13 11 7 16 2 z
def bez(p0, p1, p2, p3, n=40):
    pts = []
    for i in range(n+1):
        t = i/n; u = 1-t
        x = u**3*p0[0] + 3*u*u*t*p1[0] + 3*u*t*t*p2[0] + t**3*p3[0]
        y = u**3*p0[1] + 3*u*u*t*p1[1] + 3*u*t*t*p2[1] + t**3*p3[1]
        pts.append((x, y))
    return pts
right = bez((16, 2), (21, 7), (22, 13), (21, 20))
left = bez((11, 20), (10, 13), (11, 7), (16, 2))
poly = [P(*p) for p in right + [(11, 20)] + left]
d.polygon(poly, fill=(255, 140, 61, 255))
# fins
d.polygon([P(11.3, 15), P(7.5, 21.5), P(11, 20.5)], fill=(230, 90, 40, 255))
d.polygon([P(20.7, 15), P(24.5, 21.5), P(21, 20.5)], fill=(230, 90, 40, 255))
# window
cx, cy = P(16, 12); r = 2.5*k
d.ellipse((cx-r, cy-r, cx+r, cy+r), fill=(10, 16, 36, 255), outline=(160, 210, 255, 255), width=10)
# flame
d.polygon([P(13, 20.5), P(16, 28), P(19, 20.5)], fill=(255, 210, 90, 255))
d.polygon([P(14.3, 20.5), P(16, 25), P(17.7, 20.5)], fill=(255, 245, 200, 255))
sizes = [16, 20, 24, 32, 40, 48, 64, 128, 256]
img.resize((256, 256), Image.LANCZOS).save("icon.png")
img.save("icon.ico", sizes=[(s, s) for s in sizes])
