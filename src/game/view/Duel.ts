import { FX, SPRITES, assetUrl, backgroundUrl, image, unitUrl, type BackgroundName, type SpriteMeta } from "./assets";

// The loading-screen cinematic: a scripted one-on-one duel drawn big (320x180, shown at 3x), not a replay
// of the game's battle. Hit-stops, a slow-motion finisher, flashes and shakes, no health bars or numbers.
// Every scene is the same script; only the two fighters and the backdrop change.

export const DUEL_W = 320;
export const DUEL_H = 180;
// Drawn at DUEL_W x DUEL_H off the page, copied this many times larger pixel for pixel to the page
// canvas, which the browser then scales smoothly (see FieldView PIXEL_SCALE).
const PIXEL_SCALE = 4;
const GROUND = 140;

interface Pairing {
  hero: string;
  foe: string;
  bg: BackgroundName;
}

export const PAIRINGS: Pairing[] = [
  { hero: "white_lion_knight", foe: "ogre_chief", bg: "muspelheim" },
  { hero: "valkyrie", foe: "boar_demon_mace", bg: "niflheim" },
  { hero: "wing_knight", foe: "ghost_knight_greatsword", bg: "midgard" },
];

const FX_NAMES = ["slash", "hit", "spark", "explosion", "orb", "buff", "death"];

// Files a pairing needs before it can be drawn.
export function pairingUrls(p: Pairing): string[] {
  return [unitUrl(p.hero), unitUrl(p.foe), backgroundUrl(p.bg), ...FX_NAMES.map((n) => assetUrl(`fx/${n}.png`))];
}

type Anim = "Idle" | "Run" | "Attack" | "Casting" | "Hit" | "Die";

// One stretch of an actor's script: an animation from `from` to `to`, sliding from x0 to x1.
interface Beat {
  from: number;
  to: number;
  anim: Anim;
  x0: number;
  x1: number;
  // Plays once across the beat instead of looping at its own speed.
  once?: boolean;
  // Holds the animation's last frame (a body that stays down).
  still?: boolean;
  ease?: "in" | "out";
}

const HERO: Beat[] = [
  { from: 0, to: 1.4, anim: "Idle", x0: 72, x1: 72 },
  { from: 1.4, to: 2.1, anim: "Run", x0: 72, x1: 130, ease: "in" },
  { from: 2.1, to: 2.75, anim: "Attack", x0: 130, x1: 134, once: true },
  { from: 2.75, to: 3.1, anim: "Hit", x0: 134, x1: 106, once: true, ease: "out" },
  { from: 3.1, to: 3.85, anim: "Idle", x0: 106, x1: 106 },
  { from: 3.85, to: 4.15, anim: "Hit", x0: 106, x1: 94, once: true, ease: "out" },
  { from: 4.15, to: 4.55, anim: "Idle", x0: 94, x1: 94 },
  { from: 4.55, to: 4.85, anim: "Run", x0: 94, x1: 176, ease: "in" },
  { from: 4.85, to: 5.6, anim: "Attack", x0: 176, x1: 182, once: true },
  { from: 5.6, to: 8, anim: "Idle", x0: 182, x1: 182 },
];

const FOE: Beat[] = [
  { from: 0, to: 1.4, anim: "Idle", x0: 248, x1: 248 },
  { from: 1.4, to: 2.1, anim: "Run", x0: 248, x1: 190, ease: "in" },
  { from: 2.1, to: 2.75, anim: "Attack", x0: 190, x1: 186, once: true },
  { from: 2.75, to: 3.1, anim: "Hit", x0: 186, x1: 214, once: true, ease: "out" },
  { from: 3.1, to: 3.9, anim: "Casting", x0: 214, x1: 214, once: true },
  { from: 3.9, to: 5.15, anim: "Idle", x0: 214, x1: 214 },
  { from: 5.15, to: 5.5, anim: "Hit", x0: 214, x1: 226, once: true, ease: "out" },
  { from: 5.5, to: 6.4, anim: "Die", x0: 226, x1: 238, once: true, ease: "out" },
  { from: 6.4, to: 8, anim: "Die", x0: 238, x1: 238, still: true },
];

// Bursts: an effect sheet played once at a spot (scene time, centre, scale).
const BURSTS: { at: number; fx: string; x: number; y: number; scale: number }[] = [
  { at: 2.42, fx: "slash", x: 160, y: 110, scale: 2 },
  { at: 2.42, fx: "spark", x: 160, y: 106, scale: 2 },
  { at: 3.85, fx: "explosion", x: 100, y: 108, scale: 1 },
  { at: 4.15, fx: "buff", x: 94, y: 112, scale: 1 },
  { at: 5.12, fx: "slash", x: 206, y: 108, scale: 3 },
  { at: 5.12, fx: "hit", x: 214, y: 110, scale: 2 },
  { at: 5.2, fx: "explosion", x: 220, y: 106, scale: 1 },
  { at: 5.6, fx: "death", x: 230, y: 114, scale: 2 },
];

// White-outs and shakes, strongest at `at` and gone after `len`.
const FLASHES = [
  { at: 2.42, len: 0.1, power: 0.7 },
  { at: 3.85, len: 0.14, power: 0.35 },
  { at: 5.12, len: 0.12, power: 0.75 },
];
const SHAKES = [
  { at: 2.42, len: 0.3, power: 4 },
  { at: 3.85, len: 0.25, power: 3 },
  { at: 5.12, len: 0.5, power: 7 },
];

// The foe's spell: an orb flying at the hero.
const ORB = { from: 3.55, to: 3.85, x0: 200, x1: 104, y: 102 };

// How fast scene time runs: frozen for a beat on each impact, slow for the finisher.
function timeScale(t: number): number {
  if (t >= 2.42 && t < 2.47) return 0.08;
  if (t >= 4.95 && t < 5.45) return 0.28;
  return 1;
}

// The screen darkens around the fighters while the hero gathers for the finisher.
function dimAt(t: number): number {
  if (t < 4.15 || t > 6.2) return 0;
  if (t < 4.5) return ((t - 4.15) / 0.35) * 0.55;
  if (t < 5.6) return 0.55;
  return 0.55 * (1 - (t - 5.6) / 0.6);
}

export const SCENE_LENGTH = 7.4;

function eased(k: number, ease?: "in" | "out"): number {
  if (ease === "in") return k * k;
  if (ease === "out") return 1 - (1 - k) * (1 - k);
  return k;
}

function pose(beats: Beat[], t: number, meta: SpriteMeta): { x: number; frame: number } {
  const beat = beats.find((b) => t >= b.from && t < b.to) ?? beats[beats.length - 1];
  const k = Math.min(1, Math.max(0, (t - beat.from) / (beat.to - beat.from)));
  const x = beat.x0 + (beat.x1 - beat.x0) * eased(k, beat.ease);
  // A sheet whose run is a single frame looks better gliding in its idle.
  let anim = meta.anims[beat.anim];
  if (!anim || anim.count <= 1) anim = meta.anims.Idle;
  let i: number;
  if (beat.still) i = anim.count - 1;
  else if (beat.once) i = Math.min(anim.count - 1, Math.floor(k * anim.count));
  else i = Math.floor(((t - beat.from) / Math.max(0.3, anim.duration)) * anim.count) % anim.count;
  return { x, frame: anim.start + i };
}

// A one-pixel glow around each fighter (gold for the hero, red for the foe), so they stand off the backdrop.
const glowed = new Map<string, HTMLCanvasElement>();

function glowSheet(img: HTMLImageElement, key: string, rgb: [number, number, number]): HTMLCanvasElement {
  let sheet = glowed.get(key);
  if (sheet) return sheet;
  sheet = document.createElement("canvas");
  const w = (sheet.width = img.width);
  const h = (sheet.height = img.height);
  const c = sheet.getContext("2d") as CanvasRenderingContext2D;
  c.drawImage(img, 0, 0);
  const px = c.getImageData(0, 0, w, h);
  const d = px.data;
  const a = new Uint8ClampedArray(w * h);
  for (let i = 0; i < w * h; i++) a[i] = d[i * 4 + 3];
  const solid = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && a[y * w + x] > 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (a[y * w + x]) continue;
      if (solid(x - 1, y) || solid(x + 1, y) || solid(x, y - 1) || solid(x, y + 1)) {
        const p = (y * w + x) * 4;
        d[p] = rgb[0];
        d[p + 1] = rgb[1];
        d[p + 2] = rgb[2];
        d[p + 3] = 170;
      }
    }
  }
  c.putImageData(px, 0, 0);
  glowed.set(key, sheet);
  return sheet;
}

export class Duel {
  private readonly ctx: CanvasRenderingContext2D;
  private readonly low: HTMLCanvasElement;
  private readonly screen: CanvasRenderingContext2D;
  private raf = 0;
  private last = 0;
  private t = 0;
  private scene = 0;
  private stopped = false;
  private frozen = false;

  constructor(
    canvas: HTMLCanvasElement,
    // Which pairings have their files loaded; the duel only moves on to those.
    private readonly ready: (p: Pairing) => boolean,
  ) {
    canvas.width = DUEL_W * PIXEL_SCALE;
    canvas.height = DUEL_H * PIXEL_SCALE;
    this.screen = canvas.getContext("2d") as CanvasRenderingContext2D;
    this.screen.imageSmoothingEnabled = false;
    this.low = document.createElement("canvas");
    this.low.width = DUEL_W;
    this.low.height = DUEL_H;
    this.ctx = this.low.getContext("2d") as CanvasRenderingContext2D;
    this.ctx.imageSmoothingEnabled = false;
  }

  start(): void {
    const frame = (now: number) => {
      if (this.stopped) return;
      const dt = this.last ? Math.min(0.05, (now - this.last) / 1000) : 0;
      this.last = now;
      if (!this.frozen) this.t += dt * timeScale(this.t);
      if (this.t >= SCENE_LENGTH) {
        this.t = 0;
        this.scene = this.nextScene();
      }
      this.draw();
      this.raf = requestAnimationFrame(frame);
    };
    this.raf = requestAnimationFrame(frame);
  }

  // Development aid: hold the scene at one moment to check a pose.
  seek(t: number, scene = this.scene): void {
    this.t = t;
    this.scene = scene;
    this.last = 0;
  }

  freeze(on: boolean): void {
    this.frozen = on;
  }

  stop(): void {
    this.stopped = true;
    cancelAnimationFrame(this.raf);
    glowed.clear();
  }

  private nextScene(): number {
    for (let step = 1; step <= PAIRINGS.length; step++) {
      const i = (this.scene + step) % PAIRINGS.length;
      if (this.ready(PAIRINGS[i])) return i;
    }
    return this.scene;
  }

  private draw(): void {
    const { ctx, t } = this;
    const pairing = PAIRINGS[this.scene];
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = "#0b0806";
    ctx.fillRect(0, 0, DUEL_W, DUEL_H);

    let sx = 0;
    let sy = 0;
    for (const s of SHAKES) {
      const k = (t - s.at) / s.len;
      if (k >= 0 && k < 1) {
        const p = s.power * (1 - k);
        sx += Math.round(Math.sin(t * 97) * p);
        sy += Math.round(Math.cos(t * 83) * p * 0.6);
      }
    }
    ctx.setTransform(1, 0, 0, 1, sx, sy);

    // Backdrop: a 1:1 window onto the 480x270 field picture, drifting a few pixels over the scene.
    const bg = image(backgroundUrl(pairing.bg));
    if (bg) ctx.drawImage(bg, 72 + Math.round(t * 2), 12, DUEL_W + 16, DUEL_H + 16, -8, -8, DUEL_W + 16, DUEL_H + 16);

    const dim = dimAt(t);
    if (dim > 0) {
      ctx.fillStyle = `rgba(6, 3, 2, ${dim})`;
      ctx.fillRect(-8, -8, DUEL_W + 16, DUEL_H + 16);
    }

    this.drawActor(pairing.foe, FOE, false, [255, 80, 60]);
    // The hero's dash leaves two fading copies behind.
    if (t >= 4.55 && t < 4.95) {
      for (const lag of [0.08, 0.04]) this.drawActor(pairing.hero, HERO, true, [255, 216, 74], t - lag, 0.3);
    }
    this.drawActor(pairing.hero, HERO, true, [255, 216, 74]);

    if (t >= ORB.from && t < ORB.to) {
      const k = (t - ORB.from) / (ORB.to - ORB.from);
      this.drawFx("orb", ORB.x0 + (ORB.x1 - ORB.x0) * k, ORB.y, 2, Math.floor(k * 8));
    }
    for (const b of BURSTS) {
      const meta = FX[b.fx];
      if (!meta) continue;
      const frame = Math.floor((t - b.at) * meta.fps);
      if (frame >= 0 && frame < meta.count) this.drawFx(b.fx, b.x, b.y, b.scale, frame);
    }

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    let flash = 0;
    for (const f of FLASHES) {
      const k = (t - f.at) / f.len;
      if (k >= 0 && k < 1) flash = Math.max(flash, f.power * (1 - k));
    }
    if (flash > 0) {
      ctx.fillStyle = `rgba(255, 246, 224, ${flash})`;
      ctx.fillRect(0, 0, DUEL_W, DUEL_H);
    }
    // Fade in from black at the start of a scene and out at its end.
    const fade = t < 0.4 ? 1 - t / 0.4 : t > SCENE_LENGTH - 0.6 ? (t - (SCENE_LENGTH - 0.6)) / 0.6 : 0;
    if (fade > 0) {
      ctx.fillStyle = `rgba(11, 8, 6, ${fade})`;
      ctx.fillRect(0, 0, DUEL_W, DUEL_H);
    }
    this.screen.drawImage(this.low, 0, 0, DUEL_W * PIXEL_SCALE, DUEL_H * PIXEL_SCALE);
  }

  private drawActor(id: string, beats: Beat[], hero: boolean, glow: [number, number, number], at = this.t, alpha = 1): void {
    const { ctx } = this;
    const meta = SPRITES[id];
    const img = image(unitUrl(id));
    if (!meta || !img) return;
    const sheet = glowSheet(img, id, glow);
    const { x, frame } = pose(beats, at, meta);
    const px = Math.round(x);
    ctx.globalAlpha = alpha;
    if (alpha === 1) {
      ctx.fillStyle = "rgba(0, 0, 0, 0.4)";
      ctx.beginPath();
      ctx.ellipse(px, GROUND + 1, Math.max(10, meta.girth / 2), 4, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    const fx = (frame % meta.cols) * meta.w;
    const fy = Math.floor(frame / meta.cols) * meta.h;
    // The hero, on the left, faces right; the foe faces left. Mirror whichever sheet points the other way.
    if (hero !== Boolean(meta.facesRight)) {
      ctx.save();
      ctx.translate(px, GROUND);
      ctx.scale(-1, 1);
      ctx.drawImage(sheet, fx, fy, meta.w, meta.h, -meta.ax, -meta.ay, meta.w, meta.h);
      ctx.restore();
    } else {
      ctx.drawImage(sheet, fx, fy, meta.w, meta.h, px - meta.ax, GROUND - meta.ay, meta.w, meta.h);
    }
    ctx.globalAlpha = 1;
  }

  private drawFx(name: string, x: number, y: number, scale: number, frame: number): void {
    const meta = FX[name];
    const img = image(assetUrl(`fx/${name}.png`));
    if (!meta || !img) return;
    const f = frame % meta.count;
    const w = meta.w * scale;
    const h = meta.h * scale;
    this.ctx.drawImage(img, (f % meta.cols) * meta.w, Math.floor(f / meta.cols) * meta.h, meta.w, meta.h, Math.round(x - w / 2), Math.round(y - h / 2), w, h);
  }
}
