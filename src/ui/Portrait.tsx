import { SPRITES, unitUrl } from "../game/view/assets";

// The unit's first idle frame, as a CSS sprite: no canvas or per-frame work for a card.
export function Portrait({ id, width, height, scale }: { id: string; width: number; height: number; scale: number }) {
  const meta = SPRITES[id];
  if (!meta) return <div style={{ width, height }} />;
  const sheetW = meta.w * meta.cols * scale;
  const left = width / 2 - meta.ax * scale;
  const top = height - 6 - meta.ay * scale;
  return (
    <div className="portrait" style={{ width, height }}>
      <div
        style={{
          position: "absolute", left, top,
          width: meta.w * scale, height: meta.h * scale,
          backgroundImage: `url(${unitUrl(id)})`,
          backgroundSize: `${sheetW}px auto`,
          backgroundRepeat: "no-repeat",
          imageRendering: "pixelated",
        }}
      />
    </div>
  );
}
