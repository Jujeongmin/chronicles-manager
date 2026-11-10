import { GameService, type Row, type Store } from "../../src/game/rules/service";

// The Verse8 game server. Every rule lives in src/game/rules/service.ts; this only backs its storage
// with Verse8's and takes the account from $sender, never from an argument.

const store: Store = {
  getUser: (account) => $global.getUserState(account),
  setUser: async (account, patch) => {
    await $global.updateUserState(account, patch);
  },
  add: async (collection, row) => {
    const made = (await $global.addCollectionItem(collection, row)) as { __id: string };
    return made.__id;
  },
  update: async (collection, id, row) => {
    await $global.updateCollectionItem(collection, { __id: id, ...row });
  },
  findBy: async (collection, field, value, limit) => {
    const rows = await $global.getCollectionItems(collection, { filters: [{ field, operator: "==", value }], limit });
    return rows as Row[];
  },
  topBy: async (collection, field, limit) => {
    const rows = await $global.getCollectionItems(collection, { orderBy: [{ field, direction: "desc" }], limit });
    return rows as Row[];
  },
  lock: (key, fn) => $lock(key, fn),
};

const service = new GameService(store, () => Date.now(), () => Math.floor(Math.random() * 4294967296));

export class Server {
  profile() {
    return service.profile($sender.account);
  }

  startRun() {
    return service.startRun($sender.account);
  }

  commitRound(runId: unknown, round: unknown, actions: unknown) {
    return service.commitRound($sender.account, runId, round, actions);
  }

  abandon() {
    return service.abandon($sender.account);
  }

  ladder() {
    return service.ladder($sender.account);
  }
}
