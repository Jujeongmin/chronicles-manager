"""Cuts Fusion Pixel Font (12px monospaced, SIL OFL 1.1) down to the characters the game shows in
Japanese and Chinese, so each language loads a few dozen KB instead of about 1 MB.

Run again after changing src/locales/*.json, with the folder holding the release's woff2 files
(https://github.com/TakWolf/fusion-pixel-font/releases, "12px-monospaced-ttf.woff2"):

    python scripts/subset-cjk-fonts.py <folder>
"""
import json
import pathlib
import sys

from fontTools import subset

ROOT = pathlib.Path(__file__).resolve().parent.parent
# Language buttons name every language in its own script (LANGS in src/game/i18n.ts).
LABELS = "日本語繁體中文简体中文繁中简中"
FONTS = {"ja": "ja", "zh-Hant": "zh_tw", "zh-Hans": "zh_hans"}


def main(source: pathlib.Path) -> None:
    for lang, variant in FONTS.items():
        texts = json.loads((ROOT / "src" / "locales" / f"{lang}.json").read_text(encoding="utf-8")).values()
        chars = sorted({c for text in texts for c in text if ord(c) > 0x2000} | set(LABELS))
        out = ROOT / "src" / "assets" / "fonts" / f"pixel-{lang}.woff2"
        options = subset.Options()
        options.flavor = "woff2"
        options.layout_features = ["*"]
        font = subset.load_font(str(source / f"fusion-pixel-12px-monospaced-{variant}.ttf.woff2"), options)
        sub = subset.Subsetter(options)
        sub.populate(text="".join(chars))
        sub.subset(font)
        subset.save_font(font, str(out), options)
        print(f"{out.name}: {len(chars)} characters, {out.stat().st_size // 1024} KB")


if __name__ == "__main__":
    main(pathlib.Path(sys.argv[1]))
