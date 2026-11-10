// Runs against Verse8's own server sandbox, so the real user state and collections are exercised.
async function errorOf(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
    return "";
  } catch (error: any) {
    return String(error?.message ?? error);
  }
}

const place = [
  { t: "buy", slot: 0 },
  { t: "move", from: { zone: "bench", i: 0 }, to: { zone: "board", i: 1 } },
];

describe("run", () => {
  test("a round replays the actions, saves the next round and clears the shop properly", async (server) => {
    server.connect({ account: "test-a" });
    const run = await server.startRun();
    const report = await server.commitRound(run.id, 1, place);
    expect(report.mine[1]).toBeTruthy();
    const profile = await server.profile();
    expect(profile.run.round).toBe(2);
    expect(profile.run.gold).toBe(10);
    expect(profile.run.shop.length).toBe(5);
    expect(profile.run.board[1]).toEqual(report.mine[1]);
    expect(profile.run.board[0]).toBeNull();
  });

  test("the account comes from the connection, not from arguments", async (server) => {
    server.connect({ account: "test-a" });
    const run = await server.startRun();
    server.connect({ account: "test-b" });
    expect(await errorOf(server.commitRound(run.id, 1, []))).toBe("진행 중인 원정이 아닙니다");
  });

  test("illegal actions are refused", async (server) => {
    server.connect({ account: "test-a" });
    const run = await server.startRun();
    const tooMany = [0, 1, 2, 3].map((slot) => ({ t: "buy", slot }));
    expect(await errorOf(server.commitRound(run.id, 1, tooMany))).toBe("골드가 부족합니다");
  });

  test("three losses end the run, clear it and put the player on the ladder", async (server) => {
    server.connect({ account: "test-a" });
    let run = await server.startRun();
    let report: any;
    for (let i = 0; i < 3; i++) {
      report = await server.commitRound(run.id, run.round, []);
      if (report.run) run = report.run;
    }
    expect(report.end.losses).toBe(3);
    expect(report.run).toBeNull();
    const profile = await server.profile();
    expect(profile.run).toBeNull();
    expect(profile.rating).toBe(970);
    const ladder = await server.ladder();
    expect(ladder[0].rating).toBe(970);
    expect(ladder[0].mine).toBe(true);
  });

  test("a second player can be matched against the first one's saved team", async (server) => {
    server.connect({ account: "test-a" });
    const first = await server.startRun();
    await server.commitRound(first.id, 1, place);
    server.connect({ account: "test-b" });
    const second = await server.startRun();
    const report = await server.commitRound(second.id, 1, place);
    expect(report.theirs.some((p: unknown) => p !== null)).toBe(true);
  });
});
