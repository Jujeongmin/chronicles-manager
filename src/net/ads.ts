import { Verse8Ads } from "@verse8/ads";

// Rewarded ads, the only place that calls the Verse8 ads SDK (see docs/VERSE8_SDK_NOTES.md). Call
// watchAd only from a click or tap; pay nothing unless it answers ok, and then only through the
// server's claimAd, which checks the request id and the daily limits.

export type AdOutcome = { ok: true; requestId: string } | { ok: false; reason: "unsupported" | "busy" | "skipped" };

// Placements per reward (names the ad platform reports by).
export const AD_PLACEMENTS = { gold2x: "result-gold-2x", chestSkip: "free-chest-skip", expLife: "expedition-life", missionReroll: "mission-reroll" } as const;

let unsupported = false;
let showing = false;

// False for the rest of the session once the platform says ads cannot run here.
export function adsAvailable(): boolean {
  return !unsupported;
}

export async function watchAd(placementId: string): Promise<AdOutcome> {
  if (unsupported) return { ok: false, reason: "unsupported" };
  if (showing) return { ok: false, reason: "busy" };
  showing = true;
  try {
    const result = await Verse8Ads.showRewarded({ placementId });
    if (result.status === "rewarded") return { ok: true, requestId: result.requestId };
    if (result.status === "failed") {
      if (result.error.code === "unsupported_env") {
        unsupported = true;
        return { ok: false, reason: "unsupported" };
      }
      if (result.error.code === "busy") return { ok: false, reason: "busy" };
    }
    return { ok: false, reason: "skipped" };
  } finally {
    showing = false;
  }
}
