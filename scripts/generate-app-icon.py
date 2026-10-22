"""Render the shared MediaBuds launcher icon for all three platforms.

Requires Pillow. Run from the repository root with:
    python scripts/generate-app-icon.py
"""

from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter


ROOT = Path(__file__).resolve().parents[1]
SIZE = 512
SCALE = 4
CANVAS = SIZE * SCALE


def box(*coordinates):
    return tuple(round(value * SCALE) for value in coordinates)


def gradient(top, bottom):
    image = Image.new("RGBA", (CANVAS, CANVAS))
    pixels = image.load()
    for y in range(CANVAS):
        for x in range(CANVAS):
            t = min(1, max(0, (x * 0.42 + y * 0.58) / (CANVAS - 1)))
            pixels[x, y] = tuple(round(a + (b - a) * t) for a, b in zip(top, bottom)) + (255,)
    return image


def rounded_mask(bounds, radius):
    mask = Image.new("L", (CANVAS, CANVAS))
    ImageDraw.Draw(mask).rounded_rectangle(box(*bounds), radius=radius * SCALE, fill=255)
    return mask


def main():
    # A quiet dark surround keeps the mint mark legible on light and dark launchers.
    icon = Image.new("RGBA", (CANVAS, CANVAS), (16, 25, 30, 255))

    shadow_mask = rounded_mask((36, 42, 476, 482), 119)
    shadow = Image.new("RGBA", (CANVAS, CANVAS), (0, 0, 0, 0))
    shadow.paste((0, 0, 0, 80), (0, 0, CANVAS, CANVAS), shadow_mask)
    icon.alpha_composite(shadow.filter(ImageFilter.GaussianBlur(19 * SCALE)))

    tile = gradient((153, 247, 222), (57, 190, 173))
    tile_mask = rounded_mask((36, 30, 476, 470), 119)
    icon.paste(tile, (0, 0), tile_mask)

    highlights = Image.new("RGBA", (CANVAS, CANVAS), (0, 0, 0, 0))
    draw = ImageDraw.Draw(highlights)
    draw.rounded_rectangle(box(52, 46, 460, 454), radius=107 * SCALE, outline=(255, 255, 255, 58), width=2 * SCALE)
    icon.alpha_composite(highlights)

    # A dark player disc and one strong play glyph remain clear at launcher size.
    disc_shadow = Image.new("RGBA", (CANVAS, CANVAS), (0, 0, 0, 0))
    ImageDraw.Draw(disc_shadow).ellipse(box(101, 110, 419, 428), fill=(8, 39, 38, 75))
    icon.alpha_composite(disc_shadow.filter(ImageFilter.GaussianBlur(12 * SCALE)))

    disc = Image.new("RGBA", (CANVAS, CANVAS), (0, 0, 0, 0))
    draw = ImageDraw.Draw(disc)
    draw.ellipse(box(100, 94, 412, 406), fill=(19, 58, 56, 255))
    draw.ellipse(box(110, 104, 402, 396), outline=(175, 255, 235, 55), width=2 * SCALE)
    icon.alpha_composite(disc)

    glyph = Image.new("RGBA", (CANVAS, CANVAS), (0, 0, 0, 0))
    ImageDraw.Draw(glyph).polygon([box(221, 169), box(221, 331), box(345, 250)], fill=(207, 255, 242, 255))
    icon.alpha_composite(glyph)

    icon = icon.convert("RGB").resize((SIZE, SIZE), Image.Resampling.LANCZOS)
    png_targets = [
        ROOT / "assets/app_icon.png",
        ROOT / "apps/android/app/src/main/res/drawable/app_icon.png",
        ROOT / "apps/harmony/AppScope/resources/base/media/app_icon.png",
        ROOT / "apps/harmony/entry/src/main/resources/base/media/app_icon.png",
        ROOT / "apps/electron/assets/app.png",
    ]
    for target in png_targets:
        icon.save(target, optimize=True)
    icon.save(ROOT / "apps/electron/assets/app.ico", sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])


if __name__ == "__main__":
    main()
