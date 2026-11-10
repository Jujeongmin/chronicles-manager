// Turns Nine Chronicles Spine rigs into small pixel-art sprite sheets.
//
//   node scripts/bake-units.mjs [id ...]
//
// Each animation frame is drawn large with the real Spine runtime in headless Chrome, box-filtered down,
// thresholded to hard edges, put on one palette per unit (so colours do not flicker between frames) and
// given a dark outline. Output: public/assets/units/<id>.png and src/game/data/sprites.json.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";
import sharp from "sharp";
import { measureIdle } from "./measure-idle.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const BASE = "https://jujeongmin.github.io/nine-chronicles-assets/";
const SPINE_JS = join(ROOT, "node_modules/@esotericsoftware/spine-webgl/dist/iife/spine-webgl.js");
const OUT_DIR = join(ROOT, "public/assets/units");
const META = join(ROOT, "src/game/data/sprites.json");
const CHROME = ["C:/Program Files/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"].find(existsSync);

const SUPERSAMPLE = 4;
const PALETTE = 16;
const COLS = 8;
const OUTLINE = [24, 18, 32];
const ANIMS = { Idle: 6, Run: 8, Attack: 8, Casting: 8, Hit: 3, Die: 8 };
const SAMPLE_FPS = 12;
// Part of every sheet's file name. The deployed server keeps serving a file under its old name, so a
// re-bake that changes the pictures must raise this.
const ART_VERSION = "v4";

// Runs inside the page: answers each frame as base64 RGBA at the low resolution.
async function bakeInPage({ base, cat, id, skin, height, supersample, anims, fps }) {
  const MASS_PER_HEIGHT = 0.72;
  const spine = window.spine;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1024;
  const gl = canvas.getContext("webgl", { alpha: true, premultipliedAlpha: true, preserveDrawingBuffer: true, antialias: false });
  const context = new spine.ManagedWebGLRenderingContext(gl);
  const renderer = new spine.SceneRenderer(canvas, context, true);
  const dir = `${base}characters/${cat}/${id}.spine/`;
  const atlasText = await (await fetch(dir + "atlas.txt")).text();
  const atlas = new spine.TextureAtlas(atlasText);
  for (const page of atlas.pages) {
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.src = dir + page.name;
    await image.decode();
    page.setTexture(new spine.GLTexture(context, image));
  }
  const skeletonJson = await (await fetch(dir + "skeleton.json")).json();
  const reader = new spine.SkeletonJson(new spine.AtlasAttachmentLoader(atlas));
  const data = reader.readSkeletonData(skeletonJson);
  const skeleton = new spine.Skeleton(data);
  // Some rigs keep the body in a named skin; the default skin alone is only wings and legs.
  if (skin) {
    skeleton.setSkinByName(skin);
    skeleton.setSlotsToSetupPose();
  }

  // Every rig carries its own soft ground shadow ("shadow", "shadow_02"); the game draws its own instead.
  const shadowSlots = skeleton.slots.filter((s) => /^shadow/i.test(s.data.name));
  const pose = (name, t) => {
    const state = new spine.AnimationState(new spine.AnimationStateData(data));
    skeleton.setToSetupPose();
    state.setAnimation(0, name, false);
    state.update(t);
    state.apply(skeleton);
    for (const slot of shadowSlots) slot.setAttachment(null);
    skeleton.updateWorldTransform();
  };
  const draw = (size, worldPerPixel, originFromBottom) => {
    canvas.width = canvas.height = size;
    gl.viewport(0, 0, size, size);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    const span = size * worldPerPixel;
    renderer.camera.viewportWidth = span;
    renderer.camera.viewportHeight = span;
    renderer.camera.zoom = 1;
    renderer.camera.position.x = 0;
    renderer.camera.position.y = span / 2 - originFromBottom * worldPerPixel;
    renderer.camera.update();
    renderer.begin();
    renderer.drawSkeleton(skeleton, true);
    renderer.end();
    const out = new Uint8Array(size * size * 4);
    gl.readPixels(0, 0, size, size, gl.RGBA, gl.UNSIGNED_BYTE, out);
    return out;
  };

  // First pass: how tall the character really is in its idle pose.
  const probe = 1024;
  const probeScale = Math.max(data.height || 0, data.width || 0, 200) * 2.4 / probe;
  pose("Idle", 0);
  const seen = draw(probe, probeScale, probe / 4);
  let opaque = 0;
  for (let p = 3; p < seen.length; p += 4) if (seen[p] > 96) opaque++;
  // Sized by how much body there is, not by height: a crouching beast and a thin lancer come out alike.
  const mass = Math.sqrt(Math.max(1, opaque)) * probeScale;

  // The real pass: a cell three heights wide, feet a quarter of the way up.
  const cell = Math.ceil(height * 3.6);
  const size = cell * supersample;
  const worldPerPixel = mass / (height * MASS_PER_HEIGHT * supersample);
  const origin = Math.floor(cell / 4);
  const frames = [];
  const names = Object.keys(anims).filter((n) => data.findAnimation(n));
  for (const name of names) {
    const duration = data.findAnimation(name).duration;
    const count = Math.max(1, Math.min(anims[name], Math.round(duration * fps)));
    const last = name === "Die" || name === "Attack" || name === "Casting" ? Math.max(1, count - 1) : count;
    for (let i = 0; i < count; i++) {
      pose(name, (i / last) * duration);
      const raw = draw(size, worldPerPixel, origin * supersample);
      const low = new Uint8Array(cell * cell * 4);
      // Each low pixel takes one real colour from its block (the one closest to all the others), not
      // the block's average: averaging is what makes a shrunk painting look soft.
      const n = supersample * supersample;
      const cr = new Float32Array(n), cg = new Float32Array(n), cb = new Float32Array(n);
      for (let y = 0; y < cell; y++) {
        for (let x = 0; x < cell; x++) {
          let a = 0, m = 0;
          for (let sy = 0; sy < supersample; sy++) {
            for (let sx = 0; sx < supersample; sx++) {
              const p = ((y * supersample + sy) * size + x * supersample + sx) * 4;
              const pa = raw[p + 3];
              a += pa;
              // The buffer is premultiplied: dividing by alpha gives the true colour.
              if (pa >= 128) { cr[m] = (raw[p] * 255) / pa; cg[m] = (raw[p + 1] * 255) / pa; cb[m] = (raw[p + 2] * 255) / pa; m++; }
            }
          }
          const q = ((cell - 1 - y) * cell + x) * 4; // readPixels is bottom-up
          if (m === 0) continue;
          let best = 0, bestD = Infinity;
          for (let i = 0; i < m; i++) {
            let d = 0;
            for (let j = 0; j < m; j++) d += Math.abs(cr[i] - cr[j]) + Math.abs(cg[i] - cg[j]) + Math.abs(cb[i] - cb[j]);
            if (d < bestD) { bestD = d; best = i; }
          }
          low[q] = Math.min(255, cr[best]);
          low[q + 1] = Math.min(255, cg[best]);
          low[q + 2] = Math.min(255, cb[best]);
          low[q + 3] = a / n;
        }
      }
      let bin = "";
      for (let k = 0; k < low.length; k += 8192) bin += String.fromCharCode.apply(null, low.subarray(k, k + 8192));
      frames.push({ anim: name, data: btoa(bin) });
    }
  }
  return { cell, origin, frames, duration: Object.fromEntries(names.map((n) => [n, data.findAnimation(n).duration])) };
}

function kmeans(pixels, k) {
  // Evenly spread seeds through the pixels sorted by brightness, so dark and light both get colours.
  const sorted = [...pixels].sort((a, b) => a[0] + a[1] + a[2] - b[0] - b[1] - b[2]);
  let centres = Array.from({ length: k }, (_, i) => [...sorted[Math.floor(((i + 0.5) / k) * sorted.length)]]);
  for (let iter = 0; iter < 10; iter++) {
    const sum = centres.map(() => [0, 0, 0, 0]);
    for (const p of pixels) {
      const c = nearest(centres, p);
      sum[c][0] += p[0]; sum[c][1] += p[1]; sum[c][2] += p[2]; sum[c][3]++;
    }
    centres = centres.map((c, i) => (sum[i][3] ? [sum[i][0] / sum[i][3], sum[i][1] / sum[i][3], sum[i][2] / sum[i][3]] : c));
  }
  return centres.map((c) => c.map(Math.round));
}

function nearest(centres, p) {
  let best = 0, bestD = Infinity;
  for (let i = 0; i < centres.length; i++) {
    const c = centres[i];
    // Weighted towards green: the eye is most sensitive to it.
    const d = 2 * (c[0] - p[0]) ** 2 + 4 * (c[1] - p[1]) ** 2 + 3 * (c[2] - p[2]) ** 2;
    if (d < bestD) { bestD = d; best = i; }
  }
  return best;
}

// A little more colour and contrast than the painting: small sprites read by value, not detail.
function saturate([r, g, b]) {
  const l = 0.3 * r + 0.59 * g + 0.11 * b;
  const contrast = (v) => 128 + (v - 128) * 1.12;
  const push = (v) => Math.max(0, Math.min(255, contrast(l + (v - l) * 1.25)));
  return [push(r), push(g), push(b)];
}

// Pixels whose colour no orthogonal neighbour shares are noise at this size: they take the colour most
// of their neighbours have.
function despeckle(index, solid, cell) {
  const out = index.slice();
  for (let y = 0; y < cell; y++) {
    for (let x = 0; x < cell; x++) {
      const p = y * cell + x;
      if (!solid[p]) continue;
      const near = [];
      if (x > 0 && solid[p - 1]) near.push(index[p - 1]);
      if (x < cell - 1 && solid[p + 1]) near.push(index[p + 1]);
      if (y > 0 && solid[p - cell]) near.push(index[p - cell]);
      if (y < cell - 1 && solid[p + cell]) near.push(index[p + cell]);
      if (near.length < 3 || near.includes(index[p])) continue;
      const votes = new Map();
      for (const c of near) votes.set(c, (votes.get(c) ?? 0) + 1);
      let top = index[p], most = 1;
      for (const [c, v] of votes) if (v > most) { most = v; top = c; }
      out[p] = top;
    }
  }
  return out;
}

async function finish(unit, baked) {
  const { cell, origin } = baked;
  const frames = baked.frames.map((f) => ({ anim: f.anim, rgba: new Uint8Array(Buffer.from(f.data, "base64")) }));

  const pixels = [];
  frames.forEach((f, n) => {
    if (n % 2) return;
    for (let p = 0; p < f.rgba.length; p += 4) if (f.rgba[p + 3] >= 115) pixels.push(saturate([f.rgba[p], f.rgba[p + 1], f.rgba[p + 2]]));
  });
  const stride = Math.max(1, Math.floor(pixels.length / 20000));
  const palette = kmeans(pixels.filter((_, i) => i % stride === 0), PALETTE);

  // Palette, hard edge, outline.
  let minX = cell, minY = cell, maxX = 0, maxY = 0;
  for (const f of frames) {
    const out = new Uint8Array(cell * cell * 4);
    const solid = (x, y) => x >= 0 && y >= 0 && x < cell && y < cell && f.rgba[(y * cell + x) * 4 + 3] >= 115;
    const mask = new Uint8Array(cell * cell);
    let index = new Uint8Array(cell * cell);
    for (let p = 0; p < cell * cell; p++) {
      if (f.rgba[p * 4 + 3] < 115) continue;
      mask[p] = 1;
      index[p] = nearest(palette, saturate([f.rgba[p * 4], f.rgba[p * 4 + 1], f.rgba[p * 4 + 2]]));
    }
    index = despeckle(index, mask, cell);
    for (let y = 0; y < cell; y++) {
      for (let x = 0; x < cell; x++) {
        const p = (y * cell + x) * 4;
        if (solid(x, y)) {
          const c = palette[index[y * cell + x]];
          out[p] = c[0]; out[p + 1] = c[1]; out[p + 2] = c[2]; out[p + 3] = 255;
        } else if (solid(x - 1, y) || solid(x + 1, y) || solid(x, y - 1) || solid(x, y + 1)) {
          out[p] = OUTLINE[0]; out[p + 1] = OUTLINE[1]; out[p + 2] = OUTLINE[2]; out[p + 3] = 255;
        }
        if (out[p + 3]) { if (x < minX) minX = x; if (y < minY) minY = y; if (x > maxX) maxX = x; if (y > maxY) maxY = y; }
      }
    }
    f.out = out;
  }

  const w = maxX - minX + 1, h = maxY - minY + 1;
  const rows = Math.ceil(frames.length / COLS);
  const sheet = new Uint8Array(w * COLS * h * rows * 4);
  frames.forEach((f, n) => {
    const ox = (n % COLS) * w, oy = Math.floor(n / COLS) * h;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const from = ((y + minY) * cell + x + minX) * 4, to = ((oy + y) * (w * COLS) + ox + x) * 4;
        sheet[to] = f.out[from]; sheet[to + 1] = f.out[from + 1]; sheet[to + 2] = f.out[from + 2]; sheet[to + 3] = f.out[from + 3];
      }
    }
  });
  await sharp(Buffer.from(sheet), { raw: { width: w * COLS, height: h * rows, channels: 4 } })
    .png({ palette: true, colours: PALETTE + 2, compressionLevel: 9, effort: 10, dither: 0 })
    .toFile(join(OUT_DIR, `${unit.id}_${ART_VERSION}.png`));

  // How far the head of the first idle frame is above the feet (health bars), and how wide the body is
  // in its lowest quarter (ground shadow).
  let firstRow = cell;
  const idle = frames.find((f) => f.anim === "Idle");
  for (let p = 3; p < idle.out.length; p += 4) {
    if (idle.out[p]) {
      firstRow = Math.floor(p / 4 / cell);
      break;
    }
  }
  const feet = cell - origin;
  const low = feet - Math.max(3, Math.floor((feet - firstRow) / 4));
  let left = cell, right = 0;
  for (let y = Math.max(0, low); y <= Math.min(cell - 1, feet + 1); y++) {
    for (let x = 0; x < cell; x++) {
      if (idle.out[(y * cell + x) * 4 + 3]) { if (x < left) left = x; if (x > right) right = x; }
    }
  }
  const anims = {};
  frames.forEach((f, n) => {
    anims[f.anim] ??= { start: n, count: 0, duration: baked.duration[f.anim] };
    anims[f.anim].count++;
  });
  return {
    file: `${unit.id}_${ART_VERSION}.png`,
    // Sheets face left unless the roster says otherwise (Nine Chronicles player-side art faces right).
    ...(unit.faces === "right" ? { facesRight: true } : {}),
    w, h, cols: COLS,
    // Where the feet are inside a frame.
    ax: Math.floor(cell / 2) - minX, ay: cell - origin - minY,
    top: cell - origin - firstRow,
    girth: right >= left ? right - left + 1 : 20,
    anims,
  };
}

const only = process.argv.slice(2);
const roster = JSON.parse(readFileSync(join(ROOT, "scripts/roster.json"), "utf8"));
const units = only.length ? roster.filter((u) => only.includes(u.id)) : roster;
mkdirSync(OUT_DIR, { recursive: true });
mkdirSync(dirname(META), { recursive: true });
const meta = existsSync(META) ? JSON.parse(readFileSync(META, "utf8")) : {};

const browser = await puppeteer.launch({
  executablePath: CHROME, headless: true,
  args: ["--use-angle=swiftshader", "--enable-webgl", "--ignore-gpu-blocklist", "--enable-unsafe-swiftshader", "--disable-web-security"],
});
try {
  for (const unit of units) {
    // An atlas image now and then fails to decode on the first fetch; a fresh page usually gets it.
    let baked = null;
    for (let attempt = 1; !baked; attempt++) {
      const page = await browser.newPage();
      page.on("pageerror", (e) => console.error("page error", unit.id, e.message));
      try {
        await page.goto("about:blank");
        await page.addScriptTag({ content: readFileSync(SPINE_JS, "utf8") });
        baked = await page.evaluate(bakeInPage, { base: BASE, cat: unit.cat, id: unit.id, skin: unit.skin ?? null, height: unit.h, supersample: SUPERSAMPLE, anims: ANIMS, fps: SAMPLE_FPS });
      } catch (e) {
        if (attempt >= 3) throw e;
        console.warn(unit.id, "retrying:", e.message);
      } finally {
        await page.close();
      }
    }
    meta[unit.id] = await finish(unit, baked);
    console.log(unit.id, `${meta[unit.id].w}x${meta[unit.id].h}`, Object.entries(meta[unit.id].anims).map(([k, v]) => `${k}:${v.count}`).join(" "));
  }
} finally {
  await browser.close();
}
writeFileSync(META, JSON.stringify(meta));
await measureIdle();
