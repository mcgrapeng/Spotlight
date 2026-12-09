#!/usr/bin/env python3
"""Generate Spotlight's brand SVGs from one shared construction.

Every asset draws the SAME mark the app renders (`LogoMark.vue`): a seven-blade
aperture mid-swirl, focused on one amber point — the thing that needs a look.
Seven blades keep the K8s wheel's count; the swirl is the camera iris that
focuses light onto a single subject.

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
WATCH = "#F5B13D"      # signal-watch   — needs a look (also the mark's focus)
INFO = "#5996F7"       # signal-info    — links / focus

# ── the mark, as the app draws it ────────────────────────────────────────────
# LogoMark.vue: 24×24 viewBox, plate rx=5, heptagon r=7.3 centred on 12,12,
# seven blade seams from each vertex to the next inner point (r=5.1, rotated
# half a step) — the classic aperture swirl — and one amber focal point r=1.8.
MARK_VB = 24.0
MARK_C = 12.0
MARK_R = 7.3
SEAM_R = 5.1


def heptagon(cx: float, cy: float, r: float, rot: float = 0.0) -> list[tuple[float, float]]:
    """Seven vertices, first one straight up — the K8s wheel's orientation."""
    pts = []
    for i in range(7):
        a = -math.pi / 2 + rot + i * 2 * math.pi / 7
        pts.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    return pts


def mark_group(cx: float, cy: float, size: float, *, plate: bool = True,
               plate_fill: str = CARD) -> str:
    """The mark as an SVG <g>, scaled so the 24-unit box becomes `size`.

    A seven-blade aperture mid-swirl, focused on one amber point. The seven
    sides keep the K8s wheel's count; the blade seams are the camera iris that
    focuses light onto a subject; the amber point is the product's visual
    thesis — one thing needs a look. Flat fills only, no gradients.
    """
    s = size / MARK_VB
    pts = heptagon(MARK_C, MARK_C, MARK_R)
    inner = heptagon(MARK_C, MARK_C, SEAM_R, rot=math.pi / 7)
    poly = " ".join(f"{x:.2f},{y:.2f}" for x, y in pts)
    seams = "".join(
        f'<line x1="{p[0]:.2f}" y1="{p[1]:.2f}" '
        f'x2="{inner[(i + 1) % 7][0]:.2f}" y2="{inner[(i + 1) % 7][1]:.2f}" />'
        for i, p in enumerate(pts)
    )
    out = [f'<g transform="translate({cx - size / 2:.2f} {cy - size / 2:.2f}) scale({s:.5f})">']
    if plate:
        out.append(f'<rect width="{MARK_VB:.0f}" height="{MARK_VB:.0f}" rx="5" fill="{plate_fill}" />')
    out.append(
        f'<polygon points="{poly}" fill="none" stroke="{TEXT}" '
        f'stroke-width="1.4" stroke-linejoin="round" />'
    )
    out.append(
        f'<g fill="none" stroke="{TEXT}" stroke-width="1.1" stroke-linecap="round" '
        f'opacity="0.8">{seams}</g>'
    )
    out.append(f'<circle cx="{MARK_C}" cy="{MARK_C}" r="1.8" fill="{WATCH}" />')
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

    Layout: mark + wordmark on the left, the triage verdict on the right, and
    one shaft of light between them — the aperture in the mark focuses the
    banner onto the one row that needs a look. The beam is the brand story,
    not decoration; everything else is flat ink and hairlines.
    """
    W, H = 1280, 360
    pad = 72
    sans = "geist-variable.woff2"
    mono = "geist-mono-variable.woff2"

    # Left column: mark + wordmark + tagline.
    mark = 92
    mark_cx, mark_cy = pad + mark / 2, 136
    word = "Spotlight"
    wsize = 78
    wtrack = -0.035
    tagline = "A Kubernetes dashboard that thinks with you."
    tsize = 25
    word_d = text_path(
        word, font=sans, weight=700, size=wsize,
        x=pad + mark + 30, y=160, tracking=wtrack,
    )
    tagline_d = text_path(tagline, font=sans, weight=400, size=tsize,
                          x=pad, y=252, tracking=0.006)

    left = [
        mark_group(mark_cx, mark_cy, mark, plate=True, plate_fill=CARD),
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
        label_d = text_path(label, font=mono, weight=500, size=12.5, x=card_x + 28, y=y, tracking=0.12)
        value_d = text_path(value, font=mono, weight=600, size=20, x=card_x + 152, y=y + 1)
        row_svg.append(f'<g fill="{DIM}">{label_d}</g><g fill="{colour}">{value_d}</g>')
        if i < len(rows) - 1:
            row_svg.append(
                f'<rect x="{card_x + 28}" y="{y + 17}" width="{card_w - 56}" height="1" fill="{LINE}" />'
            )

    head_d = text_path(
        "NEEDS A LOOK", font=mono, weight=500, size=13,
        x=card_x + 48, y=card_y + 35, tracking=0.12,
    )
    card = [
        f'<rect x="{card_x}" y="{card_y}" width="{card_w}" height="{card_h}" rx="14" '
        f'fill="{CARD}" stroke="{LINE}" stroke-width="1" />',
        # The lamp: one amber dot, because one thing needs a look. This is the
        # product's whole visual thesis in a 4px circle.
        f'<circle cx="{card_x + 34}" cy="{card_y + 30}" r="4" fill="{WATCH}" />',
        f'<g fill="{DIM}">{head_d}</g>',
        f'<rect x="{card_x + 28}" y="{card_y + 50}" width="{card_w - 56}" height="1" fill="{LINE}" />',
        *row_svg,
    ]

    # The beam: one shaft of light from the mark's aperture onto the verdict
    # row — the banner's only glow, carrying the brand story rather than
    # decorating the composition.
    restarts_y = card_y + 62 + 50
    beam = (
        f'<polygon points="{mark_cx + 34:.0f},{mark_cy - 30:.0f} '
        f'{W},{restarts_y - 150:.0f} {W},{restarts_y + 150:.0f} '
        f'{mark_cx + 34:.0f},{mark_cy + 30:.0f}" fill="url(#beam)" />'
        f'<ellipse cx="{card_x + card_w * 0.5:.0f}" cy="{restarts_y:.0f}" '
        f'rx="300" ry="130" fill="url(#glow)" />'
    )

    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" width="{W}" height="{H}" '
        f'role="img" aria-label="Spotlight — A Kubernetes dashboard that thinks with you.">'
        f"<title>Spotlight — A Kubernetes dashboard that thinks with you.</title>"
        f"<defs>"
        f'<pattern id="dots" width="32" height="32" patternUnits="userSpaceOnUse">'
        f'<circle cx="16" cy="16" r="0.6" fill="{TEXT}" opacity="0.04" />'
        f"</pattern>"
        f'<linearGradient id="beam" x1="0" y1="0" x2="1" y2="0">'
        f'<stop offset="0%" stop-color="{TEXT}" stop-opacity="0.10" />'
        f'<stop offset="100%" stop-color="{TEXT}" stop-opacity="0" />'
        f"</linearGradient>"
        f'<radialGradient id="glow" cx="50%" cy="50%" r="50%">'
        f'<stop offset="0%" stop-color="{TEXT}" stop-opacity="0.07" />'
        f'<stop offset="100%" stop-color="{TEXT}" stop-opacity="0" />'
        f"</radialGradient></defs>"
        f'<rect width="{W}" height="{H}" fill="{INK}" />'
        f'<rect width="{W}" height="{H}" fill="url(#dots)" />'
        + beam
        + "".join(left)
        + "".join(card)
        + "</svg>\n"
    )


def gen_favicon() -> str:
    """frontend/public/logo.svg — the browser tab. Same mark, no inner plate."""
    return (
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" width="32" height="32" '
        'role="img" aria-label="Spotlight">'
        f'<rect width="32" height="32" rx="7" fill="{INK}" />'
        f'{mark_group(16, 16, 26, plate=False)}'
        "</svg>\n"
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

# Same construction, one file that lives with the app.
EXTRA = {
    ROOT / "frontend" / "public" / "logo.svg": gen_favicon,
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
    for path, fn in EXTRA.items():
        new = fn()
        if check:
            old = path.read_text() if path.exists() else ""
            if old != new:
                stale.append(str(path.relative_to(ROOT)))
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
