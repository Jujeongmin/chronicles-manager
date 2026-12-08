import { describe, expect, it } from "vitest";
import { gtmMessage } from "../src/net/analytics";

describe("analytics events", () => {
  it("prefixes our names, adds the game id and never sends platform", () => {
    const m = gtmMessage("match_start", { mode: "ranked", platform: "web" }, "verse-1");
    expect(m).toEqual({ type: "gtm_event", payload: { event: "cm_match_start", game_id: "verse-1", mode: "ranked" } });
  });
});
