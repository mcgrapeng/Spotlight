#!/usr/bin/env python3
"""Generate Culprit's brand SVGs from one shared construction.

Every asset draws the SAME mark the app renders (`LogoMark.vue`): three lines
of a redacted case file — the noise is blacked out, one line is left standing
in vermillion: the one that names the culprit. Printed matter, not screen
light: flat fills, no gradients, no glow.

Text is drawn as paths via the self-hosted Geist variable font, so the SVGs
render identically everywhere — GitHub sanitises repo-served SVG and will not
load an external font, so a `font-family` stack would silently fall back to
whatever the viewer's machine has.

    python3 scripts/gen-brand-assets.py            # writes assets/*.svg
    python3 scripts/gen-brand-assets.py --check    # exits 1 if out of date

Needs `fonttools` + `brotli` (pip install fonttools brotli).
"""
from __future__ import annotations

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

# The brand palette — brand surfaces only (mark, lockup, banner). A dossier:
# ink, paper, one vermillion mark. Three colours, flat; the vermillion only
# ever marks the culprit. The app UI keeps DESIGN.md's signal colours.
DOSSIER_INK = "#17171B"    # the case file's ground
DOSSIER_PAPER = "#F4F1EA"  # the paper — text and redacted lines
DOSSIER_RED = "#E5482C"    # the one line kept — the only accent

# ── the mark, as the app draws it ────────────────────────────────────────────
# LogoMark.vue: 24×24 viewBox, plate rx=5. Three redaction lines (h=2.7,
# rx=0.8): two blacked out at 35% paper (x=4.4, w=10.2 / w=7.6) and one kept
# in vermillion (x=3, w=18) — the line that names the culprit, breaking out
# of the block on both sides.
MARK_VB = 24.0


def mark_group(cx: float, cy: float, size: float, *, plate: bool = True,
               plate_fill: str = CARD) -> str:
    """The mark as an SVG <g>, scaled so the 24-unit box becomes `size`.

    Three lines of a redacted case file: the noise blacked out, one line left
    standing in vermillion — the one that names the culprit. Flat fills only;
    the kept line breaks out of the block on both sides, because the culprit
    is the line that will not be silenced.
    """
    s = size / MARK_VB
    out = [f'<g transform="translate({cx - size / 2:.2f} {cy - size / 2:.2f}) scale({s:.5f})">']
    if plate:
        # The plate needs an edge: without one it disappears into any dark
        # surface (the app header taught us that).
        out.append(
            f'<rect width="{MARK_VB:.0f}" height="{MARK_VB:.0f}" rx="5" fill="{plate_fill}" '
            f'stroke="{DOSSIER_PAPER}" stroke-opacity="0.22" stroke-width="0.8" />'
        )
    out.append(f'<rect x="4.4" y="6.4" width="10.2" height="2.7" rx="0.8" fill="{DOSSIER_PAPER}" opacity="0.55" />')
    out.append(f'<rect x="3" y="10.65" width="18" height="2.7" rx="0.8" fill="{DOSSIER_RED}" />')
    out.append(f'<rect x="4.4" y="14.9" width="7.6" height="2.7" rx="0.8" fill="{DOSSIER_PAPER}" opacity="0.55" />')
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
        'role="img" aria-label="Culprit">'
        f'<rect width="128" height="128" rx="28" fill="{INK}" '
        f'stroke="{DOSSIER_PAPER}" stroke-opacity="0.22" stroke-width="3" />'
        f'{mark_group(64, 64, 96, plate=False)}'
        "</svg>\n"
    )


def gen_logo_lockup() -> str:
    """Mark + wordmark, for places that want the name next to the symbol."""
    h = 120
    mark = 72
    pad = 24
    word = "Culprit"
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
        f'width="{width:.0f}" height="{h}" role="img" aria-label="Culprit">'
        f'<rect width="{width:.0f}" height="{h}" fill="{INK}" />'
        f'{mark_group(pad + mark / 2, h / 2, mark, plate=False)}'
        f'<g fill="{TEXT}">{word_d}</g>'
        "</svg>\n"
    )


def gen_banner() -> str:
    """The README hero. A night-shift case file: ink, paper, one red line.

    Editorial, printed-matter discipline — flat fills, hairlines, a rubber
    stamp. No gradients, no glow, no beam: the mark's redaction motif carries
    the story at every size. Left: the mark, the name, the claim. Right: the
    triage verdict as a stamped case card.
    """
    W, H = 1280, 360
    pad = 72
    sans = "geist-variable.woff2"
    mono = "geist-mono-variable.woff2"
    PAPER = DOSSIER_PAPER
    RED = DOSSIER_RED

    # Top rail: kicker + hairline — the frame of a printed page.
    eyebrow = "KUBERNETES DIAGNOSTICS"
    eyebrow_d = text_path(eyebrow, font=mono, weight=500, size=12,
                          x=pad, y=64, tracking=0.28)
    rail = (
        f'<g fill="{PAPER}" opacity="0.55">{eyebrow_d}</g>'
        f'<rect x="{pad}" y="82" width="{W - 2 * pad}" height="1" fill="{PAPER}" opacity="0.14" />'
    )

    # Left block: the mark (three redaction lines), the name, the claim.
    mark = 120
    mark_cx, mark_cy = pad + mark / 2, 138
    word = "Culprit"
    word_d = text_path(word, font=sans, weight=700, size=88,
                       x=pad, y=266, tracking=-0.035)
    tagline = "A Kubernetes dashboard that names the culprit."
    tagline_d = text_path(tagline, font=sans, weight=400, size=24,
                          x=pad, y=314, tracking=0.006)
    left = [
        mark_group(mark_cx, mark_cy, mark, plate=False),
        f'<g fill="{PAPER}">{word_d}</g>',
        f'<g fill="{PAPER}" opacity="0.62">{tagline_d}</g>',
    ]

    # Right block: the case card — flat panel, hairlines, mono figures.
    card_w, card_h = 470, 236
    card_x = W - pad - card_w
    card_y = 62

    head_d = text_path("CASE FILE", font=mono, weight=500, size=12,
                       x=card_x + 28, y=card_y + 42, tracking=0.22)
    rows = [
        ("POD", "loki-write-0", PAPER),
        ("RESTARTS", "21,320", RED),
        ("REASON", "OOMKilled \u00b7 exit 137", PAPER),
    ]
    row_y = card_y + 86
    row_gap = 52
    row_svg = []
    for i, (label, value, colour) in enumerate(rows):
        y = row_y + i * row_gap
        label_d = text_path(label, font=mono, weight=500, size=12.5,
                            x=card_x + 28, y=y, tracking=0.12)
        value_d = text_path(value, font=mono, weight=600, size=20,
                            x=card_x + 152, y=y + 1)
        row_svg.append(
            f'<g fill="{PAPER}" opacity="0.5">{label_d}</g>'
            f'<g fill="{colour}">{value_d}</g>'
        )
        if i < len(rows) - 1:
            row_svg.append(
                f'<rect x="{card_x + 28}" y="{y + 18}" width="{card_w - 56}" height="1" '
                f'fill="{PAPER}" opacity="0.12" />'
            )

    # The stamp: rubber-stamped across the card's top-right corner, the way a
    # verdict lands on a case file.
    stamp_w, stamp_h = 176, 40
    stamp_cx, stamp_cy = card_x + card_w - 88, card_y + 12
    stamp_text_d = text_path("NEEDS A LOOK", font=mono, weight=600, size=14,
                             x=stamp_cx - 66, y=stamp_cy + 5, tracking=0.14)
    stamp = (
        f'<g transform="rotate(-3 {stamp_cx} {stamp_cy})">'
        f'<rect x="{stamp_cx - stamp_w / 2}" y="{stamp_cy - stamp_h / 2}" '
        f'width="{stamp_w}" height="{stamp_h}" rx="5" fill="{DOSSIER_INK}" '
        f'stroke="{RED}" stroke-width="2.2" />'
        f'<g fill="{RED}">{stamp_text_d}</g></g>'
    )

    card = [
        f'<rect x="{card_x}" y="{card_y}" width="{card_w}" height="{card_h}" rx="10" '
        f'fill="#202027" stroke="#3A3A42" stroke-width="1" />',
        f'<g fill="{PAPER}" opacity="0.45">{head_d}</g>',
        f'<rect x="{card_x + 28}" y="{card_y + 58}" width="{card_w - 56}" height="1" '
        f'fill="{PAPER}" opacity="0.12" />',
        *row_svg,
        stamp,
    ]

    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" width="{W}" height="{H}" '
        f'role="img" aria-label="Culprit \u2014 A Kubernetes dashboard that names the culprit.">'
        f"<title>Culprit \u2014 A Kubernetes dashboard that names the culprit.</title>"
        f'<rect width="{W}" height="{H}" fill="{DOSSIER_INK}" />'
        + rail
        + "".join(left)
        + "".join(card)
        + "</svg>\n"
    )


def gen_favicon() -> str:
    """frontend/public/logo.svg — the browser tab. Same mark, one tile with an
    edge so the shape survives light tab strips."""
    return (
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" width="32" height="32" '
        'role="img" aria-label="Culprit">'
        f'<rect width="32" height="32" rx="7" fill="{INK}" '
        f'stroke="{DOSSIER_PAPER}" stroke-opacity="0.22" stroke-width="1" />'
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
