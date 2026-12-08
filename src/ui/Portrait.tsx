import { useEffect, useRef } from "react";
import { image, preload, SPRITES, unitUrl, type SpriteMeta } from "../game/view/assets";

// Room kept free on every side of the body inside a portrait box.
const MARGIN = 8;

// The unit's first idle frame, drawn once on a small canvas (no per-frame work for a card).
// The standing body (its measured idle box, not the sheet's widest swing) is centred in the box with
// MARGIN around it, drawn at `scale` when that fits, else at the largest half step that does, never
// below 1:1 (smaller would smear the pixels).
// `bust`: for a box too small for the whole body, the whole body shrunk to fit (in quarter steps,
// never under a third) and centred, instead of a 1:1 crop that cuts it off.
// `head`: at 1:1 in a small box, the top of the body (head and shoulders) instead of its middle.
export function Portrait({ id, width, height, scale, bust, head }: { id: string; width: number; height: number; scale: number; bust?: boolean; head?: boolean }) {
  const meta = SPRITES[id];
  if (!meta) return <div style={{ width, height }} />;
  const box = meta.idle ?? { left: meta.ax, right: meta.w - meta.ax, top: meta.top, bottom: 0 };
  const bodyW = box.left + box.right;
  const bodyH = box.top + box.bottom;
  const fit = Math.min(scale, (width - MARGIN * 2) / bodyW, (height - MARGIN * 2) / bodyH);
  const k = bust && fit < 1 ? Math.max(0.33, Math.floor(fit * 4) / 4) : Math.max(1, Math.floor(fit * 2) / 2);
  // Body box centred; the feet anchor follows from it.
  const footX = Math.round(width / 2 - ((box.right - box.left) / 2) * k);
  const footY = head ? Math.round(3 + box.top * k) : Math.round(height / 2 + ((box.top - box.bottom) / 2) * k);
  return (
    <div className="portrait" style={{ width, height }}>
      <Frame id={id} meta={meta} k={k} left={footX - meta.ax * k} top={footY - meta.ay * k} />
    </div>
  );
}

// The frame is copied pixel for pixel at a whole multiple at least twice the size it is shown, and the
// browser scales that down smoothly. A CSS sprite with image-rendering: pixelated at 1.5x, times the
// stage's own fit scale, doubles some rows of pixels and not others, and the figure looks broken.
function Frame({ id, meta, k, left, top }: { id: string; meta: SpriteMeta; k: number; left: number; top: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const n = Math.max(2, Math.ceil(k * 2));
  useEffect(() => {
    const url = unitUrl(id);
    let live = true;
    const draw = () => {
      const img = image(url);
      const c = ref.current;
      if (!live || !img || !c) return;
      const ctx = c.getContext("2d");
      if (!ctx) return;
      ctx.imageSmoothingEnabled = false;
      ctx.clearRect(0, 0, c.width, c.height);
      ctx.drawImage(img, 0, 0, meta.w, meta.h, 0, 0, meta.w * n, meta.h * n);
    };
    if (image(url)) draw();
    else void preload([url]).then(draw);
    return () => {
      live = false;
    };
  }, [id, meta, n]);
  return (
    <canvas
      ref={ref}
      width={meta.w * n}
      height={meta.h * n}
      style={{ position: "absolute", left, top, width: meta.w * k, height: meta.h * k, imageRendering: "auto" }}
    />
  );
}
