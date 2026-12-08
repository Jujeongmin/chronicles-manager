import type { FunnelStep } from "../game/rules/funnel";

// Analytics. Two channels:
// - GA4 through the Verse8 host page (`gtm_event` postMessage; skill verse8-analytics). Only the Verse8
//   team can read GA4, so names carry our `cm_` prefix and never reuse the platform's own names.
// - Our own per-day tally of first-time steps on the game server (AccountsApi.mark, funnel.ts),
//   readable by us through the title's ?funnel view.

type Params = Record<string, string | number | boolean>;

export function gtmMessage(event: string, params: Params, gameId: string) {
  const rest: Params = {};
  for (const [k, v] of Object.entries(params)) if (k !== "platform" && k !== "event" && k !== "game_id") rest[k] = v;
  return { type: "gtm_event", payload: { event: `cm_${event}`, game_id: gameId, ...rest } };
}

export function track(event: string, params: Params = {}): void {
  try {
    if (window.parent === window) return;
    window.parent.postMessage(gtmMessage(event, params, String(import.meta.env.VITE_AGENT8_VERSE ?? "")), "*");
  } catch {
    // Analytics never breaks the game.
  }
}

// Steps already sent this session (end may count twice: end, then end2).
const sent = new Map<FunnelStep, number>();

export function markStep(api: { mark(step: FunnelStep): Promise<void> } | null | undefined, step: FunnelStep): void {
  const times = sent.get(step) ?? 0;
  if (times >= (step === "end" ? 2 : 1)) return;
  sent.set(step, times + 1);
  track(`step_${step}`);
  api?.mark(step).catch(() => undefined);
}
