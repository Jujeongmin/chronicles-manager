import { SPRITES, unitUrl } from "../game/view/assets";

// The unit's first idle frame, as a CSS sprite: no canvas or per-frame work for a card.
// Scaled so the body fits the box, never above `scale` and never below 1:1 (smaller would smear the
// pixels; a very tall unit loses the tip of its head instead). Half steps keep pixels even.
export function Portrait({ id, width, height, scale }: { id: string; width: number; height: number; scale: number }) {
  const meta = SPRITES[id];
  if (!meta) return <div style={{ width, height }} />;
  const fit = Math.min(scale, (height - 10) / meta.top);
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
