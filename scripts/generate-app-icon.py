"""Build every platform icon from assets/app_icon.png.

The source artwork is the only MediaBuds launcher mark. Requires Pillow.
Run from the repository root with: python scripts/generate-app-icon.py
"""

from pathlib import Path

from PIL import Image


ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "assets/app_icon.png"
PNG_TARGETS = (
    ROOT / "packages/ui/src/app-icon.png",
    ROOT / "apps/android/app/src/main/res/drawable/app_icon.png",
    ROOT / "apps/harmony/AppScope/resources/base/media/app_icon.png",
    ROOT / "apps/harmony/entry/src/main/resources/base/media/app_icon.png",
    ROOT / "apps/electron/assets/app.png",
)


def main():
    with Image.open(SOURCE) as source:
        icon = source.convert("RGBA").resize((512, 512), Image.Resampling.LANCZOS)
    for target in PNG_TARGETS:
        icon.save(target, optimize=True)
    icon.save(
        ROOT / "apps/electron/assets/app.ico",
        sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)],
    )


if __name__ == "__main__":
    main()
