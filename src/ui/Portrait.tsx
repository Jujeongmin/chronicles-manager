import { SPRITES, unitUrl } from "../game/view/assets";

// The unit's first idle frame, as a CSS sprite: no canvas or per-frame work for a card.
// Drawn at `scale` only when the body fits the box with room to spare, otherwise 1:1 (smaller would
// smear the pixels). The sheet is as wide as the widest swing; standing, a unit is about 70% of that.
export function Portrait({ id, width, height, scale }: { id: string; width: number; height: number; scale: number }) {
  const meta = SPRITES[id];
  if (!meta) return <div style={{ width, height }} />;
  const fit = Math.min(scale, (height - 18) / meta.top, (width - 10) / (meta.w * 0.7));
  const k = Math.max(1, Math.floor(fit * 2) / 2);
  const sheetW = meta.w * meta.cols * k;
  const left = width / 2 - meta.ax * k;
  const top = height - 6 - meta.ay * k;
  return (
    <div className="portrait" style={{ width, height }}>
      <div
        style={{
          position: "absolute", left, top,
          width: meta.w * k, height: meta.h * k,
          backgroundImage: `url(${unitUrl(id)})`,
          backgroundSize: `${sheetW}px auto`,
          backgroundRepeat: "no-repeat",
          imageRendering: "pixelated",
        }}
      />
    </div>
  );
}
