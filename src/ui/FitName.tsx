// A name on one line: long names get a smaller font instead of wrapping or being cut.
// Hangul glyphs in Galmuri are about one em wide, Latin letters and spaces about half.
export function FitName({ text, width, max, min = 10, className }: { text: string; width: number; max: number; min?: number; className?: string }) {
  let ems = 0;
  for (const ch of text) ems += ch.charCodeAt(0) > 0x2e80 ? 1 : 0.55;
  const size = Math.max(min, Math.min(max, Math.floor(width / Math.max(1, ems))));
  return <span className={className} style={{ fontSize: size }}>{text}</span>;
}
