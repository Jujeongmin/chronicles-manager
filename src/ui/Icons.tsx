import type { ReactElement } from "react";
// Small hand-placed pixel icons for the HUD (the Nine Chronicles asset pack has no coin or heart).
// Each row is one pixel row; a letter picks a palette colour, "." is clear.

const PALETTE: Record<string, string> = {
  k: "#2a1604", // outline
  y: "#ffd84a", // gold
  o: "#e09a1e", // gold shade
  w: "#fff6c8", // shine
  r: "#e8483a", // heart
  d: "#9a2420", // heart shade
  p: "#ffb0a0", // heart shine
  b: "#7ad0ff", // xp
  n: "#2e6aa8", // xp shade
  s: "#d8d0c0", // steel
  g: "#8a8070", // steel shade
};

const ICONS = {
  coin: [
    "..kkkk..",
    ".kyyyyk.",
    "kywyyook",
    "kwyookok",
    "kyyookok",
    "kyoooook",
    ".kooook.",
    "..kkkk..",
  ],
  heart: [
    ".kk.kk..",
    "krrkrrk.",
    "kprrrrdk",
    "krrrrrdk",
    ".krrrdk.",
    "..krdk..",
    "...kk...",
    "........",
  ],
  xp: [
    "...kk...",
    "..kbbk..",
    ".kbbbbk.",
    "kkkbbkkk",
    "..kbnk..",
    "..kbnk..",
    "..kbnk..",
    "..kkkk..",
  ],
  reroll: [
    "..kkkk..",
    ".kssssk.",
    "ksk..kkk",
    "kk...ksk",
    "ksk...kk",
    "kkk..ksk",
    ".kssssk.",
    "..kkkk..",
  ],
  lock: [
    "..kkkk..",
    ".ks..sk.",
    ".ks..sk.",
    "kkkkkkkk",
    "kyyyyyok",
    "kyyykyok",
    "kyoooook",
    "kkkkkkkk",
  ],
  hourglass: [
    "kkkkkkkk",
    ".kyyyyk.",
    "..kyyk..",
    "...kk...",
    "..kwok..",
    ".kooook.",
    "kkkkkkkk",
    "........",
  ],
  sword: [
    "......kk",
    ".....ksk",
    "....ksk.",
    "k..ksk..",
    "kkksk...",
    ".kyk....",
    "kykkk...",
    "kk......",
  ],
  skull: [
    ".kkkkkk.",
    "kssssssk",
    "kkksskkk",
    "kkksskkk",
    "kssssssk",
    ".kskssk.",
    ".kkkkkk.",
    "........",
  ],
} as const;

export type IconName = keyof typeof ICONS;

export function Icon({ name, size = 16, className }: { name: IconName; size?: number; className?: string }) {
  const rows = ICONS[name];
  const rects: ReactElement[] = [];
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      const fill = PALETTE[row[x]];
      if (fill) rects.push(<rect key={`${x},${y}`} x={x} y={y} width={1} height={1} fill={fill} />);
    }
  });
  return (
    <svg className={`icon${className ? ` ${className}` : ""}`} width={size} height={size} viewBox="0 0 8 8" shapeRendering="crispEdges" aria-hidden="true">
      {rects}
    </svg>
  );
}

// "3" with a coin in front: every price in the game reads the same way.
export function Price({ n, plus }: { n: number; plus?: boolean }) {
  return (
    <span className="cost">
      <Icon name="coin" size={12} />
      {plus ? "+" : ""}
      {n}
    </span>
  );
}
