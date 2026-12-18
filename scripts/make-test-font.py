"""Builds tests/fixtures/testFont.ts, the small font the text tests read.

Every letter is a plain block, so the tests can say exactly where its outline
should be. It has one kerning pair (A V) and one ligature (f i), to check that
the app applies both.

Needs fontTools:  pip install fonttools
Run with:         python scripts/make-test-font.py
"""

import base64
import io
from pathlib import Path

from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen

UNITS = 1000
CAP = 700
X = 500

# name: (advance, [boxes as (x0, y0, x1, y1)])
GLYPHS = {
    ".notdef": (500, [(50, 0, 450, 700)]),
    "space": (250, []),
    "hyphen": (300, [(0, 250, 300, 350)]),
    "A": (600, [(0, 0, 500, CAP)]),
    "H": (600, [(0, 0, 500, CAP)]),
    "V": (600, [(0, 0, 500, CAP)]),
    # two blocks that overlap, like the strokes of a script font
    "O": (700, [(0, 0, 400, CAP), (200, 0, 600, CAP)]),
    "a": (500, [(0, 0, 400, X)]),
    "n": (500, [(0, 0, 400, X)]),
    "f": (300, [(0, 0, 200, CAP)]),
    "i": (200, [(0, 0, 100, X)]),
    "g": (500, [(0, -200, 400, X)]),
    "f_i": (450, [(0, 0, 350, CAP)]),
}
CMAP = {0x20: "space", 0x2D: "hyphen", **{ord(c): c for c in "AHVOanfig"}}


def box(pen, x0, y0, x1, y1):
    pen.moveTo((x0, y0))
    pen.lineTo((x0, y1))
    pen.lineTo((x1, y1))
    pen.lineTo((x1, y0))
    pen.closePath()


def main():
    fb = FontBuilder(UNITS, isTTF=True)
    fb.setupGlyphOrder(list(GLYPHS))
    fb.setupCharacterMap(CMAP)
    glyphs = {}
    for name, (_, boxes) in GLYPHS.items():
        pen = TTGlyphPen(None)
        for b in boxes:
            box(pen, *b)
        glyphs[name] = pen.glyph()
    fb.setupGlyf(glyphs)
    fb.setupHorizontalMetrics({name: (adv, 0) for name, (adv, _) in GLYPHS.items()})
    fb.setupHorizontalHeader(ascent=800, descent=-200)
    fb.setupNameTable({"familyName": "Engraving Test", "styleName": "Blocks", "psName": "EngravingTest-Blocks", "fullName": "Engraving Test Blocks"})
    fb.setupOS2(sTypoAscender=800, sTypoDescender=-200, usWinAscent=800, usWinDescent=200, sCapHeight=CAP, sxHeight=X)
    fb.setupPost()
    fb.addOpenTypeFeatures(
        """
        languagesystem DFLT dflt;
        languagesystem latn dflt;
        feature liga { sub f i by f_i; } liga;
        feature kern { pos A V -100; } kern;
        """
    )
    data = io.BytesIO()
    fb.save(data)
    encoded = base64.b64encode(data.getvalue()).decode("ascii")
    out = Path(__file__).resolve().parent.parent / "tests" / "fixtures" / "testFont.ts"
    out.write_text(
        "// Made by scripts/make-test-font.py. Do not edit by hand.\n"
        "// A font whose letters are plain blocks: capitals 0.7 em tall and 0.5 em wide in a 0.6 em cell,\n"
        "// A V kerned by -0.1 em, and f i joined into a ligature.\n"
        f"const BASE64 =\n  '{encoded}'\n\n"
        "export const TEST_FONT = Uint8Array.from(atob(BASE64), (c) => c.charCodeAt(0))\n",
        encoding="utf-8",
    )
    print(f"wrote {out} ({len(data.getvalue())} bytes of font)")


if __name__ == "__main__":
    main()
