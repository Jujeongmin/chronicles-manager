"""Draws the pixel UI kit: 9-slice plates, buttons and insets, at 1x (the CSS shows them at 2x,
pixelated). Run from the project root: python scripts/make-ui-art.py

Every slice line falls on flat colour, so stretching a piece repeats one plain pixel row. Outlines,
bevels and iron brackets live wholly inside the corner and edge pieces (nine-slice checklist).
The files sit in src/assets, so Vite fingerprints them: redrawing needs no new name.
"""
from pathlib import Path

from PIL import Image

VERSION = "v1"
OUT = Path(__file__).resolve().parent.parent / "src" / "assets" / "ui"

INK = (11, 7, 5, 255)
CLEAR = (0, 0, 0, 0)

OAK = {"face": (34, 23, 15), "hi": (92, 63, 38), "mid": (66, 44, 27), "lo": (24, 15, 9), "line": (16, 10, 6)}
IRON = {"hi": (196, 201, 209), "mid": (120, 126, 137), "lo": (58, 61, 69), "dark": (34, 36, 41)}


def rgba(c):
    return c if len(c) == 4 else (*c, 255)


def canvas(w, h):
    return Image.new("RGBA", (w, h), CLEAR)


def rect(img, x0, y0, x1, y1, c):
    for y in range(y0, y1 + 1):
        for x in range(x0, x1 + 1):
            img.putpixel((x, y), rgba(c))


def px(img, x, y, c):
    img.putpixel((x, y), rgba(c))


def mirror4(img, draw_corner, size):
    """Draws one top-left corner with draw_corner(img) and mirrors it into the other three."""
    w, h = img.size
    tile = canvas(size, size)
    draw_corner(tile)
    img.alpha_composite(tile, (0, 0))
    img.alpha_composite(tile.transpose(Image.FLIP_LEFT_RIGHT), (w - size, 0))
    img.alpha_composite(tile.transpose(Image.FLIP_TOP_BOTTOM), (0, h - size))
    img.alpha_composite(tile.transpose(Image.ROTATE_180), (w - size, h - size))


def plate():
    """Dark oak plaque: ink outline, a carved oak rim lit from the top left, iron corner caps with
    rivets on the corners. 32x32, slice 10. Inside the rim: flat OAK face."""
    s = 32
    img = canvas(s, s)
    rect(img, 1, 1, s - 2, s - 2, OAK["face"])
    # rim: 3px band
    rect(img, 1, 1, s - 2, 3, OAK["mid"])
    rect(img, 1, 1, 3, s - 2, OAK["mid"])
    rect(img, 1, s - 4, s - 2, s - 2, OAK["lo"])
    rect(img, s - 4, 1, s - 2, s - 2, OAK["lo"])
    rect(img, 1, 1, s - 2, 1, OAK["hi"])
    rect(img, 1, 1, 1, s - 2, OAK["hi"])
    # inner groove
    rect(img, 4, 4, s - 5, 4, OAK["line"])
    rect(img, 4, 4, 4, s - 5, OAK["line"])
    rect(img, 4, s - 5, s - 5, s - 5, OAK["mid"])
    rect(img, s - 5, 4, s - 5, s - 5, OAK["mid"])
    # outline with clipped (stepped) corners
    rect(img, 1, 0, s - 2, 0, INK)
    rect(img, 1, s - 1, s - 2, s - 1, INK)
    rect(img, 0, 1, 0, s - 2, INK)
    rect(img, s - 1, 1, s - 1, s - 2, INK)
    for x, y in [(1, 1), (s - 2, 1), (1, s - 2), (s - 2, s - 2)]:
        px(img, x, y, INK)

    def cap(t):
        # an 8x8 iron cap over the rim's corner: the plate's outline runs on along its outer sides
        rect(t, 1, 1, 6, 6, IRON["mid"])
        rect(t, 1, 1, 6, 1, IRON["hi"])
        rect(t, 1, 1, 1, 6, IRON["hi"])
        rect(t, 2, 6, 6, 6, IRON["lo"])
        rect(t, 6, 2, 6, 6, IRON["lo"])
        rect(t, 1, 0, 7, 0, INK)
        rect(t, 0, 1, 0, 7, INK)
        rect(t, 1, 7, 7, 7, INK)
        rect(t, 7, 1, 7, 7, INK)
        # rivet
        px(t, 3, 3, IRON["hi"])
        px(t, 4, 3, IRON["mid"])
        px(t, 3, 4, IRON["mid"])
        px(t, 4, 4, IRON["dark"])

    # the same cap on every corner, so all four are lit from the top left; then clip the outer pixel
    tile = canvas(8, 8)
    cap(tile)
    for x, y in [(0, 0), (s - 8, 0), (0, s - 8), (s - 8, s - 8)]:
        img.alpha_composite(tile, (x, y))
    for x, y in [(0, 0), (s - 1, 0), (0, s - 1), (s - 1, s - 1)]:
        px(img, x, y, CLEAR)
    return img


def tray():
    """A thin oak rail for HUD trays and side columns: ink outline, 1px lit top/left, 1px dark
    bottom/right, a 5x5 iron stud on each corner. 16x16, slice 5. Inside: flat OAK face."""
    s = 16
    img = canvas(s, s)
    rect(img, 1, 1, s - 2, s - 2, OAK["face"])
    rect(img, 1, 1, s - 2, 1, OAK["hi"])
    rect(img, 1, 1, 1, s - 2, OAK["mid"])
    rect(img, 1, s - 2, s - 2, s - 2, OAK["lo"])
    rect(img, s - 2, 1, s - 2, s - 2, OAK["lo"])
    rect(img, 1, 0, s - 2, 0, INK)
    rect(img, 1, s - 1, s - 2, s - 1, INK)
    rect(img, 0, 1, 0, s - 2, INK)
    rect(img, s - 1, 1, s - 1, s - 2, INK)

    def stud(t):
        rect(t, 0, 0, 4, 4, INK)
        rect(t, 1, 1, 3, 3, IRON["mid"])
        px(t, 1, 1, IRON["hi"])
        px(t, 3, 3, IRON["lo"])

    tile = canvas(5, 5)
    stud(tile)
    for x, y in [(0, 0), (s - 5, 0), (0, s - 5), (s - 5, s - 5)]:
        img.alpha_composite(tile, (x, y))
    for x, y in [(0, 0), (s - 1, 0), (0, s - 1), (s - 1, s - 1)]:
        px(img, x, y, CLEAR)
    return img


def button(face, hi, lo):
    """A chunky key: ink outline with stepped corners, 1px light top, 2px dark bottom. 12x12,
    slice 4. Inside: flat face."""
    s = 12
    img = canvas(s, s)
    rect(img, 1, 1, s - 2, s - 2, face)
    rect(img, 1, 1, s - 2, 1, hi)
    rect(img, 1, s - 3, s - 2, s - 2, lo)
    rect(img, 1, 0, s - 2, 0, INK)
    rect(img, 1, s - 1, s - 2, s - 1, INK)
    rect(img, 0, 1, 0, s - 2, INK)
    rect(img, s - 1, 1, s - 1, s - 2, INK)
    return img


def inset():
    """A recess carved into the oak: dark lip on top and left, a lit lip at the bottom right. 12x12,
    slice 4. Inside: flat near-black."""
    s = 12
    img = canvas(s, s)
    rect(img, 0, 0, s - 1, s - 1, (18, 12, 8))
    rect(img, 0, 0, s - 1, 1, (7, 4, 3))
    rect(img, 0, 0, 1, s - 1, (7, 4, 3))
    rect(img, 0, s - 1, s - 1, s - 1, OAK["mid"])
    rect(img, s - 1, 0, s - 1, s - 1, OAK["mid"])
    return img


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    pieces = {
        "plate": plate(),
        "tray": tray(),
        "btn": button(OAK["mid"], OAK["hi"], OAK["lo"]),
        "btn_ember": button((217, 98, 31), (255, 176, 102), (124, 46, 12)),
        "btn_bone": button((232, 217, 176), (255, 248, 222), (160, 138, 92)),
        "btn_blood": button((142, 43, 34), (214, 92, 74), (72, 18, 14)),
        "inset": inset(),
    }
    for name, img in pieces.items():
        img.save(OUT / f"{name}_{VERSION}.png")
        print(name, img.size)


if __name__ == "__main__":
    main()
