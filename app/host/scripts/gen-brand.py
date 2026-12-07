"""Build the BasedStrata brand SVGs from the fonts in this repository.

Outputs:
  public/brand/basedstrata-mark-{light,dark}.svg
  public/brand/basedstrata-lockup-{light,dark}.svg
  public/brand/basedstrata-lockup-compact-{light,dark}.svg
  public/favicon.svg

"Based" is Geist Bold (scripts/assets/geist-latin-wght.woff2, SIL OFL),
"Strata" is GT Walsheim Bold (public/fonts/GTWalsheimPro-Bold.woff2).
Both are converted to outlines, so the SVGs need no font at runtime.

Requires fontTools and brotli for the woff2 input:
  pip install -r scripts/requirements-brand.txt
Run from anywhere:
  python scripts/gen-brand.py
"""
from pathlib import Path

from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
from fontTools.pens.svgPathPen import SVGPathPen

HOST = Path(__file__).resolve().parents[1]
OUT = HOST / "public" / "brand"
GEIST = HOST / "scripts" / "assets" / "geist-latin-wght.woff2"
GT_WALSHEIM = HOST / "public" / "fonts" / "GTWalsheimPro-Bold.woff2"
FAVICON = HOST / "public" / "favicon.svg"


def load(path, weight=None):
    font = TTFont(path)
    if weight is not None and "fvar" in font:
        axes = {a.axisTag: a.defaultValue for a in font["fvar"].axes}
        axes["wght"] = weight
        font = instantiateVariableFont(font, axes)
    return font


def glyph_paths(font, text, size, x0, baseline, fill):
    """Lay out text as outlined paths; font units are y-up, the SVG is y-down."""
    upem = font["head"].unitsPerEm
    scale = size / upem
    cmap = font.getBestCmap()
    gs = font.getGlyphSet()
    hmtx = font["hmtx"]
    x = x0
    out = []
    for ch in text:
        name = cmap.get(ord(ch))
        if name is None:
            continue
        pen = SVGPathPen(gs)
        gs[name].draw(pen)
        d = pen.getCommands()
        if d:
            out.append(
                f'<path d="{d}" transform="translate({x:.2f} {baseline:.2f}) scale({scale:.5f} {-scale:.5f})" fill="{fill}"/>'
            )
        x += hmtx[name][0] * scale
    return out, x


def stone_columns(x, y, w, h, rx, shades, id_="stonebar", classes=False):
    """One bar cut into columnar joints, clipped to the bar's rounded silhouette."""
    clip = (
        f'<clipPath id="{id_}"><rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{rx}"/></clipPath>'
    )
    if classes:
        rects = "".join(
            f'<rect x="{x + offset}" y="{y}" width="{width}" height="{h}" class="s{i + 1}"/>'
            for i, (offset, width) in enumerate(((0, 7.6), (8.2, 7.6), (16.4, 9.6)))
        )
    else:
        rects = "".join(
            f'<rect x="{x + offset}" y="{y}" width="{width}" height="{h}" fill="{shade}"/>'
            for (offset, width), shade in zip(((0, 7.6), (8.2, 7.6), (16.4, 9.6)), shades)
        )
    return clip, f'<g clip-path="url(#{id_})">{rects}</g>'


EMBER_GRADIENT = (
    '<linearGradient id="ember" x1="0" y1="0" x2="1" y2="1">'
    '<stop offset="0" stop-color="#FFC566"/><stop offset="0.55" stop-color="#F2662B"/>'
    '<stop offset="1" stop-color="#C9461C"/></linearGradient>'
)


def mark(theme, with_text=False):
    dark = theme == "dark"
    ink = "#eef1f3" if dark else "#221e1f"
    mint = "#34d399" if dark else "#10b981"
    stone = ("#3A4550", "#2C353E", "#222A31") if dark else ("#5A6670", "#4A5560", "#3A4550")
    clip, columns = stone_columns(11, 32, 26, 7, 3.5, stone)
    defs = "<defs>" + EMBER_GRADIENT + clip + "</defs>"
    body = (
        f'<rect x="11" y="9" width="26" height="7" rx="3.5" fill="{ink}"/>'
        f'<rect x="5" y="20.5" width="30" height="7" rx="3.5" fill="{mint}"/>'
        + columns
        + '<polygon points="44.5,24 41.75,19.24 36.25,19.24 33.5,24 36.25,28.76 41.75,28.76" fill="url(#ember)"/>'
    )
    width = 216 if with_text else 48
    extra = ""
    if with_text:
        based_font = load(GEIST, 700)
        strata_font = load(GT_WALSHEIM)
        size = 25
        ember = "#ff7a3d" if dark else "#b8401a"
        parts, x_end = glyph_paths(based_font, "Based", size, 58, 32.5, ember)
        parts2, x_end2 = glyph_paths(strata_font, "Strata", size, x_end, 32.5, ink)
        natural = x_end2 - 58
        sx = 150 / natural
        extra = (
            f'<g transform="translate(58 0) scale({sx:.5f} 1) translate(-58 0)">'
            + "".join(parts)
            + "".join(parts2)
            + "</g>"
        )
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{width}" height="48" viewBox="0 0 {width} 48" role="img">'
        + defs
        + body
        + extra
        + "</svg>\n"
    )


def compact_mark(theme):
    """The mark redrawn for a 28px-tall sidebar lockup.

    The long lockup's joints are 0.35px at that height, and its hex is only
    ~5.5px across. This version keeps the same three strata and ember cell but
    spends the budget on thicker stone cells and wider joints: an 8-unit bar
    with 2-unit joints. At 28px the joints are ~1.2px and the hex is ~7.6px, so both still
    read instead of dissolving into the ink.
    """
    dark = theme == "dark"
    ink = "#eef1f3" if dark else "#221e1f"
    mint = "#34d399" if dark else "#10b981"
    # One step lighter than the long mark on dark, so the stone cells keep their
    # edge against the sidebar instead of turning into one dark bar.
    stone = ("#4A5560", "#3A4550", "#2C353E") if dark else ("#5A6670", "#4A5560", "#3A4550")
    ember = "#FF7A3D" if dark else "#F2662B"
    clip = '<clipPath id="compactstone"><rect x="10" y="33" width="28" height="8" rx="4"/></clipPath>'
    columns = "".join(
        f'<rect x="{x}" y="33" width="8" height="8" fill="{shade}"/>'
        for x, shade in zip((10, 20, 30), stone)
    )
    body = (
        f'<rect x="10" y="6.5" width="28" height="8" rx="4" fill="{ink}"/>'
        f'<rect x="3" y="20.5" width="35" height="8" rx="4" fill="{mint}"/>'
        f'<g clip-path="url(#compactstone)">{columns}</g>'
        f'<polygon points="48,24.5 44.75,18.87 38.25,18.87 35,24.5 38.25,30.13 44.75,30.13" fill="{ember}"/>'
    )
    return "<defs>" + clip + "</defs>", body


def compact_lockup(theme):
    """A 200×48 lockup: chunkier mark, slightly tighter wordmark."""
    dark = theme == "dark"
    ink = "#eef1f3" if dark else "#221e1f"
    ember = "#ff7a3d" if dark else "#b8401a"
    based_font = load(GEIST, 700)
    strata_font = load(GT_WALSHEIM)
    defs, body = compact_mark(theme)
    size = 23
    parts, x_end = glyph_paths(based_font, "Based", size, 56, 31.5, ember)
    parts2, x_end2 = glyph_paths(strata_font, "Strata", size, x_end, 31.5, ink)
    natural = x_end2 - 56
    sx = 138 / natural
    extra = (
        f'<g transform="translate(56 0) scale({sx:.5f} 1) translate(-56 0)">'
        + "".join(parts)
        + "".join(parts2)
        + "</g>"
    )
    return (
        '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="48" viewBox="0 0 200 48" role="img">'
        + defs
        + body
        + extra
        + "</svg>\n"
    )


def favicon():
    clip, columns = stone_columns(
        11, 32, 26, 7, 3.5, None, id_="favstone", classes=True
    )
    style = (
        "<style>.s1{fill:#5A6670}.s2{fill:#4A5560}.s3{fill:#3A4550}"
        "@media (prefers-color-scheme: dark) {.stone { fill: #eef1f3; } .mint { fill: #34d399; }"
        " .s1{fill:#3A4550}.s2{fill:#2C353E}.s3{fill:#222A31}}</style>"
    )
    return (
        '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="1 1 46 46">'
        "<defs>" + EMBER_GRADIENT + style + clip + "</defs>"
        '<rect x="11" y="9" width="26" height="7" rx="3.5" class="stone" fill="#221e1f"/>'
        '<rect x="5" y="20.5" width="30" height="7" rx="3.5" class="mint" fill="#10b981"/>'
        + columns
        + '<polygon points="44.5,24 41.75,19.24 36.25,19.24 33.5,24 36.25,28.76 41.75,28.76" fill="url(#ember)"/>'
        "</svg>\n"
    )


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    for theme in ("light", "dark"):
        (OUT / f"basedstrata-mark-{theme}.svg").write_text(
            mark(theme), encoding="utf-8", newline="\n"
        )
        (OUT / f"basedstrata-lockup-{theme}.svg").write_text(
            mark(theme, True), encoding="utf-8", newline="\n"
        )
        (OUT / f"basedstrata-lockup-compact-{theme}.svg").write_text(
            compact_lockup(theme), encoding="utf-8", newline="\n"
        )
    FAVICON.write_text(favicon(), encoding="utf-8", newline="\n")
    written = [
        OUT / f"basedstrata-{kind}-{theme}.svg"
        for theme in ("light", "dark")
        for kind in ("mark", "lockup", "lockup-compact")
    ] + [FAVICON]
    for path in written:
        print(path.relative_to(HOST))
