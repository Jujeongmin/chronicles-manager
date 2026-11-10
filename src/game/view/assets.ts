import fxJson from "../data/fx.json";
import spritesJson from "../data/sprites.json";
import { COMPONENTS, combine } from "../rules/items";
import { UNITS } from "../rules/units";

const ITEM_IDS: string[] = [...COMPONENTS, ...COMPONENTS.flatMap((a, i) => COMPONENTS.slice(i).map((b) => combine(a, b)))];

export interface SpriteMeta {
  file: string;
  // Most sheets face left; Nine Chronicles player-side art faces right.
  facesRight?: boolean;
  w: number;
  h: number;
  cols: number;
  ax: number;
  ay: number;
  // Feet to top of the head in the first idle frame, and body width near the feet.
  top: number;
  girth: number;
  // Opaque box of the first idle frame, as distances from the feet.
  idle?: { left: number; right: number; top: number; bottom: number };
  anims: Record<string, { start: number; count: number; duration: number }>;
}

export interface FxMeta {
  w: number;
  h: number;
  cols: number;
  count: number;
  fps: number;
}

export const SPRITES = spritesJson as Record<string, SpriteMeta>;
export const FX = fxJson as Record<string, FxMeta>;

export const BACKGROUNDS = ["midgard", "niflheim", "muspelheim", "hall", "title"] as const;
export type BackgroundName = (typeof BACKGROUNDS)[number];

// File per backdrop. A changed picture gets a new name: the deployed server keeps serving old ones.
const BACKGROUND_FILES: Record<BackgroundName, string> = {
  midgard: "bg/midgard_v2.png",
  niflheim: "bg/niflheim_v2.png",
  muspelheim: "bg/muspelheim_v2.png",
  hall: "bg/hall_v2.png",
  title: "art/title_v1.webp",
};

export function backgroundUrl(name: BackgroundName): string {
  return assetUrl(BACKGROUND_FILES[name]);
}

// Full-resolution illustrations shown as page images (not on the 480x270 field). Kept under 100KB each:
// the deployed gateway re-encodes bigger images to a 256-colour PNG.
export const TITLE_ART = "art/title_v1.webp";
export const LOADING_ART = "art/loading_v1.webp";

export function assetUrl(path: string): string {
  return `${import.meta.env.BASE_URL}assets/${path}`;
}

// Item icons, from Nine Chronicles equipment art. As a CSS background for an element of any size.
export function itemIcon(id: string): { backgroundImage: string; backgroundSize: string } {
  return { backgroundImage: `url(${itemUrl(id)})`, backgroundSize: "cover" };
}

// Item icons, from Nine Chronicles equipment art.
export function itemUrl(id: string): string {
  return assetUrl(`items/${id.replace("+", "_")}_v1.webp`);
}

export function unitUrl(id: string): string {
  return assetUrl(`units/${SPRITES[id]?.file ?? `${id}.png`}`);
}

// One decoded image per file for the whole session, shared by every fighter that shows it.
const images = new Map<string, HTMLImageElement>();

export function image(url: string): HTMLImageElement | undefined {
  return images.get(url);
}

// One request per file, however many callers ask for it (the loading cinematic asks first).
const loading = new Map<string, Promise<void>>();

function load(url: string): Promise<void> {
  let pending = loading.get(url);
  if (pending) return pending;
  pending = new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      images.set(url, img);
      resolve();
    };
    img.onerror = () => {
      console.warn("[assets] could not load", url);
      resolve();
    };
    img.src = url;
  });
  loading.set(url, pending);
  return pending;
}

export function preload(urls: string[]): Promise<void> {
  return Promise.all(urls.map(load)).then(() => undefined);
}

export async function preloadAll(onProgress: (done: number, total: number) => void): Promise<void> {
  const urls = [
    ...UNITS.map((u) => unitUrl(u.id)),
    ...Object.keys(FX).map((name) => assetUrl(`fx/${name}.png`)),
    ...BACKGROUNDS.map(backgroundUrl),
    ...ITEM_IDS.map(itemUrl),
  ];
  let done = 0;
  await Promise.all(
    urls.map(async (url) => {
      await load(url);
      onProgress(++done, urls.length);
    }),
  );
}
