"""Builds the UI web fonts (assets/fonts/*.woff2). Needs: pip install fonttools brotli

Usage: python3 scripts/build-webfonts.py <folder with NotoSansBengali-Regular.ttf and -Bold.ttf> assets/fonts
Source: https://github.com/notofonts/notofonts.github.io (fonts/NotoSansBengali, OFL licence)

Only the line metrics change: letters are centred on their line, so labels look centred in buttons.
"""
import sys
from fontTools.pens.boundsPen import BoundsPen
from fontTools.ttLib import TTFont

src, out = sys.argv[1:]
for cut in ("Regular", "Bold"):
    f = TTFont(f"{src}/NotoSansBengali-{cut}.ttf"); em = f["head"].unitsPerEm; h, o = f["hhea"], f["OS/2"]
    gs = f.getGlyphSet()
    def top(ch):
        p = BoundsPen(gs); gs[f.getBestCmap()[ord(ch)]].draw(p); return p.bounds[3]
    middle = (top("ক") + top("H")) / 4          # half the average letter height
    total = h.ascent - h.descent
    asc = round(total / 2 + middle); desc = asc - total
    print(cut, "em", em, "before", h.ascent, h.descent, "after", asc, desc, "gap", h.lineGap, "tops", top("ক"), top("H"))
    h.ascent = o.sTypoAscender = asc; h.descent = o.sTypoDescender = desc; h.lineGap = o.sTypoLineGap = 0
    o.usWinAscent, o.usWinDescent = asc, -desc
    f.flavor = "woff2"; f.save(f"{out}/NotoSansBengali-{cut}.woff2")
