#!/usr/bin/env python3
"""The covers' lettering as outlines, for the iPhone app (docs/IOS.md §1h).

The covers use three faces and stretch some words, and the app carries only the display face, so the
words of the covers are kept as shapes in apps/web/src/platform/letters.json. Run this when a cover gets a
word that is not there yet (native-drawings.test.tsx says which): add it to WORDS and run

    pip install fonttools brotli uharfbuzz
    npm pack @fontsource/league-gothic @fontsource/press-start-2p     # unpack both
    python3 scripts/ios/letters.py <league-gothic .woff2> <press-start-2p .woff2>

All three faces are under the SIL Open Font License. Each word is shaped as a browser shapes it, kerning
included, and written in thousandths of the type size: its width, then its path with y pointing down.
"""
import io
import json
import sys
from pathlib import Path

import uharfbuzz as hb
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont

ROOT = Path(__file__).resolve().parents[2]
WORDS = {
    "display": ["11:59", "2 TO 12", "?", "BRACKET", "BUTTON", "COMMON", "DEADLINE", "DEGREES", "DOWN", "EYES", "FAT", "FEB 14", "GROUND", "HUNT", "LAST BUS", "NOT ON", "OUTBREAK", "P", "PREGAME", "R", "S", "SIX", "SQUIRRELS", "SUBMIT", "THE", "THE LIST", "VALENTINE"],
    "poster": ["HITMAN"],
    "pixel": ["00:03", "01:00"],
}


def outline(font: TTFont, words: list[str]) -> dict[str, tuple[float, str]]:
    plain = io.BytesIO()
    font.flavor = None
    font.save(plain)
    shaper = hb.Font(hb.Face(plain.getvalue()))
    k = 1000 / font["head"].unitsPerEm
    glyphs = font.getGlyphSet()
    out = {}
    for word in words:
        buffer = hb.Buffer()
        buffer.add_str(word)
        buffer.guess_segment_properties()
        hb.shape(shaper, buffer)
        pen = SVGPathPen(glyphs, ntos=lambda n: f"{round(n, 1):g}")
        x = 0
        for info, at in zip(buffer.glyph_infos, buffer.glyph_positions):
            glyphs[font.getGlyphName(info.codepoint)].draw(TransformPen(pen, (k, 0, 0, -k, (x + at.x_offset) * k, -at.y_offset * k)))
            x += at.x_advance
        out[word] = (round(x * k, 1), pen.getCommands())
    return out


def main(poster: str, pixel: str) -> None:
    files = {"display": ROOT / "apps/ios/Afterclass/Fonts/DelaGothicOne-Latin.ttf", "poster": poster, "pixel": pixel}
    letters = {f"{face}:{word}": shape for face, file in files.items() for word, shape in outline(TTFont(file), WORDS[face]).items()}
    lines = ",\n".join(f"{json.dumps(name)}:{json.dumps(shape, separators=(',', ':'))}" for name, shape in letters.items())
    (ROOT / "apps/web/src/platform/letters.json").write_text(f"{{\n{lines}\n}}\n")


main(*sys.argv[1:])
