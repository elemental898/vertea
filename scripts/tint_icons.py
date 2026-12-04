#!/usr/bin/env python3
"""Purple-tint WeekToDo icons: hue-shift saturated pixels +60 degrees.

Keeps whites/grays (unsaturated) untouched; monochrome tray icons excluded.
Usage: python3 scripts/tint_icons.py
"""
import colorsys
import sys
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
SHIFT = 60 / 360.0  # +60 degrees: navy->purple, light blue->violet
SAT_MIN = 0.12  # below this a pixel is treated as gray/white and left alone

# Colored public assets to tint in place (PNG, .ico regenerated from master)
PUBLIC_PNG = [
    "public/icon.png",
    "public/apple-touch-icon.png",
    "public/WeekToDo-icon-128.png",
    "public/fav_icons/favicon-16x16.png",
    "public/fav_icons/favicon-32x32.png",
    "public/fav_icons/android-chrome-192x192.png",
    "public/fav_icons/android-chrome-512x512.png",
    "public/fav_icons/mstile-70x70.png",
    "public/fav_icons/mstile-144x144.png",
    "public/fav_icons/mstile-150x150.png",
    "public/fav_icons/mstile-310x150.png",
    "public/fav_icons/mstile-310x310.png",
]
PUBLIC_ICO = ["public/favicon.ico"]


def tint_pixel(r, g, b, a):
    h, s, v = colorsys.rgb_to_hsv(r / 255, g / 255, b / 255)
    if s < SAT_MIN:
        return (r, g, b, a)
    h = (h + SHIFT) % 1.0
    nr, ng, nb = colorsys.hsv_to_rgb(h, s, v)
    return (round(nr * 255), round(ng * 255), round(nb * 255), a)


def tint_image(im):
    out = Image.new("RGBA", im.size)
    out.putdata([tint_pixel(*p) for p in im.getdata()])
    return out


def save_png(im: Image.Image, dst: Path):
    dst.parent.mkdir(parents=True, exist_ok=True)
    im.save(dst)
    print(f"tinted png  {dst}")


def save_ico(im: Image.Image, dst: Path):
    dst.parent.mkdir(parents=True, exist_ok=True)
    im.save(dst, sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
    print(f"tinted ico  {dst}")


def save_icns(im: Image.Image, dst: Path):
    sizes = [(32, 32), (64, 64), (128, 128), (256, 256), (512, 512)]
    imgs = [im] + [im.resize(s, Image.LANCZOS) for s in sizes[1:]]
    dst.parent.mkdir(parents=True, exist_ok=True)
    imgs[0].save(dst, format="ICNS", append_images=imgs[1:])
    print(f"tinted icns {dst}")


def main():
    master_src = ROOT / "build/icons/icon.png"
    if not master_src.exists():
        sys.exit(f"missing master icon {master_src}")
    master = tint_image(Image.open(master_src).convert("RGBA"))

    # electron-builder icon locations
    save_png(master, ROOT / "build/icons/icon.png")
    save_ico(master, ROOT / "build/icons/icon.ico")
    save_icns(master, ROOT / "build/icons/icon.icns")
    save_ico(master, ROOT / "build/icon.ico")
    save_icns(master, ROOT / "build/icon.icns")
    save_png(master, ROOT / "build/icon.png")
    save_ico(master, ROOT / "build/icon/icon.ico")
    save_icns(master, ROOT / "build/icon/icon.icns")
    save_png(master, ROOT / "build/icon/icon.png")

    for rel in PUBLIC_ICO:
        save_ico(master, ROOT / rel)
    for rel in PUBLIC_PNG:
        p = ROOT / rel
        if not p.exists():
            print(f"skip missing {p}")
            continue
        save_png(tint_image(Image.open(p).convert("RGBA")), p)


if __name__ == "__main__":
    main()
