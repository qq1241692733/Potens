"""Potens identity builder.

One geometry source (64x64 grid) renders every brand asset:

  mark      rounded-square tile, ink blue (#14425E)
  glyph     ivory "P": square stem + semicircular bowl, pill counter
  device    ivory square full stop, seated on the P baseline

Palette: ink #14425E / ivory #F4EFE1 / mist #8FA8BC.
No gradient, no glow, no neon — flat ink-on-paper rendering only.

Usage:  python scripts/render_logo.py
Outputs (repo-root relative):
  web/public/logo.svg  logo.png  favicon-16x16.png  favicon-32x32.png  apple-touch-icon.png
  assets/figs/logo/logo.svg  logo.png  logo_black.png  logo_white.png  banner.png
  docs/brand/lockups/lockup-potens.svg  lockup-potens-reverse.svg
"""
from __future__ import annotations

import math
import os

from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

INK = (20, 66, 94)
IVORY = (244, 239, 225)
MIST = (143, 168, 188)
PAPER = (243, 240, 233)

HEX_INK = "#14425E"
HEX_IVORY = "#F4EFE1"
HEX_MIST = "#8FA8BC"
HEX_PAPER = "#F3F0E9"

# ---------------------------------------------------------------- geometry ---
TILE_R = 13.5
STEM_X, STEM_W = 19.0, 7.6
TOP, BASE = 13.0, 51.6
BOWL_R = 10.8
BOWL_CY = TOP + BOWL_R       # 23.8
BOWL_RIGHT = 46.6            # P total width 27.6 vs height 38.6
BOWL_BOTTOM = TOP + 2 * BOWL_R              # 34.6
COUNTER = (STEM_X + STEM_W, 19.4, STEM_X + STEM_W + 13.2, 28.2)  # l, t, r, b
DOT = (49.4, 46.3, 54.4, 51.5)              # l, t, r, b — on the stem baseline

FONT_DISPLAY = r"C:/Windows/Fonts/bahnschrift.ttf"


def glyph_mask(size: int, dot: bool = True, ss: int = 8) -> Image.Image:
    """Antialiased L-mask of the ivory glyph (counter punched out)."""
    S = size * ss
    k = S / 64.0
    m = Image.new("L", (S, S), 0)
    d = ImageDraw.Draw(m)
    d.rounded_rectangle(
        [STEM_X * k, TOP * k, (STEM_X + STEM_W) * k, BASE * k], radius=1.1 * k, fill=255
    )
    d.ellipse(
        [(BOWL_RIGHT - 2 * BOWL_R) * k, (BOWL_CY - BOWL_R) * k,
         BOWL_RIGHT * k, (BOWL_CY + BOWL_R) * k],
        fill=255,
    )
    d.rectangle(
        [STEM_X * k, TOP * k, (BOWL_RIGHT - BOWL_R) * k, BOWL_BOTTOM * k],
        fill=255,
    )
    d.rounded_rectangle([c * k for c in COUNTER], radius=4.4 * k, fill=0)
    if dot:
        d.rectangle([DOT[0] * k, DOT[1] * k, DOT[2] * k, DOT[3] * k], fill=255)
    return m.resize((size, size), Image.LANCZOS)


def tile_mask(size: int, ss: int = 8) -> Image.Image:
    S = size * ss
    k = S / 64.0
    m = Image.new("L", (S, S), 0)
    ImageDraw.Draw(m).rounded_rectangle([0, 0, S - 1, S - 1], radius=TILE_R * k, fill=255)
    return m.resize((size, size), Image.LANCZOS)


def render_mark(size: int, *, tile: bool = True, ink=IVORY, paper=INK,
                dot: bool = True, frame: bool = True) -> Image.Image:
    ss = 8 if size <= 256 else 4
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    if tile:
        img.paste(Image.new("RGBA", (size, size), paper + (255,)), (0, 0), tile_mask(size, ss))
    glyph = Image.new("RGBA", (size, size), ink + (255,))
    img.paste(glyph, (0, 0), glyph_mask(size, dot=dot, ss=ss))
    if tile and frame and size >= 48:
        d = ImageDraw.Draw(img)
        k = size / 64.0
        w = max(1, round(0.75 * k))
        d.rounded_rectangle(
            [3.6 * k, 3.6 * k, size - 1 - 3.6 * k, size - 1 - 3.6 * k],
            radius=10.4 * k, outline=(244, 239, 225, 26), width=w,
        )
    return img


def grain(img: Image.Image, amount: int = 7) -> Image.Image:
    """Fine paper grain, confined to opaque pixels."""
    import numpy as np

    a = np.array(img).astype(np.int16)
    h, w = a.shape[:2]
    rng = np.random.default_rng(7)
    noise = rng.normal(0, amount, (h, w, 1)).repeat(3, axis=2)
    rgb = np.clip(a[..., :3] + noise, 0, 255)
    return Image.fromarray(np.dstack([rgb, a[..., 3]]).astype("uint8"), "RGBA")


# --------------------------------------------------------------------- svg ---
def _pill_path(x0, y0, x1, y1) -> str:
    r = (y1 - y0) / 2
    cy = (y0 + y1) / 2
    return (
        f"M{x0:.2f},{cy:.2f}A{r:.2f},{r:.2f} 0 0 1 {x0 + r:.2f},{y0:.2f}"
        f"H{x1 - r:.2f}A{r:.2f},{r:.2f} 0 0 1 {x1 - r:.2f},{y1:.2f}"
        f"H{x0 + r:.2f}A{r:.2f},{r:.2f} 0 0 1 {x0:.2f},{cy:.2f}Z"
    )


def glyph_path() -> str:
    """Outer P contour + counter hole (drawn with evenodd)."""
    sx = STEM_X
    sr = STEM_X + STEM_W
    return (
        f"M{sx:.2f},{TOP + 1.1:.2f}"
        f"A1.1,1.1 0 0 1 {sx + 1.1:.2f},{TOP:.2f}"
        f"H{BOWL_RIGHT - BOWL_R:.2f}"
        f"A{BOWL_R:.2f},{BOWL_R:.2f} 0 0 1 {BOWL_RIGHT - BOWL_R:.2f},{BOWL_BOTTOM:.2f}"
        f"H{sr:.2f}"
        f"V{BASE - 1.1:.2f}"
        f"A1.1,1.1 0 0 1 {sr - 1.1:.2f},{BASE:.2f}"
        f"H{sx + 1.1:.2f}"
        f"A1.1,1.1 0 0 1 {sx:.2f},{BASE - 1.1:.2f}Z"
        + _pill_path(*COUNTER)
    )


def svg_mark(*, frame: bool = True, tile: bool = True, size: int = 64) -> str:
    tile_el = (
        f'  <rect width="64" height="64" rx="{TILE_R}" fill="{HEX_INK}"/>\n'
        if tile else ""
    )
    frame_el = (
        f'  <rect x="3.6" y="3.6" width="56.8" height="56.8" rx="10.4" '
        f'fill="none" stroke="{HEX_IVORY}" stroke-opacity="0.10" stroke-width="0.75"/>\n'
        if (frame and tile) else ""
    )
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="{size}" '
        f'height="{size}" role="img" aria-label="Potens">\n'
        f"{tile_el}{frame_el}"
        f'  <path fill="{HEX_IVORY}" fill-rule="evenodd" d="{glyph_path()}"/>\n'
        f'  <rect x="{DOT[0]}" y="{DOT[1]}" width="{DOT[2] - DOT[0]:.1f}" '
        f'height="{DOT[3] - DOT[1]:.1f}" rx="0.9" fill="{HEX_IVORY}"/>\n'
        f"</svg>\n"
    )


# ---------------------------------------------------------------- wordmark ---
def wordmark_paths(text: str = "potens", size: float = 34.0, weight: int = 340,
                   tracking_em: float = 0.012) -> tuple[str, float]:
    """Outline `text` as SVG path data; returns (d, advance width)."""
    from fontTools.pens.svgPathPen import SVGPathPen
    from fontTools.pens.transformPen import TransformPen
    from fontTools.ttLib import TTFont
    from fontTools.varLib import instancer

    f = TTFont(FONT_DISPLAY)
    f = instancer.instantiateVariableFont(f, {"wght": weight, "wdth": 100})
    gs = f.getGlyphSet()
    cmap = f.getBestCmap()
    hmtx = f["hmtx"]
    upem = f["head"].unitsPerEm
    s = size / upem
    track = tracking_em * upem
    x = 0.0
    parts = []
    for i, ch in enumerate(text):
        gname = cmap[ord(ch)]
        pen = SVGPathPen(gs, ntos=lambda v: f"{v:.2f}")
        gs[gname].draw(TransformPen(pen, (s, 0, 0, -s, x, 0)))
        parts.append(pen.getCommands())
        x += hmtx[gname][0] * s
        if i != len(text) - 1:
            x += track * s
    return " ".join(p for p in parts if p), x


def svg_lockup(*, reverse: bool = False, mark_size: int = 64,
               word_size: float = 34.0) -> str:
    d, wm_w = wordmark_paths(size=word_size)
    gap = 16.0
    x_text = mark_size + gap
    baseline = mark_size / 2 + 0.273 * word_size   # optical centre of the x-height
    width = math.ceil(x_text + wm_w + 1)
    ink = HEX_IVORY if reverse else HEX_INK
    if reverse:
        body = (
            f'  <path fill="{HEX_IVORY}" fill-rule="evenodd" d="{glyph_path()}"/>\n'
            f'  <rect x="{DOT[0]}" y="{DOT[1]}" width="{DOT[2] - DOT[0]:.1f}" '
            f'height="{DOT[3] - DOT[1]:.1f}" rx="0.9" fill="{HEX_IVORY}"/>\n'
            f'  <g transform="translate({x_text:.2f},{baseline:.2f})">'
            f'<path fill="{ink}" d="{d}"/></g>\n'
        )
        return (
            f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width} {mark_size}" '
            f'width="{width}" height="{mark_size}" role="img" aria-label="Potens">\n{body}</svg>\n'
        )
    inner = svg_mark(frame=True).split(">", 1)[1].rsplit("</svg>", 1)[0]
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width} {mark_size}" '
        f'width="{width}" height="{mark_size}" role="img" aria-label="Potens">\n'
        f"{inner}"
        f'  <g transform="translate({x_text:.2f},{baseline:.2f})">'
        f'<path fill="{ink}" d="{d}"/></g>\n'
        f"</svg>\n"
    )


# --------------------------------------------------------------- alternates ---
# The "verified seal" mark — a stamped disc with a carved check — kept as a
# production-ready alternate in two inks: house pine and trust navy. It is not
# the default UI mark (that stays the P. tile); it ships for decks, stamps and
# partner material where a literal "verified" reading beats an abstract letter.
NAVY = (22, 41, 74)
HEX_NAVY = "#16294A"

SEAL_R = 20.0
SEAL_CHECK_PTS = [(24.0, 31.4), (30.2, 37.6), (41.6, 26.2)]
SEAL_CHECK = "M" + " L".join(f"{x} {y}" for x, y in SEAL_CHECK_PTS)
SEAL_CHECK_W = 6.6


def svg_seal(tile_hex: str = HEX_INK, size: int = 64) -> str:
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="{size}" '
        f'height="{size}" role="img" aria-label="Potens">\n'
        f'  <rect width="64" height="64" rx="{TILE_R}" fill="{tile_hex}"/>\n'
        f'  <rect x="3.6" y="3.6" width="56.8" height="56.8" rx="10.4" fill="none" '
        f'stroke="{HEX_IVORY}" stroke-opacity="0.10" stroke-width="0.75"/>\n'
        f'  <circle cx="32" cy="32" r="{SEAL_R}" fill="{HEX_IVORY}"/>\n'
        f'  <path d="{SEAL_CHECK}" fill="none" stroke="{tile_hex}" '
        f'stroke-width="{SEAL_CHECK_W}" stroke-linecap="square" stroke-linejoin="miter"/>\n'
        f"</svg>\n"
    )


def seal_mask(size: int, ss: int = 8) -> Image.Image:
    """L-mask of the stamped disc with the check carved out of it."""
    S = size * ss
    k = S / 64.0
    m = Image.new("L", (S, S), 0)
    d = ImageDraw.Draw(m)
    d.ellipse(
        [(32 - SEAL_R) * k, (32 - SEAL_R) * k, (32 + SEAL_R) * k, (32 + SEAL_R) * k],
        fill=255,
    )
    d.line(
        [(x * k, y * k) for x, y in SEAL_CHECK_PTS],
        fill=0,
        width=int(round(SEAL_CHECK_W * k)),
        joint="curve",
    )
    return m.resize((size, size), Image.LANCZOS)


def render_seal(size: int, ink=INK) -> Image.Image:
    ss = 8 if size <= 256 else 4
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    img.paste(Image.new("RGBA", (size, size), ink + (255,)), (0, 0), tile_mask(size, ss))
    img.paste(Image.new("RGBA", (size, size), IVORY + (255,)), (0, 0), seal_mask(size, ss))
    if size >= 48:
        k = size / 64.0
        ImageDraw.Draw(img).rounded_rectangle(
            [3.6 * k, 3.6 * k, size - 1 - 3.6 * k, size - 1 - 3.6 * k],
            radius=10.4 * k,
            outline=IVORY + (26,),
            width=max(1, round(0.75 * k)),
        )
    return img


def svg_seal_lockup(*, reverse: bool = False, ink_hex: str = HEX_INK,
                    word_size: float = 34.0) -> str:
    d, wm_w = wordmark_paths(size=word_size)
    mark_size = 64
    gap = 16.0
    x_text = mark_size + gap
    baseline = mark_size / 2 + 0.273 * word_size
    width = math.ceil(x_text + wm_w + 1)
    word_ink = HEX_IVORY if reverse else ink_hex
    body = svg_seal(ink_hex).split(">", 1)[1].rsplit("</svg>", 1)[0]
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width} {mark_size}" '
        f'width="{width}" height="{mark_size}" role="img" aria-label="Potens">\n'
        f"{body}"
        f'  <g transform="translate({x_text:.2f},{baseline:.2f})">'
        f'<path fill="{word_ink}" d="{d}"/></g>\n'
        f"</svg>\n"
    )


# ------------------------------------------------------------------ writing ---
def write(path: str, text: str) -> None:
    full = os.path.join(ROOT, path)
    os.makedirs(os.path.dirname(full), exist_ok=True)
    with open(full, "w", encoding="utf-8", newline="\n") as fh:
        fh.write(text)
    print("svg ", path)


def save(img: Image.Image, path: str) -> None:
    full = os.path.join(ROOT, path)
    os.makedirs(os.path.dirname(full), exist_ok=True)
    img.save(full)
    print("png ", path)


def render_wordmark_png(text: str, size: int, color, weight: int = 340) -> Image.Image:
    fnt = ImageFont.truetype(FONT_DISPLAY, size)
    try:
        fnt.set_variation_by_axes([float(weight), 100.0])
    except Exception:
        pass
    probe = ImageDraw.Draw(Image.new("RGBA", (10, 10))).textbbox((0, 0), text, font=fnt)
    img = Image.new("RGBA", (probe[2] - probe[0] + 8, probe[3] - probe[1] + 8), (0, 0, 0, 0))
    ImageDraw.Draw(img).text((4 - probe[0], 4 - probe[1]), text, font=fnt, fill=color + (255,))
    return img


def main() -> None:
    # --- UI mark -------------------------------------------------------------
    write("web/public/logo.svg", svg_mark(frame=True))
    save(render_mark(512), "web/public/logo.png")
    # 16/32 px: drop the hairline frame and the full stop, they read as noise
    save(render_mark(16, frame=False, dot=False), "web/public/favicon-16x16.png")
    save(render_mark(32, frame=False, dot=False), "web/public/favicon-32x32.png")
    save(render_mark(180, frame=True), "web/public/apple-touch-icon.png")

    # --- docs / figures ------------------------------------------------------
    write("assets/figs/logo/logo.svg", svg_mark(frame=True))
    save(render_mark(512), "assets/figs/logo/logo.png")
    save(render_mark(512, tile=False, ink=INK, dot=False), "assets/figs/logo/logo_black.png")
    save(render_mark(512, tile=False, ink=IVORY, dot=False), "assets/figs/logo/logo_white.png")

    # display banner: lockup on paper, light grain for print feel
    banner = Image.new("RGBA", (1280, 320), PAPER + (255,))
    m = render_mark(150, frame=True)
    banner.paste(m, (96, 85), m)
    wm = render_wordmark_png("potens", 132, INK, weight=340)
    banner.paste(wm, (96 + 150 + 34, 160 - wm.height // 2), wm)
    save(grain(banner, 5), "assets/figs/logo/banner.png")

    # --- lockups -------------------------------------------------------------
    write("docs/brand/lockups/lockup-potens.svg", svg_lockup())
    write("docs/brand/lockups/lockup-potens-reverse.svg", svg_lockup(reverse=True))

    # --- alternates: verified-seal mark (ink / trust navy) ------------------
    for name, ink_hex, ink_rgb in (
        ("ink", HEX_INK, INK),
        ("navy", HEX_NAVY, NAVY),
    ):
        write(f"docs/brand/alternates/mark-seal-{name}.svg", svg_seal(ink_hex))
        save(render_seal(512, ink_rgb), f"docs/brand/alternates/mark-seal-{name}.png")
        write(f"docs/brand/alternates/lockup-seal-{name}.svg",
              svg_seal_lockup(ink_hex=ink_hex))
    write("docs/brand/alternates/lockup-seal-navy-reverse.svg",
          svg_seal_lockup(reverse=True, ink_hex=HEX_NAVY))

    # --- multi-size .ico -----------------------------------------------------
    # App Router auto-serves app/favicon.ico and browsers probe /favicon.ico
    # first, so a stale file here silently overrides every PNG above.
    ico = render_mark(256, frame=False, dot=False)
    ico_path = os.path.join(ROOT, "web/app/favicon.ico")
    ico.save(ico_path, format="ICO", sizes=[(16, 16), (32, 32), (48, 48)])
    print("ico  web/app/favicon.ico")


if __name__ == "__main__":
    main()
