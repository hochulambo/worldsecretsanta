#!/usr/bin/env python3
"""Rebuild logo lettering with outlines outside bold filled glyphs.

The Santa head artwork is copied unchanged from the approved logo SVGs.
Lettering is Fredoka Bold converted to paths so the files do not depend on
an installed font. Each glyph is stroked first and filled second, so the
dark outline sits outside the colour and counters stay open.
"""

from __future__ import annotations

from pathlib import Path

import cairosvg
from fontTools.misc.transform import Transform
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

ROOT = Path(__file__).resolve().parents[1]
LOGO = ROOT / "public" / "logo"
FONT_SRC = Path("/tmp/fonts/Fredoka.ttf")
FONT_BOLD = Path("/tmp/fonts/Fredoka-Bold.ttf")

INK = "#1e272e"
YELLOW = "#ffe14a"
RED = "#ff2a3b"

HEAD_MARKUP = """<ellipse cx="78" cy="300" rx="44" ry="54" fill="#f4b183" stroke="#1e272e" stroke-width="16"/>
  <ellipse cx="442" cy="300" rx="44" ry="54" fill="#f4b183" stroke="#1e272e" stroke-width="16"/>
  <ellipse cx="260" cy="308" rx="178" ry="168" fill="#f6c39a" stroke="#1e272e" stroke-width="18"/>
  <path d="M86 236 C70 148, 138 48, 248 36 C324 28, 368 78, 380 128 C428 70, 490 102, 492 158 C494 196, 456 222, 418 204 C358 172, 292 182, 236 198 C164 218, 116 234, 86 236 Z" fill="#ff2a3b" stroke="#1e272e" stroke-width="18" stroke-linejoin="round"/>
  <circle cx="478" cy="172" r="44" fill="#ffffff" stroke="#1e272e" stroke-width="16"/>
  <path d="M74 228 C136 190, 208 178, 268 184 C348 176, 412 196, 450 230 C416 274, 344 290, 268 286 C180 290, 108 270, 74 228 Z" fill="#ffffff" stroke="#1e272e" stroke-width="16" stroke-linejoin="round"/>
  <path d="M128 268 C158 236, 214 238, 236 272" fill="none" stroke="#1e272e" stroke-width="12" stroke-linecap="round"/>
  <path d="M286 268 C314 232, 372 230, 400 266" fill="none" stroke="#1e272e" stroke-width="12" stroke-linecap="round"/>
  <ellipse cx="188" cy="318" rx="62" ry="70" fill="#ffffff" stroke="#1e272e" stroke-width="14"/>
  <ellipse cx="334" cy="312" rx="62" ry="70" fill="#ffffff" stroke="#1e272e" stroke-width="14"/>
  <circle cx="204" cy="332" r="20" fill="#1e272e"/>
  <circle cx="322" cy="318" r="20" fill="#1e272e"/>
  <circle cx="212" cy="322" r="7" fill="#ffffff"/>
  <circle cx="330" cy="308" r="7" fill="#ffffff"/>
  <circle cx="128" cy="372" r="18" fill="#ff8aa0"/>
  <circle cx="396" cy="366" r="18" fill="#ff8aa0"/>
  <ellipse cx="262" cy="368" rx="24" ry="18" fill="#ff6b7a" stroke="#1e272e" stroke-width="8"/>
  <path d="M92 372 C74 478, 154 542, 260 548 C368 542, 448 478, 430 372 C396 424, 332 454, 260 456 C188 454, 124 424, 92 372 Z" fill="#ffffff" stroke="#1e272e" stroke-width="16" stroke-linejoin="round"/>
  <path d="M168 396 C196 478, 328 478, 356 396 C322 430, 202 430, 168 396 Z" fill="#1e272e"/>
  <rect x="214" y="406" width="30" height="34" rx="6" fill="#ffffff"/>
  <rect x="276" y="406" width="30" height="34" rx="6" fill="#ffffff"/>
  <ellipse cx="262" cy="452" rx="30" ry="16" fill="#ff2a3b"/>"""


def load_bold() -> TTFont:
    if not FONT_BOLD.exists():
        instantiateVariableFont(TTFont(FONT_SRC), {"wght": 700, "wdth": 100}).save(FONT_BOLD)
    return TTFont(FONT_BOLD)


def kerning_pairs(font: TTFont) -> dict[tuple[str, str], int]:
    """Read simple pair kerning from GPOS, if the font has it."""
    pairs: dict[tuple[str, str], int] = {}
    if "GPOS" not in font:
        return pairs
    gpos = font["GPOS"].table
    if not gpos.LookupList:
        return pairs
    for lookup in gpos.LookupList.Lookup:
        if lookup.LookupType != 2:
            continue
        for sub in lookup.SubTable:
            if getattr(sub, "Format", None) == 1 and hasattr(sub, "PairSet"):
                for first, pairset in zip(sub.Coverage.glyphs, sub.PairSet):
                    for rec in pairset.PairValueRecord:
                        value = rec.Value1.XAdvance if rec.Value1 and hasattr(rec.Value1, "XAdvance") else 0
                        if value:
                            pairs[(first, rec.SecondGlyph)] = value
            elif getattr(sub, "Format", None) == 2:
                class1 = sub.ClassDef1.classDefs if sub.ClassDef1 else {}
                class2 = sub.ClassDef2.classDefs if sub.ClassDef2 else {}
                glyphs1 = list(sub.Coverage.glyphs)
                # Class tables are sparse; skip the expensive expansion unless needed.
                _ = (class1, class2, glyphs1)
    return pairs


def glyph_path(font: TTFont, glyph_name: str, x: float, baseline: float, scale: float) -> str:
    glyph_set = font.getGlyphSet()
    pen = SVGPathPen(glyph_set)
    transform = Transform(scale, 0, 0, -scale, x, baseline)
    glyph_set[glyph_name].draw(TransformPen(pen, transform))
    return pen.getCommands()


def layout_line(font: TTFont, text: str, size: float, tracking: float = 0) -> tuple[list[tuple[str, float]], float]:
    cmap = font.getBestCmap()
    hmtx = font["hmtx"]
    scale = size / font["head"].unitsPerEm
    kern = kerning_pairs(font)
    placed: list[tuple[str, float]] = []
    x = 0.0
    prev = None
    for char in text:
        if char == " ":
            x += size * 0.33 + tracking
            prev = None
            continue
        name = cmap[ord(char)]
        if prev is not None:
            x += kern.get((prev, name), 0) * scale
        placed.append((name, x))
        x += hmtx[name][0] * scale + tracking
        prev = name
    width = x - tracking if placed else 0
    return placed, width


def line_paths(font: TTFont, text: str, size: float, origin_x: float, baseline: float, tracking: float = 0) -> list[str]:
    placed, _ = layout_line(font, text, size, tracking)
    scale = size / font["head"].unitsPerEm
    paths = []
    for name, x in placed:
        d = glyph_path(font, name, origin_x + x, baseline, scale)
        if d:
            paths.append(d)
    return paths


def lettering_group(paths: list[str], fill: str, stroke_width: float) -> str:
    strokes = "\n".join(
        f'    <path d="{d}" fill="none" stroke="{INK}" stroke-width="{stroke_width}" '
        f'stroke-linejoin="round" stroke-linecap="round"/>'
        for d in paths
    )
    fills = "\n".join(f'    <path d="{d}" fill="{fill}"/>' for d in paths)
    return f"  <g>\n{strokes}\n{fills}\n  </g>"


def write_svg(path: Path, view_box: str, width: int, height: int, body: str) -> None:
    svg = (
        f'<svg xmlns="http://www.w3.org/2000/svg" role="img" aria-label="World Secret Santa" '
        f'viewBox="{view_box}" width="{width}" height="{height}">\n'
        f"  <title>World Secret Santa</title>\n"
        f"{body}\n"
        f"</svg>\n"
    )
    path.write_text(svg)


def export_png(svg_path: Path, png_path: Path, width: int, height: int) -> None:
    cairosvg.svg2png(url=str(svg_path), write_to=str(png_path), output_width=width, output_height=height)


def main() -> None:
    font = load_bold()

    # Horizontal: keep the approved head, set bold lettering to its right.
    world_size = 104
    santa_size = 128
    world_paths_local, world_w = layout_line(font, "World", world_size, tracking=1.2)
    santa_paths_local, santa_w = layout_line(font, "Secret Santa", santa_size, tracking=0.6)
    text_left = 392
    world_paths = line_paths(font, "World", world_size, text_left, 148, tracking=1.2)
    santa_paths = line_paths(font, "Secret Santa", santa_size, text_left - 4, 292, tracking=0.6)
    # Keep the longer line inside the canvas with room for the outer stroke.
    right_edge = max(text_left + world_w, text_left - 4 + santa_w) + 18
    if right_edge > 1242:
        raise SystemExit(f"horizontal lettering overflows: {right_edge}")
    if text_left + world_w > 1240 or text_left - 4 + santa_w > 1240:
        raise SystemExit("horizontal lettering overflows the canvas")

    # Centre the lockup on the canvas. The bold line is wider than the old
    # lettering, so the group is shifted after layout rather than left-packed.
    content_left = 8
    content_right = right_edge
    shift_x = (1260 - (content_right - content_left)) / 2 - content_left
    horizontal_body = (
        f'  <g transform="translate({shift_x:.2f} 0)">\n'
        '  <g transform="translate(8 8) scale(0.60)">\n'
        f"{HEAD_MARKUP}\n"
        "  </g>\n"
        f"{lettering_group(world_paths, YELLOW, 16)}\n"
        f"{lettering_group(santa_paths, RED, 18)}\n"
        "  </g>"
    )
    write_svg(LOGO / "logo-horizontal.svg", "0 0 1260 360", 1260, 360, horizontal_body)
    export_png(LOGO / "logo-horizontal.svg", LOGO / "logo-horizontal.png", 1260, 360)

    # Stacked: same head, both words centred on the canvas.
    stacked_world = 100
    stacked_santa = 98
    _, stacked_world_w = layout_line(font, "World", stacked_world, tracking=1.0)
    _, stacked_santa_w = layout_line(font, "Secret Santa", stacked_santa, tracking=0.4)
    canvas_cx = 380
    world_x = canvas_cx - stacked_world_w / 2
    santa_x = canvas_cx - stacked_santa_w / 2
    stacked_world_paths = line_paths(font, "World", stacked_world, world_x, 642, tracking=1.0)
    stacked_santa_paths = line_paths(font, "Secret Santa", stacked_santa, santa_x, 768, tracking=0.4)
    if santa_x < 18 or santa_x + stacked_santa_w > 742:
        raise SystemExit(f"stacked lettering overflows: {santa_x} {stacked_santa_w}")

    stacked_body = (
        '  <g transform="translate(132 8) scale(0.92)">\n'
        f"{HEAD_MARKUP}\n"
        "  </g>\n"
        f"{lettering_group(stacked_world_paths, YELLOW, 15)}\n"
        f"{lettering_group(stacked_santa_paths, RED, 16)}"
    )
    write_svg(LOGO / "logo-stacked.svg", "0 0 760 830", 760, 830, stacked_body)
    export_png(LOGO / "logo-stacked.svg", LOGO / "logo-stacked.png", 760, 830)

    print(f"horizontal World width {world_w:.1f}, Secret Santa width {santa_w:.1f}, right {right_edge:.1f}")
    print(f"stacked World x {world_x:.1f} width {stacked_world_w:.1f}")
    print(f"stacked Secret Santa x {santa_x:.1f} width {stacked_santa_w:.1f}")
    print("kern pairs", len(kerning_pairs(font)))


if __name__ == "__main__":
    main()
