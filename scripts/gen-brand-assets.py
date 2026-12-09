#!/usr/bin/env python3
"""Generate Spotlight's brand SVGs from one shared construction.

Every asset draws the SAME mark the app renders (`LogoMark.vue`): a heptagon
with seven spokes and a lens, on a dark rounded plate. The old `banner.svg`
drew a hexagon with a pastel ramp, which is a different product's logo sitting
in the README of a product whose header shows a heptagon.

Text is drawn as paths via the self-hosted Geist variable font, so the SVGs
render identically everywhere — GitHub sanitises repo-served SVG and will not
load an external font, so a `font-family` stack would silently fall back to
whatever the viewer's machine has.

    python3 scripts/gen-brand-assets.py            # writes assets/*.svg
    python3 scripts/gen-brand-assets.py --check    # exits 1 if out of date

Needs `fonttools` + `brotli` (pip install fonttools brotli).
"""
from __future__ import annotations

import math
import sys
from pathlib import Path

from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

ROOT = Path(__file__).resolve().parent.parent
FONTS = ROOT / "frontend" / "public" / "fonts"
OUT = ROOT / "assets"

# The app's palette (DESIGN.md → Colors). Dark theme only: the banner is the
# one place a brand colour appears, and dark is the product's primary scene.
INK = "#0B0E13"        # cockpit-dark   — page ground
CARD = "#151A22"       # cockpit-card   — raised surface
LINE = "#2B323D"       # cockpit-line   — hairlines
TEXT = "#EEF1F5"       # cockpit-ink    — primary text
DIM = "#A6ADB9"        # cockpit-ink-dim — secondary text
OK = "#4ACF7B"         # signal-ok      — ready
WATCH = "#F5B13D"      # signal-watch   — needs a look
INFO = "#5996F7"       # signal-info    — links / focus
K8S = "#326CE5"        # the K8s blue the mark's pupil uses

# ── the mark, as the app draws it ────────────────────────────────────────────
# LogoMark.vue: 24×24 viewBox, plate rx=5, heptagon r=7.5 centred on 12,12,
# stroke 0.9, lens r=2.1, pupil r=0.9 in #326CE5.
MARK_VB = 24.0
MARK_C = 12.0
MARK_R = 7.5


def heptagon(cx: float, cy: float, r: float) -> list[tuple[float, float]]:
    """Seven vertices, first one straight up — the K8s wheel's orientation."""
    pts = []
    for i in range(7):
        a = -math.pi / 2 + i * 2 * math.pi / 7
        pts.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    return pts


def mark_group(cx: float, cy: float, size: float, *, plate: bool = True,
               plate_fill: str = CARD) -> str:
    """The mark as an SVG <g>, scaled so the 24-unit box becomes `size`.

    Drawn in the app's own colours: white strokes, hollow lens, K8s-blue
    pupil. No gradient — the mark is a diagram of a spotlight, not a badge.
    """
    s = size / MARK_VB
    pts = heptagon(MARK_C, MARK_C, MARK_R)
    poly = " ".join(f"{x:.2f},{y:.2f}" for x, y in pts)
    spokes = "".join(
        f'<line x1="{MARK_C}" y1="{MARK_C}" x2="{x:.2f}" y2="{y:.2f}" />'
        for x, y in pts
    )
    sw = 0.9
    out = [f'<g transform="translate({cx - size / 2:.2f} {cy - size / 2:.2f}) scale({s:.5f})">']
    if plate:
        out.append(f'<rect width="{MARK_VB:.0f}" height="{MARK_VB:.0f}" rx="5" fill="{plate_fill}" />')
    out.append(
        f'<g fill="none" stroke="{TEXT}" stroke-width="{sw}" '
        f'stroke-linecap="round" stroke-linejoin="round">'
        f'<polygon points="{poly}" />{spokes}'
        f'<circle cx="{MARK_C}" cy="{MARK_C}" r="2.1" fill="{plate_fill}" stroke-width="1" />'
        f'</g>'
    )
    out.append(f'<circle cx="{MARK_C}" cy="{MARK_C}" r="0.9" fill="{K8S}" />')
    out.append("</g>")
    return "".join(out)


# ── text as paths ────────────────────────────────────────────────────────────
_font_cache: dict[str, TTFont] = {}


def load_font(name: str, weight: int) -> TTFont:
    """Geist variable font, pinned to one weight."""
    key = f"{name}:{weight}"
    if key not in _font_cache:
        f = TTFont(str(FONTS / name))
        f = instantiateVariableFont(f, {"wght": weight})
        _font_cache[key] = f
    return _font_cache[key]


def text_path(text: str, *, font: str, weight: int, size: float,
              x: float, y: float, tracking: float = 0.0) -> str:
    """`text` as one <path>, baseline at `y`, starting at `x`.

    `tracking` is in em (CSS letter-spacing semantics): extra advance after
    every glyph, including the last — which is what the browser does, so the
    optical right edge matches a CSS-rendered wordmark.

    Each glyph is drawn through a TransformPen that carries the running pen
    position; drawing them all into one pen without it would stack every
    glyph on the origin.

    The cursor is kept in **font units**, because that is the coordinate space
    the glyphs are drawn in — the outer `scale()` does the px conversion once,
    for the whole run. Tracking is em-relative, so it is converted to font
    units here (`tracking * upm`) rather than to px.
    """
    f = load_font(font, weight)
    upm = f["head"].unitsPerEm
    gs = f.getGlyphSet()
    cmap = f.getBestCmap()
    hmtx = f["hmtx"]
    scale = size / upm

    pen = SVGPathPen(gs)
    cursor = 0.0
    for ch in text:
        gname = cmap.get(ord(ch))
        if gname is None:
            continue
        gs[gname].draw(TransformPen(pen, (1, 0, 0, 1, cursor, 0)))
        cursor += hmtx[gname][0] + tracking * upm
    d = pen.getCommands()
    return (
        f'<path transform="translate({x:.2f} {y:.2f}) scale({scale:.5f} {-scale:.5f})" '
        f'd="{d}" />'
    )


def text_width(text: str, *, font: str, weight: int, size: float,
               tracking: float = 0.0) -> float:
    """Advance width of `text` in px, matching `text_path`'s layout."""
    f = load_font(font, weight)
    upm = f["head"].unitsPerEm
    cmap = f.getBestCmap()
    hmtx = f["hmtx"]
    scale = size / upm
    w = 0.0
    for ch in text:
        gname = cmap.get(ord(ch))
        if gname is None:
            continue
        w += (hmtx[gname][0] + tracking * upm) * scale
    return w


# ── assets ───────────────────────────────────────────────────────────────────
def gen_logo_mark() -> str:
    """128×128 favicon-grade mark."""
    return (
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" width="128" height="128" '
        'role="img" aria-label="Spotlight">'
        f'<rect width="128" height="128" rx="28" fill="{INK}" />'
        f'{mark_group(64, 64, 96, plate=True, plate_fill=INK)}'
        "</svg>\n"
    )


def gen_logo_lockup() -> str:
    """Mark + wordmark, for places that want the name next to the symbol."""
    h = 120
    mark = 72
    pad = 24
    word = "Spotlight"
    size = 62
    tracking = -0.035
    font = "geist-variable.woff2"
    w = text_width(word, font=font, weight=700, size=size, tracking=tracking)
    width = pad + mark + 22 + w + pad
    word_d = text_path(
        word, font=font, weight=700, size=size,
        x=pad + mark + 22, y=h / 2 + size * 0.35, tracking=tracking,
    )
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width:.0f} {h}" '
        f'width="{width:.0f}" height="{h}" role="img" aria-label="Spotlight">'
        f'<rect width="{width:.0f}" height="{h}" fill="{INK}" />'
        f'{mark_group(pad + mark / 2, h / 2, mark, plate=True, plate_fill=CARD)}'
        f'<g fill="{TEXT}">{word_d}</g>'
        "</svg>\n"
    )


def gen_banner() -> str:
    """The README hero. Dark, calm, one idea: the diagnosis, not the dashboard.

    Layout: mark + wordmark on the left, a triage line on the right. The right
    side is the product's actual claim rendered as an interface — a pod name,
    a restart count, and the reason. No decorative gradients: DESIGN.md's rule
    is that colour is signal, and a banner is not a signal.
    """
    W, H = 1280, 360
    pad = 72
    sans = "geist-variable.woff2"
    mono = "geist-mono-variable.woff2"

    # Left column: mark + wordmark + tagline.
    mark = 92
    word = "Spotlight"
    wsize = 74
    wtrack = -0.035
    tagline = "A Kubernetes dashboard that thinks with you."
    tsize = 24
    word_d = text_path(
        word, font=sans, weight=700, size=wsize,
        x=pad + mark + 26, y=158, tracking=wtrack,
    )
    tagline_d = text_path(tagline, font=sans, weight=400, size=tsize, x=pad, y=248)

    left = [
        mark_group(pad + mark / 2, 138, mark, plate=True, plate_fill=CARD),
        f'<g fill="{TEXT}">{word_d}</g>',
        f'<g fill="{DIM}">{tagline_d}</g>',
    ]

    # Right column: the triage card. This is what the product does — name the
    # pod, count the restarts, say why. Everything else in the UI is noise.
    card_w, card_h = 468, 216
    card_x = W - pad - card_w
    card_y = (H - card_h) // 2

    rows = [
        ("POD", "loki-write-0", TEXT),
        ("RESTARTS", "21,320", WATCH),
        ("REASON", "OOMKilled · exit 137", TEXT),
    ]
    row_y = card_y + 62
    row_gap = 50
    row_svg = []
    for i, (label, value, colour) in enumerate(rows):
        y = row_y + i * row_gap
        label_d = text_path(label, font=mono, weight=500, size=13, x=card_x + 28, y=y, tracking=0.09)
        value_d = text_path(value, font=mono, weight=500, size=19, x=card_x + 148, y=y + 1)
        row_svg.append(f'<g fill="{DIM}">{label_d}</g><g fill="{colour}">{value_d}</g>')
        if i < len(rows) - 1:
            row_svg.append(
                f'<rect x="{card_x + 28}" y="{y + 17}" width="{card_w - 56}" height="1" fill="{LINE}" />'
            )

    head_d = text_path(
        "NEEDS A LOOK", font=mono, weight=500, size=13,
        x=card_x + 48, y=card_y + 35, tracking=0.09,
    )
    card = [
        f'<rect x="{card_x}" y="{card_y}" width="{card_w}" height="{card_h}" rx="12" '
        f'fill="{CARD}" stroke="{LINE}" stroke-width="1" />',
        # The lamp: one amber dot, because one thing needs a look. This is the
        # product's whole visual thesis in a 4px circle.
        f'<circle cx="{card_x + 34}" cy="{card_y + 30}" r="4" fill="{WATCH}" />',
        f'<g fill="{DIM}">{head_d}</g>',
        f'<rect x="{card_x + 28}" y="{card_y + 50}" width="{card_w - 56}" height="1" fill="{LINE}" />',
        *row_svg,
    ]

    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" width="{W}" height="{H}" '
        f'role="img" aria-label="Spotlight — A Kubernetes dashboard that thinks with you.">'
        f"<title>Spotlight — A Kubernetes dashboard that thinks with you.</title>"
        f"<defs>"
        f'<pattern id="dots" width="32" height="32" patternUnits="userSpaceOnUse">'
        f'<circle cx="16" cy="16" r="0.7" fill="{TEXT}" opacity="0.05" />'
        f"</pattern></defs>"
        f'<rect width="{W}" height="{H}" fill="{INK}" />'
        f'<rect width="{W}" height="{H}" fill="url(#dots)" />'
        + "".join(left)
        + "".join(card)
        + "</svg>\n"
    )


def gen_divider() -> str:
    """A 1px hairline that fades at both ends — for long READMEs."""
    return (
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 2" width="1200" height="2" '
        'role="presentation">'
        "<defs><linearGradient id=\"f\" x1=\"0%\" x2=\"100%\">"
        f'<stop offset="0%" stop-color="{LINE}" stop-opacity="0" />'
        f'<stop offset="50%" stop-color="{LINE}" stop-opacity="1" />'
        f'<stop offset="100%" stop-color="{LINE}" stop-opacity="0" />'
        "</linearGradient></defs>"
        '<rect width="1200" height="2" fill="url(#f)" />'
        "</svg>\n"
    )


ASSETS = {
    "logo-mark.svg": gen_logo_mark,
    "logo-lockup.svg": gen_logo_lockup,
    "banner.svg": gen_banner,
    "divider.svg": gen_divider,
}


def main() -> int:
    check = "--check" in sys.argv
    stale = []
    for name, fn in ASSETS.items():
        path = OUT / name
        new = fn()
        if check:
            old = path.read_text() if path.exists() else ""
            if old != new:
                stale.append(name)
        else:
            path.write_text(new)
            print(f"wrote {path.relative_to(ROOT)} ({len(new)} bytes)")
    if check:
        if stale:
            print("out of date:", ", ".join(stale), file=sys.stderr)
            return 1
        print("brand assets up to date")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
