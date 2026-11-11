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
    const m = await server.act({ t: "ban", id: "ogre_chief" });
    expect(m.phase).toBe("ban");
    expect(m.players.length).toBe(4);
    expect(m.players.every((p: any) => !p.bot)).toBe(true);
    expect(m.players.map((p: any) => p.team)).toEqual([0, 0, 1, 1]);
    expect(m.bans).toContain("ogre_chief");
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
    const after = await server.act({ t: "ban", id: "ogre_bomber" });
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
    for (const [account, id] of [["r1", "ogre_chief"], ["r2", "ogre_bomber"], ["r3", "boar_undead_mage"]]) {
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

describe("a finished match", () => {
  test("is paid once and does not come back after a refresh", async (server) => {
    const room = "room-done";
    const coaches = ["d1", "d2", "d3", "d4"];
    for (const account of coaches) {
      await server.simulateJoin(room, account);
      server.connect({ account, roomId: room });
      await server.arrive();
    }
    // One coach refreshes mid-match (a copy of the match is kept) and takes the seat back.
    await server.simulateLeave(room, "d2");
    await server.simulateJoin(room, "d2");
    server.connect({ account: "d2", roomId: room });
    const back = await server.arrive();
    expect(back.ok).toBe(true);
    expect(back.match.phase).toBe("ban");
    // Everyone gives up: the next tick ends the match and pays it out.
    for (const account of coaches) {
      server.connect({ account, roomId: room });
      await server.quit();
    }
    await server.simulateTick(room, 200);
    server.connect({ account: "d1", roomId: room });
    const over = await server.peek();
    expect(over.phase).toBe("over");
    expect(over.settled).toBe(true);
    // More ticks and peeks neither pay again nor write again.
    await server.simulateTick(room, 200);
    await server.simulateTick(room, 200);
    const later = await server.peek();
    expect(later.rev).toBe(over.rev);
    for (const account of coaches) {
      server.connect({ account });
      const p = await server.profile();
      expect(p.games).toBe(1);
      expect(p.rating).toBe(980);
      expect(await server.resume()).toBe(null);
    }
    // The room empties. A coach who walks back in does not find the old match running again.
    for (const account of coaches) await server.simulateLeave(room, account);
    await server.simulateJoin(room, "d2");
    server.connect({ account: "d2", roomId: room });
    const again = await server.arrive();
    expect(again.ok && again.match.phase !== "lobby").toBe(false);
    server.connect({ account: "d2" });
    expect((await server.profile()).games).toBe(1);
    // The ranking (which first looks for matches everyone walked out of) lists all four once.
    const rows = await server.ladder();
    expect(rows.filter((r: any) => r.rating === 980).length).toBe(4);
    expect(rows.filter((r: any) => r.mine).length).toBe(1);
  });

  test("a tick that has nothing to do leaves the match as it is", async (server) => {
    const room = "room-quiet";
    for (const account of ["t1", "t2", "t3", "t4"]) {
      await server.simulateJoin(room, account);
      server.connect({ account, roomId: room });
      await server.arrive();
    }
    server.connect({ account: "t1", roomId: room });
    const before = await server.peek();
    await server.simulateTick(room, 200);
    await server.simulateTick(room, 200);
    const after = await server.peek();
    expect(after.rev).toBe(before.rev);
    expect(after.phase).toBe("ban");
  });
});

describe("a full 2v2 match with four people", () => {
  test("four coaches ban, pick in turn, equip and set orders; all see the same set fight", async (server) => {
    const room = "room-full-match";
    const coaches = ["c1", "c2", "c3", "c4"];
    for (const account of coaches) {
      await server.simulateJoin(room, account);
      server.connect({ account, roomId: room });
      await server.arrive();
    }
    const as = (account: string) => server.connect({ account, roomId: room });
    // Bans: each coach one distinct champion the other team owns (every account starts with the same eight).
    const bans = ["jelly_spirit_priestess", "jelly_spirit_ice_plant", "ogre_bomber", "ogre_chief"];
    let m: any = null;
    for (let i = 0; i < 4; i++) {
      as(coaches[i]);
      m = await server.act({ t: "ban", id: bans[i] });
    }
    as("c1");
    m = await server.peek();
    expect(m.phase).toBe("pick");
    // Picks in order: seats 0, 2, 3, 1, 0, 2, 3, 1: the four starters still open, then (none owned left
    // open) borrowed ones.
    const order = [0, 2, 3, 1, 0, 2, 3, 1];
    const open = ["lizard_warrior_horned", "lizard_warrior_scimitar", "boar_demon_mace", "boar_undead_mage", "valkyrie", "verdandi", "sea_god_ran", "wing_knight"];
    // A champion the coach does not own is refused while owned ones are open.
    as(coaches[0]);
    expect(await errorOf(server.act({ t: "pick", id: "white_lion_knight" }))).toContain("notOwned");
    for (let turn = 0; turn < order.length; turn++) {
      const who = coaches[order[turn]];
      // The coach out of turn is refused.
      const other = coaches[order[(turn + 1) % order.length]];
      if (other !== who) {
        as(other);
        expect(await errorOf(server.act({ t: "pick", id: open[turn] }))).toContain("notYourTurn");
      }
      as(who);
      m = await server.act({ t: "pick", id: open[turn] });
    }
    as("c1");
    m = await server.peek();
    expect(m.phase).toBe("plan");
    expect(m.players.every((p: any) => p.champs.length === 2)).toBe(true);
    // Set prep: everyone equips an item, sets an order and is ready; the set's fight is made at once.
    for (const account of coaches) {
      as(account);
      m = await server.act({ t: "item", i: 0, champ: 0 });
      m = await server.act({ t: "tactic", id: ["assault", "guard", "hunt", "none"][coaches.indexOf(account)] });
      m = await server.act({ t: "ready" });
    }
    expect(m.phase).toBe("battle");
    expect(m.fights.length).toBe(1);
    const fight = m.fights[0];
    expect(fight.winner === 0 || fight.winner === 1).toBe(true);
    // Both sides field all four champions, with their coach's order and item.
    const left = fight.left.filter(Boolean);
    const right = fight.right.filter(Boolean);
    expect(left.length).toBe(4);
    expect(right.length).toBe(4);
    expect(left.some((q: any) => q.tactic === "assault")).toBe(true);
    expect(right.some((q: any) => q.tactic === "hunt")).toBe(true);
    expect(left.some((q: any) => (q.items ?? []).length === 1)).toBe(true);
    // Everyone sees the same match.
    for (const account of coaches) {
      as(account);
      const view = await server.peek();
      expect(view.rev).toBe(m.rev);
      expect(view.fights[0].seed).toBe(fight.seed);
    }
  });
});

