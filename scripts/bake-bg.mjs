// Cleans the generated backdrops in art-src/bg into game backdrops in public/assets/bg.
//
//   node scripts/bake-bg.mjs
//
// Generated pixel art comes with soft gradients and colour noise: hundreds of near-identical colours and
// single stray pixels. Each backdrop is put on a small palette of its own (no dithering) and stray pixels
// take their neighbours' colour, which gives flat clusters like hand-placed pixels.
import { mkdirSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SRC = join(ROOT, "art-src/bg");
const OUT = join(ROOT, "public/assets/bg");
const COLORS = 32;
// Part of each output name: the deployed server keeps serving a file under its old name.
const VERSION = "v2";

function dist(a, b) {
  return 2 * (a[0] - b[0]) ** 2 + 4 * (a[1] - b[1]) ** 2 + 3 * (a[2] - b[2]) ** 2;
}

function kmeans(pixels, k) {
  const sorted = [...pixels].sort((a, b) => a[0] + a[1] + a[2] - b[0] - b[1] - b[2]);
  let centres = Array.from({ length: k }, (_, i) => [...sorted[Math.floor(((i + 0.5) / k) * sorted.length)]]);
  for (let iter = 0; iter < 12; iter++) {
    const sum = centres.map(() => [0, 0, 0, 0]);
    for (const p of pixels) {
      let best = 0, bestD = Infinity;
      for (let i = 0; i < k; i++) { const d = dist(centres[i], p); if (d < bestD) { bestD = d; best = i; } }
      sum[best][0] += p[0]; sum[best][1] += p[1]; sum[best][2] += p[2]; sum[best][3]++;
    }
    centres = centres.map((c, i) => (sum[i][3] ? [sum[i][0] / sum[i][3], sum[i][1] / sum[i][3], sum[i][2] / sum[i][3]] : c));
  }
  return centres.map((c) => c.map(Math.round));
}

mkdirSync(OUT, { recursive: true });
for (const file of readdirSync(SRC).filter((f) => f.endsWith(".png"))) {
  const name = file.replace(/\.png$/, "");
  const { data, info } = await sharp(join(SRC, file)).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width: w, height: h } = info;
  const pixels = [];
  for (let p = 0; p < data.length; p += 3) pixels.push([data[p], data[p + 1], data[p + 2]]);
  const palette = kmeans(pixels.filter((_, i) => i % 3 === 0), COLORS);
  let index = new Uint8Array(w * h);
  pixels.forEach((px, i) => {
    let best = 0, bestD = Infinity;
    for (let c = 0; c < palette.length; c++) { const d = dist(palette[c], px); if (d < bestD) { bestD = d; best = c; } }
    index[i] = best;
  });
  // Two passes: a pixel no orthogonal neighbour agrees with takes the colour most of its 8 neighbours have.
  for (let pass = 0; pass < 2; pass++) {
    const next = index.slice();
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const p = y * w + x;
        const c = index[p];
        if (index[p - 1] === c || index[p + 1] === c || index[p - w] === c || index[p + w] === c) continue;
        const votes = new Map();
        for (const q of [p - 1, p + 1, p - w, p + w, p - w - 1, p - w + 1, p + w - 1, p + w + 1]) votes.set(index[q], (votes.get(index[q]) ?? 0) + 1);
        let top = c, most = 0;
        for (const [k, v] of votes) if (v > most) { most = v; top = k; }
        next[p] = top;
      }
    }
    index = next;
  }
  const out = Buffer.alloc(w * h * 3);
  index.forEach((c, i) => { out[i * 3] = palette[c][0]; out[i * 3 + 1] = palette[c][1]; out[i * 3 + 2] = palette[c][2]; });
  const target = join(OUT, `${name}_${VERSION}.png`);
  await sharp(out, { raw: { width: w, height: h, channels: 3 } }).png({ palette: true, colours: COLORS, dither: 0, compressionLevel: 9, effort: 10 }).toFile(target);
  console.log(name, "->", `${name}_${VERSION}.png`);
}
