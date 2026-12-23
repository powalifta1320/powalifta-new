#!/usr/bin/env python3
"""for-coaches.html's pictures: the raw captures of cap-coaches.mjs, compressed into site-img/coaches/ (dark) and
site-img/coaches-light/, avif and webp, at the sizes the page asks for (mkimg.py's qualities).
  python3 test/site-capture/mkcoaches.py <the CAP folder> [name,name]   prints each picture's size at 1x (the page's width / height)."""
import os, sys
from PIL import Image
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, '../..'))
CAP = sys.argv[1]
WIDE = ['overview', 'needs', 'session', 'program', 'plan', 'sheet']                          # captured at 2x
PHONE = ['home-ph', 'needs-ph', 'session-ph', 'program-ph', 'plan-ph', 'invite-ph', 'clients-ph', 'sheet-ph', 'today']   # at 3x
for theme, folder in [('dark', 'coaches'), ('light', 'coaches-light')]:
    out = os.path.join(ROOT, 'site-img', folder); os.makedirs(out, exist_ok=True)
    for name in (sys.argv[2].split(',') if len(sys.argv) > 2 else WIDE + PHONE):
        im = Image.open(os.path.join(CAP, f'co-{name}-{theme}.png')).convert('RGB')
        one = im.width / (3 if name in PHONE else 2)
        widths = [590, 786, 1179] if name in PHONE else sorted({960, im.width} | ({1440} if name == 'overview' else set()))
        size = 0
        for w in widths:
            r = im if w == im.width else im.resize((w, round(im.height * w / im.width)), Image.LANCZOS)
            r.save(os.path.join(out, f'{name}-{w}.avif'), 'AVIF', quality=60, speed=4)
            r.save(os.path.join(out, f'{name}-{w}.webp'), 'WEBP', quality=84, method=6)
            size += os.path.getsize(os.path.join(out, f'{name}-{w}.avif'))
        print(theme, name, round(one), 'x', round(im.height * one / im.width), widths, size // 1024, 'KB avif')
