#!/usr/bin/env python3
"""Generate every Vertea icon/logo from the brand sources in build/brand.

Sources:
  build/brand/vertea.ico          desktop/app icon (256x256)
  build/brand/vertea_logo.jpg     high-resolution logo artwork (2048x2048)
  build/brand/vertea_tiny_black.ico  monochrome mark for light panels
  build/brand/vertea_tiny_white.ico  monochrome mark for dark panels

Usage: python3 scripts/generate_brand_assets.py
"""
import base64
import io
import struct
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
BRAND = ROOT / "build" / "brand"

ICO_MASTER = Image.open(BRAND / "vertea.ico").convert("RGBA")
LOGO_MASTER = Image.open(BRAND / "vertea_logo.jpg").convert("RGB")
TINY_BLACK = Image.open(BRAND / "vertea_tiny_black.ico").convert("RGBA")
TINY_WHITE = Image.open(BRAND / "vertea_tiny_white.ico").convert("RGBA")


def icon(size):
    """App icon at `size`, keeping the rounded ICO silhouette."""
    if size <= ICO_MASTER.width:
        return ICO_MASTER.resize((size, size), Image.LANCZOS)
    art = LOGO_MASTER.resize((size, size), Image.LANCZOS).convert("RGBA")
    art.putalpha(ICO_MASTER.getchannel("A").resize((size, size), Image.LANCZOS))
    return art


def mark(size, white=False):
    """Only the emblem: white background, outer frame and faint edges removed."""
    src = ICO_MASTER.resize((size, size), Image.LANCZOS)
    out = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    src_px, out_px = src.load(), out.load()
    margin = max(1, round(size * 3 / 256))
    for y in range(size):
        for x in range(size):
            if x < margin or y < margin or x >= size - margin or y >= size - margin:
                continue
            r, g, b, a = src_px[x, y]
            alpha = a * (255 - min(r, g, b)) // 255
            if alpha < 8:
                continue
            out_px[x, y] = (255, 255, 255, alpha) if white else (r, g, b, alpha)
    return out


def tiny(img, size):
    return img.resize((size, size), Image.LANCZOS)


def save_png(img, relpath):
    path = ROOT / relpath
    path.parent.mkdir(parents=True, exist_ok=True)
    img.save(path, "PNG", optimize=True)


def save_ico(img, relpath, sizes):
    path = ROOT / relpath
    path.parent.mkdir(parents=True, exist_ok=True)
    img.save(path, "ICO", sizes=[(s, s) for s in sizes])


def png_bytes(img):
    buf = io.BytesIO()
    img.save(buf, "PNG", optimize=True)
    return buf.getvalue()


def save_icns(relpath):
    # PNG-backed ICNS element types (type -> pixel size).
    elements = {
        b"icp4": 16,
        b"icp5": 32,
        b"icp6": 64,
        b"ic07": 128,
        b"ic08": 256,
        b"ic09": 512,
        b"ic10": 1024,
        b"ic11": 32,
        b"ic12": 64,
        b"ic13": 256,
        b"ic14": 512,
    }
    body = b""
    for kind, size in elements.items():
        data = png_bytes(icon(size))
        body += kind + struct.pack(">I", len(data) + 8) + data
    (ROOT / relpath).write_bytes(b"icns" + struct.pack(">I", len(body) + 8) + body)


def save_safari_pinned_tab():
    png = base64.b64encode(png_bytes(tiny(TINY_WHITE, 64))).decode()
    svg = (
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64">'
        f'<image width="64" height="64" href="data:image/png;base64,{png}"/>'
        "</svg>\n"
    )
    (ROOT / "public" / "fav_icons" / "safari-pinned-tab.svg").write_text(svg)


def main():
    ico_sizes = [16, 24, 32, 48, 64, 128, 256]

    # electron-builder icons
    save_ico(ICO_MASTER, "build/icon.ico", ico_sizes)
    save_png(icon(512), "build/icon.png")
    save_icns("build/icon.icns")

    # favicons / PWA
    save_ico(ICO_MASTER, "public/favicon.ico", ico_sizes)
    save_png(icon(512), "public/icon.png")
    save_png(icon(180), "public/apple-touch-icon.png")
    save_png(icon(16), "public/fav_icons/favicon-16x16.png")
    save_png(icon(32), "public/fav_icons/favicon-32x32.png")
    save_png(icon(70), "public/fav_icons/mstile-70x70.png")
    save_png(icon(144), "public/fav_icons/mstile-144x144.png")
    save_png(icon(150), "public/fav_icons/mstile-150x150.png")
    save_png(icon(310), "public/fav_icons/mstile-310x310.png")
    save_png(icon(192), "public/fav_icons/android-chrome-192x192.png")
    save_png(icon(512), "public/fav_icons/android-chrome-512x512.png")
    wide = Image.new("RGBA", (310, 150), (0, 0, 0, 0))
    wide.paste(icon(150), (80, 0))
    save_png(wide, "public/fav_icons/mstile-310x150.png")
    save_safari_pinned_tab()

    # in-app logos: colour version and a white version for the dark theme
    save_png(mark(256), "public/img/logo-color.png")
    save_png(mark(256, white=True), "public/img/logo-white.png")
    save_ico(mark(256), "public/img/logo-color.ico", ico_sizes)
    save_ico(mark(256, white=True), "public/img/logo-white.ico", ico_sizes)

    # reusable branded assets
    save_png(icon(128), "public/Vertea-icon-128.png")
    save_png(mark(128, white=True), "public/Vertea-icon-white-128.png")
    save_png(icon(512), "public/Vertea-logo-512x512.png")
    save_png(mark(128, white=True), "src/assets/img/Vertea-icon-white-128.png")

    # tray icons: white mark for dark panels, black mark for light panels
    for prefix, glyph in (("", TINY_WHITE), ("Dark", TINY_BLACK)):
        glyph.save(ROOT / f"public/trayIcon{prefix}.ico", "ICO", sizes=[(64, 64)])
        for scale, size in (("", 16), ("@2x", 32), ("@3x", 48)):
            save_png(tiny(glyph, size), f"public/trayIcon{prefix}{scale}.png")


if __name__ == "__main__":
    main()
