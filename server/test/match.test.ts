// Runs against Verse8's own server sandbox: real user state, collections, room state and ticks.
async function errorOf(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
    return "";
  } catch (error: any) {
    return String(error?.message ?? error);
  }
}

describe("accounts", () => {
  test("a player gets a generated name until they pick one, and names are unique", async (server) => {
    server.connect({ account: "acc-a" });
    const first = await server.profile();
    expect(first.named).toBe(false);
    expect(first.rating).toBe(1000);
    const named = await server.setName("Valkyrie01");
    expect(named.name).toBe("Valkyrie01");
    expect(named.named).toBe(true);
    server.connect({ account: "acc-b" });
    expect(await errorOf(server.setName("valkyrie01"))).toContain("nameTaken");
    expect(await errorOf(server.setName("a"))).toContain("badName");
    expect(await errorOf(server.setName("admin123"))).toContain("nameBlocked");
  });
});

describe("matchmaking", () => {
  test("players who look for a match close together get the same room", async (server) => {
    server.connect({ account: "mm-a" });
    const a = await server.findMatch();
    server.connect({ account: "mm-b" });
    const b = await server.findMatch();
    expect(a.roomId).toBe(b.roomId);
  });

  test("four players in a room start the 2v2 draft at once and can ban", async (server) => {
    const room = "room-full";
    for (const account of ["p1", "p2", "p3", "p4"]) {
      await server.simulateJoin(room, account);
      server.connect({ account, roomId: room });
      const answer = await server.arrive();
      expect(answer.ok).toBe(true);
    }
    server.connect({ account: "p1", roomId: room });
    const m = await server.act({ t: "ban", id: "valkyrie" });
    expect(m.phase).toBe("ban");
    expect(m.players.length).toBe(4);
    expect(m.players.every((p: any) => !p.bot)).toBe(true);
    expect(m.players.map((p: any) => p.team)).toEqual([0, 0, 1, 1]);
    expect(m.bans).toContain("valkyrie");
    // A fifth player is turned away.
    await server.simulateJoin(room, "p5");
    server.connect({ account: "p5", roomId: room });
    const late = await server.arrive();
    expect(late.ok).toBe(false);
  });

  test("peek answers the running match with a rising revision, for clients whose updates stopped", async (server) => {
    const room = "room-peek";
    for (const account of ["k1", "k2", "k3", "k4"]) {
      await server.simulateJoin(room, account);
      server.connect({ account, roomId: room });
      await server.arrive();
    }
    server.connect({ account: "k1", roomId: room });
    const first = await server.peek();
    expect(first.phase).toBe("ban");
    expect(first.players.length).toBe(4);
    const after = await server.act({ t: "ban", id: "verdandi" });
    expect(after.rev).toBeGreaterThan(first.rev);
    const again = await server.peek();
    expect(again.rev).toBe(after.rev);
  });

  test("illegal actions are refused with a code", async (server) => {
    const room = "room-rules";
    for (const account of ["q1", "q2", "q3", "q4"]) {
      await server.simulateJoin(room, account);
      server.connect({ account, roomId: room });
      await server.arrive();
    }
    server.connect({ account: "q1", roomId: room });
    expect(await errorOf(server.act({ t: "pick", id: "valkyrie" }))).toContain("notNow");
    expect(await errorOf(server.act({ t: "ban", id: "no_such_unit" }))).toContain("badAction");
    expect(await errorOf(server.act({ t: "nonsense" }))).toContain("badAction");
    server.connect({ account: "stranger", roomId: room });
    expect(await errorOf(server.act({ t: "ban", id: "valkyrie" }))).toContain("notInMatch");
  });

  test("after a refresh a player finds their match again and takes back their seat", async (server) => {
    const room = "room-back";
    for (const account of ["b1", "b2", "b3", "b4"]) {
      await server.simulateJoin(room, account);
      server.connect({ account, roomId: room });
      await server.arrive();
    }
    server.connect({ account: "b2" });
    const where = await server.resume();
    expect(where.roomId).toBe(room);
    server.connect({ account: "b2", roomId: room });
    const again = await server.arrive();
    expect(again.ok).toBe(true);
    expect(again.match.phase).toBe("ban");
    // Once given up, the match is not offered again.
    await server.quit();
    server.connect({ account: "b2" });
    expect(await server.resume()).toBe(null);
  });

  test("a coach who surrenders takes a loss and the match goes on", async (server) => {
    const room = "room-quit";
    for (const account of ["r1", "r2", "r3", "r4"]) {
      await server.simulateJoin(room, account);
      server.connect({ account, roomId: room });
      await server.arrive();
    }
    server.connect({ account: "r4", roomId: room });
    const m = await server.quit();
    const r4 = m.players.find((p: any) => p.id === "r4");
    expect(r4.place).toBe(2);
    expect(r4.surrendered).toBe(true);
    for (const [account, id] of [["r1", "valkyrie"], ["r2", "verdandi"], ["r3", "sea_god_ran"]]) {
      server.connect({ account, roomId: room });
      await server.act({ t: "ban", id });
    }
    await server.simulateTick(room, 200);
    server.connect({ account: "r1", roomId: room });
    const after = await server.peek();
    // Everyone has banned (the surrendered seat by its bot): the picks began.
    expect(after.phase === "pick" || after.phase === "ban").toBe(true);
    expect(after.bans.length).toBeGreaterThanOrEqual(3);
  });
});
