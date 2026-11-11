import { SPRITES, unitUrl } from "../game/view/assets";

// Room kept free on every side of the body inside a portrait box.
const MARGIN = 8;

// The unit's first idle frame, as a CSS sprite: no canvas or per-frame work for a card.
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
      <div
        style={{
          position: "absolute",
          left: footX - meta.ax * k,
          top: footY - meta.ay * k,
          width: meta.w * k,
          height: meta.h * k,
          backgroundImage: `url(${unitUrl(id)})`,
          backgroundSize: `${meta.w * meta.cols * k}px auto`,
          backgroundRepeat: "no-repeat",
          imageRendering: "pixelated",
        }}
      />
    </div>
  );
}
