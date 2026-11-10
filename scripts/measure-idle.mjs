// Adds `idle` to every entry of src/game/data/sprites.json: the box of opaque pixels in the first idle
// frame, relative to the feet (left/right/top as distances from the anchor). Cards use it to centre and
// size a portrait with room around it. bake-units.mjs runs this after a bake.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const META = join(ROOT, "src/game/data/sprites.json");

export async function measureIdle() {
  const meta = JSON.parse(readFileSync(META, "utf8"));
  for (const [id, m] of Object.entries(meta)) {
    const index = m.anims.Idle?.start ?? 0;
    const left = (index % m.cols) * m.w;
    const top = Math.floor(index / m.cols) * m.h;
    const { data } = await sharp(join(ROOT, "public/assets/units", m.file)).extract({ left, top, width: m.w, height: m.h }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    let minX = m.w, maxX = -1, minY = m.h, maxY = -1;
    for (let y = 0; y < m.h; y++) {
      for (let x = 0; x < m.w; x++) {
        if (data[(y * m.w + x) * 4 + 3]) { if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y; }
      }
    }
    m.idle = { left: m.ax - minX, right: maxX + 1 - m.ax, top: m.ay - minY, bottom: maxY + 1 - m.ay };
  }
  writeFileSync(META, JSON.stringify(meta));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await measureIdle();
