// Shrinks the Nine Chronicles effect sheets to hard-edged pixel art for the battle view.
//   node scripts/bake-fx.mjs
// Output: public/assets/fx/<name>.png and src/game/data/fx.json.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const BASE = "https://jujeongmin.github.io/nine-chronicles-assets/";
const OUT = join(ROOT, "public/assets/fx");

// name in the game: [effect id, width of one frame in game pixels]
const WANTED = {
  hit: ["new_hit_2", 34],
  slash: ["ny_attack_02", 44],
  magicHit: ["manaball_hit_2", 36],
  explosion: ["explosion_3", 72],
  heal: ["mythic_heal", 52],
  shield: ["repulse", 56],
  frost: ["frost", 52],
  spark: ["spark_3", 40],
  poison: ["posion", 56],
  death: ["deatheffect", 40],
  buff: ["ring", 72],
  arrow: ["skadi_arrow_2", 28],
  orb: ["manaball_attack_2", 24],
};

const manifest = await (await fetch(BASE + "effects.json")).json();
mkdirSync(OUT, { recursive: true });
const meta = {};
for (const [name, [id, width]] of Object.entries(WANTED)) {
  const fx = manifest.assets.find((a) => a.id === id);
  if (!fx) throw new Error(`no effect ${id}`);
  const source = Buffer.from(await (await fetch(BASE + fx.file)).arrayBuffer());
  const scale = width / fx.frameWidth;
  const frameW = Math.max(2, Math.round(fx.frameWidth * scale));
  const frameH = Math.max(2, Math.round(fx.frameHeight * scale));
  const { data, info } = await sharp(source)
    .resize(frameW * fx.cols, frameH * fx.rows, { kernel: "lanczos3" })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  for (let p = 0; p < data.length; p += 4) {
    if (data[p + 3] < 90) data[p] = data[p + 1] = data[p + 2] = data[p + 3] = 0;
    else data[p + 3] = 255;
  }
  await sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } })
    .png({ palette: true, colours: 16, dither: 0, compressionLevel: 9 })
    .toFile(join(OUT, `${name}.png`));
  meta[name] = { w: frameW, h: frameH, cols: fx.cols, count: fx.frames, fps: Math.max(fx.fps ?? 12, 14) };
  console.log(name, id, `${frameW}x${frameH}`, fx.frames);
}
writeFileSync(join(ROOT, "src/game/data/fx.json"), JSON.stringify(meta));
void dirname;
