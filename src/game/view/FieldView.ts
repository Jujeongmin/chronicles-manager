import { sfx } from "../audio/sfx";
import { cjkFont, t, unitName, type TextKey } from "../i18n";
import { Battle, BOARD_COLS, BOARD_SLOTS, OVERTIME_TICK, TICKS_PER_SECOND, type BattleEvent, type Fighter, type Piece, type Team } from "../rules/battle";
import { FX, SPRITES, assetUrl, backgroundUrl, image, unitUrl, type BackgroundName, type SpriteMeta } from "./assets";

// Draws the 480x270 field. Everything per frame stays here, off React: React only hears about whole
// events (the fight ended). Images are shared; effects, numbers and draw lists are reused objects.

export const VIEW_W = 480;
export const VIEW_H = 270;
// Names are drawn on a second, finer canvas laid over the field: text at the field's 480x270 comes out
// broken once a phone stretches it by an uneven factor (4.3x on an iPhone 12 Pro). This many times finer.
const TEXT_SCALE = 4;
// The field is drawn at 480x270 on a canvas off the page, then copied this many times larger, pixel for
// pixel, to the canvas on the page, which the browser scales smoothly. Scaling the small canvas with
// image-rendering: pixelated by an uneven factor (the stage's fit scale) doubles some rows of pixels
// and not others, and the sprites look broken.
const PIXEL_SCALE = 3;

// Where the board stands while shopping: a plain grid on the left half, wider than the battle line so no
// unit hides another. Slots 0-2 are the front column, 3-5 the back one.
// Columns from the front (right) back, rows top to bottom, in field pixels (the stage is twice that).
// The middle row sits half a cell back, like hex tiles, so a tall unit does not stand right on top of
// the one behind it.
const SHOP_COL_X = [342, 282, 222, 162];
const SHOP_ROW_Y = [98, 146, 194];
const SHOP_ROW_SHIFT = [0, -30, 0];
export const SEAT_W = 60;
export const SEAT_H = 48;
export function shopSeat(slot: number): { x: number; y: number } {
  const row = Math.floor(slot / BOARD_COLS);
  return { x: SHOP_COL_X[slot % BOARD_COLS] + SHOP_ROW_SHIFT[row], y: SHOP_ROW_Y[row] };
}

// Item pips: components as plain squares, finished items framed in gold.
const ITEM_COLOR: Record<string, string> = { sword: "#e05a4a", bow: "#e0b64a", rod: "#6a8cff", tear: "#4ad0e0", vest: "#9aa4b4", belt: "#d07a3a" };
export function itemColor(id: string): string {
  const first = id.split("+")[0];
  return ITEM_COLOR[first] ?? "#ffffff";
}

const TICK_MS = 1000 / TICKS_PER_SECOND;
// An assassin's leap behind the enemy: it crouches for a moment, then jumps in an arc over the line.
// The rules move it in one tick; this only shows the way there.
const LEAP_CROUCH_MS = 110;
const LEAP_FLIGHT_MS = 330;
const LEAP_TRAIL = 4;
const END_PAUSE_MS = 1300;
const CUTIN_MS = 950;

// Per backdrop: ground shadow colour, a light wash laid over the units so they sit in that light, and
// the floating motes of the place.
interface Mood {
  shadow: string;
  wash: string | null;
  // Colour of the light that catches the top edges of units.
  light: [number, number, number];
  mote: { colors: string[]; vy: number; sway: number; count: number } | null;
}
const MOODS: Record<BackgroundName, Mood> = {
  midgard: { shadow: "rgba(22,30,8,0.5)", wash: "rgba(255,214,120,0.10)", light: [255, 236, 170], mote: { colors: ["#e8f07a", "#b8e05a"], vy: -4, sway: 6, count: 14 } },
  niflheim: { shadow: "rgba(14,22,44,0.5)", wash: "rgba(130,180,255,0.16)", light: [220, 240, 255], mote: { colors: ["#ffffff", "#d8ecff"], vy: 14, sway: 8, count: 26 } },
  muspelheim: { shadow: "rgba(44,8,2,0.55)", wash: "rgba(255,110,40,0.14)", light: [255, 170, 100], mote: { colors: ["#ffb347", "#ff6a2a", "#ffe08a"], vy: -16, sway: 5, count: 22 } },
  hall: { shadow: "rgba(14,6,2,0.55)", wash: "rgba(255,150,60,0.10)", light: [255, 196, 130], mote: null },
  title: { shadow: "rgba(0,0,0,0.5)", wash: null, light: [255, 255, 255], mote: null },
};

const TEAM_GLOW: [number, number, number][] = [[110, 230, 120], [255, 96, 80]];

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
  // Sheets face left; true draws the unit mirrored, facing right.
  faceRight: boolean;
  meta: SpriteMeta;
  prevX: number;
  prevY: number;
  anim: AnimName;
  animStart: number;
  animLength: number;
  shakeUntil: number;
  bodyH: number;
  diedAt: number;
  // Hit feel: a white flash and a short push away from the blow.
  flashUntil: number;
  kickUntil: number;
  kickDir: number;
  kickPower: number;
  // Where the unit was last drawn, for the bars and name laid over all the sprites afterwards.
  sx: number;
  sy: number;
  // A leap under way: where it took off and when (0: none).
  leapX: number;
  leapY: number;
  leapAt: number;
}

// Where a leaping unit is drawn: on the ground between take-off and landing (for its shadow), and how
// high above it (for the sprite). `t` is how far it is (0 crouching, 1 landed).
interface LeapPose {
  x: number;
  y: number;
  lift: number;
  t: number;
}

// Name tags over the fighters. The viewer's own champions: gold, on a plate with a gold edge and an
// arrow on top, always shown. The others: plain tinted text with a thin outline, and left out where
// they would cover a tag already drawn (the viewer's own are drawn first), so a crowd stays readable.
const tagFont = () => `10px "Neo둥근모", "NeoDunggeunmo", ${cjkFont()}sans-serif`;
const TAG_OWN = "#e8d9b0";
const TAG_MATE = "#bff0b4";
const TAG_FOE = "#ffb9ac";
const TAG_EDGE: [number, number][] = [[-1, 0], [1, 0], [0, -1], [0, 1]];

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
}

export class FieldView {
  private readonly ctx: CanvasRenderingContext2D;
  // The 480x270 canvas everything is drawn on (`ctx`), and the page canvas it is copied to.
  private readonly low: HTMLCanvasElement;
  private readonly screen: CanvasRenderingContext2D;
  // The finer canvas for names (see TEXT_SCALE), in field pixels through its transform.
  private readonly text: CanvasRenderingContext2D | null;
  private readonly canvas: HTMLCanvasElement;
  private readonly over: HTMLCanvasElement;
  // The field's width in its pixels (VIEW_W at 16:9, more on a wider screen), and how far the
  // 16:9 battle area is moved in from the left so it stays in the middle.
  private w = VIEW_W;
  private ox = 0;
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
  private shakePower = 2;
  // Hit-stop: the replay freezes for a few frames on a crit or a kill, within a budget per fight so the
  // replay still ends inside the battle phase the server set.
  private hitStopUntil = 0;
  private hitStopSpent = 0;
  private readonly flashSheets = new Map<string, HTMLCanvasElement>();
  // Unit sheets washed in the current backdrop's light. Only the current backdrop's are kept.
  private washed = new Map<string, HTMLCanvasElement>();
  private washedFor: BackgroundName | null = null;
  private motes: Mote[] = [];
  private motesFor: BackgroundName | null = null;
  // Which side of the fight is the viewer's own team (green), and when the fight may start moving.
  private mySide: 0 | 1 = 0;
  // The champions the viewer coaches (their own two of the team's four).
  private mine = new Set<string>();
  // Measured widths of the name tags, by name.
  // Boxes of the tags drawn this frame (x, y, width, height, flat), reused from frame to frame.
  private tagBoxes: number[] = [];
  private holdUntil = 0;
  // Per fighter: damage dealt and kills, for the post-fight board. Reset per fight.
  private dealt: number[] = [];
  private kills: number[] = [];
  // Caster-style call-outs: first blood, multi-kills, a side wiped out.
  private callout: { key: TextKey; mine: boolean; until: number } | null = null;
  // Skill cut-ins: each champion's first skill of a fight slides past in a band at the bottom.
  private cutins: { u: number; start: number }[] = [];
  private castSeen = new Set<number>();
  private firstBlood = false;
  // Board slots that just merged, glowing for a moment.
  private flashes: { slot: number; until: number }[] = [];
  private streak: { side: 0 | 1; count: number; at: number } | null = null;
  speed = 1;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    canvas.width = VIEW_W * PIXEL_SCALE;
    canvas.height = VIEW_H * PIXEL_SCALE;
    this.screen = canvas.getContext("2d") as CanvasRenderingContext2D;
    this.screen.imageSmoothingEnabled = false;
    this.low = document.createElement("canvas");
    this.low.width = VIEW_W;
    this.low.height = VIEW_H;
    this.ctx = this.low.getContext("2d") as CanvasRenderingContext2D;
    this.ctx.imageSmoothingEnabled = false;
    // The names layer: the canvas right after the field's in the page (App renders it), else one made here.
    const next = canvas.nextElementSibling;
    const over = next instanceof HTMLCanvasElement && next.classList.contains("field-text") ? next : document.createElement("canvas");
    over.className = "field field-text";
    over.width = VIEW_W * TEXT_SCALE;
    over.height = VIEW_H * TEXT_SCALE;
    if (over !== next) canvas.after(over);
    this.over = over;
    this.text = over.getContext("2d");
  }

  // A wider (or narrower) field: the background fills it, the battle stays centred.
  setWidth(width: number): void {
    const w = Math.max(VIEW_W, Math.round(width));
    if (w === this.w) return;
    this.w = w;
    this.ox = Math.round((w - VIEW_W) / 2);
    this.low.width = w;
    this.canvas.width = w * PIXEL_SCALE;
    this.over.width = w * TEXT_SCALE;
    this.ctx.imageSmoothingEnabled = false;
    this.screen.imageSmoothingEnabled = false;
    this.motesFor = null;
  }

  start(): void {
    this.lastFrame = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  destroy(): void {
    cancelAnimationFrame(this.raf);
    this.text?.setTransform(1, 0, 0, 1, 0, 0);
    this.text?.clearRect(0, 0, this.w * TEXT_SCALE, VIEW_H * TEXT_SCALE);
    this.battle = null;
    this.visuals = [];
    this.drawOrder = [];
    this.fx = [];
    this.numbers = [];
    this.onFinished = null;
    this.washed.clear();
    this.motes = [];
  }

  // The unit sheet as it should stand in the current place, built once per sheet, side and backdrop:
  //  - the place's light washed over it, and a rim of that light on every edge facing up, so the unit
  //    is lit by the same sky as the backdrop instead of pasted on it;
  //  - a one-pixel team glow outside the dark outline (green: yours, red: theirs), so the two sides read
  //    apart at a glance even in a crowd.
  private sheetFor(id: string, side: 0 | 1): CanvasImageSource | undefined {
    const img = image(unitUrl(id));
    const mood = MOODS[this.background];
    if (!img || !mood.wash) return img;
    if (this.washedFor !== this.background) {
      this.washed.clear();
      this.washedFor = this.background;
    }
    const key = `${id}|${side === this.mySide ? 0 : 1}`;
    let sheet = this.washed.get(key);
    if (!sheet) {
      sheet = document.createElement("canvas");
      const w = (sheet.width = img.width);
      const h = (sheet.height = img.height);
      const c = sheet.getContext("2d") as CanvasRenderingContext2D;
      c.drawImage(img, 0, 0);
      c.globalCompositeOperation = "source-atop";
      c.fillStyle = mood.wash;
      c.fillRect(0, 0, w, h);
      c.globalCompositeOperation = "source-over";
      const px = c.getImageData(0, 0, w, h);
      const d = px.data;
      const src = new Uint8ClampedArray(d);
      const alpha = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : src[(y * w + x) * 4 + 3]);
      const dark = (p: number) => src[p] + src[p + 1] + src[p + 2] < 110;
      const [lr, lg, lb] = mood.light;
      const [gr, gg, gb] = side === this.mySide ? TEAM_GLOW[0] : TEAM_GLOW[1];
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const p = (y * w + x) * 4;
          if (src[p + 3]) {
            // Rim light: a body pixel right under the outline's top edge.
            const above = (y - 1) * w + x;
            if (y > 1 && !dark(p) && alpha(x, y - 1) && dark(above * 4) && !alpha(x, y - 2)) {
              d[p] = (src[p] + lr) >> 1;
              d[p + 1] = (src[p + 1] + lg) >> 1;
              d[p + 2] = (src[p + 2] + lb) >> 1;
            }
          } else if (alpha(x - 1, y) || alpha(x + 1, y) || alpha(x, y - 1) || alpha(x, y + 1)) {
            d[p] = gr;
            d[p + 1] = gg;
            d[p + 2] = gb;
            d[p + 3] = 150;
          }
        }
      }
      c.putImageData(px, 0, 0);
      this.washed.set(key, sheet);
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
        x: (i * 97) % this.w, y: (i * 61) % VIEW_H, phase: i * 1.7, color: mote.colors[i % mote.colors.length],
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
    this.mySide = 0;
    this.battle = null;
    // Built once per change of the board, not per frame.
    const items: SceneItem[] = [];
    scene.board.forEach((piece, slot) => {
      if (!piece) return;
      const { x, y } = shopSeat(slot);
      items.push({ piece, x, y, k: slot });
    });
    items.sort((a, b) => a.y - b.y);
    this.sceneItems = items;
  }

  // Plays the fight between `left` and `right` exactly as the server computed it. The two teams stand
  // still for `holdMs` first, so the viewer can size up the other side; `skipMs` jumps into a fight
  // that is already under way (a page reload mid-battle).
  playBattle(background: BackgroundName, left: Team, right: Team, seed: number, onFinished: () => void, mySide: 0 | 1 = 0, holdMs = 0, skipMs = 0, mine: string[] = []): void {
    this.background = background;
    this.dim = 0;
    this.scene = null;
    this.mySide = mySide;
    this.mine = new Set(mine);
    this.holdUntil = performance.now() + Math.max(0, holdMs - skipMs);
    this.battle = new Battle(left, right, seed);
    this.dealt = this.battle.fighters.map(() => 0);
    this.kills = this.battle.fighters.map(() => 0);
    this.callout = null;
    this.firstBlood = false;
    this.streak = null;
    const skipTicks = Math.max(0, Math.floor((skipMs - holdMs) / TICK_MS));
    for (let i = 0; i < skipTicks && !this.battle.over; i++) this.battle.step();
    this.accumulator = 0;
    this.overPause = 0;
    this.onFinished = onFinished;
    this.fx = [];
    this.numbers = [];
    const now = performance.now();
    this.visuals = this.battle.fighters.map((f) => ({
      f, meta: SPRITES[f.def.id], prevX: f.x, prevY: f.y,
      anim: "Idle", animStart: now - f.uid * 90, animLength: 0, shakeUntil: 0, bodyH: SPRITES[f.def.id]?.top ?? 50, diedAt: 0, faceRight: f.side === 0,
      flashUntil: 0, kickUntil: 0, kickDir: 0, kickPower: 0, sx: f.x, sy: f.y, leapX: 0, leapY: 0, leapAt: 0,
    }));
    this.hitStopUntil = 0;
    this.hitStopSpent = 0;
    this.cutins = [];
    this.castSeen = new Set();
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
    if (now < this.holdUntil) return;
    if (now < this.hitStopUntil) return;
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
    for (const v of this.visuals) {
      this.settleAnim(v, now);
      this.settleFacing(v, battle);
    }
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

  // Face whoever the unit is fighting; while it walks with no target, face where it walks. A small dead
  // zone keeps a unit straight above or below its target from flipping every tick.
  private settleFacing(v: Visual, battle: Battle): void {
    const { f } = v;
    // In the air it faces where it lands.
    if (!f.alive || v.leapAt) return;
    const target = f.target >= 0 ? battle.fighters[f.target] : null;
    const dx = target && target.alive ? target.x - f.x : f.x - v.prevX;
    if (dx > 2) v.faceRight = true;
    else if (dx < -2) v.faceRight = false;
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

  private shake(now: number, ms: number, power: number): void {
    if (now + ms > this.shakeUntil || power > this.shakePower) {
      this.shakeUntil = Math.max(this.shakeUntil, now + ms);
      this.shakePower = Math.max(power, now < this.shakeUntil ? this.shakePower : 0);
    }
  }

  private hitStop(now: number, ms: number): void {
    const budget = 1000;
    if (this.hitStopSpent >= budget || now < this.hitStopUntil) return;
    const take = Math.min(ms, budget - this.hitStopSpent);
    this.hitStopSpent += take;
    this.hitStopUntil = now + take;
  }

  // The sheet in plain white, for the flash on a hit. One per unit sheet.
  private flashSheet(img: CanvasImageSource, key: string): HTMLCanvasElement {
    return this.tintSheet(img, key, "#ffffff");
  }

  // The sheet as a dark violet silhouette, for the shadow trail of a leap.
  private shadowSheet(img: CanvasImageSource, key: string): HTMLCanvasElement {
    return this.tintSheet(img, key, "#3a1f66");
  }

  // The sheet filled with one colour, kept per unit and colour (a handful of small canvases).
  private tintSheet(img: CanvasImageSource, id: string, color: string): HTMLCanvasElement {
    const key = `${id}|${color}`;
    let sheet = this.flashSheets.get(key);
    if (sheet) return sheet;
    sheet = document.createElement("canvas");
    const src = img as HTMLCanvasElement | HTMLImageElement;
    sheet.width = src.width;
    sheet.height = src.height;
    const c = sheet.getContext("2d") as CanvasRenderingContext2D;
    c.drawImage(img, 0, 0);
    c.globalCompositeOperation = "source-in";
    c.fillStyle = color;
    c.fillRect(0, 0, sheet.width, sheet.height);
    this.flashSheets.set(key, sheet);
    return sheet;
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
        if (!this.castSeen.has(e.u)) {
          this.castSeen.add(e.u);
          // One band per side at a time: a second one waits until the first has slid out.
          const busy = this.cutins.filter((c) => this.visuals[c.u].f.side === v.f.side && now - c.start < CUTIN_MS).length;
          this.cutins.push({ u: e.u, start: now + busy * (CUTIN_MS - 150) });
        }
        break;
      }
      case "hit": {
        if (e.by >= 0) this.dealt[e.by] += e.n;
        const v = this.visuals[e.u];
        const y = v.f.y - v.bodyH / 2;
        this.addFx(e.magic ? "magicHit" : "hit", v.f.x, y, now);
        this.addNumber(v.f.x, v.f.y - v.bodyH, e.n, e.crit ? "#ffd84a" : e.magic ? "#b6e3ff" : "#ffffff", e.crit, now);
        v.shakeUntil = now + 120;
        v.flashUntil = now + (e.crit ? 110 : 70);
        const by = e.by >= 0 ? this.visuals[e.by] : null;
        v.kickDir = by ? Math.sign(v.f.x - by.f.x) || (v.f.side === 0 ? -1 : 1) : 0;
        v.kickPower = e.crit ? 4 : 2;
        v.kickUntil = now + (e.crit ? 160 : 110);
        if (v.anim === "Idle") this.play(v, "Hit", 180, now);
        if (e.crit) {
          this.shake(now, 160, 3);
          this.hitStop(now, 55);
        }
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
        this.shake(now, 180, 3);
        break;
      case "leap": {
        const v = this.visuals[e.u];
        // prevX/prevY still hold where it stood before this tick: the take-off point.
        v.leapX = v.prevX;
        v.leapY = v.prevY;
        v.leapAt = now;
        v.prevX = v.f.x;
        v.prevY = v.f.y;
        v.faceRight = v.f.x > v.leapX;
        this.play(v, "Casting", LEAP_CROUCH_MS + LEAP_FLIGHT_MS, now);
        // Dust where it pushes off, the slash where it lands.
        this.addFx("spark", v.leapX, v.leapY - 6, now);
        this.fx.push({ name: "slash", x: v.f.x, y: v.f.y - v.bodyH / 2, start: now + LEAP_CROUCH_MS + LEAP_FLIGHT_MS - 40 });
        sfx.play("cast");
        break;
      }
      case "rally":
        for (const v of this.visuals) if (v.f.alive && v.f.side === e.side) this.addFx("buff", v.f.x, v.f.y - 14, now);
        break;
      case "die": {
        const v = this.visuals[e.u];
        v.diedAt = now;
        this.onKill(e.u, e.by, now);
        this.play(v, "Die", 620, now);
        this.addFx("death", v.f.x, v.f.y - 20, now);
        this.shake(now, 220, 4);
        this.hitStop(now, 90);
        sfx.play("die");
        break;
      }
      case "overtime":
        this.shakeUntil = now + 300;
        break;
    }
  }

  private draw(now: number, dt: number): void {
    const { ctx, text } = this;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (text) {
      text.setTransform(1, 0, 0, 1, 0, 0);
      text.clearRect(0, 0, this.w * TEXT_SCALE, VIEW_H * TEXT_SCALE);
    }
    let dx = 0;
    let dy = 0;
    if (now < this.shakeUntil) {
      dx = Math.round(Math.sin(now * 0.09) * this.shakePower);
      dy = Math.round(Math.cos(now * 0.11) * this.shakePower * 0.6);
    } else this.shakePower = 2;
    ctx.setTransform(1, 0, 0, 1, dx, dy);
    // The background covers the whole width (cropped top and bottom on a wide field).
    const bg = image(backgroundUrl(this.background));
    if (bg) {
      const k = Math.max(this.w / bg.width, VIEW_H / bg.height);
      const bw = bg.width * k;
      const bh = bg.height * k;
      ctx.drawImage(bg, Math.round((this.w - bw) / 2), Math.round((VIEW_H - bh) / 2), Math.round(bw), Math.round(bh));
    } else {
      ctx.fillStyle = "#14100c";
      ctx.fillRect(0, 0, this.w, VIEW_H);
    }
    if (this.dim > 0) {
      ctx.fillStyle = `rgba(10,7,5,${this.dim})`;
      ctx.fillRect(0, 0, this.w, VIEW_H);
    }
    // Boards and battles in the middle 16:9.
    ctx.setTransform(1, 0, 0, 1, dx + this.ox, dy);
    text?.setTransform(TEXT_SCALE, 0, 0, TEXT_SCALE, (dx + this.ox) * TEXT_SCALE, dy * TEXT_SCALE);
    if (this.scene) this.drawScene(this.scene, now);
    if (this.battle) this.drawBattle(this.battle, now);
    ctx.setTransform(1, 0, 0, 1, dx, dy);
    this.drawMotes(now, dt);
    this.screen.drawImage(this.low, 0, 0, this.w * PIXEL_SCALE, VIEW_H * PIXEL_SCALE);
  }

  // A floor tile: a stepped octagon with a lit top edge; the front column is edged in red (it faces
  // the enemy), occupied tiles glow gold.
  private drawPlate(x: number, y: number, on: boolean, front: boolean): void {
    const { ctx } = this;
    const w = 26;
    const h = 8;
    ctx.fillStyle = "rgba(10,6,3,0.66)";
    ctx.fillRect(x - w + 4, y - h, (w - 4) * 2, h * 2);
    ctx.fillRect(x - w, y - h + 3, w * 2, h * 2 - 6);
    ctx.fillStyle = on ? "rgba(255,214,120,0.16)" : "rgba(255,230,180,0.05)";
    ctx.fillRect(x - w + 5, y - h + 1, (w - 5) * 2, h * 2 - 2);
    ctx.fillStyle = on ? "#e8b84a" : front ? "rgba(220,90,70,0.85)" : "rgba(232,184,74,0.55)";
    ctx.fillRect(x - w + 4, y - h, (w - 4) * 2, 1);
    ctx.fillRect(x - w + 4, y + h - 1, (w - 4) * 2, 1);
    ctx.fillRect(x - w, y - h + 3, 1, h * 2 - 6);
    ctx.fillRect(x + w - 1, y - h + 3, 1, h * 2 - 6);
    ctx.fillRect(x - w + 1, y - h + 1, 3, 1);
    ctx.fillRect(x + w - 4, y - h + 1, 3, 1);
    ctx.fillRect(x - w + 1, y + h - 2, 3, 1);
    ctx.fillRect(x + w - 4, y + h - 2, 3, 1);
  }

  private drawScene(scene: BoardScene, now: number): void {
    for (let slot = 0; slot < BOARD_SLOTS; slot++) {
      const { x, y } = shopSeat(slot);
      this.drawPlate(x, y, Boolean(scene.board[slot]), slot % BOARD_COLS === 0);
    }
    for (const item of this.sceneItems) {
      const meta = SPRITES[item.piece.id];
      if (meta) this.drawShadow(meta, item.x, item.y, 1);
    }
    for (const item of this.sceneItems) {
      const meta = SPRITES[item.piece.id];
      const img = this.sheetFor(item.piece.id, 0);
      if (!meta || !img) continue;
      const anim = meta.anims.Idle;
      const frame = Math.floor(((now + item.k * 137) / 1000 / Math.max(0.3, anim.duration)) * anim.count) % anim.count;
      this.drawFrame(img, meta, anim.start + frame, item.x, item.y, true);
      this.drawStars(item.x, item.y - meta.top - 8, item.piece.star);
      this.drawItems(item.x, item.y + 5, item.piece.items);
    }
    this.drawFlashes(now);
  }

  private drawFrame(img: CanvasImageSource, meta: SpriteMeta, index: number, x: number, y: number, flip: boolean): void {
    const { ctx } = this;
    const sx = (index % meta.cols) * meta.w;
    const sy = Math.floor(index / meta.cols) * meta.h;
    const px = Math.round(x);
    const py = Math.round(y);
    // `flip` asks for the unit to face right; a sheet drawn facing right already needs no mirror.
    if (flip !== Boolean(meta.facesRight)) {
      ctx.save();
      ctx.translate(px, py);
      ctx.scale(-1, 1);
      ctx.drawImage(img, sx, sy, meta.w, meta.h, -meta.ax, -meta.ay, meta.w, meta.h);
      ctx.restore();
    } else {
      ctx.drawImage(img, sx, sy, meta.w, meta.h, px - meta.ax, py - meta.ay, meta.w, meta.h);
    }
  }

  // Kills are only counted (for the damage board); no announcer text over the fight.
  private onKill(_victim: number, by: number, _now: number): void {
    if (by >= 0) this.kills[by]++;
  }

  private drawCutins(now: number): void {
    const { ctx } = this;
    const bandH = 34;
    const bandW = 196;
    const top = VIEW_H - bandH - 12;
    this.cutins = this.cutins.filter((c) => now - c.start < CUTIN_MS);
    for (const c of this.cutins) {
      const age = now - c.start;
      if (age < 0) continue;
      const v = this.visuals[c.u];
      const mine = v.f.side === this.mySide;
      // Slide in (150ms), hold, slide out (150ms), stepped like the sprites.
      const inK = Math.min(1, age / 150);
      const outK = Math.min(1, Math.max(0, (CUTIN_MS - age) / 150));
      const k = Math.round(Math.min(inK, outK) * 6) / 6;
      // From the field's real edges (the battle area is moved in by ox on a wide field).
      const x = mine ? Math.round(-this.ox - bandW + k * (bandW + 8)) : Math.round(VIEW_W + this.ox - k * (bandW + 8));
      // The band: dark plate, team-coloured edge and stripes.
      ctx.fillStyle = "rgba(10, 6, 4, 0.88)";
      ctx.fillRect(x, top, bandW, bandH);
      ctx.fillStyle = mine ? "#5aa8ff" : "#ff6a5a";
      ctx.fillRect(x, top, bandW, 2);
      ctx.fillRect(x, top + bandH - 2, bandW, 2);
      ctx.fillRect(mine ? x + bandW - 3 : x, top, 3, bandH);
      ctx.fillStyle = mine ? "rgba(90, 168, 255, 0.18)" : "rgba(255, 106, 90, 0.18)";
      for (let i = 0; i < 4; i++) ctx.fillRect(x + (mine ? bandW - 22 - i * 9 : 10 + i * 9), top + 2, 4, bandH - 4);
      // Head and shoulders of the champion, clipped to the band.
      const img = this.sheetFor(v.f.def.id, v.f.side);
      if (img && v.meta) {
        const clip = v.meta.anims.Casting ?? v.meta.anims.Idle;
        const frame = clip.start + Math.min(clip.count - 1, Math.floor((age / CUTIN_MS) * clip.count));
        const px = mine ? x + 26 : x + bandW - 26;
        ctx.save();
        ctx.beginPath();
        ctx.rect(x + 2, top + 2, bandW - 4, bandH - 4);
        ctx.clip();
        this.drawFrame(img, v.meta, frame, px, top + bandH + Math.round(v.meta.top * 0.45), mine);
        ctx.restore();
      }
      // Champion name and skill name.
      const name = unitName(v.f.def.id);
      const skill = t(`skill_${v.f.def.skill.kind}` as TextKey);
      ctx.textBaseline = "top";
      ctx.textAlign = mine ? "left" : "right";
      const tx = mine ? x + 52 : x + bandW - 52;
      ctx.font = `13px "Neo둥근모", "NeoDunggeunmo", ${cjkFont()}sans-serif`;
      ctx.fillStyle = "#120c08";
      ctx.fillText(skill, tx + 1, top + 5 + 1);
      ctx.fillStyle = "#ffe08a";
      ctx.fillText(skill, tx, top + 5);
      ctx.font = tagFont();
      ctx.fillStyle = "#efe0bd";
      ctx.fillText(name, tx, top + 21);
    }
    ctx.textAlign = "left";
  }

  private drawCallout(now: number): void {
    const c = this.callout;
    if (!c || now > c.until) return;
    const { ctx } = this;
    const age = 1 - (c.until - now) / 1400;
    ctx.save();
    ctx.globalAlpha = age > 0.8 ? (1 - age) / 0.2 : 1;
    ctx.font = `${age < 0.08 ? 26 : 22}px "Neo둥근모", "NeoDunggeunmo", ${cjkFont()}sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const text = t(c.key);
    ctx.fillStyle = "#120c08";
    for (const [dx, dy] of [[-2, 0], [2, 0], [0, -2], [0, 2], [0, 3]]) ctx.fillText(text, VIEW_W / 2 + dx, 70 + dy);
    ctx.fillStyle = c.mine ? "#ffe08a" : "#ff8a77";
    ctx.fillText(text, VIEW_W / 2, 70);
    ctx.restore();
  }

  // A burst of light on a board slot (a merge landed there).
  flashSlot(slot: number): void {
    this.flashes.push({ slot, until: performance.now() + 900 });
  }

  private drawFlashes(now: number): void {
    const { ctx } = this;
    this.flashes = this.flashes.filter((f) => f.until > now);
    for (const f of this.flashes) {
      const { x, y } = shopSeat(f.slot);
      const k = 1 - (f.until - now) / 900;
      const r = Math.round(8 + k * 26);
      ctx.globalAlpha = 1 - k;
      ctx.fillStyle = "#ffe08a";
      ctx.fillRect(x - r, y - 30 - r / 2, r * 2, 2);
      ctx.fillRect(x - r, y - 30 + r / 2, r * 2, 2);
      ctx.fillRect(x - r, y - 30 - r / 2, 2, r);
      ctx.fillRect(x + r - 2, y - 30 - r / 2, 2, r);
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + k;
        ctx.fillRect(Math.round(x + Math.cos(a) * r * 1.2), Math.round(y - 30 + Math.sin(a) * r * 0.8), 2, 2);
      }
      ctx.globalAlpha = 1;
    }
  }

  // Damage and kills per fighter of the fight on screen so far.
  battleStats(): { id: string; side: 0 | 1; star: number; damage: number; kills: number }[] {
    if (!this.battle) return [];
    return this.battle.fighters.map((f, i) => ({ id: f.def.id, side: f.side, star: f.star, damage: this.dealt[i] ?? 0, kills: this.kills[i] ?? 0 }));
  }

  // The fight on screen has played to its end.
  get finished(): boolean {
    return Boolean(this.battle?.over);
  }

  get viewerSide(): 0 | 1 {
    return this.mySide;
  }

  private drawItems(x: number, y: number, items: string[] | undefined): void {
    if (!items || items.length === 0) return;
    const { ctx } = this;
    const left = Math.round(x - (items.length * 5 - 1) / 2);
    items.forEach((it, i) => {
      const finished = it.includes("+");
      ctx.fillStyle = finished ? "#ffd84a" : "#120c0a";
      ctx.fillRect(left + i * 5 - 1, y - 1, 6, 6);
      ctx.fillStyle = itemColor(it);
      ctx.fillRect(left + i * 5, y, 4, 4);
    });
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

  // The pose of a unit in the middle of a leap, or null when it is not leaping.
  private leapPose(v: Visual, now: number): LeapPose | null {
    if (!v.leapAt) return null;
    const age = now - v.leapAt;
    if (age >= LEAP_CROUCH_MS + LEAP_FLIGHT_MS || !v.f.alive) {
      v.leapAt = 0;
      return null;
    }
    const raw = Math.max(0, (age - LEAP_CROUCH_MS) / LEAP_FLIGHT_MS);
    // Eased, and stepped like the sprites' own frames.
    const t = Math.round((raw < 0.5 ? 2 * raw * raw : 1 - 2 * (1 - raw) * (1 - raw)) * 12) / 12;
    const dist = Math.hypot(v.f.x - v.leapX, v.f.y - v.leapY);
    const height = Math.min(70, 18 + dist * 0.28);
    return {
      x: v.leapX + (v.f.x - v.leapX) * t,
      y: v.leapY + (v.f.y - v.leapY) * t,
      lift: Math.round(4 * height * t * (1 - t)) - (age < LEAP_CROUCH_MS ? -2 : 0),
      t,
    };
  }

  private drawBattle(battle: Battle, now: number): void {
    const { ctx } = this;
    const alpha = battle.over ? 1 : this.accumulator / TICK_MS;
    this.drawOrder.sort((a, b) => a.f.y - b.f.y);
    for (const v of this.drawOrder) {
      if (!v.meta || (!v.f.alive && now - v.diedAt > 1100)) continue;
      const fade = v.f.alive ? 1 : Math.max(0, 1 - (now - v.diedAt) / 1100);
      const pose = this.leapPose(v, now);
      if (pose) this.drawShadow(v.meta, pose.x, pose.y, 1 - Math.min(0.6, pose.lift / 80));
      else this.drawShadow(v.meta, v.prevX + (v.f.x - v.prevX) * alpha, v.prevY + (v.f.y - v.prevY) * alpha, fade);
    }
    for (const v of this.drawOrder) {
      const { f, meta } = v;
      const img = this.sheetFor(f.def.id, f.side);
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
      const kick = now < v.kickUntil ? Math.round(v.kickDir * v.kickPower * ((v.kickUntil - now) / 160)) : 0;
      let x = v.prevX + (f.x - v.prevX) * alpha + (now < v.shakeUntil ? Math.round(Math.sin(now * 0.14) * 2) : 0) + kick;
      let y = v.prevY + (f.y - v.prevY) * alpha;
      const pose = this.leapPose(v, now);
      if (pose) {
        x = Math.round(pose.x);
        y = Math.round(pose.y - pose.lift);
        // A fading trail of afterimages behind it while it is in the air.
        if (pose.t > 0 && pose.t < 1) {
          for (let i = LEAP_TRAIL; i >= 1; i--) {
            const back = Math.max(0, pose.t - i * 0.09);
            const dist = Math.hypot(f.x - v.leapX, f.y - v.leapY);
            const height = Math.min(70, 18 + dist * 0.28);
            const tx = v.leapX + (f.x - v.leapX) * back;
            const ty = v.leapY + (f.y - v.leapY) * back - 4 * height * back * (1 - back);
            ctx.globalAlpha = 0.62 - i * 0.12;
            this.drawFrame(this.shadowSheet(img, f.def.id), meta, clip.start + frame, Math.round(tx), Math.round(ty), v.faceRight);
          }
          ctx.globalAlpha = 1;
        }
      }
      this.drawFrame(img, meta, clip.start + frame, x, y, v.faceRight);
      if (now < v.flashUntil && f.alive) {
        // Half-strength white over the frame: the blow lands visibly without hiding the sprite.
        this.ctx.globalAlpha = 0.65;
        this.drawFrame(this.flashSheet(img, f.def.id), meta, clip.start + frame, x, y, v.faceRight);
        this.ctx.globalAlpha = 1;
      }
      v.sx = x;
      v.sy = y;
    }
    // Bars and names after every sprite, so a unit standing in front never hides them. The viewer's
    // own champions first, so their tags always find room.
    // Every bar first, then names above them, so no bar cuts through a name. Only the viewer's own
    // champions are named on the field (the side lists name everyone); more names were a jumble.
    for (const v of this.drawOrder) if (v.f.alive && v.meta) this.drawBars(v, v.sx, v.sy, now);
    this.tagBoxes.length = 0;
    for (const v of this.drawOrder) {
      if (!v.f.alive || !v.meta || !this.owns(v.f)) continue;
      this.drawTag(unitName(v.f.def.id), Math.round(v.sx), Math.round(v.sy - v.bodyH - 6) - 2, TAG_OWN, true, now);
    }
    ctx.textAlign = "left";
    this.drawShots(battle, now);
    this.drawFx(now);
    this.drawNumbers(now);
    this.drawCallout(now);
    this.drawCutins(now);
    if (battle.tick >= OVERTIME_TICK && !battle.over) {
      ctx.fillStyle = `rgba(180,30,20,${0.1 + 0.05 * Math.sin(now * 0.008)})`;
      ctx.fillRect(-this.ox, 0, this.w, VIEW_H);
    }
  }

  private drawBars(v: Visual, x: number, y: number, now: number): void {
    const { ctx } = this;
    const { f } = v;
    const width = 26;
    const left = Math.round(x - width / 2);
    const top = Math.round(y - v.bodyH - 6);
    const own = this.owns(f);
    if (own) {
      ctx.fillStyle = TAG_OWN;
      ctx.fillRect(left - 2, top - 2, width + 4, 9);
    }
    ctx.fillStyle = "#120c0a";
    ctx.fillRect(left - 1, top - 1, width + 2, 7);
    const hp = Math.ceil((f.hp / f.maxHp) * width);
    ctx.fillStyle = f.side === this.mySide ? "#5fd35a" : "#e8483a";
    ctx.fillRect(left, top, hp, 3);
    if (f.shield > 0) {
      ctx.fillStyle = "#cfeeff";
      ctx.fillRect(left, top, Math.min(width, Math.ceil((f.shield / f.maxHp) * width)), 1);
    }
    ctx.fillStyle = "#4aa8ff";
    ctx.fillRect(left, top + 4, Math.ceil((f.mana / f.def.mana) * width), 1);
    this.drawStars(x, top - 7, f.star);
    this.drawItems(x, top + 7, f.items);
    if (f.stunned > 0) {
      ctx.fillStyle = "#ffe36b";
      for (let i = 0; i < 3; i++) ctx.fillRect(Math.round(x + Math.cos(now * 0.01 + i * 2.1) * 10), top - 3 + Math.round(Math.sin(now * 0.01 + i * 2.1) * 2), 2, 2);
    }
    if (f.rally > 0) {
      ctx.fillStyle = "#ff8a3c";
      ctx.fillRect(left + width + 2, top, 2, 5);
    }
  }

  private owns(f: Fighter): boolean {
    return f.side === this.mySide && this.mine.has(f.def.id);
  }

  // A fighter's name above its bars; the viewer's own champions also get a bobbing arrow on top.
  private drawTag(name: string, x: number, bottom: number, color: string, own: boolean, now: number): void {
    // On the finer canvas when there is one (crisp letters on a phone), else on the field itself.
    const ctx = this.text ?? this.ctx;
    ctx.font = tagFont();
    // Measured every time: a width taken before the web font arrived would stay wrong.
    const width = Math.ceil(ctx.measureText(name).width) + 6;
    const left = x - Math.floor(width / 2);
    let top = bottom - 12;
    if (!own && this.tagCovers(left, top, width, 12)) return;
    // Two of the viewer's champions side by side: the later name steps up above the earlier.
    for (let i = 0; own && i < 3 && this.tagCovers(left - 1, top - 6, width + 2, 20); i++) top -= 15;
    this.tagBoxes.push(left, top, width, 12);
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    if (!own) {
      ctx.fillStyle = "#120c0a";
      for (const [dx, dy] of TAG_EDGE) ctx.fillText(name, x + dx, top + 1 + dy);
      ctx.fillStyle = color;
      ctx.fillText(name, x, top + 1);
      return;
    }
    // The plate a little see-through, so the sprite behind it still shows; the letters solid.
    ctx.globalAlpha = 0.8;
    ctx.fillStyle = TAG_OWN;
    ctx.fillRect(left - 1, top - 1, width + 2, 14);
    ctx.fillStyle = "#241606";
    ctx.fillRect(left, top, width, 12);
    ctx.globalAlpha = 1;
    ctx.fillStyle = color;
    ctx.fillText(name, x, top + 1);
    const tip = top - 3 + (Math.floor(now / 300) % 2);
    for (let row = 0; row < 5; row++) {
      ctx.fillStyle = "#120c0a";
      ctx.fillRect(x - 5 + row, tip - 5 + row, 11 - row * 2, 2);
      ctx.fillStyle = TAG_OWN;
      ctx.fillRect(x - 4 + row, tip - 5 + row, 9 - row * 2, 1);
    }
  }

  // Whether a tag at this box would cover one already drawn this frame.
  private tagCovers(left: number, top: number, width: number, height: number): boolean {
    const b = this.tagBoxes;
    for (let i = 0; i < b.length; i += 4) {
      if (left < b[i] + b[i + 2] && b[i] < left + width && top < b[i + 1] + b[i + 3] && b[i + 1] < top + height) return true;
    }
    return false;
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
      // An effect timed for later (a leap's landing) waits.
      if (now < e.start) continue;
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
      // A crit lands big and settles: three times size for its first instant, then two.
      const scale = n.big ? (age < 110 ? 3 : 2) : 1;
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
