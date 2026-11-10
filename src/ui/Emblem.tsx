import type { ReactElement } from "react";
import type { Trait } from "../game/rules/units";

// Hand-placed 10x10 emblems for the 14 synergies. "k" is the outline, "c" takes the current text colour
// (set by the synergy's tier), "." is clear.
const EMBLEMS: Record<Trait, string[]> = {
  boar: [
    ".k......k.",
    ".kk....kk.",
    ".kckkkkck.",
    "kcccccccck",
    "kckcccckck",
    "kcccccccck",
    "kcckkkkcck",
    "kkck..kckk",
    ".kk....kk.",
    "..........",
  ],
  fox: [
    "k........k",
    "kk......kk",
    "kck....kck",
    "kcckkkkcck",
    "kcccccccck",
    "kckcccckck",
    ".kcccccck.",
    "..kcccck..",
    "...kcck...",
    "....kk....",
  ],
  lizard: [
    "....k.....",
    "...kck....",
    "...kcck...",
    "..kccck.k.",
    "..kcccckck",
    ".kcccccck.",
    ".kcckkccck",
    ".kck..kcck",
    "..kcccck..",
    "...kkkk...",
  ],
  ogre: [
    ".....kkkk.",
    "....kcccck",
    "....kcccck",
    "....kcccck",
    "...kkcckk.",
    "..kck.kk..",
    ".kck......",
    "kck.......",
    "kk........",
    "..........",
  ],
  ghost: [
    "...kkkk...",
    "..kcccck..",
    ".kcccccck.",
    ".kckcckck.",
    ".kcccccck.",
    ".kcccccck.",
    ".kcccccck.",
    ".kcccccck.",
    ".kckkckkck",
    ".k..k..k..",
  ],
  jelly: [
    "....kk....",
    "...kcck...",
    "...kcck...",
    "..kcccck..",
    ".kcccccck.",
    ".kckcckck.",
    ".kcccccck.",
    ".kcccccck.",
    "..kcccck..",
    "...kkkk...",
  ],
  scarecrow: [
    "....kk....",
    "...kcck...",
    "...kcck...",
    "..kcccck..",
    "..kcccck..",
    ".kcccccck.",
    "kkkkkkkkkk",
    "kcccccccck",
    "kkkkkkkkkk",
    "..........",
  ],
  hero: [
    "..........",
    "k...kk...k",
    "kk.kcck.kk",
    "kckkcckkck",
    "kcccccccck",
    "kcckcckcck",
    "kcccccccck",
    "kkkkkkkkkk",
    "..........",
    "..........",
  ],
  warrior: [
    "........kk",
    ".......kck",
    "......kck.",
    ".....kck..",
    "..k.kck...",
    "..kkck....",
    "...kk.....",
    "..kkkk....",
    ".kk..k....",
    "kk........",
  ],
  guardian: [
    ".kkkkkkkk.",
    ".kcccccck.",
    ".kcckkcck.",
    ".kcckkcck.",
    ".kcccccck.",
    "..kcccck..",
    "..kcccck..",
    "...kcck...",
    "....kk....",
    "..........",
  ],
  ranger: [
    "......kkkk",
    ".......kck",
    "......kckk",
    ".....kck.k",
    "....kck...",
    "...kck....",
    "..kck.....",
    "kkck......",
    "kck.......",
    "kk........",
  ],
  mage: [
    "...kkkk...",
    "..kcccck..",
    "..kcccck..",
    "...kkkk...",
    "....kk....",
    "....kk....",
    "....kk....",
    "....kk....",
    "....kk....",
    "...kkkk...",
  ],
  assassin: [
    "....kk....",
    "...kcck...",
    "...kcck...",
    "...kcck...",
    "...kcck...",
    ".kkkkkkkk.",
    "....kk....",
    "....kk....",
    "...kkkk...",
    "..........",
  ],
  mystic: [
    "...kkkk...",
    "...kcck...",
    "...kcck...",
    "kkkkcckkkk",
    "kcccccccck",
    "kcccccccck",
    "kkkkcckkkk",
    "...kcck...",
    "...kcck...",
    "...kkkk...",
  ],
};

export function Emblem({ trait, size = 20 }: { trait: Trait; size?: number }) {
  const rows = EMBLEMS[trait];
  const rects: ReactElement[] = [];
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      const ch = row[x];
      if (ch === ".") continue;
      rects.push(<rect key={`${x},${y}`} x={x} y={y} width={1} height={1} fill={ch === "k" ? "#140c06" : "currentColor"} />);
    }
  });
  return (
    <svg className="emblem" width={size} height={size} viewBox="0 0 10 10" shapeRendering="crispEdges" aria-hidden="true">
      {rects}
    </svg>
  );
}
