// First-time steps of a player's path, counted once per account into a per-day tally (service.ts,
// collection `funnel`). Only the tallies are ever read back: no account ids leave the store.

export type FunnelStep = "open" | "title" | "match" | "battle" | "end" | "end2" | "return";
export const FUNNEL_STEPS: FunnelStep[] = ["open", "title", "match", "battle", "end", "end2", "return"];
// Steps a client may report; end2 and return are derived here.
const MARKABLE: FunnelStep[] = ["open", "title", "match", "battle", "end"];

function flagsOf(raw: unknown): FunnelStep[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((s): s is FunnelStep => typeof s === "string" && FUNNEL_STEPS.includes(s as FunnelStep));
}

// What to count for this report: the step the first time; a second "end" counts end2; an "open" on a
// day after the first counts return (once).
export function funnelMark(stored: unknown, firstDay: number, today: number, step: FunnelStep): { flags: FunnelStep[]; firstDay: number; count: FunnelStep[] } {
  const flags = flagsOf(stored);
  const count: FunnelStep[] = [];
  const day = firstDay >= 0 ? firstDay : today;
  if (MARKABLE.includes(step)) {
    if (!flags.includes(step)) count.push(step);
    else if (step === "end" && !flags.includes("end2")) count.push("end2");
    else if (step === "open" && today > day && !flags.includes("return")) count.push("return");
  }
  return { flags: [...flags, ...count], firstDay: day, count };
}
