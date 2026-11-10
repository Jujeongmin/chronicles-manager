import { sfx } from "../audio/sfx";
import { Battle, BOARD_SLOTS, OVERTIME_TICK, TICKS_PER_SECOND, slotPosition, type BattleEvent, type Fighter, type Piece, type Team } from "../rules/battle";
import { FX, SPRITES, assetUrl, image, unitUrl, type BackgroundName, type SpriteMeta } from "./assets";

// Draws the 480x270 field. Everything per frame stays here, off React: React only hears about whole
// events (the fight ended). Images are shared; effects, numbers and draw lists are reused objects.

export const VIEW_W = 480;
export const VIEW_H = 270;
export const BENCH_X = [274, 330, 386, 442];
export const BENCH_Y = 258;

const TICK_MS = 1000 / TICKS_PER_SECOND;
const END_PAUSE_MS = 1300;

// Per backdrop: ground shadow colour, a light wash laid over the units so they sit in that light, and
// the floating motes of the place.
interface Mood {
  shadow: string;
  wash: string | null;
  mote: { colors: string[]; vy: number; sway: number; count: number } | null;
}
const MOODS: Record<BackgroundName, Mood> = {
  midgard: { shadow: "rgba(22,30,8,0.5)", wash: "rgba(255,214,120,0.10)", mote: { colors: ["#e8f07a", "#b8e05a"], vy: -4, sway: 6, count: 14 } },
  niflheim: { shadow: "rgba(14,22,44,0.5)", wash: "rgba(130,180,255,0.16)", mote: { colors: ["#ffffff", "#d8ecff"], vy: 14, sway: 8, count: 26 } },
  muspelheim: { shadow: "rgba(44,8,2,0.55)", wash: "rgba(255,110,40,0.14)", mote: { colors: ["#ffb347", "#ff6a2a", "#ffe08a"], vy: -16, sway: 5, count: 22 } },
  hall: { shadow: "rgba(14,6,2,0.55)", wash: "rgba(255,150,60,0.10)", mote: null },
  title: { shadow: "rgba(0,0,0,0.5)", wash: null, mote: null },
};

interface Mote {
  x: number;
  y: number;
  phase: number;
  color: string;
}

// Shadow size from the body near the feet, kept within what reads as a footprint.
function shadowWidth(meta: SpriteMeta): number {
  return Math.max(16, Math.min(40, Math.round(Math.min(meta.girth, meta.top * 0.9))));
}

type AnimName = "Idle" | "Run" | "Attack" | "Casting" | "Hit" | "Die";

interface Visual {
  f: Fighter;
  meta: SpriteMeta;
  prevX: number;
  prevY: number;
  anim: AnimName;
  animStart: number;
  animLength: number;
  shakeUntil: number;
  bodyH: number;
  diedAt: number;
}

interface FxSprite {
  name: string;
  x: number;
  y: number;
  start: number;
}

interface FloatNumber {
  x: number;
  y: number;
  n: number;
  color: string;
  big: boolean;
  start: number;
}

const DIGITS = ["111101101101111", "010110010010111", "111001111100111", "111001111001111", "101101111001001", "111100111001111", "111100111101111", "111001010010010", "111101111101111", "111101111001111"];

interface SceneItem {
  piece: Piece;
  x: number;
  y: number;
  k: number;
}

export interface BoardScene {
  board: Team;
  bench: (Piece | null)[];
  benchVisible: boolean;
}

export class FieldView {
  private readonly ctx: CanvasRenderingContext2D;
  private raf = 0;
  private lastFrame = 0;
  private background: BackgroundName = "title";
  private dim = 0;

  private scene: BoardScene | null = null;
  private sceneItems: SceneItem[] = [];

  private battle: Battle | null = null;
  private visuals: Visual[] = [];
  private drawOrder: Visual[] = [];
  private accumulator = 0;
  private overPause = 0;
  private onFinished: (() => void) | null = null;
  private fx: FxSprite[] = [];
  private numbers: FloatNumber[] = [];
  private shakeUntil = 0;
  // Unit sheets washed in the current backdrop's light. Only the current backdrop's are kept.
  private washed = new Map<string, HTMLCanvasElement>();
  private washedFor: BackgroundName | null = null;
  private motes: Mote[] = [];
  private motesFor: BackgroundName | null = null;
  speed = 1;

  constructor(canvas: HTMLCanvasElement) {
    canvas.width = VIEW_W;
    canvas.height = VIEW_H;
    this.ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
    this.ctx.imageSmoothingEnabled = false;
  }

  start(): void {
    this.lastFrame = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  destroy(): void {
    cancelAnimationFrame(this.raf);
    this.battle = null;
    this.visuals = [];
    this.drawOrder = [];
    this.fx = [];
    this.numbers = [];
    this.onFinished = null;
    this.washed.clear();
    this.motes = [];
  }

  // The unit sheet with the backdrop's light laid over its pixels, built once per sheet per backdrop.
  private sheetFor(id: string): CanvasImageSource | undefined {
    const img = image(unitUrl(id));
    const wash = MOODS[this.background].wash;
    if (!img || !wash) return img;
    if (this.washedFor !== this.background) {
      this.washed.clear();
      this.washedFor = this.background;
    }
    let sheet = this.washed.get(id);
    if (!sheet) {
      sheet = document.createElement("canvas");
      sheet.width = img.width;
      sheet.height = img.height;
      const c = sheet.getContext("2d") as CanvasRenderingContext2D;
      c.drawImage(img, 0, 0);
      c.globalCompositeOperation = "source-atop";
      c.fillStyle = wash;
      c.fillRect(0, 0, sheet.width, sheet.height);
      this.washed.set(id, sheet);
    }
    return sheet;
  }

  private drawShadow(meta: SpriteMeta, x: number, y: number, fade: number): void {
    const { ctx } = this;
    const w = shadowWidth(meta);
    const h = Math.max(4, Math.round(w / 5));
    const cx = Math.round(x);
    const cy = Math.round(y);
    ctx.globalAlpha = fade;
    ctx.fillStyle = MOODS[this.background].shadow;
    // A stepped pixel ellipse, one rectangle per row.
    for (let row = 0; row < h; row++) {
      const t = (row + 0.5) / h * 2 - 1;
      const half = Math.round((w / 2) * Math.sqrt(1 - t * t));
      ctx.fillRect(cx - half, cy - Math.floor(h / 2) + row, half * 2, 1);
    }
    ctx.globalAlpha = 1;
  }

  private drawMotes(now: number, dt: number): void {
    const mote = MOODS[this.background].mote;
    if (!mote) return;
    if (this.motesFor !== this.background) {
      this.motesFor = this.background;
      this.motes = Array.from({ length: mote.count }, (_, i) => ({
        x: (i * 97) % VIEW_W, y: (i * 61) % VIEW_H, phase: i * 1.7, color: mote.colors[i % mote.colors.length],
      }));
    }
    const { ctx } = this;
    const step = dt / 1000;
    for (const m of this.motes) {
      m.y += mote.vy * step;
      if (m.y < -4) m.y += VIEW_H + 8;
      if (m.y > VIEW_H + 4) m.y -= VIEW_H + 8;
      const x = Math.round(m.x + Math.sin(now * 0.0012 + m.phase) * mote.sway);
      ctx.globalAlpha = 0.55 + 0.35 * Math.sin(now * 0.003 + m.phase);
      ctx.fillStyle = m.color;
      ctx.fillRect(x, Math.round(m.y), 1, 1);
    }
    ctx.globalAlpha = 1;
  }

  showBackdrop(background: BackgroundName, dim: number): void {
    this.background = background;
    this.dim = dim;
    this.scene = null;
    this.battle = null;
  }

  showBoard(scene: BoardScene): void {
    this.background = "hall";
    this.dim = 0.35;
    this.scene = scene;
    this.battle = null;
    // Built once per change of the board, not per frame.
    const items: SceneItem[] = [];
    scene.board.forEach((piece, slot) => {
      if (!piece) return;
      const { x, y } = slotPosition(0, slot);
      items.push({ piece, x, y, k: slot });
    });
    if (scene.benchVisible) {
      scene.bench.forEach((piece, i) => {
        if (piece) items.push({ piece, x: BENCH_X[i], y: BENCH_Y, k: i + BOARD_SLOTS });
      });
    }
    items.sort((a, b) => a.y - b.y);
    this.sceneItems = items;
  }

  playBattle(background: BackgroundName, mine: Team, theirs: Team, seed: number, onFinished: () => void): void {
    this.background = background;
    this.dim = 0;
    this.scene = null;
    this.battle = new Battle(mine, theirs, seed);
    this.accumulator = 0;
    this.overPause = 0;
    this.onFinished = onFinished;
    this.fx = [];
    this.numbers = [];
    const now = performance.now();
    this.visuals = this.battle.fighters.map((f) => ({
      f, meta: SPRITES[f.def.id], prevX: f.x, prevY: f.y,
      anim: "Idle", animStart: now - f.uid * 90, animLength: 0, shakeUntil: 0, bodyH: SPRITES[f.def.id]?.top ?? 50, diedAt: 0,
    }));
    this.drawOrder = this.visuals.slice();
  }

  // Skips to the end of the fight on screen.
  finishNow(): void {
    if (!this.battle) return;
    while (!this.battle.over) this.battle.step();
    for (const v of this.visuals) {
      v.prevX = v.f.x;
      v.prevY = v.f.y;
      if (!v.f.alive && v.diedAt === 0) v.diedAt = 1;
    }
    this.overPause = END_PAUSE_MS - 300;
  }

  private readonly frame = (now: number): void => {
    this.raf = requestAnimationFrame(this.frame);
    const dt = Math.min(100, now - this.lastFrame);
    this.lastFrame = now;
    if (this.battle) this.advance(dt, now);
    this.draw(now, dt);
  };

  private advance(dt: number, now: number): void {
    const battle = this.battle as Battle;
    this.accumulator += dt * this.speed;
    while (this.accumulator >= TICK_MS) {
      this.accumulator -= TICK_MS;
      if (battle.over) break;
      for (const v of this.visuals) {
        v.prevX = v.f.x;
        v.prevY = v.f.y;
      }
      const events = battle.step();
      for (const e of events) this.onEvent(e, now);
    }
    for (const v of this.visuals) this.settleAnim(v, now);
    if (battle.over) {
      this.overPause += dt;
      if (this.overPause >= END_PAUSE_MS && this.onFinished) {
        const done = this.onFinished;
        this.onFinished = null;
        done();
      }
    }
  }

  private play(v: Visual, anim: AnimName, length: number, now: number): void {
    v.anim = anim;
    v.animStart = now;
    v.animLength = length / this.speed;
  }

  private settleAnim(v: Visual, now: number): void {
    if (!v.f.alive) return;
    const oneShot = v.anim === "Attack" || v.anim === "Casting" || v.anim === "Hit";
    if (oneShot && now - v.animStart < v.animLength) return;
    const wanted: AnimName = v.f.moving && (v.meta.anims.Run?.count ?? 0) > 1 ? "Run" : "Idle";
    if (v.anim !== wanted) {
      v.anim = wanted;
      v.animStart = now;
      v.animLength = 0;
    }
  }

  private addFx(name: string, x: number, y: number, now: number): void {
    this.fx.push({ name, x, y, start: now });
  }

  private addNumber(x: number, y: number, n: number, color: string, big: boolean, now: number): void {
    this.numbers.push({ x: x + ((n * 7) % 13) - 6, y, n, color, big, start: now });
  }

  private onEvent(e: BattleEvent, now: number): void {
    switch (e.k) {
      case "attack":
        this.play(this.visuals[e.u], "Attack", 520, now);
        break;
      case "cast": {
        const v = this.visuals[e.u];
        this.play(v, "Casting", 620, now);
        this.addFx("buff", v.f.x, v.f.y - 12, now);
        sfx.play("cast");
        break;
      }
      case "hit": {
        const v = this.visuals[e.u];
        const y = v.f.y - v.bodyH / 2;
        this.addFx(e.magic ? "magicHit" : "hit", v.f.x, y, now);
        this.addNumber(v.f.x, v.f.y - v.bodyH, e.n, e.crit ? "#ffd84a" : e.magic ? "#b6e3ff" : "#ffffff", e.crit, now);
        v.shakeUntil = now + 120;
        if (v.anim === "Idle") this.play(v, "Hit", 180, now);
        if (e.crit) this.shakeUntil = now + 110;
        sfx.play(e.crit ? "crit" : e.magic ? "magic" : "hit");
        break;
      }
      case "heal": {
        const v = this.visuals[e.u];
        this.addFx("heal", v.f.x, v.f.y - v.bodyH / 2, now);
        this.addNumber(v.f.x, v.f.y - v.bodyH, e.n, "#7dffa0", false, now);
        sfx.play("heal");
        break;
      }
      case "shield": {
        const v = this.visuals[e.u];
        this.addFx("shield", v.f.x, v.f.y - v.bodyH / 2, now);
        break;
      }
      case "stun": {
        const v = this.visuals[e.u];
        this.addFx("spark", v.f.x, v.f.y - v.bodyH, now);
        break;
      }
      case "cleave":
        this.addFx("explosion", e.x, e.y - 24, now);
        this.shakeUntil = now + 160;
        break;
      case "leap": {
        const v = this.visuals[e.u];
        v.prevX = v.f.x;
        v.prevY = v.f.y;
        this.addFx("slash", v.f.x, v.f.y - v.bodyH / 2, now);
        break;
      }
      case "rally":
        for (const v of this.visuals) if (v.f.alive && v.f.side === e.side) this.addFx("buff", v.f.x, v.f.y - 14, now);
        break;
      case "die": {
        const v = this.visuals[e.u];
        v.diedAt = now;
        this.play(v, "Die", 620, now);
        this.addFx("death", v.f.x, v.f.y - 20, now);
        sfx.play("die");
        break;
      }
      case "overtime":
        this.shakeUntil = now + 300;
        break;
    }
  }

  private draw(now: number, dt: number): void {
    const { ctx } = this;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (now < this.shakeUntil) ctx.setTransform(1, 0, 0, 1, Math.round(Math.sin(now * 0.09) * 2), Math.round(Math.cos(now * 0.11)));
    const bg = image(assetUrl(`bg/${this.background}.png`));
    if (bg) ctx.drawImage(bg, 0, 0, VIEW_W, VIEW_H);
    else {
      ctx.fillStyle = "#14100c";
      ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    }
    if (this.dim > 0) {
      ctx.fillStyle = `rgba(10,7,5,${this.dim})`;
      ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    }
    if (this.scene) this.drawScene(this.scene, now);
    if (this.battle) this.drawBattle(this.battle, now);
    this.drawMotes(now, dt);
  }

  private drawPlate(x: number, y: number, on: boolean): void {
    const { ctx } = this;
    ctx.fillStyle = "rgba(8,5,3,0.5)";
    ctx.fillRect(x - 20, y - 5, 40, 11);
    ctx.fillRect(x - 26, y - 3, 52, 7);
    ctx.fillStyle = on ? "#e8b84a" : "rgba(232,184,74,0.55)";
    for (const dx of [-26, 23]) {
      ctx.fillRect(x + dx, y - 3, 3, 1);
      ctx.fillRect(x + dx, y + 3, 3, 1);
    }
    for (const dx of [-20, 17]) {
      ctx.fillRect(x + dx, y - 5, 3, 1);
      ctx.fillRect(x + dx, y + 5, 3, 1);
    }
  }

  private drawScene(scene: BoardScene, now: number): void {
    for (let slot = 0; slot < BOARD_SLOTS; slot++) {
      const { x, y } = slotPosition(0, slot);
      this.drawPlate(x, y, false);
    }
    if (scene.benchVisible) for (let i = 0; i < BENCH_X.length; i++) this.drawPlate(BENCH_X[i], BENCH_Y, false);
    for (const item of this.sceneItems) {
      const meta = SPRITES[item.piece.id];
      if (meta) this.drawShadow(meta, item.x, item.y, 1);
    }
    for (const item of this.sceneItems) {
      const meta = SPRITES[item.piece.id];
      const img = this.sheetFor(item.piece.id);
      if (!meta || !img) continue;
      const anim = meta.anims.Idle;
      const frame = Math.floor(((now + item.k * 137) / 1000 / Math.max(0.3, anim.duration)) * anim.count) % anim.count;
      this.drawFrame(img, meta, anim.start + frame, item.x, item.y, true);
      this.drawStars(item.x, item.y - meta.top - 8, item.piece.star);
    }
  }

  private drawFrame(img: CanvasImageSource, meta: SpriteMeta, index: number, x: number, y: number, flip: boolean): void {
    const { ctx } = this;
    const sx = (index % meta.cols) * meta.w;
    const sy = Math.floor(index / meta.cols) * meta.h;
    const px = Math.round(x);
    const py = Math.round(y);
    if (flip) {
      ctx.save();
      ctx.translate(px, py);
      ctx.scale(-1, 1);
      ctx.drawImage(img, sx, sy, meta.w, meta.h, -meta.ax, -meta.ay, meta.w, meta.h);
      ctx.restore();
    } else {
      ctx.drawImage(img, sx, sy, meta.w, meta.h, px - meta.ax, py - meta.ay, meta.w, meta.h);
    }
  }

  private drawStars(x: number, y: number, star: number): void {
    const { ctx } = this;
    if (star <= 1) return;
    ctx.fillStyle = "#1c1208";
    const width = star * 6 - 1;
    ctx.fillRect(Math.round(x - width / 2) - 1, y - 1, width + 2, 6);
    ctx.fillStyle = star >= 3 ? "#ff9c3f" : "#ffd84a";
    for (let i = 0; i < star; i++) ctx.fillRect(Math.round(x - width / 2) + i * 6, y, 5, 4);
  }

  private drawBattle(battle: Battle, now: number): void {
    const { ctx } = this;
    const alpha = battle.over ? 1 : this.accumulator / TICK_MS;
    this.drawOrder.sort((a, b) => a.f.y - b.f.y);
    for (const v of this.drawOrder) {
      if (!v.meta || (!v.f.alive && now - v.diedAt > 1100)) continue;
      const fade = v.f.alive ? 1 : Math.max(0, 1 - (now - v.diedAt) / 1100);
      this.drawShadow(v.meta, v.prevX + (v.f.x - v.prevX) * alpha, v.prevY + (v.f.y - v.prevY) * alpha, fade);
    }
    for (const v of this.drawOrder) {
      const { f, meta } = v;
      const img = this.sheetFor(f.def.id);
      if (!meta || !img) continue;
      if (!f.alive && now - v.diedAt > 1100) continue;
      const clip = meta.anims[v.anim] ?? meta.anims.Idle;
      let frame = 0;
      if (v.anim === "Idle" || v.anim === "Run") {
        const seconds = Math.max(0.3, clip.duration) / this.speed;
        frame = Math.floor((((now - v.animStart) / 1000) / seconds) * clip.count) % clip.count;
      } else {
        frame = Math.min(clip.count - 1, Math.floor(((now - v.animStart) / Math.max(1, v.animLength)) * clip.count));
      }
      const x = v.prevX + (f.x - v.prevX) * alpha + (now < v.shakeUntil ? Math.round(Math.sin(now * 0.14) * 2) : 0);
      const y = v.prevY + (f.y - v.prevY) * alpha;
      this.drawFrame(img, meta, clip.start + frame, x, y, f.side === 0);
      if (f.alive) this.drawBars(v, x, y, now);
    }
    this.drawShots(battle, now);
    this.drawFx(now);
    this.drawNumbers(now);
    if (battle.tick >= OVERTIME_TICK && !battle.over) {
      ctx.fillStyle = `rgba(180,30,20,${0.1 + 0.05 * Math.sin(now * 0.008)})`;
      ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    }
  }

  private drawBars(v: Visual, x: number, y: number, now: number): void {
    const { ctx } = this;
    const { f } = v;
    const width = 26;
    const left = Math.round(x - width / 2);
    const top = Math.round(y - v.bodyH - 6);
    ctx.fillStyle = "#120c0a";
    ctx.fillRect(left - 1, top - 1, width + 2, 7);
    const hp = Math.ceil((f.hp / f.maxHp) * width);
    ctx.fillStyle = f.side === 0 ? "#5fd35a" : "#e8483a";
    ctx.fillRect(left, top, hp, 3);
    if (f.shield > 0) {
      ctx.fillStyle = "#cfeeff";
      ctx.fillRect(left, top, Math.min(width, Math.ceil((f.shield / f.maxHp) * width)), 1);
    }
    ctx.fillStyle = "#4aa8ff";
    ctx.fillRect(left, top + 4, Math.ceil((f.mana / f.def.mana) * width), 1);
    this.drawStars(x, top - 7, f.star);
    if (f.stunned > 0) {
      ctx.fillStyle = "#ffe36b";
      for (let i = 0; i < 3; i++) ctx.fillRect(Math.round(x + Math.cos(now * 0.01 + i * 2.1) * 10), top - 3 + Math.round(Math.sin(now * 0.01 + i * 2.1) * 2), 2, 2);
    }
    if (f.rally > 0) {
      ctx.fillStyle = "#ff8a3c";
      ctx.fillRect(left + width + 2, top, 2, 5);
    }
  }

  private drawShots(battle: Battle, now: number): void {
    const { ctx } = this;
    for (const s of battle.shots) {
      const meta = FX[s.kind];
      const img = image(assetUrl(`fx/${s.kind}.png`));
      if (!meta || !img) continue;
      const frame = Math.floor((now / 1000) * meta.fps) % meta.count;
      const target = battle.fighters[s.target];
      const angle = Math.atan2(target.y - 22 - s.y, target.x - s.x);
      ctx.save();
      ctx.translate(Math.round(s.x), Math.round(s.y));
      if (s.kind === "arrow") ctx.rotate(angle);
      ctx.drawImage(img, (frame % meta.cols) * meta.w, Math.floor(frame / meta.cols) * meta.h, meta.w, meta.h, -meta.w / 2, -meta.h / 2, meta.w, meta.h);
      ctx.restore();
    }
  }

  private drawFx(now: number): void {
    const { ctx } = this;
    for (let i = this.fx.length - 1; i >= 0; i--) {
      const e = this.fx[i];
      const meta = FX[e.name];
      const img = image(assetUrl(`fx/${e.name}.png`));
      const frame = meta ? Math.floor(((now - e.start) / 1000) * meta.fps * this.speed) : 0;
      if (!meta || !img || frame >= meta.count) {
        this.fx[i] = this.fx[this.fx.length - 1];
        this.fx.pop();
        continue;
      }
      ctx.drawImage(img, (frame % meta.cols) * meta.w, Math.floor(frame / meta.cols) * meta.h, meta.w, meta.h, Math.round(e.x - meta.w / 2), Math.round(e.y - meta.h / 2), meta.w, meta.h);
    }
  }

  private drawNumbers(now: number): void {
    const { ctx } = this;
    const life = 700;
    for (let i = this.numbers.length - 1; i >= 0; i--) {
      const n = this.numbers[i];
      const age = (now - n.start) * this.speed;
      if (age >= life) {
        this.numbers[i] = this.numbers[this.numbers.length - 1];
        this.numbers.pop();
        continue;
      }
      const text = String(n.n);
      const scale = n.big ? 2 : 1;
      const width = text.length * 4 * scale - scale;
      const y = Math.round(n.y - (age / life) * 16);
      let x = Math.round(n.x - width / 2);
      for (let c = 0; c < text.length; c++) {
        const bits = DIGITS[text.charCodeAt(c) - 48];
        for (let b = 0; b < 15; b++) {
          if (bits[b] !== "1") continue;
          const bx = x + (b % 3) * scale;
          const by = y + Math.floor(b / 3) * scale;
          ctx.fillStyle = "#120c0a";
          ctx.fillRect(bx - 1, by - 1, scale + 2, scale + 2);
        }
        x += 4 * scale;
      }
      x = Math.round(n.x - width / 2);
      ctx.fillStyle = n.color;
      for (let c = 0; c < text.length; c++) {
        const bits = DIGITS[text.charCodeAt(c) - 48];
        for (let b = 0; b < 15; b++) if (bits[b] === "1") ctx.fillRect(x + (b % 3) * scale, y + Math.floor(b / 3) * scale, scale, scale);
        x += 4 * scale;
      }
    }
  }
}
